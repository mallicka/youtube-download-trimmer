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
        .setup(|app| {
            let config_dir = app.path().app_config_dir()?;
            let state = AppState {
                settings: Arc::new(SettingsStore::new(config_dir)),
                jobs: JobManager::default(),
                conversions: Default::default(),
            };
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::pick_path,
            commands::inspect_video,
            commands::get_platform_info,
            commands::get_settings,
            commands::save_settings,
            commands::detect_binaries,
            commands::fetch_video_metadata,
            commands::start_download,
            commands::start_trim,
            commands::start_compress,
            commands::conversion::begin_conversion,
            commands::conversion::read_conversion,
            commands::conversion::write_conversion,
            commands::conversion::discard_conversion,
            commands::conversion::finish_conversion,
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
        // macOS Cmd-Q goes directly to Exit, skipping ExitRequested. Drop
        // the in-flight stream synchronously before AppKit ends the process.
        if matches!(event, RunEvent::Exit) {
            let state = app_handle.state::<AppState>();
            state.conversions.clear();
            state.jobs.cancel_all();
            // Give worker threads a bounded opportunity to reap subprocesses
            // and discard their staging folders during shutdown.
            for _ in 0..100 {
                if state.jobs.is_idle() {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
        }
    });
}
