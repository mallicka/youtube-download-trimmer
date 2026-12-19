pub mod conversion;
use crate::platform::{platform_info, reveal_in_file_manager, PlatformInfo};
use crate::services::binaries::{detect_ffmpeg, detect_toolchain, ToolchainStatus};
use crate::services::jobs::JobManager;
use crate::services::media::{
    compress_video, download_video, export_frame, fetch_video_info, trim_video, MediaResult,
    VideoMetadata,
};
use crate::services::media::{probe_media_stats, validate_youtube_url};
use crate::services::settings::{AppSettings, HistoryItem, SettingsStore};
use std::path::Path;
use std::sync::Arc;
use tauri::Manager;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use uuid::Uuid;

pub struct AppState {
    pub settings: Arc<SettingsStore>,
    pub jobs: JobManager,
    pub conversions: conversion::Conversions,
}

impl AppState {
    fn record(
        &self,
        result: &MediaResult,
        kind: &str,
        source_url: Option<String>,
    ) -> Result<(), String> {
        self.settings
            .append_history(HistoryItem {
                id: Uuid::new_v4().to_string(),
                kind: kind.into(),
                title: result.title.clone(),
                file_path: result.file_path.clone(),
                file_size_bytes: result.file_size_bytes,
                duration_sec: result.duration_sec,
                created_at: time::OffsetDateTime::now_utc()
                    .format(&time::format_description::well_known::Rfc3339)
                    .map_err(|e| e.to_string())?,
                source_url,
            })
            .map_err(|e| {
                format!(
                    "Saved {}, but could not update history: {e}",
                    result.file_path
                )
            })?;
        Ok(())
    }
}

const VIDEO_EXTENSIONS: &[&str] = &["mp4", "mov", "mkv", "webm", "m4v"];

fn is_video(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|ext| VIDEO_EXTENSIONS.iter().any(|v| ext.eq_ignore_ascii_case(v)))
}

fn check_video(app: &AppHandle, path: &Path) -> Result<(), String> {
    if !path.is_absolute()
        || !is_video(path)
        || !app.asset_protocol_scope().is_allowed(path)
        || !path.symlink_metadata().is_ok_and(|m| m.is_file())
    {
        return Err("Choose a video with Open Local Video or History first.".into());
    }
    Ok(())
}

// The JS dialog plugin also grants asset access to entire selected directories.
// Keep the picker native so only an individual video can receive that grant.
#[tauri::command]
pub async fn pick_path(app: AppHandle, kind: String) -> Result<Option<String>, String> {
    let picker = app.dialog().file();
    let picked = match kind.as_str() {
        "video" => picker
            .set_title("Open local video")
            .add_filter("Video", VIDEO_EXTENSIONS)
            .blocking_pick_file(),
        "directory" => picker
            .set_title("Choose output folder")
            .blocking_pick_folder(),
        "ytdlp" => picker
            .set_title("Select yt-dlp executable")
            .blocking_pick_file(),
        "ffmpeg" => picker
            .set_title("Select ffmpeg executable")
            .blocking_pick_file(),
        _ => return Err("Unknown picker type".into()),
    };
    let Some(file) = picked else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    if kind == "video" {
        if !is_video(&path) || !path.symlink_metadata().is_ok_and(|m| m.is_file()) {
            return Err("Choose a video file.".into());
        }
        app.asset_protocol_scope()
            .allow_file(&path)
            .map_err(|e| e.to_string())?;
    }
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
pub async fn inspect_video(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<MediaResult, String> {
    let file = Path::new(&path);
    let history = state
        .settings
        .load_history()
        .into_iter()
        .find(|item| item.file_path == path);
    if history.is_none() {
        check_video(&app, file)?;
    }
    let meta = file
        .symlink_metadata()
        .map_err(|_| "Video not found. It may have moved.")?;
    if !meta.is_file() || !is_video(file) {
        return Err("Choose a regular video file.".into());
    }
    if history.is_some() {
        app.asset_protocol_scope()
            .allow_file(file)
            .map_err(|e| e.to_string())?;
    }
    check_video(&app, file)?;
    let (_, ffprobe) = detect_ffmpeg(&state.settings.load_settings()).await;
    let (duration_sec, frame_rate) = probe_media_stats(ffprobe.usable_path(), file).await;
    let title = history.map(|h| h.title).unwrap_or_else(|| {
        file.file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned()
    });
    Ok(MediaResult {
        file_path: path,
        file_size_bytes: meta.len(),
        duration_sec,
        frame_rate,
        title,
    })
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
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<ToolchainStatus, String> {
    let previous = state.settings.load_settings();
    for (label, next, old) in [
        (
            "Run yt-dlp from",
            &settings.ytdlp_path,
            &previous.ytdlp_path,
        ),
        (
            "Run FFmpeg and its companion tools from",
            &settings.ffmpeg_path,
            &previous.ffmpeg_path,
        ),
        ("Save media in", &settings.output_dir, &previous.output_dir),
    ] {
        if next == old {
            continue;
        }
        let Some(path) = next else { continue };
        if !Path::new(path).is_absolute() || path.chars().any(char::is_control) {
            return Err("Choose an absolute path without control characters.".into());
        }
        if !app
            .dialog()
            .message(format!("{label} {path}?"))
            .title("Confirm new path")
            .buttons(MessageDialogButtons::OkCancel)
            .blocking_show()
        {
            return Err("Settings unchanged.".into());
        }
    }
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
    let url = validate_youtube_url(&url)?;
    let settings = state.settings.load_settings();
    let tools = detect_toolchain(&settings).await;
    let ytdlp = tools.ytdlp.usable_path().ok_or_else(|| {
        "yt-dlp is not configured or detected. Open Settings to install or set its path."
            .to_string()
    })?;
    fetch_video_info(ytdlp, &url).await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn start_download(
    app: AppHandle,
    state: State<'_, AppState>,
    job_id: String,
    url: String,
    quality: String,
    title_hint: Option<String>,
) -> Result<MediaResult, String> {
    let url = validate_youtube_url(&url)?;
    let mut job = state.jobs.register(&job_id)?;
    let settings = state.settings.load_settings();
    let tools = detect_toolchain(&settings).await;
    let ytdlp = tools
        .ytdlp
        .usable_path()
        .ok_or_else(|| "yt-dlp not found. Configure it in Settings.".to_string())?;
    let ffmpeg = tools
        .ffmpeg
        .usable_path()
        .ok_or_else(|| "ffmpeg not found. Configure it in Settings.".to_string())?;

    let out_dir = settings.effective_output_dir();
    let res = download_video(
        &app,
        &mut job,
        &job_id,
        ytdlp,
        ffmpeg,
        tools.ffprobe.usable_path(),
        &url,
        &quality,
        &out_dir,
        title_hint.as_deref(),
    )
    .await?;

    if is_video(Path::new(&res.file_path)) {
        app.asset_protocol_scope()
            .allow_file(&res.file_path)
            .map_err(|e| e.to_string())?;
    }
    state.record(&res, "download", Some(url))?;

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
) -> Result<MediaResult, String> {
    check_video(&app, Path::new(&input_path))?;
    let mut job = state.jobs.register(&job_id)?;
    let settings = state.settings.load_settings();
    let (ffmpeg, ffprobe) = detect_ffmpeg(&settings).await;
    let ffmpeg = ffmpeg
        .usable_path()
        .ok_or_else(|| "ffmpeg not found. Configure it in Settings.".to_string())?;

    let out_dir = settings.effective_output_dir();
    let res = trim_video(
        &app,
        &mut job,
        &job_id,
        ffmpeg,
        ffprobe.usable_path(),
        Path::new(&input_path),
        start_sec,
        end_sec,
        &mode,
        &out_dir,
    )
    .await?;

    state.record(&res, "trim", None)?;

    Ok(res)
}

#[tauri::command]
pub async fn start_compress(
    app: AppHandle,
    state: State<'_, AppState>,
    job_id: String,
    input_path: String,
    preset: crate::services::preset::Preset,
) -> Result<MediaResult, String> {
    check_video(&app, Path::new(&input_path))?;
    let mut job = state.jobs.register(&job_id)?;
    let settings = state.settings.load_settings();
    let (ffmpeg, ffprobe) = detect_ffmpeg(&settings).await;
    let ffmpeg = ffmpeg
        .usable_path()
        .ok_or_else(|| "ffmpeg not found. Configure it in Settings.".to_string())?;

    let out_dir = settings.effective_output_dir();
    let res = compress_video(
        &app,
        &mut job,
        &job_id,
        ffmpeg,
        ffprobe.usable_path(),
        Path::new(&input_path),
        preset,
        &out_dir,
    )
    .await?;

    state.record(&res, "compress", None)?;

    Ok(res)
}

#[tauri::command]
pub async fn capture_frame(
    app: AppHandle,
    state: State<'_, AppState>,
    input_path: String,
    timestamp_sec: f64,
) -> Result<MediaResult, String> {
    check_video(&app, Path::new(&input_path))?;
    let mut job = state.jobs.register("capture")?;
    let settings = state.settings.load_settings();
    let (ffmpeg, _) = detect_ffmpeg(&settings).await;
    let ffmpeg = ffmpeg
        .usable_path()
        .ok_or_else(|| "ffmpeg not found. Configure it in Settings.".to_string())?;

    let out_dir = settings.effective_output_dir();
    let res = tokio::select! {
        _ = &mut job.cancel => return Err("Capture cancelled.".into()),
        result = tokio::time::timeout(std::time::Duration::from_secs(30),export_frame(ffmpeg, Path::new(&input_path), timestamp_sec, &out_dir)) => result.map_err(|_|"Capture timed out.")??,
    };

    state.record(&res, "frame", None)?;

    Ok(res)
}

#[tauri::command]
pub async fn cancel_job(state: State<'_, AppState>, job_id: String) -> Result<bool, String> {
    Ok(state.jobs.cancel(&job_id))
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
pub fn reveal_file(app: AppHandle, state: State<'_, AppState>, path: String) -> Result<(), String> {
    let file = Path::new(&path);
    if !file.is_absolute()
        || !(app.asset_protocol_scope().is_allowed(file)
            || state
                .settings
                .load_history()
                .iter()
                .any(|h| h.file_path == path))
    {
        return Err("Select a file or history item first.".into());
    }
    reveal_in_file_manager(file)
}
