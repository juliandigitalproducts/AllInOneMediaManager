// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Settings persistence. The frontend owns the full schema (see
//! `src/lib/settings/schema.ts`); the backend only interprets the permission
//! block so that privacy rules are enforced server-side, not just in the UI.

use crate::error::{AppError, AppResult};
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::path::Path;
use tauri::State;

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

#[tauri::command]
pub fn settings_set(state: State<'_, AppState>, settings: serde_json::Value) -> AppResult<()> {
    let tmp = state.data_dir.join(format!("{FILE}.tmp"));
    std::fs::write(&tmp, serde_json::to_vec_pretty(&settings)?)?;
    std::fs::rename(&tmp, state.data_dir.join(FILE))?;
    state.clear_verified_cache();
    state.replace_settings(settings);
    Ok(())
}
