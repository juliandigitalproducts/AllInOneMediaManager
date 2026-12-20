// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Settings persistence. The frontend owns the full schema (see
//! `src/lib/settings/schema.ts`); the backend only interprets the permission
//! block so that privacy rules are enforced server-side, not just in the UI.

use crate::error::{AppError, AppResult};
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::path::Path;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

const FILE: &str = "settings.json";

pub fn load(data_dir: &Path) -> serde_json::Value {
    std::fs::read_to_string(data_dir.join(FILE))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| serde_json::json!({}))
}

/// Granular, opt-in permissions. Every flag defaults to the most private value.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Permissions {
    /// Any network access at all (master switch).
    pub network: bool,
    /// Connect to AI services that are not running on this device / LAN.
    pub remote_ai: bool,
    /// Probe other devices in the local network for AI servers.
    pub lan_discovery: bool,
    /// Send downscaled images / video frames to AI services.
    pub send_images: bool,
    /// Send audio tracks to speech recognition services.
    pub send_audio: bool,
    /// Include file names / folder names in prompts.
    pub send_filenames: bool,
    /// Include GPS coordinates in prompts.
    pub send_gps: bool,
    /// Online lookups (reverse geocoding, encyclopedia) to improve AI results.
    pub internet_lookup: bool,
    /// Write to media files (metadata, repairs, cuts written next to originals).
    pub modify_files: bool,
    /// Move files to the trash.
    pub delete_files: bool,
}

impl Permissions {
    pub fn from_settings(v: &serde_json::Value) -> Self {
        v.get("permissions")
            .cloned()
            .and_then(|p| serde_json::from_value(p).ok())
            .unwrap_or_default()
    }

    pub fn require(flag: bool, what: &str) -> AppResult<()> {
        if flag {
            Ok(())
        } else {
            Err(AppError::Permission(what.to_string()))
        }
    }
}

#[tauri::command]
pub fn settings_get(state: State<'_, AppState>) -> serde_json::Value {
    state.settings()
}

/// (key, German label, English label) of every permission flag, in the order of [`Permissions`].
const PERMISSION_LABELS: &[(&str, &str, &str)] = &[
    ("network", "Netzwerkzugriff", "Network access"),
    ("remoteAi", "KI-Dienste außerhalb dieses Geräts", "AI services outside this device"),
    ("lanDiscovery", "KI-Server im Heimnetz suchen", "Search the local network for AI servers"),
    ("sendImages", "Bilder und Videobilder an KI senden", "Send images and video frames to AI"),
    ("sendAudio", "Tonspuren an Spracherkennung senden", "Send audio to speech recognition"),
    ("sendFilenames", "Datei- und Ordnernamen mitsenden", "Include file and folder names"),
    ("sendGps", "GPS-Koordinaten mitsenden", "Include GPS coordinates"),
    ("internetLookup", "Nachschlagen im Internet", "Online lookups"),
    ("modifyFiles", "Mediendateien ändern", "Modify media files"),
    ("deleteFiles", "Dateien in den Papierkorb verschieben", "Move files to the trash"),
];

fn flag(v: &serde_json::Value, key: &str) -> bool {
    v.get("permissions").and_then(|p| p.get(key)).and_then(|b| b.as_bool()).unwrap_or(false)
}

/// Permission keys that are off in `old` and on in `new`.
pub fn newly_enabled(old: &serde_json::Value, new: &serde_json::Value) -> Vec<&'static str> {
    PERMISSION_LABELS.iter().filter(|(k, _, _)| !flag(old, k) && flag(new, k)).map(|(k, _, _)| *k).collect()
}

/// Sets the given permission keys in `v` back to their value in `old`.
pub fn revert_permissions(v: &mut serde_json::Value, old: &serde_json::Value, keys: &[&str]) {
    if let Some(perms) = v.get_mut("permissions").and_then(|p| p.as_object_mut()) {
        for k in keys {
            perms.insert((*k).to_string(), serde_json::Value::Bool(flag(old, k)));
        }
    }
}

fn wants_german(v: &serde_json::Value) -> bool {
    match v.pointer("/general/language").and_then(|l| l.as_str()) {
        Some("de") => true,
        Some("auto") | None => sys_locale_is_german(),
        _ => false,
    }
}

fn sys_locale_is_german() -> bool {
    ["LC_ALL", "LC_MESSAGES", "LANG"].iter().any(|k| std::env::var(k).map(|v| v.starts_with("de")).unwrap_or(false))
}

/// Native yes/no dialog the WebView cannot answer for the user.
async fn confirm_natively(app: &AppHandle, german: bool, keys: &[&str]) -> bool {
    let list: Vec<String> = keys
        .iter()
        .filter_map(|k| PERMISSION_LABELS.iter().find(|(key, _, _)| key == k))
        .map(|(_, de, en)| format!("• {}", if german { de } else { en }))
        .collect();
    let (title, intro, yes, no) = if german {
        ("Rechte erweitern?", "Folgende Rechte werden eingeschaltet:", "Einschalten", "Abbrechen")
    } else {
        ("Grant permissions?", "The following permissions will be switched on:", "Switch on", "Cancel")
    };
    let (tx, rx) = tokio::sync::oneshot::channel::<bool>();
    app.dialog()
        .message(format!("{intro}\n\n{}", list.join("\n")))
        .title(title)
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(yes.to_string(), no.to_string()))
        .show(move |ok| {
            let _ = tx.send(ok);
        });
    rx.await.unwrap_or(false)
}

/// Saves the settings. Code review M1: the permission switches guard deleting, modifying, network use and sending
/// images in Rust, but the WebView writes them here. Switching one ON therefore needs a native confirmation; without
/// it the old value stays. Returns the permissions actually in effect so the UI can show the real state.
#[tauri::command]
pub async fn settings_set(
    app: AppHandle,
    state: State<'_, AppState>,
    mut settings: serde_json::Value,
) -> AppResult<serde_json::Value> {
    let old = state.settings();
    let added = newly_enabled(&old, &settings);
    if !added.is_empty() && !confirm_natively(&app, wants_german(&settings), &added).await {
        revert_permissions(&mut settings, &old, &added);
    }
    let tmp = state.data_dir.join(format!("{FILE}.tmp"));
    std::fs::write(&tmp, serde_json::to_vec_pretty(&settings)?)?;
    std::fs::rename(&tmp, state.data_dir.join(FILE))?;
    state.clear_verified_cache();
    let effective = settings.get("permissions").cloned().unwrap_or_else(|| serde_json::json!({}));
    state.replace_settings(settings);
    Ok(effective)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_switching_on_needs_confirmation() {
        let old = json!({"permissions": {"network": true, "deleteFiles": false}});
        let new = json!({"permissions": {"network": false, "deleteFiles": true, "sendGps": true}});
        assert_eq!(newly_enabled(&old, &new), vec!["sendGps", "deleteFiles"]);
        assert!(newly_enabled(&new, &old).contains(&"network"));
        assert!(newly_enabled(&old, &old).is_empty());
    }

    #[test]
    fn declined_permissions_fall_back_to_the_old_value() {
        let old = json!({"permissions": {"network": true}});
        let mut new = json!({"permissions": {"network": true, "deleteFiles": true, "modifyFiles": true}, "x": 1});
        revert_permissions(&mut new, &old, &["deleteFiles", "modifyFiles"]);
        assert_eq!(new, json!({"permissions": {"network": true, "deleteFiles": false, "modifyFiles": false}, "x": 1}));
        assert!(!Permissions::from_settings(&new).delete_files);
    }

    #[test]
    fn every_permission_flag_has_a_label() {
        let all = serde_json::to_value(Permissions::default()).unwrap();
        let keys: Vec<&str> = all.as_object().unwrap().keys().map(|k| k.as_str()).collect();
        for k in &keys {
            assert!(PERMISSION_LABELS.iter().any(|(l, _, _)| l == k), "no label for {k}");
        }
        assert_eq!(keys.len(), PERMISSION_LABELS.len());
    }
}
