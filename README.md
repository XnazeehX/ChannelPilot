# ChannelPilot

[![CI](https://github.com/XnazeehX/ChannelPilot/actions/workflows/ci.yml/badge.svg)](https://github.com/XnazeehX/ChannelPilot/actions/workflows/ci.yml)
[![npm: youtube-quota-meter](https://img.shields.io/npm/v/youtube-quota-meter?label=youtube-quota-meter)](https://www.npmjs.com/package/youtube-quota-meter)
[![crates.io: youtube-oauth-loopback](https://img.shields.io/crates/v/youtube-oauth-loopback?label=youtube-oauth-loopback)](https://crates.io/crates/youtube-oauth-loopback)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A fast, local Windows desktop app for running many YouTube channels from one place. Connect as many Google accounts as you like, keep every channel’s library and uploads separate, and publish videos one at a time with a guaranteed gap between uploads.

Built with **Tauri 2** (Rust backend) and **React 19 + TypeScript + Vite** (WebView2 frontend). The interface ships with ten built-in themes and a distraction-free Channels page. Everything runs on your PC: the Rust backend talks to Google/YouTube directly, and no ChannelPilot server or telemetry is involved.

---

## Install

Download the latest installer from the [Releases](https://github.com/XnazeehX/ChannelPilot/releases/latest) page (`ChannelPilot_1.0.0_x64-setup.exe`), or build it yourself from source (below).

1. Run `ChannelPilot_1.0.0_x64-setup.exe`.
2. It installs for the current Windows user (no administrator prompt) and creates Start Menu and desktop shortcuts.
3. Windows 10/11 x64 with **WebView2 Runtime** is required. WebView2 ships with Windows 11 and current Windows 10; the installer can fetch it if missing.

The installer is currently **unsigned**, so Windows SmartScreen may show “Windows protected your PC”. Choose **More info → Run anyway** for a build from this repository.

**No Google account or OAuth client ships with ChannelPilot.** The app has no built-in credentials and no author-run server: every user connects their own Google Cloud project, OAuth client and YouTube channels locally (see [Connect Google & YouTube](#connect-google--youtube-one-time-about-5-minutes)).

### Build from source

Prerequisites: Node.js 20+, Rust 1.92+ (MSVC toolchain), Visual Studio C++ Build Tools, and the Tauri CLI (installed through npm).

```powershell
npm install
npm run app:dev      # run the desktop app with hot reload
npm run app:build    # release .exe + NSIS installer
npm run build        # type-check + frontend bundle only
cargo test --manifest-path src-tauri/Cargo.toml
```

`npm run app:build` produces:

- `src-tauri/target/release/channelpilot.exe` — portable executable (still needs WebView2)
- `src-tauri/target/release/bundle/nsis/ChannelPilot_1.0.0_x64-setup.exe` — installer

---

## Connect Google & YouTube (one-time, about 5 minutes)

ChannelPilot does **not** ship any Google credentials. You use your own OAuth client so uploads run on your Google Cloud project’s quota. The in-app **Setup guide** walks through the same steps with live links.

1. **Create or choose a Google Cloud project** at <https://console.cloud.google.com/projectcreate>.
2. **Enable YouTube Data API v3**: APIs & Services → Library → “YouTube Data API v3” → Enable.
3. **Set up Google Auth Platform** (OAuth consent screen): app name, support email, user type **External**. Under **Audience**, add the Gmail address that owns each account or Brand Account you plan to connect as a test user while the app is in Testing.
4. **Add the scope** under Data Access: only `https://www.googleapis.com/auth/youtube.force-ssl`. Do **not** add `openid`, `email` or `profile` — Google rejects Brand Account selection when a YouTube request also asks for non-YouTube scopes.
5. **Create an OAuth client**: Credentials → Create credentials → OAuth client ID → Application type **Desktop app**. Download the JSON file.
6. **Import the client**: ChannelPilot → Settings → Google OAuth client → **Import client JSON**, then **Save credentials** (or paste the ID and secret manually).
7. **Add accounts**: Channels → **Add channel**. Your default browser opens Google's account chooser. Pick a Gmail account for its default channel, or pick one of its Brand Accounts, then approve the YouTube permission. Repeat for every account or Brand Account channel you want to manage.

How the account chooser and Brand Accounts work:

- ChannelPilot opens your **default system browser** with `prompt=select_account consent`, so Google always shows its account chooser and returns to the app through a loopback redirect on `127.0.0.1`.
- Google authorizes **one channel identity per sign-in**. If a Gmail account only has its default channel, one sign-in is enough. If it also owns channels through **Brand Accounts**, Google lists those Brand Accounts in the chooser after you pick the Gmail account, and each one is authorized separately: press **Add channel** again and pick the next Brand Account. Use <https://myaccount.google.com/brandaccounts> to see every channel linked to a Gmail account.
- This one-per-sign-in behaviour is a Google API limit: `channels.list(mine=true)` only returns the channel owned by the identity that was selected. Listing every Brand Account under a Gmail in one call would require a YouTube content-owner (CMS) account and the `onBehalfOfContentOwner` parameter, which ordinary Gmail accounts do not have. ChannelPilot has no limit on how many accounts/Brand Accounts you add.
- Because the authorization is YouTube-only, Google does not share the Gmail address. ChannelPilot uses the channel's handle (or its title when it has no handle) as the account label, and the channel's title and picture on the account card. If Google returns more than one channel for a single grant, all of them are added to that account group.
- If you already connected an account with an older build, press **Add channel** again and pick the same identity to refresh the grant with the new YouTube-only flow.

Notes:

- **“Google hasn’t verified this app”** is expected for a personal OAuth client. Choose **Advanced → Go to … (unsafe)**, then allow access. Only do this for the project you created yourself.
- **“Service unavailable”** when picking a Brand Account means Google rejected the scope mix. Confirm you saved the latest build and that no non-YouTube scope is requested; if needed, remove ChannelPilot at <https://myaccount.google.com/permissions> and add the account again.
- **`redirect_uri_mismatch`** means you created a Web application client; create a **Desktop app** client instead.
- In **Testing** mode Google expires refresh tokens after about 7 days. ChannelPilot reports when an account needs reconnecting; disconnect and add the account again from Channels. Publishing the app avoids weekly reconnects.
- The scope `youtube.force-ssl` lets the app list channels, upload and edit videos, set thumbnails, add subtitles and manage playlists. ChannelPilot never asks for or touches Gmail.

---

## What you can do

| Area | Details |
| --- | --- |
| **Overview** | Live pipeline card (what is uploading now or counting down the gap), channel list, queue/upload counters, daily quota guard, recent activity, first-run onboarding. |
| **Channels** | A clean grid of connected channels with subscriber/video/view counts, refresh and remove controls. **Add channel** (top right) opens the Google account chooser. |
| **New upload** | Pick one channel, add up to 50 videos, set a batch title template (`{filename}` placeholder) and shared defaults, or press **Customize** on any file to give it its own title, description, tags, privacy or extras. |
| **Upload queue** | Strictly one upload at a time. After each upload finishes (or fails) the next starts only after the pacing gap (default and minimum **120 seconds**, adjustable up to 3600). Reorder, edit, cancel, remove and retry failed jobs. |
| **Library** | Per-channel list of the latest uploads (up to 500, 10 pages). Search/filter/sort, edit title/description/tags/category/privacy/audience/license, replace thumbnail, add subtitle tracks, delete videos, open on YouTube. |
| **History** | Last 120 finished uploads with status, video ID, duration, byte size, warnings (for example a thumbnail that failed validation after the upload) and the error message for failures. Failed jobs can be re-queued. |
| **Settings** | Ten built-in themes (eight dark, two light) applied instantly, import/enter the OAuth client, pacing gap and daily quota limit, quota per project, data folder. OAuth secrets are write-only in the UI. |

### Upload metadata and extras

- Title (max 100 characters, supports `{filename}` inside the batch composer), description (5000), tags (500 characters, `#` optional), category (YouTube’s category list), default language.
- Privacy: **Private**, **Unlisted**, **Public**, or **Scheduled** (pick a future date/time; sent to YouTube as private with `publishAt`).
- Made for kids, license (standard YouTube / Creative Commons), embeddable, and “public stats viewable”.
- Extras applied right after the video upload: **custom thumbnail** (JPG/PNG; YouTube recommends 1280×720 and under 2 MB), **subtitle/caption file** (`.srt`, `.vtt`, `.sbv`) with a language code and name, and an existing **playlist** on the same channel.
- If an extra fails, the video itself stays published and the job records a warning that you can see in Queue/History.

### Pacing and quota

- Uploads are sequential across all channels. The gap is enforced from the moment one upload ends; cancelling or failing a job also restarts the gap before the next one begins.
- Quota is tracked per OAuth client ID (Google Cloud project) in **Pacific Time** days, in two buckets that match YouTube's current cost table. (1) **Uploads**: `videos.insert` has its own daily bucket — 100 uploads/day and 1 upload unit per call on a new project. (2) **General quota**: 10,000 units/day for everything else — listing ≈ 1 unit, updating details / setting a thumbnail / adding a playlist item ≈ 50 units, captions ≈ 400 units. Uploads never spend general units. If Google grants you a different general limit, enter it in Settings. Counts are estimates for the guard and do not throttle Google itself.
- YouTube applies its own upload limits to some accounts (for example unverified new channels); those come from Google as errors and are shown on the job.

---

## Reliability and data

- **Resumable uploads**: files are sent in 8 MiB chunks to YouTube’s resumable upload session, with retry/backoff for transient network errors. Progress and the session URL are saved after each chunk.
- **Crash recovery**: on next launch, interrupted uploads resume from the saved session when YouTube still accepts it; otherwise the job is marked failed with a **Retry upload** button.
- **Persistence**: `%APPDATA%\ChannelPilot\state.json` holds accounts, channels, queue, history, settings and quota counters. Writes are atomic (temp file + rename). If the file is unreadable it is moved aside as `state.corrupt-<timestamp>.json` and the app starts clean rather than crashing.
- **Secrets**: OAuth client secrets and Google refresh tokens are encrypted with **Windows DPAPI** (current Windows user) before being written to disk. Access tokens live only in memory.
- **OAuth**: system browser with Google's account chooser + loopback redirect on an ephemeral `127.0.0.1` port, PKCE (S256) and a random `state` value. Requests only the `youtube.force-ssl` scope so Brand Account channels can be selected; account labels come from the authorized channel's handle/title.
- **No servers**: uploads run from your machine directly to `googleapis.com`; nothing is sent anywhere else.

---

## Project layout

```
src/                         React frontend
  App.tsx                    Shell: state loading, Tauri events, actions, routing
  pages/                     Overview, Channels, Compose, Queue, Library, History, Settings, SetupGuide
  components/                Layout, MetadataForm, Modal, ConfirmDialog, Toasts, shared UI
  lib/                       api wrapper + demo backend (mock.ts), validation, formatting, constants
  styles/                    Design tokens and page styles (imported by main.tsx)
src-tauri/                   Rust backend
  src/main.rs, lib.rs        Entry points, state publishing, worker startup, command registry
  src/commands.rs            Tauri commands (accounts, queue, library, dialogs, settings)
  src/oauth.rs               Loopback OAuth + PKCE, token exchange/refresh, revoke, userinfo
  src/youtube.rs             YouTube Data API: channels, playlists, videos, captions, resumable upload
  src/queue.rs               Sequential upload worker, pacing gap, retries, post-upload extras
  src/store.rs, secure.rs    Persistence, recovery, DPAPI encryption
  src/model.rs, error.rs     Data model, validation, quota math, error mapping
  tauri.conf.json            Window, bundle and NSIS installer settings
scripts/
  make_icon.py               Generates app icons from the brand mark
  qa-ui.mjs, qa-flows.mjs    Browser QA scripts for the demo mode (Playwright + installed Edge)
  qa-desktop.mjs             Inspects the running desktop build through WebView2 remote debugging
packages/
  youtube-quota/             youtube-quota-meter — npm package (TypeScript, MIT)
  youtube-oauth-loopback/    youtube-oauth-loopback — Rust crate (MIT)
.github/
  workflows/                 CI, npm publish on youtube-quota-v* tag, crate publish on youtube-oauth-v* tag
CONTRIBUTING.md              Build/test commands and PR rules
```

### Extracted packages

Two reusable pieces of ChannelPilot live in `packages/` and version independently:

| Package | Registry | What it does |
| --- | --- | --- |
| [`youtube-quota-meter`](packages/youtube-quota) | npm | Dependency-free YouTube Data API v3 quota metering: cost table, separate 10,000-unit general and 100-upload buckets, all-or-nothing spend, automatic midnight-Pacific reset, snapshot/restore. |
| [`youtube-oauth-loopback`](packages/youtube-oauth-loopback) | crates.io | Async loopback OAuth 2.0 + PKCE flow for desktop apps with Google/YouTube defaults: listener, state check, code exchange, refresh, revoke, typed errors. |

### Demo mode for UI work

Running `npm run dev` outside Tauri (or opening the frontend in a browser) uses an in-memory demo backend instead of Rust: `?demo=populated` shows sample accounts, queue, history and channel libraries; `?demo=empty` shows the first-run onboarding. Nothing is sent to Google and no real data is touched. This exists only for previewing and testing the interface.

```powershell
npm run dev                      # terminal 1 (demo at http://localhost:1420/?demo=populated)
npm run preview -- --port 4173   # or serve a production build for QA
node scripts/qa-ui.mjs qa-out
node scripts/qa-flows.mjs qa-out
```

---

## Verification status

| Check | Result |
| --- | --- |
| `cargo test --manifest-path src-tauri/Cargo.toml` | 28 backend tests pass (validation, quota rollover and separate upload bucket, OAuth/redirect checks, YouTube-only scope guard and Google snake_case token reply parsing, account identity labelling, playlist/upload URL handling, DPAPI round-trip, corrupted-state recovery). |
| `npm run build` / `npx tsc --noEmit` | Type-check and production bundle pass. |
| Browser demo QA (`scripts/qa-ui.mjs`, `scripts/qa-flows.mjs` in Edge) | All pages render at 1400×900 with no console errors. Covered flows: pick files → per-file override → queue batch, queued-job cancel, active-upload cancel confirmation, history filter + retry, library edit reflected on the card, demo Google connect, settings save, onboarding CTAs and setup guide. |
| `npm run app:build` | Release executable and NSIS installer build with no compiler warnings. |
| Release executable inspected over WebView2 remote debugging (`scripts/qa-desktop.mjs`) | The built `channelpilot.exe` starts, renders the onboarding Overview, calls the real Rust `get_app_state` command (`appVersion 1.0.0`, data folder `%APPDATA%\ChannelPilot`, default gap 120 s and quota limit 10,000), returns a real command error for an unknown channel, navigates all seven pages, opens the Setup Guide, and loads persisted values into Settings with no console errors. |

To repeat the desktop check:

```powershell
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9222'
Start-Process src-tauri\target\release\channelpilot.exe
node scripts/qa-desktop.mjs qa-out
```

**Not yet verified against live Google services:** the OAuth consent flow, channel sync, resumable video upload and post-upload extras require your own Google Cloud OAuth client and a real video. Those code paths are unit-tested where possible (URL/body construction, validation, retries) and follow Google’s documented endpoints, but should be exercised once with a small private test video after you connect your first account.

---

## Troubleshooting

- **`invalid_grant` / “no longer accepts this account's saved authorization”** — the sign-in expired or was revoked. Disconnect the account on Channels, then click **Add channel** and pick it again (for a Brand Account channel, pick that Brand Account in the chooser).
- **`quotaExceeded`** — today’s project quota is used up. Wait for the midnight Pacific Time reset or request more in Google Cloud.
- **403 “API not enabled” / access errors** — YouTube Data API v3 must be enabled in the *same* project as the OAuth client.
- **`access_denied`** — the Gmail address isn’t in the test users list, or consent was not completed.
- **A Brand Account channel isn't listed after connecting** — Google authorizes one channel identity per sign-in and shows Brand Accounts as separate choices in the chooser. Click **Add channel** again and pick that Brand Account. See <https://myaccount.google.com/brandaccounts> for the full list.
- **A thumbnail failed after upload** — check size and format (JPG/PNG, ideally 1280×720, under 2 MB). The warning stays in History.
- **Reset everything** — close the app, open Settings → data folder (or `%APPDATA%\ChannelPilot`) and remove `state.json`. Apps and accounts will need to be connected again. Revoke access for the app at <https://myaccount.google.com/permissions> if desired.
