// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Generative media back-ends (ComfyUI, Replicate, fal.ai, OpenAI Images).
//!
//! The web view builds the requests (it knows the workflow/model the user
//! chose); this module is the only thing that actually talks to the network.
//! It only accepts URLs below a configured provider's base URL or on the
//! providers' own result CDNs, enforces the privacy permissions, injects the
//! API key from the keychain and writes every call to the transfer log.

use super::client::{self, check_reach, reach_of, Provider, Reach};
use super::keys;
use crate::db;
use crate::error::{AppError, AppResult};
use crate::media::ffmpeg;
use crate::settings::Permissions;
use crate::state::AppState;
use base64::Engine;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

/// Result hosts of the supported cloud providers (outputs are fetched from here).
const RESULT_HOSTS: &[&str] = &["replicate.delivery", "pbxt.replicate.delivery", "fal.media", "v3.fal.media", "v2.fal.media", "storage.googleapis.com"];

#[derive(Deserialize)]
pub struct Part {
    pub name: String,
    pub filename: Option<String>,
    pub content_type: Option<String>,
    pub b64: Option<String>,
    pub text: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaRequest {
    pub provider_id: String,
    pub method: String,
    /// Path below the provider's base URL, or an absolute result URL.
    pub url: String,
    pub json: Option<Value>,
    pub multipart: Option<Vec<Part>>,
    pub headers: Option<Vec<(String, String)>>,
    pub purpose: String,
    /// Number of images carried in the request (for permission checks and the log).
    pub images: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaResponse {
    pub status: u16,
    pub json: Option<Value>,
    pub b64: Option<String>,
    pub content_type: String,
}

fn resolve(p: &Provider, url: &str) -> AppResult<String> {
    if url.starts_with("http://") || url.starts_with("https://") {
        let u = url::Url::parse(url).map_err(|e| AppError::msg(e.to_string()))?;
        let host = u.host_str().unwrap_or_default();
        let base = url::Url::parse(&p.base_url).ok();
        let same = base.as_ref().is_some_and(|b| b.host_str() == Some(host) && b.port_or_known_default() == u.port_or_known_default());
        if same || RESULT_HOSTS.iter().any(|h| host == *h || host.ends_with(&format!(".{h}"))) {
            return Ok(url.to_string());
        }
        return Err(AppError::msg(format!("URL host '{host}' is not part of provider '{}'", p.name)));
    }
    Ok(format!("{}/{}", p.base_url.trim_end_matches('/'), url.trim_start_matches('/')))
}

fn auth(p: &Provider, key: Option<String>, req: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
    let Some(k) = key.filter(|k| !k.is_empty()) else { return req };
    match p.kind.as_str() {
        "fal" => req.header("Authorization", format!("Key {k}")),
        "comfyui" => req.header("Authorization", format!("Bearer {k}")),
        _ => req.bearer_auth(k),
    }
}

#[tauri::command]
pub async fn media_http(state: State<'_, AppState>, req: MediaRequest) -> AppResult<MediaResponse> {
    let p = client::provider_by_id(&state, &req.provider_id)?;
    let perms = state.permissions();
    let reach = reach_of(&p.base_url);
    check_reach(&perms, reach)?;
    if req.images > 0 && reach != Reach::Device {
        Permissions::require(perms.send_images, "sendImages")?;
    }
    let url = resolve(&p, &req.url)?;
    if reach_of(&url) == Reach::Internet {
        check_reach(&perms, Reach::Internet)?;
    }
    let mut rb = match req.method.to_ascii_uppercase().as_str() {
        "GET" => state.http.get(&url),
        "POST" => state.http.post(&url),
        "PUT" => state.http.put(&url),
        "DELETE" => state.http.delete(&url),
        m => return Err(AppError::msg(format!("unsupported method {m}"))),
    }
    .timeout(Duration::from_secs(p.timeout_s.max(30)));
    // Result CDNs get no credentials; the provider API does.
    if url.starts_with(&p.base_url) || !url.starts_with("http") {
        rb = auth(&p, keys::get(&state, &p.id), rb);
    }
    for (k, v) in req.headers.unwrap_or_default() {
        rb = rb.header(k, v);
    }
    let mut bytes_out = 0usize;
    let mut preview = format!("[{}] {}", req.method, url::Url::parse(&url).map(|u| u.path().to_string()).unwrap_or_default());
    if let Some(j) = &req.json {
        let s = serde_json::to_string(j)?;
        bytes_out = s.len();
        // data: URIs are replaced in the log – only their size is recorded.
        let redacted = regex::Regex::new(r#"data:[^"]{40,}"#).map(|re| re.replace_all(&s, "[inline file]").to_string()).unwrap_or_default();
        preview.push_str(&format!("\n{}", redacted.chars().take(2000).collect::<String>()));
        rb = rb.header("Content-Type", "application/json").body(s);
    }
    if let Some(parts) = req.multipart {
        let mut form = reqwest::multipart::Form::new();
        for part in parts {
            if let Some(t) = part.text {
                preview.push_str(&format!("\n{}={}", part.name, t.chars().take(300).collect::<String>()));
                form = form.text(part.name, t);
            } else if let Some(b) = part.b64 {
                let data = base64::engine::general_purpose::STANDARD.decode(b).map_err(|e| AppError::msg(e.to_string()))?;
                bytes_out += data.len();
                preview.push_str(&format!("\n{}=[file {} KB]", part.name, data.len() / 1024));
                let mut fp = reqwest::multipart::Part::bytes(data).file_name(part.filename.unwrap_or_else(|| "file".into()));
                if let Some(ct) = part.content_type {
                    fp = fp.mime_str(&ct)?;
                }
                form = form.part(part.name, fp);
            }
        }
        rb = rb.multipart(form);
    }
    let started = Instant::now();
    let result = async {
        let resp = rb.send().await?;
        let status = resp.status().as_u16();
        let ct = resp.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
        let body = resp.bytes().await?;
        Ok::<_, AppError>((status, ct, body))
    }
    .await;
    let ms = started.elapsed().as_millis() as i64;
    let (status, ct, body) = match result {
        Ok(r) => r,
        Err(e) => {
            log(&state, &p, &url, &req.purpose, bytes_out, 0, req.images, &preview, ms, Some(&e.to_string()));
            return Err(e);
        }
    };
    let err = (status >= 400).then(|| String::from_utf8_lossy(&body).chars().take(300).collect::<String>());
    log(&state, &p, &url, &req.purpose, bytes_out, body.len(), req.images, &preview, ms, err.as_deref());
    let json = if ct.contains("json") { serde_json::from_slice(&body).ok() } else { None };
    Ok(MediaResponse {
        status,
        b64: json.is_none().then(|| base64::engine::general_purpose::STANDARD.encode(&body)),
        json,
        content_type: ct,
    })
}

#[allow(clippy::too_many_arguments)]
fn log(state: &AppState, p: &Provider, url: &str, purpose: &str, out: usize, inb: usize, images: usize, payload: &str, ms: i64, err: Option<&str>) {
    let u = url::Url::parse(url).ok();
    let _ = state.db().execute(
        "INSERT INTO transfer_log(ts, provider, host, endpoint, model, purpose, local, bytes_out, bytes_in, images, payload, audio_secs, tokens_in, tokens_out, ms, ok, error)
         VALUES (?1,?2,?3,?4,NULL,?5,?6,?7,?8,?9,?10,NULL,NULL,NULL,?11,?12,?13)",
        params![
            db::now(),
            p.name,
            u.as_ref().and_then(|u| u.host_str().map(str::to_string)).unwrap_or_default(),
            u.as_ref().map(|u| u.path().to_string()).unwrap_or_default(),
            purpose,
            (reach_of(url) != Reach::Internet) as i64,
            out as i64,
            inb as i64,
            images as i64,
            payload,
            ms,
            err.is_none() as i64,
            err
        ],
    );
}

/// Downloads an additional on-device model (ONNX, or a MediaPipe `.task` model
/// for Android) into the app's model folder. Hugging Face downloads send the
/// user's own token (key id `huggingface`) for licence-gated models like Gemma.
#[tauri::command]
pub async fn model_download(app: AppHandle, job: String, url: String, file: String) -> AppResult<String> {
    let state = app.state::<AppState>();
    let j = state.start_job(&job);
    let r = download(&app, &state, &j, &job, &url, &file).await;
    state.finish_job(&job);
    r
}

/// SHA-256 that Hugging Face announces for an LFS file (`X-Linked-Etag`), read with a HEAD request that does not
/// follow the redirect to the CDN. None when the server does not say.
async fn expected_hf_sha256(state: &AppState, url: &str) -> Option<String> {
    let client = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(30)).build().ok()?;
    let mut req = client.head(url);
    if let Some(token) = keys::get(state, "huggingface") {
        req = req.bearer_auth(token);
    }
    let resp = req.send().await.ok()?;
    let v = resp.headers().get("x-linked-etag")?.to_str().ok()?.trim_matches('"').to_ascii_lowercase();
    (v.len() == 64 && v.chars().all(|c| c.is_ascii_hexdigit())).then_some(v)
}

async fn download(app: &AppHandle, state: &AppState, j: &crate::state::Job, job: &str, url: &str, file: &str) -> AppResult<String> {
    let perms = state.permissions();
    Permissions::require(perms.network, "network")?;
    let safe: String = file.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')).collect();
    if !(safe.ends_with(".onnx") || super::ondevice::valid_name(&safe)) {
        return Err(AppError::msg("only .onnx and .task models are supported"));
    }
    // M8: models are executed by ORT/MediaPipe – only HTTPS downloads from Hugging Face (where the catalog points).
    let parsed = reqwest::Url::parse(url).map_err(|_| AppError::msg("invalid model URL"))?;
    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    if parsed.scheme() != "https" || !(host == "huggingface.co" || host.ends_with(".huggingface.co") || host.ends_with(".hf.co")) {
        return Err(AppError::msg("models can only be downloaded via HTTPS from huggingface.co"));
    }
    let dir = state.data_dir.join("models");
    std::fs::create_dir_all(&dir)?;
    let target = dir.join(&safe);
    let mut req = state.http.get(url).timeout(Duration::from_secs(6 * 3600));
    if url.starts_with("https://huggingface.co/") {
        if let Some(token) = keys::get(state, "huggingface") {
            req = req.bearer_auth(token);
        }
    }
    let mut resp = req.send().await?;
    match resp.status().as_u16() {
        200..=299 => {}
        401 | 403 => return Err(AppError::msg("HTTP 401/403 – this model needs a Hugging Face token with accepted licence")),
        s => return Err(AppError::msg(format!("HTTP {s}"))),
    }
    let total = resp.content_length().unwrap_or(0) as usize;
    // Hugging Face reports the SHA-256 of LFS files in `X-Linked-Etag` on its own (not yet redirected) response;
    // when present the download is verified against it.
    let expected_sha = expected_hf_sha256(state, url).await;
    // Unique per file name (foo.onnx and foo.task used to share foo.part).
    let tmp = dir.join(format!("{safe}.part"));
    let result: AppResult<()> = async {
        let mut f = std::fs::File::create(&tmp)?;
        let mut hasher = <sha2::Sha256 as sha2::Digest>::new();
        let mut done = 0usize;
        let mut last = 0usize;
        while let Some(chunk) = resp.chunk().await? {
            if j.cancelled() {
                return Err(AppError::msg("Cancelled"));
            }
            std::io::Write::write_all(&mut f, &chunk)?;
            sha2::Digest::update(&mut hasher, &chunk);
            done += chunk.len();
            if done - last > 1 << 20 || done == total {
                last = done;
                let _ = app.emit("job-progress", serde_json::json!({"job": job, "phase": "download", "done": done, "total": total, "message": safe}));
            }
        }
        f.sync_all()?;
        if total > 0 && done != total {
            return Err(AppError::msg(format!("download incomplete ({done} of {total} bytes)")));
        }
        if let Some(expected) = &expected_sha {
            let got: String = sha2::Digest::finalize(hasher).iter().map(|b| format!("{b:02x}")).collect();
            if &got != expected {
                return Err(AppError::msg("model checksum does not match – download discarded"));
            }
        }
        Ok(())
    }
    .await;
    // Every failure (network error, cancel, checksum) removes the partial file.
    if let Err(e) = result {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    std::fs::rename(&tmp, &target)?;
    Ok(target.to_string_lossy().into_owned())
}

/// Installs a model on an Ollama server (`/api/pull`) with live progress.
#[tauri::command]
pub async fn ollama_pull(app: AppHandle, job: String, provider_id: String, model: String) -> AppResult<()> {
    let state = app.state::<AppState>();
    let p = client::provider_by_id(&state, &provider_id)?;
    check_reach(&state.permissions(), reach_of(&p.base_url))?;
    let mut resp = state
        .http
        .post(format!("{}/api/pull", p.base_url.trim_end_matches('/')))
        .json(&serde_json::json!({"model": model, "stream": true}))
        .timeout(Duration::from_secs(6 * 3600))
        .send()
        .await?;
    let mut buf = Vec::new();
    while let Some(chunk) = resp.chunk().await? {
        buf.extend_from_slice(&chunk);
        while let Some(pos) = buf.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = buf.drain(..=pos).collect();
            let Ok(v) = serde_json::from_slice::<Value>(&line) else { continue };
            if let Some(e) = v["error"].as_str() {
                return Err(AppError::msg(e.to_string()));
            }
            let _ = app.emit(
                "job-progress",
                serde_json::json!({"job": job, "phase": "pull", "done": v["completed"].as_u64().unwrap_or(0), "total": v["total"].as_u64().unwrap_or(0), "message": v["status"].as_str().unwrap_or("")}),
            );
        }
    }
    Ok(())
}

/// Saves a new cover image for a video: as `<name>.jpg` next to it and – with
/// ffmpeg and for MP4/MOV/M4V – embedded as attached picture in a copy.
#[tauri::command]
pub async fn video_set_cover(state: State<'_, AppState>, id: i64, jpeg_b64: String, embed: bool, suffix: String) -> AppResult<Vec<String>> {
    Permissions::require(state.permissions().modify_files, "modifyFiles")?;
    // AIO-5: the suffix is part of a file name next to the video – no "/", "\\" or "..".
    crate::tools::fileops::validate_suffix(&suffix)?;
    let m = db::media_by_id(&state.db(), id)?.ok_or_else(|| AppError::msg("unknown media"))?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(jpeg_b64).map_err(|e| AppError::msg(e.to_string()))?;
    if !bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Err(AppError::msg("cover is not a JPEG image"));
    }
    let src = Path::new(&m.path);
    // Resolved before anything is written: without ffmpeg the call fails as a whole instead of leaving a JPG behind
    // and then reporting an error.
    let embed_with = if embed && matches!(m.ext.as_str(), "mp4" | "m4v" | "mov") {
        Some(ffmpeg::locate(state.settings()["video"]["ffmpegPath"].as_str()).ok_or_else(|| AppError::msg("ffmpeg not available"))?)
    } else {
        None
    };
    let cover = crate::tools::fileops::unique_target(&src.with_extension("jpg"));
    state.check_write_target(&cover)?;
    // M3: written to a temporary file and renamed, so a failed write never leaves a half cover behind.
    let cover_tmp = part_path(&cover);
    if let Err(e) = std::fs::write(&cover_tmp, &bytes).and_then(|_| std::fs::rename(&cover_tmp, &cover)) {
        let _ = std::fs::remove_file(&cover_tmp);
        return Err(e.into());
    }
    let _ = state.allow_path(&cover);
    let mut out = vec![cover.to_string_lossy().into_owned()];
    if let Some(ff) = embed_with {
        let dst = crate::tools::intro::output_path(src, &suffix, None, None);
        state.check_write_target(&dst)?;
        let tmp = part_path(&dst);
        let args: Vec<String> = [
            "-i", &m.path, "-i", &cover.to_string_lossy(), "-map", "0", "-map", "1", "-c", "copy", "-c:v:1", "mjpeg", "-disposition:v:1", "attached_pic",
        ]
        .iter()
        .map(|s| s.to_string())
        .chain([tmp.to_string_lossy().into_owned()])
        .collect();
        let (tmp_run, dst_run) = (tmp.clone(), dst.clone());
        let rendered = tauri::async_runtime::spawn_blocking(move || {
            ffmpeg::run(&ff, &args).and_then(|_| std::fs::rename(&tmp_run, &dst_run).map_err(AppError::from))
        })
        .await
        .map_err(|e| AppError::msg(e.to_string()))?;
        if let Err(e) = rendered {
            let _ = std::fs::remove_file(&tmp);
            return Err(e);
        }
        let _ = state.allow_path(&dst);
        out.push(dst.to_string_lossy().into_owned());
    }
    Ok(out)
}

/// `<dir>/<stem>.aiomm-part.<ext>` – a temporary name next to [target] that keeps its extension (ffmpeg picks the
/// container from it).
fn part_path(target: &Path) -> std::path::PathBuf {
    let ext = target.extension().map(|e| e.to_string_lossy().into_owned()).unwrap_or_default();
    target.with_extension(format!("aiomm-part.{ext}"))
}
