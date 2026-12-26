use std::collections::BTreeMap;
use std::path::Path;

use chrono::{DateTime, Duration, SecondsFormat, Utc};
use chrono_tz::America::Los_Angeles;
use serde::{Deserialize, Serialize};

pub const DEFAULT_COOLDOWN_SECS: u64 = 120;
pub const MIN_COOLDOWN_SECS: u64 = 120;
pub const MAX_COOLDOWN_SECS: u64 = 3600;
pub const DEFAULT_QUOTA_LIMIT: u64 = 10_000;
/// Since 2026 `videos.insert` is metered in its own daily bucket instead of the 10,000 general
/// units: default 100 uploads per project per day, 1 upload unit per call.
pub const DEFAULT_UPLOAD_LIMIT: u64 = 100;
pub const MAX_TITLE_CHARS: usize = 100;
pub const MAX_DESCRIPTION_CHARS: usize = 5000;
pub const MAX_TAGS_CHARS: usize = 500;
pub const MAX_HISTORY: usize = 120;

// YouTube Data API quota costs, per the current "Determine quota cost" table.
// `videos.insert` is counted in the separate upload bucket (COST_UPLOAD upload units per call),
// not in the 10,000 general units. Everything else below is general units.
pub const COST_UPLOAD: u64 = 1;
pub const COST_CAPTION: u64 = 400;
pub const COST_WRITE: u64 = 50;
pub const COST_LIST: u64 = 1;

fn default_true() -> bool {
    true
}

fn default_privacy() -> Privacy {
    Privacy::Private
}

fn default_category() -> String {
    "22".to_string()
}

fn default_license() -> String {
    "youtube".to_string()
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Privacy {
    #[default]
    Private,
    Unlisted,
    Public,
    Scheduled,
}

impl Privacy {
    /// The status YouTube expects in videos.insert / videos.update.
    pub fn api_status(self) -> &'static str {
        match self {
            Privacy::Private | Privacy::Scheduled => "private",
            Privacy::Unlisted => "unlisted",
            Privacy::Public => "public",
        }
    }
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum JobStatus {
    #[default]
    Queued,
    Uploading,
    Completed,
    Failed,
    Cancelled,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub oauth_client_id: String,
    /// DPAPI-protected OAuth client secret.
    pub oauth_client_secret_enc: Option<String>,
    pub oauth_project_id: Option<String>,
    pub cooldown_secs: u64,
    pub quota_limit: u64,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            oauth_client_id: String::new(),
            oauth_client_secret_enc: None,
            oauth_project_id: None,
            cooldown_secs: DEFAULT_COOLDOWN_SECS,
            quota_limit: DEFAULT_QUOTA_LIMIT,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Channel {
    pub id: String,
    pub title: String,
    pub handle: Option<String>,
    pub thumbnail: Option<String>,
    pub uploads_playlist: String,
    pub video_count: u64,
    pub subscriber_count: Option<u64>,
    pub view_count: Option<u64>,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Account {
    pub id: String,
    pub email: String,
    pub name: String,
    pub picture: Option<String>,
    pub channels: Vec<Channel>,
    /// DPAPI-protected Google refresh token.
    pub refresh_token_enc: String,
    pub oauth_client_id: String,
    /// DPAPI-protected OAuth client secret used when this account was connected.
    pub oauth_client_secret_enc: Option<String>,
    pub oauth_project_id: Option<String>,
    pub connected_at: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UploadMetadata {
    pub title: String,
    pub description: String,
    pub tags: Vec<String>,
    pub category_id: String,
    #[serde(default = "default_privacy")]
    pub privacy: Privacy,
    pub publish_at: Option<String>,
    pub made_for_kids: bool,
    #[serde(default = "default_license")]
    pub license: String,
    #[serde(default = "default_true")]
    pub embeddable: bool,
    #[serde(default = "default_true")]
    pub public_stats_viewable: bool,
    pub thumbnail_path: Option<String>,
    pub playlist_id: Option<String>,
    pub default_language: Option<String>,
    pub default_audio_language: Option<String>,
    pub caption_file: Option<String>,
    pub caption_language: Option<String>,
    pub caption_name: Option<String>,
}

impl Default for UploadMetadata {
    fn default() -> Self {
        Self {
            title: String::new(),
            description: String::new(),
            tags: Vec::new(),
            category_id: default_category(),
            privacy: Privacy::Private,
            publish_at: None,
            made_for_kids: false,
            license: default_license(),
            embeddable: true,
            public_stats_viewable: true,
            thumbnail_path: None,
            playlist_id: None,
            default_language: None,
            default_audio_language: None,
            caption_file: None,
            caption_language: None,
            caption_name: None,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Job {
    pub id: String,
    pub channel_id: String,
    pub channel_title: String,
    pub account_id: String,
    pub account_email: String,
    pub file_path: String,
    pub file_name: String,
    pub file_size: u64,
    pub metadata: UploadMetadata,
    pub status: JobStatus,
    /// 0..=100
    pub progress: f64,
    pub bytes_uploaded: u64,
    /// YouTube resumable upload session URL. Kept only while an upload is in flight.
    pub session_url: Option<String>,
    pub video_id: Option<String>,
    pub error: Option<String>,
    pub warnings: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
    pub started_at: Option<String>,
    pub completed_at: Option<String>,
}

impl Default for Job {
    fn default() -> Self {
        Self {
            id: String::new(),
            channel_id: String::new(),
            channel_title: String::new(),
            account_id: String::new(),
            account_email: String::new(),
            file_path: String::new(),
            file_name: String::new(),
            file_size: 0,
            metadata: UploadMetadata::default(),
            status: JobStatus::Queued,
            progress: 0.0,
            bytes_uploaded: 0,
            session_url: None,
            video_id: None,
            error: None,
            warnings: Vec::new(),
            created_at: String::new(),
            updated_at: String::new(),
            started_at: None,
            completed_at: None,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct QuotaUsage {
    pub date: String,
    /// General quota units spent today (reads, metadata writes, thumbnails, captions...).
    pub units: u64,
    /// `videos.insert` calls made today, counted in the upload bucket rather than in `units`.
    pub uploads: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Persisted {
    pub version: u32,
    pub settings: Settings,
    pub accounts: Vec<Account>,
    pub queue: Vec<Job>,
    /// Newest first.
    pub history: Vec<Job>,
    /// Keyed by OAuth client id (Google Cloud project).
    pub quota: BTreeMap<String, QuotaUsage>,
    pub cooldown_until: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsView {
    pub oauth_client_id: String,
    pub has_client_secret: bool,
    pub oauth_project_id: Option<String>,
    pub cooldown_secs: u64,
    pub quota_limit: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountView {
    pub id: String,
    pub email: String,
    pub name: String,
    pub picture: Option<String>,
    pub channels: Vec<Channel>,
    pub oauth_client_id: String,
    pub oauth_project_id: Option<String>,
    pub connected_at: String,
    pub quota_used: u64,
    pub quota_limit: u64,
    pub uploads_used: u64,
    pub upload_limit: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaView {
    pub client_id: String,
    pub project_id: Option<String>,
    pub units: u64,
    pub limit: u64,
    pub uploads: u64,
    pub upload_limit: u64,
    pub date: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StateView {
    pub app_version: String,
    pub data_dir: String,
    pub settings: SettingsView,
    pub accounts: Vec<AccountView>,
    pub queue: Vec<Job>,
    pub history: Vec<Job>,
    pub cooldown_until: Option<String>,
    pub quota: Vec<QuotaView>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedFile {
    pub path: String,
    pub name: String,
    pub size: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryVideo {
    pub id: String,
    pub channel_id: String,
    pub title: String,
    pub description: String,
    pub tags: Vec<String>,
    pub category_id: String,
    pub published_at: String,
    pub thumbnail: Option<String>,
    pub privacy_status: String,
    pub upload_status: String,
    pub made_for_kids: Option<bool>,
    pub license: Option<String>,
    pub embeddable: Option<bool>,
    pub public_stats_viewable: Option<bool>,
    pub publish_at: Option<String>,
    pub views: Option<u64>,
    pub likes: Option<u64>,
    pub comments: Option<u64>,
    pub duration: Option<String>,
    pub default_language: Option<String>,
    pub default_audio_language: Option<String>,
    pub live_broadcast_content: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryView {
    pub channel_id: String,
    pub videos: Vec<LibraryVideo>,
    pub fetched_at: String,
    pub truncated: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistOption {
    pub id: String,
    pub title: String,
    pub item_count: Option<u64>,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct OAuthClientFile {
    pub client_id: String,
    pub client_secret: String,
    pub project_id: Option<String>,
    pub client_type: String,
}

pub fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

/// YouTube API quota days roll over at midnight Pacific Time.
pub fn quota_date() -> String {
    Utc::now()
        .with_timezone(&Los_Angeles)
        .format("%Y-%m-%d")
        .to_string()
}

/// Returns today's entry for a project, resetting both buckets when the Pacific-time day rolls.
fn quota_entry_today<'a>(store: &'a mut Persisted, client_id: &str, today: &str) -> Option<&'a mut QuotaUsage> {
    if client_id.is_empty() {
        return None;
    }
    let entry = store
        .quota
        .entry(client_id.to_string())
        .or_insert_with(|| QuotaUsage {
            date: today.to_string(),
            units: 0,
            uploads: 0,
        });
    if entry.date != today {
        entry.date = today.to_string();
        entry.units = 0;
        entry.uploads = 0;
    }
    Some(entry)
}

pub fn quota_used_today(store: &Persisted, client_id: &str) -> u64 {
    let today = quota_date();
    store
        .quota
        .get(client_id)
        .filter(|usage| usage.date == today)
        .map(|usage| usage.units)
        .unwrap_or(0)
}

pub fn uploads_today(store: &Persisted, client_id: &str) -> u64 {
    let today = quota_date();
    store
        .quota
        .get(client_id)
        .filter(|usage| usage.date == today)
        .map(|usage| usage.uploads)
        .unwrap_or(0)
}

pub fn add_quota(store: &mut Persisted, client_id: &str, units: u64) {
    let today = quota_date();
    if let Some(entry) = quota_entry_today(store, client_id, &today) {
        entry.units = entry.units.saturating_add(units);
    }
}

/// Counts one `videos.insert` call in the upload bucket (never in the general units).
pub fn add_upload(store: &mut Persisted, client_id: &str) {
    let today = quota_date();
    if let Some(entry) = quota_entry_today(store, client_id, &today) {
        entry.uploads = entry.uploads.saturating_add(COST_UPLOAD);
    }
}

pub fn expand_title(template: &str, file_stem: &str) -> String {
    let raw = if template.trim().is_empty() {
        "{filename}"
    } else {
        template.trim()
    };
    let expanded = raw.replace("{filename}", file_stem);
    expanded.chars().take(MAX_TITLE_CHARS).collect()
}

fn trim_opt(value: &Option<String>) -> Option<String> {
    value
        .as_ref()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

fn valid_language_code(code: &str) -> bool {
    !code.is_empty()
        && code.len() <= 35
        && code
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn validate_upload_file(path: &str, kind: &str, allowed: &[&str], max_bytes: u64) -> Result<(), String> {
    let p = Path::new(path);
    let meta = std::fs::metadata(p)
        .map_err(|_| format!("The selected {kind} file could not be found: {path}"))?;
    if !meta.is_file() {
        return Err(format!("The selected {kind} path is not a file: {path}"));
    }
    if meta.len() == 0 {
        return Err(format!("The selected {kind} file is empty."));
    }
    if meta.len() > max_bytes {
        return Err(format!(
            "The selected {kind} file is too large ({} MB maximum).",
            max_bytes / (1024 * 1024)
        ));
    }
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if !allowed.contains(&ext.as_str()) {
        return Err(format!(
            "Unsupported {kind} file type '.{ext}'. Allowed: {}.",
            allowed.join(", ")
        ));
    }
    Ok(())
}

/// Validates and normalizes upload metadata in place. When `allow_template` is true the title
/// may contain `{filename}`; expansion and final title validation happen per file.
pub fn normalize_metadata(meta: &mut UploadMetadata, allow_template: bool) -> Result<(), String> {
    meta.title = meta.title.trim().to_string();
    if meta.title.is_empty() {
        if allow_template {
            meta.title = "{filename}".to_string();
        } else {
            return Err("Title can't be empty.".to_string());
        }
    }
    let check = if allow_template {
        meta.title.replace("{filename}", "video")
    } else {
        meta.title.clone()
    };
    if check.chars().count() > MAX_TITLE_CHARS {
        return Err(format!("Title must be {MAX_TITLE_CHARS} characters or fewer."));
    }
    if meta.title.contains('<') || meta.title.contains('>') {
        return Err("Title can't contain < or >.".to_string());
    }

    if meta.description.chars().count() > MAX_DESCRIPTION_CHARS {
        return Err(format!(
            "Description must be {MAX_DESCRIPTION_CHARS} characters or fewer."
        ));
    }
    if meta.description.contains('<') || meta.description.contains('>') {
        return Err("Description can't contain < or >.".to_string());
    }

    let mut seen = std::collections::HashSet::new();
    let mut tags = Vec::new();
    for tag in &meta.tags {
        let cleaned = tag.trim().trim_start_matches('#').trim().to_string();
        if cleaned.is_empty() {
            continue;
        }
        if cleaned.chars().count() > 100 {
            return Err("Each tag must be 100 characters or fewer.".to_string());
        }
        let key = cleaned.to_lowercase();
        if seen.insert(key) {
            tags.push(cleaned);
        }
    }
    let tag_chars: usize = tags.iter().map(|t| t.chars().count() + 3).sum();
    if tag_chars > MAX_TAGS_CHARS {
        return Err(format!(
            "Tags are too long ({tag_chars} characters including separators). YouTube allows about {MAX_TAGS_CHARS}."
        ));
    }
    meta.tags = tags;

    meta.category_id = meta.category_id.trim().to_string();
    if meta.category_id.is_empty() || !meta.category_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("Choose a valid YouTube category.".to_string());
    }

    if meta.license.trim() != "youtube" && meta.license.trim() != "creativeCommon" {
        return Err("License must be either 'youtube' or 'creativeCommon'.".to_string());
    }
    meta.license = meta.license.trim().to_string();

    match meta.privacy {
        Privacy::Scheduled => {
            let raw = meta
                .publish_at
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Pick a date and time for scheduled publishing.".to_string())?;
            let parsed = DateTime::parse_from_rfc3339(raw)
                .map_err(|_| "The scheduled publish time is not a valid date and time.".to_string())?
                .with_timezone(&Utc);
            if parsed <= Utc::now() + Duration::seconds(60) {
                return Err("Scheduled publish time must be at least a minute in the future.".to_string());
            }
            meta.publish_at = Some(parsed.to_rfc3339_opts(SecondsFormat::Secs, true));
        }
        _ => {
            meta.publish_at = None;
        }
    }

    meta.default_language = trim_opt(&meta.default_language);
    if let Some(code) = &meta.default_language {
        if !valid_language_code(code) {
            return Err("Language code should look like 'en' or 'pt-BR'.".to_string());
        }
    }
    meta.default_audio_language = trim_opt(&meta.default_audio_language);
    if let Some(code) = &meta.default_audio_language {
        if !valid_language_code(code) {
            return Err("Audio language code should look like 'en' or 'pt-BR'.".to_string());
        }
    }

    meta.playlist_id = trim_opt(&meta.playlist_id);
    if let Some(id) = &meta.playlist_id {
        if id.len() > 200 || id.chars().any(|c| c.is_whitespace()) {
            return Err("The playlist ID doesn't look valid.".to_string());
        }
    }

    meta.thumbnail_path = trim_opt(&meta.thumbnail_path);
    if let Some(path) = &meta.thumbnail_path {
        validate_upload_file(path, "thumbnail", &["jpg", "jpeg", "png"], 2 * 1024 * 1024)?;
    }

    meta.caption_file = trim_opt(&meta.caption_file);
    if let Some(path) = &meta.caption_file {
        validate_upload_file(path, "subtitle", &["srt", "vtt", "sbv"], 20 * 1024 * 1024)?;
        meta.caption_language = trim_opt(&meta.caption_language);
        match &meta.caption_language {
            Some(code) if valid_language_code(code) => {}
            Some(_) => return Err("Subtitle language should look like 'en' or 'pt-BR'.".to_string()),
            None => return Err("Add a language code (for example 'en') for the subtitle file.".to_string()),
        }
        meta.caption_name = trim_opt(&meta.caption_name).or_else(|| Some("Captions".to_string()));
    } else {
        meta.caption_language = None;
        meta.caption_name = None;
    }

    Ok(())
}

pub fn finalize_job_metadata(template: &UploadMetadata, file_stem: &str) -> Result<UploadMetadata, String> {
    let mut meta = template.clone();
    meta.title = expand_title(&template.title, file_stem);
    if meta.title.trim().is_empty() {
        return Err("Title can't be empty.".to_string());
    }
    normalize_metadata(&mut meta, false)?;
    Ok(meta)
}

pub fn build_state_view(store: &Persisted, data_dir: &Path) -> StateView {
    let limit = store.settings.quota_limit;
    let accounts = store
        .accounts
        .iter()
        .map(|a| AccountView {
            id: a.id.clone(),
            email: a.email.clone(),
            name: a.name.clone(),
            picture: a.picture.clone(),
            channels: a.channels.clone(),
            oauth_client_id: a.oauth_client_id.clone(),
            oauth_project_id: a.oauth_project_id.clone(),
            connected_at: a.connected_at.clone(),
            quota_used: quota_used_today(store, &a.oauth_client_id),
            quota_limit: limit,
            uploads_used: uploads_today(store, &a.oauth_client_id),
            upload_limit: DEFAULT_UPLOAD_LIMIT,
        })
        .collect();

    let mut project_by_client: std::collections::HashMap<&str, &str> = std::collections::HashMap::new();
    for a in &store.accounts {
        if let Some(project) = &a.oauth_project_id {
            project_by_client.entry(a.oauth_client_id.as_str()).or_insert(project.as_str());
        }
    }
    let quota = store
        .quota
        .iter()
        .map(|(client_id, usage)| QuotaView {
            client_id: client_id.clone(),
            project_id: project_by_client.get(client_id.as_str()).map(|s| s.to_string()),
            units: if usage.date == quota_date() { usage.units } else { 0 },
            limit,
            uploads: if usage.date == quota_date() { usage.uploads } else { 0 },
            upload_limit: DEFAULT_UPLOAD_LIMIT,
            date: quota_date(),
        })
        .collect();

    StateView {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        data_dir: data_dir.to_string_lossy().to_string(),
        settings: SettingsView {
            oauth_client_id: store.settings.oauth_client_id.clone(),
            has_client_secret: store.settings.oauth_client_secret_enc.is_some(),
            oauth_project_id: store.settings.oauth_project_id.clone(),
            cooldown_secs: store.settings.cooldown_secs,
            quota_limit: store.settings.quota_limit,
        },
        accounts,
        queue: store.queue.clone(),
        history: store.history.clone(),
        cooldown_until: store.cooldown_until.clone(),
        quota,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::DurationRound;

    fn base_meta() -> UploadMetadata {
        UploadMetadata {
            title: "My video".into(),
            description: "Hello".into(),
            tags: vec!["rust".into(), "#youtube".into(), "rust".into(), "  ".into()],
            ..Default::default()
        }
    }

    #[test]
    fn expand_title_replaces_placeholder_and_truncates() {
        assert_eq!(expand_title("{filename} — daily", "ep 01"), "ep 01 — daily");
        assert_eq!(expand_title("", "clip"), "clip");
        let long = "x".repeat(150);
        assert_eq!(expand_title(&long, "a").chars().count(), MAX_TITLE_CHARS);
    }

    #[test]
    fn metadata_normalization_dedupes_tags_and_requires_language_for_captions() {
        let mut meta = base_meta();
        normalize_metadata(&mut meta, false).unwrap();
        assert_eq!(meta.tags, vec!["rust", "youtube"]);

        let mut meta = base_meta();
        meta.caption_file = Some("missing.srt".into());
        assert!(normalize_metadata(&mut meta, false).is_err());
    }

    #[test]
    fn scheduled_metadata_requires_future_time() {
        let mut meta = base_meta();
        meta.privacy = Privacy::Scheduled;
        meta.publish_at = None;
        assert!(normalize_metadata(&mut meta, false).is_err());

        meta.publish_at = Some((Utc::now() - Duration::hours(1)).to_rfc3339());
        assert!(normalize_metadata(&mut meta, false).is_err());

        let future = Utc::now() + Duration::hours(2);
        let future = future.duration_trunc(chrono::Duration::seconds(1)).unwrap() + Duration::seconds(1);
        meta.publish_at = Some(future.to_rfc3339());
        normalize_metadata(&mut meta, false).unwrap();
        assert_eq!(meta.privacy.api_status(), "private");
        assert!(meta.publish_at.unwrap().ends_with('Z'));
    }

    #[test]
    fn rejected_characters_and_limits_are_enforced() {
        let mut meta = base_meta();
        meta.title = "bad <title>".into();
        assert!(normalize_metadata(&mut meta, false).is_err());

        let mut meta = base_meta();
        meta.description = "x".repeat(MAX_DESCRIPTION_CHARS + 1);
        assert!(normalize_metadata(&mut meta, false).is_err());

        let mut meta = base_meta();
        meta.tags = (0..200).map(|i| format!("tag{i}")).collect();
        assert!(normalize_metadata(&mut meta, false).is_err());
    }

    #[test]
    fn template_titles_are_expanded_per_file() {
        let mut template = base_meta();
        template.title = "{filename} | Episode".into();
        normalize_metadata(&mut template, true).unwrap();
        let final_meta = finalize_job_metadata(&template, "clip_01").unwrap();
        assert_eq!(final_meta.title, "clip_01 | Episode");
    }

    #[test]
    fn quota_rolls_over_by_date() {
        let mut store = Persisted::default();
        add_quota(&mut store, "client", 1600);
        assert_eq!(quota_used_today(&store, "client"), 1600);
        store.quota.get_mut("client").unwrap().date = "2000-01-01".into();
        assert_eq!(quota_used_today(&store, "client"), 0);
        add_quota(&mut store, "client", 50);
        assert_eq!(quota_used_today(&store, "client"), 50);
    }

    #[test]
    fn uploads_use_their_own_bucket_and_roll_over_with_general_units() {
        let mut store = Persisted::default();
        add_upload(&mut store, "client");
        add_upload(&mut store, "client");
        add_upload(&mut store, "client");
        assert_eq!(uploads_today(&store, "client"), 3);
        assert_eq!(quota_used_today(&store, "client"), 0, "uploads must not consume the 10,000 general units");
        add_quota(&mut store, "client", 400);
        assert_eq!(uploads_today(&store, "client"), 3);
        assert_eq!(quota_used_today(&store, "client"), 400);
        // A new Pacific-time day clears both buckets.
        store.quota.get_mut("client").unwrap().date = "2000-01-01".into();
        assert_eq!(uploads_today(&store, "client"), 0);
        add_quota(&mut store, "client", 1);
        assert_eq!(uploads_today(&store, "client"), 0);
        assert_eq!(quota_used_today(&store, "client"), 1);
    }
}
