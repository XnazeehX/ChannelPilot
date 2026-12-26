use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use tokio::sync::Notify;

use crate::model::{now_iso, JobStatus, LibraryView, Persisted};

#[derive(Clone)]
pub struct CachedToken {
    pub access_token: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Clone)]
pub struct CachedLibrary {
    pub fetched_at: Instant,
    pub view: LibraryView,
}

/// Google's OAuth token endpoint answers in snake_case (`access_token`, `refresh_token`,
/// `expires_in`, `token_type`). Do not rename these fields to camelCase, or both the sign-in
/// code exchange and every token refresh fail to parse Google's reply.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TokenResponse {
    pub access_token: String,
    #[serde(default)]
    pub expires_in: Option<i64>,
    #[serde(default)]
    pub refresh_token: Option<String>,
    #[serde(default)]
    pub token_type: Option<String>,
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub id_token: Option<String>,
}

pub struct AppState {
    pub inner: Mutex<Persisted>,
    pub path: PathBuf,
    pub data_dir: PathBuf,
    pub notify: Notify,
    pub cancel_flags: Mutex<HashMap<String, Arc<AtomicBool>>>,
    pub token_cache: Mutex<HashMap<String, CachedToken>>,
    pub libraries: Mutex<HashMap<String, CachedLibrary>>,
    pub http: reqwest::Client,
}

impl AppState {
    pub fn load(data_dir: PathBuf) -> Result<Arc<Self>, String> {
        fs::create_dir_all(&data_dir).map_err(|e| {
            format!(
                "Could not create the app data folder at {}: {e}",
                data_dir.display()
            )
        })?;
        let path = data_dir.join("state.json");
        let mut store = if path.exists() {
            match fs::read_to_string(&path)
                .map_err(|e| e.to_string())
                .and_then(|raw| serde_json::from_str::<Persisted>(&raw).map_err(|e| e.to_string()))
            {
                Ok(parsed) => parsed,
                Err(error) => {
                    let backup = data_dir.join(format!("state.corrupt-{}.json", Utc::now().timestamp()));
                    let _ = fs::rename(&path, &backup);
                    eprintln!(
                        "ChannelPilot: state.json could not be read ({error}); moved it to {} and started fresh.",
                        backup.display()
                    );
                    Persisted::default()
                }
            }
        } else {
            Persisted::default()
        };

        if store.version == 0 {
            store.version = 1;
        }
        if store.settings.cooldown_secs < crate::model::MIN_COOLDOWN_SECS {
            store.settings.cooldown_secs = crate::model::DEFAULT_COOLDOWN_SECS;
        }

        // If the previous run stopped mid-upload, keep the resumable session and queue it again.
        let mut recovered = false;
        for job in &mut store.queue {
            if job.status == JobStatus::Uploading {
                job.status = JobStatus::Queued;
                job.error = None;
                job.updated_at = now_iso();
                recovered = true;
            }
        }

        let http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(20))
            .user_agent(format!("ChannelPilot/{} (Windows desktop)", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| format!("Could not initialize the network client: {e}"))?;

        let state = Arc::new(Self {
            inner: Mutex::new(store),
            path,
            data_dir,
            notify: Notify::new(),
            cancel_flags: Mutex::new(HashMap::new()),
            token_cache: Mutex::new(HashMap::new()),
            libraries: Mutex::new(HashMap::new()),
            http,
        });

        if recovered {
            let guard = state.inner.lock().unwrap_or_else(|e| e.into_inner());
            state.persist_locked(&guard)?;
        }
        Ok(state)
    }

    fn persist_locked(&self, store: &Persisted) -> Result<(), String> {
        let json = serde_json::to_string_pretty(store)
            .map_err(|e| format!("Could not serialize app data: {e}"))?;
        let tmp = self.data_dir.join("state.json.tmp");
        fs::write(&tmp, json.as_bytes())
            .map_err(|e| format!("Could not write app data to {}: {e}", tmp.display()))?;
        fs::rename(&tmp, &self.path)
            .map_err(|e| format!("Could not save app data to {}: {e}", self.path.display()))?;
        Ok(())
    }

    /// Runs a mutation under the state lock and persists the result only if the closure succeeds.
    pub fn update<F, R>(&self, f: F) -> Result<R, String>
    where
        F: FnOnce(&mut Persisted) -> Result<R, String>,
    {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let result = f(&mut guard)?;
        self.persist_locked(&guard)?;
        Ok(result)
    }

    pub fn snapshot(&self) -> Persisted {
        self.inner.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn invalidate_library(&self, channel_id: &str) {
        self.libraries
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(channel_id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("channelpilot-test-{name}-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn state_roundtrips_and_requeues_interrupted_uploads() {
        let dir = temp_dir("roundtrip");
        {
            let state = AppState::load(dir.clone()).unwrap();
            state
                .update(|s| {
                    s.queue.push(crate::model::Job {
                        id: "job-1".into(),
                        status: JobStatus::Uploading,
                        session_url: Some("https://example.test/session".into()),
                        ..Default::default()
                    });
                    Ok(())
                })
                .unwrap();
        }
        let state = AppState::load(dir.clone()).unwrap();
        let snap = state.snapshot();
        assert_eq!(snap.queue.len(), 1);
        assert_eq!(snap.queue[0].status, JobStatus::Queued);
        assert_eq!(
            snap.queue[0].session_url.as_deref(),
            Some("https://example.test/session")
        );
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn corrupt_state_is_backed_up_instead_of_crashing() {
        let dir = temp_dir("corrupt");
        fs::write(dir.join("state.json"), "not json at all").unwrap();
        let state = AppState::load(dir.clone()).unwrap();
        assert!(state.snapshot().accounts.is_empty());
        let backups = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().starts_with("state.corrupt-"))
            .count();
        assert_eq!(backups, 1);
        let _ = fs::remove_dir_all(dir);
    }
}
