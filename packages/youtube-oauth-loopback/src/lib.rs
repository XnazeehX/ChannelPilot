//! Loopback OAuth 2.0 + PKCE helper for installed/desktop applications, with Google and YouTube
//! defaults.
//!
//! The flow binds an ephemeral port on `127.0.0.1`, sends the user to the authorization endpoint
//! with PKCE (S256) and a random `state`, serves the redirect on the local listener, then exchanges
//! the authorization code for tokens. Refresh and best-effort revocation are included.
//!
//! ```no_run
//! use youtube_oauth_loopback::{run_loopback_flow, LoopbackConfig, YOUTUBE_FORCE_SSL_SCOPE};
//!
//! # async fn example() -> Result<(), youtube_oauth_loopback::OAuthError> {
//! let http = reqwest::Client::new();
//! let config = LoopbackConfig::new("your-client-id.apps.googleusercontent.com", &[YOUTUBE_FORCE_SSL_SCOPE]);
//! let tokens = run_loopback_flow(&http, &config).await?;
//! println!("got access token: {}", tokens.access_token);
//! # Ok(())
//! # }
//! ```

use std::collections::HashMap;
use std::fmt;
use std::time::Duration;

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::timeout;
use url::Url;

pub const GOOGLE_AUTH_ENDPOINT: &str = "https://accounts.google.com/o/oauth2/v2/auth";
pub const GOOGLE_TOKEN_ENDPOINT: &str = "https://oauth2.googleapis.com/token";
pub const GOOGLE_REVOKE_ENDPOINT: &str = "https://oauth2.googleapis.com/revoke";

/// The only scope ChannelPilot requests. Requesting `openid`, `email` or `profile` alongside a
/// YouTube scope makes Google refuse Brand Account selection, so keep it YouTube-only.
pub const YOUTUBE_FORCE_SSL_SCOPE: &str = "https://www.googleapis.com/auth/youtube.force-ssl";

pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(300);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OAuthError {
    /// The local loopback listener could not bind, accept, or lost its address.
    Listener(String),
    /// The authorization URL could not be opened in a browser.
    Browser(String),
    /// The `state` parameter in the callback did not match the one we sent.
    Security(String),
    /// The user cancelled or the provider refused the authorization.
    Denied(String),
    /// No usable callback arrived before the timeout.
    Timeout(Duration),
    /// The authorization code or refresh token was expired, already used, or revoked.
    InvalidGrant(String),
    /// Any other non-success response from the token endpoint.
    Token { status: u16, message: String },
    /// A token response could not be parsed or was missing required fields.
    Parse(String),
}

impl fmt::Display for OAuthError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            OAuthError::Listener(m) => write!(f, "local sign-in listener failed: {m}"),
            OAuthError::Browser(m) => write!(f, "couldn't open the web browser: {m}"),
            OAuthError::Security(m) => write!(f, "sign-in response failed its security check: {m}"),
            OAuthError::Denied(m) => write!(f, "sign-in was cancelled or refused: {m}"),
            OAuthError::Timeout(d) => write!(f, "sign-in timed out after {d:?}"),
            OAuthError::InvalidGrant(m) => write!(f, "sign-in expired or was already used: {m}"),
            OAuthError::Token { status, message } => {
                write!(f, "token endpoint returned HTTP {status}: {message}")
            }
            OAuthError::Parse(m) => write!(f, "token response wasn't understood: {m}"),
        }
    }
}

impl std::error::Error for OAuthError {}

/// Google's token response (snake_case).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OAuthTokens {
    pub access_token: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refresh_token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_in: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scope: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub token_type: Option<String>,
}

/// Settings for the loopback flow. Use [`LoopbackConfig::new`] for Google defaults.
#[derive(Debug, Clone)]
pub struct LoopbackConfig<'a> {
    pub client_id: &'a str,
    /// Installed (desktop) Google clients include a secret; it is optional for public clients.
    pub client_secret: Option<&'a str>,
    pub scopes: &'a [&'a str],
    /// Ask the provider to show the account chooser and re-consent (`prompt=select_account consent`).
    pub prompt_consent: bool,
    pub timeout: Duration,
}

impl<'a> LoopbackConfig<'a> {
    pub fn new(client_id: &'a str, scopes: &'a [&'a str]) -> Self {
        Self {
            client_id,
            client_secret: None,
            scopes,
            prompt_consent: true,
            timeout: DEFAULT_TIMEOUT,
        }
    }

    pub fn with_client_secret(mut self, secret: &'a str) -> Self {
        self.client_secret = Some(secret);
        self
    }

    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.timeout = timeout;
        self
    }
}

/// URL-safe random token, `bytes` of entropy, unpadded base64.
pub fn random_url_token(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    rand::thread_rng().fill_bytes(&mut buf);
    URL_SAFE_NO_PAD.encode(buf)
}

/// S256 PKCE challenge for a verifier.
pub fn pkce_challenge(verifier: &str) -> String {
    let digest = Sha256::digest(verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(digest)
}

/// Builds the authorization URL with PKCE (S256), `access_type=offline`, and the configured scopes.
pub fn authorize_url(
    config: &LoopbackConfig<'_>,
    redirect_uri: &str,
    state: &str,
    code_challenge: &str,
) -> Result<Url, OAuthError> {
    let mut url = Url::parse(GOOGLE_AUTH_ENDPOINT).map_err(|e| OAuthError::Parse(e.to_string()))?;
    let prompt = if config.prompt_consent {
        "select_account consent"
    } else {
        "select_account"
    };
    url.query_pairs_mut()
        .append_pair("client_id", config.client_id)
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", &config.scopes.join(" "))
        .append_pair("access_type", "offline")
        .append_pair("prompt", prompt)
        .append_pair("state", state)
        .append_pair("code_challenge", code_challenge)
        .append_pair("code_challenge_method", "S256");
    Ok(url)
}

fn html_escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn result_page(title: &str, message: &str, ok: bool) -> String {
    let accent = if ok { "#5eead4" } else { "#ff6b5e" };
    format!(
        r#"<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title>
<style>
  body{{margin:0;min-height:100vh;display:grid;place-items:center;background:#090b10;color:#f5f1e8;font-family:'Segoe UI',system-ui,sans-serif}}
  .card{{max-width:520px;margin:24px;padding:36px;border:1px solid #242a38;border-radius:20px;background:#11151f;box-shadow:0 24px 80px rgba(0,0,0,.45)}}
  .dot{{display:inline-flex;align-items:center;gap:8px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:{accent};font-weight:700}}
  .dot:before{{content:'';width:8px;height:8px;border-radius:50%;background:{accent}}}
  h1{{margin:16px 0 10px;font-size:28px;letter-spacing:-.02em}}
  p{{margin:0;color:#a7afbf;line-height:1.6}}
</style></head>
<body><main class="card"><span class="dot">OAuth</span><h1>{title}</h1><p>{message}</p></main></body></html>"#,
        title = html_escape(title),
        message = html_escape(message),
        accent = accent,
    )
}

async fn respond(socket: &mut TcpStream, status: &str, html: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{html}",
        html.len()
    );
    let _ = socket.write_all(response.as_bytes()).await;
    let _ = socket.shutdown().await;
}

/// Waits on an already-bound loopback listener for the first valid `/oauth2callback?code=...`
/// redirect matching `expected_state`, answers it with a small HTML page, and returns the code.
///
/// Exposed separately from [`run_loopback_flow`] so callers can control how the authorization URL
/// is delivered and so the listener can be tested without a browser.
pub async fn wait_for_callback(
    listener: TcpListener,
    expected_state: &str,
    max_wait: Duration,
) -> Result<String, OAuthError> {
    let wait = async {
        loop {
            let (mut socket, _) = listener
                .accept()
                .await
                .map_err(|e| OAuthError::Listener(format!("listener stopped: {e}")))?;
            let mut buf = vec![0u8; 16 * 1024];
            let read = match timeout(Duration::from_secs(5), socket.read(&mut buf)).await {
                Ok(Ok(n)) if n > 0 => n,
                _ => continue,
            };
            let request = String::from_utf8_lossy(&buf[..read]);
            let target = request
                .lines()
                .next()
                .and_then(|line| line.split_whitespace().nth(1))
                .unwrap_or("/");
            let url = match Url::parse(&format!("http://127.0.0.1{target}")) {
                Ok(u) => u,
                Err(_) => {
                    let page = result_page("Bad request", "That sign-in response wasn't understood.", false);
                    respond(&mut socket, "400 Bad Request", &page).await;
                    continue;
                }
            };
            if url.path() != "/oauth2callback" {
                let page = result_page("Not found", "This is not the sign-in callback.", false);
                respond(&mut socket, "404 Not Found", &page).await;
                continue;
            }
            let params: HashMap<String, String> = url.query_pairs().into_owned().collect();
            if params.get("state").map(String::as_str) != Some(expected_state) {
                let page = result_page("Sign-in rejected", "The security state didn't match. Please start again.", false);
                respond(&mut socket, "400 Bad Request", &page).await;
                return Err(OAuthError::Security("state parameter did not match".to_string()));
            }
            if let Some(error) = params.get("error") {
                let description = params
                    .get("error_description")
                    .cloned()
                    .unwrap_or_else(|| error.clone());
                let page = result_page(
                    "Sign-in was not completed",
                    &format!("The provider said: {description} You can close this tab."),
                    false,
                );
                respond(&mut socket, "200 OK", &page).await;
                return Err(OAuthError::Denied(description));
            }
            if let Some(code) = params.get("code") {
                let page = result_page("Sign-in complete", "Sign-in is complete. Close this tab and return to the app.", true);
                respond(&mut socket, "200 OK", &page).await;
                return Ok(code.clone());
            }
            let page = result_page("Sign-in failed", "The provider didn't return an authorization code. Close this tab and try again.", false);
            respond(&mut socket, "400 Bad Request", &page).await;
            return Err(OAuthError::Parse("callback contained no authorization code".to_string()));
        }
    };

    timeout(max_wait, wait)
        .await
        .map_err(|_| OAuthError::Timeout(max_wait))?
}

fn token_error(status: u16, body: &str) -> OAuthError {
    #[derive(Deserialize)]
    struct ErrorBody {
        error: Option<String>,
        error_description: Option<String>,
    }
    let parsed: Option<ErrorBody> = serde_json::from_str(body).ok();
    let code = parsed.as_ref().and_then(|e| e.error.clone()).unwrap_or_default();
    let description = parsed
        .as_ref()
        .and_then(|e| e.error_description.clone())
        .unwrap_or_else(|| body.chars().take(300).collect());
    if code == "invalid_grant" {
        OAuthError::InvalidGrant(description)
    } else {
        OAuthError::Token {
            status,
            message: if code.is_empty() {
                description
            } else {
                format!("{code}: {description}")
            },
        }
    }
}

/// Exchanges an authorization code (with its PKCE verifier) for tokens.
pub async fn exchange_code(
    http: &reqwest::Client,
    client_id: &str,
    client_secret: Option<&str>,
    code: &str,
    redirect_uri: &str,
    code_verifier: &str,
) -> Result<OAuthTokens, OAuthError> {
    let mut form: Vec<(&str, &str)> = vec![
        ("code", code),
        ("client_id", client_id),
        ("redirect_uri", redirect_uri),
        ("grant_type", "authorization_code"),
        ("code_verifier", code_verifier),
    ];
    if let Some(secret) = client_secret {
        if !secret.is_empty() {
            form.push(("client_secret", secret));
        }
    }
    let response = http
        .post(GOOGLE_TOKEN_ENDPOINT)
        .form(&form)
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(|e| OAuthError::Token {
            status: 0,
            message: e.to_string(),
        })?;
    let status = response.status().as_u16();
    let body = response.text().await.map_err(|e| OAuthError::Parse(e.to_string()))?;
    if !(200..300).contains(&status) {
        return Err(token_error(status, &body));
    }
    let tokens: OAuthTokens = serde_json::from_str(&body).map_err(|e| OAuthError::Parse(e.to_string()))?;
    if tokens.access_token.is_empty() {
        return Err(OAuthError::Parse("token response had an empty access_token".to_string()));
    }
    Ok(tokens)
}

/// Exchanges a stored refresh token for a fresh access token.
pub async fn refresh_access_token(
    http: &reqwest::Client,
    client_id: &str,
    client_secret: Option<&str>,
    refresh_token: &str,
) -> Result<OAuthTokens, OAuthError> {
    let mut form: Vec<(&str, &str)> = vec![
        ("client_id", client_id),
        ("refresh_token", refresh_token),
        ("grant_type", "refresh_token"),
    ];
    if let Some(secret) = client_secret {
        if !secret.is_empty() {
            form.push(("client_secret", secret));
        }
    }
    let response = http
        .post(GOOGLE_TOKEN_ENDPOINT)
        .form(&form)
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(|e| OAuthError::Token {
            status: 0,
            message: e.to_string(),
        })?;
    let status = response.status().as_u16();
    let body = response.text().await.map_err(|e| OAuthError::Parse(e.to_string()))?;
    if !(200..300).contains(&status) {
        return Err(token_error(status, &body));
    }
    let tokens: OAuthTokens = serde_json::from_str(&body).map_err(|e| OAuthError::Parse(e.to_string()))?;
    if tokens.access_token.is_empty() {
        return Err(OAuthError::Parse("refresh response had an empty access_token".to_string()));
    }
    Ok(tokens)
}

/// Best-effort revocation so the provider drops the grant as well.
pub async fn revoke_token(http: &reqwest::Client, token: &str) {
    let _ = http
        .post(GOOGLE_REVOKE_ENDPOINT)
        .form(&[("token", token)])
        .timeout(Duration::from_secs(10))
        .send()
        .await;
}

/// Runs the full loopback flow using `open::that` to launch the system browser.
///
/// Bind failure, browser failure, state mismatch, denial, timeout, and token-endpoint errors are
/// all returned as [`OAuthError`].
pub async fn run_loopback_flow(
    http: &reqwest::Client,
    config: &LoopbackConfig<'_>,
) -> Result<OAuthTokens, OAuthError> {
    run_loopback_flow_with(http, config, |url| {
        open::that(url.as_str()).map_err(|e| format!("{e}. Open this address manually to continue: {url}"))
    })
    .await
}

/// Like [`run_loopback_flow`], but the caller delivers the authorization URL (custom browser,
/// headless tests, or printing it to the console).
pub async fn run_loopback_flow_with<F>(
    http: &reqwest::Client,
    config: &LoopbackConfig<'_>,
    deliver_auth_url: F,
) -> Result<OAuthTokens, OAuthError>
where
    F: FnOnce(&Url) -> Result<(), String>,
{
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| OAuthError::Listener(format!("could not bind 127.0.0.1: {e}")))?;
    let port = listener
        .local_addr()
        .map_err(|e| OAuthError::Listener(format!("could not read local port: {e}")))?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}/oauth2callback");
    let state = random_url_token(32);
    let verifier = random_url_token(64);
    let challenge = pkce_challenge(&verifier);
    let url = authorize_url(config, &redirect_uri, &state, &challenge)?;
    deliver_auth_url(&url).map_err(OAuthError::Browser)?;
    let code = wait_for_callback(listener, &state, config.timeout).await?;
    exchange_code(
        http,
        config.client_id,
        config.client_secret,
        &code,
        &redirect_uri,
        &verifier,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_matches_rfc7636_vector() {
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        assert_eq!(pkce_challenge(verifier), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }

    #[test]
    fn random_tokens_are_url_safe_and_long_enough() {
        let token = random_url_token(32);
        assert!(token.len() >= 43);
        assert!(!token.contains('+') && !token.contains('/') && !token.contains('='));
        assert_ne!(token, random_url_token(32));
    }

    #[test]
    fn authorize_url_carries_pkce_and_offline_access() {
        let config = LoopbackConfig::new("cid", &[YOUTUBE_FORCE_SSL_SCOPE]);
        let url = authorize_url(&config, "http://127.0.0.1:4242/oauth2callback", "st", "ch").unwrap();
        let params: HashMap<String, String> = url.query_pairs().into_owned().collect();
        assert_eq!(params.get("client_id").map(String::as_str), Some("cid"));
        assert_eq!(params.get("response_type").map(String::as_str), Some("code"));
        assert_eq!(params.get("access_type").map(String::as_str), Some("offline"));
        assert_eq!(params.get("prompt").map(String::as_str), Some("select_account consent"));
        assert_eq!(params.get("code_challenge_method").map(String::as_str), Some("S256"));
        assert_eq!(params.get("code_challenge").map(String::as_str), Some("ch"));
        assert_eq!(params.get("scope").map(String::as_str), Some(YOUTUBE_FORCE_SSL_SCOPE));
        assert_eq!(params.get("state").map(String::as_str), Some("st"));
        assert_eq!(
            params.get("redirect_uri").map(String::as_str),
            Some("http://127.0.0.1:4242/oauth2callback")
        );
    }

    #[test]
    fn parses_googles_snake_case_token_response() {
        let body = r#"{
            "access_token": "ya29.example",
            "expires_in": 3599,
            "refresh_token": "1//0gExampleRefreshToken",
            "scope": "https://www.googleapis.com/auth/youtube.force-ssl",
            "token_type": "Bearer"
        }"#;
        let token: OAuthTokens = serde_json::from_str(body).expect("Google's token reply must parse");
        assert_eq!(token.access_token, "ya29.example");
        assert_eq!(token.refresh_token.as_deref(), Some("1//0gExampleRefreshToken"));
        assert_eq!(token.expires_in, Some(3599));
        assert_eq!(token.token_type.as_deref(), Some("Bearer"));

        let refreshed: OAuthTokens = serde_json::from_str(
            r#"{"access_token":"ya29.refreshed","expires_in":3599,"scope":"s","token_type":"Bearer"}"#,
        )
        .expect("refresh reply must parse");
        assert!(refreshed.refresh_token.is_none());
    }

    #[test]
    fn token_errors_map_to_typed_variants() {
        let invalid = token_error(400, r#"{"error":"invalid_grant","error_description":"Token has been expired or revoked."}"#);
        assert!(matches!(invalid, OAuthError::InvalidGrant(_)));
        assert!(invalid.to_string().contains("expired or revoked"));

        let other = token_error(400, r#"{"error":"invalid_client","error_description":"Bad client"}"#);
        match other {
            OAuthError::Token { status, message } => {
                assert_eq!(status, 400);
                assert!(message.contains("invalid_client"));
            }
            _ => panic!("expected Token variant"),
        }

        let plain = token_error(502, "upstream unavailable");
        assert!(matches!(plain, OAuthError::Token { status: 502, .. }));
    }

    #[test]
    fn result_pages_escape_untrusted_text() {
        let html = result_page("Error", "<script>alert(1)</script>", false);
        assert!(!html.contains("<script>alert(1)</script>"));
        assert!(html.contains("&lt;script&gt;"));
    }

    async fn send_raw(addr: std::net::SocketAddr, request: &str) -> String {
        let mut stream = TcpStream::connect(addr).await.unwrap();
        stream.write_all(request.as_bytes()).await.unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).await.unwrap();
        response
    }

    fn callback_request(target: &str) -> String {
        format!("GET {target} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")
    }

    #[tokio::test]
    async fn callback_returns_code_when_state_matches() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(wait_for_callback(listener, "state-ok", Duration::from_secs(5)));

        // A wrong path is answered with 404 and the listener keeps waiting.
        let not_found = send_raw(addr, &callback_request("/favicon.ico")).await;
        assert!(not_found.starts_with("HTTP/1.1 404"));
        assert_eq!(send_raw(addr, &callback_request("/favicon.ico")).await.starts_with("HTTP/1.1 404"), true);

        let ok = send_raw(addr, &callback_request("/oauth2callback?code=abc123&state=state-ok")).await;
        assert!(ok.starts_with("HTTP/1.1 200 OK"));
        assert!(ok.contains("Sign-in complete"));
        assert_eq!(server.await.unwrap().unwrap(), "abc123");
    }

    #[tokio::test]
    async fn callback_rejects_state_mismatch() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(wait_for_callback(listener, "expected", Duration::from_secs(5)));
        let rejected = send_raw(addr, &callback_request("/oauth2callback?code=abc&state=wrong")).await;
        assert!(rejected.starts_with("HTTP/1.1 400"));
        assert!(matches!(server.await.unwrap(), Err(OAuthError::Security(_))));
    }

    #[tokio::test]
    async fn callback_maps_provider_error_to_denied() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(wait_for_callback(listener, "st", Duration::from_secs(5)));
        let denied = send_raw(
            addr,
            &callback_request("/oauth2callback?error=access_denied&error_description=User+denied&state=st"),
        )
        .await;
        assert!(denied.starts_with("HTTP/1.1 200"));
        match server.await.unwrap() {
            Err(OAuthError::Denied(reason)) => assert!(reason.contains("User denied")),
            other => panic!("expected Denied, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn callback_missing_code_is_a_parse_error() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(wait_for_callback(listener, "st", Duration::from_secs(5)));
        let missing = send_raw(addr, &callback_request("/oauth2callback?state=st")).await;
        assert!(missing.starts_with("HTTP/1.1 400"));
        assert!(matches!(server.await.unwrap(), Err(OAuthError::Parse(_))));
    }

    #[tokio::test]
    async fn callback_times_out_when_nothing_arrives() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let result = wait_for_callback(listener, "st", Duration::from_millis(150)).await;
        assert!(matches!(result, Err(OAuthError::Timeout(_))));
    }
}
