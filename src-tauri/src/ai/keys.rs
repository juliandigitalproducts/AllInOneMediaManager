// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! API-key storage. Keys never reach the web view after being entered:
//! macOS/iOS/Windows use the OS credential store (Keychain, Windows Credential
//! Manager via the `keyring` crate – MIT/Apache-2.0). Android and Linux store
//! each key as a file readable only by the user (0600, folder 0700) in the app
//! data directory – on Android that is the app sandbox; on Linux it is plain
//! text protected by file permissions only (no Secret Service integration yet).

use crate::error::AppResult;
use crate::state::AppState;
use tauri::State;

#[cfg(any(target_os = "macos", target_os = "windows", target_os = "ios"))]
mod backend {
    use super::*;
    use crate::error::AppError;
    const SERVICE: &str = "de.juliandigitalproducts.allinonemediamanager";

    fn entry(id: &str) -> AppResult<keyring::Entry> {
        keyring::Entry::new(SERVICE, id).map_err(|e| AppError::msg(e.to_string()))
    }
    pub fn set(_: &AppState, id: &str, key: &str) -> AppResult<()> {
        entry(id)?.set_password(key).map_err(|e| AppError::msg(e.to_string()))
    }
    pub fn get(_: &AppState, id: &str) -> Option<String> {
        entry(id).ok()?.get_password().ok()
    }
    pub fn delete(_: &AppState, id: &str) -> AppResult<()> {
        match entry(id)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(AppError::msg(e.to_string())),
        }
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "ios")))]
mod backend {
    use super::*;
    use std::path::PathBuf;

    fn file(state: &AppState, id: &str) -> PathBuf {
        let safe: String = id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').collect();
        state.data_dir.join("keys").join(safe)
    }
    /// AIO-10: the key is written to a temporary file that is created with mode 0600 (never readable by others, not
    /// even for a moment) and then renamed over the old one.
    pub fn set(state: &AppState, id: &str, key: &str) -> AppResult<()> {
        use std::io::Write;
        let f = file(state, id);
        let dir = f.parent().unwrap_or(&state.data_dir).to_path_buf();
        std::fs::create_dir_all(&dir)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700))?;
        }
        let tmp = dir.join(format!(".{}.tmp-{}", f.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), uuid::Uuid::new_v4()));
        let mut opts = std::fs::OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let written = opts.open(&tmp).and_then(|mut h| {
            h.write_all(key.as_bytes())?;
            h.sync_all()
        });
        if let Err(e) = written.and_then(|_| std::fs::rename(&tmp, &f)) {
            let _ = std::fs::remove_file(&tmp);
            return Err(e.into());
        }
        Ok(())
    }
    pub fn get(state: &AppState, id: &str) -> Option<String> {
        std::fs::read_to_string(file(state, id)).ok()
    }
    pub fn delete(state: &AppState, id: &str) -> AppResult<()> {
        match std::fs::remove_file(file(state, id)) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
            _ => Ok(()),
        }
    }
}

pub fn get(state: &AppState, id: &str) -> Option<String> {
    backend::get(state, id).filter(|k| !k.is_empty())
}

#[tauri::command]
pub fn key_set(state: State<'_, AppState>, provider: String, key: String) -> AppResult<()> {
    if key.trim().is_empty() {
        backend::delete(&state, &provider)
    } else {
        backend::set(&state, &provider, key.trim())
    }
}

#[tauri::command]
pub fn key_status(state: State<'_, AppState>, provider: String) -> bool {
    get(&state, &provider).is_some()
}

#[tauri::command]
pub fn key_delete(state: State<'_, AppState>, provider: String) -> AppResult<()> {
    backend::delete(&state, &provider)
}
