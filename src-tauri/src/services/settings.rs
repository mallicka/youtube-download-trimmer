use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub ytdlp_path: Option<String>,
    pub ffmpeg_path: Option<String>,
    pub output_dir: Option<String>,
    #[serde(default = "default_quality")]
    pub default_quality: String,
    #[serde(default = "default_trim_mode")]
    pub trim_mode: String,
    #[serde(default = "default_theme")]
    pub theme: String,
}

fn default_quality() -> String {
    "1080p".to_string()
}

fn default_trim_mode() -> String {
    "fast".to_string()
}

fn default_theme() -> String {
    "dark".to_string()
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            ytdlp_path: None,
            ffmpeg_path: None,
            output_dir: dirs::download_dir().map(|p| p.to_string_lossy().to_string()),
            default_quality: default_quality(),
            trim_mode: default_trim_mode(),
            theme: default_theme(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryItem {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub file_path: String,
    pub file_size_bytes: u64,
    pub duration_sec: Option<f64>,
    pub created_at: String,
    pub source_url: Option<String>,
}

pub struct SettingsStore {
    config_dir: PathBuf,
    history_lock: std::sync::Mutex<()>,
}

impl SettingsStore {
    pub fn new(config_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&config_dir);
        Self {
            config_dir,
            history_lock: Default::default(),
        }
    }

    fn write_atomic(&self, path: PathBuf, raw: String) -> std::io::Result<()> {
        use std::io::Write;
        let mut temp = tempfile::NamedTempFile::new_in(&self.config_dir)?;
        temp.write_all(raw.as_bytes())?;
        temp.persist(path)?;
        Ok(())
    }

    fn settings_file(&self) -> PathBuf {
        self.config_dir.join("settings.json")
    }

    fn history_file(&self) -> PathBuf {
        self.config_dir.join("history.json")
    }

    pub fn load_settings(&self) -> AppSettings {
        let path = self.settings_file();
        if let Ok(raw) = fs::read_to_string(&path) {
            if let Ok(parsed) = serde_json::from_str::<AppSettings>(&raw) {
                return parsed;
            }
        }
        AppSettings::default()
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<(), String> {
        fs::create_dir_all(&self.config_dir)
            .map_err(|e| format!("Failed to create config directory: {e}"))?;
        let raw = serde_json::to_string_pretty(settings)
            .map_err(|e| format!("Failed to serialize settings: {e}"))?;
        self.write_atomic(self.settings_file(), raw)
            .map_err(|e| format!("Failed to write settings: {e}"))
    }

    pub fn load_history(&self) -> Vec<HistoryItem> {
        let path = self.history_file();
        if let Ok(raw) = fs::read_to_string(&path) {
            if let Ok(parsed) = serde_json::from_str::<Vec<HistoryItem>>(&raw) {
                return parsed;
            }
        }
        Vec::new()
    }

    pub fn append_history(&self, item: HistoryItem) -> Result<Vec<HistoryItem>, String> {
        let _guard = self
            .history_lock
            .lock()
            .map_err(|_| "History unavailable")?;
        let mut items = self.load_history();
        items.retain(|existing| existing.file_path != item.file_path);
        items.insert(0, item);
        items.truncate(50);
        self.save_history(&items)?;
        Ok(items)
    }

    pub fn remove_history(&self, id: &str) -> Result<Vec<HistoryItem>, String> {
        let _guard = self
            .history_lock
            .lock()
            .map_err(|_| "History unavailable")?;
        let mut items = self.load_history();
        items.retain(|item| item.id != id);
        self.save_history(&items)?;
        Ok(items)
    }

    pub fn clear_history(&self) -> Result<(), String> {
        let _guard = self
            .history_lock
            .lock()
            .map_err(|_| "History unavailable")?;
        self.save_history(&[])
    }

    fn save_history(&self, items: &[HistoryItem]) -> Result<(), String> {
        fs::create_dir_all(&self.config_dir)
            .map_err(|e| format!("Failed to create config directory: {e}"))?;
        let raw = serde_json::to_string_pretty(items)
            .map_err(|e| format!("Failed to serialize history: {e}"))?;
        self.write_atomic(self.history_file(), raw)
            .map_err(|e| format!("Failed to write history: {e}"))
    }
}

impl AppSettings {
    pub fn effective_output_dir(&self) -> PathBuf {
        if let Some(dir) = self.output_dir.as_deref().filter(|s| !s.trim().is_empty()) {
            return PathBuf::from(dir);
        }
        dirs::download_dir()
            .or_else(dirs::home_dir)
            .unwrap_or_else(|| Path::new(".").to_path_buf())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_roundtrip() {
        let tmp = std::env::temp_dir().join(format!("ydt-test-{}", uuid::Uuid::new_v4()));
        let store = SettingsStore::new(tmp.clone());
        let settings = AppSettings {
            ytdlp_path: Some("/opt/homebrew/bin/yt-dlp".to_string()),
            ffmpeg_path: Some("/opt/homebrew/bin/ffmpeg".to_string()),
            ..Default::default()
        };
        store.save_settings(&settings).unwrap();
        let loaded = store.load_settings();
        assert_eq!(loaded, settings);
        let _ = fs::remove_dir_all(tmp);
    }
}
