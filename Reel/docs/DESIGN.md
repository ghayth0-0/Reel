# Reel — Design System & Motion Spec

## 1. Identity
Reel is a cassette/mixtape player. The primary object is a physical cassette: silver-grey
shell, dark reel window, dashed white reels, brown tape span, white label with red and
teal stripes. The reels spin only while audio plays. Grain gives the surfaces a printed,
tactile feel. Calm, editorial type balances the neon energy.

## 2. Color tokens (from `@music` prototypes)
### Reel Neon (default dark)
| Token | Value |
|---|---|
| `--bg` | `#120d27` |
| `--card` | `#211946` |
| `--ink` | `#f4f0ff` |
| `--dim` | `#a79dcc` |
| `--a` | `#8b5cff` |
| `--b` | `#ff4fa3` |
| body backdrop | `#07060c` |
| top glow | `color-mix(in srgb, var(--a) 28%, transparent)` |
| grain | repeating-radial-gradient `#888` at `.1` opacity |

### Light studio
`--bg:#fff; --card:#eef0f7; --ink:#0a0a0c; --dim:#585c6c; --a:#2447f5; --b:#2447f5`

### Poster (dark / light)
Dark: `--bg:#000; --ink:#fff; --mut:#9a9a9a; --acc:#fff`; light: `--bg:#dfe8d9;
--ink:#16332a; --mut:#4f6a5d; --acc:#2f6248`; light disc sun `#f2c46d`, hills
`#6f9a7a` / `#2f6248`.

### Crate cream / dark / reef (secondary themes)
- Cream light: `--bg:#FBF7F4; --surface:#fff; --text:#211A2E; --muted:#635A74; --accent:#B8325F; --accent2:#5B45D6`
- Crate dark: `--bg:#17141F; --surface:#221E2D; --text:#F3F1F8; --muted:#B4AEC4; --accent:#9AA8FF`
- Reef: `--bg:#041F24; --surface:#0B343A; --text:#EEFBF7; --muted:#9FC9C4; --accent:#2FD3B5; --accent2:#FFB454`
- Pure black mode: `--bg:#000; --card:#15131d`
- Accent presets: Neon (`#8b5cff`/`#ff4fa3`), Teal (`#0f8f84`/`#19b5a5`), Sunset (`#d9482f`/`#e8780c`)

### Cover gradient pairs
`#8b5cff -> #ff4fa3`, `#12867f -> #8be0c8`, `#e4483f -> #f2b134`,
`#2447f5 -> #7cc4ff`, `#5b2a86 -> #e4483f`, `#1c1e25 -> #8b5cff`.

## 3. Typography
- Display/headings: `Roboto Condensed` / `Avenir Next Condensed` 800, uppercase in poster mode; Crate themes use `Bricolage Grotesque` 600/700 with tight tracking.
- Body: `15px system-ui, sans-serif` (RN: bundled font files, no remote fonts).
- Time digits: `font-variant-numeric: tabular-nums` ("steady time digits").
- Long titles: single-line ellipsis in player; two-line safe tile names in grids.

## 4. Components
| Component | Details |
|---|---|
| Splash | Reel mark + blinking loading dots (`0.7s` alternate), fades out after ready |
| Cassette player | Silver shell `#c8ced8`, window `#1c1e25`, dashed reels `#eee`, tape `#5a3b2e`, red `#e4483f` + teal `#12867f` label stripes; reels spin `3s linear infinite` only while playing |
| Poster disc | Conic gradient with swaying light beams (`3s`/`4s` alternate-reverse); light mode sun/hills `rise 6s` |
| Mini player | Always visible; 3px progress line, cover, title/artist, heart, play/pause, next; EQ bars move only while playing; tap opens Full Player |
| Full player | Artwork/cassette stage, title/artist, heart, seek, steady `m:ss / m:ss`, prev, -10s, big play/pause with pulse ring, +10s, next, shuffle/repeat with active dot, tabs: Queue / Lyrics / Equalizer / Sleep; format badge (e.g. `FLAC 44.1 kHz`), speed & more menu |
| Home | Time-of-day greeting, hero Continue card, Quick tiles (Shuffle all, Add music), rails: Recently added, Recently played, Mood picks, Playlists (incl. synced Spotify), Weekly stats (minutes / songs) |
| Search | Sticky glowing search field, Top result while typing, categories hide while typing, accent-insensitive instant results, recent searches |
| Library | Filter chips (Playlists/Songs/Artists/Albums/Folders), grid/list switch, A-Z jump strip, sort, shuffle all, pinned Liked songs, library totals, "On this phone" offline label, hover/press row highlight |
| Playlist detail | Source badge (Local/Spotify/Connector), sync time, Found/Missing counts, manual Link for missing, play/shuffle, reorder, remove |
| Queue | Now playing, "Added by you", "Playing next from ...", reorder, remove, play next, clear |
| Import / Link | Choose folder, choose files, Connect Spotify, Import Spotify JSON/CSV, Source connector status, match report with Found/Missing |
| Storage & Quality | Usage breakdown, "Keep original" vs "Save space", space saved, progress, cancel, verify-before-delete confirmation |
| Settings | Themes, 3 accents, Pure black, Larger text (`1.12x`), Grain off, Calm motion, Square corners, Switch labels show state, About (`Reel 1.0 / Works offline. No account.`), Backup playlists |

## 5. Motion system (Reanimated 3 + Gesture Handler)
- **Playing-only motion:** cassette reels / vinyl spin, EQ bars (24 bars with per-bar duration `0.35-0.85s` and negative stagger), mini-player EQ bars, play-button pulse ring (`box-shadow 0 0 0 10px` at 25% accent), artwork glow (`0 0 60px` at 55% `--b`), ambient cover tint.
- **Transitions:** screen fade + 8px rise `0.25s ease-out`; full player slide-up `0.3s ease-out`; shared-element artwork morph mini <-> full; list/card entrance stagger `45ms`, spring `cubic-bezier(.2,.9,.3,1.3)`; heading slide `-32px`.
- **Micro-interactions:** press scale `.96`; active nav spring + sliding indicator; dots under active shuffle/repeat; active tab underline; cover lift `-4px` on hover; ripple at pointer coordinates (removed after `600ms`); 16-particle burst on unfavorite; favorite toast (2s); undo toast with 5s window.
- **Gestures:** swipe song row left to add to queue / play next (with finger-following translate up to `-120px`); drag Full Player down >`100px` to dismiss; A-Z jump strip; haptic feedback on key actions.
- **Polish:** no tap flash (`-webkit-tap-highlight-color: transparent`), no accidental text selection, no page bounce, hidden scrollbars, compact player on short phones (`max-height:700px`), two-column player in landscape (`min-width:700px`), centered nav on PC (`min-width:900px`), clear focus ring (`:focus-visible 3px`).
- **Accessibility:** `prefers-reduced-motion: reduce` and the Calm motion switch pause non-essential animation and disable transitions; 48px minimum touch targets; safe-area insets respected.

## 6. Launcher icon
Use `New folder\icon-poster.svg` (108x108 black square, diagonal white beams at 35% opacity, white play triangle) as the default Android adaptive icon foreground, with `New folder (2)\icon.svg` (neon cassette, `#8b5cff -> #ff4fa3`) as an alternate selectable icon.
