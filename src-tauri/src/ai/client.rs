// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Provider-agnostic AI client. Three wire protocols cover practically every
//! model host: OpenAI-compatible (OpenAI, Azure, Gemini, Mistral, Groq,
//! OpenRouter, DeepSeek, LM Studio, llama.cpp, vLLM, LocalAI, Jan, MLX servers …),
//! Ollama and Anthropic. Every request is permission-checked, cached and logged
//! to the transparency log with a redacted payload preview.

use super::keys;
use crate::db;
use crate::error::{AppError, AppResult};
use crate::settings::Permissions;
use crate::state::AppState;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::net::IpAddr;
use std::time::{Duration, Instant};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Provider {
    pub id: String,
    pub name: String,
    /// "openai" | "ollama" | "anthropic" | "whispercpp"
    pub kind: String,
    pub base_url: String,
    pub model: String,
    pub vision_model: String,
    pub stt_model: String,
    pub json_mode: bool,
    pub image_detail: String,
    pub timeout_s: u64,
    pub price_in: f64,
    pub price_out: f64,
}

impl Default for Provider {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            kind: "openai".into(),
            base_url: String::new(),
            model: String::new(),
            vision_model: String::new(),
            stt_model: String::new(),
            json_mode: true,
            image_detail: "low".into(),
            timeout_s: 120,
            price_in: 0.0,
            price_out: 0.0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Reach {
    Device,
    Lan,
    Internet,
}

pub fn reach_of(base_url: &str) -> Reach {
    if base_url.starts_with("ondevice:") {
        return Reach::Device;
    }
    let Ok(u) = url::Url::parse(base_url) else { return Reach::Internet };
    let host = u.host_str().unwrap_or("").trim_matches(['[', ']']);
    if host == "localhost" || host.ends_with(".localhost") {
        return Reach::Device;
    }
    if host.ends_with(".local") || host.ends_with(".lan") || host.ends_with(".home.arpa") {
        return Reach::Lan;
    }
    match host.parse::<IpAddr>() {
        Ok(ip) if ip.is_loopback() => Reach::Device,
        Ok(IpAddr::V4(v4)) if v4.is_private() || v4.is_link_local() => Reach::Lan,
        Ok(IpAddr::V6(v6)) if (v6.segments()[0] & 0xfe00) == 0xfc00 || (v6.segments()[0] & 0xffc0) == 0xfe80 => Reach::Lan,
        _ => Reach::Internet,
    }
}

pub fn check_reach(perms: &Permissions, reach: Reach) -> AppResult<()> {
    match reach {
        Reach::Device => Ok(()),
        Reach::Lan => Permissions::require(perms.network, "network"),
        Reach::Internet => {
            Permissions::require(perms.network, "network")?;
            Permissions::require(perms.remote_ai, "remoteAi")
        }
    }
}

pub fn provider_by_id(state: &AppState, id: &str) -> AppResult<Provider> {
    let s = state.settings();
    s["ai"]["providers"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|p| p["id"].as_str() == Some(id))
        .and_then(|p| serde_json::from_value(p.clone()).ok())
        .ok_or_else(|| AppError::msg(format!("AI provider '{id}' is not configured")))
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct ImageInput {
    /// Base64 JPEG
    pub b64: String,
    pub w: u32,
    pub h: u32,
}

#[derive(Clone, Debug, Default)]
pub struct ChatRequest {
    pub system: String,
    pub user: String,
    pub images: Vec<ImageInput>,
    pub json: bool,
    pub max_tokens: u32,
    pub purpose: String,
    pub vision: bool,
    pub no_cache: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatResponse {
    pub text: String,
    pub tokens_in: i64,
    pub tokens_out: i64,
    pub ms: i64,
    pub cached: bool,
    pub provider: String,
    pub model: String,
}

fn join(base: &str, path: &str) -> String {
    format!("{}/{}", base.trim_end_matches('/'), path.trim_start_matches('/'))
}

fn cache_key(p: &Provider, model: &str, r: &ChatRequest) -> String {
    let mut h = blake3::Hasher::new();
    for part in [p.kind.as_str(), p.base_url.as_str(), model, &r.system, &r.user, &r.purpose] {
        h.update(part.as_bytes());
        h.update(&[0]);
    }
    for i in &r.images {
        h.update(i.b64.as_bytes());
    }
    format!("chat:{}", h.finalize().to_hex())
}

fn redacted_payload(r: &ChatRequest) -> String {
    let mut s = String::new();
    if !r.system.is_empty() {
        s.push_str("[system] ");
        s.push_str(&r.system.chars().take(600).collect::<String>());
        s.push('\n');
    }
    s.push_str("[user] ");
    s.push_str(&r.user.chars().take(3000).collect::<String>());
    for (n, i) in r.images.iter().enumerate() {
        let bytes = i.b64.len() * 3 / 4;
        s.push_str(&format!("\n[image {} – JPEG {}×{} px, {} KB]", n + 1, i.w, i.h, bytes / 1024));
    }
    s
}

#[allow(clippy::too_many_arguments)]
fn log_transfer(
    state: &AppState,
    p: &Provider,
    endpoint: &str,
    model: &str,
    purpose: &str,
    bytes_out: usize,
    bytes_in: usize,
    images: usize,
    payload: &str,
    audio_secs: Option<f64>,
    tokens: (i64, i64),
    ms: i64,
    err: Option<&str>,
) {
    let host = url::Url::parse(endpoint).ok().and_then(|u| u.host_str().map(str::to_string)).unwrap_or_default();
    let path = url::Url::parse(endpoint).map(|u| u.path().to_string()).unwrap_or_default();
    let _ = state.db().execute(
        "INSERT INTO transfer_log(ts, provider, host, endpoint, model, purpose, local, bytes_out, bytes_in, images, payload, audio_secs, tokens_in, tokens_out, ms, ok, error)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)",
        params![
            db::now(),
            p.name,
            host,
            path,
            model,
            purpose,
            (reach_of(&p.base_url) != Reach::Internet) as i64,
            bytes_out as i64,
            bytes_in as i64,
            images as i64,
            payload,
            audio_secs,
            tokens.0,
            tokens.1,
            ms,
            err.is_none() as i64,
            err
        ],
    );
}

fn cache_enabled(state: &AppState) -> bool {
    state.settings()["ai"]["cache"].as_bool().unwrap_or(true)
}

pub fn cache_get(state: &AppState, key: &str) -> Option<String> {
    state.db().query_row("SELECT value FROM ai_cache WHERE key=?1", params![key], |r| r.get(0)).ok()
}

pub fn cache_put(state: &AppState, key: &str, value: &str) {
    let _ = state.db().execute(
        "INSERT OR REPLACE INTO ai_cache(key, value, created) VALUES (?1, ?2, ?3)",
        params![key, value, db::now()],
    );
}

pub async fn chat(state: &AppState, p: &Provider, r: ChatRequest) -> AppResult<ChatResponse> {
    let perms = state.permissions();
    check_reach(&perms, reach_of(&p.base_url))?;
    if !r.images.is_empty() && reach_of(&p.base_url) != Reach::Device {
        Permissions::require(perms.send_images, "sendImages")?;
    }
    let model = if r.vision && !p.vision_model.is_empty() { p.vision_model.clone() } else { p.model.clone() };
    if model.is_empty() {
        return Err(AppError::msg(format!("No model selected for '{}'", p.name)));
    }
    let key = cache_key(p, &model, &r);
    let use_cache = cache_enabled(state) && !r.no_cache;
    if use_cache {
        // Skips empty replies cached by older versions (reasoning models that returned no content).
        if let Some(hit) = cache_get(state, &key).and_then(|v| serde_json::from_str::<ChatResponse>(&v).ok()).filter(|h| !h.text.trim().is_empty()) {
            return Ok(ChatResponse { cached: true, ms: 0, ..hit });
        }
    }
    let _busy = super::BusyGuard::enter(&p.id);
    if p.kind == "ondevice" {
        let started = Instant::now();
        let images = r.images.iter().map(|i| i.b64.clone()).collect::<Vec<_>>();
        let n_images = images.len();
        let res = super::ondevice::generate(state, &model, &r.system, &r.user, images, r.max_tokens.max(128)).await;
        let ms = started.elapsed().as_millis() as i64;
        let payload = redacted_payload(&r);
        // Rough token counts (≈ 4 characters per token) for the usage display.
        let (ti, to) = ((r.system.len() + r.user.len()) as i64 / 4, res.as_ref().map(|t| t.len() as i64 / 4).unwrap_or(0));
        log_transfer(state, p, super::ondevice::BASE_URL, &model, &r.purpose, 0, 0, n_images, &payload, None, (ti, to), ms, res.as_ref().err().map(|e| e.to_string()).as_deref());
        let resp = ChatResponse { text: res?, tokens_in: ti, tokens_out: to, ms, cached: false, provider: p.name.clone(), model };
        // Same rule as for HTTP providers (K6): never cache an empty/unusable reply.
        if use_cache && cacheable(&resp.text, r.json) {
            cache_put(state, &key, &serde_json::to_string(&resp)?);
        }
        return Ok(resp);
    }
    let api_key = keys::get(state, &p.id);
    let max_tokens = if r.max_tokens == 0 { 512 } else { r.max_tokens };
    let (endpoint, body, headers): (String, Value, Vec<(&str, String)>) = match p.kind.as_str() {
        "ollama" => {
            let mut msg = json!({"role": "user", "content": r.user});
            if !r.images.is_empty() {
                msg["images"] = json!(r.images.iter().map(|i| i.b64.clone()).collect::<Vec<_>>());
            }
            // `think: false` – thinking models (Qwen3, Gemma 4, DeepSeek-R1 …) otherwise spend the
            // whole num_predict budget on reasoning and return an empty `content`. Checked (K36) on
            // Ollama 0.40 with a non-thinking model: accepted (only `think: true` is refused there);
            // servers that predate the field ignore unknown JSON keys.
            let mut body = json!({
                "model": model,
                "stream": false,
                "think": false,
                "messages": [{"role": "system", "content": r.system}, msg],
                "options": {"num_predict": max_tokens, "temperature": 0.1}
            });
            if r.json && p.json_mode {
                body["format"] = json!("json");
            }
            (join(&p.base_url, "api/chat"), body, vec![])
        }
        "anthropic" => {
            let mut content: Vec<Value> = r
                .images
                .iter()
                .map(|i| json!({"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": i.b64}}))
                .collect();
            content.push(json!({"type": "text", "text": r.user}));
            let body = json!({
                "model": model,
                "max_tokens": max_tokens,
                "system": r.system,
                "messages": [{"role": "user", "content": content}]
            });
            let k = api_key.clone().ok_or_else(|| AppError::msg("API key missing"))?;
            (join(&p.base_url, "v1/messages"), body, vec![("x-api-key", k), ("anthropic-version", "2023-06-01".into())])
        }
        _ => {
            let mut content: Vec<Value> = vec![json!({"type": "text", "text": r.user})];
            for i in &r.images {
                content.push(json!({"type": "image_url", "image_url": {"url": format!("data:image/jpeg;base64,{}", i.b64), "detail": p.image_detail}}));
            }
            let user = if r.images.is_empty() { json!(r.user) } else { json!(content) };
            let mut body = json!({
                "model": model,
                "max_tokens": max_tokens,
                "temperature": 0.1,
                "messages": [{"role": "system", "content": r.system}, {"role": "user", "content": user}]
            });
            if r.json && p.json_mode {
                body["response_format"] = json!({"type": "json_object"});
            }
            let mut h = vec![];
            if let Some(k) = api_key.clone() {
                if p.base_url.contains(".azure.com") {
                    h.push(("api-key", k));
                } else {
                    h.push(("Authorization", format!("Bearer {k}")));
                }
            }
            (join(&p.base_url, "chat/completions"), body, h)
        }
    };
    let payload = redacted_payload(&r);
    let body_bytes = serde_json::to_vec(&body)?;
    let started = Instant::now();
    let mut req = state
        .http
        .post(&endpoint)
        .timeout(Duration::from_secs(p.timeout_s.max(10)))
        .header("Content-Type", "application/json")
        .body(body_bytes.clone());
    for (k, v) in &headers {
        req = req.header(*k, v);
    }
    // The bool marks a reply taken from Ollama's `thinking` field (see below).
    let result: AppResult<(String, i64, i64, usize, bool)> = async {
        let resp = req.send().await?;
        let status = resp.status();
        let text = resp.text().await?;
        if !status.is_success() {
            return Err(AppError::msg(format!("HTTP {status}: {}", text.chars().take(400).collect::<String>())));
        }
        let v: Value = serde_json::from_str(&text)?;
        let mut from_thinking = false;
        let (out, ti, to) = match p.kind.as_str() {
            "ollama" => {
                let (text, thinking) = ollama_reply_text(&v);
                from_thinking = thinking;
                (text, v["prompt_eval_count"].as_i64().unwrap_or(0), v["eval_count"].as_i64().unwrap_or(0))
            }
            "anthropic" => (
                v["content"].as_array().into_iter().flatten().filter_map(|c| c["text"].as_str()).collect::<Vec<_>>().join(""),
                v["usage"]["input_tokens"].as_i64().unwrap_or(0),
                v["usage"]["output_tokens"].as_i64().unwrap_or(0),
            ),
            _ => (
                v["choices"][0]["message"]["content"].as_str().unwrap_or("").to_string(),
                v["usage"]["prompt_tokens"].as_i64().unwrap_or(0),
                v["usage"]["completion_tokens"].as_i64().unwrap_or(0),
            ),
        };
        Ok((out, ti, to, text.len(), from_thinking))
    }
    .await;
    let ms = started.elapsed().as_millis() as i64;
    match result {
        Ok((text, ti, to, bytes_in, from_thinking)) => {
            log_transfer(state, p, &endpoint, &model, &r.purpose, body_bytes.len(), bytes_in, r.images.len(), &payload, None, (ti, to), ms, None);
            let resp = ChatResponse { text, tokens_in: ti, tokens_out: to, ms, cached: false, provider: p.name.clone(), model };
            // A reply rescued from the reasoning text may be a fragment of the model's thoughts (K7):
            // use it, but don't cache it, so the next request asks again.
            if use_cache && !from_thinking && cacheable(&resp.text, r.json) {
                cache_put(state, &key, &serde_json::to_string(&resp)?);
            }
            Ok(resp)
        }
        Err(e) => {
            log_transfer(state, p, &endpoint, &model, &r.purpose, body_bytes.len(), 0, r.images.len(), &payload, None, (0, 0), ms, Some(&e.to_string()));
            Err(e)
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Segment {
    pub start: f64,
    pub end: f64,
    pub text: String,
}

/// Speech-to-text via OpenAI-compatible `/audio/transcriptions` or whisper.cpp `/inference`.
pub async fn transcribe(state: &AppState, p: &Provider, wav: Vec<u8>, language: Option<String>, purpose: &str) -> AppResult<Vec<Segment>> {
    let perms = state.permissions();
    let reach = reach_of(&p.base_url);
    check_reach(&perms, reach)?;
    if reach != Reach::Device {
        Permissions::require(perms.send_audio, "sendAudio")?;
    }
    let secs = wav.len().saturating_sub(44) as f64 / 32_000.0;
    let key = format!("stt:{}:{}:{}", p.base_url, p.stt_model, blake3::hash(&wav).to_hex());
    if cache_enabled(state) {
        if let Some(hit) = cache_get(state, &key).and_then(|v| serde_json::from_str(&v).ok()) {
            return Ok(hit);
        }
    }
    let endpoint = if p.kind == "whispercpp" { join(&p.base_url, "inference") } else { join(&p.base_url, "audio/transcriptions") };
    let bytes_out = wav.len();
    let mut form = reqwest::multipart::Form::new()
        .part("file", reqwest::multipart::Part::bytes(wav).file_name("audio.wav").mime_str("audio/wav")?)
        .text("response_format", "verbose_json");
    if !p.stt_model.is_empty() {
        form = form.text("model", p.stt_model.clone());
    }
    if let Some(l) = language.filter(|l| !l.is_empty()) {
        form = form.text("language", l);
    }
    let mut req = state.http.post(&endpoint).timeout(Duration::from_secs(p.timeout_s.max(60))).multipart(form);
    if let Some(k) = keys::get(state, &p.id) {
        req = req.bearer_auth(k);
    }
    let started = Instant::now();
    let payload = format!("[audio – WAV 16 kHz mono, {secs:.1} s, {} KB]", bytes_out / 1024);
    let result: AppResult<(Vec<Segment>, usize)> = async {
        let resp = req.send().await?;
        let status = resp.status();
        let text = resp.text().await?;
        if !status.is_success() {
            return Err(AppError::msg(format!("HTTP {status}: {}", text.chars().take(400).collect::<String>())));
        }
        let v: Value = serde_json::from_str(&text)?;
        let mut segs: Vec<Segment> = v["segments"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|s| Segment {
                start: s["start"].as_f64().unwrap_or(0.0),
                end: s["end"].as_f64().unwrap_or(0.0),
                text: s["text"].as_str().unwrap_or("").trim().to_string(),
            })
            .collect();
        if segs.is_empty() {
            if let Some(t) = v["text"].as_str() {
                segs.push(Segment { start: 0.0, end: secs, text: t.trim().to_string() });
            }
        }
        Ok((segs, text.len()))
    }
    .await;
    let ms = started.elapsed().as_millis() as i64;
    match result {
        Ok((segs, bytes_in)) => {
            log_transfer(state, p, &endpoint, &p.stt_model, purpose, bytes_out, bytes_in, 0, &payload, Some(secs), (0, 0), ms, None);
            if cache_enabled(state) {
                cache_put(state, &key, &serde_json::to_string(&segs)?);
            }
            Ok(segs)
        }
        Err(e) => {
            log_transfer(state, p, &endpoint, &p.stt_model, purpose, bytes_out, 0, 0, &payload, Some(secs), (0, 0), ms, Some(&e.to_string()));
            Err(e)
        }
    }
}

pub async fn list_models(state: &AppState, p: &Provider) -> AppResult<Vec<String>> {
    check_reach(&state.permissions(), reach_of(&p.base_url))?;
    let (url, auth): (String, Vec<(&str, String)>) = match p.kind.as_str() {
        "ollama" => (join(&p.base_url, "api/tags"), vec![]),
        "anthropic" => (
            join(&p.base_url, "v1/models"),
            keys::get(state, &p.id).map(|k| vec![("x-api-key", k), ("anthropic-version", "2023-06-01".to_string())]).unwrap_or_default(),
        ),
        "whispercpp" => return Ok(vec!["whisper".into()]),
        "ondevice" => return Ok(super::ondevice::list(state)),
        // Generative image/video services: models are chosen by id/workflow, not listed.
        "replicate" | "fal" => return Ok(Vec::new()),
        "comfyui" => (join(&p.base_url, "models/checkpoints"), vec![]),
        _ => (join(&p.base_url, "models"), keys::get(state, &p.id).map(|k| vec![("Authorization", format!("Bearer {k}"))]).unwrap_or_default()),
    };
    let mut req = state.http.get(&url).timeout(Duration::from_secs(10));
    for (k, v) in auth {
        req = req.header(k, v);
    }
    let resp = req.send().await?;
    if !resp.status().is_success() {
        return Err(AppError::msg(format!("HTTP {}", resp.status())));
    }
    let v: Value = resp.json().await?;
    let mut models: Vec<String> = if p.kind == "comfyui" {
        v.as_array().into_iter().flatten().filter_map(|m| m.as_str().map(str::to_string)).collect()
    } else if p.kind == "ollama" {
        v["models"].as_array().into_iter().flatten().filter_map(|m| m["name"].as_str().map(str::to_string)).collect()
    } else {
        v["data"].as_array().into_iter().flatten().filter_map(|m| m["id"].as_str().map(str::to_string)).collect()
    };
    models.sort();
    Ok(models)
}

/// Extracts the first JSON object/array from a model reply (models sometimes
/// wrap JSON in prose or Markdown fences).
pub fn extract_json(text: &str) -> AppResult<Value> {
    let text = strip_think(text);
    let text = text.as_str();
    if text.trim().is_empty() {
        return Err(AppError::msg("AI reply was empty (reasoning model used up its token budget?)"));
    }
    if let Ok(v) = serde_json::from_str(text.trim()) {
        return Ok(v);
    }
    let start = text.find(['{', '[']).ok_or_else(|| AppError::msg("AI reply contained no JSON"))?;
    let open = text.as_bytes()[start];
    let close = if open == b'{' { '}' } else { ']' };
    let end = text.rfind(close).ok_or_else(|| AppError::msg("AI reply contained no JSON"))?;
    serde_json::from_str(&text[start..=end]).map_err(|e| AppError::msg(format!("AI reply was not valid JSON: {e}")))
}

/// Never cache an empty or (for JSON requests) unparsable reply, or it would fail forever (K6).
fn cacheable(text: &str, json: bool) -> bool {
    !text.trim().is_empty() && (!json || extract_json(text).is_ok())
}

/// Ollama's answer: `message.content`, or – for servers that ignore `think: false` – the
/// `thinking` text. The bool says whether the fallback was used.
fn ollama_reply_text(v: &Value) -> (String, bool) {
    let content = v["message"]["content"].as_str().unwrap_or("");
    if !content.trim().is_empty() {
        return (content.to_string(), false);
    }
    match v["message"]["thinking"].as_str().filter(|t| !t.trim().is_empty()) {
        Some(t) => (t.to_string(), true),
        None => (String::new(), false),
    }
}

/// Removes `<think>…</think>` reasoning blocks that OpenAI-compatible servers
/// (oMLX, LM Studio, llama.cpp) pass through inline for reasoning models.
fn strip_think(text: &str) -> String {
    let mut out = text.to_string();
    while let Some(a) = out.find("<think>") {
        match out[a..].find("</think>") {
            Some(b) => out.replace_range(a..a + b + "</think>".len(), ""),
            None => out.truncate(a),
        }
    }
    if let Some(b) = out.find("</think>") {
        out.replace_range(..b + "</think>".len(), "");
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reach_classification() {
        assert_eq!(reach_of("http://localhost:11434"), Reach::Device);
        assert_eq!(reach_of("http://127.0.0.1:1234/v1"), Reach::Device);
        assert_eq!(reach_of("http://[::1]:8080/v1"), Reach::Device);
        assert_eq!(reach_of("http://192.168.1.20:11434"), Reach::Lan);
        assert_eq!(reach_of("http://studio.local:1234/v1"), Reach::Lan);
        assert_eq!(reach_of("https://api.openai.com/v1"), Reach::Internet);
    }

    #[test]
    fn json_extraction() {
        assert_eq!(extract_json("```json\n{\"a\":1}\n```").unwrap()["a"], 1);
        assert_eq!(extract_json("Sure! [1,2]").unwrap()[1], 2);
        assert!(extract_json("nothing").is_err());
        assert!(extract_json("").is_err());
        assert_eq!(extract_json("<think>maybe {\"x\":0}</think>\n{\"a\":2}").unwrap()["a"], 2);
        assert_eq!(extract_json("reasoning…</think>{\"a\":3}").unwrap()["a"], 3);
    }

    /// Shared with src/web/ai.vectors.test.ts (K19/K20).
    fn vectors() -> Value {
        serde_json::from_str(include_str!("../../../test-fixtures/ai-reply-vectors.json")).unwrap()
    }

    #[test]
    fn shared_vectors_strip_think() {
        for c in vectors()["stripThink"].as_array().unwrap() {
            assert_eq!(strip_think(c[0].as_str().unwrap()), c[1].as_str().unwrap(), "input {:?}", c[0]);
        }
    }

    #[test]
    fn shared_vectors_extract_json() {
        for c in vectors()["extractJson"].as_array().unwrap() {
            let got = extract_json(c[0].as_str().unwrap());
            if c[1].is_null() {
                assert!(got.is_err(), "input {:?} should fail", c[0]);
            } else {
                assert_eq!(got.unwrap(), c[1], "input {:?}", c[0]);
            }
        }
    }

    #[test]
    fn shared_vectors_ollama_reply_and_cache_rule() {
        let v = vectors();
        for c in v["ollamaReply"].as_array().unwrap() {
            assert_eq!(ollama_reply_text(&c[0]), (c[1].as_str().unwrap().to_string(), c[2].as_bool().unwrap()), "input {}", c[0]);
        }
        for c in v["cacheable"].as_array().unwrap() {
            assert_eq!(cacheable(c[0].as_str().unwrap(), c[1].as_bool().unwrap()), c[2].as_bool().unwrap(), "input {:?}", c[0]);
        }
    }

    #[test]
    fn permissions_block_remote() {
        let p = Permissions::default();
        assert!(check_reach(&p, Reach::Device).is_ok());
        assert!(check_reach(&p, Reach::Lan).is_err());
        assert!(check_reach(&p, Reach::Internet).is_err());
        let p = Permissions { network: true, ..Default::default() };
        assert!(check_reach(&p, Reach::Lan).is_ok());
        assert!(check_reach(&p, Reach::Internet).is_err());
    }
}
