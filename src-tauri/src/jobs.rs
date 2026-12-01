// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! Cancellation endpoint shared by all long-running tools.

use crate::state::AppState;
use tauri::State;

#[tauri::command]
pub fn job_cancel(state: State<'_, AppState>, job: String) {
    state.cancel_job(&job);
}
