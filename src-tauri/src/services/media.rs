use crate::services::jobs::{Job, JobProgressEvent, ProgressThrottle};
use crate::services::output::Output;
use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tauri::AppHandle;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoMetadata {
    pub id: String,
    pub title: String,
    pub uploader: String,
    pub duration_sec: f64,
    pub thumbnail_url: Option<String>,
    pub webpage_url: String,
    pub available_heights: Vec<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaResult {
    pub file_path: String,
    pub file_size_bytes: u64,
    pub duration_sec: Option<f64>,
    pub frame_rate: Option<f64>,
    pub title: String,
}

pub fn validate_youtube_url(raw: &str) -> Result<String, String> {
    let invalid = "Enter a single YouTube video link (watch, Shorts, live, embed or youtu.be).";
    let url = tauri::Url::parse(raw.trim()).map_err(|_| invalid)?;
    if !matches!(url.scheme(), "https" | "http")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
    {
        return Err(invalid.into());
    }
    let path = url.path().trim_end_matches('/');
    let id = match url.host_str().unwrap_or("") {
        "youtu.be" | "www.youtu.be" => path.strip_prefix('/').map(str::to_owned),
        "youtube.com"
        | "www.youtube.com"
        | "m.youtube.com"
        | "music.youtube.com"
        | "www.youtube-nocookie.com"
        | "youtube-nocookie.com" => {
            if path == "/watch" {
                url.query_pairs()
                    .find(|(k, _)| k == "v")
                    .map(|(_, v)| v.into_owned())
            } else {
                ["/shorts/", "/embed/", "/live/", "/v/"]
                    .iter()
                    .find_map(|prefix| path.strip_prefix(prefix))
                    .map(str::to_owned)
            }
        }
        _ => None,
    }
    .ok_or(invalid)?;
    if id.len() != 11
        || !id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
    {
        return Err(invalid.into());
    }
    Ok(format!("https://www.youtube.com/watch?v={id}"))
}

fn ytdlp(path: &str) -> Command {
    let mut cmd = Command::new(path);
    cmd.kill_on_drop(true).stdin(Stdio::null()).args([
        "--ignore-config",
        "--no-plugin-dirs",
        "--no-playlist",
    ]);
    // Finder does not normally inherit the user's shell PATH. yt-dlp needs
    // the Homebrew JS runtime even when yt-dlp itself was found by full path.
    #[cfg(target_os = "macos")]
    {
        let mut paths = vec![
            PathBuf::from("/opt/homebrew/bin"),
            PathBuf::from("/usr/local/bin"),
        ];
        paths.extend(
            std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
                .filter(|p| p.is_absolute()),
        );
        if let Ok(path) = std::env::join_paths(paths) {
            cmd.env("PATH", path);
        }
    }
    cmd
}

pub fn format_filename_time(seconds: f64) -> String {
    let total_ms = (seconds.max(0.0) * 1000.0).round() as u64;
    let secs = total_ms / 1000;
    let mins = secs / 60;
    let rem_secs = secs % 60;
    let ms = total_ms % 1000;
    if ms == 0 {
        format!("{mins:02}m{rem_secs:02}s")
    } else {
        format!("{mins:02}m{rem_secs:02}s{ms:03}")
    }
}

pub fn sanitize_stem(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == ' ' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let collapsed = cleaned.trim().replace("  ", " ");
    if collapsed.is_empty() {
        "video".to_string()
    } else {
        collapsed.chars().take(80).collect()
    }
}

pub fn parse_ytdlp_progress_line(line: &str) -> Option<(f64, Option<String>, Option<String>)> {
    if !line.contains("[download]") || !line.contains('%') {
        return None;
    }
    let pct_idx = line.find('%')?;
    let before_pct = &line[..pct_idx];
    let num_token = before_pct.split_whitespace().last()?;
    let percent = num_token.parse::<f64>().ok()?.clamp(0.0, 100.0);

    let speed = line
        .split(" at ")
        .nth(1)
        .and_then(|s| s.split_whitespace().next())
        .map(|s| s.to_string());

    let eta = line
        .split(" ETA ")
        .nth(1)
        .and_then(|s| s.split_whitespace().next())
        .map(|s| s.to_string());

    Some((percent, speed, eta))
}

pub fn parse_ffmpeg_out_time_us(line: &str) -> Option<f64> {
    let trimmed = line.trim();
    if let Some(rest) = trimmed.strip_prefix("out_time_us=") {
        let us = rest.parse::<f64>().ok()?;
        return Some((us / 1_000_000.0).max(0.0));
    }
    if let Some(rest) = trimmed.strip_prefix("out_time_ms=") {
        let us = rest.parse::<f64>().ok()?;
        return Some((us / 1_000_000.0).max(0.0));
    }
    None
}

pub async fn fetch_video_info(ytdlp_path: &str, url: &str) -> Result<VideoMetadata, String> {
    let valid_url = validate_youtube_url(url)?;
    let fut = ytdlp(ytdlp_path)
        .args([
            "--dump-json",
            "--no-warnings",
            "--skip-download",
            &valid_url,
        ])
        .output();

    let output = tokio::time::timeout(Duration::from_secs(30), fut)
        .await
        .map_err(|_| "Timed out while fetching YouTube metadata.".to_string())?
        .map_err(|e| format!("Failed to start yt-dlp: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "yt-dlp could not read this video URL.".to_string()
        } else {
            stderr.lines().last().unwrap_or(&stderr).to_string()
        });
    }

    let json: Value = serde_json::from_slice(&output.stdout)
        .map_err(|e| format!("Failed to parse yt-dlp metadata: {e}"))?;

    let heights: Vec<u32> = json
        .get("formats")
        .and_then(|f| f.as_array())
        .map(|arr| {
            let mut hs: Vec<u32> = arr
                .iter()
                .filter_map(|item| {
                    if item.get("vcodec").and_then(Value::as_str) == Some("none") {
                        return None;
                    }
                    item.get("height")
                        .and_then(|h| h.as_u64())
                        .map(|h| h as u32)
                })
                .filter(|&h| h > 0)
                .collect();
            hs.sort_unstable();
            hs.dedup();
            hs.reverse();
            hs
        })
        .unwrap_or_default();

    Ok(VideoMetadata {
        id: json
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or("video")
            .to_string(),
        title: json
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("Untitled YouTube Video")
            .to_string(),
        uploader: json
            .get("uploader")
            .or_else(|| json.get("channel"))
            .and_then(|v| v.as_str())
            .unwrap_or("Unknown Channel")
            .to_string(),
        duration_sec: json.get("duration").and_then(|v| v.as_f64()).unwrap_or(0.0),
        thumbnail_url: json
            .get("thumbnail")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
        webpage_url: json
            .get("webpage_url")
            .and_then(|v| v.as_str())
            .unwrap_or(&valid_url)
            .to_string(),
        available_heights: heights,
    })
}

// Do not let a playlist or concat script disguised as video open other files.
const LOCAL_FORMATS: &str = "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,mp3";

pub async fn probe_media_stats(
    ffprobe_path: Option<&str>,
    file_path: &Path,
) -> (Option<f64>, Option<f64>) {
    let Some(probe) = ffprobe_path else {
        return (None, None);
    };
    let output = tokio::time::timeout(
        Duration::from_secs(15),
        Command::new(probe)
            .kill_on_drop(true)
            .args([
                "-protocol_whitelist",
                "file",
                "-format_whitelist",
                LOCAL_FORMATS,
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=r_frame_rate,duration:format=duration",
                "-of",
                "json",
            ])
            .arg(file_path)
            .output(),
    )
    .await;

    let Ok(Ok(out)) = output else {
        return (None, None);
    };
    if !out.status.success() {
        return (None, None);
    }

    let Ok(json) = serde_json::from_slice::<Value>(&out.stdout) else {
        return (None, None);
    };

    let video = json
        .get("streams")
        .and_then(|s| s.as_array())
        .and_then(|a| a.first());
    let duration = video
        .and_then(|stream| stream.get("duration"))
        .and_then(|d| d.as_str())
        .or_else(|| json.get("format")?.get("duration")?.as_str())
        .and_then(|s| s.parse::<f64>().ok())
        .filter(|s| s.is_finite() && *s > 0.0);

    let fps = video
        .and_then(|st| st.get("r_frame_rate"))
        .and_then(|r| r.as_str())
        .and_then(|frac| {
            let mut parts = frac.split('/');
            let num = parts.next()?.parse::<f64>().ok()?;
            let den = parts.next().unwrap_or("1").parse::<f64>().ok()?;
            if den > 0.0 {
                Some((num / den * 100.0).round() / 100.0)
            } else {
                None
            }
        });

    (duration, fps)
}

fn spawn_job(cmd: &mut Command, job: &mut Job) -> Result<tokio::process::Child, String> {
    if job.cancel.try_recv().is_ok() {
        return Err("Job cancelled by user.".into());
    }
    #[cfg(unix)]
    cmd.process_group(0);
    cmd.kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("Could not start media tool: {e}"))
}

async fn stop_job(child: &mut tokio::process::Child) {
    #[cfg(unix)]
    if let Some(pid) = child.id() {
        // SAFETY: the unreaped child leads the dedicated group created by
        // spawn_job. Stop its helpers (notably ffmpeg during a merge) too.
        unsafe {
            libc::killpg(pid as libc::pid_t, libc::SIGKILL);
        }
    }
    let _ = child.kill().await;
}

#[allow(clippy::too_many_arguments)]
pub async fn download_video(
    app: &AppHandle,
    job: &mut Job,
    job_id: &str,
    ytdlp_path: &str,
    ffmpeg_path: &str,
    ffprobe_path: Option<&str>,
    url: &str,
    quality: &str,
    output_dir: &Path,
    title_hint: Option<&str>,
) -> Result<MediaResult, String> {
    let valid_url = validate_youtube_url(url)?;
    let output = Output::new(output_dir)?;

    let ffmpeg_dir = Path::new(ffmpeg_path)
        .parent()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();

    let output_template = "%(title).150B [%(id)s].%(ext)s";
    let mut cmd = ytdlp(ytdlp_path);
    cmd.args([
        "--newline",
        "--progress",
        "--no-warnings",
        "--print",
        "after_move:FINAL_PATH:%(filepath)s",
    ]);

    if !ffmpeg_dir.is_empty() {
        cmd.args(["--ffmpeg-location", &ffmpeg_dir]);
    }

    match quality {
        "best" | "1080p" | "720p" => {
            let limit = match quality {
                "720p" => "[height<=720]",
                "1080p" => "[height<=1080]",
                _ => "",
            };
            // Within the selected resolution prefer H.264 for WebKit playback.
            let formats =
                format!("bestvideo{limit}[ext=mp4]+bestaudio[ext=m4a]/best{limit}[ext=mp4]");
            cmd.args([
                "-S",
                "res,vcodec:h264",
                "-f",
                &formats,
                "--merge-output-format",
                "mp4",
            ]);
        }
        "audio_m4a" => {
            cmd.args([
                "-f",
                "bestaudio[ext=m4a]/bestaudio",
                "-x",
                "--audio-format",
                "m4a",
            ]);
        }
        "audio_mp3" => {
            cmd.args(["-f", "bestaudio", "-x", "--audio-format", "mp3"]);
        }
        _ => return Err("Unknown download quality.".into()),
    }

    cmd.arg("-P")
        .arg(output.dir())
        .arg("-o")
        .arg(output_template)
        .arg(&valid_url)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = spawn_job(&mut cmd, job)?;

    let stdout = child
        .stdout
        .take()
        .ok_or("Failed to capture yt-dlp stdout")?;
    let stderr = child
        .stderr
        .take()
        .ok_or("Failed to capture yt-dlp stderr")?;

    let mut throttle = ProgressThrottle::new(120);

    throttle.emit_if_ready(
        app,
        JobProgressEvent {
            job_id: job_id.to_string(),
            kind: "download".to_string(),
            status: "running".to_string(),
            percent: 0.0,
            speed: None,
            eta: None,
            message: "Starting download...".to_string(),
        },
    );

    let stderr_task = tokio::spawn(async move {
        let mut reader = BufReader::new(stderr).lines();
        let mut last_lines = Vec::new();
        while let Ok(Some(line)) = reader.next_line().await {
            if !line.trim().is_empty() {
                last_lines.push(line);
                if last_lines.len() > 8 {
                    last_lines.remove(0);
                }
            }
        }
        last_lines.join("\n")
    });

    let mut lines = BufReader::new(stdout).lines();
    let mut final_path: Option<PathBuf> = None;
    let mut cancelled = false;

    loop {
        tokio::select! {
            _ = &mut job.cancel => {
                cancelled = true;
                stop_job(&mut child).await;
                break;
            }
            next = lines.next_line() => {
                match next {
                    Ok(Some(line)) => {
                        if let Some(p) = line.strip_prefix("FINAL_PATH:") {
                            let trimmed = p.trim();
                            if !trimmed.is_empty() {
                                final_path = Some(PathBuf::from(trimmed));
                            }
                        } else if let Some((pct, speed, eta)) = parse_ytdlp_progress_line(&line) {
                            throttle.emit_if_ready(
                                app,
                                JobProgressEvent {
                                    job_id: job_id.to_string(),
                                    kind: "download".to_string(),
                                    status: "running".to_string(),
                                    percent: pct,
                                    speed,
                                    eta,
                                    message: format!("Downloading ({pct:.1}%)"),
                                },
                            );
                        } else if line.contains("[Merger]") || line.contains("[ExtractAudio]") {
                            throttle.emit_if_ready(
                                app,
                                JobProgressEvent {
                                    job_id: job_id.to_string(),
                                    kind: "download".to_string(),
                                    status: "running".to_string(),
                                    percent: 99.0,
                                    speed: None,
                                    eta: None,
                                    message: "Merging streams with ffmpeg...".to_string(),
                                },
                            );
                        }
                    }
                    Ok(None) => break,
                    Err(_) => break,
                }
            }
        }
    }

    let status = child.wait().await.map_err(|e| format!("Wait error: {e}"))?;
    let err_tail = stderr_task.await.unwrap_or_default();

    if cancelled {
        throttle.emit_if_ready(
            app,
            JobProgressEvent {
                job_id: job_id.to_string(),
                kind: "download".to_string(),
                status: "cancelled".to_string(),
                percent: 0.0,
                speed: None,
                eta: None,
                message: "Download cancelled.".to_string(),
            },
        );
        return Err("Download cancelled by user.".to_string());
    }

    if !status.success() {
        let msg = if err_tail.trim().is_empty() {
            format!("yt-dlp exited with status {status}")
        } else {
            err_tail.lines().last().unwrap_or(&err_tail).to_string()
        };
        throttle.emit_if_ready(
            app,
            JobProgressEvent {
                job_id: job_id.to_string(),
                kind: "download".to_string(),
                status: "failed".to_string(),
                percent: 0.0,
                speed: None,
                eta: None,
                message: msg.clone(),
            },
        );
        return Err(msg);
    }

    let resolved = final_path.ok_or_else(|| {
        "Download completed but yt-dlp did not report the final file path.".to_string()
    })?;

    job.before_publish()?;
    let resolved = output.publish(&resolved)?;
    let meta = tokio::fs::metadata(&resolved)
        .await
        .map_err(|e| format!("Could not read downloaded file metadata: {e}"))?;

    let (duration_sec, frame_rate) = probe_media_stats(ffprobe_path, &resolved).await;
    let title = title_hint
        .map(|s| s.to_string())
        .or_else(|| {
            resolved
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
        })
        .unwrap_or_else(|| "Downloaded Video".to_string());

    throttle.emit_if_ready(
        app,
        JobProgressEvent {
            job_id: job_id.to_string(),
            kind: "download".to_string(),
            status: "completed".to_string(),
            percent: 100.0,
            speed: None,
            eta: None,
            message: "Download complete.".to_string(),
        },
    );

    Ok(MediaResult {
        file_path: resolved.to_string_lossy().to_string(),
        file_size_bytes: meta.len(),
        duration_sec,
        frame_rate,
        title,
    })
}

#[allow(clippy::too_many_arguments)]
pub async fn trim_video(
    app: &AppHandle,
    job: &mut Job,
    job_id: &str,
    ffmpeg_path: &str,
    ffprobe_path: Option<&str>,
    input_path: &Path,
    start_sec: f64,
    end_sec: f64,
    mode: &str,
    output_dir: &Path,
) -> Result<MediaResult, String> {
    if !input_path.is_file() {
        return Err("Source video file does not exist.".to_string());
    }
    if !matches!(mode, "fast" | "accurate") {
        return Err("Unknown trim mode".into());
    }
    if !start_sec.is_finite() || !end_sec.is_finite() || start_sec < 0.0 || end_sec <= start_sec {
        return Err("End time must be greater than start time.".to_string());
    }

    let output = Output::new(output_dir)?;

    let stem = input_path
        .file_stem()
        .map(|s| sanitize_stem(&s.to_string_lossy()))
        .unwrap_or_else(|| "video".to_string());
    let ext = if mode == "accurate" {
        "mp4".to_string()
    } else {
        input_path
            .extension()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "mp4".to_string())
    };

    let out_name = format!(
        "{stem}-trim-{}-{}.{}",
        format_filename_time(start_sec),
        format_filename_time(end_sec),
        ext
    );
    let output_path = output.dir().join(out_name);
    let clip_duration = (end_sec - start_sec).max(0.01);

    let mut cmd = Command::new(ffmpeg_path);
    cmd.args([
        "-n",
        "-nostdin",
        "-abort_on",
        "empty_output",
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        LOCAL_FORMATS,
        "-hide_banner",
        "-loglevel",
        "error",
        "-progress",
        "pipe:1",
        "-ss",
        &format!("{start_sec:.3}"),
        "-i",
    ])
    .arg(input_path)
    .args(["-t", &format!("{clip_duration:.3}")]);

    if mode == "accurate" {
        cmd.args([
            "-vf",
            "pad=ceil(iw/2)*2:ceil(ih/2)*2",
            "-pix_fmt",
            "yuv420p",
            "-c:v",
            "libx264",
            "-crf",
            "18",
            "-preset",
            "medium",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
        ]);
    } else {
        cmd.args(["-c", "copy", "-avoid_negative_ts", "make_zero"]);
    }

    cmd.arg(&output_path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    run_ffmpeg_job(
        app,
        job,
        job_id,
        "trim",
        cmd,
        clip_duration,
        &output_path,
        &output,
        ffprobe_path,
        format!("{stem} (trimmed)"),
    )
    .await
}

#[allow(clippy::too_many_arguments)]
pub async fn compress_video(
    app: &AppHandle,
    job: &mut Job,
    job_id: &str,
    ffmpeg_path: &str,
    ffprobe_path: Option<&str>,
    input_path: &Path,
    preset: crate::services::preset::Preset,
    output_dir: &Path,
) -> Result<MediaResult, String> {
    if !input_path.is_file() {
        return Err("Source video file does not exist.".to_string());
    }

    let output = Output::new(output_dir)?;

    let (orig_dur, _) = probe_media_stats(ffprobe_path, input_path).await;
    let total_dur = orig_dur.unwrap_or(60.0).max(0.1);

    let stem = input_path
        .file_stem()
        .map(|s| sanitize_stem(&s.to_string_lossy()))
        .unwrap_or_else(|| "video".to_string());
    let output_path = output.dir().join(preset.filename(input_path));

    let mut cmd = Command::new(ffmpeg_path);
    cmd.args([
        "-n",
        "-nostdin",
        "-abort_on",
        "empty_output",
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        LOCAL_FORMATS,
        "-hide_banner",
        "-loglevel",
        "error",
        "-progress",
        "pipe:1",
        "-i",
    ])
    .arg(input_path)
    .args(preset.encoder_args())
    .arg(&output_path)
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());

    run_ffmpeg_job(
        app,
        job,
        job_id,
        "compress",
        cmd,
        total_dur,
        &output_path,
        &output,
        ffprobe_path,
        format!("{stem} (FFmpeg)"),
    )
    .await
}

pub async fn export_frame(
    ffmpeg_path: &str,
    input_path: &Path,
    timestamp_sec: f64,
    output_dir: &Path,
) -> Result<MediaResult, String> {
    if !input_path.is_file() {
        return Err("Source video file does not exist.".to_string());
    }
    let output = Output::new(output_dir)?;

    let stem = input_path
        .file_stem()
        .map(|s| sanitize_stem(&s.to_string_lossy()))
        .unwrap_or_else(|| "video".to_string());
    let output_path = output.dir().join(format!(
        "{stem}-frame-{}.png",
        format_filename_time(timestamp_sec)
    ));

    let frame = Command::new(ffmpeg_path)
        .kill_on_drop(true)
        .args([
            "-n",
            "-nostdin",
            "-abort_on",
            "empty_output",
            "-protocol_whitelist",
            "file",
            "-format_whitelist",
            LOCAL_FORMATS,
            "-hide_banner",
            "-loglevel",
            "error",
            "-ss",
            &format!("{:.3}", timestamp_sec.max(0.0)),
            "-i",
        ])
        .arg(input_path)
        .args(["-frames:v", "1"])
        .arg(&output_path)
        .output()
        .await
        .map_err(|e| format!("Failed to start ffmpeg: {e}"))?;

    if !frame.status.success() {
        let err = String::from_utf8_lossy(&frame.stderr).trim().to_string();
        return Err(if err.is_empty() {
            "Failed to capture frame.".to_string()
        } else {
            err
        });
    }

    let output_path = output.publish(&output_path)?;
    let meta = tokio::fs::metadata(&output_path)
        .await
        .map_err(|e| format!("Could not inspect frame PNG: {e}"))?;

    Ok(MediaResult {
        file_path: output_path.to_string_lossy().to_string(),
        file_size_bytes: meta.len(),
        duration_sec: None,
        frame_rate: None,
        title: format!("{stem} frame"),
    })
}

#[allow(clippy::too_many_arguments)]
async fn run_ffmpeg_job(
    app: &AppHandle,
    job: &mut Job,
    job_id: &str,
    kind: &str,
    mut cmd: Command,
    expected_duration: f64,
    output_path: &Path,
    output: &Output,
    ffprobe_path: Option<&str>,
    title: String,
) -> Result<MediaResult, String> {
    let mut child = spawn_job(&mut cmd, job)?;

    let stdout = child
        .stdout
        .take()
        .ok_or("Failed to capture ffmpeg stdout")?;
    let stderr = child
        .stderr
        .take()
        .ok_or("Failed to capture ffmpeg stderr")?;

    let mut throttle = ProgressThrottle::new(120);

    throttle.emit_if_ready(
        app,
        JobProgressEvent {
            job_id: job_id.to_string(),
            kind: kind.to_string(),
            status: "running".to_string(),
            percent: 0.0,
            speed: None,
            eta: None,
            message: format!("Starting {kind}..."),
        },
    );

    let stderr_task = tokio::spawn(async move {
        let mut reader = BufReader::new(stderr).lines();
        let mut buf = Vec::new();
        while let Ok(Some(line)) = reader.next_line().await {
            if !line.trim().is_empty() {
                buf.push(line);
                if buf.len() > 8 {
                    buf.remove(0);
                }
            }
        }
        buf.join("\n")
    });

    let mut lines = BufReader::new(stdout).lines();
    let mut cancelled = false;

    loop {
        tokio::select! {
            _ = &mut job.cancel => {
                cancelled = true;
                stop_job(&mut child).await;
                break;
            }
            next = lines.next_line() => {
                match next {
                    Ok(Some(line)) => {
                        if let Some(out_sec) = parse_ffmpeg_out_time_us(&line) {
                            let pct = ((out_sec / expected_duration) * 100.0).clamp(0.0, 99.5);
                            throttle.emit_if_ready(
                                app,
                                JobProgressEvent {
                                    job_id: job_id.to_string(),
                                    kind: kind.to_string(),
                                    status: "running".to_string(),
                                    percent: pct,
                                    speed: None,
                                    eta: None,
                                    message: format!("Processing ({pct:.0}%)"),
                                },
                            );
                        }
                    }
                    Ok(None) => break,
                    Err(_) => break,
                }
            }
        }
    }

    let status = child.wait().await.map_err(|e| format!("Wait error: {e}"))?;
    let err_tail = stderr_task.await.unwrap_or_default();

    if cancelled {
        throttle.emit_if_ready(
            app,
            JobProgressEvent {
                job_id: job_id.to_string(),
                kind: kind.to_string(),
                status: "cancelled".to_string(),
                percent: 0.0,
                speed: None,
                eta: None,
                message: "Export cancelled.".to_string(),
            },
        );
        return Err("Export cancelled by user.".to_string());
    }

    if !status.success() {
        let msg = if err_tail.trim().is_empty() {
            format!("ffmpeg exited with status {status}")
        } else {
            err_tail.lines().last().unwrap_or(&err_tail).to_string()
        };
        throttle.emit_if_ready(
            app,
            JobProgressEvent {
                job_id: job_id.to_string(),
                kind: kind.to_string(),
                status: "failed".to_string(),
                percent: 0.0,
                speed: None,
                eta: None,
                message: msg.clone(),
            },
        );
        return Err(msg);
    }

    job.before_publish()?;
    let output_path = output.publish(output_path)?;
    let meta = tokio::fs::metadata(&output_path)
        .await
        .map_err(|e| format!("Could not read output file metadata: {e}"))?;
    let (duration_sec, frame_rate) = probe_media_stats(ffprobe_path, &output_path).await;

    throttle.emit_if_ready(
        app,
        JobProgressEvent {
            job_id: job_id.to_string(),
            kind: kind.to_string(),
            status: "completed".to_string(),
            percent: 100.0,
            speed: None,
            eta: None,
            message: "Export complete.".to_string(),
        },
    );

    Ok(MediaResult {
        file_path: output_path.to_string_lossy().to_string(),
        file_size_bytes: meta.len(),
        duration_sec,
        frame_rate,
        title,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_youtube_urls() {
        assert!(validate_youtube_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ").is_ok());
        assert!(validate_youtube_url("https://youtu.be/dQw4w9WgXcQ").is_ok());
        assert!(validate_youtube_url("https://youtube.com/shorts/dQw4w9WgXcQ").is_ok());
        assert!(validate_youtube_url("https://example.com/video").is_err());
        assert!(validate_youtube_url("").is_err());
        for bad in [
            "https://notyoutube.com/watch?v=dQw4w9WgXcQ",
            "https://example.org/youtu.be/dQw4w9WgXcQ",
            "https://youtube.com/playlist?list=123",
            "https://user@youtu.be/dQw4w9WgXcQ",
            "https://youtu.be/abc",
        ] {
            assert!(validate_youtube_url(bad).is_err());
        }
        assert_eq!(
            validate_youtube_url("https://youtu.be/dQw4w9WgXcQ?si=tracker").unwrap(),
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
        );
    }

    #[test]
    fn parses_ytdlp_progress() {
        let line = "[download]  42.7% of   85.32MiB at    8.45MiB/s ETA 00:06";
        let parsed = parse_ytdlp_progress_line(line).unwrap();
        assert!((parsed.0 - 42.7).abs() < 0.01);
        assert_eq!(parsed.1.as_deref(), Some("8.45MiB/s"));
        assert_eq!(parsed.2.as_deref(), Some("00:06"));
    }

    #[test]
    fn parses_ffmpeg_progress() {
        assert!((parse_ffmpeg_out_time_us("out_time_us=12500000").unwrap() - 12.5).abs() < 0.001);
        assert!(parse_ffmpeg_out_time_us("frame=120").is_none());
    }

    #[test]
    fn formats_filename_timestamps() {
        assert_eq!(format_filename_time(0.0), "00m00s");
        assert_eq!(format_filename_time(125.4), "02m05s400");
    }
}
