# Melody for Windows

[简体中文](./README_ZH.md)

Melody is a Windows music player built with Electron and TypeScript. It combines a local music library with multiple online music services.

## Features

- **Local music**: Recursively scans selected folders, including subfolders, hidden directories, directory links, and Windows junctions. Supports `mp3`, `flac`, `m4a`, `aac`, `ogg`, `opus`, `wav`, and other configured audio formats, with automatic metadata, cover art, and lyrics discovery.
- **Online music**: Supports NetEase Cloud Music, QQ Music, Kugou Music, Bodian Music, Spotify, Apple Music, YouTube Music, and Deezer.
- **International services**: Spotify, YouTube Music, and Deezer support official OAuth, catalog search, and account playlists. Amazon Music is displayed with an explicit closed-beta limitation.
- **Account login**: Supports QR login. QQ Music can switch between QQ and WeChat QR login; NetEase Cloud Music and QQ Music also support browser-cookie import.
- **Music search**: Search by service with paginated results.
- **Online playlists**: Read account playlists and save online playlists into local playlists.
- **Local playlists**: Create, rename, and delete playlists containing both local and online songs.
- **Lyrics**: Supports local LRC files, embedded lyrics, online lyrics, translations, synchronized scrolling, and seeking by clicking a lyric line.
- **Playback controls**: Repeat-all, repeat-one, shuffle, volume, mute, and audio-quality selection.
- **System integration**: Supports Windows System Media Transport Controls and keyboard media keys.
- **Keyboard shortcuts**:
  - `Space`: Play / pause
  - `Ctrl+←` / `Ctrl+→`: Previous / next track
  - `Enter`: Play the selected track
  - `Esc`: Close the lyrics view
- **Themes**: Dark, light, ocean, forest, and system-following themes are available and persisted.
- **Localization**: Simplified Chinese, English, and Japanese are supported; missing translations fall back to English.

## Requirements

- Windows
- Node.js 20 or later
- npm

## Development

```powershell
npm install
# Download Electron manually if installation scripts did not run:
node node_modules\electron\install.js

npm start
```

Common commands:

```powershell
npm run build  # Compile TypeScript and copy static assets
npm test       # Build and run unit tests
npm run dist   # Create NSIS installer and portable EXE packages
```

Packaged files are written to `release\`.

If PowerShell blocks `npm.ps1`, use `npm.cmd` instead.

## International service credentials

Configure credentials through environment variables. Never commit them to source control.

```powershell
$env:SPOTIFY_CLIENT_ID = "..."

$env:YOUTUBE_API_KEY = "..."
$env:YOUTUBE_OAUTH_CLIENT_ID = "..."
$env:YOUTUBE_OAUTH_CLIENT_SECRET = "..."

$env:DEEZER_APP_ID = "..."
$env:DEEZER_APP_SECRET = "..."

$env:APPLE_MUSIC_DEVELOPER_TOKEN = "..."
$env:APPLE_MUSIC_USER_TOKEN = "..."  # Optional, for the personal library
$env:APPLE_MUSIC_STOREFRONT = "cn"    # Optional
$env:MELODY_OAUTH_PORT = "8765"        # Optional loopback callback port
```

Spotify, Google, and Deezer use a local loopback callback:

```text
http://127.0.0.1:8765/callback
```

If `MELODY_OAUTH_PORT` is changed, update the callback URL accordingly and register it with each service's developer console.

To avoid affecting normal settings, login sessions, and playlists during development or testing, use a separate profile:

```powershell
$env:MELODY_USER_DATA = "$env:TEMP\melody-dev-profile"
npm.cmd start
```

## Data and privacy

Application data is stored under `%APPDATA%\Melody` by default. On supported Windows systems, login credentials are encrypted with Electron `safeStorage` and Windows DPAPI.

## Online playback limitations

- Some online tracks may be unavailable without login or when copyright/account restrictions apply.
- Parts of Kugou Music and some playback URLs require login.
- VIP tracks require the corresponding subscription on the user's account. Melody does not bypass membership or copyright restrictions.
- Some services may restrict requests outside mainland China.
- Full Spotify playback requires the official Web Playback SDK and Spotify Premium; this version only plays previews supplied by Spotify.
- Full Apple Music and YouTube Music playback requires their official players. This version does not extract audio streams.
- Deezer playback is limited to official 30-second previews.
- Amazon Music Web API access is invitation-only. Without approval, login, search, and playlist operations report an explicit error.
- Melody does not bypass DRM, membership protection, audio encryption, or platform signing safeguards.

## Project structure

| Path | Description |
| --- | --- |
| `src/main/main.ts` | Main process, windows, IPC, and provider registration |
| `src/main/store.ts` | Settings, accounts, device identifiers, and local-playlist storage |
| `src/main/local.ts` | Local music scanning, metadata, lyrics, and cover-art loading |
| `src/main/providers/` | Search, login, playback, lyrics, and playlist integrations |
| `src/main/providers/oauth.ts` | OAuth loopback helper for desktop applications |
| `src/main/qq/` | QQ Music HTTP, authentication, and API implementation |
| `src/preload/preload.ts` | Secure `window.melody` API bridge |
| `src/renderer/` | DOM-based renderer, localization, and styles |
| `src/shared/` | Shared types and LRC parsing |
| `test/` | Unit tests |

## Technology stack

- Electron
- TypeScript
- Lucide
- music-metadata
- qrcode
- Node.js built-in test runner

## License

GPL-3.0-only
