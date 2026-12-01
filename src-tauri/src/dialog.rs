// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Native file dialogs integrated directly with AppState path whitelisting.

#[cfg(any(target_os = "android", target_os = "ios"))]
use crate::error::AppError;
use crate::error::AppResult;
use crate::state::AppState;
use serde::Deserialize;
use std::path::PathBuf;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DialogFilter {
    pub name: String,
    pub extensions: Vec<String>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DialogPickOptions {
    pub directory: Option<bool>,
    pub multiple: Option<bool>,
    pub title: Option<String>,
    pub default_path: Option<String>,
    pub filters: Option<Vec<DialogFilter>>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DialogSaveOptions {
    pub default_path: Option<String>,
    pub title: Option<String>,
    pub filters: Option<Vec<DialogFilter>>,
}

#[tauri::command]
pub async fn dialog_pick(
    app: AppHandle,
    state: State<'_, AppState>,
    options: Option<DialogPickOptions>,
) -> AppResult<Option<Vec<String>>> {
    let opts = options.unwrap_or_default();
    let mut builder = app.dialog().file();
    if let Some(ref t) = opts.title {
        builder = builder.set_title(t);
    }
    if let Some(ref d) = opts.default_path {
        builder = builder.set_directory(d);
    }
    if let Some(ref filters) = opts.filters {
        for f in filters {
            let exts: Vec<&str> = f.extensions.iter().map(|s| s.as_str()).collect();
            builder = builder.add_filter(&f.name, &exts);
        }
    }

    let is_dir = opts.directory.unwrap_or(false);
    let is_multi = opts.multiple.unwrap_or(false);

    // The callback API keeps the dialog off the async runtime: the blocking_* variants parked a Tokio worker for as
    // long as the dialog stayed open.
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<Vec<PathBuf>>>();
    let to_paths = |fps: Vec<tauri_plugin_dialog::FilePath>| fps.into_iter().filter_map(|fp| fp.into_path().ok()).collect::<Vec<_>>();
    if is_dir {
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            if is_multi {
                builder.pick_folders(move |r| {
                    let _ = tx.send(r.map(to_paths));
                });
            } else {
                builder.pick_folder(move |r| {
                    let _ = tx.send(r.and_then(|fp| fp.into_path().ok()).map(|p| vec![p]));
                });
            }
        }
        #[cfg(any(target_os = "android", target_os = "ios"))]
        {
            let _ = (is_multi, tx, to_paths);
            return Err(AppError::msg("Directory picking is not supported natively on mobile; use the built-in file browser."));
        }
    } else if is_multi {
        builder.pick_files(move |r| {
            let _ = tx.send(r.map(to_paths));
        });
    } else {
        builder.pick_file(move |r| {
            let _ = tx.send(r.and_then(|fp| fp.into_path().ok()).map(|p| vec![p]));
        });
    }
    // A dropped sender (dialog closed without a callback) counts as "cancelled".
    let picked: Option<Vec<PathBuf>> = rx.await.ok().flatten();

    let Some(paths) = picked else {
        return Ok(None);
    };

    if paths.is_empty() {
        return Ok(None);
    }

    // Directly register user-chosen paths from native OS dialog into AppState whitelist (persisted across restarts)
    state.grant_sources(&paths)?;

    let out: Vec<String> = paths.into_iter().map(|p| p.to_string_lossy().into_owned()).collect();
    Ok(Some(out))
}

#[tauri::command]
pub async fn dialog_save(
    app: AppHandle,
    state: State<'_, AppState>,
    options: Option<DialogSaveOptions>,
) -> AppResult<Option<String>> {
    let opts = options.unwrap_or_default();
    let mut builder = app.dialog().file();
    if let Some(ref t) = opts.title {
        builder = builder.set_title(t);
    }
    if let Some(ref d) = opts.default_path {
        builder = builder.set_file_name(d);
    }
    if let Some(ref filters) = opts.filters {
        for f in filters {
            let exts: Vec<&str> = f.extensions.iter().map(|s| s.as_str()).collect();
            builder = builder.add_filter(&f.name, &exts);
        }
    }

    let (tx, rx) = tokio::sync::oneshot::channel();
    builder.save_file(move |r| {
        let _ = tx.send(r.and_then(|fp| fp.into_path().ok()));
    });
    let saved: Option<PathBuf> = rx.await.ok().flatten();
    let Some(path) = saved else {
        return Ok(None);
    };

    // Directly register user-chosen save destination from native OS dialog into AppState whitelist
    state.allow_path(&path)?;

    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
pub fn revoke_path(state: State<'_, AppState>, path: String) -> AppResult<()> {
    state.revoke_path(std::path::Path::new(&path));
    Ok(())
}
