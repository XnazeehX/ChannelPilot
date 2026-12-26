use std::collections::HashSet;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use rfd::FileDialog;
use tauri::{AppHandle, Manager};

use crate::model::{
    build_state_view, finalize_job_metadata, normalize_metadata, now_iso, Account, Channel, Job,
    JobStatus, LibraryVideo, LibraryView, OAuthClientFile, Persisted, PickedFile, PlaylistOption,
    StateView, UploadMetadata, COST_LIST, MAX_COOLDOWN_SECS, MAX_HISTORY, MIN_COOLDOWN_SECS,
};
use crate::oauth;
use crate::secure;
use crate::store::AppState;
use crate::youtube;

const VIDEO_EXTS: &[&str] = &[
    "mp4", "mov", "avi", "mkv", "webm", "flv", "wmv", "m4v", "mpg", "mpeg", "3gp", "ts",
];

fn app_state(app: &AppHandle) -> Arc<AppState> {
    app.state::<Arc<AppState>>().inner().clone()
}

fn publish(app: &AppHandle) -> Result<StateView, String> {
    crate::publish_state(app)
}

fn validate_video_file(path: &str) -> Result<(String, u64), String> {
    let p = Path::new(path);
    let meta = std::fs::metadata(p).map_err(|_| format!("The video file could not be found: {path}"))?;
    if !meta.is_file() {
        return Err(format!("That path is not a file: {path}"));
    }
    if meta.len() == 0 {
        return Err(format!(
            "{} is empty (0 bytes) and can't be uploaded.",
            p.file_name().and_then(|n| n.to_str()).unwrap_or("The video file")
        ));
    }
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if !VIDEO_EXTS.contains(&ext.as_str()) {
        return Err(format!(
            "Unsupported video type '.{ext}' for {}. Use one of: {}.",
            p.file_name().and_then(|n| n.to_str()).unwrap_or(path),
            VIDEO_EXTS.join(", ")
        ));
    }
    let name = p
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| format!("That video file name isn't valid: {path}"))?
        .to_string();
    Ok((name, meta.len()))
}

fn file_stem(file_name: &str) -> String {
    Path::new(file_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(file_name)
        .to_string()
}

fn channel_context(
    store: &Persisted,
    channel_id: &str,
) -> Result<(Account, Channel, String), String> {
    let (account_id, channel) = youtube::find_channel(store, channel_id)
        .ok_or_else(|| "That channel is no longer connected. Pick another channel.".to_string())?;
    let account = store
        .accounts
        .iter()
        .find(|a| a.id == account_id)
        .cloned()
        .ok_or_else(|| "That channel's Google account is no longer connected.".to_string())?;
    let client_id = account.oauth_client_id.clone();
    Ok((account, channel, client_id))
}

/// Derives the stored account identity from the YouTube channels the grant authorizes.
///
/// ChannelPilot asks Google only for the YouTube scope (Brand Accounts reject mixed scopes), so
/// there is no Gmail address or OpenID profile to read. Each OAuth grant maps to one YouTube
/// identity, so the first channel's ID is the stable account key; its handle is the display
/// label (falling back to its title), and its title and picture label the account card.
fn account_identity(channels: &[Channel]) -> Option<(String, String, String, Option<String>)> {
    let primary = channels.first()?;
    let label = primary
        .handle
        .as_deref()
        .map(str::trim)
        .filter(|h| !h.is_empty())
        .unwrap_or(primary.title.as_str())
        .to_string();
    Some((
        primary.id.clone(),
        label,
        primary.title.clone(),
        primary.thumbnail.clone(),
    ))
}

/// Keeps queue/history rows in step when an account's display label changes (first connect,
/// reconnect or channel rename during sync).
fn relabel_account_jobs(store: &mut Persisted, account_id: &str, label: &str) {
    for job in store.queue.iter_mut().chain(store.history.iter_mut()) {
        if job.account_id == account_id && job.account_email != label {
            job.account_email = label.to_string();
        }
    }
}

/// Moves channels that were authorized again under a different Google account to the new account
/// so every channel ID stays unique. Queued jobs for those channels follow the channel.
fn dedupe_channels_for(
    store: &mut Persisted,
    account_id: &str,
    account_label: &str,
    channel_ids: &HashSet<String>,
) -> Vec<String> {
    let mut emptied = Vec::new();
    let other_ids: Vec<String> = store
        .accounts
        .iter()
        .filter(|a| a.id != account_id)
        .filter(|a| a.channels.iter().any(|c| channel_ids.contains(&c.id)))
        .map(|a| a.id.clone())
        .collect();
    for other_id in other_ids {
        let overlap: HashSet<String> = store
            .accounts
            .iter()
            .find(|a| a.id == other_id)
            .map(|a| {
                a.channels
                    .iter()
                    .filter(|c| channel_ids.contains(&c.id))
                    .map(|c| c.id.clone())
                    .collect()
            })
            .unwrap_or_default();
        for job in &mut store.queue {
            if job.account_id == other_id
                && job.status == JobStatus::Queued
                && overlap.contains(&job.channel_id)
            {
                job.account_id = account_id.to_string();
                job.account_email = account_label.to_string();
                job.updated_at = now_iso();
            }
        }
        if let Some(other) = store.accounts.iter_mut().find(|a| a.id == other_id) {
            other.channels.retain(|c| !channel_ids.contains(&c.id));
            if other.channels.is_empty() {
                emptied.push(other_id);
            }
        }
    }
    if !emptied.is_empty() {
        store.accounts.retain(|a| !emptied.contains(&a.id));
    }
    emptied
}

fn cancel_jobs_where<F: Fn(&Job) -> bool>(
    store: &mut Persisted,
    predicate: F,
    reason: &str,
) -> Vec<String> {
    let queue = std::mem::take(&mut store.queue);
    let mut keep = Vec::with_capacity(queue.len());
    let mut cancelled = Vec::new();
    let mut uploading = Vec::new();
    let stamp = now_iso();
    for mut job in queue {
        if !predicate(&job) {
            keep.push(job);
            continue;
        }
        if job.status == JobStatus::Uploading {
            uploading.push(job.id.clone());
            keep.push(job);
            continue;
        }
        job.status = JobStatus::Cancelled;
        job.error = Some(reason.to_string());
        job.completed_at = Some(stamp.clone());
        job.updated_at = stamp.clone();
        job.session_url = None;
        cancelled.push(job);
    }
    store.queue = keep;
    for job in cancelled.into_iter().rev() {
        store.history.insert(0, job);
    }
    store.history.truncate(MAX_HISTORY);
    uploading
}

fn flag_cancelled(state: &AppState, job_ids: &[String]) {
    let mut flags = state.cancel_flags.lock().unwrap_or_else(|e| e.into_inner());
    for id in job_ids {
        flags
            .entry(id.clone())
            .or_insert_with(|| Arc::new(AtomicBool::new(false)))
            .store(true, Ordering::Relaxed);
    }
}

// ---------------------------------------------------------------------------------------------
// State and settings
// ---------------------------------------------------------------------------------------------

#[tauri::command]
pub fn get_app_state(app: AppHandle) -> Result<StateView, String> {
    let state = app_state(&app);
    let store = state.inner.lock().unwrap_or_else(|e| e.into_inner());
    Ok(build_state_view(&store, &state.data_dir))
}

#[tauri::command]
pub fn save_oauth_settings(
    app: AppHandle,
    client_id: String,
    client_secret: Option<String>,
    project_id: Option<String>,
) -> Result<StateView, String> {
    let state = app_state(&app);
    let client_id = client_id.trim().to_string();
    if client_id.is_empty() {
        return Err("Enter your Google OAuth client ID.".to_string());
    }
    if client_id.len() > 300 || !client_id.ends_with(".apps.googleusercontent.com") {
        return Err(
            "That doesn't look like a Google OAuth client ID. It should end with .apps.googleusercontent.com."
                .to_string(),
        );
    }
    let new_secret = client_secret
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let project_id = project_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    state.update(|store| {
        let existing_enc = store.settings.oauth_client_secret_enc.clone();
        let id_changed = store.settings.oauth_client_id != client_id;
        if id_changed && new_secret.is_none() {
            return Err(
                "You changed the client ID, so enter its OAuth client secret as well.".to_string(),
            );
        }
        if existing_enc.is_none() && new_secret.is_none() {
            return Err("Enter the OAuth client secret that Google gave you.".to_string());
        }
        if let Some(secret) = new_secret {
            store.settings.oauth_client_secret_enc = Some(secure::protect_b64(&secret)?);
        }
        store.settings.oauth_client_id = client_id.clone();
        store.settings.oauth_project_id = project_id.clone();
        Ok(())
    })?;
    publish(&app)
}

#[tauri::command]
pub fn save_general_settings(
    app: AppHandle,
    cooldown_secs: u64,
    quota_limit: u64,
) -> Result<StateView, String> {
    if !(MIN_COOLDOWN_SECS..=MAX_COOLDOWN_SECS).contains(&cooldown_secs) {
        return Err(format!(
            "The gap between uploads must be between {MIN_COOLDOWN_SECS} seconds (2 minutes) and {MAX_COOLDOWN_SECS} seconds."
        ));
    }
    if !(1_000..=100_000_000).contains(&quota_limit) {
        return Err("Daily quota limit should be between 1,000 and 100,000,000 units.".to_string());
    }
    let state = app_state(&app);
    state.update(|store| {
        store.settings.cooldown_secs = cooldown_secs;
        store.settings.quota_limit = quota_limit;
        Ok(())
    })?;
    state.notify.notify_one();
    publish(&app)
}

// ---------------------------------------------------------------------------------------------
// Native dialogs
// ---------------------------------------------------------------------------------------------

#[tauri::command]
pub async fn pick_oauth_client_file() -> Result<Option<OAuthClientFile>, String> {
    let picked = tauri::async_runtime::spawn_blocking(|| {
        FileDialog::new()
            .set_title("Choose a Google OAuth client JSON file")
            .add_filter("Google OAuth client JSON", &["json"])
            .pick_file()
    })
    .await
    .map_err(|e| format!("The file dialog could not be opened: {e}"))?;
    let Some(path) = picked else {
        return Ok(None);
    };
    let raw = std::fs::read_to_string(&path)
        .map_err(|e| format!("Could not read that JSON file: {e}"))?;
    let value: serde_json::Value =
        serde_json::from_str(&raw).map_err(|_| "That file isn't valid JSON.".to_string())?;
    let (key, client_type) = if value.get("installed").is_some() {
        ("installed", "installed")
    } else if value.get("web").is_some() {
        ("web", "web")
    } else {
        return Err(
            "This isn't a Google OAuth client file. Download the JSON for a Desktop app OAuth client from Google Cloud Console."
                .to_string(),
        );
    };
    if client_type != "installed" {
        return Err(
            "That JSON is for a Web application OAuth client. ChannelPilot needs a Desktop app OAuth client so it can sign in through a local loopback address. Create a Desktop app client in Google Cloud Console and download its JSON instead."
                .to_string(),
        );
    }
    let obj = &value[key];
    let client_id = obj
        .get("client_id")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let client_secret = obj
        .get("client_secret")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if client_id.is_empty() || client_secret.is_empty() {
        return Err("That OAuth client JSON is missing its client ID or secret.".to_string());
    }
    Ok(Some(OAuthClientFile {
        client_id,
        client_secret,
        project_id: obj
            .get("project_id")
            .and_then(|v| v.as_str())
            .map(str::to_string),
        client_type: client_type.to_string(),
    }))
}

#[tauri::command]
pub async fn pick_video_files() -> Result<Vec<PickedFile>, String> {
    let picked = tauri::async_runtime::spawn_blocking(|| {
        FileDialog::new()
            .set_title("Choose videos to upload")
            .add_filter("Video files", VIDEO_EXTS)
            .pick_files()
    })
    .await
    .map_err(|e| format!("The file dialog could not be opened: {e}"))?;
    let mut files = Vec::new();
    for path in picked.unwrap_or_default() {
        if let Ok(meta) = std::fs::metadata(&path) {
            if meta.is_file() {
                files.push(PickedFile {
                    path: path.to_string_lossy().to_string(),
                    name: path
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("video")
                        .to_string(),
                    size: meta.len(),
                });
            }
        }
    }
    Ok(files)
}

#[tauri::command]
pub async fn pick_single_file(kind: String) -> Result<Option<String>, String> {
    let path = tauri::async_runtime::spawn_blocking(move || match kind.as_str() {
        "thumbnail" => FileDialog::new()
            .set_title("Choose a thumbnail (JPG or PNG, max 2 MB)")
            .add_filter("Images", &["jpg", "jpeg", "png"])
            .pick_file(),
        "captions" => FileDialog::new()
            .set_title("Choose a subtitle file (SRT, VTT or SBV)")
            .add_filter("Subtitle files", &["srt", "vtt", "sbv"])
            .pick_file(),
        _ => FileDialog::new().pick_file(),
    })
    .await
    .map_err(|e| format!("The file dialog could not be opened: {e}"))?;
    Ok(path.map(|p| p.to_string_lossy().to_string()))
}

#[tauri::command]
pub fn open_external(url: String) -> Result<(), String> {
    let parsed = url::Url::parse(&url).map_err(|_| "That link isn't valid.".to_string())?;
    if parsed.scheme() != "https" {
        return Err("Only https links can be opened.".to_string());
    }
    let host = parsed.host_str().unwrap_or("");
    let allowed = [
        "console.cloud.google.com",
        "console.developers.google.com",
        "myaccount.google.com",
        "developers.google.com",
        "support.google.com",
        "policies.google.com",
        "www.youtube.com",
        "youtube.com",
        "studio.youtube.com",
    ];
    if !allowed.contains(&host) {
        return Err("That link isn't on ChannelPilot's allow-list.".to_string());
    }
    open::that(parsed.as_str()).map_err(|e| format!("Couldn't open the link in your browser: {e}"))
}

#[tauri::command]
pub fn open_data_folder(app: AppHandle) -> Result<(), String> {
    let state = app_state(&app);
    open::that(&state.data_dir).map_err(|e| format!("Couldn't open the data folder: {e}"))
}

// ---------------------------------------------------------------------------------------------
// Google accounts and channels
// ---------------------------------------------------------------------------------------------

#[tauri::command]
pub async fn connect_google_account(app: AppHandle) -> Result<StateView, String> {
    let state = app_state(&app);
    let (client_id, client_secret, project_id) = {
        let store = state.snapshot();
        let id = store.settings.oauth_client_id.trim().to_string();
        if id.is_empty() {
            return Err(
                "Add your Google OAuth client ID and secret in Settings before connecting an account."
                    .to_string(),
            );
        }
        let enc = store.settings.oauth_client_secret_enc.as_deref().ok_or_else(|| {
            "Add your Google OAuth client secret in Settings before connecting an account."
                .to_string()
        })?;
        let secret = secure::unprotect_b64(enc)?;
        (id, secret, store.settings.oauth_project_id.clone())
    };

    let result = oauth::run_oauth_flow(&state.http, &client_id, &client_secret).await?;
    let channels = youtube::list_channels(&state.http, &result.access_token)
        .await
        .map_err(|e| e.message())?;
    youtube::record_quota(&state, &client_id, COST_LIST);
    let (account_id, account_label, account_name, account_picture) =
        account_identity(&channels).ok_or_else(|| {
            "Google signed you in, but this identity has no YouTube channel. If your channel is on a Brand Account, click Add Google account again and pick that Brand Account in Google's chooser. Otherwise create a channel on YouTube first.".to_string()
        })?;

    let refresh_enc = secure::protect_b64(&result.refresh_token)?;
    let secret_enc = secure::protect_b64(&client_secret)?;
    let channel_ids: HashSet<String> = channels.iter().map(|c| c.id.clone()).collect();
    let now = now_iso();

    let emptied = state.update(|store| {
        let emptied = dedupe_channels_for(store, &account_id, &account_label, &channel_ids);
        if let Some(existing) = store.accounts.iter_mut().find(|a| a.id == account_id) {
            existing.email = account_label.clone();
            existing.name = account_name.clone();
            existing.picture = account_picture.clone();
            existing.channels = channels.clone();
            existing.refresh_token_enc = refresh_enc.clone();
            existing.oauth_client_id = client_id.clone();
            existing.oauth_client_secret_enc = Some(secret_enc.clone());
            existing.oauth_project_id = project_id.clone();
        } else {
            store.accounts.push(Account {
                id: account_id.clone(),
                email: account_label.clone(),
                name: account_name.clone(),
                picture: account_picture.clone(),
                channels: channels.clone(),
                refresh_token_enc: refresh_enc.clone(),
                oauth_client_id: client_id.clone(),
                oauth_client_secret_enc: Some(secret_enc.clone()),
                oauth_project_id: project_id.clone(),
                connected_at: now.clone(),
            });
        }
        relabel_account_jobs(store, &account_id, &account_label);
        Ok(emptied)
    })?;

    {
        let mut tokens = state.token_cache.lock().unwrap_or_else(|e| e.into_inner());
        tokens.remove(&account_id);
        for id in &emptied {
            tokens.remove(id);
        }
    }
    state.libraries.lock().unwrap_or_else(|e| e.into_inner()).clear();
    state.notify.notify_one();
    publish(&app)
}

#[tauri::command]
pub async fn sync_account_channels(app: AppHandle, account_id: String) -> Result<StateView, String> {
    let state = app_state(&app);
    let account = {
        let store = state.snapshot();
        store
            .accounts
            .iter()
            .find(|a| a.id == account_id)
            .cloned()
            .ok_or_else(|| "That Google account is no longer connected.".to_string())?
    };
    let http = &state.http;
    let channels = youtube::with_auth(&state, &account_id, |token| async move {
        youtube::list_channels(http, &token).await
    })
    .await
    .map_err(|e| e.message())?;
    youtube::record_quota(&state, &account.oauth_client_id, COST_LIST);
    let Some((_primary_channel_id, account_label, account_name, account_picture)) =
        account_identity(&channels)
    else {
        return Err(format!(
            "Google returned no YouTube channels for {}. Existing channels were kept. If you manage a Brand Account, click Add Google account and pick that Brand Account in Google's chooser.",
            account.email
        ));
    };
    let channel_ids: HashSet<String> = channels.iter().map(|c| c.id.clone()).collect();
    let emptied = state.update(|store| {
        {
            let Some(current) = store.accounts.iter_mut().find(|a| a.id == account_id) else {
                return Err("That Google account is no longer connected.".to_string());
            };
            current.channels = channels.clone();
            current.email = account_label.clone();
            current.name = account_name.clone();
            current.picture = account_picture.clone();
        }
        let emptied = dedupe_channels_for(store, &account_id, &account_label, &channel_ids);
        relabel_account_jobs(store, &account_id, &account_label);
        Ok(emptied)
    })?;
    {
        let mut tokens = state.token_cache.lock().unwrap_or_else(|e| e.into_inner());
        for id in &emptied {
            tokens.remove(id);
        }
    }
    state.libraries.lock().unwrap_or_else(|e| e.into_inner()).clear();
    state.notify.notify_one();
    publish(&app)
}

#[tauri::command]
pub async fn disconnect_account(app: AppHandle, account_id: String) -> Result<StateView, String> {
    let state = app_state(&app);
    let (refresh_token, removed_channel_ids) = {
        let store = state.snapshot();
        let account = store
            .accounts
            .iter()
            .find(|a| a.id == account_id)
            .cloned()
            .ok_or_else(|| "That Google account is already disconnected.".to_string())?;
        (
            secure::unprotect_b64(&account.refresh_token_enc).ok(),
            account
                .channels
                .iter()
                .map(|c| c.id.clone())
                .collect::<Vec<_>>(),
        )
    };
    let mut uploading = Vec::new();
    state.update(|store| {
        store.accounts.retain(|a| a.id != account_id);
        uploading = cancel_jobs_where(
            store,
            |job| job.account_id == account_id,
            "Cancelled because the Google account was disconnected.",
        );
        Ok(())
    })?;
    flag_cancelled(&state, &uploading);
    state
        .token_cache
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&account_id);
    state
        .libraries
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .retain(|channel_id, _| !removed_channel_ids.contains(channel_id));
    if let Some(token) = refresh_token {
        oauth::revoke_token(&state.http, &token).await;
    }
    state.notify.notify_one();
    publish(&app)
}

#[tauri::command]
pub async fn disconnect_channel(app: AppHandle, channel_id: String) -> Result<StateView, String> {
    let state = app_state(&app);
    let (account_id, account_empty, refresh_token) = {
        let store = state.snapshot();
        let (account_id, _) = youtube::find_channel(&store, &channel_id)
            .ok_or_else(|| "That channel is already disconnected.".to_string())?;
        let account = store
            .accounts
            .iter()
            .find(|a| a.id == account_id)
            .cloned()
            .ok_or_else(|| "That channel's account is already disconnected.".to_string())?;
        let empty = account.channels.len() <= 1;
        let token = if empty {
            secure::unprotect_b64(&account.refresh_token_enc).ok()
        } else {
            None
        };
        (account_id, empty, token)
    };
    let mut uploading = Vec::new();
    state.update(|store| {
        if let Some(account) = store.accounts.iter_mut().find(|a| a.id == account_id) {
            account.channels.retain(|c| c.id != channel_id);
        }
        if account_empty {
            store.accounts.retain(|a| a.id != account_id);
        }
        uploading = cancel_jobs_where(
            store,
            |job| job.channel_id == channel_id,
            "Cancelled because the channel was disconnected.",
        );
        Ok(())
    })?;
    flag_cancelled(&state, &uploading);
    state
        .libraries
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&channel_id);
    if account_empty {
        state
            .token_cache
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&account_id);
    }
    if let Some(token) = refresh_token {
        oauth::revoke_token(&state.http, &token).await;
    }
    state.notify.notify_one();
    publish(&app)
}

// ---------------------------------------------------------------------------------------------
// Queue management
// ---------------------------------------------------------------------------------------------

#[tauri::command]
pub fn add_to_queue(
    app: AppHandle,
    channel_id: String,
    files: Vec<String>,
    metadata: UploadMetadata,
) -> Result<StateView, String> {
    if files.is_empty() {
        return Err("Choose at least one video file to upload.".to_string());
    }
    let state = app_state(&app);
    let (account, channel, _) = {
        let store = state.snapshot();
        channel_context(&store, &channel_id)?
    };
    let mut template = metadata;
    normalize_metadata(&mut template, true)?;

    let mut jobs = Vec::with_capacity(files.len());
    // Validate every file before changing the queue so a bad file can't leave a partial batch.
    for path in &files {
        let (file_name, size) = validate_video_file(path)?;
        let meta = finalize_job_metadata(&template, &file_stem(&file_name))?;
        let stamp = now_iso();
        jobs.push(Job {
            id: uuid::Uuid::new_v4().to_string(),
            channel_id: channel.id.clone(),
            channel_title: channel.title.clone(),
            account_id: account.id.clone(),
            account_email: account.email.clone(),
            file_path: path.clone(),
            file_name,
            file_size: size,
            metadata: meta,
            status: JobStatus::Queued,
            progress: 0.0,
            bytes_uploaded: 0,
            session_url: None,
            video_id: None,
            error: None,
            warnings: Vec::new(),
            created_at: stamp.clone(),
            updated_at: stamp,
            started_at: None,
            completed_at: None,
        });
    }
    state.update(|store| {
        store.queue.extend(jobs);
        Ok(())
    })?;
    state.notify.notify_one();
    publish(&app)
}

#[tauri::command]
pub fn update_job(app: AppHandle, job_id: String, metadata: UploadMetadata) -> Result<StateView, String> {
    let state = app_state(&app);
    let mut template = metadata;
    normalize_metadata(&mut template, true)?;
    state.update(|store| {
        let job = store
            .queue
            .iter_mut()
            .find(|j| j.id == job_id)
            .ok_or_else(|| "That upload is no longer in the active queue.".to_string())?;
        if job.status != JobStatus::Queued {
            return Err("This upload is already in progress. Cancel it before editing.".to_string());
        }
        job.metadata = finalize_job_metadata(&template, &file_stem(&job.file_name))?;
        job.updated_at = now_iso();
        Ok(())
    })?;
    publish(&app)
}

#[tauri::command]
pub fn remove_job(app: AppHandle, job_id: String) -> Result<StateView, String> {
    let state = app_state(&app);
    state.update(|store| {
        let index = store
            .queue
            .iter()
            .position(|j| j.id == job_id)
            .ok_or_else(|| "That upload is no longer in the queue.".to_string())?;
        if store.queue[index].status == JobStatus::Uploading {
            return Err("This upload is in progress. Cancel it instead of removing it.".to_string());
        }
        store.queue.remove(index);
        Ok(())
    })?;
    state.notify.notify_one();
    publish(&app)
}

#[tauri::command]
pub fn move_job(app: AppHandle, job_id: String, direction: String) -> Result<StateView, String> {
    let state = app_state(&app);
    state.update(|store| {
        let index = store
            .queue
            .iter()
            .position(|j| j.id == job_id)
            .ok_or_else(|| "That upload is no longer in the queue.".to_string())?;
        if store.queue[index].status != JobStatus::Queued {
            return Err("An upload in progress can't be reordered.".to_string());
        }
        let target = match direction.as_str() {
            "up" => {
                if index == 0 {
                    return Ok(());
                }
                index - 1
            }
            "down" => {
                if index + 1 >= store.queue.len() {
                    return Ok(());
                }
                index + 1
            }
            _ => return Err("Unknown move direction.".to_string()),
        };
        if store.queue[target].status != JobStatus::Queued {
            return Err("You can't move an upload ahead of the one currently uploading.".to_string());
        }
        store.queue.swap(index, target);
        Ok(())
    })?;
    state.notify.notify_one();
    publish(&app)
}

#[tauri::command]
pub fn cancel_job(app: AppHandle, job_id: String) -> Result<StateView, String> {
    let state = app_state(&app);
    let mut uploading = false;
    state.update(|store| {
        let Some(index) = store.queue.iter().position(|j| j.id == job_id) else {
            return Err("That upload is no longer in the active queue.".to_string());
        };
        if store.queue[index].status == JobStatus::Uploading {
            uploading = true;
            return Ok(());
        }
        let mut job = store.queue.remove(index);
        let stamp = now_iso();
        job.status = JobStatus::Cancelled;
        job.error = Some("Cancelled by you.".to_string());
        job.completed_at = Some(stamp.clone());
        job.updated_at = stamp;
        job.session_url = None;
        store.history.insert(0, job);
        store.history.truncate(MAX_HISTORY);
        Ok(())
    })?;
    if uploading {
        flag_cancelled(&state, &[job_id]);
    }
    state.notify.notify_one();
    publish(&app)
}

#[tauri::command]
pub fn retry_job(app: AppHandle, job_id: String) -> Result<StateView, String> {
    let state = app_state(&app);
    state.update(|store| {
        let previous = store
            .history
            .iter()
            .find(|j| j.id == job_id)
            .cloned()
            .ok_or_else(|| "That history entry no longer exists.".to_string())?;
        let mut job = previous;
        validate_video_file(&job.file_path)?;
        let (account_id, channel) = youtube::find_channel(store, &job.channel_id).ok_or_else(|| {
            "That channel is no longer connected. Disconnect its account on Channels, add it again, then add the video again."
                .to_string()
        })?;
        let account_email = store
            .accounts
            .iter()
            .find(|a| a.id == account_id)
            .map(|a| a.email.clone())
            .unwrap_or_default();
        let stamp = now_iso();
        job.id = uuid::Uuid::new_v4().to_string();
        job.account_id = account_id;
        job.account_email = account_email;
        job.channel_title = channel.title;
        job.status = JobStatus::Queued;
        job.progress = 0.0;
        job.bytes_uploaded = 0;
        job.session_url = None;
        job.video_id = None;
        job.error = None;
        job.warnings.clear();
        job.created_at = stamp.clone();
        job.updated_at = stamp;
        job.started_at = None;
        job.completed_at = None;
        store.queue.push(job);
        Ok(())
    })?;
    state.notify.notify_one();
    publish(&app)
}

#[tauri::command]
pub fn clear_history(app: AppHandle) -> Result<StateView, String> {
    let state = app_state(&app);
    state.update(|store| {
        store.history.clear();
        Ok(())
    })?;
    publish(&app)
}

// ---------------------------------------------------------------------------------------------
// Channel video library
// ---------------------------------------------------------------------------------------------

#[tauri::command]
pub async fn get_channel_videos(
    app: AppHandle,
    channel_id: String,
    refresh: bool,
) -> Result<LibraryView, String> {
    let state = app_state(&app);
    let (account, channel, client_id) = {
        let store = state.snapshot();
        channel_context(&store, &channel_id)?
    };
    let result = youtube::fetch_library(&state, &account.id, &channel, refresh, &client_id).await;
    let _ = crate::publish_state(&app);
    result.map_err(|e| e.message())
}

#[tauri::command]
pub async fn list_playlists(app: AppHandle, channel_id: String) -> Result<Vec<PlaylistOption>, String> {
    let state = app_state(&app);
    let (account, _channel, _) = {
        let store = state.snapshot();
        channel_context(&store, &channel_id)?
    };
    let result = youtube::list_playlists(&state, &account.id).await;
    let _ = crate::publish_state(&app);
    result.map_err(|e| e.message())
}

#[tauri::command]
pub async fn update_video(
    app: AppHandle,
    channel_id: String,
    video_id: String,
    metadata: UploadMetadata,
) -> Result<LibraryVideo, String> {
    let state = app_state(&app);
    let (account, _channel, client_id) = {
        let store = state.snapshot();
        channel_context(&store, &channel_id)?
    };
    let mut meta = metadata;
    normalize_metadata(&mut meta, false)?;
    let result = youtube::update_video(&state, &account.id, &channel_id, &video_id, &meta, &client_id).await;
    state.invalidate_library(&channel_id);
    let _ = crate::publish_state(&app);
    result.map_err(|e| e.message())
}

#[tauri::command]
pub async fn delete_video(app: AppHandle, channel_id: String, video_id: String) -> Result<StateView, String> {
    let state = app_state(&app);
    let (account, _channel, client_id) = {
        let store = state.snapshot();
        channel_context(&store, &channel_id)?
    };
    youtube::delete_video(&state, &account.id, &channel_id, &video_id, &client_id)
        .await
        .map_err(|e| e.message())?;
    state.invalidate_library(&channel_id);
    publish(&app)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn channel(id: &str, title: &str, handle: Option<&str>) -> Channel {
        Channel {
            id: id.to_string(),
            title: title.to_string(),
            handle: handle.map(str::to_string),
            thumbnail: Some(format!("https://example.test/{id}.png")),
            uploads_playlist: format!("UU{id}"),
            video_count: 1,
            subscriber_count: Some(2),
            view_count: Some(3),
        }
    }

    #[test]
    fn account_identity_prefers_the_channel_handle_as_its_label() {
        let channels = vec![channel("UC_atlas", "Atlas Archive", Some("@atlasarchive"))];
        let (id, label, name, picture) = account_identity(&channels).unwrap();
        assert_eq!(id, "UC_atlas");
        assert_eq!(label, "@atlasarchive");
        assert_eq!(name, "Atlas Archive");
        assert!(picture.unwrap().ends_with("UC_atlas.png"));
    }

    #[test]
    fn account_identity_falls_back_to_the_channel_title_without_a_handle() {
        let channels = vec![channel("UC_plain", "Plain Channel", None)];
        let (id, label, name, _) = account_identity(&channels).unwrap();
        assert_eq!(id, "UC_plain");
        assert_eq!(label, "Plain Channel");
        assert_eq!(name, "Plain Channel");
    }

    #[test]
    fn account_identity_is_none_when_google_returned_no_channels() {
        assert!(account_identity(&[]).is_none());
    }
}
