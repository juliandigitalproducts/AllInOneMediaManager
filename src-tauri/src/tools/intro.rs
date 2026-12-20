// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Intro detection and cutting.
//!
//! Series mode: videos of the same series/channel share an identical opening
//! sequence. Each video gets a dense perceptual-hash timeline of its first
//! minutes; for every pair the longest run of matching frames (at any time
//! offset) is searched. A segment confirmed by enough other videos is the intro.
//! Single mode: the first fade-to-black after a minimum duration ends the intro.

use crate::ai::client;
use crate::db;
use crate::error::{AppError, AppResult};
use crate::media::ffmpeg;
use crate::media::hash::{self, BitHash, THUMB};
use crate::media::imageproc;
use crate::scan::SubmittedFrame;
use crate::settings::Permissions;
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, State};

#[derive(Serialize, Deserialize, Clone)]
struct Timeline {
    interval: f64,
    frames: Vec<(String, f32, f32)>, // (pHash hex, luma, flatness)
}

fn timeline_key(id: i64, window: f64, interval: f64) -> String {
    format!("intro:{id}:{window:.0}:{interval:.2}")
}

/// Builds the timeline with ffmpeg. Returns false when the web view must supply frames.
#[tauri::command]
pub async fn intro_timeline(app: AppHandle, id: i64, window: f64, interval: f64) -> AppResult<bool> {
    let state = app.state::<AppState>();
    let key = timeline_key(id, window, interval);
    if client::cache_get(&state, &key).is_some() {
        return Ok(true);
    }
    let Some(ff) = ffmpeg::locate(state.settings()["video"]["ffmpegPath"].as_str()) else { return Ok(false) };
    let item = db::media_by_id(&state.db(), id)?.ok_or_else(|| AppError::msg("unknown media"))?;
    // Let the web view try a different decoder if FFmpeg cannot read this video.
    let Ok(frames) = tauri::async_runtime::spawn_blocking(move || ffmpeg::frames_dense(&ff, Path::new(&item.path), 0.0, window, interval, THUMB as u32))
        .await
        .map_err(|e| AppError::msg(e.to_string()))? else { return Ok(false) };
    if frames.is_empty() {
        return Ok(false);
    }
    store(&state, &key, interval, frames.iter().map(|(t, rgb)| hash::frame_signature(rgb, *t, false)).collect());
    Ok(true)
}

fn store(state: &AppState, key: &str, interval: f64, sigs: Vec<hash::FrameSig>) {
    let tl = Timeline { interval, frames: sigs.into_iter().map(|s| (s.ph, s.luma, s.flat)).collect() };
    if let Ok(json) = serde_json::to_string(&tl) {
        client::cache_put(state, key, &json);
    }
}

#[tauri::command]
pub fn intro_submit_frames(state: State<'_, AppState>, id: i64, window: f64, interval: f64, frames: Vec<SubmittedFrame>) -> AppResult<()> {
    let mut sigs = Vec::with_capacity(frames.len());
    for f in &frames {
        let rgb = imageproc::decode_rgb_b64(&f.rgb, THUMB * THUMB * 3)?;
        sigs.push(hash::frame_signature(&rgb, f.t, false));
    }
    store(&state, &timeline_key(id, window, interval), interval, sigs);
    Ok(())
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct IntroOptions {
    pub ids: Vec<i64>,
    pub window: f64,
    pub interval: f64,
    pub max_distance: u32,
    pub min_intro: f64,
    pub max_intro: f64,
    pub min_support: f64,
    /// "series" | "single"
    pub mode: String,
    pub black_luma: f32,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct IntroResult {
    pub id: i64,
    pub path: String,
    pub duration: Option<f64>,
    pub start: f64,
    pub end: f64,
    pub confidence: f64,
    pub support: usize,
    pub found: bool,
}

/// Longest run of consecutive matching frames between two timelines at any offset.
/// Returns (startA, startB, length) in frames.
pub fn longest_common_run(a: &[(BitHash, bool)], b: &[(BitHash, bool)], max_d: u32) -> (usize, usize, usize) {
    let mut best = (0, 0, 0);
    let (na, nb) = (a.len() as isize, b.len() as isize);
    for off in -(nb - 1)..na {
        let (mut run, mut run_start, mut informative) = (0usize, 0isize, 0usize);
        let i0 = off.max(0);
        let mut i = i0;
        while i < na && i - off < nb {
            let j = i - off;
            let (fa, fb) = (&a[i as usize], &b[j as usize]);
            // Flat (black) frames may continue a run but never start one.
            let m = if fa.1 || fb.1 { fa.1 && fb.1 && run > 0 } else { fa.0.hamming(&fb.0) <= max_d };
            if m {
                if run == 0 {
                    run_start = i;
                    informative = 0;
                }
                run += 1;
                if !fa.1 {
                    informative += 1;
                }
                if informative >= 2 && run > best.2 {
                    best = (run_start as usize, (run_start - off) as usize, run);
                }
            } else {
                run = 0;
            }
            i += 1;
        }
    }
    best
}

fn load_timeline(state: &AppState, id: i64, o: &IntroOptions) -> Option<Timeline> {
    client::cache_get(state, &timeline_key(id, o.window, o.interval)).and_then(|s| serde_json::from_str(&s).ok())
}

pub fn detect(state: &AppState, o: &IntroOptions) -> AppResult<Vec<IntroResult>> {
    let items = db::media_by_ids(&state.db(), &o.ids)?;
    /// (hash, is_flat, luma) per sampled second.
    type Frames = Vec<(BitHash, bool, f32)>;
    let timelines: Vec<(db::MediaItem, Option<Frames>)> = items
        .into_iter()
        .map(|m| {
            let tl = load_timeline(state, m.id, o).map(|t| {
                t.frames
                    .iter()
                    .map(|(h, luma, flat)| (BitHash::from_hex(h).unwrap_or(BitHash(vec![0])), *flat < 4.0, *luma))
                    .collect::<Vec<_>>()
            });
            (m, tl)
        })
        .collect();
    let mut out = Vec::new();
    for (i, (m, tl)) in timelines.iter().enumerate() {
        let base = IntroResult { id: m.id, path: m.path.clone(), duration: m.duration, start: 0.0, end: 0.0, confidence: 0.0, support: 0, found: false };
        let Some(tl) = tl else {
            out.push(base);
            continue;
        };
        if o.mode == "single" {
            let first = (o.min_intro / o.interval).ceil() as usize;
            let max = (o.max_intro / o.interval).ceil() as usize;
            let hit = (first..tl.len().min(max)).find(|&k| tl[k].2 <= o.black_luma && tl[k].1);
            out.push(match hit {
                Some(k) => {
                    let end_k = (k..tl.len()).find(|&e| !(tl[e].2 <= o.black_luma && tl[e].1)).unwrap_or(k);
                    IntroResult { end: end_k as f64 * o.interval, confidence: 0.5, found: true, ..base }
                }
                None => base,
            });
            continue;
        }
        let a: Vec<(BitHash, bool)> = tl.iter().map(|f| (f.0.clone(), f.1)).collect();
        let mut runs: Vec<(f64, f64)> = Vec::new();
        for (j, (_, other)) in timelines.iter().enumerate() {
            if i == j {
                continue;
            }
            let Some(other) = other else { continue };
            let b: Vec<(BitHash, bool)> = other.iter().map(|f| (f.0.clone(), f.1)).collect();
            let (sa, _, len) = longest_common_run(&a, &b, o.max_distance);
            let secs = len as f64 * o.interval;
            if secs >= o.min_intro && secs <= o.max_intro {
                runs.push((sa as f64 * o.interval, (sa + len) as f64 * o.interval));
            }
        }
        let others = timelines.iter().filter(|(_, t)| t.is_some()).count().saturating_sub(1).max(1);
        // Cluster runs by their end time (±2 intervals) and take the best-supported cluster.
        let mut best: Option<(usize, f64, f64)> = None;
        for &(_, e) in &runs {
            let members: Vec<&(f64, f64)> = runs.iter().filter(|r| (r.1 - e).abs() <= 2.0 * o.interval).collect();
            let mut starts: Vec<f64> = members.iter().map(|r| r.0).collect();
            let mut ends: Vec<f64> = members.iter().map(|r| r.1).collect();
            starts.sort_by(|x, y| x.partial_cmp(y).unwrap_or(std::cmp::Ordering::Equal));
            ends.sort_by(|x, y| x.partial_cmp(y).unwrap_or(std::cmp::Ordering::Equal));
            let cand = (members.len(), starts[starts.len() / 2], ends[ends.len() / 2]);
            if best.map(|b| cand.0 > b.0).unwrap_or(true) {
                best = Some(cand);
            }
        }
        out.push(match best {
            Some((support, s, e)) if support as f64 / others as f64 >= o.min_support => IntroResult {
                start: if s <= o.interval * 2.0 { 0.0 } else { s },
                end: e,
                confidence: support as f64 / others as f64,
                support,
                found: true,
                ..base
            },
            _ => base,
        });
    }
    Ok(out)
}

#[tauri::command]
pub async fn intro_detect(app: AppHandle, options: IntroOptions) -> AppResult<Vec<IntroResult>> {
    tauri::async_runtime::spawn_blocking(move || detect(&app.state::<AppState>(), &options))
        .await
        .map_err(|e| AppError::msg(e.to_string()))?
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CutItem {
    pub id: i64,
    pub start: f64,
    pub end: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CutOptions {
    /// "copy" (lossless, keyframe-aligned) | "reencode" (frame-exact)
    pub mode: String,
    pub suffix: String,
    pub output_dir: Option<String>,
    pub crf: u32,
    pub rights_confirmed: bool,
}

pub fn output_path(src: &Path, suffix: &str, dir: Option<&str>, ext: Option<&str>) -> PathBuf {
    let stem = src.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let ext = ext.map(str::to_string).or_else(|| src.extension().map(|e| e.to_string_lossy().into_owned())).unwrap_or_else(|| "mp4".into());
    let dir = dir.filter(|d| !d.is_empty()).map(PathBuf::from).or_else(|| src.parent().map(Path::to_path_buf)).unwrap_or_default();
    crate::tools::fileops::unique_target(&dir.join(format!("{stem}{suffix}.{ext}")))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CutResult {
    pub id: i64,
    pub output: Option<String>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn intro_cut(app: AppHandle, job: String, items: Vec<CutItem>, options: CutOptions) -> AppResult<Vec<CutResult>> {
    if !options.rights_confirmed {
        return Err(AppError::msg("Please confirm that you hold the necessary rights"));
    }
    // AIO-5: the suffix becomes part of the file name – no path separators or "..".
    crate::tools::fileops::validate_suffix(&options.suffix)?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        Permissions::require(state.permissions().modify_files, "modifyFiles")?;
        // An explicit output folder must be one the user granted (desktop); the default is the source's own folder.
        if let Some(d) = options.output_dir.as_deref().filter(|d| !d.is_empty()) {
            if !cfg!(mobile) && !state.is_path_allowed(Path::new(d)) {
                return Err(AppError::msg(format!("output folder not granted: {d}")));
            }
        }
        let ff = ffmpeg::locate(state.settings()["video"]["ffmpegPath"].as_str()).ok_or_else(|| AppError::msg("ffmpeg not available"))?;
        let j = state.start_job(&job);
        let mut out = Vec::new();
        for (k, it) in items.iter().enumerate() {
            if j.cancelled() {
                break;
            }
            // A failed lookup is a per-item error; returning early would leave the job registered (N9).
            let m = match db::media_by_id(&state.db(), it.id) {
                Ok(Some(m)) => m,
                Ok(None) => continue,
                Err(e) => {
                    out.push(CutResult { id: it.id, output: None, error: Some(e.to_string()) });
                    continue;
                }
            };
            j.progress(&app, "cut", k, items.len(), &m.path);
            let src = PathBuf::from(&m.path);
            let dst = output_path(&src, &options.suffix, options.output_dir.as_deref(), None);
            // The output folder is not granted as a whole any more (it came from the web view, not a dialog); it only
            // has to be a writable non-system folder, and each finished cut is granted below.
            if let Err(e) = state.check_write_target(&dst) {
                out.push(CutResult { id: it.id, output: None, error: Some(e.to_string()) });
                continue;
            }
            let cancelled = || j.cancelled();
            let r = cut_one(&ff, &src, &dst, it.start, it.end, m.duration.unwrap_or(0.0), &options, &cancelled);
            if r.is_ok() {
                let _ = state.allow_path(&dst);
            }
            out.push(CutResult { id: it.id, output: r.as_ref().ok().map(|_| dst.to_string_lossy().into_owned()), error: r.err().map(|e| e.to_string()) });
        }
        state.finish_job(&job);
        Ok(out)
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}

fn codec_args(o: &CutOptions) -> Vec<String> {
    if o.mode == "reencode" {
        ["-c:v", "libx264", "-preset", "medium", "-crf", &o.crf.clamp(10, 35).to_string(), "-c:a", "aac", "-b:a", "192k"]
            .iter()
            .map(|s| s.to_string())
            .collect()
    } else {
        ["-c", "copy", "-avoid_negative_ts", "make_zero"].iter().map(|s| s.to_string()).collect()
    }
}

pub fn sanitize_for_concat(p: &str) -> AppResult<String> {
    if p.contains('\n') || p.contains('\r') || p.contains('\0') {
        return Err(AppError::msg("invalid characters in file path for concat"));
    }
    Ok(format!("file '{}'", p.replace('\'', "'\\''")))
}

#[allow(clippy::too_many_arguments)]
fn cut_one(ff: &ffmpeg::Tools, src: &Path, dst: &Path, start: f64, end: f64, dur: f64, o: &CutOptions, cancel: &dyn Fn() -> bool) -> AppResult<()> {
    let s = |x: &str| x.to_string();
    // AIO-6: a cancelled job kills the running ffmpeg instead of waiting for the current file to finish.
    let run = |args: &[String]| ffmpeg::run_cancellable(ff, args, Some(cancel));
    let src_s = src.to_string_lossy().into_owned();
    let dst_s = dst.to_string_lossy().into_owned();
    if start <= 0.05 {
        let mut args = vec![s("-ss"), format!("{end:.3}"), s("-i"), src_s, s("-map"), s("0")];
        args.extend(codec_args(o));
        args.push(dst_s);
        return run(&args);
    }
    // Intro in the middle: keep [0,start] and [end,dur], joined by the concat demuxer.
    // N10: a fresh, uniquely named work folder – the old "<name>.parts" could be an existing folder of the user,
    // which remove_dir_all below would have deleted.
    let tmp = dst.with_file_name(format!(".aiomm-intro-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&tmp)?;
    let raw_ext = src.extension().map(|e| e.to_string_lossy().into_owned()).unwrap_or_else(|| "mp4".into());
    let safe_ext: String = raw_ext.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
    let safe_ext = if safe_ext.is_empty() { "mp4".to_string() } else { safe_ext };
    let p1_rel = format!("a.{safe_ext}");
    let p2_rel = format!("b.{safe_ext}");
    let p1 = tmp.join(&p1_rel);
    let p2 = tmp.join(&p2_rel);
    let mut a1 = vec![s("-i"), src_s.clone(), s("-t"), format!("{start:.3}"), s("-map"), s("0")];
    a1.extend(codec_args(o));
    a1.push(p1.to_string_lossy().into_owned());
    let mut a2 = vec![s("-ss"), format!("{end:.3}"), s("-i"), src_s];
    if dur > end {
        a2.extend([s("-t"), format!("{:.3}", dur - end)]);
    }
    a2.extend([s("-map"), s("0")]);
    a2.extend(codec_args(o));
    a2.push(p2.to_string_lossy().into_owned());
    let list = tmp.join("list.txt");
    let line1 = sanitize_for_concat(&p1_rel)?;
    let line2 = sanitize_for_concat(&p2_rel)?;
    let result = run(&a1)
        .and_then(|_| run(&a2))
        .and_then(|_| std::fs::write(&list, format!("{line1}\n{line2}\n")).map_err(AppError::from))
        .and_then(|_| {
            run(&[s("-f"), s("concat"), s("-i"), list.to_string_lossy().into_owned(), s("-c"), s("copy"), dst_s])
        });
    let _ = std::fs::remove_dir_all(&tmp);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tl(seq: &[u64]) -> Vec<(BitHash, bool)> {
        seq.iter().map(|&v| (BitHash(vec![v]), false)).collect()
    }

    #[test]
    fn finds_shared_intro_with_offset() {
        let intro = [0xAAAA_0000u64, 0x0F0F_F0F0, 0x1234_5678, 0xFFFF_0000, 0x0000_FFFF];
        let a: Vec<u64> = [&[0x1111u64, 0x2222][..], &intro, &[0x9999_9999_9999]].concat();
        let b: Vec<u64> = [&intro[..], &[0x7777_7777_7777_7777, 0x3333_0000_3333]].concat();
        let (sa, sb, len) = longest_common_run(&tl(&a), &tl(&b), 0);
        assert_eq!((sa, sb, len), (2, 0, 5));
    }

    #[test]
    fn sanitize_for_concat_escapes_and_rejects_newlines() {
        assert_eq!(sanitize_for_concat("video.mp4").unwrap(), "file 'video.mp4'");
        assert_eq!(sanitize_for_concat("clip's name.mp4").unwrap(), "file 'clip'\\''s name.mp4'");
        assert!(sanitize_for_concat("video\nfile.mp4").is_err());
        assert!(sanitize_for_concat("video\rfile.mp4").is_err());
        assert!(sanitize_for_concat("video\0file.mp4").is_err());
    }
}
