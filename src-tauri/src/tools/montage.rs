// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Renders a montage plan (edit decision list) to MP4 with ffmpeg.
//! Without ffmpeg (mobile) the web view renders in real time instead.

use crate::ai::PlanItem;
use crate::error::{AppError, AppResult};
use crate::media::ffmpeg;
use crate::settings::Permissions;
use crate::state::AppState;
use serde::Deserialize;
use tauri::{AppHandle, Manager};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderOptions {
    pub output: String,
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub transition: f64,
    /// "none" | "original" | "music"
    pub audio: String,
    pub music: Option<String>,
    pub crf: u32,
}

fn s(x: &str) -> String {
    x.to_string()
}

pub fn build_args(items: &[PlanItem], o: &RenderOptions) -> Vec<String> {
    let (w, h, fps) = (o.width.max(16) & !1, o.height.max(16) & !1, o.fps.clamp(10, 60));
    let mut args: Vec<String> = Vec::new();
    for it in items {
        let len = (it.end - it.start).max(0.5);
        if it.kind == "image" {
            args.extend([s("-loop"), s("1"), s("-t"), format!("{len:.3}"), s("-i"), it.path.clone()]);
        } else {
            args.extend([s("-ss"), format!("{:.3}", it.start), s("-t"), format!("{len:.3}"), s("-i"), it.path.clone()]);
        }
    }
    let music_idx = items.len();
    if o.audio == "music" {
        if let Some(m) = &o.music {
            args.extend([s("-i"), m.clone()]);
        }
    }
    let mut f = String::new();
    for (i, _) in items.iter().enumerate() {
        f.push_str(&format!(
            "[{i}:v]scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps={fps},format=yuv420p,settb=AVTB[v{i}];"
        ));
    }
    let use_xfade = o.transition > 0.0 && items.len() > 1;
    let total: f64 = items.iter().map(|i| (i.end - i.start).max(0.5)).sum();
    if use_xfade {
        let t = o.transition.min(items.iter().map(|i| (i.end - i.start).max(0.5)).fold(f64::MAX, f64::min) / 2.0);
        let mut prev = s("v0");
        let mut offset = 0.0;
        for i in 1..items.len() {
            offset += (items[i - 1].end - items[i - 1].start).max(0.5) - t;
            let out = if i == items.len() - 1 { s("vout") } else { format!("x{i}") };
            f.push_str(&format!("[{prev}][v{i}]xfade=transition=fade:duration={t:.3}:offset={offset:.3}[{out}];"));
            prev = out;
        }
    } else {
        for i in 0..items.len() {
            f.push_str(&format!("[v{i}]"));
        }
        f.push_str(&format!("concat=n={}:v=1:a=0[vout];", items.len()));
    }
    let mut map_audio: Option<String> = None;
    match o.audio.as_str() {
        "music" if o.music.is_some() => {
            f.push_str(&format!("[{music_idx}:a]atrim=0:{total:.3},afade=t=out:st={:.3}:d=2[aout];", (total - 2.0).max(0.0)));
            map_audio = Some(s("[aout]"));
        }
        "original" if !use_xfade => {
            // Images get silence so every segment has an audio stream for concat.
            let mut parts = String::new();
            for (i, it) in items.iter().enumerate() {
                let len = (it.end - it.start).max(0.5);
                if it.kind == "image" {
                    f.push_str(&format!("anullsrc=r=48000:cl=stereo,atrim=0:{len:.3}[a{i}];"));
                } else {
                    f.push_str(&format!("[{i}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:{len:.3}[a{i}];"));
                }
                parts.push_str(&format!("[a{i}]"));
            }
            f.push_str(&format!("{parts}concat=n={}:v=0:a=1[aout];", items.len()));
            map_audio = Some(s("[aout]"));
        }
        _ => {}
    }
    let f = f.trim_end_matches(';').to_string();
    args.extend([s("-filter_complex"), f, s("-map"), s("[vout]")]);
    if let Some(a) = map_audio {
        args.extend([s("-map"), a, s("-c:a"), s("aac"), s("-b:a"), s("192k")]);
    }
    args.extend([
        s("-c:v"),
        s("libx264"),
        s("-preset"),
        s("medium"),
        s("-crf"),
        o.crf.clamp(12, 35).to_string(),
        s("-pix_fmt"),
        s("yuv420p"),
        s("-movflags"),
        s("+faststart"),
        s("-t"),
        format!("{total:.3}"),
        o.output.clone(),
    ]);
    args
}

/// AIO-4: every ffmpeg input must be an existing local file the user granted, with a media extension of the
/// expected kind. URLs and protocol prefixes (`https:`, `rtmp:`, `concat:` …) or option-like values (`-…`) never reach
/// ffmpeg – the canonical absolute path is passed instead of the string from the web view.
fn checked_input(state: &AppState, raw: &str, kinds: &[&str]) -> AppResult<String> {
    let refuse = || AppError::msg(format!("not allowed as montage input: {raw}"));
    let p = std::path::Path::new(raw);
    if raw.is_empty() || raw.starts_with('-') || raw.contains("://") || !p.is_absolute() {
        return Err(refuse());
    }
    // "scheme:…" prefixes; a Windows drive letter ("C:\") is the only colon allowed in front.
    if let Some(pos) = raw.find(':') {
        if !(cfg!(windows) && pos == 1) {
            return Err(refuse());
        }
    }
    let canon = p.canonicalize().map_err(|_| refuse())?;
    let ext = canon.extension().and_then(|e| e.to_str()).unwrap_or("");
    let kind_ok = crate::media::magic::kind_of_ext(ext).is_some_and(|k| kinds.contains(&k));
    if !canon.is_file() || !kind_ok || !state.is_path_allowed(&canon) {
        return Err(refuse());
    }
    let s = canon.to_string_lossy().into_owned();
    // Windows: canonicalize returns a verbatim "\\?\C:\…" path; ffmpeg expects the plain form.
    Ok(match s.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with("UNC") => rest.to_string(),
        _ => s,
    })
}

#[tauri::command]
pub async fn montage_render(app: AppHandle, job: Option<String>, items: Vec<PlanItem>, options: RenderOptions) -> AppResult<String> {
    if items.is_empty() {
        return Err(AppError::msg("Empty plan"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let job_id = job.unwrap_or_else(|| format!("montage-{}", uuid::Uuid::new_v4()));
        let j = state.start_job(&job_id);
        let r = render(&state, &j, items, options);
        state.finish_job(&job_id);
        r
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}

fn render(state: &AppState, j: &crate::state::Job, mut items: Vec<PlanItem>, mut options: RenderOptions) -> AppResult<String> {
    Permissions::require(state.permissions().modify_files, "modifyFiles")?;
    for it in items.iter_mut() {
        let kinds: &[&str] = if it.kind == "image" { &["image"] } else { &["video"] };
        it.path = checked_input(state, &it.path, kinds)?;
    }
    if let Some(m) = options.music.take() {
        options.music = Some(checked_input(state, &m, &["audio", "video"])?);
    }
    let ff = ffmpeg::locate(state.settings()["video"]["ffmpegPath"].as_str()).ok_or_else(|| AppError::msg("ffmpeg not available"))?;
    let has_audio = |p: &str| ffmpeg::probe(&ff, std::path::Path::new(p)).map(|x| x.has_audio).unwrap_or(false);
    let mut o = options;
    if o.audio == "original" && items.iter().any(|i| i.kind == "video" && !has_audio(&i.path)) {
        o.audio = "none".into();
    }
    // N1: render into a temporary file next to the target; the output can never overwrite one of the inputs
    // (ffmpeg -y would destroy a clip that is read at the same time) or an existing file.
    let out = std::path::Path::new(&o.output);
    state.check_write_target(out)?;
    if out.extension().and_then(|e| e.to_str()).and_then(crate::media::magic::kind_of_ext) != Some("video") {
        return Err(AppError::msg("the montage must be saved as a video file"));
    }
    let out_canon = out.canonicalize().ok();
    if items.iter().any(|i| {
        let p = std::path::Path::new(&i.path);
        p == out || (out_canon.is_some() && p.canonicalize().ok() == out_canon)
    }) {
        return Err(AppError::msg("the montage cannot be saved over one of its own clips"));
    }
    let final_out = crate::tools::fileops::unique_target(out);
    let ext = final_out.extension().map(|e| e.to_string_lossy().into_owned()).unwrap_or_else(|| "mp4".into());
    let tmp = final_out.with_extension(format!("aiomm-part.{ext}"));
    o.output = tmp.to_string_lossy().into_owned();
    let cancelled = || j.cancelled();
    if let Err(e) = ffmpeg::run_cancellable(&ff, &build_args(&items, &o), Some(&cancelled)) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    std::fs::rename(&tmp, &final_out)?;
    let final_s = final_out.to_string_lossy().into_owned();
    let _ = state.allow_path(&final_out);
    Ok(final_s)
}

/// Stores a file rendered by the web view (fallback renderer / title cards).
#[tauri::command]
pub fn save_bytes(app: AppHandle, path: String, b64: String) -> AppResult<String> {
    use base64::Engine;
    let state = app.state::<AppState>();
    Permissions::require(state.permissions().modify_files, "modifyFiles")?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|e| AppError::msg(e.to_string()))?;
    let target = crate::tools::fileops::unique_target(std::path::Path::new(&path));
    state.check_write_target(&target)?;
    // Only media and PDF files are rendered here – never scripts, executables or config files.
    let ext = target.extension().and_then(|e| e.to_str()).unwrap_or("");
    if crate::media::magic::kind_of_ext(ext).is_none() {
        return Err(AppError::msg(format!("cannot save files of type '.{ext}'")));
    }
    if let Some(p) = target.parent() {
        std::fs::create_dir_all(p)?;
    }
    std::fs::write(&target, bytes)?;
    let _ = state.allow_path(&target);
    Ok(target.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filter_graph_for_mixed_items() {
        let items = vec![
            PlanItem { id: 1, path: "/a.jpg".into(), kind: "image".into(), start: 0.0, end: 3.0, caption: String::new() },
            PlanItem { id: 2, path: "/b.mp4".into(), kind: "video".into(), start: 5.0, end: 9.0, caption: String::new() },
        ];
        let o = RenderOptions { output: "/out.mp4".into(), width: 1920, height: 1080, fps: 30, transition: 0.5, audio: "none".into(), music: None, crf: 20 };
        let args = build_args(&items, &o);
        let fc = &args[args.iter().position(|a| a == "-filter_complex").unwrap() + 1];
        assert!(fc.contains("xfade=transition=fade:duration=0.500:offset=2.500"));
        assert!(args.contains(&"-loop".to_string()));
        assert_eq!(args.last().unwrap(), "/out.mp4");
    }

    #[test]
    fn inputs_must_be_granted_local_media_files() {
        let root = std::env::temp_dir().join(format!("aiomm-montage-{}", uuid::Uuid::new_v4()));
        let data = root.join("data");
        let media = root.join("media");
        let other = root.join("other");
        for d in [&data, &media, &other] {
            std::fs::create_dir_all(d).unwrap();
        }
        let clip = media.join("a.mp4");
        let secret = other.join("b.mp4");
        std::fs::write(&clip, "x").unwrap();
        std::fs::write(&secret, "x").unwrap();
        let st = AppState::new(crate::db::open(&data.join("test.db")).unwrap(), data).unwrap();
        st.allow_path(&media).unwrap();
        assert!(checked_input(&st, &clip.to_string_lossy(), &["video"]).is_ok());
        assert!(checked_input(&st, &clip.to_string_lossy(), &["image"]).is_err(), "wrong kind");
        assert!(checked_input(&st, &secret.to_string_lossy(), &["video"]).is_err(), "not granted");
        for bad in ["https://host/x.mp4", "rtmp://host/live", "concat:/a.mp4|/b.mp4", "-i", "a.mp4", ""] {
            assert!(checked_input(&st, bad, &["video"]).is_err(), "{bad} must be refused");
        }
        std::fs::remove_dir_all(&root).ok();
    }
}
