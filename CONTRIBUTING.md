# Contributing to ChannelPilot

Thanks for wanting to help. ChannelPilot is a local Windows desktop app (Tauri 2 + React 19 +
Rust) plus two extracted, independently versioned packages under `packages/`.

## Repository layout

| Path | What it is |
| --- | --- |
| `src/`, `src-tauri/`, `index.html`, `vite.config.ts` | The ChannelPilot desktop app |
| `packages/youtube-quota/` | `youtube-quota-meter` — npm package, TypeScript, zero runtime dependencies |
| `packages/youtube-oauth-loopback/` | `youtube-oauth-loopback` — Rust crate, loopback OAuth 2.0 + PKCE helper |

## Before you open a PR

1. **Search existing issues** — maybe someone already reported it.
2. **One change per PR.** A bug fix should not also reformat files or bump unrelated dependencies.
3. **Keep the diff small.** Match the style of the file you're touching.
4. **Add a test** when you fix a bug or add behaviour that can be tested.

## Build and test

App:

```powershell
npm ci
npm run build                                  # type-check + frontend bundle
cargo test --manifest-path src-tauri/Cargo.toml
```

npm package:

```powershell
cd packages/youtube-quota
npm ci
npm run build
npm test
```

Rust crate:

```powershell
cd packages/youtube-oauth-loopback
cargo test --all-targets
```

CI runs all of the above on every push and pull request to `main`.

## Reporting bugs

Use the issue templates. Include:

- ChannelPilot version (or package version) and Windows version
- Steps to reproduce, expected vs actual
- Relevant logs or screenshots (never paste OAuth secrets, client secrets or tokens)

## Security issues

Do **not** open a public issue for credential or token-handling problems. Email the maintainer
listed on the GitHub profile or use GitHub's private vulnerability reporting on this repository.

## License

By contributing, you agree your contributions are licensed under the MIT License (`LICENSE`).
