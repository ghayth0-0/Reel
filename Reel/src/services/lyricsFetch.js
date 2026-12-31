import { getPref, setPref, removePref } from '../store/prefs';
import { saveCustomLyrics } from './backup';

const TIMEOUT_MS = 8000;

function timeoutSignal(ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

async function fetchJson(url, options = {}) {
  const { signal, clear } = timeoutSignal(options.timeout || TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...options, signal });
    if (!res.ok) {
      if (res.status === 404) return { notFound: true };
      return null;
    }
    return await res.json();
  } catch {
    return null;
  } finally {
    clear();
  }
}

function cacheKey(trackId) {
  return `reel-lyrics:${trackId}`;
}

function normalizeTrack(track) {
  const artist = String(track?.artist || track?.artists?.[0]?.name || '').trim();
  const title = String(track?.title || track?.name || '').trim();
  const album = String(track?.album || track?.album_name || '').trim();
  let duration = track?.duration;
  if (duration > 10000) duration = Math.round(duration / 1000);
  duration = duration ? Math.round(duration) : undefined;
  return { artist, title, album, duration };
}

async function tryLrclib(track) {
  const { artist, title, album, duration } = normalizeTrack(track);
  if (!artist || !title) return null;
  const params = new URLSearchParams({
    artist_name: artist,
    track_name: title,
  });
  if (album) params.set('album_name', album);
  if (duration) params.set('duration', String(duration));
  const data = await fetchJson(`https://lrclib.net/api/get?${params.toString()}`, {
    headers: { 'User-Agent': 'Reel/1.0' },
  });
  if (data && !data.notFound && (data.syncedLyrics || data.plainLyrics)) {
    return {
      text: data.syncedLyrics || data.plainLyrics || '',
      synced: !!data.syncedLyrics,
      source: 'LRCLIB',
    };
  }
  const q = encodeURIComponent(`${artist} ${title}`);
  const search = await fetchJson(`https://lrclib.net/api/search?q=${q}`, {
    headers: { 'User-Agent': 'Reel/1.0' },
  });
  if (Array.isArray(search)) {
    const hit = search.find((item) => item?.syncedLyrics) || search.find((item) => item?.plainLyrics);
    if (hit) {
      return {
        text: hit.syncedLyrics || hit.plainLyrics || '',
        synced: !!hit.syncedLyrics,
        source: 'LRCLIB',
      };
    }
  }
  return null;
}

async function tryLyricsOvh(track) {
  const { artist, title } = normalizeTrack(track);
  if (!artist || !title) return null;
  const url = `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`;
  const data = await fetchJson(url);
  if (data && !data.notFound && typeof data.lyrics === 'string' && data.lyrics.trim()) {
    return { text: data.lyrics.trim(), synced: false, source: 'lyrics.ovh' };
  }
  return null;
}

export async function fetchLyrics(track, { force = false } = {}) {
  if (!track?.id) return null;
  const key = cacheKey(track.id);
  if (!force) {
    const cached = getPref(key, null);
    if (cached && typeof cached === 'object' && cached.text) {
      if (!getPref(`lyrics:${track.id}`, null)) saveCustomLyrics(track.id, cached.text);
      return cached;
    }
  }
  let result = null;
  try {
    result = await tryLrclib(track);
  } catch {
    result = null;
  }
  if (!result) {
    try {
      result = await tryLyricsOvh(track);
    } catch {
      result = null;
    }
  }
  if (result && result.text) {
    setPref(key, result);
    saveCustomLyrics(track.id, result.text);
    return result;
  }
  return null;
}

export function clearLyricsCache(trackId) {
  if (!trackId) return;
  removePref(cacheKey(trackId));
}

export function saveLyricsOverride(trackId, text) {
  return saveCustomLyrics(trackId, text);
}
