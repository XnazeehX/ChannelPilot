use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use chrono::{DateTime, Duration as ChronoDuration, SecondsFormat, Utc};
use tauri::{AppHandle, Manager};
use tokio::io::{AsyncReadExt, AsyncSeekExt, SeekFrom};

use crate::error::ApiError;
use crate::model::{
    add_quota, now_iso, Job, JobStatus, MAX_HISTORY, MAX_COOLDOWN_SECS, MIN_COOLDOWN_SECS,
};
use crate::store::AppState;
use crate::youtube::{self, ChunkOutcome, UploadQuery};

/// Resumable uploads are sent in multiples of 256 KiB. 8 MiB keeps overhead low while making
/// progress visible on slower connections.
const CHUNK_SIZE: u64 = 8 * 1024 * 1024;
const MAX_CHUNK_RETRIES: u32 = 5;
const MAX_SESSION_ROUNDS: u32 = 8;

struct UploadSuccess {
    video_id: String,
    warnings: Vec<String>,
}

enum UploadFailure {
    Failed(String),
    Cancelled,
}

fn parse_time(value: &Option<String>) -> Option<DateTime<Utc>> {
    value
        .as_deref()
        .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
        .map(|dt| dt.with_timezone(&Utc))
}

/// Long-running background worker: uploads queued videos strictly one at a time and waits out the
/// configured gap (at least 120 seconds) after every upload attempt before starting the next one.
pub async fn worker_loop(app: AppHandle) {
    let state = app.state::<Arc<AppState>>().inner().clone();
    loop {
        let (job, cooldown_until) = {
            let store = state.inner.lock().unwrap_or_else(|e| e.into_inner());
            (store.queue.first().cloned(), store.cooldown_until.clone())
        };
        let Some(job) = job else {
            state.notify.notified().await;
            continue;
        };
        if job.status != JobStatus::Queued {
            // Defensive: only the worker turns queued jobs into uploads.
            tokio::time::sleep(Duration::from_millis(500)).await;
            continue;
        }

        if let Some(until) = parse_time(&cooldown_until) {
            let now = Utc::now();
            if until > now {
                let wait = (until - now)
                    .to_std()
                    .unwrap_or(Duration::from_millis(250))
                    .min(Duration::from_secs(MAX_COOLDOWN_SECS));
                tokio::select! {
                    _ = tokio::time::sleep(wait) => {},
                    _ = state.notify.notified() => {},
                }
                continue;
            }
        }

        let cancel = Arc::new(AtomicBool::new(false));
        state
            .cancel_flags
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(job.id.clone(), cancel.clone());

        let marked = state.update(|store| {
            let Some(current) = store.queue.iter_mut().find(|j| j.id == job.id) else {
                return Ok(false);
            };
            if current.status != JobStatus::Queued {
                return Ok(false);
            }
            current.status = JobStatus::Uploading;
            current.error = None;
            current.warnings.clear();
            if current.started_at.is_none() {
                current.started_at = Some(now_iso());
            }
            current.updated_at = now_iso();
            Ok(true)
        });
        match marked {
            Ok(true) => {}
            other => {
                if let Err(error) = other {
                    eprintln!("ChannelPilot: could not start queued upload: {error}");
                }
                state
                    .cancel_flags
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .remove(&job.id);
                tokio::time::sleep(Duration::from_millis(400)).await;
                continue;
            }
        }
        crate::emit_state(&app);

        let outcome = run_upload(&state, &app, &job.id, &cancel).await;

        state
            .cancel_flags
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&job.id);
        finish_job(&state, &app, &job.id, outcome);
    }
}

fn finish_job(
    state: &Arc<AppState>,
    app: &AppHandle,
    job_id: &str,
    outcome: Result<UploadSuccess, UploadFailure>,
) {
    let now = Utc::now();
    let result = state.update(|store| {
        let gap = store
            .settings
            .cooldown_secs
            .clamp(MIN_COOLDOWN_SECS, MAX_COOLDOWN_SECS);
        store.cooldown_until = Some(
            (now + ChronoDuration::seconds(gap as i64)).to_rfc3339_opts(SecondsFormat::Secs, true),
        );
        if let Some(index) = store.queue.iter().position(|j| j.id == job_id) {
            let mut job = store.queue.remove(index);
            let stamp = now_iso();
            match outcome {
                Ok(success) => {
                    job.status = JobStatus::Completed;
                    job.progress = 100.0;
                    job.bytes_uploaded = job.file_size;
                    job.video_id = Some(success.video_id);
                    job.warnings = success.warnings;
                    job.error = None;
                }
                Err(UploadFailure::Cancelled) => {
                    job.status = JobStatus::Cancelled;
                    job.error = Some("Cancelled by you.".to_string());
                }
                Err(UploadFailure::Failed(message)) => {
                    job.status = JobStatus::Failed;
                    job.error = Some(message);
                }
            }
            job.session_url = None;
            job.completed_at = Some(stamp.clone());
            job.updated_at = stamp;
            store.history.insert(0, job);
            store.history.truncate(MAX_HISTORY);
        }
        Ok(())
    });
    if let Err(error) = result {
        eprintln!("ChannelPilot: could not finalize upload job: {error}");
    }
    crate::emit_state(app);
}

fn check_cancel(cancel: &AtomicBool) -> Result<(), UploadFailure> {
    if cancel.load(Ordering::Relaxed) {
        Err(UploadFailure::Cancelled)
    } else {
        Ok(())
    }
}

async fn sleep_backoff(attempt: u32, cancel: &AtomicBool) -> Result<(), UploadFailure> {
    let seconds = 1u64.checked_shl(attempt.min(4)).unwrap_or(16).min(16);
    let slices = seconds * 5;
    for _ in 0..slices {
        check_cancel(cancel)?;
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    Ok(())
}

async fn refresh_token(state: &AppState, account_id: &str) -> Result<String, UploadFailure> {
    youtube::access_token(state, account_id, true)
        .await
        .map_err(|e| UploadFailure::Failed(e.message()))
}

async fn save_progress(
    state: &AppState,
    app: &AppHandle,
    job_id: &str,
    offset: u64,
    total: u64,
    session_url: Option<&str>,
) {
    let clamped = offset.min(total);
    let progress = ((clamped as f64 / total.max(1) as f64) * 100.0).clamp(0.0, 99.9);
    let result = state.update(|store| {
        if let Some(job) = store.queue.iter_mut().find(|j| j.id == job_id) {
            job.bytes_uploaded = clamped;
            job.progress = progress;
            job.session_url = session_url.map(str::to_string);
            job.updated_at = now_iso();
        }
        Ok(())
    });
    if let Err(error) = result {
        eprintln!("ChannelPilot: could not persist upload progress: {error}");
    }
    crate::emit_state(app);
}

async fn query_status_resilient(
    state: &AppState,
    account_id: &str,
    token: &mut String,
    session_url: &str,
    total: u64,
    cancel: &AtomicBool,
) -> Result<UploadQuery, UploadFailure> {
    let mut attempt = 0u32;
    loop {
        check_cancel(cancel)?;
        match youtube::query_upload_status(&state.http, token, session_url, total).await {
            Err(ApiError::Unauthorized(_)) => {
                *token = refresh_token(state, account_id).await?;
            }
            Err(error) if error.retryable() && attempt < 4 => {
                attempt += 1;
                sleep_backoff(attempt, cancel).await?;
            }
            Err(error) => return Err(UploadFailure::Failed(error.message())),
            Ok(result) => return Ok(result),
        }
    }
}

async fn begin_session_resilient(
    state: &AppState,
    account_id: &str,
    job: &Job,
    total: u64,
    cancel: &AtomicBool,
) -> Result<String, UploadFailure> {
    let mut attempt = 0u32;
    loop {
        check_cancel(cancel)?;
        match youtube::begin_upload(state, account_id, &job.metadata, &job.file_path, total).await {
            Ok(url) => return Ok(url),
            Err(error) if error.retryable() && attempt < 4 => {
                attempt += 1;
                sleep_backoff(attempt, cancel).await?;
            }
            Err(error) => return Err(UploadFailure::Failed(error.message())),
        }
    }
}

async fn run_upload(
    state: &Arc<AppState>,
    app: &AppHandle,
    job_id: &str,
    cancel: &AtomicBool,
) -> Result<UploadSuccess, UploadFailure> {
    let (job, client_id) = {
        let store = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        let Some(job) = store.queue.iter().find(|j| j.id == job_id).cloned() else {
            return Err(UploadFailure::Failed(
                "This upload is no longer in the queue.".to_string(),
            ));
        };
        let client_id = store
            .accounts
            .iter()
            .find(|a| a.id == job.account_id)
            .map(|a| a.oauth_client_id.clone());
        (job, client_id)
    };
    let Some(client_id) = client_id else {
        return Err(UploadFailure::Failed(
            "The Google account for this upload is no longer connected. Disconnect it on Channels, add it again, then retry."
                .to_string(),
        ));
    };

    let path = Path::new(&job.file_path);
    let disk_size = std::fs::metadata(path)
        .map_err(|_| {
            UploadFailure::Failed(format!(
                "The video file is missing or can't be read: {}",
                job.file_path
            ))
        })?
        .len();
    if disk_size == 0 {
        return Err(UploadFailure::Failed("The video file is empty.".to_string()));
    }
    if disk_size != job.file_size {
        return Err(UploadFailure::Failed(
            "The video file changed size after it was queued. Remove this job and add the file again."
                .to_string(),
        ));
    }
    let total = disk_size;

    let mut token = youtube::access_token(state, &job.account_id, false)
        .await
        .map_err(|e| UploadFailure::Failed(e.message()))?;
    let mut session_url: Option<String> = job.session_url.clone();
    let mut offset: u64 = job.bytes_uploaded.min(total);
    let mut video_id: Option<String> = None;

    // Resume an interrupted upload if the previous run left a session behind.
    if let Some(url) = session_url.clone() {
        match query_status_resilient(state, &job.account_id, &mut token, &url, total, cancel).await? {
            UploadQuery::Complete { video_id: id } => {
                video_id = Some(id);
            }
            UploadQuery::Incomplete { next_offset } => {
                if let Some(next) = next_offset {
                    offset = next.min(total);
                }
                save_progress(state, app, job_id, offset, total, Some(&url)).await;
            }
            UploadQuery::Restart => {
                session_url = None;
                offset = 0;
                save_progress(state, app, job_id, 0, total, None).await;
            }
        }
    }

    let mut rounds = 0u32;
    while video_id.is_none() {
        check_cancel(cancel)?;
        rounds += 1;
        if rounds > MAX_SESSION_ROUNDS {
            return Err(UploadFailure::Failed(
                "YouTube didn't accept the upload after several attempts. Check the file and try again."
                    .to_string(),
            ));
        }
        if session_url.is_none() {
            let url = begin_session_resilient(state, &job.account_id, &job, total, cancel).await?;
            save_progress(state, app, job_id, 0, total, Some(&url)).await;
            offset = 0;
            session_url = Some(url);
        }
        let url = session_url.clone().expect("session URL was just ensured");

        let mut file = tokio::fs::File::open(path).await.map_err(|e| {
            UploadFailure::Failed(format!("Couldn't open the video file: {e}"))
        })?;
        let mut restart_session = false;

        while offset < total {
            check_cancel(cancel)?;
            let len = CHUNK_SIZE.min(total - offset) as usize;
            let mut buf = vec![0u8; len];
            file.seek(SeekFrom::Start(offset))
                .await
                .map_err(|e| UploadFailure::Failed(format!("Couldn't read the video file: {e}")))?;
            file.read_exact(&mut buf)
                .await
                .map_err(|e| UploadFailure::Failed(format!("Couldn't read the video file: {e}")))?;

            let mut tries = 0u32;
            loop {
                check_cancel(cancel)?;
                match youtube::put_upload_chunk(&state.http, &token, &url, buf.clone(), offset, total)
                    .await
                {
                    Ok(ChunkOutcome::Complete { video_id: id }) => {
                        video_id = Some(id);
                        offset = total;
                        break;
                    }
                    Ok(ChunkOutcome::Incomplete { next_offset }) => {
                        if let Some(next) = next_offset {
                            if next > offset {
                                offset = next.min(total);
                                save_progress(state, app, job_id, offset, total, Some(&url)).await;
                                break;
                            }
                        }
                        // No usable Range header: ask YouTube how much it actually stored.
                        match query_status_resilient(
                            state, &job.account_id, &mut token, &url, total, cancel,
                        )
                        .await?
                        {
                            UploadQuery::Complete { video_id: id } => {
                                video_id = Some(id);
                                offset = total;
                                break;
                            }
                            UploadQuery::Incomplete { next_offset: Some(next) } if next > offset => {
                                offset = next.min(total);
                                save_progress(state, app, job_id, offset, total, Some(&url)).await;
                                break;
                            }
                            UploadQuery::Incomplete { .. } => {
                                tries += 1;
                                if tries > MAX_CHUNK_RETRIES {
                                    return Err(UploadFailure::Failed(
                                        "YouTube stopped accepting upload data. Try again later."
                                            .to_string(),
                                    ));
                                }
                                sleep_backoff(tries, cancel).await?;
                            }
                            UploadQuery::Restart => {
                                restart_session = true;
                                break;
                            }
                        }
                    }
                    Err(ApiError::Unauthorized(_)) => {
                        token = refresh_token(state, &job.account_id).await?;
                    }
                    Err(ApiError::NotFound(_)) => {
                        restart_session = true;
                        break;
                    }
                    Err(error) if error.retryable() => {
                        tries += 1;
                        if tries > MAX_CHUNK_RETRIES {
                            return Err(UploadFailure::Failed(format!(
                                "Upload failed after several retries. {}",
                                error.message()
                            )));
                        }
                        sleep_backoff(tries, cancel).await?;
                        // The chunk may actually have been stored before the connection dropped.
                        match query_status_resilient(
                            state, &job.account_id, &mut token, &url, total, cancel,
                        )
                        .await?
                        {
                            UploadQuery::Complete { video_id: id } => {
                                video_id = Some(id);
                                offset = total;
                                break;
                            }
                            UploadQuery::Incomplete { next_offset: Some(next) } if next > offset => {
                                offset = next.min(total);
                                save_progress(state, app, job_id, offset, total, Some(&url)).await;
                                break;
                            }
                            UploadQuery::Incomplete { .. } => {}
                            UploadQuery::Restart => {
                                restart_session = true;
                                break;
                            }
                        }
                    }
                    Err(error) => return Err(UploadFailure::Failed(error.message())),
                }
            }
            if restart_session {
                break;
            }
        }

        if restart_session {
            session_url = None;
            offset = 0;
            save_progress(state, app, job_id, 0, total, None).await;
            continue;
        }

        if video_id.is_none() {
            // Every byte was sent but the final response didn't arrive; ask for the result.
            match query_status_resilient(state, &job.account_id, &mut token, &url, total, cancel)
                .await?
            {
                UploadQuery::Complete { video_id: id } => video_id = Some(id),
                UploadQuery::Incomplete { next_offset } => {
                    if let Some(next) = next_offset {
                        offset = next.min(total);
                    }
                    save_progress(state, app, job_id, offset, total, Some(&url)).await;
                }
                UploadQuery::Restart => {
                    session_url = None;
                    offset = 0;
                    save_progress(state, app, job_id, 0, total, None).await;
                }
            }
        }
    }

    let video_id = video_id.expect("upload completed with a video id");
    // videos.insert is metered in its own daily upload bucket, not in the 10,000 general units.
    youtube::record_upload(state, &client_id);

    let mut warnings = Vec::new();
    if let Some(path) = job.metadata.thumbnail_path.clone() {
        if cancel.load(Ordering::Relaxed) {
            warnings.push("Remaining extras were skipped because you cancelled.".to_string());
        } else {
            match youtube::upload_thumbnail(
                state,
                &job.account_id,
                &video_id,
                &path,
                &client_id,
            )
            .await
            {
                Ok(()) => {}
                Err(error) => warnings.push(format!("Thumbnail wasn't set: {}", error.message())),
            }
        }
    }
    if let Some(path) = job.metadata.caption_file.clone() {
        if cancel.load(Ordering::Relaxed) {
            if !warnings.iter().any(|w| w.contains("skipped")) {
                warnings.push("Remaining extras were skipped because you cancelled.".to_string());
            }
        } else {
            match youtube::insert_caption(
                state,
                &job.account_id,
                &video_id,
                &path,
                job.metadata.caption_language.as_deref().unwrap_or("en"),
                job.metadata.caption_name.as_deref().unwrap_or("Captions"),
                &client_id,
            )
            .await
            {
                Ok(_) => {}
                Err(error) => warnings.push(format!("Subtitles weren't added: {}", error.message())),
            }
        }
    }
    if let Some(playlist_id) = job.metadata.playlist_id.clone() {
        if cancel.load(Ordering::Relaxed) {
            if !warnings.iter().any(|w| w.contains("skipped")) {
                warnings.push("Remaining extras were skipped because you cancelled.".to_string());
            }
        } else {
            match youtube::insert_playlist_item(state, &job.account_id, &playlist_id, &video_id, &client_id)
                .await
            {
                Ok(()) => {}
                Err(error) => warnings.push(format!("Video wasn't added to the playlist: {}", error.message())),
            }
        }
    }

    Ok(UploadSuccess { video_id, warnings })
}

/// Small pure helper used by unit tests: estimates quota units consumed by a successful upload
/// including its likely extras. Kept separate from network code so it stays deterministic.
#[allow(dead_code)]
pub fn estimated_upload_units(has_thumbnail: bool, has_captions: bool, has_playlist: bool) -> u64 {
    // The video itself goes to the upload bucket; extras spend general units.
    (if has_thumbnail { crate::model::COST_WRITE } else { 0 })
        + (if has_captions { crate::model::COST_CAPTION } else { 0 })
        + (if has_playlist { crate::model::COST_WRITE } else { 0 })
}

#[allow(dead_code)]
fn _assert_quota_model(store: &mut crate::model::Persisted) {
    add_quota(store, "x", 1);
}
