use std::future::Future;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use chrono::{Duration as ChronoDuration, Utc};
use reqwest::header::{HeaderMap, LOCATION, RANGE};
use reqwest::Method;
use serde::de::DeserializeOwned;
use serde_json::{json, Value};

use crate::error::{from_google, ApiError};
use crate::model::{
    add_quota, now_iso, Channel, LibraryVideo, LibraryView, Persisted, PlaylistOption, Privacy,
    UploadMetadata, COST_CAPTION, COST_LIST, COST_UPLOAD, COST_WRITE,
};
use crate::oauth;
use crate::secure;
use crate::store::{AppState, CachedLibrary, CachedToken};

pub const API_BASE: &str = "https://www.googleapis.com/youtube/v3";
pub const UPLOAD_BASE: &str = "https://www.googleapis.com/upload/youtube/v3";

// ---------------------------------------------------------------------------------------------
// Token management
// ---------------------------------------------------------------------------------------------

/// Returns a valid access token for the account, refreshing and caching it when needed.
pub async fn access_token(state: &AppState, account_id: &str, force: bool) -> Result<String, ApiError> {
    if !force {
        let cached = state
            .token_cache
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(account_id)
            .cloned();
        if let Some(token) = cached {
            if token.expires_at > Utc::now() + ChronoDuration::seconds(30) {
                return Ok(token.access_token);
            }
        }
    }

    let account = {
        let store = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        store.accounts.iter().find(|a| a.id == account_id).cloned()
    };
    let account = account.ok_or_else(|| {
        ApiError::BadRequest("This channel's Google account is no longer connected.".to_string())
    })?;

    let refresh_token = secure::unprotect_b64(&account.refresh_token_enc).map_err(|e| {
        ApiError::Unauthorized(format!(
            "Couldn't read the saved sign-in for {}. {e} Disconnect this account on Channels and add it again.",
            account.email
        ))
    })?;
    let client_secret = account
        .oauth_client_secret_enc
        .as_deref()
        .map(secure::unprotect_b64)
        .transpose()
        .map_err(|e| {
            ApiError::Unauthorized(format!(
                "Couldn't read the saved OAuth client secret for {}. {e} Disconnect this account on Channels and add it again.",
                account.email
            ))
        })?;

    let refreshed = oauth::refresh_access_token(
        &state.http,
        &account.oauth_client_id,
        client_secret.as_deref(),
        &refresh_token,
    )
    .await?;

    if let Some(new_refresh) = refreshed.refresh_token.clone() {
        if let Ok(sealed) = secure::protect_b64(&new_refresh) {
            let _ = state.update(|store| {
                if let Some(acc) = store.accounts.iter_mut().find(|a| a.id == account_id) {
                    acc.refresh_token_enc = sealed;
                }
                Ok(())
            });
        }
    }

    let lifetime = refreshed.expires_in.unwrap_or(3600).clamp(120, 86_400);
    let expires_at = Utc::now() + ChronoDuration::seconds(lifetime - 60);
    state
        .token_cache
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(
            account_id.to_string(),
            CachedToken {
                access_token: refreshed.access_token.clone(),
                expires_at,
            },
        );
    Ok(refreshed.access_token)
}

/// Runs an authenticated API closure, refreshing the token once if Google answers 401.
pub async fn with_auth<T, F, Fut>(state: &AppState, account_id: &str, call: F) -> Result<T, ApiError>
where
    F: Fn(String) -> Fut,
    Fut: Future<Output = Result<T, ApiError>>,
{
    let token = access_token(state, account_id, false).await?;
    match call(token).await {
        Err(ApiError::Unauthorized(_)) => {
            let token = access_token(state, account_id, true).await?;
            call(token).await
        }
        other => other,
    }
}

pub fn account_client_id(store: &Persisted, account_id: &str) -> Option<String> {
    store
        .accounts
        .iter()
        .find(|a| a.id == account_id)
        .map(|a| a.oauth_client_id.clone())
}

pub fn find_channel(store: &Persisted, channel_id: &str) -> Option<(String, Channel)> {
    for account in &store.accounts {
        if let Some(channel) = account.channels.iter().find(|c| c.id == channel_id) {
            return Some((account.id.clone(), channel.clone()));
        }
    }
    None
}

pub fn record_quota(state: &AppState, client_id: &str, units: u64) {
    let result = state.update(|store| {
        add_quota(store, client_id, units);
        Ok(())
    });
    if let Err(error) = result {
        eprintln!("ChannelPilot: could not persist quota usage: {error}");
    }
}

/// Counts one `videos.insert` call in the separate daily upload bucket.
pub fn record_upload(state: &AppState, client_id: &str) {
    let result = state.update(|store| {
        crate::model::add_upload(store, client_id);
        Ok(())
    });
    if let Err(error) = result {
        eprintln!("ChannelPilot: could not persist upload usage: {error}");
    }
}

// ---------------------------------------------------------------------------------------------
// Generic JSON helpers
// ---------------------------------------------------------------------------------------------

async fn get_json<T: DeserializeOwned>(
    http: &reqwest::Client,
    token: &str,
    url: &str,
    query: &[(&str, &str)],
) -> Result<T, ApiError> {
    let response = http
        .get(url)
        .bearer_auth(token)
        .query(query)
        .timeout(Duration::from_secs(45))
        .send()
        .await?;
    let status = response.status().as_u16();
    let body = response.text().await?;
    if !(200..300).contains(&status) {
        return Err(from_google(status, &body));
    }
    serde_json::from_str(&body).map_err(|e| {
        ApiError::Server(format!(
            "Google returned a response ChannelPilot couldn't read: {e}"
        ))
    })
}

async fn send_json<T: DeserializeOwned>(
    http: &reqwest::Client,
    token: &str,
    method: Method,
    url: &str,
    body: &Value,
) -> Result<T, ApiError> {
    let response = http
        .request(method, url)
        .bearer_auth(token)
        .json(body)
        .timeout(Duration::from_secs(45))
        .send()
        .await?;
    let status = response.status().as_u16();
    let text = response.text().await?;
    if !(200..300).contains(&status) {
        return Err(from_google(status, &text));
    }
    serde_json::from_str(&text).map_err(|e| {
        ApiError::Server(format!(
            "Google returned a response ChannelPilot couldn't read: {e}"
        ))
    })
}

async fn delete_request(
    http: &reqwest::Client,
    token: &str,
    url: &str,
    query: &[(&str, &str)],
) -> Result<(), ApiError> {
    let response = http
        .delete(url)
        .bearer_auth(token)
        .query(query)
        .timeout(Duration::from_secs(45))
        .send()
        .await?;
    let status = response.status().as_u16();
    if (200..300).contains(&status) {
        return Ok(());
    }
    let text = response.text().await.unwrap_or_default();
    Err(from_google(status, &text))
}

fn parse_u64(value: &Value) -> Option<u64> {
    value
        .as_str()
        .and_then(|s| s.parse::<u64>().ok())
        .or_else(|| value.as_u64())
}

fn pick_thumbnail(thumbnails: &Value, keys: &[&str]) -> Option<String> {
    for key in keys {
        if let Some(url) = thumbnails.get(*key).and_then(|t| t.get("url")).and_then(Value::as_str) {
            if !url.is_empty() {
                return Some(url.to_string());
            }
        }
    }
    None
}

fn normalize_handle(raw: Option<&str>) -> Option<String> {
    let raw = raw?.trim().trim_end_matches('/');
    if raw.is_empty() {
        return None;
    }
    if raw.starts_with('@') {
        return Some(raw.to_string());
    }
    let candidate = raw
        .rsplit('/')
        .next()
        .unwrap_or(raw)
        .trim_start_matches('@');
    if candidate.is_empty() {
        None
    } else {
        Some(format!("@{candidate}"))
    }
}

// ---------------------------------------------------------------------------------------------
// Channels and playlists
// ---------------------------------------------------------------------------------------------

/// Upper bound on followed `nextPageToken` pages (50 channels each). Normal accounts need one page;
/// the cap only exists so a misbehaving response can never loop forever.
const MAX_CHANNEL_PAGES: usize = 40;

/// Lists every YouTube channel the authorized identity can manage. One OAuth sign-in authorizes a
/// single Google identity: either the personal account or one Brand Account picked in Google's
/// account chooser. Google pages the result, so follow `nextPageToken` until every channel is seen.
pub async fn list_channels(http: &reqwest::Client, token: &str) -> Result<Vec<Channel>, ApiError> {
    let mut channels = Vec::new();
    let mut seen_ids = std::collections::HashSet::new();
    let mut seen_tokens = std::collections::HashSet::new();
    let mut page_token: Option<String> = None;
    for _ in 0..MAX_CHANNEL_PAGES {
        let mut params: Vec<(&str, &str)> = vec![
            ("part", "snippet,contentDetails,statistics"),
            ("mine", "true"),
            ("maxResults", "50"),
        ];
        if let Some(page) = page_token.as_deref() {
            params.push(("pageToken", page));
        }
        let value: Value = get_json(http, token, &format!("{API_BASE}/channels"), &params).await?;
        for item in value.get("items").and_then(Value::as_array).into_iter().flatten() {
            let id = item.get("id").and_then(Value::as_str).unwrap_or("").to_string();
            if id.is_empty() || !seen_ids.insert(id.clone()) {
                continue;
            }
            let snippet = &item["snippet"];
            let stats = &item["statistics"];
            let uploads = item["contentDetails"]["relatedPlaylists"]["uploads"]
                .as_str()
                .unwrap_or("")
                .to_string();
            channels.push(Channel {
                id,
                title: snippet["title"].as_str().unwrap_or("Untitled channel").to_string(),
                handle: normalize_handle(snippet["customUrl"].as_str()),
                thumbnail: pick_thumbnail(&snippet["thumbnails"], &["high", "medium", "default"]),
                uploads_playlist: uploads,
                video_count: parse_u64(&stats["videoCount"]).unwrap_or(0),
                subscriber_count: parse_u64(&stats["subscriberCount"]),
                view_count: parse_u64(&stats["viewCount"]),
            });
        }
        match value.get("nextPageToken").and_then(Value::as_str) {
            Some(next) if !next.is_empty() => {
                // A repeated token would mean the same page forever; stop instead of spinning.
                if !seen_tokens.insert(next.to_string()) {
                    break;
                }
                page_token = Some(next.to_string());
            }
            _ => break,
        }
    }
    Ok(channels)
}

pub async fn list_playlists(state: &AppState, account_id: &str) -> Result<Vec<PlaylistOption>, ApiError> {
    let client_id = account_client_id(&state.snapshot(), account_id).unwrap_or_default();
    let http = &state.http;
    let result: Result<Vec<PlaylistOption>, ApiError> = with_auth(state, account_id, |token| async move {
        let value: Value = get_json(
            http,
            &token,
            &format!("{API_BASE}/playlists"),
            &[
                ("part", "snippet,contentDetails"),
                ("mine", "true"),
                ("maxResults", "50"),
            ],
        )
        .await?;
        let mut playlists = Vec::new();
        for item in value.get("items").and_then(Value::as_array).cloned().unwrap_or_default() {
            let id = item["id"].as_str().unwrap_or("").to_string();
            if id.is_empty() {
                continue;
            }
            playlists.push(PlaylistOption {
                id,
                title: item["snippet"]["title"].as_str().unwrap_or("Untitled playlist").to_string(),
                item_count: parse_u64(&item["contentDetails"]["itemCount"]),
            });
        }
        Ok(playlists)
    })
    .await;
    if result.is_ok() {
        record_quota(state, &client_id, COST_LIST);
    }
    result
}

// ---------------------------------------------------------------------------------------------
// Video metadata bodies
// ---------------------------------------------------------------------------------------------

fn apply_snippet(snippet: &mut serde_json::Map<String, Value>, meta: &UploadMetadata) {
    snippet.insert("title".into(), json!(meta.title));
    snippet.insert("description".into(), json!(meta.description));
    snippet.insert("categoryId".into(), json!(meta.category_id));
    if meta.tags.is_empty() {
        snippet.remove("tags");
    } else {
        snippet.insert("tags".into(), json!(meta.tags));
    }
    if let Some(code) = &meta.default_language {
        snippet.insert("defaultLanguage".into(), json!(code));
    }
    if let Some(code) = &meta.default_audio_language {
        snippet.insert("defaultAudioLanguage".into(), json!(code));
    }
}

fn apply_status(status: &mut serde_json::Map<String, Value>, meta: &UploadMetadata) {
    status.insert("privacyStatus".into(), json!(meta.privacy.api_status()));
    status.insert("selfDeclaredMadeForKids".into(), json!(meta.made_for_kids));
    status.insert("license".into(), json!(meta.license));
    status.insert("embeddable".into(), json!(meta.embeddable));
    status.insert("publicStatsViewable".into(), json!(meta.public_stats_viewable));
    if meta.privacy == Privacy::Scheduled {
        if let Some(publish_at) = &meta.publish_at {
            status.insert("publishAt".into(), json!(publish_at));
        }
    } else {
        status.remove("publishAt");
    }
}

/// Body for videos.insert. The upload session URL is created with this metadata.
pub fn build_video_body(meta: &UploadMetadata) -> Value {
    let mut snippet = serde_json::Map::new();
    apply_snippet(&mut snippet, meta);
    let mut status = serde_json::Map::new();
    apply_status(&mut status, meta);
    json!({
        "snippet": Value::Object(snippet),
        "status": Value::Object(status),
    })
}

/// Body for videos.update (snippet + status). `publishAt` is only sent for scheduled videos.
pub fn build_video_update_body(video_id: &str, meta: &UploadMetadata) -> Value {
    let mut body = build_video_body(meta);
    body["id"] = json!(video_id);
    body
}

fn mime_for_video(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .as_deref()
    {
        Some("mp4") | Some("m4v") => "video/mp4",
        Some("mov") => "video/quicktime",
        Some("avi") => "video/x-msvideo",
        Some("mkv") => "video/x-matroska",
        Some("webm") => "video/webm",
        Some("flv") => "video/x-flv",
        Some("wmv") => "video/x-ms-wmv",
        Some("mpg") | Some("mpeg") => "video/mpeg",
        Some("3gp") => "video/3gpp",
        Some("ts") => "video/mp2t",
        _ => "application/octet-stream",
    }
}

// ---------------------------------------------------------------------------------------------
// Channel library
// ---------------------------------------------------------------------------------------------

fn map_video(item: &Value, channel_id: &str) -> LibraryVideo {
    let snippet = &item["snippet"];
    let status = &item["status"];
    let stats = &item["statistics"];
    let details = &item["contentDetails"];
    let tags = snippet["tags"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let made_for_kids = status["madeForKids"].as_bool();
    LibraryVideo {
        id: item["id"].as_str().unwrap_or("").to_string(),
        channel_id: channel_id.to_string(),
        title: snippet["title"].as_str().unwrap_or("Untitled video").to_string(),
        description: snippet["description"].as_str().unwrap_or("").to_string(),
        tags,
        category_id: snippet["categoryId"].as_str().unwrap_or("22").to_string(),
        published_at: snippet["publishedAt"].as_str().unwrap_or("").to_string(),
        thumbnail: pick_thumbnail(
            &snippet["thumbnails"],
            &["maxres", "standard", "high", "medium", "default"],
        ),
        privacy_status: status["privacyStatus"].as_str().unwrap_or("private").to_string(),
        upload_status: status["uploadStatus"].as_str().unwrap_or("uploaded").to_string(),
        made_for_kids,
        license: status["license"].as_str().map(str::to_string),
        embeddable: status["embeddable"].as_bool(),
        public_stats_viewable: status["publicStatsViewable"].as_bool(),
        publish_at: status["publishAt"].as_str().map(str::to_string),
        views: parse_u64(&stats["viewCount"]),
        likes: parse_u64(&stats["likeCount"]),
        comments: parse_u64(&stats["commentCount"]),
        duration: details["duration"].as_str().map(str::to_string),
        default_language: snippet["defaultLanguage"].as_str().map(str::to_string),
        default_audio_language: snippet["defaultAudioLanguage"].as_str().map(str::to_string),
        live_broadcast_content: snippet["liveBroadcastContent"].as_str().map(str::to_string),
    }
}

async fn fetch_library_inner(
    http: &reqwest::Client,
    token: &str,
    channel: &Channel,
    client_id: &str,
    state: &AppState,
) -> Result<(Vec<LibraryVideo>, bool), ApiError> {
    if channel.uploads_playlist.is_empty() {
        return Ok((Vec::new(), false));
    }
    let mut ids: Vec<String> = Vec::new();
    let mut page_token: Option<String> = None;
    let mut truncated = false;
    let mut pages = 0;
    loop {
        pages += 1;
        let mut query: Vec<(&str, &str)> = vec![
            ("part", "snippet,contentDetails"),
            ("playlistId", channel.uploads_playlist.as_str()),
            ("maxResults", "50"),
        ];
        if let Some(token) = &page_token {
            query.push(("pageToken", token.as_str()));
        }
        let value: Value = get_json(
            http,
            token,
            &format!("{API_BASE}/playlistItems"),
            &query,
        )
        .await?;
        record_quota(state, client_id, COST_LIST);
        for item in value.get("items").and_then(Value::as_array).cloned().unwrap_or_default() {
            let id = item["contentDetails"]["videoId"]
                .as_str()
                .or_else(|| item["snippet"]["resourceId"]["videoId"].as_str())
                .unwrap_or("")
                .to_string();
            if !id.is_empty() {
                ids.push(id);
            }
        }
        page_token = value
            .get("nextPageToken")
            .and_then(Value::as_str)
            .map(str::to_string);
        if page_token.is_none() {
            break;
        }
        if pages >= 10 {
            truncated = true;
            break;
        }
    }
    if ids.is_empty() {
        return Ok((Vec::new(), false));
    }

    let mut by_id: std::collections::HashMap<String, LibraryVideo> = std::collections::HashMap::new();
    for chunk in ids.chunks(50) {
        let joined = chunk.join(",");
        let value: Value = get_json(
            http,
            token,
            &format!("{API_BASE}/videos"),
            &[
                ("part", "snippet,status,statistics,contentDetails"),
                ("id", joined.as_str()),
            ],
        )
        .await?;
        record_quota(state, client_id, COST_LIST);
        for item in value.get("items").and_then(Value::as_array).cloned().unwrap_or_default() {
            let video = map_video(&item, &channel.id);
            if !video.id.is_empty() {
                by_id.insert(video.id.clone(), video);
            }
        }
    }
    let mut videos = Vec::new();
    for id in ids {
        if let Some(video) = by_id.remove(&id) {
            videos.push(video);
        }
    }
    Ok((videos, truncated))
}

/// Lists the most recent uploads for a channel. Results are cached briefly in memory.
pub async fn fetch_library(
    state: &AppState,
    account_id: &str,
    channel: &Channel,
    force: bool,
    client_id: &str,
) -> Result<LibraryView, ApiError> {
    if !force {
        let cached = state
            .libraries
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(&channel.id)
            .cloned();
        if let Some(cached) = cached {
            if cached.fetched_at.elapsed() < Duration::from_secs(40) {
                return Ok(cached.view);
            }
        }
    }
    let http = &state.http;
    let (videos, truncated) = with_auth(state, account_id, |token| async move {
        fetch_library_inner(http, &token, channel, client_id, state).await
    })
    .await?;
    let view = LibraryView {
        channel_id: channel.id.clone(),
        videos,
        fetched_at: now_iso(),
        truncated,
    };
    state
        .libraries
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(
            channel.id.clone(),
            CachedLibrary {
                fetched_at: std::time::Instant::now(),
                view: view.clone(),
            },
        );
    Ok(view)
}

// ---------------------------------------------------------------------------------------------
// Library mutations
// ---------------------------------------------------------------------------------------------

async fn upload_thumbnail_raw(
    http: &reqwest::Client,
    token: &str,
    video_id: &str,
    bytes: Arc<Vec<u8>>,
    content_type: String,
) -> Result<(), ApiError> {
    let response = http
        .post(format!("{UPLOAD_BASE}/thumbnails/set"))
        .bearer_auth(token)
        .query(&[("videoId", video_id), ("uploadType", "media")])
        .header(reqwest::header::CONTENT_TYPE, content_type)
        .body((*bytes).clone())
        .timeout(Duration::from_secs(120))
        .send()
        .await?;
    let status = response.status().as_u16();
    let text = response.text().await.unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(from_google(status, &text));
    }
    Ok(())
}

pub async fn upload_thumbnail(
    state: &AppState,
    account_id: &str,
    video_id: &str,
    path: &str,
    client_id: &str,
) -> Result<(), ApiError> {
    let bytes = tokio::fs::read(path)
        .await
        .map_err(|e| ApiError::BadRequest(format!("Couldn't read the thumbnail file: {e}")))?;
    let extension = Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    let content_type = if extension == "png" { "image/png" } else { "image/jpeg" }.to_string();
    let bytes = Arc::new(bytes);
    let http = &state.http;
    let video_id = video_id.to_string();
    with_auth(state, account_id, |token| {
        let bytes = bytes.clone();
        let content_type = content_type.clone();
        let video_id = video_id.clone();
        async move { upload_thumbnail_raw(http, &token, &video_id, bytes, content_type).await }
    })
    .await?;
    record_quota(state, client_id, COST_WRITE);
    Ok(())
}

fn caption_multipart_body(boundary: &str, snippet_json: &str, caption_bytes: &[u8]) -> Vec<u8> {
    let mut body = Vec::with_capacity(caption_bytes.len() + snippet_json.len() + 512);
    body.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{snippet_json}\r\n--{boundary}\r\nContent-Type: application/octet-stream\r\n\r\n"
        )
        .as_bytes(),
    );
    body.extend_from_slice(caption_bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    body
}

async fn insert_caption_raw(
    http: &reqwest::Client,
    token: &str,
    body: Arc<Vec<u8>>,
    content_type: String,
) -> Result<Value, ApiError> {
    let response = http
        .post(format!("{UPLOAD_BASE}/captions"))
        .bearer_auth(token)
        .query(&[("part", "snippet"), ("uploadType", "multipart")])
        .header(reqwest::header::CONTENT_TYPE, content_type)
        .body((*body).clone())
        .timeout(Duration::from_secs(180))
        .send()
        .await?;
    let status = response.status().as_u16();
    let text = response.text().await.unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(from_google(status, &text));
    }
    serde_json::from_str(&text).map_err(|e| {
        ApiError::Server(format!(
            "Google returned a caption response ChannelPilot couldn't read: {e}"
        ))
    })
}

/// Uploads a subtitle track (.srt/.vtt/.sbv) for a video using the multipart upload endpoint.
pub async fn insert_caption(
    state: &AppState,
    account_id: &str,
    video_id: &str,
    path: &str,
    language: &str,
    name: &str,
    client_id: &str,
) -> Result<Value, ApiError> {
    let caption_bytes = tokio::fs::read(path)
        .await
        .map_err(|e| ApiError::BadRequest(format!("Couldn't read the subtitle file: {e}")))?;
    let snippet = json!({
        "snippet": {
            "videoId": video_id,
            "language": language,
            "name": name,
            "isDraft": false
        }
    });
    let boundary = format!("channelpilot_{}", uuid::Uuid::new_v4().simple());
    let body = Arc::new(caption_multipart_body(
        &boundary,
        &snippet.to_string(),
        &caption_bytes,
    ));
    let content_type = format!("multipart/related; boundary={boundary}");
    let http = &state.http;
    let result = with_auth(state, account_id, |token| {
        let body = body.clone();
        let content_type = content_type.clone();
        async move { insert_caption_raw(http, &token, body, content_type).await }
    })
    .await?;
    // captions.insert is one of the most expensive calls in the general quota bucket.
    record_quota(state, client_id, COST_CAPTION);
    Ok(result)
}

pub async fn insert_playlist_item(
    state: &AppState,
    account_id: &str,
    playlist_id: &str,
    video_id: &str,
    client_id: &str,
) -> Result<(), ApiError> {
    let body = json!({
        "snippet": {
            "playlistId": playlist_id,
            "resourceId": {
                "kind": "youtube#video",
                "videoId": video_id
            }
        }
    });
    let http = &state.http;
    let url = format!("{API_BASE}/playlistItems?part=snippet");
    let _: Value = with_auth(state, account_id, |token| {
        let body = body.clone();
        let url = url.clone();
        async move { send_json(http, &token, Method::POST, &url, &body).await }
    })
    .await?;
    record_quota(state, client_id, COST_WRITE);
    Ok(())
}

/// Updates title/description/tags/status (and optionally thumbnail and subtitles) of an existing
/// video. Returns the updated video as reported by YouTube.
pub async fn update_video(
    state: &AppState,
    account_id: &str,
    channel_id: &str,
    video_id: &str,
    meta: &UploadMetadata,
    client_id: &str,
) -> Result<LibraryVideo, ApiError> {
    let body = build_video_update_body(video_id, meta);
    let http = &state.http;
    let url = format!("{API_BASE}/videos?part=snippet,status");
    let value: Value = with_auth(state, account_id, |token| {
        let body = body.clone();
        let url = url.clone();
        async move { send_json(http, &token, Method::PUT, &url, &body).await }
    })
    .await?;
    record_quota(state, client_id, COST_WRITE);
    state.invalidate_library(channel_id);
    let video = map_video(&value, channel_id);

    if let Some(path) = &meta.thumbnail_path {
        upload_thumbnail(state, account_id, video_id, path, client_id).await?;
    }
    if let Some(path) = &meta.caption_file {
        insert_caption(
            state,
            account_id,
            video_id,
            path,
            meta.caption_language.as_deref().unwrap_or("en"),
            meta.caption_name.as_deref().unwrap_or("Captions"),
            client_id,
        )
        .await?;
    }
    Ok(video)
}

pub async fn delete_video(
    state: &AppState,
    account_id: &str,
    channel_id: &str,
    video_id: &str,
    client_id: &str,
) -> Result<(), ApiError> {
    let http = &state.http;
    let url = format!("{API_BASE}/videos");
    with_auth(state, account_id, |token| {
        let url = url.clone();
        async move { delete_request(http, &token, &url, &[("id", video_id)]).await }
    })
    .await?;
    record_quota(state, client_id, COST_WRITE);
    state.invalidate_library(channel_id);
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Resumable upload protocol
// ---------------------------------------------------------------------------------------------

fn is_google_upload_url(value: &str) -> bool {
    match url::Url::parse(value) {
        Ok(url) => {
            url.scheme() == "https"
                && url
                    .host_str()
                    .map(|h| h == "www.googleapis.com" || h.ends_with(".googleapis.com"))
                    .unwrap_or(false)
        }
        Err(_) => false,
    }
}

/// Opens a resumable upload session for a video and returns its session URL.
pub async fn start_upload_session(
    http: &reqwest::Client,
    token: &str,
    meta: &UploadMetadata,
    total_size: u64,
    mime: &str,
) -> Result<String, ApiError> {
    let response = http
        .post(format!("{UPLOAD_BASE}/videos"))
        .bearer_auth(token)
        .query(&[("uploadType", "resumable"), ("part", "snippet,status")])
        .header("X-Upload-Content-Length", total_size.to_string())
        .header("X-Upload-Content-Type", mime)
        .json(&build_video_body(meta))
        .timeout(Duration::from_secs(60))
        .send()
        .await?;
    let status = response.status().as_u16();
    let location = response
        .headers()
        .get(LOCATION)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let body = response.text().await.unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(from_google(status, &body));
    }
    match location {
        Some(url) if is_google_upload_url(&url) => Ok(url),
        _ => Err(ApiError::Server(
            "YouTube didn't return a valid upload session URL.".to_string(),
        )),
    }
}

fn next_offset_from_headers(headers: &HeaderMap) -> Option<u64> {
    let range = headers.get(RANGE)?.to_str().ok()?;
    let spec = range.trim().strip_prefix("bytes=")?;
    let end = spec.split('-').nth(1)?;
    end.trim().parse::<u64>().ok().map(|e| e.saturating_add(1))
}

fn video_id_from_body(body: &str) -> Result<String, ApiError> {
    let value: Value = serde_json::from_str(body).map_err(|e| {
        ApiError::Server(format!(
            "YouTube finished the upload but its response couldn't be read: {e}"
        ))
    })?;
    value
        .get("id")
        .and_then(Value::as_str)
        .filter(|id| !id.is_empty())
        .map(str::to_string)
        .ok_or_else(|| {
            ApiError::Server("YouTube finished the upload but didn't return a video ID.".to_string())
        })
}

#[derive(Debug)]
pub enum UploadQuery {
    Incomplete { next_offset: Option<u64> },
    Complete { video_id: String },
    /// The resumable session expired or no longer exists; start a new one.
    Restart,
}

/// Asks YouTube how many bytes of a resumable upload it has stored.
pub async fn query_upload_status(
    http: &reqwest::Client,
    token: &str,
    session_url: &str,
    total_size: u64,
) -> Result<UploadQuery, ApiError> {
    if !is_google_upload_url(session_url) {
        return Ok(UploadQuery::Restart);
    }
    let response = http
        .put(session_url)
        .bearer_auth(token)
        .header("Content-Length", "0")
        .header("Content-Range", format!("bytes */{total_size}"))
        .timeout(Duration::from_secs(60))
        .send()
        .await?;
    let status = response.status().as_u16();
    let headers = response.headers().clone();
    let body = response.text().await.unwrap_or_default();
    match status {
        308 => Ok(UploadQuery::Incomplete {
            next_offset: next_offset_from_headers(&headers),
        }),
        200 | 201 => Ok(UploadQuery::Complete {
            video_id: video_id_from_body(&body)?,
        }),
        404 | 410 => Ok(UploadQuery::Restart),
        _ => Err(from_google(status, &body)),
    }
}

#[derive(Debug)]
pub enum ChunkOutcome {
    Incomplete { next_offset: Option<u64> },
    Complete { video_id: String },
}

/// Sends one chunk. `Content-Range` is `bytes {start}-{end}/{total}`; a 308 answer means more
/// bytes are needed, while 200/201 means YouTube has created the video.
pub async fn put_upload_chunk(
    http: &reqwest::Client,
    token: &str,
    session_url: &str,
    chunk: Vec<u8>,
    start: u64,
    total_size: u64,
) -> Result<ChunkOutcome, ApiError> {
    if !is_google_upload_url(session_url) {
        return Err(ApiError::NotFound("Upload session URL was not recognized.".to_string()));
    }
    let end = start + chunk.len() as u64 - 1;
    let response = http
        .put(session_url)
        .bearer_auth(token)
        .header("Content-Range", format!("bytes {start}-{end}/{total_size}"))
        .header(reqwest::header::CONTENT_TYPE, "application/octet-stream")
        .body(chunk)
        .timeout(Duration::from_secs(600))
        .send()
        .await?;
    let status = response.status().as_u16();
    let headers = response.headers().clone();
    let body = response.text().await.unwrap_or_default();
    match status {
        308 => Ok(ChunkOutcome::Incomplete {
            next_offset: next_offset_from_headers(&headers),
        }),
        200 | 201 => Ok(ChunkOutcome::Complete {
            video_id: video_id_from_body(&body)?,
        }),
        404 | 410 => Err(ApiError::NotFound("The YouTube upload session expired.".to_string())),
        _ => Err(from_google(status, &body)),
    }
}

/// Used by the queue worker when it starts a fresh resumable upload session.
pub async fn begin_upload(
    state: &AppState,
    account_id: &str,
    meta: &UploadMetadata,
    file_path: &str,
    total_size: u64,
) -> Result<String, ApiError> {
    let http = &state.http;
    let mime = mime_for_video(Path::new(file_path)).to_string();
    let meta = meta.clone();
    with_auth(state, account_id, |token| {
        let meta = meta.clone();
        let mime = mime.clone();
        async move {
            start_upload_session(http, &token, &meta, total_size, &mime).await
        }
    })
    .await
}

#[allow(dead_code)]
pub const UPLOAD_QUOTA_COST: u64 = COST_UPLOAD;

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_meta() -> UploadMetadata {
        UploadMetadata {
            title: "Launch trailer".into(),
            description: "Day one".into(),
            tags: vec!["launch".into(), "trailer".into()],
            category_id: "22".into(),
            privacy: Privacy::Scheduled,
            publish_at: Some("2030-01-02T03:04:05Z".into()),
            made_for_kids: false,
            license: "youtube".into(),
            embeddable: true,
            public_stats_viewable: true,
            default_language: Some("en".into()),
            ..Default::default()
        }
    }

    #[test]
    fn upload_body_matches_youtube_shape() {
        let body = build_video_body(&sample_meta());
        assert_eq!(body["snippet"]["title"], "Launch trailer");
        assert_eq!(body["snippet"]["tags"][0], "launch");
        assert_eq!(body["snippet"]["defaultLanguage"], "en");
        assert_eq!(body["status"]["privacyStatus"], "private");
        assert_eq!(body["status"]["publishAt"], "2030-01-02T03:04:05Z");
        assert_eq!(body["status"]["selfDeclaredMadeForKids"], false);
        assert_eq!(body["status"]["license"], "youtube");
        assert!(body.get("id").is_none());
    }

    #[test]
    fn update_body_has_id_and_omits_publish_at_when_not_scheduled() {
        let mut meta = sample_meta();
        meta.privacy = Privacy::Public;
        meta.publish_at = None;
        let body = build_video_update_body("abc123", &meta);
        assert_eq!(body["id"], "abc123");
        assert_eq!(body["status"]["privacyStatus"], "public");
        assert!(body["status"].get("publishAt").is_none());
    }

    #[test]
    fn empty_tags_and_languages_are_omitted() {
        let mut meta = sample_meta();
        meta.tags.clear();
        meta.default_language = None;
        meta.default_audio_language = None;
        let body = build_video_body(&meta);
        assert!(body["snippet"].get("tags").is_none());
        assert!(body["snippet"].get("defaultLanguage").is_none());
    }

    #[test]
    fn caption_multipart_has_json_and_media_parts() {
        let body = caption_multipart_body("BOUND", r#"{"snippet":{"language":"en"}}"#, b"1\n00:00:00,000 --> 00:00:01,000\nHi\n");
        let text = String::from_utf8_lossy(&body);
        assert!(text.starts_with("--BOUND\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{"));
        assert!(text.contains("\r\n--BOUND\r\nContent-Type: application/octet-stream\r\n\r\n1\n00:00:00,000"));
        assert!(text.ends_with("\r\n--BOUND--\r\n"));
    }

    #[test]
    fn range_parsing_returns_next_byte_offset() {
        let mut headers = HeaderMap::new();
        headers.insert(RANGE, "bytes=0-1048575".parse().unwrap());
        assert_eq!(next_offset_from_headers(&headers), Some(1_048_576));
        headers.remove(RANGE);
        assert_eq!(next_offset_from_headers(&headers), None);
    }

    #[test]
    fn upload_urls_must_be_https_googleapis() {
        assert!(is_google_upload_url("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=x"));
        assert!(!is_google_upload_url("http://www.googleapis.com/upload/youtube/v3/videos"));
        assert!(!is_google_upload_url("https://evil.example/upload"));
        assert!(!is_google_upload_url("https://www.googleapis.com.evil.example/upload"));
    }

    #[test]
    fn maps_video_json_to_library_video() {
        let item = json!({
            "id": "vid1",
            "snippet": {
                "title": "Hello", "description": "Desc", "tags": ["a", "b"], "categoryId": "22",
                "publishedAt": "2026-01-01T00:00:00Z",
                "thumbnails": { "high": { "url": "https://i.ytimg.com/x.jpg" } }
            },
            "status": { "privacyStatus": "public", "uploadStatus": "processed", "madeForKids": false },
            "statistics": { "viewCount": "120", "likeCount": "7" },
            "contentDetails": { "duration": "PT1M5S" }
        });
        let video = map_video(&item, "chan1");
        assert_eq!(video.id, "vid1");
        assert_eq!(video.views, Some(120));
        assert_eq!(video.duration.as_deref(), Some("PT1M5S"));
        assert_eq!(video.thumbnail.as_deref(), Some("https://i.ytimg.com/x.jpg"));
        assert_eq!(video.channel_id, "chan1");
    }
}
