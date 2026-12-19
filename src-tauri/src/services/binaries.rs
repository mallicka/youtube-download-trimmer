use crate::platform::{binary_filename, candidate_bin_dirs};
use crate::services::settings::AppSettings;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::process::Command;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BinaryStatus {
    pub name: String,
    pub found: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub source: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolchainStatus {
    pub ytdlp: BinaryStatus,
    pub ffmpeg: BinaryStatus,
    pub ffprobe: BinaryStatus,
    pub ready: bool,
}

impl BinaryStatus {
    pub fn usable_path(&self) -> Option<&str> {
        self.path.as_deref().filter(|_| self.found)
    }
}

async fn probe_version(path: &Path, arg: &str) -> Result<String, String> {
    let mut cmd = Command::new(path);
    cmd.kill_on_drop(true);
    if arg == "--version" {
        cmd.args(["--ignore-config", "--no-plugin-dirs"]);
    }
    let fut = cmd.arg(arg).output();
    let output = tokio::time::timeout(Duration::from_secs(5), fut)
        .await
        .map_err(|_| "Timed out while checking binary version".to_string())?
        .map_err(|e| format!("Failed to execute binary: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!("Exited with status {}", output.status)
        } else {
            stderr
        });
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let first_line = stdout.lines().next().unwrap_or("").trim().to_string();

    Ok(first_line)
}

fn is_executable_file(path: &Path) -> bool {
    if !path.is_absolute() || !path.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        path.metadata()
            .is_ok_and(|m| m.permissions().mode() & 0o111 != 0)
    }
    #[cfg(not(unix))]
    {
        true
    }
}

pub async fn detect_single_binary(
    name: &str,
    version_arg: &str,
    custom_path: Option<&str>,
) -> BinaryStatus {
    // 1. Check user-configured custom path first
    if let Some(custom) = custom_path.map(str::trim).filter(|s| !s.is_empty()) {
        let candidate = PathBuf::from(custom);
        if !is_executable_file(&candidate) {
            return BinaryStatus {
                name: name.to_string(),
                found: false,
                path: Some(custom.to_string()),
                version: None,
                source: "custom".to_string(),
                error: Some(format!("Executable not found at {custom}")),
            };
        }
        return match probe_version(&candidate, version_arg).await {
            Ok(ver) => BinaryStatus {
                name: name.to_string(),
                found: true,
                path: Some(candidate.to_string_lossy().to_string()),
                version: Some(ver),
                source: "custom".to_string(),
                error: None,
            },
            Err(err) => BinaryStatus {
                name: name.to_string(),
                found: false,
                path: Some(custom.to_string()),
                version: None,
                source: "custom".to_string(),
                error: Some(err),
            },
        };
    }

    // 2. Check known platform directories (Homebrew on macOS first)
    let file_name = binary_filename(name);
    for (dir, source_label) in candidate_bin_dirs() {
        let candidate = dir.join(&file_name);
        if is_executable_file(&candidate) {
            if let Ok(ver) = probe_version(&candidate, version_arg).await {
                return BinaryStatus {
                    name: name.to_string(),
                    found: true,
                    path: Some(candidate.to_string_lossy().to_string()),
                    version: Some(ver),
                    source: source_label.to_string(),
                    error: None,
                };
            }
        }
    }

    // 3. Fallback to process PATH via which crate
    if let Ok(found_path) = which::which(name) {
        if let Ok(ver) = probe_version(&found_path, version_arg).await {
            let source = if found_path.to_string_lossy().contains("homebrew") {
                "homebrew"
            } else {
                "path"
            };
            return BinaryStatus {
                name: name.to_string(),
                found: true,
                path: Some(found_path.to_string_lossy().to_string()),
                version: Some(ver),
                source: source.to_string(),
                error: None,
            };
        }
    }

    BinaryStatus {
        name: name.to_string(),
        found: false,
        path: None,
        version: None,
        source: "missing".to_string(),
        error: Some(format!("{name} was not found in Homebrew or PATH")),
    }
}

pub async fn detect_ffmpeg(settings: &AppSettings) -> (BinaryStatus, BinaryStatus) {
    let ffmpeg = detect_single_binary("ffmpeg", "-version", settings.ffmpeg_path.as_deref()).await;

    let sibling_ffprobe = ffmpeg.usable_path().and_then(|p| {
        let parent = Path::new(p).parent()?;
        let probe = parent.join(binary_filename("ffprobe"));
        if probe.is_file() {
            Some(probe.to_string_lossy().to_string())
        } else {
            None
        }
    });

    let ffprobe = detect_single_binary("ffprobe", "-version", sibling_ffprobe.as_deref()).await;
    (ffmpeg, ffprobe)
}

pub async fn detect_toolchain(settings: &AppSettings) -> ToolchainStatus {
    let (ytdlp, (ffmpeg, ffprobe)) = tokio::join!(
        detect_single_binary("yt-dlp", "--version", settings.ytdlp_path.as_deref()),
        detect_ffmpeg(settings)
    );
    let ready = ytdlp.found && ffmpeg.found;

    ToolchainStatus {
        ytdlp,
        ffmpeg,
        ffprobe,
        ready,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn reports_missing_custom_binary_cleanly() {
        let status =
            detect_single_binary("yt-dlp", "--version", Some("/nonexistent/path/to/yt-dlp")).await;
        assert!(!status.found);
        assert_eq!(status.source, "custom");
        assert!(status.error.is_some());
        assert_eq!(status.usable_path(), None);
    }
}
