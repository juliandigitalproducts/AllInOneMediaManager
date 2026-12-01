// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Platform information and the built-in file browser (used on mobile where the
//! system pickers cannot select folders, and as an alternative on desktop).

use crate::error::AppResult;
use crate::media::{ffmpeg, magic};
use crate::state::AppState;
use serde::Serialize;
use std::path::{Path, PathBuf};
#[cfg(not(target_os = "android"))]
use tauri::Manager;
use tauri::{AppHandle, State};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Root {
    pub label: String,
    pub path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub os: &'static str,
    pub arch: &'static str,
    pub mobile: bool,
    pub ffmpeg: Option<ffmpeg::Tools>,
    pub data_dir: String,
    pub roots: Vec<Root>,
    /// Suggested local inference stack for this hardware.
    pub ai_hint: &'static str,
    /// Physical memory in GiB – used for local model recommendations.
    pub memory_gb: f64,
}

fn ai_hint() -> &'static str {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => "apple-silicon",
        ("ios", _) | ("android", _) => "mobile",
        (_, "aarch64") => "arm64",
        _ => "x86_64",
    }
}

fn roots(app: &AppHandle) -> Vec<Root> {
    let mut out = Vec::new();
    let mut push = |label: &str, p: Option<PathBuf>| {
        if let Some(p) = p.filter(|p| p.is_dir()) {
            out.push(Root {
                label: label.to_string(),
                path: p.to_string_lossy().into_owned(),
            });
        }
    };
    #[cfg(target_os = "android")]
    {
        let _ = app;
        push("internal", Some(PathBuf::from("/storage/emulated/0")));
        if let Ok(rd) = std::fs::read_dir("/storage") {
            for e in rd.flatten() {
                let name = e.file_name().to_string_lossy().into_owned();
                if name != "emulated" && name != "self" {
                    push("sdcard", Some(e.path()));
                }
            }
        }
    }
    #[cfg(target_os = "ios")]
    push("documents", app.path().document_dir().ok());
    #[cfg(desktop)]
    {
        let p = app.path();
        push("home", p.home_dir().ok());
        push("pictures", p.picture_dir().ok());
        push("videos", p.video_dir().ok());
        push("downloads", p.download_dir().ok());
        push("desktop", p.desktop_dir().ok());
        if cfg!(windows) {
            for letter in b'C'..=b'Z' {
                push(
                    "drive",
                    Some(PathBuf::from(format!("{}:\\", letter as char))),
                );
            }
        } else if cfg!(target_os = "macos") {
            if let Ok(rd) = std::fs::read_dir("/Volumes") {
                for e in rd.flatten() {
                    push("drive", Some(e.path()));
                }
            }
        }
    }
    out
}

#[tauri::command]
pub fn platform_info(app: AppHandle, state: State<'_, AppState>) -> PlatformInfo {
    let custom = state.settings()["video"]["ffmpegPath"]
        .as_str()
        .map(str::to_string);
    PlatformInfo {
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        mobile: cfg!(any(target_os = "android", target_os = "ios")),
        ffmpeg: ffmpeg::locate(custom.as_deref()),
        data_dir: state.data_dir.to_string_lossy().into_owned(),
        roots: roots(&app),
        ai_hint: ai_hint(),
        memory_gb: {
            let mut sys = sysinfo::System::new();
            sys.refresh_memory();
            (sys.total_memory() as f64 / 1_073_741_824.0 * 10.0).round() / 10.0
        },
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub kind: Option<&'static str>,
}

#[tauri::command]
pub fn fs_list(
    path: String,
    show_hidden: bool,
    extensions: Option<Vec<String>>,
) -> AppResult<Vec<Entry>> {
    // When extensions are set, only those files are listed (plus folders). Otherwise only media.
    let exts: Vec<String> = extensions
        .unwrap_or_default()
        .iter()
        .map(|e| e.trim_start_matches('.').to_ascii_lowercase())
        .filter(|e| !e.is_empty())
        .collect();
    // Extra extensions are only for picking model files; anything else (keys, configs …) is never listed.
    const MODEL_EXT: &[&str] = &["task", "litertlm", "onnx", "json", "bin"];
    if let Some(bad) = exts.iter().find(|e| !MODEL_EXT.contains(&e.as_str())) {
        return Err(crate::error::AppError::msg(format!("listing '.{bad}' files is not supported")));
    }
    // M6: no listing of system folders through the browser.
    if let Ok(canon) = std::path::Path::new(&path).canonicalize() {
        if let Some(reason) = crate::state::check_system_path(&canon) {
            return Err(crate::error::AppError::msg(reason));
        }
    }
    let mut out: Vec<Entry> = std::fs::read_dir(&path)?
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            if !show_hidden && name.starts_with('.') {
                return None;
            }
            let md = e.metadata().ok()?;
            let ext = Path::new(&name)
                .extension()
                .and_then(|x| x.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            let media = magic::kind_of_ext(&ext);
            let wanted = exts.iter().any(|e| e == &ext);
            let include = md.is_dir()
                || if exts.is_empty() {
                    media.is_some()
                } else {
                    wanted
                };
            if !include {
                return None;
            }
            Some(Entry {
                path: e.path().to_string_lossy().into_owned(),
                is_dir: md.is_dir(),
                size: md.len(),
                kind: if md.is_dir() {
                    None
                } else if exts.is_empty() {
                    media
                } else {
                    Some("model")
                },
                name,
            })
        })
        .collect();
    out.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(out)
}

#[tauri::command]
pub fn fs_parent(path: String) -> Option<String> {
    Path::new(&path)
        .parent()
        .map(|p| p.to_string_lossy().into_owned())
}
