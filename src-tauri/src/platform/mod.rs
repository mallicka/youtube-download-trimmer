use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub os: String,
    pub arch: String,
    pub install_command: String,
    pub install_label: String,
    pub default_output_dir: String,
}

pub fn platform_info() -> PlatformInfo {
    let default_output_dir = dirs::download_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| PathBuf::from("."))
        .to_string_lossy()
        .to_string();

    #[cfg(target_os = "macos")]
    let (install_command, install_label) = (
        "brew install yt-dlp ffmpeg".to_string(),
        "Install with Homebrew".to_string(),
    );

    #[cfg(target_os = "windows")]
    let (install_command, install_label) = (
        "winget install yt-dlp.yt-dlp Gyan.FFmpeg".to_string(),
        "Install with WinGet".to_string(),
    );

    #[cfg(target_os = "linux")]
    let (install_command, install_label) = (
        "sudo apt install yt-dlp ffmpeg".to_string(),
        "Install with apt".to_string(),
    );

    PlatformInfo {
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        install_command,
        install_label,
        default_output_dir,
    }
}

/// Candidate directories checked before falling back to the process PATH.
/// On macOS, GUI apps launched from Finder do not inherit Homebrew's PATH,
/// so we explicitly inspect Apple Silicon and Intel Homebrew prefixes first.
pub fn candidate_bin_dirs() -> Vec<(PathBuf, &'static str)> {
    let mut dirs_out: Vec<(PathBuf, &'static str)> = Vec::new();

    #[cfg(target_os = "macos")]
    {
        dirs_out.push((PathBuf::from("/opt/homebrew/bin"), "homebrew"));
        dirs_out.push((PathBuf::from("/usr/local/bin"), "homebrew"));
        dirs_out.push((PathBuf::from("/opt/homebrew/opt/ffmpeg/bin"), "homebrew"));
        dirs_out.push((PathBuf::from("/usr/local/opt/ffmpeg/bin"), "homebrew"));
        dirs_out.push((PathBuf::from("/opt/local/bin"), "system"));
        if let Some(home) = dirs::home_dir() {
            dirs_out.push((home.join(".local/bin"), "system"));
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            dirs_out.push((
                PathBuf::from(local_app_data).join(r"Microsoft\WinGet\Links"),
                "winget",
            ));
        }
        if let Some(home) = dirs::home_dir() {
            dirs_out.push((home.join(r"scoop\shims"), "scoop"));
        }
        dirs_out.push((
            PathBuf::from(r"C:\ProgramData\chocolatey\bin"),
            "chocolatey",
        ));
        dirs_out.push((PathBuf::from(r"C:\ffmpeg\bin"), "system"));
    }

    #[cfg(target_os = "linux")]
    {
        dirs_out.push((PathBuf::from("/usr/local/bin"), "system"));
        dirs_out.push((PathBuf::from("/usr/bin"), "system"));
        if let Some(home) = dirs::home_dir() {
            dirs_out.push((home.join(".local/bin"), "system"));
        }
        dirs_out.push((PathBuf::from("/snap/bin"), "system"));
    }

    dirs_out
}

pub fn binary_filename(name: &str) -> String {
    #[cfg(target_os = "windows")]
    {
        if name.ends_with(".exe") {
            name.to_string()
        } else {
            format!("{name}.exe")
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        name.to_string()
    }
}

pub fn reveal_in_file_manager(path: &Path) -> Result<(), String> {
    if !path.exists() {
        return Err(format!("File does not exist: {}", path.display()));
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(path)
            .spawn()
            .map_err(|e| format!("Failed to reveal file in Finder: {e}"))?;
        Ok(())
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", path.display()))
            .spawn()
            .map_err(|e| format!("Failed to reveal file in Explorer: {e}"))?;
        Ok(())
    }

    #[cfg(target_os = "linux")]
    {
        let target = path.parent().unwrap_or(path);
        std::process::Command::new("xdg-open")
            .arg(target)
            .spawn()
            .map_err(|e| format!("Failed to open folder: {e}"))?;
        Ok(())
    }
}
