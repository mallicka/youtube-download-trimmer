use crate::platform::{platform_info, reveal_in_file_manager, PlatformInfo};
use crate::services::binaries::{detect_toolchain, ToolchainStatus};
use crate::services::jobs::JobManager;
use crate::services::media::{
    compress_video, download_video, export_frame, fetch_video_info, trim_video, MediaResult,
    VideoMetadata,
};
use crate::services::settings::{AppSettings, HistoryItem, SettingsStore};
use chrono::Utc;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{AppHandle, State};
use uuid::Uuid;

pub struct AppState {
    pub settings: Arc<SettingsStore>,
    pub jobs: JobManager,
}

#[tauri::command]
pub fn get_platform_info() -> PlatformInfo {
    platform_info()
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> AppSettings {
    state.settings.load_settings()
}

#[tauri::command]
pub async fn save_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<ToolchainStatus, String> {
    state.settings.save_settings(&settings)?;
    Ok(detect_toolchain(&settings).await)
}

#[tauri::command]
pub async fn detect_binaries(state: State<'_, AppState>) -> Result<ToolchainStatus, String> {
    let settings = state.settings.load_settings();
    Ok(detect_toolchain(&settings).await)
}

#[tauri::command]
pub async fn fetch_video_metadata(
    state: State<'_, AppState>,
    url: String,
) -> Result<VideoMetadata, String> {
    let settings = state.settings.load_settings();
    let tools = detect_toolchain(&settings).await;
    let ytdlp = tools.ytdlp.path.ok_or_else(|| {
        "yt-dlp is not configured or detected. Open Settings to install or set its path."
            .to_string()
    })?;
    fetch_video_info(&ytdlp, &url).await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn start_download(
    app: AppHandle,
    state: State<'_, AppState>,
    job_id: String,
    url: String,
    quality: String,
    output_dir: Option<String>,
    title_hint: Option<String>,
) -> Result<MediaResult, String> {
    let settings = state.settings.load_settings();
    let tools = detect_toolchain(&settings).await;
    let ytdlp = tools
        .ytdlp
        .path
        .ok_or_else(|| "yt-dlp not found. Configure it in Settings.".to_string())?;
    let ffmpeg = tools
        .ffmpeg
        .path
        .ok_or_else(|| "ffmpeg not found. Configure it in Settings.".to_string())?;

    let out_dir = state.settings.effective_output_dir(output_dir.as_deref());
    let res = download_video(
        &app,
        &state.jobs,
        &job_id,
        &ytdlp,
        &ffmpeg,
        tools.ffprobe.path.as_deref(),
        &url,
        &quality,
        &out_dir,
        title_hint.as_deref(),
    )
    .await?;

    let _ = state.settings.append_history(HistoryItem {
        id: Uuid::new_v4().to_string(),
        kind: "download".to_string(),
        title: res.title.clone(),
        file_path: res.file_path.clone(),
        file_size_bytes: res.file_size_bytes,
        duration_sec: res.duration_sec,
        created_at: Utc::now().to_rfc3339(),
        source_url: Some(url),
    });

    Ok(res)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn start_trim(
    app: AppHandle,
    state: State<'_, AppState>,
    job_id: String,
    input_path: String,
    start_sec: f64,
    end_sec: f64,
    mode: String,
    output_dir: Option<String>,
) -> Result<MediaResult, String> {
    let settings = state.settings.load_settings();
    let tools = detect_toolchain(&settings).await;
    let ffmpeg = tools
        .ffmpeg
        .path
        .ok_or_else(|| "ffmpeg not found. Configure it in Settings.".to_string())?;

    let out_dir = state.settings.effective_output_dir(output_dir.as_deref());
    let res = trim_video(
        &app,
        &state.jobs,
        &job_id,
        &ffmpeg,
        tools.ffprobe.path.as_deref(),
        &PathBuf::from(&input_path),
        start_sec,
        end_sec,
        &mode,
        &out_dir,
    )
    .await?;

    let _ = state.settings.append_history(HistoryItem {
        id: Uuid::new_v4().to_string(),
        kind: "trim".to_string(),
        title: res.title.clone(),
        file_path: res.file_path.clone(),
        file_size_bytes: res.file_size_bytes,
        duration_sec: res.duration_sec,
        created_at: Utc::now().to_rfc3339(),
        source_url: None,
    });

    Ok(res)
}

#[tauri::command]
pub async fn start_compress(
    app: AppHandle,
    state: State<'_, AppState>,
    job_id: String,
    input_path: String,
    crf: u8,
    output_dir: Option<String>,
) -> Result<MediaResult, String> {
    let settings = state.settings.load_settings();
    let tools = detect_toolchain(&settings).await;
    let ffmpeg = tools
        .ffmpeg
        .path
        .ok_or_else(|| "ffmpeg not found. Configure it in Settings.".to_string())?;

    let out_dir = state.settings.effective_output_dir(output_dir.as_deref());
    let res = compress_video(
        &app,
        &state.jobs,
        &job_id,
        &ffmpeg,
        tools.ffprobe.path.as_deref(),
        &PathBuf::from(&input_path),
        crf,
        &out_dir,
    )
    .await?;

    let _ = state.settings.append_history(HistoryItem {
        id: Uuid::new_v4().to_string(),
        kind: "compress".to_string(),
        title: res.title.clone(),
        file_path: res.file_path.clone(),
        file_size_bytes: res.file_size_bytes,
        duration_sec: res.duration_sec,
        created_at: Utc::now().to_rfc3339(),
        source_url: None,
    });

    Ok(res)
}

#[tauri::command]
pub async fn capture_frame(
    state: State<'_, AppState>,
    input_path: String,
    timestamp_sec: f64,
    output_dir: Option<String>,
) -> Result<MediaResult, String> {
    let settings = state.settings.load_settings();
    let tools = detect_toolchain(&settings).await;
    let ffmpeg = tools
        .ffmpeg
        .path
        .ok_or_else(|| "ffmpeg not found. Configure it in Settings.".to_string())?;

    let out_dir = state.settings.effective_output_dir(output_dir.as_deref());
    let res = export_frame(
        &ffmpeg,
        &PathBuf::from(&input_path),
        timestamp_sec,
        &out_dir,
    )
    .await?;

    let _ = state.settings.append_history(HistoryItem {
        id: Uuid::new_v4().to_string(),
        kind: "frame".to_string(),
        title: res.title.clone(),
        file_path: res.file_path.clone(),
        file_size_bytes: res.file_size_bytes,
        duration_sec: None,
        created_at: Utc::now().to_rfc3339(),
        source_url: None,
    });

    Ok(res)
}

#[tauri::command]
pub async fn cancel_job(state: State<'_, AppState>, job_id: String) -> Result<bool, String> {
    Ok(state.jobs.cancel(&job_id).await)
}

#[tauri::command]
pub fn get_history(state: State<'_, AppState>) -> Vec<HistoryItem> {
    state.settings.load_history()
}

#[tauri::command]
pub fn remove_history_item(
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<HistoryItem>, String> {
    state.settings.remove_history(&id)
}

#[tauri::command]
pub fn clear_history(state: State<'_, AppState>) -> Result<(), String> {
    state.settings.clear_history()
}

#[tauri::command]
pub fn reveal_file(path: String) -> Result<(), String> {
    reveal_in_file_manager(&PathBuf::from(path))
}
