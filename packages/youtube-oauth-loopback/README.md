# youtube-oauth-loopback

Loopback OAuth 2.0 + PKCE helper for installed/desktop applications, with Google and YouTube
defaults. Async (Tokio + reqwest), MIT licensed.

Extracted from [ChannelPilot](https://github.com/XnazeehX/ChannelPilot), which uses this flow to
connect Google accounts through the system browser and a `127.0.0.1` redirect.

## What it does

- Binds an ephemeral port on `127.0.0.1` and builds the redirect URI
- Sends the user to Google with PKCE (S256), a random `state`, `access_type=offline`, and
  `prompt=select_account consent`
- Serves the callback, validates `state`, escapes the result page, and returns the authorization
  code (or a typed error for denial, mismatch, timeout)
- Exchanges the code for tokens, refreshes access tokens, and revokes tokens best-effort
- Exposes `authorize_url`, `wait_for_callback`, and `run_loopback_flow_with` for custom browser
  delivery or headless testing

## Usage

```rust
use youtube_oauth_loopback::{
    refresh_access_token, run_loopback_flow, LoopbackConfig, YOUTUBE_FORCE_SSL_SCOPE,
};

# async fn example() -> Result<(), youtube_oauth_loopback::OAuthError> {
let http = reqwest::Client::new();
let config = LoopbackConfig::new("your-client-id.apps.googleusercontent.com", &[YOUTUBE_FORCE_SSL_SCOPE])
    .with_client_secret("GOCSPX-...")
    .with_timeout(std::time::Duration::from_secs(300));

let tokens = run_loopback_flow(&http, &config).await?;
println!("access: {}", tokens.access_token);
println!("refresh: {:?}", tokens.refresh_token);

let refreshed = refresh_access_token(
    &http,
    config.client_id,
    config.client_secret,
    tokens.refresh_token.as_deref().unwrap_or_default(),
)
.await?;
# let _ = refreshed;
# Ok(())
# }
```

## API

| Item | Description |
| --- | --- |
| `run_loopback_flow` | Full flow; opens the authorization URL with `open::that`. |
| `run_loopback_flow_with` | Full flow; caller delivers the URL (custom browser or console). |
| `wait_for_callback` | Awaits the `/oauth2callback?code=...` redirect on a bound `TcpListener`. |
| `exchange_code` | Exchanges an authorization code + PKCE verifier for tokens. |
| `refresh_access_token` | Exchanges a refresh token for a new access token. |
| `revoke_token` | Best-effort token revocation. |
| `authorize_url` | Builds the authorization URL with all OAuth parameters. |
| `pkce_challenge`, `random_url_token` | S256 challenge and URL-safe random token helpers. |
| `OAuthTokens` | Google's snake_case token response. |
| `OAuthError` | Typed errors: `Listener`, `Browser`, `Security`, `Denied`, `Timeout`, `InvalidGrant`, `Token`, `Parse`. |

## Notes

- Requesting `openid`, `email` or `profile` alongside a YouTube scope makes Google refuse Brand
  Account selection; keep the scope list YouTube-only.
- Google only returns a refresh token when `access_type=offline` and consent is prompted, which
  `LoopbackConfig::new` does by default.
- `tokio` needs at least the `net`, `io-util`, and `time` features.

## License

MIT
