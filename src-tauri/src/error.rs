use serde_json::Value;

#[derive(Debug, Clone)]
pub enum ApiError {
    Unauthorized(String),
    QuotaExceeded(String),
    RateLimited(String),
    NotFound(String),
    BadRequest(String),
    Server(String),
    Network(String),
}

impl ApiError {
    pub fn message(&self) -> String {
        match self {
            ApiError::Unauthorized(m)
            | ApiError::QuotaExceeded(m)
            | ApiError::RateLimited(m)
            | ApiError::NotFound(m)
            | ApiError::BadRequest(m)
            | ApiError::Server(m)
            | ApiError::Network(m) => m.clone(),
        }
    }

    pub fn retryable(&self) -> bool {
        matches!(
            self,
            ApiError::RateLimited(_) | ApiError::Server(_) | ApiError::Network(_)
        )
    }
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message())
    }
}

impl From<reqwest::Error> for ApiError {
    fn from(err: reqwest::Error) -> Self {
        let message = if err.is_timeout() {
            "The request to Google timed out. Check your connection and try again.".to_string()
        } else if err.is_connect() {
            "Couldn't reach Google. Check your internet connection and try again.".to_string()
        } else {
            format!("Network error while talking to Google: {err}")
        };
        ApiError::Network(message)
    }
}

fn truncate(text: &str, max: usize) -> String {
    let cleaned = text.trim();
    if cleaned.chars().count() <= max {
        cleaned.to_string()
    } else {
        let mut out: String = cleaned.chars().take(max).collect();
        out.push('…');
        out
    }
}

/// Maps a non-successful YouTube Data API response to a typed error using Google's standard
/// `{ "error": { "code", "message", "errors": [{ "reason" }] } }` shape.
pub fn from_google(status: u16, body: &str) -> ApiError {
    let json: Option<Value> = serde_json::from_str(body).ok();
    let err_obj = json.as_ref().and_then(|v| v.get("error"));
    let message = err_obj
        .and_then(|e| e.get("message"))
        .and_then(Value::as_str)
        .map(|s| truncate(s, 500))
        .unwrap_or_else(|| format!("Google returned HTTP {status}."));
    let reason = err_obj
        .and_then(|e| e.get("errors"))
        .and_then(Value::as_array)
        .and_then(|arr| arr.first())
        .and_then(|e| e.get("reason"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let google_status = err_obj
        .and_then(|e| e.get("status"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();

    match status {
        401 => ApiError::Unauthorized(format!(
            "Google rejected the access token. Disconnect this account on Channels and add it again if this keeps happening. ({message})"
        )),
        403 => {
            let lower_msg = message.to_lowercase();
            if reason == "quotaExceeded"
                || reason == "dailyLimitExceeded"
                || google_status == "RESOURCE_EXHAUSTED"
                || lower_msg.contains("quota")
            {
                ApiError::QuotaExceeded(format!(
                    "YouTube API quota exceeded: {message} A new Google Cloud project allows 100 uploads per day plus 10,000 general quota units per day (captions cost 400 units each). Wait for the midnight Pacific-time reset, connect the channel through a different Google Cloud project, or request a quota extension from Google."
                ))
            } else if reason == "rateLimitExceeded"
                || reason == "userRateLimitExceeded"
                || lower_msg.contains("rate limit")
            {
                ApiError::RateLimited(format!("YouTube rate limit reached: {message}"))
            } else if reason == "uploadLimitExceeded" {
                ApiError::BadRequest(format!(
                    "This channel has reached its YouTube upload limit for now. Try again later. ({message})"
                ))
            } else {
                ApiError::BadRequest(format!("YouTube refused the request: {message}"))
            }
        }
        404 => ApiError::NotFound(format!("YouTube couldn't find that resource: {message}")),
        429 => ApiError::RateLimited(format!("Too many requests to YouTube: {message}")),
        400..=499 => ApiError::BadRequest(format!("YouTube rejected the request: {message}")),
        _ => ApiError::Server(format!("YouTube had a server problem (HTTP {status}): {message}")),
    }
}

/// Maps an OAuth token-endpoint failure to an actionable error.
pub fn token_error(status: u16, body: &str) -> ApiError {
    let json: Option<Value> = serde_json::from_str(body).ok();
    let code = json
        .as_ref()
        .and_then(|v| v.get("error"))
        .and_then(Value::as_str)
        .unwrap_or("");
    let description = json
        .as_ref()
        .and_then(|v| v.get("error_description"))
        .and_then(Value::as_str)
        .unwrap_or("");

    match code {
        "invalid_grant" => ApiError::Unauthorized(
            "Google no longer accepts this account's saved authorization (invalid_grant). It may have been revoked, expired, or the password changed. Disconnect the account on Channels, then click Add Google account and pick it again.".to_string(),
        ),
        "unauthorized_client" | "invalid_client" => ApiError::Unauthorized(
            "The OAuth client credentials saved for this account are no longer valid. Disconnect the account on Channels and add it again with the same Google Cloud project's client ID and secret.".to_string(),
        ),
        _ if status >= 500 => ApiError::Server(format!(
            "Google's sign-in service is temporarily unavailable (HTTP {status}). Try again in a moment."
        )),
        _ => ApiError::BadRequest(format!(
            "Google could not refresh the sign-in ({}): {}",
            if code.is_empty() { "unknown_error" } else { code },
            truncate(description, 300)
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quota_errors_are_classified() {
        let body = r#"{"error":{"code":403,"message":"The request cannot be completed because you have exceeded your quota.","errors":[{"reason":"quotaExceeded"}]}}"#;
        assert!(matches!(from_google(403, body), ApiError::QuotaExceeded(_)));
    }

    #[test]
    fn rate_and_server_errors_are_retryable() {
        let body = r#"{"error":{"code":403,"message":"Rate limit","errors":[{"reason":"userRateLimitExceeded"}]}}"#;
        let err = from_google(403, body);
        assert!(err.retryable());
        assert!(from_google(503, "oops").retryable());
        assert!(!from_google(400, r#"{"error":{"message":"Bad title"}}"#).retryable());
    }

    #[test]
    fn invalid_grant_explains_how_to_fix() {
        let err = token_error(400, r#"{"error":"invalid_grant","error_description":"Token has been expired or revoked."}"#);
        assert!(matches!(err, ApiError::Unauthorized(_)));
        assert!(err.message().contains("Add Google account"));
    }
}
