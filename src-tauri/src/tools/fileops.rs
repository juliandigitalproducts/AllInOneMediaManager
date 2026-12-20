// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Reversible file operations. Nothing is ever hard-deleted: files go to the
//! OS trash (desktop, via the `trash` crate – MIT) or to All-in-One Media Manager's own trash
//! folder (mobile). Every operation is journaled so a batch can be undone.

use crate::db;
use crate::error::{AppError, AppResult};
use crate::settings::Permissions;
use crate::state::AppState;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, Runtime, State};

#[derive(Serialize, Deserialize)]
struct FaceSnapshot {
    t: f64,
    x: Option<f64>,
    y: Option<f64>,
    w: Option<f64>,
    h: Option<f64>,
    score: Option<f64>,
    descriptor: Vec<u8>,
    person_id: Option<i64>,
    #[serde(default)]
    manual: i64,
}

#[derive(Serialize, Deserialize)]
struct MediaSnapshot {
    kind: String,
    ext: String,
    size: i64,
    mtime: i64,
    qhash: Option<String>,
    fhash: Option<String>,
    width: Option<i64>,
    height: Option<i64>,
    duration: Option<f64>,
    taken_at: Option<i64>,
    camera: Option<String>,
    gps_lat: Option<f64>,
    gps_lon: Option<f64>,
    sig: Option<String>,
    vsig: Option<String>,
    sharpness: Option<f64>,
    luma: Option<f64>,
    caption: Option<String>,
    tags: Option<String>,
    ocr: Option<String>,
    category: Option<String>,
    place: Option<String>,
    transcript: Option<String>,
    decode_error: Option<String>,
    faces_scanned: i64,
    #[serde(default)]
    category_manual: i64,
    faces: Vec<FaceSnapshot>,
}

fn capture_media_snapshot(state: &AppState, path: &str) -> AppResult<Option<String>> {
    let conn = state.db();
    let row = conn
        .query_row(
            "SELECT id, kind, ext, size, mtime, qhash, fhash, width, height, duration, taken_at, camera, gps_lat, gps_lon, sig, vsig, sharpness, luma, caption, tags, ocr, category, place, transcript, decode_error, faces_scanned, category_manual
             FROM media WHERE path = ?1",
            params![path],
            |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    MediaSnapshot {
                        kind: r.get(1)?,
                        ext: r.get(2)?,
                        size: r.get(3)?,
                        mtime: r.get(4)?,
                        qhash: r.get(5)?,
                        fhash: r.get(6)?,
                        width: r.get(7)?,
                        height: r.get(8)?,
                        duration: r.get(9)?,
                        taken_at: r.get(10)?,
                        camera: r.get(11)?,
                        gps_lat: r.get(12)?,
                        gps_lon: r.get(13)?,
                        sig: r.get(14)?,
                        vsig: r.get(15)?,
                        sharpness: r.get(16)?,
                        luma: r.get(17)?,
                        caption: r.get(18)?,
                        tags: r.get(19)?,
                        ocr: r.get(20)?,
                        category: r.get(21)?,
                        place: r.get(22)?,
                        transcript: r.get(23)?,
                        decode_error: r.get(24)?,
                        faces_scanned: r.get(25)?,
                        category_manual: r.get(26)?,
                        faces: Vec::new(),
                    },
                ))
            },
        )
        .optional()?;

    let (media_id, mut snap) = match row {
        Some(pair) => pair,
        None => return Ok(None),
    };

    let mut stmt = conn.prepare("SELECT t, x, y, w, h, score, descriptor, person_id, manual FROM faces WHERE media_id = ?1")?;
    let faces = stmt
        .query_map(params![media_id], |r| {
            Ok(FaceSnapshot {
                t: r.get(0)?,
                x: r.get(1)?,
                y: r.get(2)?,
                w: r.get(3)?,
                h: r.get(4)?,
                score: r.get(5)?,
                descriptor: r.get(6)?,
                person_id: r.get(7)?,
                manual: r.get(8)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    snap.faces = faces;
    let json = serde_json::to_string(&snap).map_err(|e| AppError::msg(e.to_string()))?;
    Ok(Some(json))
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Op {
    Trash,
    Move,
    Copy,
    Rename,
}

#[derive(Deserialize)]
pub struct Action {
    pub op: Op,
    pub src: String,
    /// Target path (Move/Copy/Rename). Directories are created as needed.
    pub dst: Option<String>,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BatchResult {
    pub batch: String,
    pub ok: usize,
    pub failed: Vec<(String, String)>,
}

/// Picks `name (2).ext`, `name (3).ext`, … when the target already exists.
pub fn unique_target(p: &Path) -> PathBuf {
    if !p.exists() {
        return p.to_path_buf();
    }
    let stem = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let ext = p.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    let dir = p.parent().map(Path::to_path_buf).unwrap_or_default();
    (2..)
        .map(|i| dir.join(format!("{stem} ({i}){ext}")))
        .find(|c| !c.exists())
        .unwrap_or_else(|| p.to_path_buf())
}

/// Rename, falling back to copy + remove only across file systems (M1). The copy goes to a temporary file in the
/// target folder, is flushed, gets the original timestamps and is then renamed into place, so an interrupted copy
/// (full disk, unplugged drive) never leaves a broken file under the target name. If the source cannot be removed
/// afterwards, the copy is removed again – the file never exists twice without a journal entry.
pub fn move_file(src: &Path, dst: &Path) -> std::io::Result<()> {
    if let Some(parent) = dst.parent() {
        std::fs::create_dir_all(parent)?;
    }
    match std::fs::rename(src, dst) {
        Ok(()) => Ok(()),
        Err(e) if is_cross_device(&e) => {
            copy_preserving(src, dst)?;
            if let Err(err) = std::fs::remove_file(src) {
                let _ = std::fs::remove_file(dst);
                return Err(err);
            }
            Ok(())
        }
        Err(e) => Err(e),
    }
}

/// True when both paths name the same existing file – e.g. `IMG.jpg` and `img.jpg` on a case-insensitive file
/// system (macOS, Windows). Such a "target" is not occupied: renaming onto it only changes the spelling.
pub fn same_file(a: &Path, b: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        match (std::fs::metadata(a), std::fs::metadata(b)) {
            (Ok(x), Ok(y)) => x.dev() == y.dev() && x.ino() == y.ino(),
            _ => false,
        }
    }
    #[cfg(not(unix))]
    {
        match (a.canonicalize(), b.canonicalize()) {
            (Ok(x), Ok(y)) => x == y,
            _ => false,
        }
    }
}

fn is_cross_device(e: &std::io::Error) -> bool {
    // EXDEV (18) on Unix, ERROR_NOT_SAME_DEVICE (17) on Windows. (ErrorKind::CrossesDevices needs Rust 1.85, the
    // crate supports 1.80.)
    matches!(e.raw_os_error(), Some(18) if cfg!(unix)) || matches!(e.raw_os_error(), Some(17) if cfg!(windows))
}

/// Copies [src] to [dst] via a temporary file next to [dst], keeping the modification time.
pub fn copy_preserving(src: &Path, dst: &Path) -> std::io::Result<()> {
    let dir = dst.parent().unwrap_or_else(|| Path::new("."));
    let name = dst.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let tmp = dir.join(format!(".{name}.aiomm-part-{}", std::process::id()));
    let result = (|| {
        std::fs::copy(src, &tmp)?;
        std::fs::File::open(&tmp)?.sync_all()?;
        if let Ok(meta) = std::fs::metadata(src) {
            let _ = filetime::set_file_mtime(&tmp, filetime::FileTime::from_last_modification_time(&meta));
        }
        std::fs::rename(&tmp, dst)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result
}

fn to_trash(state: &AppState, src: &Path) -> AppResult<Option<PathBuf>> {
    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
    {
        let mode = state.settings()["trash"]["mode"].as_str().unwrap_or("os").to_string();
        if mode == "os" {
            trash::delete(src).map_err(|e| AppError::msg(e.to_string()))?;
            return Ok(None);
        }
    }
    let dir = state.app_trash_dir().join(chrono::Utc::now().format("%Y-%m-%d").to_string());
    let dst = unique_target(&dir.join(src.file_name().unwrap_or_default()));
    move_file(src, &dst)?;
    Ok(Some(dst))
}

fn journal(state: &AppState, batch: &str, op: &str, src: &str, dst: Option<&str>, snapshot: Option<&str>) -> AppResult<()> {
    state.db().execute(
        "INSERT INTO journal(batch, ts, op, src, dst, snapshot) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![batch, db::now(), op, src, dst, snapshot],
    )?;
    Ok(())
}

fn reindex_path(state: &AppState, src: &str, dst: &str) -> AppResult<()> {
    state.db().execute("UPDATE OR IGNORE media SET path=?2 WHERE path=?1", params![src, dst])?;
    Ok(())
}

/// Keep the index in step with the filesystem. Otherwise an occupied UNIQUE path makes
/// the first update in a swap a no-op, leaving both files with each other's metadata.
fn stage_move(state: &AppState, src: &Path) -> AppResult<PathBuf> {
    let tmp = src.with_file_name(format!(".aiomm-tmp-{}", uuid::Uuid::new_v4()));
    move_file(src, &tmp)?;
    if let Err(err) = reindex_path(state, &src.to_string_lossy(), &tmp.to_string_lossy()) {
        move_file(&tmp, &unique_target(src))?;
        return Err(err);
    }
    Ok(tmp)
}

/// An earlier successful move may now own the original name. Never overwrite it on rollback.
fn restore_staged(state: &AppState, tmp: &Path, original: &str, result: &mut BatchResult) {
    let target = unique_target(Path::new(original));
    if let Err(err) = move_file(tmp, &target) {
        result.failed.push((original.to_owned(), format!("{}: {err}", tmp.display())));
        return;
    }
    if let Err(err) = reindex_path(state, &tmp.to_string_lossy(), &target.to_string_lossy()) {
        result.failed.push((original.to_owned(), format!("{}: {err}", target.display())));
    }
}

/// AIO-5: a file-name suffix from the web view (e.g. "_nointro") – no path separators, no "..", only letters,
/// digits, space, '_', '-' and '.'.
pub fn validate_suffix(suffix: &str) -> AppResult<()> {
    let ok = suffix.chars().count() <= 64
        && !suffix.contains("..")
        && suffix.chars().all(|c| c.is_alphanumeric() || matches!(c, ' ' | '_' | '-' | '.'));
    if ok {
        Ok(())
    } else {
        Err(AppError::msg("invalid file name suffix (allowed: letters, digits, space, _ - .)"))
    }
}

/// AIO-2: the target of a move, rename or copy must
/// - be a media file (or an XMP sidecar) – the same rule `save_bytes` applies, so a file saved as `x.jpg` cannot be
///   turned into `evil.plist` or `.zshrc` afterwards,
/// - pass `check_write_target` (no system folders, no hidden or Library/AppData folders in the home folder),
/// - on desktop lie in a folder the user granted (or the app data folder), unless it stays in the source's own folder.
fn check_target(state: &AppState, src: &Path, dst: &Path) -> AppResult<()> {
    let name = dst.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if name.is_empty() || name.starts_with('.') {
        return Err(AppError::msg(format!("invalid target name: {}", dst.display())));
    }
    if dst.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
        return Err(AppError::msg("'..' is not allowed in target paths"));
    }
    let ext = dst.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if crate::media::magic::kind_of_ext(&ext).is_none() && ext != "xmp" {
        return Err(AppError::msg(format!("cannot create files of type '.{ext}'")));
    }
    // Nearest existing folder: no system folder, no hidden/Library/AppData folder in the home folder (missing
    // folders below it may be created by the move/copy).
    state.check_write_target(dst)?;
    if cfg!(mobile) {
        return Ok(());
    }
    let canon_parent = |p: &Path| p.parent().and_then(|d| d.canonicalize().ok());
    if canon_parent(dst).is_some() && canon_parent(dst) == canon_parent(src) {
        return Ok(());
    }
    let existing = dst.ancestors().skip(1).find(|a| !a.as_os_str().is_empty() && a.is_dir());
    match existing {
        Some(dir) if state.is_path_allowed(dir) => Ok(()),
        _ => Err(AppError::msg(format!("target folder not granted: {}", dst.display()))),
    }
}

pub fn apply(state: &AppState, actions: &[Action]) -> AppResult<BatchResult> {
    let perms = state.permissions();
    // Checked before the first file, so the app can ask for the permission instead of failing file by file.
    if actions.iter().any(|a| a.op == Op::Trash) {
        Permissions::require(perms.delete_files, "deleteFiles")?;
    }
    // AIO-2: copying creates files as well, so it needs the same permission as moving.
    if actions.iter().any(|a| matches!(a.op, Op::Move | Op::Rename | Op::Copy)) {
        Permissions::require(perms.modify_files, "modifyFiles")?;
    }
    // M6: the web view may only touch files the user granted (indexed media, chosen folders), and targets must not
    // lie in system folders – a compromised page cannot move or trash arbitrary files.
    for a in actions {
        // A missing source fails later as an ordinary per-file error.
        if Path::new(&a.src).exists() && !state.is_path_allowed(Path::new(&a.src)) {
            return Err(AppError::msg(format!("not allowed: {}", a.src)));
        }
        if let Some(d) = a.dst.as_deref() {
            check_target(state, Path::new(&a.src), Path::new(d))?;
        }
    }
    let batch = uuid::Uuid::new_v4().to_string();
    let mut res = BatchResult { batch: batch.clone(), ..Default::default() };
    // A renames to B while B renames to C (numbering, swapped names …): first move every such file to a temporary
    // name, so no target is still occupied and nothing gets a " (2)" suffix the preview did not show.
    let moves = |a: &&Action| matches!(a.op, Op::Move | Op::Rename) && a.dst.as_deref() != Some(a.src.as_str());
    let sources: std::collections::HashSet<&str> = actions.iter().filter(moves).map(|a| a.src.as_str()).collect();
    let mut staged: std::collections::HashMap<String, std::path::PathBuf> = Default::default();
    if actions.iter().filter(moves).any(|a| a.dst.as_deref().is_some_and(|d| sources.contains(d))) {
        for a in actions.iter().filter(moves) {
            match stage_move(state, Path::new(&a.src)) {
                Ok(tmp) => {
                    staged.insert(a.src.clone(), tmp);
                }
                Err(e) => {
                    res.failed.push((a.src.clone(), e.to_string()));
                    for (orig, tmp) in staged.drain() {
                        restore_staged(state, &tmp, &orig, &mut res);
                    }
                    return Ok(res);
                }
            }
        }
    }
    for a in actions {
        if res.failed.iter().any(|(f, _)| f == &a.src) {
            continue;
        }
        let is_staged = staged.contains_key(&a.src);
        let src = staged.get(&a.src).map(|p| p.as_path()).unwrap_or_else(|| Path::new(&a.src));
        let r: AppResult<()> = (|| {
            match a.op {
                Op::Trash => {
                    Permissions::require(perms.delete_files, "deleteFiles")?;
                    let snapshot = capture_media_snapshot(state, &a.src)?;
                    let dst = to_trash(state, src)?;
                    let dst_s = dst.as_ref().map(|d| d.to_string_lossy().into_owned());
                    journal(state, &batch, "trash", &a.src, dst_s.as_deref(), snapshot.as_deref())?;
                    state.db().execute("DELETE FROM media WHERE path=?1", params![a.src])?;
                }
                Op::Move | Op::Rename => {
                    Permissions::require(perms.modify_files, "modifyFiles")?;
                    // A no-op (target == source) must not turn into "name (2).ext" through unique_target.
                    if !is_staged && a.dst.as_deref() == Some(a.src.as_str()) {
                        return Ok(());
                    }
                    let wanted = Path::new(a.dst.as_deref().ok_or_else(|| AppError::msg("missing target"))?);
                    // Case-only rename (IMG.jpg → img.jpg on a case-insensitive disk): the target "exists" but is the
                    // file itself, so it is renamed in place instead of becoming "img (2).jpg".
                    let dst = if same_file(src, wanted) { wanted.to_path_buf() } else { unique_target(wanted) };
                    move_file(src, &dst)?;
                    let dst_s = dst.to_string_lossy().into_owned();
                    if let Err(e) = journal(state, &batch, if a.op == Op::Move { "move" } else { "rename" }, &a.src, Some(&dst_s), None) {
                        let _ = move_file(&dst, src);
                        return Err(e);
                    }
                    if let Err(e) = reindex_path(state, &src.to_string_lossy(), &dst_s) {
                        eprintln!("[fileops::apply] failed to reindex {:?} -> {:?}: {}", a.src, dst_s, e);
                    }
                }
                Op::Copy => {
                    Permissions::require(perms.modify_files, "modifyFiles")?;
                    let dst = unique_target(Path::new(a.dst.as_deref().ok_or_else(|| AppError::msg("missing target"))?));
                    if let Some(parent) = dst.parent() {
                        std::fs::create_dir_all(parent)?;
                    }
                    if let Err(e) = copy_preserving(src, &dst) {
                        return Err(AppError::from(e));
                    }
                    if let Err(e) = journal(state, &batch, "copy", &a.src, Some(&dst.to_string_lossy()), None) {
                        if dst.exists() {
                            let _ = std::fs::remove_file(&dst);
                        }
                        return Err(e);
                    }
                }
            }
            Ok(())
        })();
        match r {
            Ok(()) => {
                if is_staged {
                    staged.remove(&a.src);
                }
                res.ok += 1;
            }
            Err(e) => {
                if let Some(tmp) = staged.remove(&a.src) {
                    if tmp.exists() {
                        restore_staged(state, &tmp, &a.src, &mut res);
                    }
                }
                res.failed.push((a.src.clone(), e.to_string()));
            }
        }
    }
    // Clean up any remaining staged files
    for (orig, tmp) in staged.drain() {
        if tmp.exists() {
            restore_staged(state, &tmp, &orig, &mut res);
        }
    }
    state.clear_verified_cache();
    Ok(res)
}

#[tauri::command]
pub async fn files_apply<R: Runtime>(app: AppHandle<R>, actions: Vec<Action>) -> AppResult<BatchResult> {
    // AIO-6: copying across devices or into the trash can take minutes – not on a Tokio worker.
    tauri::async_runtime::spawn_blocking(move || apply(&app.state::<AppState>(), &actions))
        .await
        .map_err(|e| AppError::msg(e.to_string()))?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchInfo {
    pub batch: String,
    pub ts: i64,
    pub count: i64,
    pub ops: String,
    pub undoable: bool,
}

#[tauri::command]
pub fn journal_batches(state: State<'_, AppState>) -> AppResult<Vec<BatchInfo>> {
    let conn = state.db();
    let mut stmt = conn.prepare(
        "SELECT batch, MAX(ts), COUNT(*), GROUP_CONCAT(DISTINCT op), MIN(undone)=0 AND SUM(op='trash' AND dst IS NULL)=0
         FROM journal GROUP BY batch ORDER BY MAX(ts) DESC LIMIT 50",
    )?;
    let rows = stmt
        .query_map([], |r| {
            Ok(BatchInfo { batch: r.get(0)?, ts: r.get(1)?, count: r.get(2)?, ops: r.get(3)?, undoable: r.get(4)? })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

struct JournalUndoRow {
    id: i64,
    op: String,
    src: String,
    dst: Option<String>,
    snapshot: Option<String>,
}

/// Reverts a batch in reverse order. OS-trash entries cannot be restored
/// programmatically on every platform; they are reported for manual restore.
pub fn undo_batch(state: &AppState, batch: &str) -> AppResult<BatchResult> {
    let entries: Vec<JournalUndoRow> = {
        let conn = state.db();
        let mut stmt = conn.prepare("SELECT id, op, src, dst, snapshot FROM journal WHERE batch=?1 AND undone=0 ORDER BY id DESC")?;
        let rows = stmt
            .query_map(params![batch], |r| {
                Ok(JournalUndoRow {
                    id: r.get(0)?,
                    op: r.get(1)?,
                    src: r.get(2)?,
                    dst: r.get(3)?,
                    snapshot: r.get(4)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    let mut res = BatchResult { batch: batch.to_string(), ..Default::default() };
    // Swapped or shifted names (1→2, 2→3): reverting 2→3 first would find "2" still taken and end up as "2 (2)".
    // Like apply(), every moved file of the batch first gets a temporary name when an original name is still
    // occupied by another file of the same batch, so the undo restores exactly the old names.
    let moved = |e: &&JournalUndoRow| matches!(e.op.as_str(), "move" | "rename") && e.dst.as_deref().is_some_and(|d| d != e.src && Path::new(d).exists());
    let current: std::collections::HashSet<&str> = entries.iter().filter(moved).filter_map(|e| e.dst.as_deref()).collect();
    let mut staged: std::collections::HashMap<i64, std::path::PathBuf> = Default::default();
    if entries.iter().filter(moved).any(|e| current.contains(e.src.as_str())) {
        for e in entries.iter().filter(moved) {
            let d = Path::new(e.dst.as_deref().unwrap_or_default());
            let tmp = match stage_move(state, d) {
                Ok(tmp) => tmp,
                Err(err) => {
                    for (id, t) in staged.drain() {
                        if let Some(orig) = entries.iter().find(|x| x.id == id).and_then(|x| x.dst.as_deref()) {
                            restore_staged(state, &t, orig, &mut res);
                        }
                    }
                    res.failed.push((e.src.clone(), err.to_string()));
                    return Ok(res);
                }
            };
            staged.insert(e.id, tmp);
        }
    }
    for entry in entries {
        let r: AppResult<()> = match (entry.op.as_str(), entry.dst.as_deref()) {
            ("move" | "rename", Some(d)) if staged.contains_key(&entry.id) => {
                let tmp = staged.remove(&entry.id).unwrap_or_default();
                let target = unique_target(Path::new(&entry.src));
                let target_str = target.to_string_lossy().into_owned();
                match move_file(&tmp, &target) {
                    Ok(()) => reindex_path(state, &tmp.to_string_lossy(), &target_str),
                    Err(e) => {
                        restore_staged(state, &tmp, d, &mut res);
                        Err(AppError::from(e))
                    }
                }
            }
            ("move" | "rename", Some(d)) => {
                let dp = Path::new(d);
                if !dp.exists() {
                    Err(AppError::msg(format!("source file no longer exists: {d}")))
                } else {
                    let target = unique_target(Path::new(&entry.src));
                    let target_str = target.to_string_lossy().into_owned();
                    move_file(dp, &target).map_err(AppError::from).and_then(|_| reindex_path(state, d, &target_str))
                }
            }
            ("trash", Some(d)) => {
                let dp = Path::new(d);
                if !dp.exists() {
                    Err(AppError::msg(format!("source file no longer exists: {d}")))
                } else {
                    let target = unique_target(Path::new(&entry.src));
                    let target_str = target.to_string_lossy().into_owned();
                    move_file(dp, &target)?;
                    if let Some(snap_json) = entry.snapshot.as_deref() {
                        if let Ok(snap) = serde_json::from_str::<MediaSnapshot>(snap_json) {
                            // The file is already back in place: the index restore must not fail half-way. A person
                            // can have been re-clustered or merged away since the trash (faces.person_id is a foreign
                            // key), so such faces come back unassigned instead of aborting the undo; media and faces
                            // are written in one transaction.
                            let conn = state.db();
                            let tx = conn.unchecked_transaction()?;
                            tx.execute(
                                "INSERT OR REPLACE INTO media(path, kind, ext, size, mtime, qhash, fhash, width, height, duration, taken_at, camera, gps_lat, gps_lon, sig, vsig, sharpness, luma, caption, tags, ocr, category, place, transcript, decode_error, faces_scanned, category_manual)
                                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27)",
                                params![
                                    target_str, snap.kind, snap.ext, snap.size, snap.mtime, snap.qhash, snap.fhash,
                                    snap.width, snap.height, snap.duration, snap.taken_at, snap.camera, snap.gps_lat, snap.gps_lon,
                                    snap.sig, snap.vsig, snap.sharpness, snap.luma, snap.caption, snap.tags, snap.ocr,
                                    snap.category, snap.place, snap.transcript, snap.decode_error, snap.faces_scanned, snap.category_manual
                                ],
                            )?;
                            let media_id = tx.last_insert_rowid();
                            for f in snap.faces {
                                tx.execute(
                                    "INSERT INTO faces(media_id, t, x, y, w, h, score, descriptor, person_id, manual)
                                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, (SELECT id FROM persons WHERE id = ?9), ?10)",
                                    params![media_id, f.t, f.x, f.y, f.w, f.h, f.score, f.descriptor, f.person_id, f.manual],
                                )?;
                            }
                            tx.commit()?;
                        } else {
                            let _ = reindex_path(state, d, &target_str);
                        }
                    } else {
                        let _ = reindex_path(state, d, &target_str);
                    }
                    Ok(())
                }
            }
            // The copy goes to the trash like every other removal – never a hard delete (it may have been edited
            // since).
            ("copy", Some(d)) => match Path::new(d).exists() {
                true => to_trash(state, Path::new(d)).map(|_| ()),
                false => Ok(()),
            },
            _ => Err(AppError::msg("moved to the system trash – restore it from there")),
        };
        match r {
            Ok(()) => {
                state.db().execute("UPDATE journal SET undone=1 WHERE id=?1", params![entry.id])?;
                res.ok += 1;
            }
            Err(e) => res.failed.push((entry.src, e.to_string())),
        }
    }
    Ok(res)
}

#[tauri::command]
pub fn journal_undo(state: State<'_, AppState>, batch: String) -> AppResult<BatchResult> {
    undo_batch(&state, &batch)
}

#[cfg(test)]
mod apply_tests {
    use super::*;

    fn state(dir: &Path, modify: bool) -> AppState {
        let conn = crate::db::open(&dir.join("test.db")).unwrap();
        let st = AppState::new(conn, dir.to_path_buf()).unwrap();
        st.replace_settings(serde_json::json!({ "permissions": { "modifyFiles": modify, "deleteFiles": false } }));
        st
    }

    fn rename(src: &Path, dst: &Path) -> Action {
        Action { op: Op::Rename, src: src.to_string_lossy().into_owned(), dst: Some(dst.to_string_lossy().into_owned()) }
    }

    #[test]
    fn staged_swap_keeps_media_ids_and_undo_restores_them() {
        let dir = std::env::temp_dir().join(format!("aiomm-swap-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let st = state(&dir, true);
        let (a, b) = (dir.join("a.jpg"), dir.join("b.jpg"));
        for (id, path) in [(1, &a), (2, &b)] {
            std::fs::write(path, id.to_string()).unwrap();
            st.db().execute("INSERT INTO media (id, path, kind, ext, size, mtime) VALUES (?1, ?2, 'photo', 'jpg', 1, 100)",
                params![id, path.to_string_lossy()]).unwrap();
        }
        let indexed = |id: i64| st.db().query_row("SELECT path FROM media WHERE id=?1", [id], |r| r.get::<_, String>(0)).unwrap();
        let res = apply(&st, &[rename(&a, &b), rename(&b, &a)]).unwrap();
        assert_eq!(res.ok, 2);
        assert_eq!(indexed(1), b.to_string_lossy());
        assert_eq!(indexed(2), a.to_string_lossy());
        assert_eq!(undo_batch(&st, &res.batch).unwrap().ok, 2);
        assert_eq!(indexed(1), a.to_string_lossy());
        assert_eq!(indexed(2), b.to_string_lossy());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn staged_failure_never_overwrites_a_successful_move() {
        let dir = std::env::temp_dir().join(format!("aiomm-failure-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let st = state(&dir, true);
        let (a, b) = (dir.join("a.jpg"), dir.join("b.jpg"));
        std::fs::write(&a, "A").unwrap();
        std::fs::write(&b, "B").unwrap();
        let invalid = dir.join(format!("{}.jpg", "z".repeat(300)));
        let res = apply(&st, &[rename(&a, &b), rename(&b, &invalid)]).unwrap();
        assert_eq!(res.failed.len(), 1);
        assert_eq!(std::fs::read_to_string(&b).unwrap(), "A");
        assert_eq!(std::fs::read_to_string(dir.join("b (2).jpg")).unwrap(), "B");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn undo_of_chained_renames_restores_the_exact_old_names() {
        let dir = std::env::temp_dir().join(format!("aiomm-apply-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let (a, b, c) = (dir.join("1.jpg"), dir.join("2.jpg"), dir.join("3.jpg"));
        std::fs::write(&a, "A").unwrap();
        std::fs::write(&b, "B").unwrap();
        let st = state(&dir, true);
        let res = apply(&st, &[rename(&a, &b), rename(&b, &c)]).unwrap();
        assert_eq!(res.ok, 2);
        let undo = undo_batch(&st, &res.batch).unwrap();
        assert_eq!(undo.ok, 2, "{:?}", undo.failed);
        assert_eq!(std::fs::read_to_string(&a).unwrap(), "A");
        assert_eq!(std::fs::read_to_string(&b).unwrap(), "B");
        assert!(!c.exists());
        let names: Vec<_> = std::fs::read_dir(&dir).unwrap().filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.contains(".jpg")).collect();
        assert_eq!(names.len(), 2, "no leftovers or (2) copies: {names:?}");
        // A second undo of the same batch does nothing.
        assert_eq!(undo_batch(&st, &res.batch).unwrap().ok, 0);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn undo_of_a_plain_rename_batch() {
        let dir = std::env::temp_dir().join(format!("aiomm-apply-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let files: Vec<_> = (0..5).map(|i| dir.join(format!("IMG_{i}.jpg"))).collect();
        for (i, f) in files.iter().enumerate() {
            std::fs::write(f, i.to_string()).unwrap();
        }
        let st = state(&dir, true);
        let acts: Vec<_> = files.iter().enumerate().map(|(i, f)| rename(f, &dir.join(format!("2024_{i:03}.jpg")))).collect();
        let res = apply(&st, &acts).unwrap();
        assert_eq!(res.ok, 5);
        assert_eq!(undo_batch(&st, &res.batch).unwrap().ok, 5);
        for (i, f) in files.iter().enumerate() {
            assert_eq!(std::fs::read_to_string(f).unwrap(), i.to_string());
        }
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn chained_renames_get_exactly_the_planned_names() {
        let dir = std::env::temp_dir().join(format!("aiomm-apply-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let (a, b, c) = (dir.join("1.jpg"), dir.join("2.jpg"), dir.join("3.jpg"));
        std::fs::write(&a, "A").unwrap();
        std::fs::write(&b, "B").unwrap();
        let st = state(&dir, true);
        // 1 → 2 and 2 → 3: without staging, 1 would land on "2 (2).jpg".
        let res = apply(&st, &[rename(&a, &b), rename(&b, &c)]).unwrap();
        assert_eq!(res.ok, 2, "{:?}", res.failed);
        assert_eq!(std::fs::read_to_string(&b).unwrap(), "A");
        assert_eq!(std::fs::read_to_string(&c).unwrap(), "B");
        assert!(!a.exists());
        let left: Vec<_> = std::fs::read_dir(&dir).unwrap().filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.ends_with(".jpg")).collect();
        assert_eq!(left.len(), 2, "{left:?}");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn missing_permission_fails_the_whole_batch_so_the_app_can_ask() {
        let dir = std::env::temp_dir().join(format!("aiomm-apply-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let a = dir.join("x.jpg");
        std::fs::write(&a, "X").unwrap();
        let st = state(&dir, false);
        let err = apply(&st, &[rename(&a, &dir.join("y.jpg"))]).err().expect("must fail");
        assert!(err.to_string().contains("modifyFiles"), "{err}");
        assert!(a.exists());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn staging_rolls_back_on_failure_without_leaving_tmp_files() {
        let dir = std::env::temp_dir().join(format!("aiomm-apply-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let (a, b) = (dir.join("1.jpg"), dir.join("2.jpg"));
        let missing = dir.join("nonexistent.jpg");
        std::fs::write(&a, "A").unwrap();
        std::fs::write(&b, "B").unwrap();
        let st = state(&dir, true);
        // a targets b, b targets missing, missing targets a (chained, but missing doesn't exist so staging fails)
        let res = apply(&st, &[rename(&a, &b), rename(&b, &missing), rename(&missing, &a)]).unwrap();
        assert!(!res.failed.is_empty());
        // Both existing files must still exist in their original state, no tmp files left
        assert!(a.exists());
        assert!(b.exists());
        let entries: Vec<_> = std::fs::read_dir(&dir).unwrap().filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        assert!(!entries.iter().any(|name| name.starts_with(".aiomm-tmp")), "tmp file was left: {entries:?}");
        std::fs::remove_dir_all(&dir).ok();
    }
}

#[cfg(test)]
mod review_1110_tests {
    use super::*;

    #[test]
    fn copy_keeps_modification_time_and_leaves_no_part_file() {
        let d = std::env::temp_dir().join(format!("aiomm-copy-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        let src = d.join("a.jpg");
        std::fs::write(&src, b"data").unwrap();
        filetime::set_file_mtime(&src, filetime::FileTime::from_unix_time(1_600_000_000, 0)).unwrap();
        let dst = d.join("sub").join("a.jpg");
        std::fs::create_dir_all(dst.parent().unwrap()).unwrap();
        copy_preserving(&src, &dst).unwrap();
        let mt = filetime::FileTime::from_last_modification_time(&std::fs::metadata(&dst).unwrap());
        assert_eq!(mt.unix_seconds(), 1_600_000_000);
        assert!(!std::fs::read_dir(dst.parent().unwrap()).unwrap().any(|e| e.unwrap().file_name().to_string_lossy().contains("aiomm-part")));
        std::fs::remove_dir_all(&d).ok();
    }

    #[test]
    fn trash_and_undo_restores_media_and_faces() {
        let d = std::env::temp_dir().join(format!("aiomm-trash-undo-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        let file = d.join("portrait.jpg");
        std::fs::write(&file, b"image-data").unwrap();
        let file_str = file.to_string_lossy().into_owned();

        let conn = crate::db::open(&d.join("test.db")).unwrap();
        let st = AppState::new(conn, d.clone()).unwrap();
        st.replace_settings(serde_json::json!({
            "permissions": { "modifyFiles": true, "deleteFiles": true },
            "trash": { "mode": "app" }
        }));

        // Insert media entry
        st.db().execute(
            "INSERT INTO media (path, kind, ext, size, mtime, caption, tags) VALUES (?1, 'photo', 'jpg', 10, 100, 'A portrait', 'family')",
            params![file_str],
        ).unwrap();
        let media_id = st.db().last_insert_rowid();

        // Insert a face
        st.db().execute(
            "INSERT INTO faces (media_id, t, x, y, w, h, score, descriptor) VALUES (?1, 0.0, 10.0, 10.0, 50.0, 50.0, 0.98, ?2)",
            params![media_id, vec![1u8, 2, 3, 4]],
        ).unwrap();

        // Trash the file
        let apply_res = apply(&st, &[Action { op: Op::Trash, src: file_str.clone(), dst: None }]).unwrap();
        assert_eq!(apply_res.ok, 1);
        assert!(!file.exists(), "original file must be moved to trash");

        // Verify media and face are deleted from DB
        let count_media: i64 = st.db().query_row("SELECT COUNT(*) FROM media WHERE path = ?1", params![file_str], |r| r.get(0)).unwrap();
        assert_eq!(count_media, 0);
        let count_faces: i64 = st.db().query_row("SELECT COUNT(*) FROM faces WHERE media_id = ?1", params![media_id], |r| r.get(0)).unwrap();
        assert_eq!(count_faces, 0);

        // Undo the batch
        let undo_res = undo_batch(&st, &apply_res.batch).unwrap();
        assert_eq!(undo_res.ok, 1);
        assert!(file.exists(), "original file must be restored");

        // Verify media and faces are restored
        let (restored_caption, restored_tags): (Option<String>, Option<String>) = st.db().query_row(
            "SELECT caption, tags FROM media WHERE path = ?1",
            params![file_str],
            |r| Ok((r.get(0)?, r.get(1)?)),
        ).unwrap();
        assert_eq!(restored_caption.as_deref(), Some("A portrait"));
        assert_eq!(restored_tags.as_deref(), Some("family"));

        let restored_faces_count: i64 = st.db().query_row(
            "SELECT COUNT(*) FROM faces WHERE media_id = (SELECT id FROM media WHERE path = ?1)",
            params![file_str],
            |r| r.get(0),
        ).unwrap();
        assert_eq!(restored_faces_count, 1);

        std::fs::remove_dir_all(&d).ok();
    }

    /// V3: what the user set by hand survives trash + undo (category and face assignment stay "manual").
    #[test]
    fn trash_and_undo_keeps_manual_category_and_faces() {
        let d = std::env::temp_dir().join(format!("aiomm-trash-manual-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        let file = d.join("mia.jpg");
        std::fs::write(&file, b"image-data").unwrap();
        let file_str = file.to_string_lossy().into_owned();
        let st = AppState::new(crate::db::open(&d.join("test.db")).unwrap(), d.clone()).unwrap();
        st.replace_settings(serde_json::json!({ "permissions": { "modifyFiles": true, "deleteFiles": true }, "trash": { "mode": "app" } }));
        st.db().execute("INSERT INTO media (path, kind, ext, size, mtime) VALUES (?1, 'image', 'jpg', 10, 100)", params![file_str]).unwrap();
        let media_id = st.db().last_insert_rowid();
        crate::ai::set_category(&st.db(), &[media_id], Some("Familie".into())).unwrap();
        st.db().execute("INSERT INTO persons(name, source, created) VALUES ('Mia', 'manual', 1)", []).unwrap();
        let pid = st.db().last_insert_rowid();
        st.db().execute("INSERT INTO faces (media_id, descriptor, person_id, manual) VALUES (?1, x'01', ?2, 1)", params![media_id, pid]).unwrap();

        let res = apply(&st, &[Action { op: Op::Trash, src: file_str.clone(), dst: None }]).unwrap();
        assert_eq!(res.ok, 1);
        assert_eq!(undo_batch(&st, &res.batch).unwrap().ok, 1);
        let (cat, manual): (Option<String>, bool) =
            st.db().query_row("SELECT category, category_manual FROM media WHERE path=?1", params![file_str], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!((cat.as_deref(), manual), (Some("Familie"), true));
        let (fp, fm): (Option<i64>, bool) = st
            .db()
            .query_row("SELECT person_id, manual FROM faces WHERE media_id=(SELECT id FROM media WHERE path=?1)", params![file_str], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap();
        assert_eq!((fp, fm), (Some(pid), true));
        std::fs::remove_dir_all(&d).ok();
    }

    /// A trash entry journaled by the previous version (snapshot without the manual flags) can still be undone.
    #[test]
    fn snapshot_of_the_previous_version_still_reads() {
        let old = r#"{"kind":"image","ext":"jpg","size":1,"mtime":1,"qhash":null,"fhash":null,"width":null,"height":null,"duration":null,"taken_at":null,"camera":null,"gps_lat":null,"gps_lon":null,"sig":null,"vsig":null,"sharpness":null,"luma":null,"caption":null,"tags":null,"ocr":null,"category":"Natur","place":null,"transcript":null,"decode_error":null,"faces_scanned":1,
            "faces":[{"t":0.0,"x":null,"y":null,"w":null,"h":null,"score":null,"descriptor":[1],"person_id":null}]}"#;
        let snap: MediaSnapshot = serde_json::from_str(old).unwrap();
        assert_eq!(snap.category_manual, 0);
        assert_eq!(snap.faces[0].manual, 0);
    }
}

#[cfg(test)]
mod review_1112_tests {
    use super::*;

    #[test]
    fn rename_onto_itself_keeps_the_name() {
        let d = std::env::temp_dir().join(format!("aiomm-noop-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        let f = d.join("a.jpg");
        std::fs::write(&f, "A").unwrap();
        let st = AppState::new(crate::db::open(&d.join("test.db")).unwrap(), d.clone()).unwrap();
        st.replace_settings(serde_json::json!({ "permissions": { "modifyFiles": true } }));
        let p = f.to_string_lossy().into_owned();
        let res = apply(&st, &[Action { op: Op::Rename, src: p.clone(), dst: Some(p) }]).unwrap();
        assert_eq!(res.ok, 1, "{:?}", res.failed);
        assert!(f.exists());
        assert!(!d.join("a (2).jpg").exists());
        std::fs::remove_dir_all(&d).ok();
    }

    #[test]
    fn undo_trash_survives_a_person_that_no_longer_exists() {
        let d = std::env::temp_dir().join(format!("aiomm-undo-person-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        let file = d.join("p.jpg");
        std::fs::write(&file, b"img").unwrap();
        let file_str = file.to_string_lossy().into_owned();
        let st = AppState::new(crate::db::open(&d.join("test.db")).unwrap(), d.clone()).unwrap();
        st.replace_settings(serde_json::json!({
            "permissions": { "modifyFiles": true, "deleteFiles": true },
            "trash": { "mode": "app" }
        }));
        st.db().execute("INSERT INTO media (path, kind, ext, size, mtime) VALUES (?1, 'image', 'jpg', 3, 1)", params![file_str]).unwrap();
        let media_id = st.db().last_insert_rowid();
        st.db().execute("INSERT INTO persons (name, source, created) VALUES ('Ann', 'manual', 1)", []).unwrap();
        let pid = st.db().last_insert_rowid();
        st.db()
            .execute("INSERT INTO faces (media_id, t, descriptor, person_id) VALUES (?1, 0, ?2, ?3)", params![media_id, vec![0u8; 4], pid])
            .unwrap();
        let res = apply(&st, &[Action { op: Op::Trash, src: file_str.clone(), dst: None }]).unwrap();
        assert_eq!(res.ok, 1);
        // Re-clustering removes the person after the file went to the trash.
        st.db().execute("DELETE FROM persons", []).unwrap();
        let undo = undo_batch(&st, &res.batch).unwrap();
        assert_eq!(undo.ok, 1, "{:?}", undo.failed);
        assert!(file.exists());
        let (faces, person): (i64, Option<i64>) = st
            .db()
            .query_row(
                "SELECT COUNT(*), MAX(person_id) FROM faces WHERE media_id = (SELECT id FROM media WHERE path = ?1)",
                params![file_str],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!((faces, person), (1, None));
        std::fs::remove_dir_all(&d).ok();
    }
}

#[cfg(test)]
mod review_1112b_tests {
    use super::*;

    fn st(d: &Path) -> AppState {
        let st = AppState::new(crate::db::open(&d.join("test.db")).unwrap(), d.to_path_buf()).unwrap();
        st.replace_settings(serde_json::json!({ "permissions": { "modifyFiles": true }, "trash": { "mode": "app" } }));
        st
    }

    #[test]
    fn case_only_rename_keeps_the_planned_name() {
        let d = std::env::temp_dir().join(format!("aiomm-case-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        let src = d.join("IMG.jpg");
        std::fs::write(&src, "A").unwrap();
        let dst = d.join("img.jpg");
        let st = st(&d);
        let res = apply(&st, &[Action { op: Op::Rename, src: src.to_string_lossy().into_owned(), dst: Some(dst.to_string_lossy().into_owned()) }]).unwrap();
        assert_eq!(res.ok, 1, "{:?}", res.failed);
        let names: Vec<String> = std::fs::read_dir(&d).unwrap().filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.ends_with(".jpg")).collect();
        assert_eq!(names, vec!["img.jpg".to_string()]);
        std::fs::remove_dir_all(&d).ok();
    }

    #[test]
    fn undo_of_a_copy_moves_it_to_the_trash() {
        let d = std::env::temp_dir().join(format!("aiomm-undo-copy-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        let src = d.join("a.jpg");
        std::fs::write(&src, "A").unwrap();
        let dst = d.join("copy").join("a.jpg");
        std::fs::create_dir_all(dst.parent().unwrap()).unwrap();
        let st = st(&d);
        let res = apply(&st, &[Action { op: Op::Copy, src: src.to_string_lossy().into_owned(), dst: Some(dst.to_string_lossy().into_owned()) }]).unwrap();
        assert_eq!(res.ok, 1, "{:?}", res.failed);
        let undo = undo_batch(&st, &res.batch).unwrap();
        assert_eq!(undo.ok, 1, "{:?}", undo.failed);
        assert!(!dst.exists());
        assert!(src.exists());
        let trashed = walkdir::WalkDir::new(st.app_trash_dir()).into_iter().flatten().any(|e| e.file_name() == "a.jpg");
        assert!(trashed, "the copy must be recoverable from the trash");
        std::fs::remove_dir_all(&d).ok();
    }
}

#[cfg(test)]
mod review_1116_tests {
    use super::*;

    fn setup(modify: bool) -> (PathBuf, PathBuf, AppState) {
        let root = std::env::temp_dir().join(format!("aiomm-1116-{}", uuid::Uuid::new_v4()));
        let data = root.join("data");
        let media = root.join("media");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&media).unwrap();
        let st = AppState::new(crate::db::open(&data.join("test.db")).unwrap(), data).unwrap();
        st.replace_settings(serde_json::json!({ "permissions": { "modifyFiles": modify } }));
        st.allow_path(&media).unwrap();
        (root, media, st)
    }

    fn copy(src: &Path, dst: &Path) -> Action {
        Action { op: Op::Copy, src: src.to_string_lossy().into_owned(), dst: Some(dst.to_string_lossy().into_owned()) }
    }

    #[test]
    fn copy_needs_the_modify_permission() {
        let (root, media, st) = setup(false);
        let src = media.join("a.jpg");
        std::fs::write(&src, "A").unwrap();
        let err = apply(&st, &[copy(&src, &media.join("b.jpg"))]).err().expect("must fail");
        assert!(err.to_string().contains("modifyFiles"), "{err}");
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn targets_must_be_media_files_in_granted_folders() {
        let (root, media, st) = setup(true);
        let src = media.join("a.jpg");
        std::fs::write(&src, "A").unwrap();
        // A media file cannot become a plist, a script or a dot file.
        for bad in ["evil.plist", "run.sh", ".zshrc", "noext"] {
            assert!(apply(&st, &[copy(&src, &media.join(bad))]).is_err(), "{bad} must be refused");
            assert!(apply(&st, &[Action { op: Op::Rename, src: src.to_string_lossy().into_owned(), dst: Some(media.join(bad).to_string_lossy().into_owned()) }]).is_err());
        }
        // A folder the user never granted is no target either.
        let other = root.join("other");
        std::fs::create_dir_all(&other).unwrap();
        assert!(apply(&st, &[copy(&src, &other.join("a.jpg"))]).is_err());
        // Granted folder (and new subfolders below it) is fine.
        let res = apply(&st, &[copy(&src, &media.join("sub").join("b.jpg"))]).unwrap();
        assert_eq!(res.ok, 1, "{:?}", res.failed);
        assert!(src.exists());
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn suffix_rejects_path_parts() {
        for ok in ["", "_nointro", "_cover 2", "-v1.final", "_ü"] {
            assert!(validate_suffix(ok).is_ok(), "{ok}");
        }
        for bad in ["/../../tmp/x", "..", "a/b", "a\\b", "x\0", "a:b"] {
            assert!(validate_suffix(bad).is_err(), "{bad}");
        }
    }
}
