# Reel — Architecture

## 1. Stack
- **Runtime:** React Native (JavaScript + JSX), Hermes engine, Android APK (minSdk 26, targetSdk 35).
- **Navigation:** React Navigation (native stack + bottom tabs), shared-element transitions via Reanimated 3.
- **Audio:** `react-native-track-player` (ExoPlayer on Android) — background playback,
  Android MediaSession / lock screen controls, audio focus, ducking, headphone-unplug
  pause, queue, gapless, playback speed, 5-band equalizer (ExoPlayer audio effects).
- **Storage:** `react-native-quick-sqlite` (or `expo-sqlite`) for metadata + playlists;
  `react-native-mmkv` for preferences; `react-native-fs` / `expo-file-system` for audio
  and cover files in app-private storage; Android MediaStore for device library scan.
- **File access:** `react-native-document-picker` (SAF folder + file pick) and
  `@react-native-community/document-picker` for user-owned music.
- **Metadata:** Android MediaStore query + native tag reader module for ID3v2.3/2.4
  (`TIT2`, `TPE1`, `TALB`, `TCON`, `APIC`), MP4 (`©nam`, `©ART`, `©alb`, `covr`),
  FLAC Vorbis comments, Ogg, WAV INFO; filename fallback `Artist - Title`.
- **UI/motion:** `react-native-reanimated` 4, `react-native-worklets`, `react-native-gesture-handler`,
  `react-native-svg` (cassette/reels/icons), `react-native-haptic-feedback`,
  bundled fonts (no CDN).
- **Auth:** `react-native-app-auth` or Expo AuthSession (OAuth 2.0 PKCE) for Spotify.
- **Storage/encoder:** native module for bit-exact WAV/AIFF -> FLAC and optional Opus
  encoding (MediaCodec / maintained native library; verify Android version support).
- **Widget/backup:** Android home screen widget (native provider reading SQLite snapshot),
  playlist backup export/import as JSON.

## 2. Data model (SQLite)
```sql
tracks(
  id TEXT PRIMARY KEY, title TEXT, artist TEXT, album TEXT, genre TEXT,
  duration_ms INTEGER, format TEXT, sample_rate INTEGER, bit_depth INTEGER,
  bitrate INTEGER, path TEXT, cover_path TEXT, hash TEXT, size_bytes INTEGER,
  source TEXT, external_id TEXT, added_at INTEGER, play_count INTEGER,
  last_played_at INTEGER, liked INTEGER, missing INTEGER
)
playlists(
  id TEXT PRIMARY KEY, name TEXT, source TEXT, external_id TEXT,
  track_ids TEXT, synced_at INTEGER, position INTEGER
)
download_jobs(
  id TEXT PRIMARY KEY, source TEXT, track_id TEXT, uri TEXT, status TEXT,
  progress REAL, bytes INTEGER, error TEXT, created_at INTEGER
)
sync_state(provider TEXT PRIMARY KEY, last_sync INTEGER, cursor TEXT)
settings(key TEXT PRIMARY KEY, value TEXT)
```
All paths are app-local or user-granted URIs; no audio leaves the device.

## 3. Services
| Service | Responsibility |
|---|---|
| `LibraryScanner` | MediaStore + SAF folder scan, native tag/cover extraction, duration probe, SHA-256 hash, dedupe, incremental rescan |
| `MetadataEditor` | Write ID3/MP4/Vorbis tags and cover art; update SQLite |
| `CatalogMatcher` | NFD accent-insensitive normalize, strip `feat.`/punctuation, match title+artist, then duration +/-2s, then album; confidence score; produce Found/Missing/manual-link |
| `SpotifySync` | OAuth PKCE (`playlist-read-private`, `playlist-read-collaborative`, `user-library-read`), fetch playlists + liked songs -> `sync_state`, cache offline; JSON/CSV account-data parser (`playlists[].items[].track.trackName/artistName`) |
| `SourceConnector` | BYO adapter interface: `search(query)`, `resolve(trackId)`, `download(url, onProgress)`. User configures their own tool/endpoint; no bundled ripping |
| `DownloadManager` | Bounded concurrency (2-4), resumable streaming to temp file, atomic rename on success, playable decode probe, hash dedupe, cancel, retry, per-item progress |
| `StorageService` | Usage breakdown by format, dedupe report, cache eviction policy, FLAC pack for WAV/AIFF, Opus "Save space" with quality disclosure and verify-before-delete |
| `PlaybackService` | TrackPlayer setup, queue (manual + context), shuffle/repeat/sleep timer, progress persistence (throttled), MediaSession metadata + artwork, crossfade/gapless, headphone-unplug handling |
| `BackupService` | Playlist + settings JSON export/import; restore without duplicating tracks |

## 4. Offline & privacy guarantees
- Zero CDN fonts, analytics, crash reporters, or background network calls.
- Network access is triggered only by: Spotify OAuth + sync (user action), explicit
  JSON/CSV import (local), or an explicit download through the configured source connector.
- All parsing, matching, tagging, and conversion happen on device.
- Library, playlists, cached covers, and lyrics survive airplane mode.

## 5. Quality & storage policy
- **Keep original (default):** original files are never modified or deleted; WAV/AIFF
  can be packed into FLAC bit-for-bit losslessly; MP3/M4A/Opus/FLAC stay untouched.
- **Save space (opt-in):** convert to Opus 128/192 kbps, clearly stating quality loss;
  skip files already at or below target bitrate; verify the new file is playable and
  ask before removing the original.
- **Download efficiency:** hash dedupe prevents duplicate copies; on-demand fetch of
  only requested songs; eviction of downloaded cache copies (never owned originals);
  storage screen shows exact MB saved.

## 6. Security
- OAuth tokens stored in Android Keystore via `react-native-keychain`; no secrets in source.
- Source connector URLs are validated; no arbitrary code execution.
- All user-provided text rendered as plain text (escaped in native text components).
