use serde::Serialize;
use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::sync::{oneshot, Mutex};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobProgressEvent {
    pub job_id: String,
    pub kind: String,
    pub status: String,
    pub percent: f64,
    pub speed: Option<String>,
    pub eta: Option<String>,
    pub message: String,
}

#[derive(Clone, Default)]
pub struct JobManager {
    active: Arc<Mutex<HashMap<String, oneshot::Sender<()>>>>,
}

impl JobManager {
    pub fn new() -> Self {
        Self {
            active: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub async fn register(&self, job_id: String) -> oneshot::Receiver<()> {
        let (tx, rx) = oneshot::channel();
        let mut guard = self.active.lock().await;
        guard.insert(job_id, tx);
        rx
    }

    pub async fn finish(&self, job_id: &str) {
        let mut guard = self.active.lock().await;
        guard.remove(job_id);
    }

    pub async fn cancel(&self, job_id: &str) -> bool {
        let tx = {
            let mut guard = self.active.lock().await;
            guard.remove(job_id)
        };
        if let Some(sender) = tx {
            let _ = sender.send(());
            true
        } else {
            false
        }
    }

    pub async fn cancel_all(&self) {
        let senders: Vec<oneshot::Sender<()>> = {
            let mut guard = self.active.lock().await;
            guard.drain().map(|(_, tx)| tx).collect()
        };
        for tx in senders {
            let _ = tx.send(());
        }
    }
}

pub struct ProgressThrottle {
    last_emit: Instant,
    min_interval: Duration,
}

impl ProgressThrottle {
    pub fn new(ms: u64) -> Self {
        Self {
            last_emit: Instant::now() - Duration::from_millis(ms),
            min_interval: Duration::from_millis(ms),
        }
    }

    pub fn emit_if_ready(&mut self, app: &AppHandle, event: JobProgressEvent) {
        if event.status != "running" || self.last_emit.elapsed() >= self.min_interval {
            self.last_emit = Instant::now();
            let _ = app.emit("job-progress", event);
        }
    }
}
