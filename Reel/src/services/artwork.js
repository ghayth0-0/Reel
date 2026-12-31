import RNFS from 'react-native-fs';

const TIMEOUT_MS = 8000;

function timeoutSignal(ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

function safeId(track) {
  const raw = String(track?.id || track?.external_id || `${track?.artist || ''}-${track?.title || ''}`);
  return raw.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'cover';
}

function coversDir() {
  return `${RNFS.DocumentDirectoryPath}/covers`;
}

async function ensureDir(dir) {
  const ok = await RNFS.exists(dir);
  if (!ok) await RNFS.mkdir(dir);
}

async function fetchJson(url, options = {}) {
  const { signal, clear } = timeoutSignal(options.timeout || TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...options, signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clear();
  }
}

async function downloadToFile(url, destPath, options = {}) {
  const { signal, clear } = timeoutSignal(options.timeout || TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...options, signal });
    if (!res.ok) return false;
    const buffer = await res.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    const base64 = globalThis.btoa(binary);
    await RNFS.writeFile(destPath, base64, 'base64');
    return true;
  } catch {
    return false;
  } finally {
    clear();
  }
}

function normalizeTrack(track) {
  const artist = String(track?.artist || track?.artists?.[0]?.name || '').trim();
  const title = String(track?.title || track?.name || '').trim();
  const album = String(track?.album || track?.album_name || '').trim();
  return { artist, title, album };
}

async function tryItunes(track) {
  const { artist, title } = normalizeTrack(track);
  if (!artist && !title) return null;
  const term = encodeURIComponent(`${artist} ${title}`.trim());
  const data = await fetchJson(`https://itunes.apple.com/search?term=${term}&media=music&limit=1`);
  const item = data?.results?.[0];
  const art = item?.artworkUrl100;
  if (!art) return null;
  return art.replace(/100x100bb\./, '1000x1000bb.');
}

async function tryMusicBrainz(track) {
  const { artist, title, album } = normalizeTrack(track);
  if (!artist && !title) return null;
  const queryParts = [];
  if (artist) queryParts.push(`artist:${JSON.stringify(artist)}`);
  const releaseTerm = album || title;
  if (releaseTerm) queryParts.push(`release:${JSON.stringify(releaseTerm)}`);
  const q = encodeURIComponent(queryParts.join(' AND '));
  const data = await fetchJson(`https://musicbrainz.org/ws/2/release/?query=${q}&fmt=json&limit=1`, {
    headers: { 'User-Agent': 'Reel/1.0 (offline music player)' },
  });
  const mbid = data?.releases?.[0]?.id;
  if (!mbid) return null;
  return `https://coverartarchive.org/release/${mbid}/front-500`;
}

export async function fetchArtwork(track, { force = false } = {}) {
  if (!track) return null;
  if (!force && track.cover_path) {
    try {
      if (await RNFS.exists(track.cover_path)) return track.cover_path;
    } catch {
      return track.cover_path;
    }
  }
  const dir = coversDir();
  const dest = `${dir}/${safeId(track)}.jpg`;
  try {
    await ensureDir(dir);
  } catch {
    return null;
  }
  if (!force) {
    try {
      if (await RNFS.exists(dest)) return dest;
    } catch {}
  }
  const sources = [];
  if (track.cover_url) sources.push(async () => track.cover_url);
  sources.push(tryItunes, tryMusicBrainz);
  for (const fn of sources) {
    let url = null;
    try {
      url = await fn(track);
    } catch {
      url = null;
    }
    if (!url) continue;
    const ok = await downloadToFile(url, dest, {
      headers: { 'User-Agent': 'Reel/1.0 (offline music player)' },
    });
    if (ok) {
      try {
        if (await RNFS.exists(dest)) return dest;
      } catch {}
    }
  }
  return null;
}
