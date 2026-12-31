import { searchYouTube, searchYouTubeMusic, resolveYouTubeItem, parseYouTubeUrl } from './youtubeInnertube.js';
import { rankResults, isPreviewLike as rankPreviewLike, detectWantedArtist, artistMatchesQuery } from './musicRanking.js';
import { rankLearned } from './learningRanker.js';

const AUDIO_EXTS = ['mp3', 'flac', 'ogg', 'm4a', 'wav', 'opus', 'aac'];
const AUDIO_PRIORITY = { flac: 0, wav: 1, alac: 2, mp3: 3, m4a: 4, aac: 5, ogg: 6, opus: 7 };
const metaCache = new Map();

function extOf(nameOrUrl) {
  const clean = String(nameOrUrl || '').split('?')[0].split('#')[0];
  const m = clean.match(/\.([a-z0-9]{2,5})$/i);
  return m ? m[1].toLowerCase() : '';
}

function isAudioName(name) {
  return AUDIO_EXTS.includes(extOf(name));
}

function parseDurationMs(value) {
  if (value == null || value === '') return 0;
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value > 10000) return Math.round(value);
    return Math.round(value * 1000);
  }
  const s = String(value).trim();
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (n > 10000) return Math.round(n);
    return Math.round(n * 1000);
  }
  const parts = s.split(':').map((p) => Number(p));
  if (parts.length === 2 && parts.every((n) => Number.isFinite(n))) return Math.round((parts[0] * 60 + parts[1]) * 1000);
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) return Math.round((parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000);
  return 0;
}

function pickAudioFiles(files) {
  const audio = (files || []).filter((f) => f && typeof f.name === 'string' && isAudioName(f.name));
  audio.sort((a, b) => {
    const ea = extOf(a.name);
    const eb = extOf(b.name);
    const pa = AUDIO_PRIORITY[ea] ?? 9;
    const pb = AUDIO_PRIORITY[eb] ?? 9;
    if (pa !== pb) return pa - pb;
    const sa = Number(a.size) || 0;
    const sb = Number(b.size) || 0;
    return sb - sa;
  });
  return audio;
}

function mergeSignal(signal, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Timeout')), ms);
  const onAbort = () => controller.abort(signal?.reason || new Error('Aborted'));
  if (signal) {
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup() {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    },
  };
}

async function fetchJson(url, ms = 12000, signal, headers = {}) {
  const merged = mergeSignal(signal, ms);
  try {
    const resp = await fetch(url, {
      signal: merged.signal,
      headers: { Accept: 'application/json', ...headers },
    });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    return await resp.json();
  } finally {
    merged.cleanup();
  }
}

function isPreviewLike(item) {
  if (item?.isPreview === true || item?.fullTrack === false) return true;
  return /preview/i.test(String(item?.license || '') + ' ' + String(item?.source || '') + ' ' + String(item?.genre || ''));
}

function normText(v) {
  return String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function scoreItem(item, query) {
  const q = normText(query);
  if (!q) return 0;
  const title = normText(item?.title || '');
  const artist = normText(item?.artist || '');
  const hay = normText(String(item?.title || '') + ' ' + String(item?.artist || '') + ' ' + String(item?.album || ''));
  let score = 0;
  if (title === q || hay === q) score += 120;
  else if (title.startsWith(q)) score += 70;
  else if (title.includes(q)) score += 55;
  else if (hay.includes(q)) score += 40;
  q.split(' ').filter(Boolean).forEach((w) => {
    if (title.includes(w)) score += 10;
    else if (artist.includes(w)) score += 6;
    else if (hay.includes(w)) score += 3;
  });
  if (!isPreviewLike(item)) score += 60;
  else score -= 80;
  if (item?.fullTrack === true) score += 15;
  const dur = Number(item?.duration_ms) || 0;
  if (dur >= 60000 && dur <= 900000) score += 12;
  if (dur > 0 && dur <= 45000) score -= 20;
  if (/^https?:\/\//i.test(String(item?.downloadUrl || ''))) score += 5;
  return score;
}

async function searchArchive(query, limit, signal) {
  const q = '(title:(' + query + ') OR creator:(' + query + ')) AND mediatype:audio';
  const url = 'https://archive.org/advancedsearch.php?q=' + encodeURIComponent(q) + '&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=licenseurl&fl[]=downloads&rows=' + limit + '&page=1&output=json';
  const data = await fetchJson(url, 12000, signal);
  const docs = Array.isArray(data?.response?.docs) ? data.response.docs : [];
  const top = docs.slice(0, Math.min(docs.length, limit, 10));
  const results = [];
  await Promise.all(top.map(async (doc) => {
    const identifier = String(doc?.identifier || '').trim();
    if (!identifier) return;
    let meta = metaCache.get(identifier);
    if (!meta) {
      try {
        meta = await fetchJson('https://archive.org/metadata/' + identifier, 12000, signal);
        metaCache.set(identifier, meta);
      } catch {
        return;
      }
    }
    const files = pickAudioFiles(meta?.files);
    if (!files.length) return;
    const picked = files.slice(0, 2);
    const md = meta?.metadata || {};
    const license = String(md.licenseurl || md.license || doc?.licenseurl || '').trim();
    const creator = String(md.creator || doc?.creator || 'Unknown artist');
    const album = String(md.collection && !Array.isArray(md.collection) ? md.collection : (md.title || doc?.title || ''));
    picked.forEach((file) => {
      const name = String(file.name);
      const dl = 'https://archive.org/download/' + identifier + '/' + encodeURIComponent(name);
      results.push({
        id: 'ia:' + identifier + ':' + name,
        title: String(file.title || md.title || doc?.title || name.replace(/\.[^.]+$/, '')),
        artist: String(file.creator || creator || 'Unknown artist'),
        album: String(file.album || album || ''),
        duration_ms: parseDurationMs(file.length),
        downloadUrl: dl,
        format: extOf(name) || 'mp3',
        source: 'Internet Archive',
        license: license || 'Archive.org (check item license)',
        coverUrl: 'https://archive.org/services/img/' + identifier,
        previewUrl: dl,
        externalId: identifier,
        size_bytes: Number(file.size) || 0,
        isPreview: false,
        fullTrack: true,
      });
    });
  }));
  return results.slice(0, limit);
}

async function searchCcmixter(query, limit, signal) {
  const url = 'https://ccmixter.org/api/query?f=json&limit=' + limit + '&search_type=all&search=' + encodeURIComponent(query);
  const data = await fetchJson(url, 12000, signal);
  const items = Array.isArray(data) ? data : [];
  return items.map((item) => {
    const name = String(item.file_name || '');
    const format = extOf(name) || String(item.file_format || item.file_type || '').toLowerCase() || 'mp3';
    const dl = String(item.download_url || item.file_url || '');
    return {
      id: 'cc:' + String(item.upload_id || item.file_id || name),
      title: String(item.upload_name || name.replace(/\.[^.]+$/, '') || 'Untitled'),
      artist: String(item.user_name || item.artist_name || 'Unknown artist'),
      album: '',
      duration_ms: 0,
      downloadUrl: dl,
      format,
      source: 'ccMixter',
      license: String(item.license_name || item.license_url || 'ccMixter license'),
      coverUrl: String(item.user_avatar_url || ''),
      previewUrl: String(item.stream_url || dl || ''),
      externalId: String(item.upload_id || item.file_id || ''),
      size_bytes: 0,
      isPreview: false,
      fullTrack: true,
    };
  }).filter((item) => item.downloadUrl);
}

async function searchItunes(query, limit, signal) {
  const url = 'https://itunes.apple.com/search?term=' + encodeURIComponent(query) + '&media=music&entity=song&limit=' + limit;
  const data = await fetchJson(url, 12000, signal);
  const items = Array.isArray(data?.results) ? data.results : [];
  return items.map((item) => {
    const previewUrl = String(item.previewUrl || '');
    const art = String(item.artworkUrl100 || '').replace('100x100bb', '600x600bb');
    return {
      id: 'it:' + String(item.trackId),
      title: String(item.trackName || 'Untitled'),
      artist: String(item.artistName || 'Unknown artist'),
      album: String(item.collectionName || ''),
      duration_ms: Math.round(Number(item.trackTimeMillis) || 0),
      downloadUrl: previewUrl,
      format: extOf(previewUrl) || 'm4a',
      source: 'iTunes preview',
      license: '30s preview (iTunes)',
      coverUrl: art,
      previewUrl,
      externalId: String(item.trackId || ''),
      size_bytes: 0,
      isPreview: true,
      fullTrack: false,
    };
  }).filter((item) => item.downloadUrl);
}

async function resolveAudiusHost(signal) {
  const data = await fetchJson('https://api.audius.co', 8000, signal);
  const hosts = Array.isArray(data?.data) ? data.data : [];
  return hosts[0] || 'https://discoveryprovider.audius.co';
}

async function searchAudius(query, limit, signal) {
  let host = 'https://discoveryprovider.audius.co';
  try { host = await resolveAudiusHost(signal); } catch { host = 'https://discoveryprovider.audius.co'; }
  const base = String(host).replace(/\/+$/, '');
  const url = base + '/v1/tracks/search?query=' + encodeURIComponent(query) + '&app_name=Reel&limit=' + limit;
  const data = await fetchJson(url, 12000, signal);
  const items = Array.isArray(data?.data) ? data.data : [];
  return items.map((item) => {
    const trackId = String(item?.id || '');
    const streamUrl = trackId ? (base + '/v1/tracks/' + encodeURIComponent(trackId) + '/stream?app_name=Reel') : '';
    const artwork = item?.artwork || {};
    const coverUrl = String(artwork['480x480'] || artwork['150x150'] || artwork['1000x1000'] || '');
    const durationSec = Number(item?.duration) || 0;
    return {
      id: 'au:' + trackId,
      title: String(item?.title || 'Untitled'),
      artist: String(item?.user?.name || item?.user?.handle || 'Unknown artist'),
      album: String(item?.album || ''),
      duration_ms: Math.round(durationSec * 1000),
      downloadUrl: streamUrl,
      format: 'mp3',
      source: 'Audius',
      license: String(item?.license || 'Audius (full track stream)'),
      coverUrl,
      previewUrl: streamUrl,
      externalId: trackId,
      size_bytes: 0,
      isPreview: false,
      fullTrack: true,
    };
  }).filter((item) => item.externalId && item.downloadUrl);
}

let jsonpSeq = 0;
function deezerJsonp(url, timeout = 8000) {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      reject(new Error('JSONP unavailable'));
      return;
    }
    jsonpSeq += 1;
    const callback = '__reelJsonp' + jsonpSeq + '_' + Date.now();
    const sep = url.includes('?') ? '&' : '?';
    const script = document.createElement('script');
    let done = false;
    const cleanup = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { delete window[callback]; } catch { window[callback] = undefined; }
      if (script.parentNode) script.parentNode.removeChild(script);
    };
    const timer = setTimeout(() => { cleanup(); reject(new Error('Deezer timeout')); }, timeout);
    window[callback] = (data) => { cleanup(); resolve(data); };
    script.onerror = () => { cleanup(); reject(new Error('Deezer request failed')); };
    script.src = url + sep + 'output=jsonp&callback=' + encodeURIComponent(callback);
    (document.head || document.body || document.documentElement).appendChild(script);
  });
}

async function searchDeezer(query, limit) {
  const url = 'https://api.deezer.com/search?q=' + encodeURIComponent(query) + '&limit=' + limit;
  const data = await deezerJsonp(url, 8000);
  const items = Array.isArray(data?.data) ? data.data : [];
  return items.map((item) => {
    const preview = String(item?.preview || '');
    return {
      id: 'dz:' + String(item?.id),
      title: String(item?.title || 'Untitled'),
      artist: String(item?.artist?.name || 'Unknown artist'),
      album: String(item?.album?.title || ''),
      duration_ms: Math.round((Number(item?.duration) || 0) * 1000),
      downloadUrl: preview,
      format: extOf(preview) || 'mp3',
      source: 'Deezer preview',
      license: '30s preview (Deezer)',
      coverUrl: String(item?.album?.cover_big || item?.album?.cover_medium || item?.album?.cover || ''),
      previewUrl: preview,
      externalId: String(item?.id || ''),
      size_bytes: 0,
      isPreview: true,
      fullTrack: false,
    };
  }).filter((item) => item.downloadUrl);
}

async function searchJamendo(query, limit, signal) {
  const clientIds = ['c3f1b1f0', '2fdb2f9f'];
  for (const clientId of clientIds) {
    try {
      const url = 'https://api.jamendo.com/v3.0/tracks/?client_id=' + encodeURIComponent(clientId) + '&format=json&limit=' + limit + '&search=' + encodeURIComponent(query) + '&audioformat=mp32&include=musicinfo&imagesize=300';
      const data = await fetchJson(url, 12000, signal);
      const items = Array.isArray(data?.results) ? data.results : [];
      const mapped = items.map((item) => {
        const chosen = String(item?.audiodownload || item?.audio || '');
        const stream = String(item?.audio || chosen || '');
        return {
          id: 'jm:' + String(item?.id),
          title: String(item?.name || 'Untitled'),
          artist: String(item?.artist_name || 'Unknown artist'),
          album: String(item?.album_name || ''),
          duration_ms: Math.round((Number(item?.duration) || 0) * 1000),
          downloadUrl: chosen,
          format: extOf(chosen) || 'mp3',
          source: 'Jamendo',
          license: String(item?.license_ccurl || 'Jamendo (Creative Commons)'),
          coverUrl: String(item?.album_image || item?.image || ''),
          previewUrl: stream,
          externalId: String(item?.id || ''),
          size_bytes: 0,
          isPreview: false,
          fullTrack: true,
        };
      }).filter((x) => x.downloadUrl);
      if (mapped.length) return mapped;
    } catch {
      // try next client id
    }
  }
  return [];
}

async function searchPixabay(query, limit, signal) {
  const key = (typeof globalThis !== 'undefined' && (globalThis.__REEL_PIXABAY_KEY__ || globalThis.PIXABAY_API_KEY)) || '';
  if (!key) return [];
  const url = 'https://pixabay.com/api/?key=' + encodeURIComponent(key) + '&q=' + encodeURIComponent(query) + '&audio_type=music&per_page=' + limit;
  const data = await fetchJson(url, 12000, signal);
  const items = Array.isArray(data?.hits) ? data.hits : [];
  return items.map((item) => {
    const dl = String(item?.audio || item?.audioURL || '');
    return {
      id: 'px:' + String(item?.id),
      title: String(item?.tags || 'Pixabay track').split(',')[0].trim() || 'Pixabay track',
      artist: String(item?.user || 'Pixabay artist'),
      album: 'Pixabay Music',
      duration_ms: Math.round((Number(item?.duration) || 0) * 1000),
      downloadUrl: dl,
      format: extOf(dl) || 'mp3',
      source: 'Pixabay',
      license: 'Pixabay license (check item)',
      coverUrl: String(item?.userImageURL || ''),
      previewUrl: dl,
      externalId: String(item?.id || ''),
      size_bytes: 0,
      isPreview: false,
      fullTrack: true,
    };
  }).filter((x) => x.downloadUrl);
}

export function isAudioUrl(url) {
  const s = String(url || '').trim();
  return /^https?:\/\/.+/i.test(s) && (/(\.(mp3|flac|ogg|m4a|wav|opus|aac)(\?.*)?$)/i.test(s) || /[?&](filename|file)=.+\.(mp3|flac|ogg|m4a|wav|opus|aac)/i.test(s));
}

export function parseDirectAudioUrl(url) {
  const raw = String(url || '').trim();
  if (!/^https?:\/\//i.test(raw)) return [];
  const clean = raw.split('?')[0].split('#')[0];
  const name = decodeURIComponent(clean.split('/').pop() || 'Audio file');
  const title = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Audio file';
  const format = extOf(name) || 'mp3';
  return [{
    id: 'url:' + raw,
    title,
    artist: 'Direct URL',
    album: '',
    duration_ms: 0,
    downloadUrl: raw,
    format,
    source: 'Direct URL',
    license: 'User-provided URL',
    coverUrl: '',
    previewUrl: raw,
    externalId: raw,
    size_bytes: 0,
    isPreview: false,
    fullTrack: true,
  }];
}

const queryCache = new Map();

export function isPreviewItem(item) {
  return isPreviewLike(item) || rankPreviewLike(item);
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Source timeout')), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

export async function searchOnline(query, { source = 'all', limit = 24, signal, includePreviews = false, onPartial, hideReplicas = true, bypassCache = false } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const capped = Math.max(1, Math.min(Number(limit) || 24, 200));
  if (/^https?:\/\//i.test(q)) return parseDirectAudioUrl(q).slice(0, capped);
  const ytId = parseYouTubeUrl(q);
  if (ytId) return [{
    id: 'yt:' + ytId,
    videoId: ytId,
    title: 'YouTube video',
    artist: 'YouTube',
    album: '',
    duration_ms: 0,
    downloadUrl: '',
    previewUrl: '',
    needsResolve: true,
    url: 'https://www.youtube.com/watch?v=' + ytId,
    format: 'm4a',
    source: 'YouTube',
    license: 'YouTube',
    coverUrl: 'https://i.ytimg.com/vi/' + ytId + '/hqdefault.jpg',
    externalId: ytId,
    isPreview: false,
    fullTrack: true,
  }];

  const cacheKey = (includePreviews ? 'p:' : 'f:') + q.toLowerCase();
  const cached = bypassCache ? null : queryCache.get(cacheKey);
  if (cached && !onPartial && Date.now() - cached.at < 5 * 60 * 1000) return cached.items;
  if (cached && onPartial && Date.now() - cached.at < 5 * 60 * 1000) {
    onPartial(cached.items.slice(0, capped));
    return cached.items;
  }

  const src = String(source || 'all').toLowerCase();
  const allowPreviews = includePreviews === true || src === 'itunes' || src === 'deezer';
  const tasks = [];
  const merged = [];
  const seen = new Set();
  const songKeys = new Set();
  let partialEmitted = false;
  const pushBatch = (batch) => {
    if (signal?.aborted) return;
    let changed = false;
    (batch || []).forEach((item, idx) => {
      if (!item) return;
      if (!allowPreviews && isPreviewItem(item)) return;
      if (item.isShort === true && hideReplicas) return;
      const dl = String(item.downloadUrl || item.previewUrl || '').trim();
      const key = String(item.videoId || item.id || dl).toLowerCase();
      if (!key || seen.has(key)) return;
      const songKey = hideReplicas
        ? normText(String(item.title || '').replace(/^([^-]+)\s*-\s*/, '')) + '|' + normText(String(item.artist || ''))
        : '';
      if (songKey && songKeys.has(songKey)) return;
      seen.add(key);
      if (songKey) songKeys.add(songKey);
      merged.push({ ...item, resultRank: idx < 5 ? idx + 1 : 0, downloadUrl: dl, previewUrl: item.previewUrl || dl });
      changed = true;
    });
    if (changed) {
      const ranked = rankLearned(merged, q, { hideReplicas }).slice(0, capped);
      onPartial?.(ranked);
      partialEmitted = true;
    }
  };
  const add = (fn, ms = 4500) => {
    tasks.push(withTimeout(Promise.resolve().then(fn).catch(() => []), ms).catch(() => []).then(pushBatch));
  };

  add(() => searchYouTubeMusic(q, { limit: capped, signal }), 12000);
  add(() => searchYouTube(q, { limit: capped, signal }), 12000);
  add(() => searchArchive(q, capped, signal));
  add(() => searchCcmixter(q, capped, signal));
  add(() => searchAudius(q, capped, signal));
  add(() => searchJamendo(q, capped, signal));
  add(() => searchPixabay(q, capped, signal));
  if (allowPreviews) {
    add(() => searchItunes(q, capped, signal));
    add(() => searchDeezer(q, capped));
  }

  await Promise.allSettled(tasks);

  const final = rankLearned(merged, q, { hideReplicas }).slice(0, capped);
  if (!partialEmitted) onPartial?.(final);
  if (final.length) queryCache.set(cacheKey, { at: Date.now(), items: final });
  return final;
}

function queryVariants(q) {
  const clean = String(q || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const out = [clean];
  const stripped = clean
    .replace(/[\[(][^\])]*(?:official|audio|video|lyrics|hd|4k|remaster|ft\.?|feat\.?)[^\])]*[\])]/gi, ' ')
    .replace(/\b(?:official\s+(?:music\s+)?video|official\s+audio|lyrics?|hd|4k|remaster(?:ed)?)\b/gi, ' ')
    .replace(/["'`*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped && stripped.toLowerCase() !== clean.toLowerCase()) out.push(stripped);
  const parts = stripped.split(/\s+-\s+/);
  if (parts.length === 2 && parts[0] && parts[1]) {
    out.push(`${parts[0]} ${parts[1]} official audio`);
    out.push(parts[1]);
  } else {
    out.push(`${stripped} official audio`);
  }
  return Array.from(new Set(out.filter(Boolean))).slice(0, 4);
}

export async function findBestFullTrack(query, { signal, limit = 24, wantDurationMs = 0 } = {}) {
  const q = String(query || '').trim();
  if (!q) return null;
  if (/^https?:\/\//i.test(q)) return parseDirectAudioUrl(q)[0] || null;
  const ytId = parseYouTubeUrl(q);
  if (ytId) return resolveYouTubeItem({ id: 'yt:' + ytId, videoId: ytId, title: '', artist: '' }).catch(() => null);

  const seen = new Set();
  const relaxed = [];
  let wanted = q.includes(' - ') ? q.split(' - ')[0].trim() : '';

  const tryCandidate = async (cand) => {
    if (signal?.aborted) return null;
    const key = String(cand.videoId || cand.id || cand.downloadUrl || '').toLowerCase();
    if (key && seen.has(key)) return null;
    if (key) seen.add(key);
    if (cand.downloadUrl && !cand.needsResolve) return cand;
    if (cand.needsResolve || cand.videoId) {
      const resolved = await resolveYouTubeItem(cand).catch(() => null);
      if (resolved?.downloadUrl) {
        return {
          ...resolved,
          title: cand.title || resolved.title,
          artist: cand.artist || resolved.artist,
          album: cand.album || resolved.album || '',
          coverUrl: cand.coverUrl || resolved.coverUrl || '',
        };
      }
    }
    return null;
  };

  for (const variant of queryVariants(q)) {
    if (signal?.aborted) return null;
    const items = await searchOnline(variant, {
      limit: Math.max(limit, 24),
      signal,
      includePreviews: false,
      bypassCache: true,
    }).catch(() => []);
    if (!wanted) wanted = detectWantedArtist(items, variant) || detectWantedArtist(items, q);
    const candidates = rankLearned(
      items.filter((it) => it && !isPreviewItem(it) && (it.downloadUrl || it.previewUrl || it.needsResolve || it.videoId)),
      variant,
      { wantDurationMs },
    );
    const exact = wanted ? candidates.filter((x) => artistMatchesQuery(x.artist, wanted)) : candidates;
    for (const cand of exact.slice(0, 8)) {
      const found = await tryCandidate(cand);
      if (found) return found;
    }
    relaxed.push(...candidates.filter((x) => !exact.includes(x)));
    if (seen.size >= 10) break;
  }
  for (const cand of rankLearned(relaxed, q, { wantDurationMs }).slice(0, 6)) {
    const found = await tryCandidate(cand);
    if (found) return found;
  }
  return null;
}

export { resolveYouTubeItem, searchYouTube, searchYouTubeMusic };

export const SOURCES = [{ id: 'all', label: 'All free sources' }];

export default {
  SOURCES,
  isAudioUrl,
  parseDirectAudioUrl,
  isPreviewItem,
  searchOnline,
  findBestFullTrack,
};
