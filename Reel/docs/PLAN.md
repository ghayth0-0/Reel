# Reel — Master Plan

## 1. Goal
A fast, offline-first, lossless music player APK built in React Native (JSX) that shows
your Spotify playlists and liked songs, matches them to music you own, and lets you
fetch missing tracks through a pluggable source connector — with the visual identity
and motion design planned across `@music`.

- **Name:** Reel
- **Default theme:** Reel Neon cassette
- **Design direction:** blend Reel identity/motion with Crate's functional library layout
- **Quality policy:** lossless default; no quality loss unless the user explicitly opts in
- **Network policy:** offline-first; internet only for opt-in catalog sync and explicit downloads

## 2. Confirmed decisions
| Decision | Choice |
|---|---|
| Spotify | OAuth PKCE (metadata only) + Spotify account-data JSON/CSV; cached locally |
| YT Music | Pluggable BYO source connector (not bundled, no ripping / ToS violations) |
| Quality | Keep originals untouched; WAV/AIFF -> bit-exact FLAC; optional Opus "Save space" with warning |
| Network | Offline-first; no CDN, no analytics, no telemetry |
| v1 scope | All features from `FEATURES.md` and `CHANGELOG.md`, staged with verification |
| Standard | No stubs — every control is wired and verified on device |

## 3. Scan of existing `@music` work
| Location | What it contributes |
|---|---|
| `New folder (3)\FEATURES.md` | Product spec, Spotify JSON/CSV import, lossless compression policy, v2 feature list |
| `New folder (2)\CHANGELOG.md` | 50 numbered design refinements across v1-v5 |
| `New folder (3)\index.html` (= `reel-v5.html`) | Fullest pure-CSS design mock: Home/Search/Library/Player/Settings/Import/Storage |
| `New folder\reel-poster.html` | Working vanilla-JS app; IndexedDB, `.lrc` lyrics, 5-band EQ, Spotify JSON/CSV import, Media Session |
| `New folder\icon-poster.svg`, `New folder (2)\icon.svg` | Launcher icon candidates |
| `crate-project\crate\` | Most complete local library: ID3v2 + APIC parsing, playlists, queues, undo toasts, cover color sampling, gestures |
| `crate\crate`, `crate2\crate2`, `crate2 (2)\crate2` | Progressive feature/motion layers: playlists, sleep timer, undo, Settings dialog, WAAPI stagger, burst, ripple, vinyl spin, EQ bars, ambient tint, 4 themes |

## 4. Feature selection matrix
| Request | Decision | `@music` reference |
|---|---|---|
| RN JSX APK, fast | RN + Hermes + JSX; TrackPlayer (ExoPlayer), SQLite, MMKV, Reanimated 3 | New stack |
| Spotify link / playlists / likes | OAuth PKCE + JSON/CSV import -> local SQLite, Found/Missing + manual link | `New folder\reel-poster.html:109,150`; `New folder (3)\FEATURES.md:12-16` |
| YT Music link + batch download | Source connector + batch "Get playlist" from owned/DRM-free files; bounded parallel, resume, cancel, verify | `New folder\reel-poster.html` import flow |
| Low space, no quality loss | Hash dedupe, lossless-first, FLAC pack, optional Opus, storage breakdown, cache eviction | `New folder (3)\FEATURES.md:18-23`; `New folder (2)\CHANGELOG.md:49-50` |
| Fully local | Bundled fonts, no CDN/analytics/telemetry, on-device parsing/matching | `New folder\README.md:5`; `New folder (3)\FEATURES.md:5` |
| Design + animations | Reel cassette/grain/neon + themes; 5-band EQ, lyrics, speed, +/-10s, sleep, crossfade/gapless, widget, tag/cover edit, backup, stats, moods, A-Z, Reanimated springs | `reel-v5.html`; `CHANGELOG.md` v1-v5; `crate2 (2)\crate2\{polish,fx,ui}.js`; `crate-project\crate\app.js` |
| Practical core | ID3/MP4/Vorbis tags + covers, playlists CRUD/reorder, queues, undo toasts, gestures, adaptive tint, search/recent | `crate-project\crate\app.js:769-891`; `crate2 (2)\crate2\features.js` |

## 5. Explicitly out of scope
- Bundled YouTube Music / Spotify audio ripping or DRM circumvention.
- Cloud sync of audio files, accounts, or telemetry.

## 6. Architecture (summary; details in `ARCHITECTURE.md`)
UI (JSX screens/components) -> state (Zustand + MMKV) -> services (scanner,
metadata reader, matcher, Spotify sync, download manager, storage) -> native
(TrackPlayer, SQLite, filesystem, DocumentPicker, MediaStore, native encoder).

Core records: `tracks`, `playlists`, `download_jobs`, `sync_state`, `settings`.
Matching: NFD normalize -> title+artist -> duration +/-2s -> album -> manual link.
Downloads: bounded concurrency (2-4), resumable streaming, atomic commit,
playable probe, hash dedupe, never auto-delete originals.

## 7. Visual & motion identity (details in `DESIGN.md`)
Themes: Reel Neon (default), Light studio, Poster (sage/black), Crate cream/indigo,
Reef, Pure black; 3 accents; grain, larger text, calm motion, square corners.
Screens: Splash, Home, Search, Library, Playlist detail, Full Player, Queue,
Import/Link, Storage & Quality, Settings + Mini player / tablet sidebar.
Motion: spinning cassette reels/vinyl only while playing, 24-bar EQ, play pulse,
ambient cover tint, shared-element mini->full morph, spring stagger, ripple,
unfavorite burst, swipe-to-queue, drag-to-dismiss, haptics; reduced motion aware.

## 8. Build phases (each ends with a device/emulator verification)
1. **Scaffold:** RN JSX project, Android build, Hermes, clean APK.
2. **Design system & shell:** themes, navigation, splash, mini/full player (local demo audio so nothing is fake).
3. **Local library + playback:** MediaStore/tag/cover scan, folder import, SQLite, search/sort/playlists/favorites/queue, TrackPlayer background + lock screen.
4. **Motion + settings + player extras:** Reanimated gestures, EQ, lyrics, speed, +/-10s, sleep, crossfade/gapless, widget, tag/cover edit, backup, stats, moods.
5. **Spotify sync + matcher:** OAuth PKCE, JSON/CSV, offline catalog, Found/Missing link.
6. **Source connector + download/storage:** BYO connector, batch downloads, FLAC/Opus, dedupe, verify-before-delete, storage UI.
7. **QA & release:** airplane-mode test, bit-exact quality check, low-end performance, button-by-button no-stub audit, signed APK.

## 9. Doc set
`docs/PLAN.md`, `docs/DESIGN.md`, `docs/ARCHITECTURE.md`, `docs/FEATURES.md` — written
one at a time with user review after each.

## 10. Decision log
- **2026-12-24:** Chose Official + owned files sourcing, Blend both designs, Lossless default, OAuth + JSON/CSV, Source connector for YT Music, Reel Neon default, all v1 extras, app name "Reel".
