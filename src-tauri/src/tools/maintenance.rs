// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! File care: integrity checks, repairs and metadata completion.
//! Repairs always write a new file; the original is only moved to the trash
//! when the user enabled "replace originals" (and permitted deleting).

use crate::db::{self, MediaItem};
use crate::error::{AppError, AppResult};
use crate::media::{exif, ffmpeg, imageproc, magic};
use crate::settings::Permissions;
use crate::state::AppState;
use crate::tools::fileops::{self, unique_target};
use chrono::{TimeZone, Utc};
use rayon::prelude::*;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase", default)]
pub struct CheckOptions {
    pub roots: Vec<String>,
    pub decode: bool,
    pub extension: bool,
    pub empty: bool,
    pub dates: bool,
    pub gps: bool,
    pub deep_video: bool,
    pub date_tolerance_h: f64,
    /// UltraFast: structural checks only (end markers, headers) instead of a full decode.
    pub quick: bool,
}

impl Default for CheckOptions {
    fn default() -> Self {
        Self { roots: vec![], decode: true, extension: true, empty: true, dates: true, gps: false, deep_video: false, date_tolerance_h: 24.0, quick: false }
    }
}

/// Cheap structural test: reads only the last bytes (JPEG EOI, PNG IEND, GIF
/// trailer) or the header of other formats. Returns the issue kind and detail.
fn quick_image_check(path: &Path, ext: &str) -> Option<(&'static str, String)> {
    use std::io::{Read, Seek, SeekFrom};
    let tail = (|| -> std::io::Result<Vec<u8>> {
        let mut f = std::fs::File::open(path)?;
        let n = f.metadata()?.len().min(64);
        let mut tail = vec![0u8; n as usize];
        f.seek(SeekFrom::End(-(n as i64)))?;
        f.read_exact(&mut tail)?;
        Ok(tail)
    })();
    let tail = match tail {
        Ok(t) => t,
        Err(e) => return Some(("decode", e.to_string())),
    };
    match ext {
        // Motion Photos / JPEGs with a trailer have data after the image end: decide on the whole file (M4).
        "jpg" | "jpeg" | "jpe" if !tail.windows(2).any(|w| w == [0xFF, 0xD9])
            && std::fs::read(path).map(|b| jpeg_looks_truncated(&b)).unwrap_or(true) =>
            Some(("truncated", "JPEG end marker (FFD9) missing".into())),
        "png" if !tail.windows(4).any(|w| w == b"IEND") => Some(("truncated", "PNG end chunk (IEND) missing".into())),
        "gif" if tail.last() != Some(&0x3B) => Some(("truncated", "GIF trailer missing".into())),
        "jpg" | "jpeg" | "jpe" | "png" | "gif" => None,
        _ => image::image_dimensions(path).err().map(|e| ("decode", e.to_string())),
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Issue {
    pub media: MediaItem,
    /// empty | extension | truncated | decode | video | noDate | dateMismatch | gps | needsWebview
    pub kind: String,
    pub detail: String,
    /// Repair actions applicable to this issue.
    pub fixes: Vec<String>,
}

fn issue(m: &MediaItem, kind: &str, detail: impl Into<String>, fixes: &[&str]) -> Issue {
    Issue { media: m.clone(), kind: kind.into(), detail: detail.into(), fixes: fixes.iter().map(|s| s.to_string()).collect() }
}

fn check_one(m: &MediaItem, o: &CheckOptions, ff: Option<&ffmpeg::Tools>) -> Vec<Issue> {
    let mut v = Vec::new();
    let path = Path::new(&m.path);
    if o.empty && m.size == 0 {
        v.push(issue(m, "empty", "0 bytes", &["trash"]));
        return v;
    }
    if o.extension {
        if let Some(real) = magic::sniff(path) {
            if !magic::same_family(real, &m.ext) {
                v.push(issue(m, "extension", format!(".{} → .{real}", m.ext), &["fixExtension"]));
            }
        }
    }
    if o.decode {
        if m.kind == "image" && magic::RUST_DECODABLE.contains(&m.ext.as_str()) && o.quick {
            if let Some((kind, detail)) = quick_image_check(path, &m.ext) {
                let fixes: &[&str] = if kind == "truncated" { &["reencodeImage"] } else { &["reencodeImage", "trash"] };
                v.push(issue(m, kind, detail, fixes));
            }
        } else if m.kind == "image" && magic::RUST_DECODABLE.contains(&m.ext.as_str()) {
            if matches!(m.ext.as_str(), "jpg" | "jpeg" | "jpe") {
                if let Ok(bytes) = std::fs::read(path) {
                    if jpeg_looks_truncated(&bytes) {
                        v.push(issue(m, "truncated", "JPEG end marker (FFD9) missing", &["reencodeImage"]));
                    }
                }
            }
            if let Err(e) = imageproc::open(path) {
                v.push(issue(m, "decode", e.to_string(), &["reencodeImage", "trash"]));
            }
        } else if m.kind == "video" {
            match ff {
                Some(t) if o.deep_video && !o.quick => {
                    if let Ok(errs) = ffmpeg::verify(t, path) {
                        if !errs.is_empty() {
                            v.push(issue(m, "video", errs.join("\n"), &["remuxVideo", "reencodeVideo", "trash"]));
                        }
                    }
                }
                Some(t) => {
                    if let Err(e) = ffmpeg::probe(t, path) {
                        v.push(issue(m, "video", e.to_string(), &["remuxVideo", "reencodeVideo", "trash"]));
                    }
                }
                None => {
                    if let Some(e) = &m.decode_error {
                        v.push(issue(m, "video", e.clone(), &["trash"]));
                    }
                }
            }
        }
    }
    if o.dates {
        let name_date = path.file_name().and_then(|n| exif::date_from_filename(&n.to_string_lossy()));
        match m.taken_at {
            None => v.push(issue(m, "noDate", "", &["setDateFromMtime"])),
            // M2: taken_at is a wall clock, mtime a real instant – compare both as wall clock.
            Some(t) if (t - crate::tools::library::wall_clock(m.mtime)).abs() as f64 > o.date_tolerance_h * 3600.0 => {
                let when = Utc.timestamp_opt(t, 0).single().map(|d| d.format("%Y-%m-%d %H:%M").to_string()).unwrap_or_default();
                v.push(issue(m, "dateMismatch", when, &["setMtime"]));
            }
            _ => {}
        }
        if m.kind == "image" && m.taken_at.is_some() && name_date == m.taken_at && exif::read(path).taken_at.is_none() {
            v.push(issue(m, "noExifDate", "", &["writeExifDate"]));
        }
    }
    if o.gps && m.gps_lat.is_some() {
        v.push(issue(m, "gps", format!("{:.4}, {:.4}", m.gps_lat.unwrap_or(0.0), m.gps_lon.unwrap_or(0.0)), &["stripGps"]));
    }
    v
}

#[tauri::command]
pub async fn maint_check(app: AppHandle, job: String, options: CheckOptions) -> AppResult<Vec<Issue>> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let j = state.start_job(&job);
        // N9: the job entry is released also when reading the library fails.
        let items = match db::media_under(&state.db(), &options.roots) {
            Ok(v) => v,
            Err(e) => {
                state.finish_job(&job);
                return Err(e);
            }
        };
        let ff = ffmpeg::locate(state.settings()["video"]["ffmpegPath"].as_str());
        let done = std::sync::atomic::AtomicUsize::new(0);
        let n = items.len();
        let issues: Vec<Issue> = items
            .par_iter()
            .flat_map_iter(|m| {
                if j.cancelled() {
                    return Vec::new().into_iter();
                }
                let k = done.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                if k.is_multiple_of(20) {
                    j.progress(&app, "check", k, n, &m.path);
                }
                check_one(m, &options, ff.as_ref()).into_iter()
            })
            .collect();
        // On cancel the issues found so far are returned, not discarded.
        state.finish_job(&job);
        Ok(issues)
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Repair {
    pub id: i64,
    pub action: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepairOptions {
    pub replace_originals: bool,
    pub suffix: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepairResult {
    pub id: i64,
    pub action: String,
    pub ok: bool,
    pub output: Option<String>,
    pub error: Option<String>,
}

fn sibling(src: &Path, suffix: &str, ext: &str) -> PathBuf {
    let stem = src.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    unique_target(&src.with_file_name(format!("{stem}{suffix}.{ext}")))
}

/**
 * M4: a JPEG is only "truncated" when it has no image end (FFD9) at all. Motion Photos (Pixel/Samsung append an MP4
 * after the image), XMP/"GCamera" containers and other trailers end with foreign data – they are complete.
 */
pub(crate) fn jpeg_looks_truncated(bytes: &[u8]) -> bool {
    if bytes.len() < 4 {
        return true;
    }
    let tail = &bytes[bytes.len().saturating_sub(64)..];
    if tail.windows(2).any(|w| w == [0xFF, 0xD9]) {
        return false;
    }
    let has_eoi = bytes.windows(2).any(|w| w == [0xFF, 0xD9]);
    let has = |needle: &[u8]| bytes.windows(needle.len()).any(|w| w == needle);
    let motion_photo = has(b"MotionPhoto") || has(b"GCamera:Motion") || has(b"ftyp");
    !(has_eoi || motion_photo)
}

fn set_mtime(path: &Path, ts: i64) -> AppResult<()> {
    filetime::set_file_mtime(path, filetime::FileTime::from_unix_time(ts, 0))?;
    Ok(())
}

/**
 * M3: metadata writers change files in place. They now work on a copy next to the original; only when the edit
 * succeeded and the result is a non-empty file does the copy replace the original (rename, same folder). A crash,
 * power loss or a parser error therefore never damages the original. The modification time is kept.
 */
pub fn edit_atomically(path: &Path, edit: impl FnOnce(&Path) -> AppResult<()>) -> AppResult<()> {
    let dir = path.parent().unwrap_or_else(|| Path::new("."));
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    // Same extension as the original, so format detection of the metadata library still works.
    let ext = path.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    let tmp = dir.join(format!(".{name}.aiomm-edit-{}{ext}", std::process::id()));
    let result = (|| {
        std::fs::copy(path, &tmp)?;
        edit(&tmp)?;
        if std::fs::metadata(&tmp)?.len() == 0 {
            return Err(AppError::msg("metadata edit produced an empty file"));
        }
        std::fs::File::open(&tmp)?.sync_all()?;
        if let Ok(meta) = std::fs::metadata(path) {
            let _ = filetime::set_file_mtime(&tmp, filetime::FileTime::from_last_modification_time(&meta));
        }
        std::fs::rename(&tmp, path)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result
}

fn write_exif_date(path: &Path, ts: i64) -> AppResult<()> {
    let when = Utc.timestamp_opt(ts, 0).single().ok_or_else(|| AppError::msg("invalid date"))?.format("%Y:%m:%d %H:%M:%S").to_string();
    edit_atomically(path, |p| {
        let mut md = little_exif::metadata::Metadata::new_from_path(p).unwrap_or_else(|_| little_exif::metadata::Metadata::new());
        md.set_tag(little_exif::exif_tag::ExifTag::DateTimeOriginal(when.clone()));
        md.set_tag(little_exif::exif_tag::ExifTag::CreateDate(when));
        md.write_to_file(p)?;
        Ok(())
    })
}

pub fn strip_gps(path: &Path) -> AppResult<()> {
    edit_atomically(path, |p| {
        let mut md = little_exif::metadata::Metadata::new_from_path(p)?;
        for tag in 0x0000u16..=0x001F {
            md.remove_tag_by_hex_group(tag, little_exif::ifd::ExifTagGroup::GPS);
        }
        md.write_to_file(p)?;
        Ok(())
    })
}

fn repair_one(state: &AppState, m: &MediaItem, action: &str, o: &RepairOptions, ff: Option<&ffmpeg::Tools>) -> AppResult<Option<String>> {
    let src = PathBuf::from(&m.path);
    let ff_req = || ff.ok_or_else(|| AppError::msg("ffmpeg not available"));
    let finish = |out: PathBuf| -> AppResult<Option<String>> {
        let out_s = out.to_string_lossy().into_owned();
        if o.replace_originals {
            let res = fileops::apply(state, &[fileops::Action { op: fileops::Op::Trash, src: m.path.clone(), dst: None }])?;
            if let Some((_, e)) = res.failed.first() {
                return Err(AppError::msg(e.clone()));
            }
        }
        Ok(Some(out_s))
    };
    match action {
        "fixExtension" => {
            let real = magic::sniff(&src).ok_or_else(|| AppError::msg("unknown type"))?;
            let dst = src.with_extension(real);
            let res = fileops::apply(state, &[fileops::Action { op: fileops::Op::Rename, src: m.path.clone(), dst: Some(dst.to_string_lossy().into_owned()) }])?;
            match res.failed.first() {
                Some((_, e)) => Err(AppError::msg(e.clone())),
                None => Ok(Some(dst.to_string_lossy().into_owned())),
            }
        }
        "reencodeImage" => {
            let img = imageproc::open(&src).or_else(|e| {
                let t = ff.ok_or(e)?;
                let tmp = sibling(&src, ".tmp", "png");
                ffmpeg::run(t, &["-i".into(), m.path.clone(), "-frames:v".into(), "1".into(), tmp.to_string_lossy().into_owned()])?;
                let r = imageproc::open(&tmp);
                let _ = std::fs::remove_file(&tmp);
                r
            })?;
            let ext = if m.ext == "png" { "png" } else { "jpg" };
            let out = sibling(&src, &o.suffix, ext);
            let written: AppResult<()> = if ext == "jpg" {
                std::fs::File::create(&out).map_err(AppError::from).and_then(|mut f| {
                    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut f, 95).encode_image(&img.to_rgb8()).map_err(AppError::from)
                })
            } else {
                img.save(&out).map_err(AppError::from)
            };
            // A failed encode (full disk …) must not leave a half-written "repaired" file behind.
            if let Err(e) = written {
                let _ = std::fs::remove_file(&out);
                return Err(e);
            }
            // M4: keep the original's EXIF (camera, GPS, orientation …) in the repaired copy, not only the date.
            if let Ok(md) = little_exif::metadata::Metadata::new_from_path(&src) {
                let _ = md.write_to_file(&out);
            }
            if let Some(ts) = m.taken_at {
                let _ = write_exif_date(&out, ts);
            }
            finish(out)
        }
        "remuxVideo" => {
            let out = sibling(&src, &o.suffix, &m.ext);
            ffmpeg::run(ff_req()?, &["-err_detect".into(), "ignore_err".into(), "-i".into(), m.path.clone(), "-map".into(), "0".into(), "-c".into(), "copy".into(), out.to_string_lossy().into_owned()])?;
            finish(out)
        }
        "reencodeVideo" => {
            let out = sibling(&src, &o.suffix, "mp4");
            ffmpeg::run(
                ff_req()?,
                &[
                    "-err_detect", "ignore_err", "-i", &m.path, "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
                ]
                .iter()
                .map(|s| s.to_string())
                .chain([out.to_string_lossy().into_owned()])
                .collect::<Vec<_>>(),
            )?;
            finish(out)
        }
        "setMtime" => {
            // M2: the capture date is a wall clock; the file time must be the matching real instant.
            let taken = m.taken_at.ok_or_else(|| AppError::msg("no capture date"))?;
            set_mtime(&src, crate::tools::library::from_wall_clock(taken))?;
            Ok(None)
        }
        "setDateFromMtime" => {
            // M2: store and write the local wall clock of the file time (EXIF has no time zone), not the UTC instant.
            let wall = crate::tools::library::wall_clock(m.mtime);
            state.db().execute("UPDATE media SET taken_at=?2 WHERE id=?1", params![m.id, wall])?;
            if m.kind == "image" && matches!(m.ext.as_str(), "jpg" | "jpeg" | "png" | "webp" | "tif" | "tiff") {
                write_exif_date(&src, wall)?;
                set_mtime(&src, m.mtime)?;
            }
            Ok(None)
        }
        "writeExifDate" => {
            write_exif_date(&src, m.taken_at.ok_or_else(|| AppError::msg("no date"))?)?;
            Ok(None)
        }
        "stripGps" => {
            strip_gps(&src)?;
            state.db().execute("UPDATE media SET gps_lat=NULL, gps_lon=NULL WHERE id=?1", params![m.id])?;
            Ok(None)
        }
        "trash" => {
            let res = fileops::apply(state, &[fileops::Action { op: fileops::Op::Trash, src: m.path.clone(), dst: None }])?;
            match res.failed.first() {
                Some((_, e)) => Err(AppError::msg(e.clone())),
                None => Ok(None),
            }
        }
        other => Err(AppError::msg(format!("unknown repair '{other}'"))),
    }
}

#[tauri::command]
pub async fn maint_repair(app: AppHandle, job: String, repairs: Vec<Repair>, options: RepairOptions) -> AppResult<Vec<RepairResult>> {
    // AIO-5: the suffix ends up in a file name next to the original – no path parts.
    crate::tools::fileops::validate_suffix(&options.suffix)?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        Permissions::require(state.permissions().modify_files, "modifyFiles")?;
        let ff = ffmpeg::locate(state.settings()["video"]["ffmpegPath"].as_str());
        let j = state.start_job(&job);
        let mut out = Vec::new();
        for (k, r) in repairs.iter().enumerate() {
            if j.cancelled() {
                break;
            }
            // A failed lookup is a per-item error; returning early would leave the job registered (N9).
            let m = match db::media_by_id(&state.db(), r.id) {
                Ok(Some(m)) => m,
                Ok(None) => continue,
                Err(e) => {
                    out.push(RepairResult { id: r.id, action: r.action.clone(), ok: false, output: None, error: Some(e.to_string()) });
                    continue;
                }
            };
            j.progress(&app, "repair", k, repairs.len(), &m.path);
            let res = repair_one(&state, &m, &r.action, &options, ff.as_ref());
            out.push(RepairResult {
                id: r.id,
                action: r.action.clone(),
                ok: res.is_ok(),
                output: res.as_ref().ok().cloned().flatten(),
                error: res.err().map(|e| e.to_string()),
            });
        }
        state.finish_job(&job);
        Ok(out)
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quick_check_finds_truncated_files() {
        let dir = std::env::temp_dir().join(format!("aiomm-quick-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let ok = dir.join("ok.jpg");
        let cut = dir.join("cut.jpg");
        std::fs::write(&ok, [0xFF, 0xD8, 0x00, 0x11, 0xFF, 0xD9]).unwrap();
        std::fs::write(&cut, [0xFF, 0xD8, 0x00, 0x11, 0x22]).unwrap();
        assert!(quick_image_check(&ok, "jpg").is_none());
        assert_eq!(quick_image_check(&cut, "jpg").map(|x| x.0), Some("truncated"));
        let png = dir.join("cut.png");
        std::fs::write(&png, b"\x89PNG\r\n\x1a\nxxxx").unwrap();
        assert_eq!(quick_image_check(&png, "png").map(|x| x.0), Some("truncated"));
        std::fs::remove_dir_all(&dir).ok();
    }
}

#[cfg(test)]
mod review_1110_tests {
    use super::*;

    #[test]
    fn motion_photos_and_trailers_are_not_truncated() {
        let mut jpeg = vec![0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 0xFF, 0xD9];
        assert!(!jpeg_looks_truncated(&jpeg));
        // Motion Photo: an MP4 (ftyp box) appended after the image end.
        jpeg.extend_from_slice(&[0, 0, 0, 0x18]);
        jpeg.extend_from_slice(b"ftypmp42");
        jpeg.extend(std::iter::repeat_n(0u8, 200));
        assert!(!jpeg_looks_truncated(&jpeg));
        // Really cut off: no image end anywhere.
        assert!(jpeg_looks_truncated(&[0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4, 5]));
    }

    #[test]
    fn failed_edit_leaves_the_original_untouched() {
        let d = std::env::temp_dir().join(format!("aiomm-edit-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        let f = d.join("photo.jpg");
        std::fs::write(&f, b"original").unwrap();
        let r = edit_atomically(&f, |p| {
            std::fs::write(p, b"half")?;
            Err(AppError::msg("parser error"))
        });
        assert!(r.is_err());
        assert_eq!(std::fs::read(&f).unwrap(), b"original");
        assert_eq!(std::fs::read_dir(&d).unwrap().count(), 1, "no temp file left");
        edit_atomically(&f, |p| Ok(std::fs::write(p, b"edited")?)).unwrap();
        assert_eq!(std::fs::read(&f).unwrap(), b"edited");
        std::fs::remove_dir_all(&d).ok();
    }
}
