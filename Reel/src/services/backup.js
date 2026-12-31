import RNFS from 'react-native-fs';
import { getTracks, upsertTrack, upsertTracks, getPlaylists, savePlaylist } from '../store/db';
import { getSettings, setSettings, getPref, setPref } from '../store/prefs';
import { decodeEncryptedBackupEntry, restoreEncryptedBackupEntry } from './vault';
import { useLibrary } from '../store/useLibrary';

const ENC_FORMAT = 'reel-backup-enc';
const PBKDF2_ITERATIONS = 200000;
const SKIP_SETTING_KEYS = new Set(['connectorToken', 'connectorUrl']);

const subtle = () => globalThis.crypto?.subtle || null;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function b64(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < u.length; i += 1) s += String.fromCharCode(u[i]);
  return btoa(s);
}

function unb64(s) {
  const bin = atob(s);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) u[i] = bin.charCodeAt(i);
  return u;
}

function normText(s) {
  return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function trackKey(t) {
  if (t?.external_id) return `ext:${t.external_id}`;
  if (t?.hash) return `hash:${t.hash}`;
  return `meta:${normText(t?.artist)}::${normText(t?.title)}`;
}

export function saveCustomLyrics(trackId, text) {
  if (!trackId) return;
  const clean = String(text || '');
  setPref(`custom_lyrics:${trackId}`, clean);
  setPref(`lyrics:${trackId}`, clean);
}

export function getCustomLyrics(trackId) {
  if (!trackId) return null;
  return getPref(`custom_lyrics:${trackId}`, null);
}

async function deriveAesKey(passphrase, saltBytes, iterations = PBKDF2_ITERATIONS, usages = ['encrypt']) {
  const s = subtle();
  if (!s) throw new Error('WebCrypto is unavailable on this device');
  const baseKey = await s.importKey('raw', encoder.encode(String(passphrase || '')), 'PBKDF2', false, ['deriveKey']);
  return s.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

export async function buildBackupPayload({ includeAudio = false } = {}) {
  const tracks = getTracks();
  const playlists = getPlaylists();
  const keyById = new Map(tracks.map((t) => [t.id, trackKey(t)]));

  const lyrics = {};
  tracks.forEach((t) => {
    const txt = getCustomLyrics(t.id) || getPref(`lyrics:${t.id}`, null);
    if (txt) lyrics[keyById.get(t.id)] = txt;
  });

  const audio = [];
  if (includeAudio) {
    for (const t of tracks) {
      if (!t.encrypted || !t.path) continue;
      try {
        const data = await decodeEncryptedBackupEntry(t.path);
        audio.push({
          key: keyById.get(t.id),
          label: `${t.artist || 'Unknown artist'}::${t.title || 'Untitled'}`,
          format: t.format || 'mp3',
          data,
        });
      } catch {}
    }
  }

  const settings = {};
  const current = getSettings();
  Object.keys(current).forEach((k) => {
    if (!SKIP_SETTING_KEYS.has(k)) settings[k] = current[k];
  });

  return {
    app: 'Reel',
    version: 2,
    exportedAt: Date.now(),
    settings,
    tracks: tracks.map((t) => ({
      id: t.id,
      key: keyById.get(t.id),
      external_id: t.external_id || '',
      title: t.title || '',
      artist: t.artist || '',
      album: t.album || '',
      genre: t.genre || '',
      duration_ms: t.duration_ms || 0,
      format: t.format || '',
      cover_path: t.cover_url || t.cover_path || '',
      cover_url: t.cover_url || '',
      liked: t.liked ? 1 : 0,
      missing: t.missing ? 1 : 0,
    })),
    playlists: playlists.map((p, idx) => ({
      name: p.name,
      source: p.source || 'local',
      external_id: p.external_id || '',
      position: Number.isFinite(p.position) ? p.position : idx,
      tracks: (p.track_ids || []).map((id) => keyById.get(id) || null).filter(Boolean),
    })),
    lyrics,
    audio,
  };
}

export async function encryptBackupPayload(payload, passphrase) {
  if (!passphrase || String(passphrase).length < 4) throw new Error('Use a passphrase of at least 4 characters');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS, ['encrypt']);
  const pt = encoder.encode(JSON.stringify(payload));
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, key, pt);
  return JSON.stringify({
    app: 'Reel',
    format: ENC_FORMAT,
    version: 2,
    kdf: { algorithm: 'PBKDF2', hash: 'SHA-256', iterations: PBKDF2_ITERATIONS, salt: b64(salt) },
    cipher: { name: 'AES-GCM', iv: b64(iv) },
    data: b64(new Uint8Array(ct)),
  });
}

export async function decryptBackupText(text, passphrase) {
  const raw = typeof text === 'string' ? text : JSON.stringify(text);
  const parsed = JSON.parse(raw);
  if (parsed?.format === ENC_FORMAT || (parsed?.kdf && parsed?.cipher && parsed?.data)) {
    if (!passphrase) throw new Error('Enter the backup passphrase to decrypt');
    const iterations = Number(parsed.kdf.iterations) || PBKDF2_ITERATIONS;
    const key = await deriveAesKey(passphrase, unb64(parsed.kdf.salt), iterations, ['decrypt']);
    try {
      const pt = await subtle().decrypt({ name: 'AES-GCM', iv: unb64(parsed.cipher.iv) }, key, unb64(parsed.data));
      return JSON.parse(decoder.decode(pt));
    } catch {
      throw new Error('Wrong passphrase or damaged backup file');
    }
  }
  if (parsed && (Array.isArray(parsed.playlists) || Array.isArray(parsed.tracks))) return parsed;
  throw new Error('This is not a Reel backup file');
}

export async function restoreBackupPayload(data, { restoreSettings = true, restoreAudio = true } = {}) {
  if (!data || typeof data !== 'object') throw new Error('Invalid backup payload');
  const localTracks = getTracks();
  const byId = new Map(localTracks.map((t) => [String(t.id), t]));
  const byExternal = new Map();
  const byMeta = new Map();
  localTracks.forEach((t) => {
    if (t.external_id) byExternal.set(String(t.external_id), t);
    const mk = `meta:${normText(t.artist)}::${normText(t.title)}`;
    if (!byMeta.has(mk)) byMeta.set(mk, t);
  });

  const audioByKey = new Map((data.audio || []).map((a) => [a.key, a]));
  const idMap = new Map();
  const toInsert = [];
  let matchedTracks = 0;
  let audioRestored = 0;
  let placeholders = 0;

  const backupTracks = Array.isArray(data.tracks) ? data.tracks : [];
  const audioExtra = [];
  Object.keys(data.lyrics || {}).forEach(() => {});

  for (const bt of backupTracks) {
    const bk = bt.key || trackKey(bt);
    let found = (bt.id && byId.get(String(bt.id))) ||
      (bt.external_id && byExternal.get(String(bt.external_id))) ||
      byMeta.get(`meta:${normText(bt.artist)}::${normText(bt.title)}`) || null;

    const aud = restoreAudio ? audioByKey.get(bk) : null;
    if (aud && (!found || found.missing || !found.path)) {
      try {
        const vaultId = await restoreEncryptedBackupEntry(aud.data, aud.label || `${bt.artist}::${bt.title}`);
        const id = found ? found.id : (bt.id && !byId.has(String(bt.id)) ? bt.id : `bak_${Date.now()}_${audioRestored}`);
        const row = {
          id,
          title: bt.title || 'Untitled',
          artist: bt.artist || 'Unknown artist',
          album: bt.album || '',
          genre: bt.genre || '',
          duration_ms: bt.duration_ms || 0,
          format: aud.format || bt.format || 'mp3',
          sample_rate: 0,
          bit_depth: 0,
          bitrate: 0,
          path: vaultId,
          cover_path: bt.cover_path || '',
          cover_url: bt.cover_url || bt.cover_path || '',
          hash: '',
          size_bytes: Math.round(aud.data.length * 0.75),
          source: 'backup',
          external_id: bt.external_id || '',
          added_at: Date.now(),
          play_count: 0,
          last_played_at: 0,
          liked: bt.liked ? 1 : 0,
          missing: 0,
          encrypted: 1,
          download_url: '',
          license: '',
        };
        toInsert.push(row);
        byId.set(String(id), row);
        byMeta.set(`meta:${normText(row.artist)}::${normText(row.title)}`, row);
        found = row;
        audioRestored += 1;
        if (bt.key) idMap.set(bk, id);
        continue;
      } catch {}
    }

    if (found) {
      matchedTracks += 1;
      if (bt.liked && !found.liked && !found.missing) {
        upsertTrack({ ...found, liked: 1 });
      }
      if (bt.key) idMap.set(bk, found.id);
    } else {
      const id = (bt.id && !byId.has(String(bt.id))) ? bt.id : `bak_ph_${Math.random().toString(36).slice(2, 10)}`;
      const row = {
        id,
        title: bt.title || 'Untitled',
        artist: bt.artist || 'Unknown artist',
        album: bt.album || '',
        genre: bt.genre || '',
        duration_ms: bt.duration_ms || 0,
        format: bt.format || '',
        sample_rate: 0,
        bit_depth: 0,
        bitrate: 0,
        path: '',
        cover_path: bt.cover_path || '',
        cover_url: bt.cover_url || bt.cover_path || '',
        hash: '',
        size_bytes: 0,
        source: 'backup',
        external_id: bt.external_id || '',
        added_at: Date.now() + placeholders,
        play_count: 0,
        last_played_at: 0,
        liked: bt.liked ? 1 : 0,
        missing: 1,
        encrypted: 0,
        download_url: '',
        license: '',
      };
      toInsert.push(row);
      byId.set(String(id), row);
      byMeta.set(`meta:${normText(row.artist)}::${normText(row.title)}`, row);
      placeholders += 1;
      if (bt.key) idMap.set(bk, id);
    }
  }
  void audioExtra;

  if (toInsert.length) upsertTracks(toInsert);

  let lyricsRestored = 0;
  Object.entries(data.lyrics || {}).forEach(([bk, text]) => {
    const localId = idMap.get(bk);
    if (localId && text) {
      saveCustomLyrics(localId, text);
      lyricsRestored += 1;
    }
  });

  let playlistsRestored = 0;
  const existingPl = getPlaylists();
  (data.playlists || []).forEach((bp, index) => {
    const trackIds = (bp.tracks || []).map((k) => idMap.get(k)).filter(Boolean);
    const found = existingPl.find((p) =>
      (bp.external_id && p.external_id === bp.external_id && p.source === (bp.source || 'local')) ||
      (p.name === bp.name && p.source === (bp.source || 'local')));
    savePlaylist({
      id: found ? found.id : `pl_bak_${Date.now()}_${index}`,
      name: bp.name || `Imported playlist ${index + 1}`,
      source: bp.source || 'local',
      external_id: bp.external_id || '',
      track_ids: trackIds,
      synced_at: Date.now(),
      position: Number.isFinite(bp.position) ? bp.position : index,
    });
    playlistsRestored += 1;
  });

  let settingsRestored = false;
  if (restoreSettings && data.settings && typeof data.settings === 'object') {
    const patch = {};
    Object.keys(data.settings).forEach((k) => {
      if (!SKIP_SETTING_KEYS.has(k)) patch[k] = data.settings[k];
    });
    setSettings(patch);
    settingsRestored = true;
  }

  useLibrary.getState().reload?.();
  return { matchedTracks, audioRestored, placeholders, lyricsRestored, playlistsRestored, settingsRestored };
}

export async function exportEncryptedBackup(passphrase, { includeAudio = false } = {}) {
  const payload = await buildBackupPayload({ includeAudio });
  const text = await encryptBackupPayload(payload, passphrase);
  return text;
}

export async function importEncryptedBackup(text, passphrase, opts = {}) {
  const payload = await decryptBackupText(text, passphrase);
  return restoreBackupPayload(payload, opts);
}

export async function exportBackup() {
  return buildBackupPayload({ includeAudio: false });
}

export async function importBackup(input) {
  if (!input) throw new Error('No backup data provided');
  let data = input;
  if (typeof input === 'string') {
    data = JSON.parse(input);
  } else if (input && typeof input.text === 'function') {
    data = JSON.parse(await input.text());
  }
  if (data?.format === ENC_FORMAT) {
    throw new Error('This backup is encrypted — use Restore with passphrase');
  }
  return restoreBackupPayload(data);
}

export async function saveBackupToDevice(text, filename) {
  const name = filename || `reel-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const dir = `${RNFS.DocumentDirectoryPath}/backups`;
  const localPath = `${dir}/${name}`;
  await RNFS.mkdir(dir);
  await RNFS.writeFile(localPath, text, 'utf8');

  let externalUri = '';
  if (globalThis.Capacitor?.isNativePlatform?.()) {
    try {
      const { Filesystem, Directory } = await import('@capacitor/filesystem');
      const res = await Filesystem.writeFile({
        path: `Reel Backups/${name}`,
        data: b64(encoder.encode(text)),
        directory: Directory.Documents,
        recursive: true,
      });
      externalUri = res?.uri || '';
    } catch {}
  } else if (typeof document !== 'undefined') {
    try {
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
    } catch {}
  }
  return { path: localPath, name, uri: externalUri };
}

export async function listSavedBackups() {
  const dir = `${RNFS.DocumentDirectoryPath}/backups`;
  try {
    const files = await RNFS.readDir(dir);
    const out = [];
    for (const f of files) {
      const isFile = typeof f.isFile === 'function' ? f.isFile() : (f.isFile !== false && !f.isDirectory);
      if (!isFile) continue;
      if (!/\.(json|reel|txt|bak)$/i.test(f.name)) continue;
      const st = await RNFS.stat(f.path).catch(() => null);
      out.push({ name: f.name, path: f.path, size: st?.size || 0, mtime: st?.mtime || 0 });
    }
    return out.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
  } catch {
    return [];
  }
}

export async function readSavedBackup(path) {
  return RNFS.readFile(path, 'utf8');
}
