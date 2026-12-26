use std::collections::HashMap;
use std::time::Duration;

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::time::timeout;
use url::Url;

use crate::error::{token_error, ApiError};
use crate::store::TokenResponse;

pub const AUTH_ENDPOINT: &str = "https://accounts.google.com/o/oauth2/v2/auth";
pub const TOKEN_ENDPOINT: &str = "https://oauth2.googleapis.com/token";
/// Request ONLY the YouTube scope. Google refuses Brand Account selection ("Service
/// unavailable") when an OAuth request also asks for non-YouTube scopes such as `openid`,
/// `email` or `profile`. Brand Accounts are how one Gmail login owns extra channels, so keeping
/// this list YouTube-only is what lets users pick any of their channels in Google's chooser.
/// The account label and picture therefore come from the channel metadata returned by YouTube.
pub const SCOPES: &str = "https://www.googleapis.com/auth/youtube.force-ssl";

#[derive(Debug, Clone)]
pub struct OAuthResult {
    pub access_token: String,
    pub refresh_token: String,
}

fn random_url_token(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    rand::thread_rng().fill_bytes(&mut buf);
    URL_SAFE_NO_PAD.encode(buf)
}

pub fn pkce_challenge(verifier: &str) -> String {
    let digest = Sha256::digest(verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(digest)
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
<title>{title} · ChannelPilot</title>
<style>
  body{{margin:0;min-height:100vh;display:grid;place-items:center;background:#090b10;color:#f5f1e8;font-family:'Segoe UI',system-ui,sans-serif}}
  .card{{max-width:520px;margin:24px;padding:36px;border:1px solid #242a38;border-radius:20px;background:#11151f;box-shadow:0 24px 80px rgba(0,0,0,.45)}}
  .dot{{display:inline-flex;align-items:center;gap:8px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:{accent};font-weight:700}}
  .dot:before{{content:'';width:8px;height:8px;border-radius:50%;background:{accent}}}
  h1{{margin:16px 0 10px;font-size:28px;letter-spacing:-.02em}}
  p{{margin:0;color:#a7afbf;line-height:1.6}}
</style></head>
<body><main class="card"><span class="dot">ChannelPilot</span><h1>{title}</h1><p>{message}</p></main></body></html>"#,
        title = html_escape(title),
        message = html_escape(message),
        accent = accent,
    )
}

async fn respond(socket: &mut tokio::net::TcpStream, status: &str, html: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{html}",
        html.len()
    );
    let _ = socket.write_all(response.as_bytes()).await;
    let _ = socket.shutdown().await;
}

/// Runs the loopback OAuth flow for an installed/desktop Google client. Opens the system browser,
/// waits for the redirect on an ephemeral localhost port (PKCE + state), then exchanges the code.
pub async fn run_oauth_flow(
    http: &reqwest::Client,
    client_id: &str,
    client_secret: &str,
) -> Result<OAuthResult, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Could not start a local sign-in listener: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Could not read the local sign-in port: {e}"))?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}/oauth2callback");
    let state = random_url_token(32);
    let verifier = random_url_token(64);
    let challenge = pkce_challenge(&verifier);

    let mut auth_url = Url::parse(AUTH_ENDPOINT).map_err(|e| e.to_string())?;
    auth_url
        .query_pairs_mut()
        .append_pair("client_id", client_id)
        .append_pair("redirect_uri", &redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", SCOPES)
        .append_pair("access_type", "offline")
        // Always show Google's account chooser and always issue a refresh token.
        .append_pair("prompt", "select_account consent")
        .append_pair("state", &state)
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "S256");

    open::that(auth_url.as_str()).map_err(|e| {
        format!(
            "Couldn't open your web browser ({e}). Open this address manually to continue signing in: {auth_url}"
        )
    })?;

    let wait_for_callback = async {
        loop {
            let (mut socket, _) = listener
                .accept()
                .await
                .map_err(|e| format!("The local sign-in listener stopped: {e}"))?;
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
                    respond(&mut socket, "400 Bad Request", &result_page("Bad request", "That sign-in response wasn't understood.", false)).await;
                    continue;
                }
            };
            if url.path() != "/oauth2callback" {
                respond(&mut socket, "404 Not Found", &result_page("Not found", "This is not the sign-in callback.", false)).await;
                continue;
            }
            let params: HashMap<String, String> = url.query_pairs().into_owned().collect();
            if params.get("state").map(String::as_str) != Some(state.as_str()) {
                let page = result_page("Sign-in rejected", "The security state didn't match. Please start again from ChannelPilot.", false);
                respond(&mut socket, "400 Bad Request", &page).await;
                return Err("The sign-in response failed its security check. Please try again.".to_string());
            }
            if let Some(error) = params.get("error") {
                let description = params
                    .get("error_description")
                    .cloned()
                    .unwrap_or_else(|| error.clone());
                let page = result_page("Sign-in was not completed", &format!("Google said: {description} You can close this tab and return to ChannelPilot."), false);
                respond(&mut socket, "200 OK", &page).await;
                return Err(format!("Google sign-in was cancelled or refused: {description}"));
            }
            if let Some(code) = params.get("code") {
                let page = result_page("Sign-in complete", "Google sign-in is complete. Close this tab and return to ChannelPilot to see your channels.", true);
                respond(&mut socket, "200 OK", &page).await;
                return Ok(code.clone());
            }
            let page = result_page("Sign-in failed", "Google didn't return an authorization code. Close this tab and try again.", false);
            respond(&mut socket, "400 Bad Request", &page).await;
            return Err("Google didn't return an authorization code. Please try again.".to_string());
        }
    };

    let code = timeout(Duration::from_secs(300), wait_for_callback)
        .await
        .map_err(|_| "Sign-in timed out after 5 minutes. Start the connection again.".to_string())??;

    let form = [
        ("code", code.as_str()),
        ("client_id", client_id),
        ("client_secret", client_secret),
        ("redirect_uri", redirect_uri.as_str()),
        ("grant_type", "authorization_code"),
        ("code_verifier", verifier.as_str()),
    ];
    let response = http
        .post(TOKEN_ENDPOINT)
        .form(&form)
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(|e| ApiError::from(e).message())?;
    let status = response.status().as_u16();
    let body = response.text().await.map_err(|e| ApiError::from(e).message())?;
    if !(200..300).contains(&status) {
        let err = token_error(status, &body);
        if matches!(err, ApiError::Unauthorized(_)) && body.contains("invalid_grant") {
            return Err("The sign-in expired or was already used. Try connecting the account again.".to_string());
        }
        return Err(err.message());
    }
    let token: TokenResponse = serde_json::from_str(&body)
        .map_err(|e| format!("Google's token response wasn't understood: {e}"))?;
    let refresh_token = token.refresh_token.clone().ok_or_else(|| {
        "Google didn't return a refresh token. Remove ChannelPilot from myaccount.google.com/permissions and connect again.".to_string()
    })?;

    Ok(OAuthResult {
        access_token: token.access_token,
        refresh_token,
    })
}

/// Exchanges a stored refresh token for a fresh access token.
pub async fn refresh_access_token(
    http: &reqwest::Client,
    client_id: &str,
    client_secret: Option<&str>,
    refresh_token: &str,
) -> Result<TokenResponse, ApiError> {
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
        .post(TOKEN_ENDPOINT)
        .form(&form)
        .timeout(Duration::from_secs(30))
        .send()
        .await?;
    let status = response.status().as_u16();
    let body = response.text().await?;
    if !(200..300).contains(&status) {
        return Err(token_error(status, &body));
    }
    let parsed: TokenResponse = serde_json::from_str(&body).map_err(|e| {
        ApiError::Server(format!("Google's token refresh response wasn't understood: {e}"))
    })?;
    if parsed.access_token.is_empty() {
        return Err(ApiError::Server(
            "Google returned an empty access token. Try again shortly.".to_string(),
        ));
    }
    Ok(parsed)
}

/// Best-effort revocation when an account is disconnected so Google also drops the grant.
pub async fn revoke_token(http: &reqwest::Client, token: &str) {
    let _ = http
        .post("https://oauth2.googleapis.com/revoke")
        .form(&[("token", token)])
        .timeout(Duration::from_secs(10))
        .send()
        .await;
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
    fn asks_only_for_youtube_scope_so_brand_accounts_can_be_selected() {
        assert_eq!(SCOPES, "https://www.googleapis.com/auth/youtube.force-ssl");
        let scopes: Vec<&str> = SCOPES.split_whitespace().collect();
        assert_eq!(scopes.len(), 1);
        assert!(!SCOPES.contains("openid"));
        assert!(!SCOPES.contains("userinfo"));
    }

    #[test]
    fn parses_googles_snake_case_token_response() {
        // Verbatim shape of Google's https://oauth2.googleapis.com/token reply.
        let body = r#"{
            "access_token": "ya29.a0AfH6SMBexample",
            "expires_in": 3599,
            "refresh_token": "1//0gExampleRefreshToken",
            "scope": "https://www.googleapis.com/auth/youtube.force-ssl",
            "token_type": "Bearer"
        }"#;
        let token: TokenResponse = serde_json::from_str(body).expect("Google's token reply must parse");
        assert_eq!(token.access_token, "ya29.a0AfH6SMBexample");
        assert_eq!(token.refresh_token.as_deref(), Some("1//0gExampleRefreshToken"));
        assert_eq!(token.expires_in, Some(3599));
        assert_eq!(token.token_type.as_deref(), Some("Bearer"));

        // Token refresh replies have no refresh_token.
        let refreshed: TokenResponse = serde_json::from_str(
            r#"{"access_token":"ya29.refreshed","expires_in":3599,"scope":"https://www.googleapis.com/auth/youtube.force-ssl","token_type":"Bearer"}"#,
        )
        .expect("Google's refresh reply must parse");
        assert_eq!(refreshed.access_token, "ya29.refreshed");
        assert!(refreshed.refresh_token.is_none());
    }

    #[test]
    fn result_pages_escape_untrusted_text() {
        let html = result_page("Error", "<script>alert(1)</script>", false);
        assert!(!html.contains("<script>alert(1)</script>"));
        assert!(html.contains("&lt;script&gt;"));
    }
}
