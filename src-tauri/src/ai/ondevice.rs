// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! On-device AI on Android: MediaPipe LLM Inference (.task models) runs in the
//! Kotlin plugin `OnDeviceAiPlugin`; this module forwards requests to it and
//! manages the downloaded model files. On other platforms it reports that the
//! engine is only available in the Android app.

use crate::error::{AppError, AppResult};
use crate::state::AppState;
use serde::Serialize;
use std::path::PathBuf;
use tauri::plugin::TauriPlugin;
use tauri::State;

/// Base URL of the on-device provider – never leaves the device.
pub const BASE_URL: &str = "ondevice://device";

#[cfg(target_os = "android")]
static HANDLE: std::sync::OnceLock<tauri::plugin::PluginHandle<tauri::Wry>> =
    std::sync::OnceLock::new();

pub fn init() -> TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("ondevice")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            {
                let h = _api.register_android_plugin("de.juliandigitalproducts.allinonemediamanager", "OnDeviceAiPlugin")?;
                let _ = HANDLE.set(h);
            }
            Ok(())
        })
        .build()
}

pub fn models_dir(state: &AppState) -> PathBuf {
    state.data_dir.join("models")
}

/// Complete model files only. Smaller files are partial downloads.
pub use super::shared_model::MIN_MODEL_BYTES;

/// A plain `.task` / `.litertlm` file name (no paths).
pub fn valid_name(file: &str) -> bool {
    !file.starts_with('.')
        && file
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        && (file.ends_with(".task") || file.ends_with(".litertlm"))
}

/// Only a copied file inside the model folder can be removed.
/// A shared path is refused here, so the original file is never deleted.
pub fn model_path(state: &AppState, file: &str) -> AppResult<PathBuf> {
    super::shared_model::imported_deletion_path(&models_dir(state), file)
}

/// Runs one prompt (optionally with one JPEG) on the phone.
/// A shared model is checked before it is used. A missing or unreadable file
/// is reported and left where it is.
pub async fn generate(
    state: &AppState,
    file: &str,
    system: &str,
    user: &str,
    images: Vec<String>,
    max_tokens: u32,
) -> AppResult<String> {
    let located = super::shared_model::locate_model(&models_dir(state), &state.settings(), file)?;
    #[cfg(target_os = "android")]
    {
        let (path, name) = open_located(located).await?;
        let h = HANDLE
            .get()
            .ok_or_else(|| AppError::msg("On-device AI is not available"))?;
        let v: serde_json::Value = h
            .run_mobile_plugin_async(
                "generate",
                serde_json::json!({"modelPath": path, "modelName": name, "system": system, "user": user, "images": images, "maxTokens": max_tokens}),
            )
            .await
            .map_err(|e| AppError::msg(e.to_string()))?;
        Ok(v["text"].as_str().unwrap_or("").to_string())
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (system, user, images, max_tokens, located);
        Err(AppError::msg(
            "On-device models run in the Android app – on the desktop use Ollama, LM Studio or MLX",
        ))
    }
}

#[cfg(target_os = "android")]
async fn open_located(located: super::shared_model::Located) -> AppResult<(String, String)> {
    match located {
        super::shared_model::Located::File { path, name } => {
            Ok((path.to_string_lossy().into_owned(), name))
        }
        super::shared_model::Located::Content { uri, name } => {
            let h = HANDLE
                .get()
                .ok_or_else(|| AppError::msg("On-device AI is not available"))?;
            let v: serde_json::Value = h
                .run_mobile_plugin_async("openFd", serde_json::json!({ "uri": uri }))
                .await
                .map_err(|e| {
                    AppError::msg(format!("Model file not found. Choose the file again. {e}"))
                })?;
            let path = v["path"].as_str().unwrap_or("").to_string();
            if !super::shared_model::is_proc_fd_path(&path) {
                return Err(AppError::msg(
                    "Model file could not be opened in place. Choose the file again.",
                ));
            }
            Ok((path, name))
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalModel {
    pub file: String,
    pub size: u64,
}

/// File names of the downloaded models, plus shared paths and content URIs.
pub fn list(state: &AppState) -> Vec<String> {
    let mut names: Vec<String> = installed(state).into_iter().map(|m| m.file).collect();
    super::shared_model::append_shared_ids(&mut names, &state.settings());
    names.sort();
    names
}

/// Downloaded on-device models (complete files only).
#[tauri::command]
pub fn ondevice_models(state: State<'_, AppState>) -> AppResult<Vec<LocalModel>> {
    Ok(installed(&state))
}

fn installed(state: &AppState) -> Vec<LocalModel> {
    let mut out: Vec<LocalModel> = std::fs::read_dir(models_dir(state))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let file = e.file_name().to_string_lossy().into_owned();
            let size = e.metadata().ok()?.len();
            (valid_name(&file) && size > MIN_MODEL_BYTES).then_some(LocalModel { file, size })
        })
        .collect();
    out.sort_by(|a, b| a.file.cmp(&b.file));
    out
}

/// Turns a picked file name into a plain name inside the model folder.
pub fn safe_filename(name: &str) -> AppResult<String> {
    let base = std::path::Path::new(name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(name);
    let lower = base.to_ascii_lowercase();
    let ext = if lower.ends_with(".litertlm") {
        ".litertlm"
    } else if lower.ends_with(".task") {
        ".task"
    } else {
        return Err(AppError::msg(
            "Only .task and .litertlm model files can be added",
        ));
    };
    let stem_src = &base[..base.len() - ext.len()];
    let mut stem = String::new();
    for c in stem_src.chars() {
        if c.is_ascii_alphanumeric() || matches!(c, '-' | '_') {
            stem.push(c);
        } else if c == ' ' || c == '.' {
            stem.push('_');
        }
    }
    let stem = stem.trim_matches('_');
    let stem = if stem.is_empty() { "model" } else { stem };
    let out = format!("{stem}{ext}");
    if !valid_name(&out) {
        return Err(AppError::msg(format!("Invalid on-device model '{out}'")));
    }
    Ok(out)
}

/// Copies a user-picked `.task` / `.litertlm` file into the app model folder.
fn import_into(models: &std::path::Path, source: &std::path::Path) -> AppResult<LocalModel> {
    if !source.is_file() {
        return Err(AppError::msg("Model file not found"));
    }
    let original = source.file_name().and_then(|s| s.to_str()).unwrap_or("");
    let mut safe = safe_filename(original)?;
    std::fs::create_dir_all(models)?;
    let canon_src = source.canonicalize()?;
    let canon_dir = models
        .canonicalize()
        .unwrap_or_else(|_| models.to_path_buf());
    if canon_src.starts_with(&canon_dir) {
        let file = canon_src
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();
        if !valid_name(&file) {
            return Err(AppError::msg(format!("Invalid on-device model '{file}'")));
        }
        let size = canon_src.metadata()?.len();
        if size <= MIN_MODEL_BYTES {
            return Err(AppError::msg(
                "Model file is too small to be a MediaPipe model",
            ));
        }
        return Ok(LocalModel { file, size });
    }
    let ext = if safe.ends_with(".litertlm") {
        ".litertlm"
    } else {
        ".task"
    };
    let stem = safe[..safe.len() - ext.len()].to_string();
    let mut dest = models.join(&safe);
    let mut n = 2u32;
    while dest.exists() {
        safe = format!("{stem}-{n}{ext}");
        if !valid_name(&safe) || n > 100 {
            return Err(AppError::msg("Could not name the model file"));
        }
        dest = models.join(&safe);
        n += 1;
    }
    std::fs::copy(&canon_src, &dest)?;
    let size = dest.metadata()?.len();
    if size <= MIN_MODEL_BYTES {
        let _ = std::fs::remove_file(&dest);
        return Err(AppError::msg(
            "Model file is too small to be a MediaPipe model",
        ));
    }
    Ok(LocalModel { file: safe, size })
}

/// Copies a MediaPipe model from a path the user picked into app storage.
#[tauri::command]
pub async fn ondevice_import(state: State<'_, AppState>, source: String) -> AppResult<LocalModel> {
    let models = models_dir(&state);
    let source = std::path::PathBuf::from(source);
    match tauri::async_runtime::spawn_blocking(move || import_into(&models, &source)).await {
        Ok(r) => r,
        Err(e) => Err(AppError::msg(e.to_string())),
    }
}

/// Removes a model that was copied into app storage.
/// A shared path is refused. The file the user picked is never deleted.
#[tauri::command]
pub async fn ondevice_delete(state: State<'_, AppState>, file: String) -> AppResult<()> {
    let path = model_path(&state, &file)?;
    #[cfg(target_os = "android")]
    if let Some(h) = HANDLE.get() {
        // Unload first so the memory-mapped file is not in use.
        let _: serde_json::Value = h
            .run_mobile_plugin_async("release", ())
            .await
            .unwrap_or_default();
    }
    match std::fs::remove_file(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

/// Checks a path the user already chose. Does not copy or delete the file.
#[tauri::command]
pub fn ondevice_reference(path: String) -> AppResult<super::shared_model::ModelFileStatus> {
    let found = super::shared_model::inspect_model_file(std::path::Path::new(&path));
    if !found.ok {
        return Err(AppError::msg(found.message));
    }
    Ok(found)
}

/// Startup and pre-use check. A bad result is returned, not thrown, so the UI
/// can offer to choose the file again.
#[tauri::command]
#[allow(clippy::unused_async)]
pub async fn ondevice_check(
    path: String,
    uri: String,
    name: String,
) -> super::shared_model::ModelFileStatus {
    if !path.trim().is_empty() {
        let mut found = super::shared_model::inspect_model_file(std::path::Path::new(&path));
        found.uri = uri.clone();
        if found.ok || uri.trim().is_empty() {
            return found;
        }
    }
    #[cfg(target_os = "android")]
    if !uri.trim().is_empty() {
        return check_uri(&uri, &name).await;
    }
    if !uri.trim().is_empty() {
        return super::shared_model::ModelFileStatus {
            ok: false,
            code: "missing".into(),
            name,
            path,
            uri,
            size: 0,
            message: super::shared_model::status_message("missing", ""),
        };
    }
    let mut found = super::shared_model::inspect_model_file(std::path::Path::new(&path));
    found.uri = uri;
    if found.name.is_empty() {
        found.name = name;
    }
    found
}

#[cfg(target_os = "android")]
async fn check_uri(uri: &str, name: &str) -> super::shared_model::ModelFileStatus {
    let Some(h) = HANDLE.get() else {
        return missing_uri(name, uri, "On-device AI is not available");
    };
    match h
        .run_mobile_plugin_async::<serde_json::Value>("openFd", serde_json::json!({ "uri": uri }))
        .await
    {
        Ok(v) => {
            let fd_path = v["path"].as_str().unwrap_or("");
            if !super::shared_model::is_proc_fd_path(fd_path) {
                return missing_uri(name, uri, "Model file not found. Choose the file again.");
            }
            let reported = v["name"].as_str().unwrap_or("");
            super::shared_model::ModelFileStatus {
                ok: true,
                code: "ok".into(),
                name: if name.is_empty() {
                    reported.to_string()
                } else {
                    name.to_string()
                },
                path: String::new(),
                uri: uri.to_string(),
                size: v["size"].as_u64().unwrap_or(0),
                message: String::new(),
            }
        }
        Err(e) => missing_uri(
            name,
            uri,
            &format!("Model file not found. Choose the file again. {e}"),
        ),
    }
}

#[cfg(target_os = "android")]
fn missing_uri(name: &str, uri: &str, message: &str) -> super::shared_model::ModelFileStatus {
    super::shared_model::ModelFileStatus {
        ok: false,
        code: "missing".into(),
        name: name.to_string(),
        path: String::new(),
        uri: uri.to_string(),
        size: 0,
        message: message.to_string(),
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShareOutcome {
    pub mode: String,
    pub name: String,
    pub path: String,
    pub uri: String,
    pub file: String,
    pub size: u64,
}

fn outcome_from_plugin(v: &serde_json::Value, models: &std::path::Path) -> AppResult<ShareOutcome> {
    let mode = v.get("mode").and_then(|m| m.as_str()).unwrap_or("");
    let name = v
        .get("name")
        .and_then(|m| m.as_str())
        .unwrap_or("")
        .to_string();
    match mode {
        "reference" => {
            let path = v.get("path").and_then(|m| m.as_str()).unwrap_or("");
            let uri = v.get("uri").and_then(|m| m.as_str()).unwrap_or("");
            let fd = path
                .strip_prefix("/proc/self/fd/")
                .and_then(|s| s.parse::<i32>().ok())
                .unwrap_or(-1);
            let reported = v.get("size").and_then(|s| s.as_i64()).unwrap_or(0);
            // A missing length is stored as 0. The decision treats that as unknown.
            let size = if reported == 0 { -1 } else { reported };
            if !super::shared_model::is_proc_fd_path(path)
                || uri.is_empty()
                || name.is_empty()
                || super::shared_model::decide_open(true, fd, size)
                    != super::shared_model::OpenDecision::Reference
            {
                return Err(AppError::msg(
                    "Model file could not be opened in place. Choose the file again.",
                ));
            }
            if !super::shared_model::extension_ok(&name) {
                return Err(AppError::msg(super::shared_model::status_message(
                    "bad-extension",
                    &name,
                )));
            }
            Ok(ShareOutcome {
                mode: "reference".into(),
                name,
                path: path.to_string(),
                uri: uri.to_string(),
                file: String::new(),
                size: v.get("size").and_then(|s| s.as_u64()).unwrap_or(0),
            })
        }
        "import" => {
            let source = v.get("source").and_then(|m| m.as_str()).unwrap_or("");
            if source.is_empty() {
                return Err(AppError::msg("Model file could not be copied."));
            }
            let source_path = std::path::PathBuf::from(source);
            let imported = import_into(models, &source_path);
            if super::shared_model::is_import_cache(&source_path) {
                let _ = std::fs::remove_file(&source_path);
            }
            let imported = imported?;
            Ok(ShareOutcome {
                mode: "imported".into(),
                name: imported.file.clone(),
                path: String::new(),
                uri: String::new(),
                file: imported.file,
                size: imported.size,
            })
        }
        _ => Err(AppError::msg(
            "Model file could not be opened. Choose the file again.",
        )),
    }
}

async fn pick_share_payload() -> AppResult<serde_json::Value> {
    #[cfg(target_os = "android")]
    {
        let h = HANDLE
            .get()
            .ok_or_else(|| AppError::msg("On-device AI is not available"))?;
        return h
            .run_mobile_plugin_async("pickShare", serde_json::json!({}))
            .await
            .map_err(|e| AppError::msg(e.to_string()));
    }
    #[cfg(not(target_os = "android"))]
    {
        Err(AppError::msg(
            "Choose a model file with the file dialog on this device.",
        ))
    }
}

/// Android: open a document with a persistable grant and keep its descriptor.
/// If that cannot be done, the existing copy-into-app-storage import is used.
/// Desktop uses the file dialog and `ondevice_reference` instead.
#[tauri::command]
pub async fn ondevice_share(state: State<'_, AppState>) -> AppResult<ShareOutcome> {
    let v = pick_share_payload().await?;
    let models = models_dir(&state);
    match tauri::async_runtime::spawn_blocking(move || outcome_from_plugin(&v, &models)).await {
        Ok(r) => r,
        Err(e) => Err(AppError::msg(e.to_string())),
    }
}

/// Closes a shared Android descriptor and drops the persistable grant.
/// Does not delete the document.
#[tauri::command]
pub async fn ondevice_release_ref(uri: String) -> AppResult<()> {
    #[cfg(target_os = "android")]
    if !uri.is_empty() {
        if let Some(h) = HANDLE.get() {
            let _: serde_json::Value = h
                .run_mobile_plugin_async("releaseRef", serde_json::json!({ "uri": uri }))
                .await
                .unwrap_or_default();
        }
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = uri;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_task_files_are_models() {
        let ok = valid_name;
        assert!(ok("gemma-3n-E2B-it-int4.task"));
        assert!(!ok("../secret.task"));
        assert!(!ok("model.onnx"));
        assert!(!ok(".task"));
    }

    #[test]
    fn safe_names_keep_the_extension_and_drop_paths() {
        assert_eq!(
            safe_filename("gemma-3n-E2B-it-int4.task").unwrap(),
            "gemma-3n-E2B-it-int4.task"
        );
        assert_eq!(
            safe_filename("My Model (2).TASK").unwrap(),
            "My_Model_2.task"
        );
        assert_eq!(safe_filename("../secret.task").unwrap(), "secret.task");
        assert_eq!(safe_filename(".task").unwrap(), "model.task");
        assert!(safe_filename("model.onnx").is_err());
    }

    #[test]
    fn import_copies_into_the_model_folder() {
        let dir = std::env::temp_dir().join(format!("aiomm-import-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let src_dir = dir.join("in");
        std::fs::create_dir_all(&src_dir).unwrap();
        let src = src_dir.join("My Model (2).task");
        std::fs::File::create(&src)
            .unwrap()
            .set_len(MIN_MODEL_BYTES + 1)
            .unwrap();
        let models = dir.join("models");
        let m = import_into(&models, &src).unwrap();
        assert_eq!(m.file, "My_Model_2.task");
        assert!(models.join(&m.file).is_file());
        assert!(m.size > MIN_MODEL_BYTES);
        let again = import_into(&models, &src).unwrap();
        assert_eq!(again.file, "My_Model_2-2.task");
        let small = src_dir.join("tiny.task");
        std::fs::write(&small, b"nope").unwrap();
        assert!(import_into(&models, &small).is_err());
        assert!(!models.join("tiny.task").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
