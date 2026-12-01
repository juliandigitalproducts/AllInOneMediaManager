// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Shared application state.

use crate::error::{AppError, AppResult};
use rusqlite::{params, Connection};
use serde::Serialize;
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::{AppHandle, Emitter, Runtime};

/// Grants of source folders/files the user picked (native dialog, drag & drop, mobile file browser). Kept in a file
/// the backend owns, not in the settings the web view can write (AIO-3).
const GRANTS_FILE: &str = "grants.json";
/// Entries of the `media://` verified-path cache; the oldest are evicted first instead of clearing the whole cache.
const VERIFIED_CACHE_MAX: usize = 4096;

#[derive(Default)]
struct VerifiedCache {
    set: HashSet<PathBuf>,
    order: VecDeque<PathBuf>,
}

pub struct AppState {
    db: Mutex<Connection>,
    /// Separate read-only connection for the `media://` hot path (WAL allows reads while a scan writes), so thumbnails
    /// and video seeking do not wait for the main connection (AIO-12). `None` when it could not be opened.
    read_db: Option<Mutex<Connection>>,
    jobs: Mutex<HashMap<String, Arc<AtomicBool>>>,
    settings: Mutex<serde_json::Value>,
    /// Granted path → whether it is a folder (stored once at grant time, no stat per request).
    session_allowed: Mutex<HashMap<PathBuf, bool>>,
    /// The persisted subset of `session_allowed` (user-picked sources), written to `GRANTS_FILE`.
    source_grants: Mutex<HashSet<PathBuf>>,
    verified_cache: Mutex<VerifiedCache>,
    pub data_dir: PathBuf,
    pub http: reqwest::Client,
}

impl AppState {
    pub fn new(conn: Connection, data_dir: PathBuf) -> AppResult<Self> {
        let http = reqwest::Client::builder()
            .user_agent(concat!("AIOMM/", env!("CARGO_PKG_VERSION"), " (open-source media organizer)"))
            .connect_timeout(std::time::Duration::from_secs(8))
            .build()?;
        let settings = crate::settings::load(&data_dir);
        let read_db = conn.path().filter(|p| !p.is_empty()).and_then(|p| {
            Connection::open_with_flags(
                p,
                rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX | rusqlite::OpenFlags::SQLITE_OPEN_URI,
            )
            .ok()
        });
        if let Some(r) = &read_db {
            let _ = r.busy_timeout(std::time::Duration::from_millis(500));
        }
        let state = Self {
            db: Mutex::new(conn),
            read_db: read_db.map(Mutex::new),
            jobs: Mutex::new(HashMap::new()),
            settings: Mutex::new(settings),
            session_allowed: Mutex::new(HashMap::new()),
            source_grants: Mutex::new(HashSet::new()),
            verified_cache: Mutex::new(VerifiedCache::default()),
            data_dir,
            http,
        };
        state.restore_grants();
        Ok(state)
    }

    /// Loads the persisted source grants. On the first start after the update there is no grants file yet: the
    /// sources and the face-model folder from the old settings are taken over once (they were granted the same way
    /// before), after that the settings no longer grant anything.
    fn restore_grants(&self) {
        let file = self.data_dir.join(GRANTS_FILE);
        let stored: Option<Vec<String>> = std::fs::read_to_string(&file).ok().and_then(|s| serde_json::from_str(&s).ok());
        let migrate = stored.is_none();
        let paths: Vec<String> = stored.unwrap_or_else(|| {
            let settings = self.settings();
            let mut v: Vec<String> = settings["lastSources"].as_array().into_iter().flatten().filter_map(|s| s.as_str().map(str::to_string)).collect();
            if let Some(m) = settings["tools"]["persons"]["modelDir"].as_str().filter(|m| !m.is_empty()) {
                v.push(m.to_string());
            }
            v
        });
        let mut session = self.session_allowed.lock().unwrap_or_else(|e| e.into_inner());
        let mut grants = self.source_grants.lock().unwrap_or_else(|e| e.into_inner());
        for p in paths {
            if let Ok(canon) = self.validate_grant(Path::new(&p)) {
                session.insert(canon.clone(), canon.is_dir());
                grants.insert(canon);
            }
        }
        drop(session);
        drop(grants);
        if migrate {
            self.persist_grants();
        }
    }

    fn persist_grants(&self) {
        let list: Vec<String> = {
            let grants = self.source_grants.lock().unwrap_or_else(|e| e.into_inner());
            let mut v: Vec<String> = grants.iter().map(|p| p.to_string_lossy().into_owned()).collect();
            v.sort();
            v
        };
        let file = self.data_dir.join(GRANTS_FILE);
        let tmp = self.data_dir.join(format!("{GRANTS_FILE}.tmp"));
        let written = serde_json::to_vec_pretty(&list)
            .map_err(std::io::Error::other)
            .and_then(|bytes| std::fs::write(&tmp, bytes))
            .and_then(|_| std::fs::rename(&tmp, &file));
        if let Err(e) = written {
            eprintln!("[grants] could not save {:?}: {}", file, e);
            let _ = std::fs::remove_file(&tmp);
        }
    }

    fn in_data_dir(&self, canon: &Path) -> bool {
        match self.data_dir.canonicalize() {
            Ok(d) => canon.starts_with(d),
            Err(_) => canon.starts_with(&self.data_dir),
        }
    }

    /// `validate_allowed_path`, except that the app's own data folder (on Linux below `~/.local/share`, on macOS
    /// below `~/Library`) is always fine – samples, rendered files and downloaded models live there.
    pub fn validate_grant(&self, p: &Path) -> Result<PathBuf, String> {
        if let Ok(canon) = p.canonicalize() {
            if self.in_data_dir(&canon) {
                return Ok(canon);
            }
        }
        validate_allowed_path(p)
    }

    fn validate_grant_target(&self, p: &Path) -> Result<PathBuf, String> {
        if p.exists() {
            return self.validate_grant(p);
        }
        let parent = p.parent().ok_or_else(|| "Path does not exist or cannot be accessed".to_string())?;
        let name = p.file_name().ok_or_else(|| "Invalid file path".to_string())?;
        let canon = self.validate_grant(parent)?.join(name);
        if !self.in_data_dir(&canon) {
            if let Some(reason) = home_sensitive_reason(&canon) {
                return Err(reason);
            }
        }
        Ok(canon)
    }

    /// The read-only connection for lookups, or the main one when it could not be opened.
    fn read_conn(&self) -> MutexGuard<'_, Connection> {
        match &self.read_db {
            Some(r) => r.lock().unwrap_or_else(|e| e.into_inner()),
            None => self.db(),
        }
    }

    pub fn db(&self) -> MutexGuard<'_, Connection> {
        // A poisoned lock only means another thread panicked mid-query; the
        // connection itself is still valid, so recover instead of cascading.
        self.db.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn settings(&self) -> serde_json::Value {
        self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn replace_settings(&self, v: serde_json::Value) {
        *self.settings.lock().unwrap_or_else(|e| e.into_inner()) = v;
    }

    pub fn permissions(&self) -> crate::settings::Permissions {
        crate::settings::Permissions::from_settings(&self.settings())
    }

    pub fn app_trash_dir(&self) -> PathBuf {
        self.data_dir.join("trash")
    }

    pub fn start_job(&self, id: &str) -> Job {
        let flag = Arc::new(AtomicBool::new(false));
        self.jobs.lock().unwrap_or_else(|e| e.into_inner()).insert(id.to_string(), flag.clone());
        Job { id: id.to_string(), cancel: flag }
    }

    pub fn finish_job(&self, id: &str) {
        self.jobs.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
    }

    pub fn cancel_job(&self, id: &str) {
        if let Some(f) = self.jobs.lock().unwrap_or_else(|e| e.into_inner()).get(id) {
            f.store(true, Ordering::SeqCst);
        }
    }

    /// M6 for files the web view asks to *create* (rendered montages, title cards, samples): the nearest existing
    /// folder of the target must be the app data folder or lie outside the protected system folders – the same
    /// rule `files_apply` uses for its targets. Missing folders below it may be created by the caller.
    pub fn check_write_target(&self, target: &Path) -> AppResult<()> {
        // Mobile apps can only write into their own sandbox / shared media storage anyway (and the iOS sandbox lives
        // below /private/var), so the system-folder rule is a desktop concern.
        if cfg!(mobile) {
            return Ok(());
        }
        let existing = target.ancestors().skip(1).find(|a| !a.as_os_str().is_empty() && a.is_dir());
        let Some(canon) = existing.and_then(|a| a.canonicalize().ok()) else {
            return Err(AppError::msg("target folder does not exist"));
        };
        if self.data_dir.canonicalize().is_ok_and(|d| canon.starts_with(d)) {
            return Ok(());
        }
        if !canon.components().any(|c| matches!(c, std::path::Component::Normal(_))) {
            return Err(AppError::msg("Filesystem or drive root is not allowed."));
        }
        if let Some(reason) = check_system_path(&canon) {
            return Err(AppError::msg(reason));
        }
        // AIO-2: the folders that do not exist yet and the file name count too – `~/.ssh/x` or
        // `~/Library/LaunchAgents/x.plist` must not be created through a missing parent folder.
        let below = existing.and_then(|a| target.strip_prefix(a).ok()).unwrap_or_else(|| Path::new(""));
        if below.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
            return Err(AppError::msg("'..' is not allowed in target paths"));
        }
        if let Some(reason) = home_sensitive_reason(&canon.join(below)) {
            return Err(AppError::msg(reason));
        }
        Ok(())
    }

    pub fn allow_path(&self, p: &Path) -> AppResult<PathBuf> {
        let canon = self.validate_grant_target(p).map_err(|reason| {
            eprintln!("[allow_path] rejected path: {:?} ({})", p, reason);
            AppError::msg(reason)
        })?;
        let is_dir = canon.is_dir();
        self.session_allowed.lock().unwrap_or_else(|e| e.into_inner()).insert(canon.clone(), is_dir);
        self.clear_verified_cache();
        Ok(canon)
    }

    /// Grants sources the user picked (native dialog, drag & drop, mobile file browser) and remembers them across
    /// restarts in the backend's own grants file.
    pub fn grant_sources<P: AsRef<Path>>(&self, paths: impl IntoIterator<Item = P>) -> AppResult<usize> {
        let canons = self.allow_paths_inner(paths)?;
        let n = canons.len();
        self.source_grants.lock().unwrap_or_else(|e| e.into_inner()).extend(canons);
        self.persist_grants();
        Ok(n)
    }

    #[cfg(test)]
    pub fn allow_paths<P: AsRef<Path>>(&self, paths: impl IntoIterator<Item = P>) -> AppResult<usize> {
        self.allow_paths_inner(paths).map(|v| v.len())
    }

    fn allow_paths_inner<P: AsRef<Path>>(&self, paths: impl IntoIterator<Item = P>) -> AppResult<Vec<PathBuf>> {
        let mut valid_canons = Vec::new();
        let mut last_err = None;
        for p in paths {
            let path_ref = p.as_ref();
            match self.validate_grant(path_ref) {
                Ok(canon) => valid_canons.push(canon),
                Err(reason) => {
                    eprintln!("[allow_paths] rejected path: {:?} ({})", path_ref, reason);
                    last_err = Some(reason);
                }
            }
        }
        if valid_canons.is_empty() {
            return Err(AppError::msg(last_err.unwrap_or_else(|| "all paths were rejected".to_string())));
        }
        {
            let mut set = self.session_allowed.lock().unwrap_or_else(|e| e.into_inner());
            for canon in &valid_canons {
                set.insert(canon.clone(), canon.is_dir());
            }
        }
        self.clear_verified_cache();
        Ok(valid_canons)
    }

    pub fn revoke_path<P: AsRef<Path>>(&self, path: P) {
        let p = path.as_ref();
        let canon = p.canonicalize().unwrap_or_else(|_| p.to_path_buf());
        {
            let mut session = self.session_allowed.lock().unwrap_or_else(|e| e.into_inner());
            // N4: revoking one file must not drop the grant of the folder it lies in; only the path itself and
            // grants below it are removed.
            session.retain(|allowed, _| allowed != &canon && !allowed.starts_with(&canon));
        }
        let changed = {
            let mut grants = self.source_grants.lock().unwrap_or_else(|e| e.into_inner());
            let before = grants.len();
            grants.retain(|allowed| allowed != &canon && !allowed.starts_with(&canon));
            grants.len() != before
        };
        if changed {
            self.persist_grants();
        }
        self.clear_verified_cache();
    }

    fn cache_verified(&self, canon: &Path) {
        let mut cache = self.verified_cache.lock().unwrap_or_else(|e| e.into_inner());
        if cache.set.contains(canon) {
            return;
        }
        // AIO-12: evict the oldest entries instead of dropping the whole cache at once.
        while cache.set.len() >= VERIFIED_CACHE_MAX {
            match cache.order.pop_front() {
                Some(old) => {
                    cache.set.remove(&old);
                }
                None => break,
            }
        }
        cache.set.insert(canon.to_path_buf());
        cache.order.push_back(canon.to_path_buf());
    }

    pub fn clear_verified_cache(&self) {
        let mut cache = self.verified_cache.lock().unwrap_or_else(|e| e.into_inner());
        cache.set.clear();
        cache.order.clear();
    }

    #[cfg(test)]
    pub fn verified_cache_len(&self) -> usize {
        self.verified_cache.lock().unwrap_or_else(|e| e.into_inner()).set.len()
    }

    /// Model files (`.json`, `.bin`, `.onnx`) are only served from the app data folder (downloaded models), from the
    /// face-model folder – when that folder itself was granted by the user – or when the file itself was picked
    /// (AIO-3). A granted media folder alone does not expose JSON files lying in it.
    pub fn is_model_path_allowed(&self, path: &Path) -> bool {
        let Ok(canon) = path.canonicalize() else {
            return false;
        };
        if self.in_data_dir(&canon) {
            return true;
        }
        let session = self.session_allowed.lock().unwrap_or_else(|e| e.into_inner());
        if session.contains_key(&canon) {
            return true;
        }
        let granted = |dir: &Path| session.iter().any(|(a, is_dir)| a == dir || (*is_dir && dir.starts_with(a)));
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner());
        let model_dir = settings["tools"]["persons"]["modelDir"].as_str().filter(|s| !s.is_empty()).and_then(|m| Path::new(m).canonicalize().ok());
        drop(settings);
        model_dir.is_some_and(|m| canon.starts_with(&m) && granted(&m))
    }

    pub fn is_path_allowed(&self, path: &Path) -> bool {
        let Ok(canon) = path.canonicalize() else {
            return false;
        };

        // 0) Verified cache hit (avoids DB lock & disk checks)
        {
            let cache = self.verified_cache.lock().unwrap_or_else(|e| e.into_inner());
            if cache.set.contains(&canon) {
                return true;
            }
        }

        // 1) Inside app data_dir
        if self.in_data_dir(&canon) {
            self.cache_verified(&canon);
            return true;
        }

        // 2) Inside session-allowed paths (chosen via native file dialog / SourcePicker / drag-and-drop / job outputs).
        // The face-model folder from the settings no longer counts by itself (AIO-3): it is granted when picked.
        {
            let session = self.session_allowed.lock().unwrap_or_else(|e| e.into_inner());
            let hit = session.iter().any(|(allowed, is_dir)| canon == *allowed || (*is_dir && canon.starts_with(allowed)));
            drop(session);
            if hit {
                self.cache_verified(&canon);
                return true;
            }
        }

        // 3) Indexed media files in the database – through the read-only connection, so a long scan or duplicate
        // search holding the main connection does not stall every media:// request (AIO-12).
        let canon_str = canon.to_string_lossy().into_owned();
        let raw_str = path.to_string_lossy().into_owned();
        let found = {
            let conn = self.read_conn();
            let lookup = |p: &str| conn.query_row("SELECT 1 FROM media WHERE path = ?1", params![p], |_| Ok(true)).unwrap_or(false);
            lookup(&canon_str) || (raw_str != canon_str && lookup(&raw_str))
        };
        if found {
            self.cache_verified(&canon);
            return true;
        }

        false
    }
}

#[derive(Clone)]
pub struct Job {
    pub id: String,
    cancel: Arc<AtomicBool>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress<'a> {
    job: &'a str,
    phase: &'a str,
    done: usize,
    total: usize,
    message: &'a str,
}

impl Job {
    pub fn cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }

    pub fn check(&self) -> AppResult<()> {
        if self.cancelled() {
            Err(AppError::Cancelled)
        } else {
            Ok(())
        }
    }

    pub fn progress<R: Runtime>(&self, app: &AppHandle<R>, phase: &str, done: usize, total: usize, message: &str) {
        let _ = app.emit("job-progress", Progress { job: &self.id, phase, done, total, message });
    }
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

pub fn check_system_path(path: &Path) -> Option<String> {
    // If inside canonical temp_dir (and not temp_dir itself), allow (needed for unit tests and temp operations)
    if let Ok(temp) = std::env::temp_dir().canonicalize() {
        if path != temp && path.starts_with(&temp) {
            return None;
        }
    }

    // Anything inside the user's own home folder (not the folder itself, see validate_allowed_path) is the user's
    // data, never a system folder. This also covers the iOS app sandbox, whose HOME lies below /private/var/mobile and
    // would otherwise be rejected as "private". A HOME of "/" or another one-level folder (Android, root's /root)
    // does not count.
    if let Some(home) = home_dir().and_then(|h| h.canonicalize().ok()) {
        let depth = home.components().filter(|c| matches!(c, std::path::Component::Normal(_))).count();
        if depth >= 2 && path != home && path.starts_with(&home) {
            return None;
        }
    }

    // Inspect normal components after root / prefix
    let mut normals = path.components().filter_map(|c| match c {
        std::path::Component::Normal(s) => s.to_str(),
        _ => None,
    });

    let first = normals.next()?;

    let first_lower = first.to_ascii_lowercase();

    // Check Windows system folders (case-insensitive)
    if matches!(
        first_lower.as_str(),
        "windows"
            | "program files"
            | "program files (x86)"
            | "programdata"
            | "system volume information"
            | "$recycle.bin"
    ) {
        return Some(format!(
            "System directory '{first}' is protected for security reasons and cannot be used as a media source."
        ));
    }

    // Check Unix / macOS root-level system folders
    if matches!(
        first,
        "System"
            | "etc"
            | "usr"
            | "bin"
            | "sbin"
            | "var"
            | "private"
            | "Library"
            | "proc"
            | "dev"
            | "sys"
            | "root"
    ) {
        #[cfg(target_os = "macos")]
        {
            return Some(format!(
                "System directory '/{first}' is protected for security reasons and cannot be added directly. External drives and network shares should be accessed via '/Volumes'."
            ));
        }
        #[cfg(not(target_os = "macos"))]
        {
            return Some(format!(
                "System directory '/{first}' is protected for security reasons and cannot be used as a media source."
            ));
        }
    }

    None
}

pub fn validate_allowed_path(path: &Path) -> Result<PathBuf, String> {
    if path == Path::new("~") || path.to_str() == Some("~") {
        return Err("Home directory itself is not allowed as a source. Please choose a specific folder (e.g. Pictures, Videos).".to_string());
    }

    let canon = path.canonicalize().map_err(|_| "path does not exist or cannot be canonicalized".to_string())?;

    // Filesystem root or drive root:
    // Any root (e.g. "/" or "C:\" or "\\?\C:\") has no Normal components.
    let has_normal_components = canon.components().any(|c| matches!(c, std::path::Component::Normal(_)));
    if !has_normal_components {
        return Err("Filesystem or drive root is not allowed.".to_string());
    }

    // Home directory itself
    if let Some(home) = home_dir() {
        if let Ok(c_home) = home.canonicalize() {
            if canon == c_home {
                return Err("Home directory itself is not allowed as a media source. Please choose a specific folder (e.g. Pictures, Videos).".to_string());
            }
        } else if canon == home {
            return Err("Home directory itself is not allowed as a media source. Please choose a specific folder (e.g. Pictures, Videos).".to_string());
        }
    }

    // System directories and paths under them
    if let Some(err_msg) = check_system_path(&canon) {
        return Err(err_msg);
    }

    // Hidden folders and app/config folders inside the home folder (AIO-3)
    if let Some(err_msg) = home_sensitive_reason(&canon) {
        return Err(err_msg);
    }

    Ok(canon)
}

/// Desktop only: places inside the home folder that hold credentials, configuration or auto-start entries rather than
/// media – any hidden entry (`~/.ssh`, `~/.config`, `~/.zshrc`, `~/.docker` …) and the app folders `~/Library`
/// (macOS) and `~/AppData` (Windows). iCloud Drive (`~/Library/Mobile Documents`) and cloud-storage folders
/// (`~/Library/CloudStorage`) below `~/Library` hold user files and stay allowed.
pub fn home_sensitive_reason(path: &Path) -> Option<String> {
    if cfg!(mobile) {
        return None;
    }
    let home = home_dir().and_then(|h| h.canonicalize().ok())?;
    let depth = home.components().filter(|c| matches!(c, std::path::Component::Normal(_))).count();
    if depth < 2 {
        return None;
    }
    let rest = path.strip_prefix(&home).ok()?;
    let parts: Vec<String> = rest
        .components()
        .filter_map(|c| match c {
            std::path::Component::Normal(s) => Some(s.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect();
    if parts.iter().any(|p| p.starts_with('.')) {
        return Some("Hidden folders and files in the home folder are protected and cannot be used.".to_string());
    }
    let first = parts.first()?.to_ascii_lowercase();
    if first == "appdata" {
        return Some("The AppData folder is protected and cannot be used.".to_string());
    }
    if first == "library" {
        let second = parts.get(1).map(|s| s.as_str());
        if !matches!(second, Some("Mobile Documents") | Some("CloudStorage")) {
            return Some("The Library folder is protected and cannot be used (iCloud Drive and cloud storage folders are fine).".to_string());
        }
    }
    None
}

#[cfg(test)]
pub fn validate_allowed_dir(path: &Path) -> Result<PathBuf, String> {
    validate_allowed_path(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_allowed_dir_rejects_forbidden_and_accepts_valid() {
        // Filesystem root rejected
        assert!(validate_allowed_dir(Path::new("/")).is_err());

        // Home directory itself rejected
        if let Some(h) = home_dir() {
            assert!(validate_allowed_dir(&h).is_err());
        }
        assert!(validate_allowed_dir(Path::new("~")).is_err());

        // Non-existent path rejected
        assert!(validate_allowed_dir(Path::new("/nonexistent_path_xyz_12345")).is_err());

        // System directories rejected
        for sys in &["/System", "/etc", "/usr", "/bin", "/sbin", "/var", "/private", "/Library"] {
            let p = Path::new(sys);
            if p.exists() {
                assert!(validate_allowed_dir(p).is_err(), "expected {sys} to be rejected");
            }
        }

        // Valid directory accepted
        let tmp = std::env::temp_dir().join(format!("aiomm-state-test-{}", uuid::Uuid::new_v4()));
        let valid_dir = tmp.join("photos");
        std::fs::create_dir_all(&valid_dir).unwrap();

        let res = validate_allowed_dir(&valid_dir);
        assert!(res.is_ok(), "valid dir should be accepted: {:?}", res);

        // File accepted as individual allowed path
        let file_path = valid_dir.join("photo.jpg");
        std::fs::write(&file_path, "bytes").unwrap();
        assert!(validate_allowed_path(&file_path).is_ok());

        // System directories rejected with descriptive error message
        let sys_p = Path::new("/private");
        if sys_p.exists() {
            let err = validate_allowed_path(sys_p);
            assert!(err.is_err());
            assert!(err.unwrap_err().contains("private"));
        }

        std::fs::remove_dir_all(&tmp).ok();
    }

    #[test]
    fn single_file_whitelisting_and_revocation() {
        let tmp = std::env::temp_dir().join(format!("aiomm-state-file-{}", uuid::Uuid::new_v4()));
        let data_dir = tmp.join("data");
        let media_dir = tmp.join("photos");
        std::fs::create_dir_all(&data_dir).unwrap();
        std::fs::create_dir_all(&media_dir).unwrap();

        let photo1 = media_dir.join("photo1.jpg");
        let photo2 = media_dir.join("photo2.jpg");
        std::fs::write(&photo1, "bytes1").unwrap();
        std::fs::write(&photo2, "bytes2").unwrap();

        let conn = crate::db::open(&data_dir.join("test.db")).unwrap();
        let state = AppState::new(conn, data_dir).unwrap();

        // Whitelist only photo1 (single file)
        state.allow_path(&photo1).unwrap();
        assert!(state.is_path_allowed(&photo1));
        // photo2 in the same folder is NOT allowed
        assert!(!state.is_path_allowed(&photo2));

        // Revoking photo1 removes access and clears cache
        state.revoke_path(&photo1);
        assert!(!state.is_path_allowed(&photo1));
        assert_eq!(state.verified_cache_len(), 0);

        std::fs::remove_dir_all(&tmp).ok();
    }

    #[test]
    fn allow_paths_returns_err_when_all_rejected_and_ok_when_valid() {
        let tmp = std::env::temp_dir().join(format!("aiomm-state-allow-{}", uuid::Uuid::new_v4()));
        let data_dir = tmp.join("data");
        let valid_dir = tmp.join("valid_media");
        std::fs::create_dir_all(&data_dir).unwrap();
        std::fs::create_dir_all(&valid_dir).unwrap();

        let conn = crate::db::open(&data_dir.join("test.db")).unwrap();
        let state = AppState::new(conn, data_dir).unwrap();

        // All paths rejected -> returns Err
        let rejected = state.allow_paths(["/", "/System", "/etc"]);
        assert!(rejected.is_err(), "all rejected paths should return error");

        // At least one valid path -> returns Ok
        let accepted = state.allow_paths([valid_dir.to_str().unwrap()]);
        assert!(accepted.is_ok());
        assert_eq!(accepted.unwrap(), 1);

        std::fs::remove_dir_all(&tmp).ok();
    }

    #[test]
    fn write_targets_outside_system_folders_only() {
        let tmp = std::env::temp_dir().join(format!("aiomm-state-write-{}", uuid::Uuid::new_v4()));
        let data_dir = tmp.join("data");
        std::fs::create_dir_all(&data_dir).unwrap();
        let state = AppState::new(crate::db::open(&data_dir.join("test.db")).unwrap(), data_dir.clone()).unwrap();
        // Folders that do not exist yet are fine below an allowed one.
        assert!(state.check_write_target(&data_dir.join("samples").join("a.jpg")).is_ok());
        assert!(state.check_write_target(&tmp.join("out").join("montage.mp4")).is_ok());
        for sys in ["/etc/aiomm.txt", "/usr/local/aiomm/x.mp4", "/aiomm.mp4"] {
            if !cfg!(windows) {
                assert!(state.check_write_target(Path::new(sys)).is_err(), "{sys} must be refused");
            }
        }
        std::fs::remove_dir_all(&tmp).ok();
    }

    #[test]
    fn verified_cache_caches_and_invalidates() {
        let tmp = std::env::temp_dir().join(format!("aiomm-state-cache-{}", uuid::Uuid::new_v4()));
        let data_dir = tmp.join("data");
        let media_dir = tmp.join("media");
        std::fs::create_dir_all(&data_dir).unwrap();
        std::fs::create_dir_all(&media_dir).unwrap();

        let photo = media_dir.join("test.jpg");
        std::fs::write(&photo, "test image").unwrap();

        let conn = crate::db::open(&data_dir.join("test.db")).unwrap();
        let state = AppState::new(conn, data_dir).unwrap();

        assert_eq!(state.verified_cache_len(), 0);

        // Initially not allowed
        assert!(!state.is_path_allowed(&photo));
        assert_eq!(state.verified_cache_len(), 0);

        // Allow folder
        state.allow_path(&media_dir).unwrap();
        assert_eq!(state.verified_cache_len(), 0);

        // First check: verifies and caches
        assert!(state.is_path_allowed(&photo));
        assert_eq!(state.verified_cache_len(), 1);

        // Second check: served from verified cache
        assert!(state.is_path_allowed(&photo));
        assert_eq!(state.verified_cache_len(), 1);

        // Clearing cache invalidates it
        state.clear_verified_cache();
        assert_eq!(state.verified_cache_len(), 0);

        // Re-populates on check
        assert!(state.is_path_allowed(&photo));
        assert_eq!(state.verified_cache_len(), 1);

        std::fs::remove_dir_all(&tmp).ok();
    }
}
