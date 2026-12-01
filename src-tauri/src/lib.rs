// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
//! All-in-One Media Manager: open-source, privacy-first media organizer.

mod ai;
mod db;
mod dialog;
mod error;
mod fsbrowse;
mod jobs;
mod media;
mod protocol;
mod scan;
mod settings;
mod state;
mod tools;
#[cfg(all(test, unix))]
mod harness;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(ai::ondevice::init())
        .register_asynchronous_uri_scheme_protocol("media", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            // Serve from a small worker pool so large range reads never block the UI. M5: a grid with hundreds of
            // thumbnails used to start hundreds of threads (each possibly holding a whole file in memory).
            protocol::pool().spawn(move || {
                let state = app.state::<state::AppState>();
                responder.respond(protocol::handle(request, &state))
            });
        })
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let conn = db::open(&data_dir.join("allinonemediamanager.db"))?;
            app.manage(state::AppState::new(conn, data_dir)?);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                let state = window.state::<state::AppState>();
                let _ = state.grant_sources(paths);
            }
        })
        .invoke_handler(tauri::generate_handler![
            dialog::dialog_pick,
            dialog::dialog_save,
            dialog::revoke_path,
            settings::settings_get,
            settings::settings_set,
            jobs::job_cancel,
            fsbrowse::platform_info,
            fsbrowse::fs_list,
            fsbrowse::fs_parent,
            scan::scan_sources,
            scan::media_submit_frames,
            scan::media_list,
            scan::media_prune,
            scan::index_clear,
            tools::fileops::files_apply,
            tools::fileops::journal_batches,
            tools::fileops::journal_undo,
            tools::duplicates::duplicates_find,
            tools::persons::faces_store,
            tools::persons::faces_done,
            tools::persons::persons_cluster,
            tools::persons::persons_list,
            tools::persons::person_rename,
            tools::persons::person_merge,
            tools::persons::face_assign,
            tools::persons::persons_from_speech,
            tools::intro::intro_timeline,
            tools::intro::intro_submit_frames,
            tools::intro::intro_detect,
            tools::intro::intro_cut,
            tools::montage::montage_render,
            tools::montage::save_bytes,
            tools::maintenance::maint_check,
            tools::maintenance::maint_repair,
            tools::library::sort_plan,
            tools::library::rename_preview,
            tools::library::quality_find,
            tools::library::privacy_strip,
            tools::library::xmp_write,
            tools::library::storage_stats,
            tools::library::library_overview,
            ai::ai_describe,
            ai::ai_verify_pair,
            ai::ai_taxonomy,
            ai::ai_categorize,
            ai::ai_transcribe,
            ai::ai_names,
            ai::ai_montage_plan,
            ai::ai_models,
            ai::ai_test,
            ai::transfer_log,
            ai::ai_cache_clear,
            ai::media_set_category,
            ai::media_copy_description,
            tools::duplicates::media_similar_groups,
            ai::discovery::ai_discover,
            ai::discovery::ai_probe,
            ai::media::media_http,
            ai::ai_pick_frame,
            ai::media::model_download,
            ai::ondevice::ondevice_models,
            ai::ondevice::ondevice_import,
            ai::ondevice::ondevice_delete,
            ai::ondevice::ondevice_reference,
            ai::ondevice::ondevice_check,
            ai::ondevice::ondevice_share,
            ai::ondevice::ondevice_release_ref,
            ai::media::ollama_pull,
            ai::media::video_set_cover,
            ai::keys::key_set,
            ai::keys::key_status,
            ai::keys::key_delete,
            ai::web::geo_reverse,
            ai::web::wiki_lookup,
        ])
        .run(tauri::generate_context!())
        .expect("error while running AIOMM");
}
