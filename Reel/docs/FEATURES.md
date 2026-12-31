# Reel — Feature Specification & Acceptance Criteria

Every feature below must be fully wired. No placeholder buttons, dead actions, or
stubbed sheets.

## 1. Library
- [x] Pick folder / pick files via Android SAF; read title, artist, album, duration,
      genre, format, cover from MP3, M4A, FLAC, Opus, WAV (MediaStore + tag reader).
- [x] Filename fallback `Artist - Title`; "Unknown album" when absent.
- [x] Hash-based dedupe; incremental rescan; library totals and "On this phone" label.
- [x] Tabs: Playlists, Songs, Albums, Artists, Folders; grid/list switch; sort
      (Date added/Title/Artist/Album, asc/desc); A-Z jump strip; shuffle all.
- [x] Multi-select, create/rename/reorder/delete playlists and playlist songs;
      undo toasts (5s) for destructive actions.
- [x] Tag editing (title/artist/album in local DB); remove from library with
      confirmation.
- [ ] File-level ID3/cover writing back to audio files.
- **Acceptance:** Import 10 mixed-format files, kill/restart app offline, all 10
  remain with correct metadata, covers, and durations.

## 2. Player
- [x] Play, pause, next, previous (restart if >3s in), seek, +/-10s skip,
      playback speed (0.75/1/1.25/1.5x), shuffle, repeat (off/all/one), queue.
- [x] Background playback, lock screen controls (MediaSession), pause on
      headphone unplug, audio focus ducking.
- [ ] Gapless / crossfade audio engine wiring (setting is stored only).
- [x] Cassette reels / vinyl spin only while playing; real-time progress with
      steady tabular digits; format badge; pulse ring; ambient cover tint.
- [x] 5-band EQ (60/250/1000/4000/12000 Hz, +/-12 dB) with presets.
- [x] Synced lyrics from local `.lrc` files or embedded tags.
- [x] Sleep timer (15/30/60 min or end of song) with live countdown.
- [x] Favorites (heart), favorite toast, play counts and history.
- [x] Resume last song and position after restart; persist queue and settings.
- **Acceptance:** Start playback, lock screen, skip via notification, unplug
  headphones -> pauses; reopen -> resumes at saved position offline.

## 3. Home & Search
- [x] Time-of-day greeting; hero Continue card; Quick tiles (Shuffle all, Add music).
- [x] Recently played, most played, newly added, not played lately; weekly stats
      (minutes / songs); mood picks.
- [x] Instant accent-insensitive search across songs, artists, albums, playlists,
      lyrics; Top result while typing; categories hide while typing; recent searches;
      sticky glowing search bar.
- **Acceptance:** Search "cafe" finds "Café" offline; recent searches persist.

## 4. Spotify sync & matching
- [x] OAuth PKCE connect/disconnect; fetch and display all playlists + Liked songs;
      show last sync time and "Synced" badge; refresh on demand.
- [x] Import Spotify account-data JSON or CSV; parsing on device; track names only.
- [x] Matcher: normalized title + artist, then duration +/-2s, then album;
      show Found / Missing counts; manual Link for missing; keep missing tracks
      in playlist.
- [x] Full offline viewing of synced playlists and likes.
- **Acceptance:** With airplane mode on after one sync, all playlists and likes
  are visible and playable where local files exist.

## 5. YT Music source connector & downloads
- [x] Connector settings: connected/disconnected status, user-provided adapter
      configuration (BYO tool/endpoint); no bundled ripping or DRM bypass.
- [x] Download a single song or whole playlist via the connector; batch progress
      summary, Found/Missing, cancel, retry, resume.
- [x] Bounded parallel (2-4) streaming downloads, atomic commit, playable probe,
      hash dedupe, no auto-deletion of originals.
- [x] Also supports importing owned/DRM-free files from folders or local sources.
- **Acceptance:** Batch download 5 items, cancel mid-run, resume; no partial or
  corrupt files left in library; duplicate fetch does not create a second copy.

## 6. Storage & quality
- [x] Storage breakdown by format; cache eviction (downloaded copies only, never
      owned originals).
- [ ] "Keep original" (default): WAV/AIFF -> bit-exact FLAC native encoder;
      originals are untouched in this build.
- [ ] "Save space": Opus 128/192 kbps native encoder with explicit quality-loss
      notice, verification and confirmation before removing original.
- **Acceptance:** FLAC pack of a WAV file decodes bit-identically; original is
  removed only after explicit confirmation and successful verification.

## 7. Settings & themes
- [x] Themes: Reel Neon (default), Light studio, Poster, Crate cream, Reef, Pure black;
      3 accent presets; larger text; grain off; calm motion; square corners; switch
      labels show state.
- [x] About card (`Reel 1.0 / Works offline. No account.`); playlist backup
      export/import; clear recent searches.
- [ ] Home screen widget (play/pause, next, current title).

## 8. Polish (CHANGELOG v5)
- [x] Blinking loading dots on splash; favorite toast; no tap flash; no text
      selection; no page bounce; hidden scrollbars; compact player on short phones;
      two-column player in landscape; centered nav on PC; clear keyboard focus ring.

## 9. QA checklist
- [ ] Airplane-mode end-to-end test (launch, browse, play, search, playlists, EQ, lyrics).
- [ ] Bit-exact FLAC verification; Opus disclosure confirmed.
- [ ] Storage/quota stress test; no duplicate copies.
- [ ] Low-end Android device frame-rate / memory check.
- [ ] Button-by-button audit: every control performs its described action.
- [ ] Signed release APK builds and installs.
