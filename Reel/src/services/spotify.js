import {
  connectSpotify as oauthConnect,
  prepareSpotifyAuthAsync,
  completeSpotifyAuthUrl,
  disconnectSpotify as oauthDisconnect,
  getAccessToken,
  fetchSpotifyLibrary,
  fetchSpotifyProfile,
  isOAuthConfigured,
  getClientId,
  setClientId,
  SPOTIFY_REDIRECT,
} from './spotifyOAuth';
import { parseSpotifyUrl, fetchSpotifyEmbed } from './spotifyPublic';
import { applyRemoteCatalog } from './syncCatalog';
import { setPref } from '../store/prefs';
import { useLibrary } from '../store/useLibrary';

export { isOAuthConfigured, getClientId, setClientId, SPOTIFY_REDIRECT, prepareSpotifyAuthAsync, completeSpotifyAuthUrl };

const SPOTIFY_LIBRARY_PLAYLIST_LIMIT = 5000;
const SPOTIFY_LIBRARY_TRACK_LIMIT = 5000;

export function isSpotifyAuthAvailable() {
  return true;
}

function isSpotifyPreview(item) {
  return /spotify/i.test(String(item?.source || '')) || /preview/i.test(String(item?.license || ''));
}

function dedupeRemoteItems(items) {
  const out = [];
  const seen = new Set();
  (items || []).forEach((item) => {
    const key = String(item?.key || item?.external_id || item?.id || '').trim();
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ ...item, key });
  });
  return out;
}

export function mapSpotifyEmbedToCatalog(embed) {
  const remoteItems = [];
  const seen = new Map();
  (embed.tracks || []).forEach((t, i) => {
    const key = t.externalId || `sp_${i}_${t.title}`;
    if (seen.has(key)) return;
    seen.set(key, key);
    remoteItems.push({
      key,
      title: t.title || 'Untitled',
      artist: t.artist || 'Unknown artist',
      album: t.album || '',
      duration_ms: Number(t.duration_ms) || 0,
      cover_path: t.coverUrl || '',
      cover_url: t.coverUrl || '',
      external_id: key,
      preview_url: t.previewUrl || '',
      source: 'spotify',
    });
  });
  const title = embed.type === 'track'
    ? `Spotify track (${new Date().toLocaleDateString()})`
    : (embed.title || 'Spotify import');
  const playlists = [{
    id: `sp_pub_${embed.type}_${embed.id}`,
    name: title,
    source: 'spotify-public',
    external_id: `${embed.type}:${embed.id}`,
    keys: remoteItems.map((r) => r.key),
  }];
  return {
    playlists,
    remoteItems,
    meta: {
      title,
      coverUrl: embed.coverUrl,
      truncated: !!embed.truncated,
      type: embed.type,
      fetched: remoteItems.length,
      total: Number(embed.total) || remoteItems.length,
      pages: Number(embed.pages) || 1,
    },
  };
}

export function applySpotifyLibrary(lib) {
  const remoteItems = [];
  const remoteByKey = new Map();
  const addRemote = (t) => {
    const key = t.id;
    if (!remoteByKey.has(key)) {
      remoteByKey.set(key, true);
      remoteItems.push({
        key,
        title: t.title,
        artist: t.artist,
        album: t.album || '',
        duration_ms: t.duration_ms || 0,
        cover_path: t.coverUrl || '',
        cover_url: t.coverUrl || '',
        external_id: t.externalId || String(key).replace(/^sp:/, ''),
        source: 'spotify',
      });
    }
  };
  const playlists = (lib.playlists || []).map((pl, i) => {
    (pl.tracks || []).forEach(addRemote);
    return {
      id: `sp_pl_${pl.id}`,
      name: pl.name,
      source: 'spotify',
      external_id: pl.id,
      keys: (pl.tracks || []).map((t) => t.id),
      position: i,
    };
  });
  const likedKeys = (lib.liked || []).map((t) => t.id);
  (lib.liked || []).forEach(addRemote);
  if (likedKeys.length || playlists.length) {
    playlists.unshift({
      id: 'spotify_liked',
      name: 'Liked songs',
      source: 'spotify',
      external_id: 'liked',
      keys: likedKeys,
      position: -1,
    });
  }
  return { playlists, remoteItems };
}

export async function connectSpotify(opts = {}) {
  const result = await oauthConnect();
  if (result?.needsManualRedirect) return result;
  await syncSpotifyLibrary(opts).catch(() => {});
  return result;
}

export async function syncSpotifyLibrary({ limit = SPOTIFY_LIBRARY_PLAYLIST_LIMIT, trackLimit = SPOTIFY_LIBRARY_TRACK_LIMIT, onProgress } = {}) {
  const [profile, lib] = await Promise.all([fetchSpotifyProfile(), fetchSpotifyLibrary({ limit, trackLimit, onProgress })]);
  const mapped = applySpotifyLibrary(lib);
  const stats = applyRemoteCatalog(mapped.playlists, mapped.remoteItems, 'spotify');
  setPref('spotifyConnected', true);
  setPref('spotifyUser', profile.name || profile.id || 'Spotify user');
  setPref('spotifyLastSync', Date.now());
  useLibrary.getState().setSpotify?.({ connected: true, user: profile.name || 'Spotify user', lastSync: Date.now() });
  useLibrary.getState().reload?.();
  return { profile, ...stats, playlistsTotal: mapped.playlists.length, tracksTotal: mapped.remoteItems.length, counts: lib?.counts || null };
}

function makePlayable(remoteItems) {
  return (remoteItems || []).map((t) => ({
    ...t,
    id: t.key || t.id,
    title: t.title || 'Untitled',
    artist: t.artist || 'Unknown artist',
    album: t.album || '',
    coverUrl: t.cover_url || t.cover_path || '',
    resolveQuery: `${t.artist || ''} ${t.title || ''}`.trim(),
    fullTrack: true,
    isPreview: false,
  }));
}

export async function loadSpotifyPublicLink(input, { limit = 5000, onProgress } = {}) {
  const parsed = parseSpotifyUrl(input);
  if (!parsed) throw new Error('Enter a valid Spotify link or URI (open.spotify.com/... or spotify:...)');
  const embed = await fetchSpotifyEmbed(parsed, { limit, onProgress });
  if (!embed.tracks?.length) throw new Error('No tracks found in that Spotify link');
  const catalog = mapSpotifyEmbedToCatalog(embed);
  const items = makePlayable(dedupeRemoteItems(catalog.remoteItems));
  return {
    playlists: catalog.playlists,
    remoteItems: items,
    meta: { ...catalog.meta, title: catalog.meta?.title || 'Spotify playlist', coverUrl: catalog.meta?.coverUrl || '' },
    tracksTotal: items.length,
  };
}

export async function importSpotifyPublicLink(input, { limit = 5000, onProgress } = {}) {
  const catalog = await loadSpotifyPublicLink(input, { limit, onProgress });
  const stats = applyRemoteCatalog(catalog.playlists, catalog.remoteItems, 'spotify-public');
  useLibrary.getState().reload?.();
  return { ...catalog, ...stats };
}

function normArtist(a) {
  if (Array.isArray(a)) return a.map((x) => (typeof x === 'string' ? x : x?.name || '')).filter(Boolean).join(', ');
  if (typeof a === 'object' && a) return a.name || '';
  return String(a || '').trim();
}

function trackFromAny(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const t = entry.track || entry;
  const title = t.trackName || t.name || t.title || entry.master_metadata_track_name || entry.track_name || '';
  if (!title || !String(title).trim()) return null;
  let spotifyId = '';
  const uri = entry.spotify_track_uri || t.uri || t.track_uri || '';
  const url = entry.track_url || t.track_url || '';
  const m = String(uri || url).match(/track[:/]([A-Za-z0-9]{22})/);
  if (m) spotifyId = m[1];
  if (t.external_urls?.spotify) {
    const mm = t.external_urls.spotify.match(/track\/([A-Za-z0-9]{22})/);
    if (mm) spotifyId = mm[1];
  }
  const artist = normArtist(t.artistName || t.artists || t.artist || entry.master_metadata_album_artist_name || entry.artist_name) || 'Unknown artist';
  const album = typeof t.album === 'string' ? t.album : (t.albumName || t.album?.name || entry.master_metadata_album_album_name || entry.album_name || '');
  const ms = Math.round(Number(t.duration_ms || t.durationMs || entry.ms_played || entry.duration_ms || 0)) || 0;
  const key = spotifyId || `spx_${String(title).toLowerCase().trim()}::${artist.toLowerCase().trim()}`;
  return {
    key,
    title: String(title).trim(),
    artist: artist || 'Unknown artist',
    album: String(album || '').trim(),
    duration_ms: ms > 10000000 ? ms : (entry.ms_played ? 0 : ms),
    cover_path: t.album?.images?.[0]?.url || t.coverUrl || t.image || '',
    cover_url: t.album?.images?.[0]?.url || t.coverUrl || t.image || '',
    external_id: key,
    source: 'spotify-import',
  };
}

function decodeHtml(text) {
  return String(text || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n) || 0))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseDurationToMs(v) {
  const s = String(v || '').trim();
  if (!s) return 0;
  if (/^\d+$/.test(s)) return Number(s) * (Number(s) < 1000 ? 1000 : 1);
  const m = s.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (m) return ((Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0)) * 1000;
  const parts = s.split(':').map((x) => Number(x));
  if (parts.length === 2 && parts.every(Number.isFinite)) return (parts[0] * 60 + parts[1]) * 1000;
  if (parts.length === 3 && parts.every(Number.isFinite)) return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
  return 0;
}

function extractJsonLdTracks(html) {
  const out = [];
  const scripts = String(html || '').match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const block of scripts) {
    const raw = block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '').trim();
    if (!raw) continue;
    let data;
    try { data = JSON.parse(raw); } catch { continue; }
    const nodes = Array.isArray(data) ? data : [data];
    for (const node of nodes) {
      const candidates = [];
      if (Array.isArray(node?.track)) candidates.push(...node.track);
      if (Array.isArray(node?.tracks)) candidates.push(...node.tracks);
      if (Array.isArray(node?.itemListElement)) candidates.push(...node.itemListElement.map((x) => x?.item || x));
      if (node?.['@type'] === 'MusicRecording') candidates.push(node);
      for (const c of candidates) {
        const t = c?.item || c;
        const title = t?.name || t?.title || '';
        if (!title) continue;
        const artist = normArtist(t?.byArtist?.name || t?.byArtist || t?.creator?.name || t?.creator || t?.artist || '');
        out.push({
          key: `web_${String(title).toLowerCase()}::${String(artist).toLowerCase()}`,
          title: String(title).trim(),
          artist: artist || 'Unknown artist',
          album: String(t?.inAlbum?.name || t?.album || '').trim(),
          duration_ms: parseDurationToMs(t?.duration),
          cover_path: '',
          cover_url: String(t?.image?.url || t?.image || t?.thumbnailUrl || ''),
          external_id: '',
          source: 'web-import',
        });
      }
    }
  }
  return out;
}

function extractHtmlPlaylistTracks(html) {
  const src = String(html || '');
  const tracks = [];
  const seen = new Set();
  const push = (title, artist, extra = {}) => {
    const tt = decodeHtml(title);
    const aa = decodeHtml(artist || 'Unknown artist');
    if (!tt || tt.length < 2) return;
    const key = `web_${tt.toLowerCase()}::${aa.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    tracks.push({
      key,
      title: tt,
      artist: aa || 'Unknown artist',
      album: decodeHtml(extra.album || ''),
      duration_ms: parseDurationToMs(extra.duration || ''),
      cover_path: '',
      cover_url: String(extra.coverUrl || ''),
      external_id: '',
      source: 'web-import',
    });
  };

  // Chosic / common class patterns
  const pairPatterns = [
    /<[^>]*class="[^"]*(?:song-title|track-title|track-name|title song-title)[^"]*"[^>]*>([\s\S]*?)<\/[^>]+>[\s\S]{0,250}?<[^>]*class="[^"]*(?:song-artist|track-artist|artist-name|artist)[^"]*"[^>]*>([\s\S]*?)<\/[^>]+>/gi,
    /<[^>]*class="[^"]*(?:tracklist-row|track-item|song-item|playlist-item)[^"]*"[^>]*>[\s\S]*?<[^>]*class="[^"]*(?:title|track-title|song-title|name)[^"]*"[^>]*>([\s\S]*?)<\/[^>]+>[\s\S]*?<[^>]*class="[^"]*(?:artist|track-artist|song-artist)[^"]*"[^>]*>([\s\S]*?)<\/[^>]+>[\s\S]*?<\/(?:li|div|tr|article)>/gi,
    /data-title="([^"]+)"[^>]*data-artist="([^"]+)"/gi,
    /data-track-name="([^"]+)"[^>]*data-artist-name="([^"]+)"/gi,
  ];
  for (const re of pairPatterns) {
    let m;
    while ((m = re.exec(src))) push(m[1], m[2]);
  }

  // Generic table/list rows: "Title ... Artist ... 3:45"
  if (!tracks.length) {
    const rowRe = /<(?:tr|li|div)[^>]*>[\s\S]*?<(?:td|span|div|p|a)[^>]*>([^<\n][^<]{1,120})<\/(?:td|span|div|p|a)>[\s\S]*?<(?:td|span|div|p|a)[^>]*>([^<\n][^<]{1,120})<\/(?:td|span|div|p|a)>[\s\S]*?<\/(?:tr|li|div)>/gi;
    let m;
    while ((m = rowRe.exec(src)) && tracks.length < 5000) {
      const a = decodeHtml(m[1]);
      const b = decodeHtml(m[2]);
      if (!a || !b) continue;
      if (/^(#|title|artist|duration|time|album)$/i.test(a) || /^(#|title|artist|duration|time|album)$/i.test(b)) continue;
      if (/^\d{1,2}:\d{2}$/.test(a) || /^\d{1,2}:\d{2}$/.test(b)) continue;
      // heuristic: avoid nav/footer junk
      if (a.length > 90 || b.length > 90) continue;
      push(a, b);
    }
  }

  // JSON-LD fallback
  if (!tracks.length) return extractJsonLdTracks(src);
  const ld = extractJsonLdTracks(src);
  for (const t of ld) push(t.title, t.artist, t);
  return tracks;
}

export async function loadPlaylistFromWebUrl(input, { limit = 5000, onProgress } = {}) {
  const raw = String(input || '').trim();
  if (!raw) throw new Error('Enter a playlist URL');
  const spotify = parseSpotifyUrl(raw);
  if (spotify) return loadSpotifyPublicLink(raw, { limit, onProgress });

  if (!/^https?:\/\//i.test(raw)) throw new Error('Enter a valid https:// playlist URL');
  onProgress?.({ stage: 'fetch', message: 'Fetching playlist page�?�' });
  const resp = await fetch(raw, { headers: { Accept: 'text/html,application/xhtml+xml' } });
  if (!resp.ok) throw new Error(`Playlist page request failed (${resp.status})`);
  const html = await resp.text();
  const titleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"]+)["']/i)
    || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const pageTitle = decodeHtml(titleMatch?.[1] || 'Imported web playlist').replace(/\s*[|\-–]\s*Chosic.*$/i, '').trim() || 'Imported web playlist';
  const items = dedupeRemoteItems(extractHtmlPlaylistTracks(html)).slice(0, Math.max(1, Math.floor(Number(limit) || 5000)));
  if (!items.length) throw new Error('No tracks found on that page. Try a Spotify/Chosic public playlist URL or paste a Spotify export file.');

  const catalog = {
    playlists: [{
      id: `web_${Math.abs(hashString(raw)).toString(36)}`,
      name: pageTitle,
      source: 'web-import',
      external_id: raw,
      keys: items.map((t) => t.key),
    }],
    remoteItems: items,
    meta: { title: pageTitle, type: 'web', fetched: items.length, total: items.length, pages: 1 },
  };
  onProgress?.({ stage: 'fetch', count: items.length, total: items.length, page: 1 });
  return { ...catalog, remoteItems: makePlayable(items), tracksTotal: items.length };
}

export async function importPlaylistFromWebUrl(input, opts = {}) {
  const catalog = await loadPlaylistFromWebUrl(input, opts);
  const stats = applyRemoteCatalog(catalog.playlists, catalog.remoteItems, 'web-import');
  useLibrary.getState().reload?.();
  return { ...catalog, ...stats };
}

function hashString(text) {
  let h = 2166136261;
  const s = String(text || '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

function addUnique(list, seen, item) {
  if (!item || seen.has(item.key)) return;
  seen.add(item.key);
  list.push(item);
}

function splitCsvLine(line, delim) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i += 1; }
      else quoted = !quoted;
    } else if (ch === delim && !quoted) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function cleanCsv(s) {
  return String(s || '').trim().replace(/^"|"$/g, '').toLowerCase();
}

export function parseSpotifyExport(text, fallbackName = '') {
  const raw = String(text || '').trim();
  if (!raw) throw new Error('Empty playlist file');
  const remoteByKey = new Map();
  const playlists = [];
  const trackCache = new Map();

  const register = (item) => {
    if (!item) return null;
    if (!trackCache.has(item.key)) trackCache.set(item.key, item);
    remoteByKey.set(item.key, trackCache.get(item.key));
    return item.key;
  };

  if (raw.startsWith('{') || raw.startsWith('[')) {
    const data = JSON.parse(raw);
    const plArr = !Array.isArray(data) && Array.isArray(data.playlists) ? data.playlists : null;
    if (plArr) {
      plArr.forEach((pl, i) => {
        const entries = pl.items || pl.tracks || [];
        const keys = [];
        entries.forEach((entry) => {
          const t = entry?.track || entry?.trackMetadata || entry;
          const albumVal = t?.albumName || (typeof t?.album === 'string' ? t.album : t?.album?.name) || '';
          const k = register(trackFromAny(t)) || register(trackFromAny({ ...t, trackName: t?.trackName || t?.name || t?.track_name, artistName: t?.artistName || (t?.artists?.[0]?.name || t?.artist_name), albumName: albumVal }));
          if (k) keys.push(k);
        });
        playlists.push({
          id: `spjson_${pl.id || i}_${playlists.length}`,
          name: pl.name || `Imported playlist ${i + 1}`,
          source: 'spotify-import',
          external_id: String(pl.id || ''),
          keys,
        });
      });
    } else {
      const arr = Array.isArray(data) ? data : (data.items || data.tracks || []);
      if (!Array.isArray(arr)) throw new Error('Unsupported Spotify JSON structure');
      const keys = [];
      arr.forEach((entry) => {
        const k = register(trackFromAny(entry));
        if (k) keys.push(k);
      });
      if (!keys.length) throw new Error('No tracks found in JSON');
      const label = arr[0]?.master_metadata_track_name !== undefined
        ? 'Spotify streaming history'
        : (fallbackName ? fallbackName.replace(/\.[^.]+$/, '') : 'Imported tracks');
      playlists.push({ id: `spjson_flat_${Date.now()}`, name: label, source: 'spotify-import', external_id: '', keys });
    }
    const unique = new Set(playlists.flatMap((p) => p.keys));
    return { playlists, remoteItems: Array.from(unique).map((k) => remoteByKey.get(k)).filter(Boolean) };
  }

  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) throw new Error('Not a Spotify playlist JSON or CSV');
  const firstDelim = splitCsvLine(lines[0], ';').length > splitCsvLine(lines[0], ',').length ? ';' : ',';
  const header = splitCsvLine(lines[0], firstDelim).map(cleanCsv);
  const findCol = (...names) => header.findIndex((h) => names.includes(h) || names.some((n) => h.includes(n)));
  const titleIdx = findCol('track name', 'trackname', 'title', 'track_name');
  const artistIdx = findCol('artist name', 'artistname', 'artist', 'artists');
  const albumIdx = findCol('album name', 'albumname', 'album');
  const urlIdx = findCol('track url', 'url', 'spotify track uri', 'uri', 'link');
  const finalTitle = titleIdx >= 0 ? titleIdx : 0;
  const keys = [];
  lines.slice(1).forEach((line) => {
    const cols = splitCsvLine(line, firstDelim);
    const item = trackFromAny({
      name: cols[finalTitle],
      artist: artistIdx >= 0 ? cols[artistIdx] : '',
      album: albumIdx >= 0 ? cols[albumIdx] : '',
      track_url: urlIdx >= 0 ? cols[urlIdx] : '',
    });
    const k = register(item);
    if (k) keys.push(k);
  });
  if (!keys.length) throw new Error('CSV needs a track name column (Track Name / title)');
  playlists.push({
    id: `spcsv_${Date.now()}`,
    name: (fallbackName ? fallbackName.replace(/\.[^.]+$/, '') : 'Imported playlist'),
    source: 'spotify-import',
    external_id: '',
    keys,
  });
  return { playlists, remoteItems: playlists[0].keys.map((k) => remoteByKey.get(k)).filter(Boolean) };
}

export async function loadSpotifyExportText(text, fallbackName = '') {
  const catalog = parseSpotifyExport(text, fallbackName);
  return {
    playlists: catalog.playlists,
    remoteItems: makePlayable(catalog.remoteItems),
    tracksTotal: catalog.remoteItems.length,
    meta: { title: catalog.playlists?.[0]?.name || fallbackName || 'Spotify export' },
  };
}

export async function importSpotifyExportText(text, fallbackName = '') {
  const catalog = parseSpotifyExport(text, fallbackName);
  const stats = applyRemoteCatalog(catalog.playlists, catalog.remoteItems, 'spotify-import');
  useLibrary.getState().reload?.();
  return { ...catalog, ...stats };
}

export async function getSpotifyToken() {
  const access_token = await getAccessToken();
  return access_token ? { accessToken: access_token, access_token } : null;
}

export async function fetchSpotifyCatalog() {
  const [profile, lib] = await Promise.all([fetchSpotifyProfile(), fetchSpotifyLibrary({ limit: 50, trackLimit: 500 })]);
  return { profile, ...applySpotifyLibrary(lib) };
}

export async function disconnectSpotify() {
  await oauthDisconnect();
  setPref('spotifyUser', '');
  setPref('spotifyLastSync', 0);
  useLibrary.getState().setSpotify?.({ connected: false, user: '', lastSync: 0 });
  useLibrary.getState().reload?.();
}

export default {
  isSpotifyAuthAvailable,
  isOAuthConfigured,
  getClientId,
  setClientId,
  SPOTIFY_REDIRECT,
  connectSpotify,
  disconnectSpotify,
  completeSpotifyAuthUrl,
  prepareSpotifyAuthAsync,
  syncSpotifyLibrary,
  loadSpotifyPublicLink,
  loadSpotifyExportText,
  loadPlaylistFromWebUrl,
  importSpotifyPublicLink,
  importPlaylistFromWebUrl,
  importSpotifyExportText,
  parseSpotifyExport,
  isSpotifyPreview,
};
