// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Indexing: walks the selected sources, records file facts and computes
//! perceptual signatures. Unchanged files (same size + mtime) are skipped, so
//! re-scans are incremental.

use crate::db::{self, MediaItem};
use crate::error::{AppError, AppResult};
use crate::media::hash::{self, FrameSig, THUMB};
use crate::media::{exif, ffmpeg, imageproc, magic};
use crate::state::{AppState, Job};
use rayon::prelude::*;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, Runtime, State};

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ScanOptions {
    pub sources: Vec<String>,
    pub recursive: bool,
    pub include_hidden: bool,
    pub follow_symlinks: bool,
    pub min_size: u64,
    pub max_size: u64,
    pub kinds: Vec<String>,
    pub exclude: Vec<String>,
    pub signatures: bool,
    pub video_frames: usize,
    pub skip_start: f64,
    pub skip_end: f64,
    /// "auto" | "ffmpeg" | "webview"
    pub decoder: String,
    pub threads: usize,
}

impl Default for ScanOptions {
    fn default() -> Self {
        Self {
            sources: Vec::new(),
            recursive: true,
            include_hidden: false,
            follow_symlinks: false,
            min_size: 0,
            max_size: 0,
            kinds: vec!["image".into(), "video".into()],
            exclude: Vec::new(),
            signatures: true,
            video_frames: 12,
            skip_start: 0.05,
            skip_end: 0.05,
            decoder: "auto".into(),
            threads: 0,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct VideoSig {
    pub dur: f32,
    pub frames: Vec<FrameSig>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Pending {
    pub id: i64,
    pub path: String,
    pub kind: String,
    /// Positions (seconds or, if duration unknown, fractions) to sample.
    pub frames: usize,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub found: usize,
    pub indexed: usize,
    pub unchanged: usize,
    pub pending: Vec<Pending>,
    pub errors: Vec<(String, String)>,
    pub ids: Vec<i64>,
}

fn excluded(path: &Path, patterns: &[String]) -> bool {
    let s = path.to_string_lossy().to_lowercase();
    patterns.iter().filter(|p| !p.trim().is_empty()).any(|p| s.contains(&p.trim().to_lowercase()))
}

fn walk(o: &ScanOptions, job: &Job) -> AppResult<Vec<(PathBuf, &'static str, u64, i64)>> {
    let mut out = Vec::new();
    for src in &o.sources {
        let wd = walkdir::WalkDir::new(src)
            .follow_links(o.follow_symlinks)
            .max_depth(if o.recursive { usize::MAX } else { 1 });
        let iter = wd.into_iter().filter_entry(|e| {
            e.depth() == 0 || o.include_hidden || !e.file_name().to_string_lossy().starts_with('.')
        });
        for e in iter.flatten() {
            job.check()?;
            if !e.file_type().is_file() {
                continue;
            }
            let ext = e.path().extension().and_then(|x| x.to_str()).unwrap_or("").to_ascii_lowercase();
            let Some(kind) = magic::kind_of_ext(&ext) else { continue };
            if !o.kinds.iter().any(|k| k == kind) || excluded(e.path(), &o.exclude) {
                continue;
            }
            let Ok(md) = e.metadata() else { continue };
            let size = md.len();
            if size < o.min_size || (o.max_size > 0 && size > o.max_size) {
                continue;
            }
            let mtime = md
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs() as i64)
                .unwrap_or(0);
            out.push((e.into_path(), kind, size, mtime));
        }
    }
    out.sort();
    out.dedup_by(|a, b| a.0 == b.0);
    Ok(out)
}

/// Fast content fingerprint: size + first and last 64 KiB (BLAKE3).
/// Used for change detection and AI result caching, not for duplicate proof.
pub fn quick_hash(path: &Path, size: u64) -> std::io::Result<String> {
    const CHUNK: u64 = 64 * 1024;
    let mut f = std::fs::File::open(path)?;
    let mut h = blake3::Hasher::new();
    h.update(&size.to_le_bytes());
    let mut buf = vec![0u8; CHUNK.min(size) as usize];
    f.read_exact(&mut buf)?;
    h.update(&buf);
    if size > CHUNK * 2 {
        f.seek(SeekFrom::End(-(CHUNK as i64)))?;
        f.read_exact(&mut buf)?;
        h.update(&buf);
    }
    Ok(h.finalize().to_hex()[..32].to_string())
}

/// Full-content BLAKE3 hash (only computed when needed for exact-duplicate proof).
pub fn full_hash(path: &Path) -> std::io::Result<String> {
    let mut h = blake3::Hasher::new();
    let mut f = std::fs::File::open(path)?;
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(h.finalize().to_hex().to_string())
}

pub fn sample_positions(dur: f64, n: usize, skip_start: f64, skip_end: f64) -> Vec<f64> {
    let s = skip_start.clamp(0.0, 0.45);
    let e = skip_end.clamp(0.0, 0.45);
    (0..n.max(1)).map(|i| dur * (s + (1.0 - s - e) * (i as f64 + 0.5) / n.max(1) as f64)).collect()
}

struct Analysis {
    id: i64,
    width: Option<i64>,
    height: Option<i64>,
    duration: Option<f64>,
    taken_at: Option<i64>,
    camera: Option<String>,
    gps: Option<(f64, f64)>,
    sig: Option<String>,
    vsig: Option<String>,
    sharpness: Option<f64>,
    luma: Option<f64>,
    error: Option<String>,
    pending: bool,
}

fn analyze_one(id: i64, path: &Path, kind: &str, o: &ScanOptions, ff: Option<&ffmpeg::Tools>) -> Analysis {
    let mut a = Analysis {
        id,
        width: None,
        height: None,
        duration: None,
        taken_at: None,
        camera: None,
        gps: None,
        sig: None,
        vsig: None,
        sharpness: None,
        luma: None,
        error: None,
        pending: false,
    };
    let ext = path.extension().and_then(|x| x.to_str()).unwrap_or("").to_ascii_lowercase();
    if kind == "image" {
        let ex = exif::read(path);
        a.taken_at = ex.taken_at;
        a.camera = ex.camera;
        a.gps = ex.gps;
        if !o.signatures {
            return a;
        }
        if magic::RUST_DECODABLE.contains(&ext.as_str()) {
            match imageproc::analyze(path, ex.orientation, true) {
                Ok(d) => {
                    a.width = Some(d.width as i64);
                    a.height = Some(d.height as i64);
                    a.sig = serde_json::to_string(&d.sig).ok();
                    a.sharpness = Some(d.sharpness as f64);
                    a.luma = Some(d.luma as f64);
                    return a;
                }
                Err(e) => a.error = Some(e.to_string()),
            }
        }
        if let Some(t) = ff.filter(|_| o.decoder != "webview") {
            if let Ok(rgb) = ffmpeg::frame_rgb(t, path, 0.0, THUMB as u32) {
                a.sig = serde_json::to_string(&hash::frame_signature(&rgb, 0.0, true)).ok();
                if let Ok(p) = ffmpeg::probe(t, path) {
                    a.width = Some(p.width);
                    a.height = Some(p.height);
                }
                a.error = None;
                return a;
            }
        }
        a.pending = true;
    } else if kind == "video" {
        if !o.signatures {
            return a;
        }
        match ff.filter(|_| o.decoder != "webview") {
            Some(t) => match video_sig_ffmpeg(t, path, o) {
                Ok((p, vs)) => {
                    a.width = Some(p.width);
                    a.height = Some(p.height);
                    a.duration = Some(p.duration);
                    a.vsig = serde_json::to_string(&vs).ok();
                }
                Err(e) => {
                    a.error = Some(e.to_string());
                    a.pending = o.decoder == "auto";
                }
            },
            None => a.pending = true,
        }
    }
    a
}

pub(crate) fn video_sig_ffmpeg(t: &ffmpeg::Tools, path: &Path, o: &ScanOptions) -> AppResult<(ffmpeg::Probe, VideoSig)> {
    let p = ffmpeg::probe(t, path)?;
    if p.duration <= 0.0 {
        return Err(AppError::msg("unknown duration"));
    }
    let mut frames = Vec::new();
    for at in sample_positions(p.duration, o.video_frames, o.skip_start, o.skip_end) {
        if let Ok(rgb) = ffmpeg::frame_rgb(t, path, at, THUMB as u32) {
            frames.push(hash::frame_signature(&rgb, at as f32, false));
        }
    }
    if frames.is_empty() {
        return Err(AppError::msg("no decodable frames"));
    }
    Ok((p.clone(), VideoSig { dur: p.duration as f32, frames }))
}

fn run_scan<R: Runtime>(app: &AppHandle<R>, state: &AppState, job: &Job, o: ScanOptions) -> AppResult<ScanResult> {
    job.progress(app, "walk", 0, 0, "");
    let files = walk(&o, job)?;
    let mut res = ScanResult { found: files.len(), ..Default::default() };
    let ff = ffmpeg::locate(state.settings()["video"]["ffmpegPath"].as_str());

    // 1) upsert file facts, decide what needs (re-)analysis
    let mut todo: Vec<(i64, PathBuf, &'static str)> = Vec::new();
    {
        let conn = state.db();
        let tx = conn.unchecked_transaction()?;
        for (i, (path, kind, size, mtime)) in files.iter().enumerate() {
            let p = path.to_string_lossy();
            let existing: Option<(i64, i64, i64, bool)> = tx
                .query_row(
                    "SELECT id, size, mtime, (sig IS NOT NULL OR vsig IS NOT NULL) FROM media WHERE path = ?1",
                    params![p],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                )
                .ok();
            let id = match existing {
                Some((id, s, m, has_sig)) if s == *size as i64 && m == *mtime => {
                    res.ids.push(id);
                    if has_sig || !o.signatures {
                        res.unchanged += 1;
                        continue;
                    }
                    id
                }
                Some((id, ..)) => {
                    tx.execute(
                        "UPDATE media SET size=?2, mtime=?3, qhash=NULL, fhash=NULL, sig=NULL, vsig=NULL, decode_error=NULL, faces_scanned=0 WHERE id=?1",
                        params![id, *size as i64, mtime],
                    )?;
                    res.ids.push(id);
                    id
                }
                None => {
                    let ext = path.extension().and_then(|x| x.to_str()).unwrap_or("").to_ascii_lowercase();
                    tx.execute(
                        "INSERT INTO media(path, kind, ext, size, mtime) VALUES (?1, ?2, ?3, ?4, ?5)",
                        params![p, kind, ext, *size as i64, mtime],
                    )?;
                    let id = tx.last_insert_rowid();
                    res.ids.push(id);
                    id
                }
            };
            todo.push((id, path.clone(), kind));
            if i % 500 == 0 {
                job.progress(app, "index", i, files.len(), &p);
            }
        }
        tx.commit()?;
    }

    // 2) analyse in parallel, write back in batches
    let pool = rayon::ThreadPoolBuilder::new().num_threads(o.threads).build().map_err(|e| AppError::msg(e.to_string()))?;
    let total = todo.len();
    let done = std::sync::atomic::AtomicUsize::new(0);
    for chunk in todo.chunks(64) {
        job.check()?;
        let results: Vec<(Analysis, Option<String>, &PathBuf, &str)> = pool.install(|| {
            chunk
                .par_iter()
                .map(|(id, path, kind)| {
                    let q = std::fs::metadata(path).ok().and_then(|m| quick_hash(path, m.len()).ok());
                    let a = analyze_one(*id, path, kind, &o, ff.as_ref());
                    let n = done.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
                    if n.is_multiple_of(8) {
                        job.progress(app, "analyze", n, total, &path.to_string_lossy());
                    }
                    (a, q, path, *kind)
                })
                .collect()
        });
        let conn = state.db();
        let tx = conn.unchecked_transaction()?;
        for (a, q, path, kind) in results {
            let fallback_date = if a.taken_at.is_none() {
                path.file_name().and_then(|n| exif::date_from_filename(&n.to_string_lossy()))
            } else {
                None
            };
            tx.execute(
                "UPDATE media SET qhash=?2, width=COALESCE(?3,width), height=COALESCE(?4,height), duration=COALESCE(?5,duration),
                 taken_at=?6, camera=?7, gps_lat=?8, gps_lon=?9, sig=?10, vsig=?11, sharpness=?12, luma=?13, decode_error=?14 WHERE id=?1",
                params![
                    a.id,
                    q,
                    a.width,
                    a.height,
                    a.duration,
                    a.taken_at.or(fallback_date),
                    a.camera,
                    a.gps.map(|g| g.0),
                    a.gps.map(|g| g.1),
                    a.sig,
                    a.vsig,
                    a.sharpness,
                    a.luma,
                    if a.pending { None } else { a.error.clone() },
                ],
            )?;
            if a.pending {
                res.pending.push(Pending {
                    id: a.id,
                    path: path.to_string_lossy().into_owned(),
                    kind: kind.to_string(),
                    frames: if kind == "video" { o.video_frames } else { 1 },
                });
            } else if let Some(e) = a.error {
                res.errors.push((path.to_string_lossy().into_owned(), e));
            } else {
                res.indexed += 1;
            }
        }
        tx.commit()?;
    }
    job.progress(app, "done", total, total, "");
    Ok(res)
}

#[tauri::command]
pub async fn scan_sources<R: Runtime>(app: AppHandle<R>, job: String, options: ScanOptions) -> AppResult<ScanResult> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let mut options = options;
        // M6: only sources that pass the same rules as a picked folder are granted *and* walked. Walking a rejected
        // source (filesystem root, the home folder itself, system folders) used to index its files anyway, and every
        // indexed file is readable through media:// – a way around the whitelist.
        // AIO-3: on desktop the web view cannot grant itself new sources any more – a source must already have been
        // granted (native dialog, drag & drop, app data folder). Mobile has no native folder dialog; there the
        // built-in file browser picks the folder and the scan grants it after the same validation.
        let mut rejected = Vec::new();
        options.sources.retain(|s| {
            let p = Path::new(s);
            let verdict = match state.validate_grant(p) {
                Ok(_) if cfg!(mobile) || state.is_path_allowed(p) => Ok(()),
                Ok(_) => Err("This folder was not chosen in the file dialog. Please add it again.".to_string()),
                Err(reason) => Err(reason),
            };
            match verdict {
                Ok(()) => true,
                Err(reason) => {
                    rejected.push((s.clone(), reason));
                    false
                }
            }
        });
        if options.sources.is_empty() {
            if let Some((_, reason)) = rejected.first() {
                return Err(AppError::msg(reason.clone()));
            }
        } else if cfg!(mobile) {
            state.grant_sources(&options.sources)?;
        }
        state.clear_verified_cache();
        let j = state.start_job(&job);
        let r = run_scan(&app, &state, &j, options).map(|mut res| {
            res.errors.extend(rejected);
            res
        });
        state.finish_job(&job);
        r
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}

#[derive(Deserialize)]
pub struct SubmittedFrame {
    pub t: f32,
    /// Base64 RGB24, THUMB×THUMB.
    pub rgb: String,
}

/// Receives frames decoded by the web view (videos without ffmpeg, HEIC/AVIF …).
#[tauri::command]
pub fn media_submit_frames(
    state: State<'_, AppState>,
    id: i64,
    duration: Option<f64>,
    width: Option<i64>,
    height: Option<i64>,
    frames: Vec<SubmittedFrame>,
    error: Option<String>,
) -> AppResult<()> {
    let conn = state.db();
    if let Some(e) = error {
        conn.execute("UPDATE media SET decode_error=?2 WHERE id=?1", params![id, e])?;
        return Ok(());
    }
    let kind: String = conn.query_row("SELECT kind FROM media WHERE id=?1", params![id], |r| r.get(0))?;
    let mut sigs = Vec::with_capacity(frames.len());
    for f in &frames {
        let rgb = imageproc::decode_rgb_b64(&f.rgb, THUMB * THUMB * 3)?;
        sigs.push(hash::frame_signature(&rgb, f.t, kind == "image"));
    }
    if sigs.is_empty() {
        return Err(AppError::msg("no frames"));
    }
    if kind == "image" {
        conn.execute(
            "UPDATE media SET sig=?2, width=COALESCE(?3,width), height=COALESCE(?4,height), luma=?5, decode_error=NULL WHERE id=?1",
            params![id, serde_json::to_string(&sigs[0])?, width, height, sigs[0].luma as f64],
        )?;
    } else {
        let vs = VideoSig { dur: duration.unwrap_or(0.0) as f32, frames: sigs };
        conn.execute(
            "UPDATE media SET vsig=?2, duration=?3, width=COALESCE(?4,width), height=COALESCE(?5,height), decode_error=NULL WHERE id=?1",
            params![id, serde_json::to_string(&vs)?, duration, width, height],
        )?;
    }
    Ok(())
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct MediaQuery {
    pub roots: Vec<String>,
    pub ids: Vec<i64>,
    pub kind: Option<String>,
    pub text: Option<String>,
    pub person: Option<i64>,
    pub category: Option<String>,
    pub limit: usize,
    pub offset: usize,
}

#[tauri::command]
pub fn media_list(state: State<'_, AppState>, q: MediaQuery) -> AppResult<Vec<MediaItem>> {
    let conn = state.db();
    if !q.ids.is_empty() {
        let mut items = db::media_by_ids(&conn, &q.ids)?;
        if let Some(k) = q.kind.as_deref().filter(|k| !k.is_empty()) {
            items.retain(|m| m.kind == k);
        }
        if let Some(c) = q.category.as_deref().filter(|c| !c.is_empty()) {
            items.retain(|m| m.category.as_deref() == Some(c));
        }
        if let Some(pid) = q.person {
            let mut stmt = conn.prepare("SELECT DISTINCT media_id FROM faces WHERE person_id=?1")?;
            let ids: std::collections::HashSet<i64> = stmt.query_map(params![pid], |r| r.get(0))?.flatten().collect();
            items.retain(|m| ids.contains(&m.id));
        }
        if let Some(t) = q.text.as_deref().map(str::to_lowercase).filter(|t| !t.trim().is_empty()) {
            items.retain(|m| {
                let hay = format!(
                    "{} {} {} {} {} {} {}",
                    m.path,
                    m.caption.as_deref().unwrap_or(""),
                    m.tags.join(" "),
                    m.ocr.as_deref().unwrap_or(""),
                    m.category.as_deref().unwrap_or(""),
                    m.place.as_deref().unwrap_or(""),
                    m.transcript.as_deref().unwrap_or("")
                )
                .to_lowercase();
                t.split_whitespace().all(|w| hay.contains(w))
            });
        }
        let limit = if q.limit == 0 { usize::MAX } else { q.limit };
        return Ok(items.into_iter().skip(q.offset).take(limit).collect());
    }

    let mut conditions = Vec::new();
    let mut sql_params: Vec<rusqlite::types::Value> = Vec::new();

    if !q.roots.is_empty() {
        let mut root_conds = Vec::new();
        for root in &q.roots {
            let prefix = db::with_trailing_sep(root);
            root_conds.push("(path = ? OR substr(path, 1, length(?)) = ?)");
            sql_params.push(rusqlite::types::Value::Text(root.clone()));
            sql_params.push(rusqlite::types::Value::Text(prefix));
        }
        conditions.push(format!("({})", root_conds.join(" OR ")));
    }

    if let Some(k) = q.kind.as_deref().filter(|k| !k.is_empty()) {
        conditions.push("kind = ?".to_string());
        sql_params.push(rusqlite::types::Value::Text(k.to_string()));
    }

    if let Some(c) = q.category.as_deref().filter(|c| !c.is_empty()) {
        conditions.push("category = ?".to_string());
        sql_params.push(rusqlite::types::Value::Text(c.to_string()));
    }

    if let Some(pid) = q.person {
        conditions.push("id IN (SELECT DISTINCT media_id FROM faces WHERE person_id = ?)".to_string());
        sql_params.push(rusqlite::types::Value::Integer(pid));
    }

    if let Some(t) = q.text.as_deref().map(str::to_lowercase).filter(|t| !t.trim().is_empty()) {
        for w in t.split_whitespace() {
            conditions.push("LOWER(COALESCE(path,'') || ' ' || COALESCE(caption,'') || ' ' || COALESCE(tags,'') || ' ' || COALESCE(ocr,'') || ' ' || COALESCE(category,'') || ' ' || COALESCE(place,'') || ' ' || COALESCE(transcript,'')) LIKE ? ESCAPE '\\'".to_string());
            // N6: "%" and "_" typed by the user are literal characters, not wildcards.
            let escaped = w.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_");
            sql_params.push(rusqlite::types::Value::Text(format!("%{escaped}%")));
        }
    }

    let where_clause = if conditions.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", conditions.join(" AND "))
    };

    let limit_clause = if q.limit > 0 {
        sql_params.push(rusqlite::types::Value::Integer(q.limit as i64));
        sql_params.push(rusqlite::types::Value::Integer(q.offset as i64));
        "LIMIT ? OFFSET ?"
    } else if q.offset > 0 {
        sql_params.push(rusqlite::types::Value::Integer(-1));
        sql_params.push(rusqlite::types::Value::Integer(q.offset as i64));
        "LIMIT ? OFFSET ?"
    } else {
        ""
    };

    let sql = format!(
        "SELECT {} FROM media {} ORDER BY COALESCE(taken_at, mtime) DESC {}",
        db::MEDIA_COLS,
        where_clause,
        limit_clause
    );

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(sql_params), db::media_from_row)?;
    let mut items = Vec::new();
    for r in rows {
        items.push(r?);
    }
    Ok(items)
}

/// True when `path` lies on a drive that is currently not mounted (unplugged USB disk, network share): its index
/// entries – captions, faces, categories – must survive a prune and come back when the drive does.
pub fn on_missing_volume(path: &Path) -> bool {
    use std::path::Component;
    let comps: Vec<Component> = path.components().collect();
    // Windows: the drive letter / UNC share itself is gone.
    if let Some(Component::Prefix(_)) = comps.first() {
        let root: PathBuf = comps.iter().take(2).collect();
        return !root.exists();
    }
    let names: Vec<&str> = comps.iter().filter_map(|c| match c {
        Component::Normal(s) => s.to_str(),
        _ => None,
    }).collect();
    // macOS /Volumes/<disk>, Linux /media/<user>/<disk>, /run/media/<user>/<disk>, /mnt/<disk>, Android /storage/<card>.
    let depth = match names.as_slice() {
        ["Volumes", ..] | ["mnt", ..] | ["storage", ..] => 2,
        ["media", ..] => 3,
        ["run", "media", ..] => 4,
        _ => return false,
    };
    if names.len() <= depth {
        return false;
    }
    let mount: PathBuf = std::iter::once(PathBuf::from("/")).chain(names[..depth].iter().map(PathBuf::from)).collect();
    !mount.exists()
}

/// Removes index entries whose files no longer exist.
#[tauri::command]
pub fn media_prune(state: State<'_, AppState>) -> AppResult<usize> {
    let conn = state.db();
    let mut stmt = conn.prepare("SELECT id, path FROM media")?;
    let gone: Vec<i64> = stmt
        .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?
        .flatten()
        .filter(|(_, p)| !Path::new(p).exists() && !on_missing_volume(Path::new(p)))
        .map(|(id, _)| id)
        .collect();
    for id in &gone {
        conn.execute("DELETE FROM media WHERE id=?1", params![id])?;
    }
    state.clear_verified_cache();
    Ok(gone.len())
}

/// Wipes the whole local index (privacy: "forget everything").
#[tauri::command]
pub fn index_clear(state: State<'_, AppState>, include_ai_cache: bool, include_log: bool) -> AppResult<()> {
    let conn = state.db();
    conn.execute_batch("DELETE FROM faces; DELETE FROM persons; DELETE FROM media;")?;
    if include_ai_cache {
        conn.execute_batch("DELETE FROM ai_cache;")?;
    }
    if include_log {
        conn.execute_batch("DELETE FROM transfer_log;")?;
    }
    conn.execute_batch("VACUUM;")?;
    state.clear_verified_cache();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unmounted_volumes_are_not_pruned() {
        if cfg!(windows) {
            return;
        }
        assert!(on_missing_volume(Path::new("/Volumes/aiomm-no-such-disk-123/Fotos/a.jpg")));
        assert!(on_missing_volume(Path::new("/media/user/aiomm-no-such-disk-123/a.jpg")));
        assert!(on_missing_volume(Path::new("/run/media/user/aiomm-no-such-disk-123/a.jpg")));
        // A file deleted from an ordinary folder is pruned as before.
        assert!(!on_missing_volume(Path::new("/Users/someone/Pictures/gone.jpg")));
        let tmp = std::env::temp_dir().join("gone.jpg");
        assert!(!on_missing_volume(&tmp));
    }
}
