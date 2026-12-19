use serde::Serialize;
use std::collections::HashMap;
use std::sync::Arc;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::sync::oneshot;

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
    active: Arc<Mutex<HashMap<String, Option<oneshot::Sender<()>>>>>,
}

// Register before probing binaries, and remove on every return path.
pub struct Job {
    manager: JobManager,
    id: String,
    pub cancel: oneshot::Receiver<()>,
}

impl Job {
    pub fn before_publish(&mut self) -> Result<(), String> {
        self.cancel.close();
        if self.cancel.try_recv().is_ok() {
            Err("Export cancelled by user.".into())
        } else {
            Ok(())
        }
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        self.manager.active.lock().unwrap().remove(&self.id);
    }
}

impl JobManager {
    pub fn register(&self, id: &str) -> Result<Job, String> {
        let mut active = self.active.lock().unwrap();
        if active.contains_key(id) {
            return Err("A job with this ID is already running.".into());
        }
        let (tx, cancel) = oneshot::channel();
        active.insert(id.into(), Some(tx));
        Ok(Job {
            manager: self.clone(),
            id: id.into(),
            cancel,
        })
    }

    pub fn cancel(&self, id: &str) -> bool {
        self.active
            .lock()
            .unwrap()
            .get_mut(id)
            .and_then(Option::take)
            .is_some_and(|tx| tx.send(()).is_ok())
    }

    pub fn is_idle(&self) -> bool {
        self.active.lock().unwrap().is_empty()
    }

    pub fn cancel_all(&self) {
        for tx in self
            .active
            .lock()
            .unwrap()
            .values_mut()
            .filter_map(Option::take)
        {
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

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cancellation_stops_at_the_commit_boundary() {
        let manager = JobManager::default();
        let mut job = manager.register("active").unwrap();
        assert!(manager.cancel("active"));
        assert!(job.before_publish().is_err());
        let mut completed = manager.register("done").unwrap();
        completed.before_publish().unwrap();
        assert!(!manager.cancel("done"));
    }

    #[test]
    fn early_cancel_and_duplicate_ids() {
        let manager = JobManager::default();
        let mut job = manager.register("id").unwrap();
        assert!(manager.register("id").is_err());
        assert!(manager.cancel("id"));
        assert!(!manager.cancel("id"));
        assert!(job.cancel.try_recv().is_ok());
        drop(job);
        let mut retry = manager.register("id").unwrap();
        manager.cancel_all();
        assert!(retry.cancel.try_recv().is_ok());
    }
}
