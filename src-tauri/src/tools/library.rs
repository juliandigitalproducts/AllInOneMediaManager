// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Library-wide helpers: sorting plans, batch renaming, quality finder,
//! privacy stripping, XMP sidecars and storage statistics.

use crate::db::{self, MediaItem};
use crate::error::{AppError, AppResult};
use crate::media::jpeg;
use crate::settings::Permissions;
use crate::state::AppState;
use chrono::{Datelike, TimeZone, Utc};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use tauri::State;

pub fn sanitize(s: &str) -> String {
    let cleaned: String = s
        .chars()
        .map(|c| if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control() { '_' } else { c })
        .collect();
    let t = cleaned.trim().trim_matches('.').to_string();
    if t.is_empty() {
        "_".into()
    } else {
        t.chars().take(120).collect()
    }
}

fn person_names(conn: &rusqlite::Connection, media_id: i64) -> Vec<String> {
    conn.prepare_cached(
        "SELECT p.name FROM faces f JOIN persons p ON p.id=f.person_id WHERE f.media_id=?1 AND p.name IS NOT NULL AND p.name<>''
         GROUP BY p.id ORDER BY COUNT(*) DESC",
    )
    .and_then(|mut s| s.query_map(params![media_id], |r| r.get::<_, String>(0))?.collect())
    .unwrap_or_default()
}

pub struct Ctx<'a> {
    pub unknown: &'a str,
    pub counter: usize,
    pub pad: usize,
    pub persons: Vec<String>,
}

/// Capture dates are stored like EXIF: the camera's wall clock read as UTC (21:10 stays 21:10 in every name).
/// File times are real instants, so they are moved into the same convention with the local time zone.
pub fn wall_clock(epoch: i64) -> i64 {
    chrono::Local.timestamp_opt(epoch, 0).single().map(|d| d.naive_local().and_utc().timestamp()).unwrap_or(epoch)
}

/// Inverse of [wall_clock]: a capture date (wall clock stored as UTC) as the real instant in the local time zone,
/// e.g. for setting a file's modification time.
pub fn from_wall_clock(wall: i64) -> i64 {
    Utc.timestamp_opt(wall, 0)
        .single()
        .and_then(|d| chrono::Local.from_local_datetime(&d.naive_utc()).earliest())
        .map(|d| d.timestamp())
        .unwrap_or(wall)
}

/// `{date}` comes before `{name}` in the pattern (e.g. the preset "Date before the name").
fn date_before_name(template: &str) -> bool {
    matches!((template.find("{date}"), template.find("{name}")), (Some(d), Some(n)) if d < n)
}

/// A name that already starts with the date being put in front loses that date, so "2026-11-20_party" stays
/// "2026-11-20_party" instead of becoming "2026-11-20_2026-11-20_party" (emulator report A8).
fn without_date_prefix<'a>(stem: &'a str, date: &str) -> &'a str {
    match stem.strip_prefix(date) {
        Some(rest) if rest.starts_with(['_', '-', ' ']) && !rest.trim_start_matches(['_', '-', ' ']).is_empty() => rest.trim_start_matches(['_', '-', ' ']),
        _ => stem,
    }
}

/// Expands `{token}` placeholders. Each expanded value is sanitised so it can
/// never introduce path separators.
pub fn render(template: &str, m: &MediaItem, c: &Ctx) -> String {
    let ts = m.taken_at.unwrap_or_else(|| wall_clock(m.mtime));
    let dt = Utc.timestamp_opt(ts, 0).single().unwrap_or_default();
    let p = Path::new(&m.path);
    let or_unknown = |v: Option<String>| v.filter(|s| !s.trim().is_empty()).unwrap_or_else(|| c.unknown.to_string());
    let mut out = String::new();
    let mut rest = template;
    while let Some(start) = rest.find('{') {
        out.push_str(&rest[..start]);
        let Some(end) = rest[start..].find('}') else {
            out.push_str(&rest[start..]);
            rest = "";
            break;
        };
        let token = &rest[start + 1..start + end];
        let value = match token {
            "year" => format!("{:04}", dt.year()),
            "month" => format!("{:02}", dt.month()),
            "day" => format!("{:02}", dt.day()),
            "date" => dt.format("%Y-%m-%d").to_string(),
            "time" => dt.format("%H%M%S").to_string(),
            "category" => or_unknown(m.category.clone()),
            "place" => or_unknown(m.place.as_ref().map(|p| p.split(',').next().unwrap_or("").trim().to_string())),
            "country" => or_unknown(m.place.as_ref().and_then(|p| p.rsplit(',').next().map(|x| x.trim().to_string()))),
            "camera" => or_unknown(m.camera.clone()),
            "person" => or_unknown(c.persons.first().cloned()),
            "persons" => or_unknown(Some(c.persons.join(", "))),
            "kind" => m.kind.clone(),
            "ext" => m.ext.clone(),
            "name" => {
                let stem = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
                if date_before_name(template) { without_date_prefix(&stem, &dt.format("%Y-%m-%d").to_string()).to_string() } else { stem }
            }
            "folder" => p.parent().and_then(|x| x.file_name()).map(|s| s.to_string_lossy().into_owned()).unwrap_or_default(),
            "w" => m.width.unwrap_or(0).to_string(),
            "h" => m.height.unwrap_or(0).to_string(),
            "orientation" => match (m.width, m.height) {
                (Some(w), Some(h)) if w > h => "landscape".into(),
                (Some(w), Some(h)) if w < h => "portrait".into(),
                _ => "square".into(),
            },
            "counter" => format!("{:0width$}", c.counter, width = c.pad),
            other => format!("{{{other}}}"),
        };
        out.push_str(&sanitize(&value));
        rest = &rest[start + end + 1..];
    }
    out.push_str(rest);
    out
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Planned {
    pub id: i64,
    pub src: String,
    pub dst: String,
    /// Rename only: the wanted name is taken by another file outside this batch – the file is skipped (dst = src).
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub conflict: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SortOptions {
    pub ids: Vec<i64>,
    pub target_dir: String,
    /// e.g. "{category}/{year}/{month}"
    pub template: String,
    pub unknown: String,
    pub keep_name: bool,
}

#[tauri::command]
pub fn sort_plan(state: State<'_, AppState>, options: SortOptions) -> AppResult<Vec<Planned>> {
    let conn = state.db();
    let items = db::media_by_ids(&conn, &options.ids)?;
    let base = PathBuf::from(&options.target_dir);
    let mut out = Vec::new();
    for (i, m) in items.iter().enumerate() {
        let ctx = Ctx { unknown: &options.unknown, counter: i + 1, pad: 4, persons: person_names(&conn, m.id) };
        let mut dst = base.clone();
        for seg in options.template.split(['/', '\\']).filter(|s| !s.trim().is_empty()) {
            dst.push(render(seg, m, &ctx));
        }
        let name = Path::new(&m.path).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        dst.push(if options.keep_name { name } else { format!("{}.{}", render("{date}_{time}_{name}", m, &ctx), m.ext) });
        out.push(Planned { id: m.id, src: m.path.clone(), dst: dst.to_string_lossy().into_owned(), conflict: false });
    }
    Ok(out)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameOptions {
    pub ids: Vec<i64>,
    pub pattern: String,
    pub start: usize,
    pub pad: usize,
    pub unknown: String,
    /// "date" | "name" | "none"
    pub order: String,
}

#[tauri::command]
pub fn rename_preview(state: State<'_, AppState>, options: RenameOptions) -> AppResult<Vec<Planned>> {
    rename_plan(&state.db(), &options)
}

pub fn rename_plan(conn: &rusqlite::Connection, options: &RenameOptions) -> AppResult<Vec<Planned>> {
    let mut items = db::media_by_ids(conn, &options.ids)?;
    match options.order.as_str() {
        "date" => items.sort_by_key(|m| m.taken_at.unwrap_or_else(|| wall_clock(m.mtime))),
        "name" => items.sort_by(|a, b| a.path.cmp(&b.path)),
        _ => {}
    }
    let stems: Vec<String> = items
        .iter()
        .enumerate()
        .map(|(i, m)| render(&options.pattern, m, &Ctx { unknown: &options.unknown, counter: options.start + i, pad: options.pad.clamp(1, 8), persons: person_names(conn, m.id) }))
        .collect();
    // Files of this batch that get a new name free their current one (apply() stages such chains).
    let mut moving: std::collections::HashSet<PathBuf> = items
        .iter()
        .zip(&stems)
        .filter(|(m, stem)| Path::new(&m.path).file_name().map(|n| n.to_string_lossy() != format!("{stem}.{}", m.ext)).unwrap_or(true))
        .map(|(m, _)| PathBuf::from(&m.path))
        .collect();
    // A skipped file keeps its name, so it does not free it after all: plan again without it until nothing changes
    // (otherwise another file of the batch could be planned onto the name of a file that stays).
    loop {
        let out = plan_names(&items, &stems, &moving);
        let before = moving.len();
        for p in out.iter().filter(|p| p.conflict) {
            moving.remove(Path::new(&p.src));
        }
        if moving.len() == before {
            return Ok(out);
        }
    }
}

fn plan_names(items: &[MediaItem], stems: &[String], moving: &std::collections::HashSet<PathBuf>) -> Vec<Planned> {
    let mut out = Vec::new();
    let mut taken: std::collections::HashSet<PathBuf> = std::collections::HashSet::new();
    for (m, stem) in items.iter().zip(stems) {
        let src = Path::new(&m.path);
        let dir = src.parent().map(Path::to_path_buf).unwrap_or_default();
        // A target that is the file itself (also a case-only change on macOS/Windows) is free.
        let blocked = |p: &Path| p.exists() && p != src && !crate::tools::fileops::same_file(p, src) && !moving.contains(p);
        let mut dst = dir.join(format!("{stem}.{}", m.ext));
        // V4: a name that already exists outside this batch is not overwritten or numbered – the file is skipped.
        if blocked(&dst) {
            taken.insert(src.to_path_buf());
            out.push(Planned { id: m.id, src: m.path.clone(), dst: m.path.clone(), conflict: true });
            continue;
        }
        // Two files of the batch that would get the same name are numbered.
        let mut n = 2;
        while taken.contains(&dst) || blocked(&dst) {
            dst = dir.join(format!("{stem}_{n}.{}", m.ext));
            n += 1;
        }
        taken.insert(dst.clone());
        out.push(Planned { id: m.id, src: m.path.clone(), dst: dst.to_string_lossy().into_owned(), conflict: false });
    }
    out
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QualityOptions {
    pub roots: Vec<String>,
    pub sharpness_max: f64,
    pub dark_max: f64,
    pub bright_min: f64,
    pub min_pixels: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QualityHit {
    pub media: MediaItem,
    pub reasons: Vec<String>,
}

#[tauri::command]
pub fn quality_find(state: State<'_, AppState>, options: QualityOptions) -> AppResult<Vec<QualityHit>> {
    let items = db::media_under(&state.db(), &options.roots)?;
    let mut out: Vec<QualityHit> = items
        .into_iter()
        .filter(|m| m.kind == "image")
        .filter_map(|m| {
            let mut reasons = Vec::new();
            if m.sharpness.is_some_and(|s| s < options.sharpness_max) {
                reasons.push("blurry".to_string());
            }
            if m.luma.is_some_and(|l| l < options.dark_max) {
                reasons.push("dark".into());
            }
            if m.luma.is_some_and(|l| l > options.bright_min) {
                reasons.push("bright".into());
            }
            if options.min_pixels > 0 && m.width.unwrap_or(i64::MAX) * m.height.unwrap_or(1) < options.min_pixels {
                reasons.push("small".into());
            }
            (!reasons.is_empty()).then_some(QualityHit { media: m, reasons })
        })
        .collect();
    out.sort_by(|a, b| a.media.sharpness.unwrap_or(0.0).partial_cmp(&b.media.sharpness.unwrap_or(0.0)).unwrap_or(std::cmp::Ordering::Equal));
    Ok(out)
}

/// Removes ancillary PNG chunks (tEXt/iTXt/zTXt/eXIf/tIME) losslessly.
fn strip_png(data: &[u8], keep_icc: bool) -> AppResult<Vec<u8>> {
    const SIG: &[u8] = b"\x89PNG\r\n\x1a\n";
    if !data.starts_with(SIG) {
        return Err(AppError::msg("not a PNG"));
    }
    let mut out = SIG.to_vec();
    let mut i = 8;
    while i + 12 <= data.len() {
        let len = u32::from_be_bytes([data[i], data[i + 1], data[i + 2], data[i + 3]]) as usize;
        let end = i + 12 + len;
        if end > data.len() {
            return Err(AppError::msg("truncated PNG chunk"));
        }
        let kind = &data[i + 4..i + 8];
        let drop = matches!(kind, b"tEXt" | b"iTXt" | b"zTXt" | b"eXIf" | b"tIME") || (!keep_icc && kind == b"iCCP");
        if !drop {
            out.extend_from_slice(&data[i..end]);
        }
        i = end;
        if kind == b"IEND" {
            break;
        }
    }
    Ok(out)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StripOptions {
    pub ids: Vec<i64>,
    pub keep_icc: bool,
    pub gps_only: bool,
    /// Write `name_clean.ext` next to the original instead of modifying it.
    pub as_copy: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StripResult {
    pub id: i64,
    pub ok: bool,
    pub output: String,
    pub saved_bytes: i64,
    pub error: Option<String>,
}

#[tauri::command]
pub fn privacy_strip(state: State<'_, AppState>, options: StripOptions) -> AppResult<Vec<StripResult>> {
    Permissions::require(state.permissions().modify_files, "modifyFiles")?;
    let items = db::media_by_ids(&state.db(), &options.ids)?;
    let mut out = Vec::new();
    for m in items {
        let src = PathBuf::from(&m.path);
        let target = if options.as_copy {
            let stem = src.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            crate::tools::fileops::unique_target(&src.with_file_name(format!("{stem}_clean.{}", m.ext)))
        } else {
            src.clone()
        };
        let r: AppResult<i64> = (|| {
            let before = m.size;
            if options.gps_only {
                if target != src {
                    std::fs::copy(&src, &target)?;
                }
                crate::tools::maintenance::strip_gps(&target)?;
            } else {
                let data = std::fs::read(&src)?;
                let cleaned = match m.ext.as_str() {
                    "jpg" | "jpeg" | "jpe" => jpeg::strip(&data, jpeg::StripOptions { exif: true, xmp: true, icc: !options.keep_icc, comments: true, other_app: true })?,
                    "png" => strip_png(&data, options.keep_icc)?,
                    _ => {
                        if target != src {
                            std::fs::copy(&src, &target)?;
                        }
                        crate::tools::maintenance::edit_atomically(&target, |p| {
                            little_exif::metadata::Metadata::file_clear_metadata(p)?;
                            Ok(())
                        })?;
                        return Ok(before - std::fs::metadata(&target)?.len() as i64);
                    }
                };
                let tmp = target.with_extension(format!("{}.allinonemediamanager-tmp", m.ext));
                // A failed write (full disk …) must not leave a stray "*.allinonemediamanager-tmp" next to the original.
                if let Err(e) = std::fs::write(&tmp, &cleaned).and_then(|_| std::fs::rename(&tmp, &target)) {
                    let _ = std::fs::remove_file(&tmp);
                    return Err(e.into());
                }
            }
            Ok(before - std::fs::metadata(&target)?.len() as i64)
        })();
        if target == src && r.is_ok() {
            state.db().execute("UPDATE media SET gps_lat=NULL, gps_lon=NULL WHERE id=?1", params![m.id])?;
        }
        out.push(StripResult {
            id: m.id,
            ok: r.is_ok(),
            output: target.to_string_lossy().into_owned(),
            saved_bytes: *r.as_ref().unwrap_or(&0),
            error: r.err().map(|e| e.to_string()),
        });
    }
    Ok(out)
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// Writes standard XMP sidecars (`photo.jpg.xmp` convention is avoided; we use
/// `photo.xmp` like Lightroom/darktable) with caption, keywords, persons, place.
#[tauri::command]
pub fn xmp_write(state: State<'_, AppState>, ids: Vec<i64>) -> AppResult<usize> {
    Permissions::require(state.permissions().modify_files, "modifyFiles")?;
    let conn = state.db();
    let items = db::media_by_ids(&conn, &ids)?;
    let mut n = 0;
    let mut used = std::collections::HashSet::new();
    for m in items {
        let mut keywords = m.tags.clone();
        let persons = person_names(&conn, m.id);
        keywords.extend(persons.iter().cloned());
        if let Some(c) = m.category.as_ref().filter(|c| !c.is_empty()) {
            keywords.push(c.clone());
        }
        let bag = keywords.iter().map(|k| format!("<rdf:li>{}</rdf:li>", xml_escape(k))).collect::<String>();
        let people = persons.iter().map(|k| format!("<rdf:li>{}</rdf:li>", xml_escape(k))).collect::<String>();
        let date = m
            .taken_at
            .and_then(|t| Utc.timestamp_opt(t, 0).single())
            .map(|d| format!("<photoshop:DateCreated>{}</photoshop:DateCreated>", d.format("%Y-%m-%dT%H:%M:%S")))
            .unwrap_or_default();
        let xmp = format!(
            r#"<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="All-in-One Media Manager">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/">
   <dc:description><rdf:Alt><rdf:li xml:lang="x-default">{}</rdf:li></rdf:Alt></dc:description>
   <dc:subject><rdf:Bag>{bag}</rdf:Bag></dc:subject>
   <Iptc4xmpExt:PersonInImage><rdf:Bag>{people}</rdf:Bag></Iptc4xmpExt:PersonInImage>
   <photoshop:City>{}</photoshop:City>
   {date}
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>
"#,
            xml_escape(m.caption.as_deref().unwrap_or("")),
            xml_escape(m.place.as_deref().unwrap_or(""))
        );
        let src = Path::new(&m.path);
        match xmp_target(src, &used) {
            Some(target) => {
                write_atomic(&target, xmp.as_bytes())?;
                used.insert(target);
                n += 1;
            }
            // Both possible sidecar names belong to another program: never overwrite its edits.
            None => eprintln!("xmp: skipped {} (existing sidecar of another program)", m.path),
        }
    }
    Ok(n)
}

/** True when an XMP file was written by All-in-One Media Manager itself (safe to replace). */
fn is_own_xmp(path: &Path) -> bool {
    std::fs::read_to_string(path).map(|t| t.contains(r#"x:xmptk="All-in-One Media Manager""#)).unwrap_or(false)
}

/**
 * H1: where the sidecar of [src] goes. The classic `photo.xmp` (Lightroom) is used when it is free or All-in-One Media Manager's own
 * and no other file of this export (IMG_1.HEIC + IMG_1.MOV) claims it; otherwise `photo.ext.xmp` (darktable style).
 * A sidecar written by another program is never overwritten; None when both names are taken that way.
 */
fn xmp_target(src: &Path, used: &std::collections::HashSet<std::path::PathBuf>) -> Option<std::path::PathBuf> {
    let classic = src.with_extension("xmp");
    let mut full = src.as_os_str().to_owned();
    full.push(".xmp");
    let full = std::path::PathBuf::from(full);
    let free = |p: &std::path::PathBuf| !used.contains(p) && (!p.exists() || is_own_xmp(p));
    // Another media file with the same stem in this folder (Live Photo, RAW+JPEG): the classic name is ambiguous.
    let stem_shared = src
        .parent()
        .zip(src.file_stem())
        .and_then(|(dir, stem)| std::fs::read_dir(dir).ok().map(|rd| (rd, stem.to_owned())))
        .map(|(rd, stem)| {
            rd.filter_map(|e| e.ok()).map(|e| e.path()).any(|p| {
                p != src && p.file_stem() == Some(stem.as_os_str())
                    && p.extension().map(|x| !x.eq_ignore_ascii_case("xmp")).unwrap_or(false)
            })
        })
        .unwrap_or(false);
    if !stem_shared && free(&classic) {
        return Some(classic);
    }
    if free(&full) {
        return Some(full);
    }
    None
}

/** Writes via a temporary file in the same folder and a rename, so a crash never leaves a half-written file. */
fn write_atomic(target: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let dir = target.parent().unwrap_or_else(|| Path::new("."));
    let name = target.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let tmp = dir.join(format!(".{name}.aiomm-tmp-{}", std::process::id()));
    std::fs::write(&tmp, bytes)?;
    if let Err(e) = std::fs::rename(&tmp, target) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    Ok(())
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub total_files: usize,
    pub total_bytes: i64,
    pub by_kind: BTreeMap<String, (usize, i64)>,
    pub by_ext: BTreeMap<String, (usize, i64)>,
    pub by_year: BTreeMap<String, (usize, i64)>,
    pub by_category: BTreeMap<String, usize>,
    pub largest: Vec<MediaItem>,
    pub without_date: usize,
    pub with_gps: usize,
    pub analysed: usize,
}

#[tauri::command]
pub fn storage_stats(state: State<'_, AppState>, roots: Vec<String>) -> AppResult<Stats> {
    let conn = state.db();
    let mut items = if roots.is_empty() {
        let mut stmt = conn.prepare(&format!("SELECT {} FROM media", db::MEDIA_COLS))?;
        let rows = stmt.query_map([], db::media_from_row)?.collect::<Result<Vec<_>, _>>()?;
        rows
    } else {
        db::media_under(&conn, &roots)?
    };
    let mut s = Stats { total_files: items.len(), ..Default::default() };
    let add = |m: &mut BTreeMap<String, (usize, i64)>, k: String, size: i64| {
        let e = m.entry(k).or_default();
        e.0 += 1;
        e.1 += size;
    };
    for m in &items {
        s.total_bytes += m.size;
        add(&mut s.by_kind, m.kind.clone(), m.size);
        add(&mut s.by_ext, m.ext.clone(), m.size);
        let year = m.taken_at.and_then(|t| Utc.timestamp_opt(t, 0).single()).map(|d| d.year().to_string()).unwrap_or_else(|| "?".into());
        add(&mut s.by_year, year, m.size);
        if let Some(c) = m.category.as_ref().filter(|c| !c.is_empty()) {
            *s.by_category.entry(c.clone()).or_default() += 1;
        }
        s.without_date += m.taken_at.is_none() as usize;
        s.with_gps += m.gps_lat.is_some() as usize;
        s.analysed += m.caption.is_some() as usize;
    }
    items.sort_by_key(|m| std::cmp::Reverse(m.size));
    items.truncate(30);
    s.largest = items;
    Ok(s)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    pub media: i64,
    pub images: i64,
    pub videos: i64,
    pub persons: i64,
    pub analysed: i64,
    pub categories: HashMap<String, i64>,
}

#[tauri::command]
pub fn library_overview(state: State<'_, AppState>) -> AppResult<Overview> {
    let conn = state.db();
    let count = |sql: &str| conn.query_row(sql, [], |r| r.get::<_, i64>(0));
    let mut categories = HashMap::new();
    let mut stmt = conn.prepare("SELECT category, COUNT(*) FROM media WHERE category IS NOT NULL AND category<>'' GROUP BY category")?;
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))? {
        let (c, n) = row?;
        categories.insert(c, n);
    }
    Ok(Overview {
        media: count("SELECT COUNT(*) FROM media")?,
        images: count("SELECT COUNT(*) FROM media WHERE kind='image'")?,
        videos: count("SELECT COUNT(*) FROM media WHERE kind='video'")?,
        persons: count("SELECT COUNT(*) FROM persons")?,
        analysed: count("SELECT COUNT(*) FROM media WHERE caption IS NOT NULL")?,
        categories,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rename_plan_skips_names_that_exist_outside_the_batch() {
        let dir = std::env::temp_dir().join(format!("aiomm-ren-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let conn = crate::db::open(&dir.join("t.db")).unwrap();
        let mut ids = Vec::new();
        for n in ["a", "b", "c"] {
            let p = dir.join(format!("{n}.jpg"));
            std::fs::write(&p, n).unwrap();
            conn.execute("INSERT INTO media(path, kind, ext, size, mtime) VALUES (?1,'image','jpg',1,1)", params![p.to_string_lossy()]).unwrap();
            ids.push(conn.last_insert_rowid());
        }
        // "x_002.jpg" exists but is not part of the batch; "b.jpg" is, and is renamed away (a→b is fine).
        std::fs::write(dir.join("x_002.jpg"), "other").unwrap();
        let o = RenameOptions { ids: ids.clone(), pattern: "x_{counter}".into(), start: 1, pad: 3, unknown: "?".into(), order: "name".into() };
        let plan = rename_plan(&conn, &o).unwrap();
        let names: Vec<_> = plan.iter().map(|p| (Path::new(&p.dst).file_name().unwrap().to_string_lossy().into_owned(), p.conflict)).collect();
        assert_eq!(names, vec![("x_001.jpg".into(), false), ("b.jpg".into(), true), ("x_003.jpg".into(), false)]);
        // Same target twice inside the batch: numbered, not skipped.
        let o = RenameOptions { pattern: "same".into(), ..o };
        let plan = rename_plan(&conn, &o).unwrap();
        assert!(plan.iter().all(|p| !p.conflict));
        assert_eq!(plan.iter().map(|p| p.dst.clone()).collect::<std::collections::HashSet<_>>().len(), 3);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn rename_plan_never_targets_the_name_of_a_skipped_file() {
        let dir = std::env::temp_dir().join(format!("aiomm-ren-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let conn = crate::db::open(&dir.join("t.db")).unwrap();
        let mut ids = Vec::new();
        // Sorted by name: a.jpg → x2.jpg, x2.jpg → x3.jpg. x3.jpg exists outside the batch, so x2.jpg is skipped and
        // keeps its name – a.jpg must not be planned onto it (it is skipped like any other existing name).
        for n in ["a", "x2"] {
            let p = dir.join(format!("{n}.jpg"));
            std::fs::write(&p, n).unwrap();
            conn.execute("INSERT INTO media(path, kind, ext, size, mtime) VALUES (?1,'image','jpg',1,1)", params![p.to_string_lossy()]).unwrap();
            ids.push(conn.last_insert_rowid());
        }
        std::fs::write(dir.join("x3.jpg"), "other").unwrap();
        let o = RenameOptions { ids, pattern: "x{counter}".into(), start: 2, pad: 1, unknown: "?".into(), order: "name".into() };
        let plan = rename_plan(&conn, &o).unwrap();
        let names: Vec<_> = plan.iter().map(|p| (Path::new(&p.dst).file_name().unwrap().to_string_lossy().into_owned(), p.conflict)).collect();
        assert_eq!(names, vec![("a.jpg".into(), true), ("x2.jpg".into(), true)]);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn template_rendering_is_safe() {
        let m = MediaItem {
            path: "/x/Urlaub/IMG_1.jpg".into(),
            ext: "jpg".into(),
            kind: "image".into(),
            taken_at: Some(1_614_947_696), // 2021-03-05 12:34:56 UTC
            category: Some("Reisen/Strand".into()),
            ..Default::default()
        };
        let c = Ctx { unknown: "Unbekannt", counter: 7, pad: 3, persons: vec![] };
        assert_eq!(render("{year}-{month}_{category}_{counter}", &m, &c), "2021-03_Reisen_Strand_007");
        assert_eq!(render("{person}/{folder}", &m, &c), "Unbekannt/Urlaub");
    }

    #[test]
    fn date_before_the_name_does_not_double_the_date() {
        let c = Ctx { unknown: "?", counter: 1, pad: 4, persons: vec![] };
        let item = |path: &str| MediaItem { path: path.into(), ext: "png".into(), kind: "image".into(), taken_at: Some(1_614_947_696), ..Default::default() };
        // Emulator report A8: applying the preset again doubled the date.
        assert_eq!(render("{date}_{name}", &item("/x/2021-03-05_123456_0001.png"), &c), "2021-03-05_123456_0001");
        assert_eq!(render("{date}_{name}", &item("/x/IMG_1.png"), &c), "2021-03-05_IMG_1");
        // Another date, a name that is only the date, and {name} before {date} stay as they are.
        assert_eq!(render("{date}_{name}", &item("/x/2020-01-01_party.png"), &c), "2021-03-05_2020-01-01_party");
        assert_eq!(render("{date}_{name}", &item("/x/2021-03-05.png"), &c), "2021-03-05_2021-03-05");
        assert_eq!(render("{name}_{date}", &item("/x/2021-03-05_a.png"), &c), "2021-03-05_a_2021-03-05");
    }

    #[test]
    fn png_strip_drops_text() {
        let chunk = |kind: &[u8], data: &[u8]| {
            let mut v = (data.len() as u32).to_be_bytes().to_vec();
            v.extend_from_slice(kind);
            v.extend_from_slice(data);
            v.extend_from_slice(&[0, 0, 0, 0]);
            v
        };
        let mut png = b"\x89PNG\r\n\x1a\n".to_vec();
        png.extend(chunk(b"IHDR", &[0; 13]));
        png.extend(chunk(b"tEXt", b"Author\0me"));
        png.extend(chunk(b"IEND", &[]));
        let out = strip_png(&png, true).unwrap();
        assert!(!out.windows(4).any(|w| w == b"tEXt"));
        assert!(out.windows(4).any(|w| w == b"IEND"));
    }
}

#[cfg(test)]
mod review_1110_tests {
    use super::*;

    fn tmpdir() -> PathBuf {
        let d = std::env::temp_dir().join(format!("aiomm-xmp-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn xmp_uses_classic_name_when_free() {
        let d = tmpdir();
        let img = d.join("a.jpg");
        std::fs::write(&img, "x").unwrap();
        assert_eq!(xmp_target(&img, &Default::default()), Some(d.join("a.xmp")));
        std::fs::remove_dir_all(&d).ok();
    }

    #[test]
    fn xmp_never_overwrites_a_foreign_sidecar_and_splits_live_photos() {
        let d = tmpdir();
        let heic = d.join("IMG_1.HEIC");
        let mov = d.join("IMG_1.MOV");
        std::fs::write(&heic, "x").unwrap();
        std::fs::write(&mov, "x").unwrap();
        // Same stem: each file gets its own photo.ext.xmp.
        assert_eq!(xmp_target(&heic, &Default::default()), Some(d.join("IMG_1.HEIC.xmp")));
        assert_eq!(xmp_target(&mov, &Default::default()), Some(d.join("IMG_1.MOV.xmp")));
        // A Lightroom sidecar is kept; ours goes next to it.
        let raw = d.join("b.dng");
        std::fs::write(&raw, "x").unwrap();
        std::fs::write(d.join("b.xmp"), "<x:xmpmeta x:xmptk=\"Adobe\"/>").unwrap();
        assert_eq!(xmp_target(&raw, &Default::default()), Some(d.join("b.dng.xmp")));
        std::fs::write(d.join("b.dng.xmp"), "<x:xmpmeta x:xmptk=\"darktable\"/>").unwrap();
        assert_eq!(xmp_target(&raw, &Default::default()), None);
        std::fs::remove_dir_all(&d).ok();
    }

    #[test]
    fn wall_clock_round_trip() {
        let instant = 1_762_789_200; // 2025-11-10 15:40 UTC
        assert_eq!(from_wall_clock(wall_clock(instant)), instant);
    }
}
