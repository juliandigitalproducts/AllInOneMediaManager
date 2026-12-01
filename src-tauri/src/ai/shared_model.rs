// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! A shared local model is a file that stays where the user put it.
//! Desktop stores the absolute path. Android stores a content URI and, while
//! the file is in use, reads it through `/proc/self/fd/<fd>`. Nothing here
//! deletes that file.

use crate::error::{AppError, AppResult};
use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};

/// Same floor as an imported MediaPipe model. Smaller files are not models.
pub const MIN_MODEL_BYTES: u64 = 1_000_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SharedModelRef {
    pub name: String,
    pub path: String,
    pub uri: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModelFileStatus {
    pub ok: bool,
    pub code: String,
    pub name: String,
    pub path: String,
    pub uri: String,
    pub size: u64,
    pub message: String,
}

/// What to do after the document picker returns.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpenDecision {
    /// Persistable grant and a live file descriptor: use `/proc/self/fd/<fd>`.
    Reference,
    /// The descriptor is a real file, and it is too small to be a model.
    RejectTooSmall,
    /// No persistable grant or no file descriptor: copy into app storage.
    Copy,
}

pub fn extension_ok(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    let ext = if lower.ends_with(".litertlm") {
        ".litertlm"
    } else if lower.ends_with(".task") {
        ".task"
    } else {
        return false;
    };
    let stem = &name[..name.len() - ext.len()];
    !stem.is_empty() && !name.starts_with('.')
}

pub fn status_message(code: &str, path: &str) -> String {
    match code {
        "ok" => String::new(),
        "empty" => "Choose a model file.".into(),
        "not-absolute" => "The model location has to be a full path. Choose the file again.".into(),
        "bad-extension" => "Only .task and .litertlm model files can be shared.".into(),
        "unreadable" => format!("Model file is not readable: {path}. Choose the file again."),
        "too-small" => "Model file is too small to be a MediaPipe model.".into(),
        "missing" | "not-file" if path.is_empty() => {
            "Model file not found. Choose the file again.".into()
        }
        "missing" | "not-file" => format!("Model file not found: {path}. Choose the file again."),
        _ if path.is_empty() => "Model file cannot be used. Choose the file again.".into(),
        _ => format!("Model file cannot be used: {path}. Choose the file again."),
    }
}

fn status(path: &str, name: &str, code: &str, size: u64) -> ModelFileStatus {
    ModelFileStatus {
        ok: code == "ok",
        code: code.to_string(),
        name: name.to_string(),
        path: path.to_string(),
        uri: String::new(),
        size,
        message: status_message(code, path),
    }
}

/// Checks a desktop model path. Does not copy, move or delete the file.
pub fn inspect_model_file(path: &Path) -> ModelFileStatus {
    let raw = path.to_string_lossy();
    let raw = raw.trim();
    if raw.is_empty() {
        return status("", "", "empty", 0);
    }
    if !path.is_absolute() {
        return status(raw, "", "not-absolute", 0);
    }
    let name = path.file_name().and_then(|s| s.to_str()).unwrap_or("");
    if !extension_ok(name) {
        return status(raw, name, "bad-extension", 0);
    }
    if !path.exists() {
        return status(raw, name, "missing", 0);
    }
    if !path.is_file() {
        return status(raw, name, "not-file", 0);
    }
    let file = match std::fs::File::open(path) {
        Ok(file) => file,
        Err(_) => return status(raw, name, "unreadable", 0),
    };
    let size = file.metadata().map(|m| m.len()).unwrap_or(0);
    if size <= MIN_MODEL_BYTES {
        return status(raw, name, "too-small", size);
    }
    let canon = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    let canon_str = canon.to_string_lossy().into_owned();
    let canon_name = canon.file_name().and_then(|s| s.to_str()).unwrap_or(name);
    if !extension_ok(canon_name) {
        return status(&canon_str, canon_name, "bad-extension", size);
    }
    status(&canon_str, canon_name, "ok", size)
}

pub fn proc_fd_path(fd: i32) -> Result<String, &'static str> {
    if fd < 0 {
        return Err("invalid fd");
    }
    Ok(format!("/proc/self/fd/{fd}"))
}

pub fn is_proc_fd_path(path: &str) -> bool {
    let Some(rest) = path.strip_prefix("/proc/self/fd/") else {
        return false;
    };
    let Ok(fd) = rest.parse::<i32>() else {
        return false;
    };
    proc_fd_path(fd).ok().as_deref() == Some(path)
}

/// A known size of `MIN_MODEL_BYTES` or less is not a model. A negative size
/// means the provider did not report one, which still allows a reference.
pub fn decide_open(persistable: bool, fd: i32, size: i64) -> OpenDecision {
    if persistable && fd >= 0 {
        if size >= 0 && size <= MIN_MODEL_BYTES as i64 {
            return OpenDecision::RejectTooSmall;
        }
        return OpenDecision::Reference;
    }
    OpenDecision::Copy
}

pub fn shared_models_from(settings: &Value) -> Vec<SharedModelRef> {
    let Some(list) = settings
        .get("ai")
        .and_then(|ai| ai.get("sharedModels"))
        .and_then(|v| v.as_array())
    else {
        return Vec::new();
    };
    list.iter()
        .filter_map(|v| {
            let name = v
                .get("name")
                .and_then(|s| s.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let path = v
                .get("path")
                .and_then(|s| s.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let uri = v
                .get("uri")
                .and_then(|s| s.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            if path.is_empty() && uri.is_empty() {
                return None;
            }
            Some(SharedModelRef { name, path, uri })
        })
        .collect()
}

/// Drops a reference from settings data. Does not touch the filesystem.
/// The UI removes the entry; this is the same filter, kept for the tests.
#[cfg(test)]
pub fn forget_shared(settings: &Value, key: &str) -> Vec<SharedModelRef> {
    shared_models_from(settings)
        .into_iter()
        .filter(|r| r.path != key && r.uri != key && r.name != key)
        .collect()
}

pub fn append_shared_ids(names: &mut Vec<String>, settings: &Value) {
    for r in shared_models_from(settings) {
        let id = if !r.uri.is_empty() { r.uri } else { r.path };
        if !id.is_empty() && !names.iter().any(|n| n == &id) {
            names.push(id);
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Located {
    File { path: PathBuf, name: String },
    Content { uri: String, name: String },
}

fn find_exact<'a>(refs: &'a [SharedModelRef], model: &str) -> Option<&'a SharedModelRef> {
    refs.iter().find(|r| r.uri == model || r.path == model)
}

/// Resolves a model id to a copied file, an absolute path, or an Android URI.
/// A missing or unreadable reference is an error. The file is not deleted.
pub fn locate_model(models: &Path, settings: &Value, model: &str) -> AppResult<Located> {
    let refs = shared_models_from(settings);
    if let Some(r) = find_exact(&refs, model) {
        return locate_ref(r);
    }
    let as_path = Path::new(model);
    if as_path.is_absolute() {
        let found = inspect_model_file(as_path);
        if !found.ok {
            return Err(AppError::msg(found.message));
        }
        return Ok(Located::File {
            path: PathBuf::from(found.path),
            name: found.name,
        });
    }
    if crate::ai::ondevice::valid_name(model) {
        let path = models.join(model);
        if path.is_file() {
            if std::fs::File::open(&path).is_err() {
                return Err(AppError::msg(format!(
                    "Model file is not readable: {model}. Choose the file again."
                )));
            }
            return Ok(Located::File {
                path,
                name: model.to_string(),
            });
        }
    }
    if let Some(r) = refs.iter().find(|r| r.name == model) {
        return locate_ref(r);
    }
    if crate::ai::ondevice::valid_name(model) {
        return Err(AppError::msg(format!(
            "On-device model '{model}' is not downloaded"
        )));
    }
    Err(AppError::msg(format!("Invalid on-device model '{model}'")))
}

fn locate_ref(r: &SharedModelRef) -> AppResult<Located> {
    if !r.uri.is_empty() {
        if !extension_ok(&r.name) {
            return Err(AppError::msg(status_message("bad-extension", &r.name)));
        }
        return Ok(Located::Content {
            uri: r.uri.clone(),
            name: r.name.clone(),
        });
    }
    let found = inspect_model_file(Path::new(&r.path));
    if !found.ok {
        return Err(AppError::msg(found.message));
    }
    Ok(Located::File {
        path: PathBuf::from(found.path),
        name: found.name,
    })
}

/// Path of an imported copy inside the model folder.
/// A shared path, a URI or any name with a separator is refused, and the
/// caller must not delete it.
pub fn imported_deletion_path(models: &Path, file: &str) -> AppResult<PathBuf> {
    if file.contains('/')
        || file.contains('\\')
        || file.contains(':')
        || !crate::ai::ondevice::valid_name(file)
    {
        return Err(AppError::msg(
            "A shared model is a reference. The file is not deleted.",
        ));
    }
    Ok(models.join(file))
}

/// Cache copies created when an Android document cannot be mapped in place.
pub fn is_import_cache(path: &Path) -> bool {
    path.components().any(|c| c.as_os_str() == "model-import")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn scratch(label: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("aiomm-{label}-{}-{nanos}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn big_file(path: &Path) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::File::create(path)
            .unwrap()
            .set_len(MIN_MODEL_BYTES + 64)
            .unwrap();
    }

    #[test]
    fn versions_and_android_version_code_agree() {
        let v = env!("CARGO_PKG_VERSION");
        let conf: serde_json::Value = serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        assert_eq!(conf["version"], json!(v), "tauri.conf.json version != Cargo.toml {v}");
        // Release 0.1.8 restarted the version numbers, so the versionCode can no longer be derived from the version
        // (Tauri: major*1000000 + minor*1000 + patch = 1008 for 0.1.8). bundle.android.versionCode is the basis instead
        // (APKs basis*10+1/+2, AAB basis*10+3, see gen/android/app/build.gradle.kts); it must stay above the last code
        // of the old scheme (1.0.7 = 1000007) and rise by 1 with every release.
        let basis = conf["bundle"]["android"]["versionCode"].as_u64().expect("bundle.android.versionCode is set");
        assert!(basis > 1_000_007, "versionCode basis {basis} must be > 1000007 (last published)");
        assert!(basis * 10 + 3 <= 2_100_000_000, "versionCode basis {basis} too large for Google Play");
        // iOS build number (CFBundleVersion) must rise with every release (K18): pinned to the same basis.
        assert_eq!(conf["bundle"]["iOS"]["bundleVersion"], json!(basis.to_string()), "iOS bundleVersion != {basis}");
        let plist = include_str!("../../gen/apple/allinonemediamanager_iOS/Info.plist");
        assert!(plist.contains(&format!("<string>{basis}</string>")), "Info.plist CFBundleVersion != {basis}");
        assert!(plist.contains(&format!("<string>{v}</string>")), "Info.plist CFBundleShortVersionString != {v}");
        let pkg = include_str!("../../../package.json");
        assert!(pkg.contains(&format!("\"version\": \"{v}\"")), "package.json version != Cargo.toml {v}");
    }

    #[test]
    fn path_codes_cover_missing_and_unreadable_files() {
        assert_eq!(inspect_model_file(Path::new("")).code, "empty");
        assert_eq!(
            inspect_model_file(Path::new("gemma.task")).code,
            "not-absolute"
        );
        assert_eq!(
            inspect_model_file(Path::new("/tmp/model.onnx")).code,
            "bad-extension"
        );
        assert_eq!(
            inspect_model_file(Path::new("/tmp/.task")).code,
            "bad-extension"
        );

        let dir = scratch("inspect");
        let missing = dir.join("gemma-3n.task");
        assert_eq!(inspect_model_file(&missing).code, "missing");
        assert!(!missing.exists());

        let folder = dir.join("folder.task");
        std::fs::create_dir(&folder).unwrap();
        assert_eq!(inspect_model_file(&folder).code, "not-file");

        let tiny = dir.join("tiny.task");
        std::fs::write(&tiny, b"nope").unwrap();
        let tiny_status = inspect_model_file(&tiny);
        assert_eq!(tiny_status.code, "too-small");
        assert!(tiny.is_file(), "a rejected file is left in place");

        let ok = dir.join("gemma-3n.TASK");
        big_file(&ok);
        let before = ok.metadata().unwrap().len();
        let found = inspect_model_file(&ok);
        assert!(found.ok, "{}", found.message);
        assert_eq!(found.code, "ok");
        assert_eq!(found.name.to_ascii_lowercase(), "gemma-3n.task");
        assert!(Path::new(&found.path).is_absolute());
        assert_eq!(ok.metadata().unwrap().len(), before);
        assert!(
            !dir.join("models").exists(),
            "inspecting a path does not import it"
        );

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let locked = dir.join("locked.task");
            big_file(&locked);
            let mut perms = locked.metadata().unwrap().permissions();
            perms.set_mode(0o000);
            std::fs::set_permissions(&locked, perms).unwrap();
            if std::fs::File::open(&locked).is_err() {
                assert_eq!(inspect_model_file(&locked).code, "unreadable");
                assert!(locked.is_file());
            }
            let mut perms = locked.metadata().unwrap().permissions();
            perms.set_mode(0o644);
            std::fs::set_permissions(&locked, perms).unwrap();
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn open_decision_and_fd_path() {
        assert_eq!(proc_fd_path(7).unwrap(), "/proc/self/fd/7");
        assert!(proc_fd_path(-1).is_err());
        assert!(is_proc_fd_path("/proc/self/fd/7"));
        assert!(!is_proc_fd_path("/proc/self/fd/"));
        assert!(!is_proc_fd_path("/proc/self/fd/7/x"));
        assert!(!is_proc_fd_path("/tmp/gemma.task"));
        assert_eq!(decide_open(true, 3, -1), OpenDecision::Reference);
        assert_eq!(
            decide_open(true, 3, MIN_MODEL_BYTES as i64 + 1),
            OpenDecision::Reference
        );
        assert_eq!(
            decide_open(true, 3, MIN_MODEL_BYTES as i64),
            OpenDecision::RejectTooSmall
        );
        assert_eq!(decide_open(false, 3, -1), OpenDecision::Copy);
        assert_eq!(decide_open(true, -1, -1), OpenDecision::Copy);
    }

    #[test]
    fn settings_keep_references_and_forgetting_one_leaves_the_file() {
        let dir = scratch("settings");
        let file = dir.join("gemma-3n.task");
        big_file(&file);
        let settings = json!({
            "ai": {
                "sharedModels": [
                    {"name": "gemma-3n.task", "path": file, "uri": ""},
                    {"name": "", "path": "", "uri": ""},
                    "nope"
                ]
            }
        });
        let refs = shared_models_from(&settings);
        assert_eq!(refs.len(), 1);
        assert_eq!(refs[0].name, "gemma-3n.task");
        let left = forget_shared(&settings, file.to_string_lossy().as_ref());
        assert!(left.is_empty());
        assert_eq!(file.metadata().unwrap().len(), MIN_MODEL_BYTES + 64);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_shared_path_is_not_a_deletion_target() {
        let dir = scratch("nodelete");
        let shared = dir.join("outside").join("gemma-3n.task");
        big_file(&shared);
        let models = dir.join("models");
        std::fs::create_dir_all(&models).unwrap();
        let err = imported_deletion_path(&models, shared.to_string_lossy().as_ref()).unwrap_err();
        assert!(err.to_string().contains("not deleted"));
        assert!(imported_deletion_path(&models, "../gemma.task").is_err());
        assert_eq!(shared.metadata().unwrap().len(), MIN_MODEL_BYTES + 64);

        let copied = models.join("gemma.task");
        big_file(&copied);
        let target = imported_deletion_path(&models, "gemma.task").unwrap();
        std::fs::remove_file(&target).unwrap();
        assert!(!copied.exists());
        assert!(shared.is_file());
        assert!(!is_import_cache(&shared));
        assert!(is_import_cache(Path::new(
            "/data/cache/model-import/gemma.task"
        )));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn locate_uses_a_path_a_uri_or_an_imported_name() {
        let dir = scratch("locate");
        let models = dir.join("models");
        std::fs::create_dir_all(&models).unwrap();
        let imported = models.join("gemma.task");
        big_file(&imported);
        let shared = dir.join("shared").join("gemma-3n.task");
        big_file(&shared);
        let settings = json!({
            "ai": {"sharedModels": [
                {"name": "gemma-3n.task", "path": shared, "uri": ""},
                {"name": "phone.task", "path": "", "uri": "content://docs/phone.task"}
            ]}
        });
        match locate_model(&models, &settings, "gemma.task").unwrap() {
            Located::File { name, .. } => assert_eq!(name, "gemma.task"),
            Located::Content { .. } => panic!("imported file"),
        }
        match locate_model(&models, &settings, shared.to_str().unwrap()).unwrap() {
            Located::File { path, name } => {
                assert_eq!(name.to_ascii_lowercase(), "gemma-3n.task");
                assert_eq!(path.metadata().unwrap().len(), MIN_MODEL_BYTES + 64);
            }
            Located::Content { .. } => panic!("path reference"),
        }
        match locate_model(&models, &settings, "content://docs/phone.task").unwrap() {
            Located::Content { uri, name } => {
                assert_eq!(uri, "content://docs/phone.task");
                assert_eq!(name, "phone.task");
            }
            Located::File { .. } => panic!("content uri"),
        }
        let missing = dir.join("gone.task");
        assert!(locate_model(&models, &json!({}), missing.to_str().unwrap()).is_err());
        assert!(!missing.exists());
        let mut ids = vec!["gemma.task".to_string()];
        append_shared_ids(&mut ids, &settings);
        assert!(ids.iter().any(|id| id == "content://docs/phone.task"));
        assert!(ids.iter().any(|id| id == shared.to_str().unwrap()));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
