mod commands;
mod platform;
mod services;

use commands::AppState;
use services::jobs::JobManager;
use services::settings::SettingsStore;
use std::sync::Arc;
use tauri::{Manager, RunEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("youtube-download-trimmer"));
            let state = AppState {
                settings: Arc::new(SettingsStore::new(config_dir)),
                jobs: JobManager::new(),
            };
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_platform_info,
            commands::get_settings,
            commands::save_settings,
            commands::detect_binaries,
            commands::fetch_video_metadata,
            commands::start_download,
            commands::start_trim,
            commands::start_compress,
            commands::capture_frame,
            commands::cancel_job,
            commands::get_history,
            commands::remove_history_item,
            commands::clear_history,
            commands::reveal_file,
        ])
        .build(tauri::generate_context!())
        .expect("error while building YouTube Download Trimmer");

    app.run(|app_handle, event| {
        if let RunEvent::ExitRequested { .. } | RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<AppState>() {
                let jobs = state.jobs.clone();
                tauri::async_runtime::spawn(async move {
                    jobs.cancel_all().await;
                });
            }
        }
    });
}
