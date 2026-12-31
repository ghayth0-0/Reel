import { Capacitor, CapacitorHttp } from '@capacitor/core';

const KEY = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8';
const MUSIC_KEY = 'AIzaSyC9XL3ZjWddXya6X74dJoCTL-WEYFDNX30';
const ANDROID_UA = 'com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip';
const VISUAL_AR = 'EgIQAQ%3D%3D';
const MUSIC_SONGS_PARAMS = 'EgWKAQIIAWoMEA4QChADEAQQCRAF';
const MUSIC_ARTISTS_PARAMS = 'EgWKAQIgAWoMEA4QChADEAQQCRAF';
const MUSIC_ALBUMS_PARAMS = 'EgWKAQIYAWoMEA4QChADEAQQCRAF';
const resolveCache = new Map();

const PLAYER_CLIENTS = [
  {
    id: 'android',
    client: {
      clientName: 'ANDROID',
      clientVersion: '20.10.38',
      androidSdkVersion: 30,
      osName: 'Android',
      osVersion: '11',
      hl: 'en',
      gl: 'US',
    },
    ua: ANDROID_UA,
    headers: { 'X-YouTube-Client-Name': '3', 'X-YouTube-Client-Version': '20.10.38' },
  },
  {
    id: 'ios_visionpro',
    client: {
      clientName: 'IOS',
      clientVersion: '20.10.4',
      deviceMake: 'Apple',
      deviceModel: 'Apple Vision Pro',
      osName: 'iPhone',
      osVersion: '18.2.1',
      hl: 'en',
      gl: 'US',
    },
    ua: 'com.google.ios.youtube/20.10.4 (Apple Vision Pro; U; CPU OS 1_0 like Mac OS X)',
  },
  {
    id: 'visionos',
    client: {
      clientName: 'VISIONOS',
      clientVersion: '1.02',
      deviceMake: 'Apple',
      deviceModel: 'RealityDevice17,1',
      osName: 'visionOS',
      osVersion: '26.5.23O471',
      hl: 'en',
      gl: 'US',
    },
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  },
  {
    id: 'android_vr',
    client: {
      clientName: 'ANDROID_VR',
      clientVersion: '1.65.10',
      deviceMake: 'Oculus',
      deviceModel: 'Quest 3',
      osName: 'Android',
      osVersion: '12L',
      androidSdkVersion: 32,
      userAgent: 'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
      hl: 'en',
      gl: 'US',
    },
  },
  {
    id: 'android_testsuite',
    client: {
      clientName: 'ANDROID_TESTSUITE',
      clientVersion: '1.9',
      androidSdkVersion: 30,
      osName: 'Android',
      osVersion: '11',
      hl: 'en',
      gl: 'US',
    },
    ua: ANDROID_UA,
  },
  {
    id: 'web_creator',
    client: {
      clientName: 'WEB_CREATOR',
      clientVersion: '1.20250219.01.00',
      hl: 'en',
      gl: 'US',
    },
    ua: 'Mozilla/5.0 (Linux; Android 11) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  },
  {
    id: 'tv',
    client: {
      clientName: 'TVHTML5',
      clientVersion: '7.20250219.18.00',
      hl: 'en',
      gl: 'US',
    },
    ua: 'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version',
  },
];

function parseDurationMs(value) {
  const s = String(value || '').trim();
  if (!s) return 0;
  const parts = s.split(':').map((p) => Number(p));
  if (parts.length >= 2 && parts.every((n) => Number.isFinite(n))) {
    if (parts.length === 2) return (parts[0] * 60 + parts[1]) * 1000;
    if (parts.length === 3) return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
  }
  return 0;
}

function parseViews(value) {
  const m = String(value || '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([KMB])?/i);
  if (!m) return 0;
  const mult = /^k$/i.test(m[2] || '') ? 1e3 : /^m$/i.test(m[2] || '') ? 1e6 : /^b$/i.test(m[2] || '') ? 1e9 : 1;
  return Math.round(Number(m[1]) * mult);
}

export function parseYouTubeUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (/^yt:[A-Za-z0-9_-]{11}$/i.test(raw)) return raw.slice(3);
  if (/^[A-Za-z0-9_-]{11}$/i.test(raw)) return raw;
  const m = raw.match(/(?:youtube\.com\/(?:watch\?(?:[^#]*?[?&])?v=|embed\/|shorts\/|live\/)|youtu\.be\/|music\.youtube\.com\/watch\?(?:[^#]*?[?&])?v=)([A-Za-z0-9_-]{11})/i);
  return m ? m[1] : null;
}

async function postInnertube(path, body, { host = 'https://www.youtube.com', key = KEY, ua = ANDROID_UA, headers: extra = {}, timeout = 12000 } = {}) {
  const url = host + path + '?key=' + key + '&prettyPrint=false';
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': ua,
    ...extra,
  };
  if (Capacitor.isNativePlatform?.()) {
    const res = await CapacitorHttp.post({ url, headers, data: body, connectTimeout: timeout, readTimeout: timeout + 4000 });
    if (res.status < 200 || res.status >= 300) throw new Error('YouTube request failed (' + res.status + ')');
    return typeof res.data === 'string' ? JSON.parse(res.data) : (res.data || {});
  }
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error('YouTube request failed (' + res.status + ')');
  return await res.json();
}

function runsText(node) {
  if (!node) return '';
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (Array.isArray(node.runs)) return node.runs.map((r) => String(r?.text || '')).join('');
  return '';
}

function bestThumb(thumbnails, size = '') {
  const list = Array.isArray(thumbnails) ? thumbnails : [];
  if (!list.length) return '';
  const sorted = [...list].sort((a, b) => (Number(b?.width) || 0) - (Number(a?.width) || 0));
  const raw = String(sorted[0]?.url || '').replace(/_webp$/, '');
  return size && raw ? raw + size : raw;
}

function collectRenderers(node, key, out = [], depth = 0) {
  if (!node || typeof node !== 'object' || depth > 14) return out;
  if (Array.isArray(node)) {
    node.forEach((item) => collectRenderers(item, key, out, depth + 1));
    return out;
  }
  if (node[key]) out.push(node[key]);
  for (const k of Object.keys(node)) {
    if (k === 'watchEndpointWatchNextInlineSupportedConfigs') continue;
    collectRenderers(node[k], key, out, depth + 1);
  }
  return out;
}

function mapVideoRenderer(v, isShortShelf = false) {
  const videoId = String(v?.videoId || '');
  if (!videoId) return null;
  let title = runsText(v.title) || 'Untitled';
  const artist = runsText(v.longBylineText) || runsText(v.ownerText) || runsText(v.shortBylineText) || 'Unknown artist';
  const artistBrowseId = String((v.longBylineText?.runs || v.shortBylineText?.runs || [])
    .find((r) => r?.navigationEndpoint?.browseEndpoint?.browseId)?.navigationEndpoint?.browseEndpoint?.browseId || '');
  if (artist && artist !== 'Unknown artist' && title.toLowerCase().startsWith(artist.toLowerCase() + ' - ')) {
    title = title.slice(artist.length + 3).trim();
  }
  const durationMs = parseDurationMs(runsText(v.lengthText));
  const views = parseViews(runsText(v.shortViewCountText) || runsText(v.viewCountText));
  const badges = [];
  collectRenderers(v.ownerBadges, 'metadataBadgeRenderer', badges).forEach((b) => {
    const label = String(b?.tooltip || b?.label || '');
    if (label) badges.push(label);
  });
  const officialBadge = /verified|official artist|official channel/i.test(badges.join(' '));
  const officialTitle = /\bofficial\b|\bvevo\b|provided to youtube/i.test(title);
  const isShort = isShortShelf || /#shorts|\bshorts\b/i.test(title) || (durationMs > 0 && durationMs <= 60000);
  return {
    id: 'yt:' + videoId,
    videoId,
    title,
    artist,
    album: '',
    duration_ms: durationMs,
    downloadUrl: '',
    previewUrl: '',
    needsResolve: true,
    url: 'https://www.youtube.com/watch?v=' + videoId,
    format: 'm4a',
    source: 'YouTube',
    license: 'YouTube',
    coverUrl: bestThumb(v.thumbnail?.thumbnails) || 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg',
    externalId: videoId,
    size_bytes: 0,
    isPreview: false,
    fullTrack: true,
    isShort,
    isOfficial: officialBadge || officialTitle,
    artistBrowseId,
    viewCount: views,
    channelId: String(v.channelId || ''),
  };
}

function findVideoId(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 8) return '';
  if (node.watchEndpoint?.videoId) return String(node.watchEndpoint.videoId);
  if (node.watchPlaylistEndpoint?.videoId) return String(node.watchPlaylistEndpoint.videoId);
  for (const k of Object.keys(node)) {
    const found = findVideoId(node[k], depth + 1);
    if (found) return found;
  }
  return '';
}

function mapMusicRow(r) {
  if (!r) return null;
  const videoId = String(r.playlistPanelVideoRenderer?.videoId || findVideoId(r) || '');
  if (!videoId) return null;
  const cols = Array.isArray(r.flexColumns) ? r.flexColumns : [];
  const first = runsText(cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text) || runsText(r.playlistPanelVideoRenderer?.title);
  const second = runsText(cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text) || runsText(r.playlistPanelVideoRenderer?.longBylineText);
  const third = runsText(cols[2]?.musicResponsiveListItemFlexColumnRenderer?.text);
  const bits = second.split(/[•·\u0007|]/).map((s) => s.trim()).filter(Boolean);
  const artistBrowseId = String(collectRenderers(cols[1], 'browseEndpoint')[0]?.browseId || '');
  const artist = bits[0] || 'Unknown artist';
  const album = bits[1] || third.replace(/^\d+:\d+$/, '').trim() || '';
  const duration = parseDurationMs(bits.find((b) => /^\d+:\d+$/.test(b)) || third.match(/\d+:\d+/)?.[0] || runsText(r.playlistPanelVideoRenderer?.lengthText));
  const badges = [];
  collectRenderers(r.badges, 'musicInlineBadgeRenderer', badges);
  const topic = /\- Topic$/i.test(artist);
  const verified = r.playlistPanelVideoRenderer?.badges?.some((b) => b.musicInlineBadgeRenderer?.icon?.iconType === 'VERIFIED') === true;
  return {
    id: 'yt:' + videoId,
    videoId,
    title: first,
    artist: artist.replace(/\s*\- Topic$/i, ''),
    album,
    duration_ms: duration,
    downloadUrl: '',
    previewUrl: '',
    needsResolve: true,
    url: 'https://music.youtube.com/watch?v=' + videoId,
    format: 'm4a',
    source: 'YouTube Music',
    license: 'YouTube Music',
    coverUrl: bestThumb(r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || r.playlistPanelVideoRenderer?.thumbnail?.thumbnails, '=w544-h544-l90-rj')
      || 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg',
    externalId: videoId,
    size_bytes: 0,
    isPreview: false,
    fullTrack: true,
    isShort: duration > 0 && duration <= 60000,
    isOfficial: verified || topic || /\/Topic$/.test(String(r.playlistPanelVideoRenderer?.navigationEndpoint?.browseEndpoint?.browseId || '')),
    artistBrowseId,
  };
}

export async function searchYouTubeMusic(query, { limit = 24, signal } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const cap = Math.max(1, Math.min(Number(limit) || 24, 50));
  const data = await postInnertube('/youtubei/v1/search', {
    context: {
      client: { clientName: 'WEB_REMIX', clientVersion: '1.20251015.03.00', hl: 'en', gl: 'US', platform: 'DESKTOP' },
    },
    query: q,
    params: MUSIC_SONGS_PARAMS,
  }, {
    host: 'https://music.youtube.com',
    key: MUSIC_KEY,
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
    headers: { 'X-Goog-Api-Format-Version': '2' },
  });
  if (signal?.aborted) throw new Error('Aborted');
  const rows = collectRenderers(data.contents, 'musicResponsiveListItemRenderer');
  const items = [];
  const seen = new Set();
  rows.forEach((r) => {
    const mapped = mapMusicRow(r);
    if (mapped && !seen.has(mapped.videoId)) {
      seen.add(mapped.videoId);
      items.push(mapped);
    }
  });
  const pv = collectRenderers(data.contents, 'playlistPanelVideoRenderer');
  pv.forEach((v) => {
    const videoId = String(v?.videoId || '');
    if (!videoId || seen.has(videoId)) return;
    mappedFromPanel(v, items, seen);
  });
  return items.slice(0, cap);
}

function mappedFromPanel(v, items, seen) {
  items.push({
    id: 'yt:' + v.videoId,
    videoId: String(v.videoId),
    title: runsText(v.title) || 'Untitled',
    artist: runsText(v.longBylineText) || 'Unknown artist',
    album: '',
    duration_ms: parseDurationMs(runsText(v.lengthText)),
    downloadUrl: '',
    previewUrl: '',
    needsResolve: true,
    url: 'https://music.youtube.com/watch?v=' + v.videoId,
    format: 'm4a',
    source: 'YouTube Music',
    license: 'YouTube Music',
    coverUrl: bestThumb(v.thumbnail?.thumbnails, '=w544-h544-l90-rj'),
    externalId: String(v.videoId),
    size_bytes: 0,
    isPreview: false,
    fullTrack: true,
    isShort: false,
    isOfficial: /verified|official/i.test(JSON.stringify(v.badges || [])),
    viewCount: 0,
  });
  seen.add(String(v.videoId));
}

export async function searchYouTubeMusicCatalog(query, { type = 'artists', limit = 30, signal } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const isAlbums = type === 'albums';
  const cap = Math.max(1, Math.min(Number(limit) || 30, 50));
  const data = await postInnertube('/youtubei/v1/search', {
    context: {
      client: { clientName: 'WEB_REMIX', clientVersion: '1.20251015.03.00', hl: 'en', gl: 'US', platform: 'DESKTOP' },
    },
    query: q,
    params: isAlbums ? MUSIC_ALBUMS_PARAMS : MUSIC_ARTISTS_PARAMS,
  }, {
    host: 'https://music.youtube.com',
    key: MUSIC_KEY,
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
    headers: { 'X-Goog-Api-Format-Version': '2' },
  });
  if (signal?.aborted) throw new Error('Aborted');
  const rows = collectRenderers(data.contents, 'musicResponsiveListItemRenderer');
  const seen = new Set();
  const out = [];
  rows.forEach((r) => {
    const cols = Array.isArray(r?.flexColumns) ? r.flexColumns : [];
    const name = runsText(cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text);
    if (!name) return;
    const subtitle = runsText(cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text);
    const parts = subtitle.split(/[•·]/).map((s) => s.trim()).filter(Boolean);
    const endpoints = collectRenderers(cols[0], 'browseEndpoint');
    const browseId = String(endpoints[0]?.browseId || '');
    const dedupe = (isAlbums ? 'album:' : 'artist:') + name.toLowerCase() + '|' + (parts[1] || '').toLowerCase();
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    const coverUrl = bestThumb(
      r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || r.thumbnail?.thumbnails,
      isAlbums ? '=w544-h544-l90-rj' : '=w400-h400-p-l90-rj',
    );
    out.push({
      kind: isAlbums ? 'album' : 'artist',
      id: browseId || 'ytm:' + dedupe,
      name,
      title: name,
      artist: isAlbums ? (parts[1] || 'Unknown artist') : '',
      year: isAlbums ? (parts[2] || '') : '',
      subtitle: parts.slice(1).join(' • '),
      coverUrl,
      source: 'YouTube Music',
    });
  });
  return out.slice(0, cap);
}

export async function searchYouTube(query, { limit = 24, signal } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const cap = Math.max(1, Math.min(Number(limit) || 24, 50));
  const data = await postInnertube('/youtubei/v1/search', {
    context: {
      client: {
        clientName: 'ANDROID',
        clientVersion: '20.10.38',
        androidSdkVersion: 30,
        osName: 'Android',
        osVersion: '11',
        hl: 'en',
        gl: 'US',
      },
    },
    query: q,
    params: VISUAL_AR,
  });
  if (signal?.aborted) throw new Error('Aborted');
  const items = [];
  const seen = new Set();
  const push = (mapped) => {
    if (mapped && !seen.has(mapped.videoId)) {
      seen.add(mapped.videoId);
      items.push(mapped);
    }
  };
  collectRenderers(data.contents, 'videoRenderer').forEach((v) => push(mapVideoRenderer(v, false)));
  collectRenderers(data.contents, 'compactVideoRenderer').forEach((v) => push(mapVideoRenderer(v, false)));
  collectRenderers(data.contents, 'reelItemRenderer').forEach((v) => {
    const videoId = String(v?.videoId || '');
    if (!videoId || seen.has(videoId)) return;
    seen.add(videoId);
    items.push({
      id: 'yt:' + videoId,
      videoId,
      title: runsText(v.headline),
      artist: 'Unknown artist',
      album: '',
      duration_ms: 0,
      downloadUrl: '',
      previewUrl: '',
      needsResolve: true,
      url: 'https://www.youtube.com/watch?v=' + videoId,
      format: 'm4a',
      source: 'YouTube',
      license: 'YouTube',
      coverUrl: bestThumb(v.thumbnail?.thumbnails),
      externalId: videoId,
      size_bytes: 0,
      isPreview: false,
      fullTrack: true,
      isShort: true,
      isOfficial: false,
      viewCount: parseViews(runsText(v.viewCountText)),
    });
  });
  return items.slice(0, cap);
}

function formatFromCipher(cipher) {
  if (!cipher) return '';
  try {
    const params = new URLSearchParams(cipher);
    const base = String(params.get('url') || '');
    const sig = String(params.get('sig') || params.get('s') || '');
    if (!base) return '';
    return sig ? base + '&signature=' + encodeURIComponent(sig) : base;
  } catch {
    return '';
  }
}

export async function resolveYouTubeAudio(input, { signal } = {}) {
  const videoId = parseYouTubeUrl(input) || (typeof input === 'object' ? input?.videoId : '');
  if (!videoId) throw new Error('Invalid YouTube link');
  const cached = resolveCache.get(videoId);
  if (cached && Date.now() - cached.at < 25 * 60 * 1000) return cached.value;

  let lastError = null;
  for (const cfg of PLAYER_CLIENTS) {
    if (signal?.aborted) throw new Error('Aborted');
    try {
      const data = await postInnertube('/youtubei/v1/player', {
        context: { client: cfg.client },
        videoId,
        contentCheckOk: true,
        racyCheckOk: true,
      }, { ua: cfg.ua, headers: cfg.headers || {}, timeout: 9000 });
      const status = String(data?.playabilityStatus?.status || '');
      if (status && status !== 'OK') {
        lastError = new Error(data?.playabilityStatus?.reason || 'This video is not available for audio');
        continue;
      }
      const formats = [...(data?.streamingData?.adaptiveFormats || []), ...(data?.streamingData?.formats || [])];
      const audio = formats
        .map((f) => ({
          url: String(f?.url || formatFromCipher(f?.signatureCipher) || ''),
          mimeType: String(f?.mimeType || f?.type || ''),
          bitrate: Number(f?.bitrate || 0),
          contentLength: Number(f?.contentLength || f?.clen || 0),
          duration_ms: Math.round(Number(f?.approxDurationMs || 0)),
          itag: Number(f?.itag || 0),
        }))
        .filter((f) => f.url && /^audio\//i.test(f.mimeType));
      if (!audio.length) {
        lastError = new Error('No playable audio for this video');
        continue;
      }
      audio.sort((a, b) => {
        const qa = /audio\/mp4|mpeg|m4a/i.test(a.mimeType) ? 1 : 0;
        const qb = /audio\/mp4|mpeg|m4a/i.test(b.mimeType) ? 1 : 0;
        if (qa !== qb) return qb - qa;
        if (b.bitrate !== a.bitrate) return b.bitrate - a.bitrate;
        return b.contentLength - a.contentLength;
      });
      const chosen = audio[0];
      const result = {
        ...chosen,
        videoId,
        client: cfg.id,
        format: /webm|opus/i.test(chosen.mimeType) ? 'opus' : 'm4a',
        title: String(data?.videoDetails?.title || ''),
        artist: String(data?.videoDetails?.author || ''),
        duration_ms: Number(data?.videoDetails?.lengthSeconds || 0) * 1000 || chosen.duration_ms,
      };
      resolveCache.set(videoId, { at: Date.now(), value: result });
      return result;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('Could not resolve audio for this video');
}

export async function resolveYouTubeItem(item) {
  if (!item) return null;
  const resolved = await resolveYouTubeAudio(item.videoId || item.externalId || item.url || item.id);
  return {
    ...item,
    downloadUrl: resolved.url,
    previewUrl: resolved.url,
    needsResolve: false,
    format: resolved.format,
    duration_ms: item.duration_ms || resolved.duration_ms || 0,
    size_bytes: resolved.contentLength || 0,
  };
}

function mapTwoRowItem(r) {
  const title = runsText(r?.title) || '';
  const subtitle = runsText(r?.subtitle) || '';
  const parts = subtitle.split(/[•·]/).map((s) => s.trim()).filter(Boolean);
  return {
    title,
    subtitle,
    artist: parts[0] || '',
    year: parts.find((p) => /^\d{4}$/.test(p)) || '',
    browseId: String(r?.navigationEndpoint?.browseEndpoint?.browseId || ''),
    videoId: String(r?.navigationEndpoint?.watchEndpoint?.videoId || ''),
    coverUrl: bestThumb(r?.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails || r?.thumbnail?.thumbnails, '=w544-h544-l90-rj'),
  };
}

const ARTIST_BROWSE_OPTS = {
  host: 'https://music.youtube.com',
  key: MUSIC_KEY,
  ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
  headers: { 'X-Goog-Api-Format-Version': '2' },
  timeout: 12000,
};

export async function browseYouTubeArtist(browseId, { limit = 30, depth = 0 } = {}) {
  if (!browseId) return { topSongs: [], albums: [], similarArtists: [], similarSongs: [] };
  const cap = Math.max(1, Math.min(Number(limit) || 30, 60));
  const data = await postInnertube('/youtubei/v1/browse', {
    context: {
      client: { clientName: 'WEB_REMIX', clientVersion: '1.20251015.03.00', hl: 'en', gl: 'US', platform: 'DESKTOP' },
    },
    browseId,
  }, ARTIST_BROWSE_OPTS);

  const shelves = collectRenderers(data, 'musicShelfRenderer');
  const carousels = collectRenderers(data, 'musicCarouselShelfRenderer');
  const topSongs = [];
  const topSeen = new Set();
  shelves.forEach((sh) => {
    const title = String(sh?.title?.runs?.[0]?.text || sh?.title?.simpleText || '');
    if (!/top songs|popular/i.test(title)) return;
    collectRenderers(sh.contents, 'musicResponsiveListItemRenderer').forEach((r) => {
      const mapped = mapMusicRow(r);
      if (mapped?.videoId && !topSeen.has(mapped.videoId)) {
        topSeen.add(mapped.videoId);
        topSongs.push(mapped);
      }
    });
  });

  const albums = [];
  const albumSeen = new Set();
  const similarArtists = [];
  const artistSeen = new Set();
  const extraSongs = [];
  const extraSeen = new Set();
  carousels.forEach((c) => {
    const title = String(c?.header?.musicCarouselShelfBasicHeaderRenderer?.title?.runs?.[0]?.text || '');
    collectRenderers(c.contents, 'musicTwoRowItemRenderer').forEach((r) => {
      const m = mapTwoRowItem(r);
      if (!m.title) return;
      if (/albums|singles/i.test(title) && m.browseId && !albumSeen.has(m.browseId)) {
        albumSeen.add(m.browseId);
        albums.push({
          kind: 'album',
          id: 'ytb:' + m.browseId,
          browseId: m.browseId,
          title: m.title,
          artist: m.artist,
          year: m.year,
          coverUrl: m.coverUrl,
          source: 'YouTube Music',
        });
      } else if (/fans might also like|similar artists|related artists/i.test(title) && m.browseId && !artistSeen.has(m.browseId)) {
        artistSeen.add(m.browseId);
        similarArtists.push({
          kind: 'artist',
          id: m.browseId,
          browseId: m.browseId,
          name: m.title,
          title: m.title,
          genre: m.subtitle,
          coverUrl: m.coverUrl,
          source: 'YouTube Music',
        });
      } else if (/featured on|videos|live performances/i.test(title) && m.videoId && !extraSeen.has(m.videoId)) {
        extraSeen.add(m.videoId);
        extraSongs.push({
          id: 'yt:' + m.videoId,
          videoId: m.videoId,
          title: m.title,
          artist: m.artist || 'Unknown artist',
          album: '',
          coverUrl: m.coverUrl || 'https://i.ytimg.com/vi/' + m.videoId + '/hqdefault.jpg',
          duration_ms: 0,
          downloadUrl: '',
          previewUrl: '',
          needsResolve: true,
          url: 'https://www.youtube.com/watch?v=' + m.videoId,
          format: 'm4a',
          source: 'YouTube Music',
          license: 'YouTube',
          externalId: m.videoId,
          size_bytes: 0,
          isPreview: false,
          fullTrack: true,
        });
      }
    });
  });

  let similarSongs = [...extraSongs];
  if (depth === 0 && similarArtists.length) {
    const relatedPages = await Promise.allSettled(
      similarArtists.slice(0, 3).map((sa) => browseYouTubeArtist(sa.browseId, { limit: 12, depth: 1 })),
    );
    relatedPages.forEach((page) => {
      if (page.status !== 'fulfilled') return;
      (page.value.topSongs || []).slice(0, 3).forEach((song) => {
        if (song?.videoId && !extraSeen.has(song.videoId)) {
          extraSeen.add(song.videoId);
          similarSongs.push(song);
        }
      });
    });
  }

  return {
    topSongs: topSongs.slice(0, cap),
    albums: albums.slice(0, cap),
    similarArtists: similarArtists.slice(0, 16),
    similarSongs: similarSongs.slice(0, Math.max(cap, 60)),
  };
}

export default { parseYouTubeUrl, searchYouTube, searchYouTubeMusic, resolveYouTubeAudio, resolveYouTubeItem, browseYouTubeArtist };
