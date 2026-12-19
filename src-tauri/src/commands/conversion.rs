//! Mediabunny gets bounded reads of one approved input and writes only to
//! a private, native-created file. The webview never chooses a write path.
use super::{check_video, AppState};
use crate::services::preset::Preset;
use crate::services::{
    binaries::detect_ffmpeg,
    media::{probe_media_stats, MediaResult},
    output::Output,
};
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, State,
};

struct Conversion {
    id: String,
    input: File,
    writer: File,
    path: PathBuf,
    output: Output,
}

#[derive(Default)]
pub struct Conversions(Mutex<Option<Conversion>>);

impl Conversions {
    pub fn clear(&self) {
        self.0.lock().unwrap().take();
    }
    fn take(&self, id: &str) -> Result<Conversion, String> {
        let mut guard = self.0.lock().unwrap();
        if guard.as_ref().is_some_and(|c| c.id == id) {
            Ok(guard.take().unwrap())
        } else {
            Err("Conversion is no longer active.".into())
        }
    }
}

const CHUNK: usize = 1024 * 1024;

#[tauri::command]
pub async fn begin_conversion(
    app: AppHandle,
    state: State<'_, AppState>,
    job_id: String,
    input_path: String,
    preset: Preset,
) -> Result<u64, String> {
    let path = Path::new(&input_path);
    check_video(&app, path)?;
    let input = File::open(path).map_err(|e| e.to_string())?;
    let size = input.metadata().map_err(|e| e.to_string())?.len();
    let output = Output::new(&state.settings.load_settings().effective_output_dir())?;
    let path = output.dir().join(preset.filename(path));
    let writer = File::create_new(&path).map_err(|e| e.to_string())?;
    let mut guard = state.conversions.0.lock().unwrap();
    if guard.is_some() {
        return Err("Another conversion is in progress.".into());
    }
    *guard = Some(Conversion {
        id: job_id,
        input,
        writer,
        path,
        output,
    });
    Ok(size)
}

#[tauri::command]
pub async fn read_conversion(
    state: State<'_, AppState>,
    job_id: String,
    offset: u64,
    length: usize,
) -> Result<Response, String> {
    if length > CHUNK {
        return Err("Read exceeds chunk limit.".into());
    }
    let mut guard = state.conversions.0.lock().unwrap();
    let c = guard
        .as_mut()
        .filter(|c| c.id == job_id)
        .ok_or("Conversion cancelled.")?;
    let mut bytes = vec![0; length];
    c.input
        .seek(SeekFrom::Start(offset))
        .and_then(|_| c.input.read_exact(&mut bytes))
        .map_err(|e| e.to_string())?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub async fn write_conversion(
    state: State<'_, AppState>,
    request: Request<'_>,
) -> Result<(), String> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .ok_or("Invalid write request.")
    };
    let id = header("x-job-id")?;
    let offset = header("x-offset")?
        .parse::<u64>()
        .map_err(|_| "Invalid offset.")?;
    let InvokeBody::Raw(data) = request.body() else {
        return Err("Expected binary data.".into());
    };
    let mut guard = state.conversions.0.lock().unwrap();
    let c = guard
        .as_mut()
        .filter(|c| c.id == id)
        .ok_or("Conversion cancelled.")?;
    if data.len() > CHUNK
        || offset > c.writer.metadata().map_err(|e| e.to_string())?.len() + CHUNK as u64
    {
        return Err("Invalid conversion chunk.".into());
    }
    c.writer
        .seek(SeekFrom::Start(offset))
        .and_then(|_| c.writer.write_all(data))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn discard_conversion(state: State<'_, AppState>, job_id: String) {
    let _ = state.conversions.take(&job_id);
}

#[tauri::command]
pub async fn finish_conversion(
    state: State<'_, AppState>,
    job_id: String,
) -> Result<MediaResult, String> {
    let mut job = state.jobs.register(&job_id)?;
    let conversion = state.conversions.take(&job_id)?;
    drop(conversion.writer);
    let (_, probe) = detect_ffmpeg(&state.settings.load_settings()).await;
    let (duration_sec, frame_rate) = probe_media_stats(probe.usable_path(), &conversion.path).await;
    if probe.found && frame_rate.is_none() {
        return Err("Encoded file has no readable video track.".into());
    }
    job.before_publish()?;
    let path = conversion.output.publish(&conversion.path)?;
    let result = MediaResult {
        title: format!(
            "{} (Mediabunny)",
            path.file_name().unwrap_or_default().to_string_lossy()
        ),
        file_path: path.to_string_lossy().into_owned(),
        file_size_bytes: path.metadata().map_err(|e| e.to_string())?.len(),
        duration_sec,
        frame_rate,
    };
    state.record(&result, "compress", None)?;
    Ok(result)
}
