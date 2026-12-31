import { PermissionsAndroid, Platform, NativeModules } from 'react-native';
import DocumentPicker from 'react-native-document-picker';
import RNFS, { readBlobFile } from 'react-native-fs';
import { getPref, setPref } from '../store/prefs';

const AUDIO_EXT = ['mp3', 'm4a', 'mp4', 'flac', 'opus', 'ogg', 'wav', 'aac', 'oga', 'aiff'];
function getMusicDir() {
  try {
    return `${RNFS.DocumentDirectoryPath}/music`;
  } catch {
    return '/music';
  }
}

export async function ensureMusicDir() {
  const MUSIC_DIR = getMusicDir();
  if (!(await RNFS.exists(MUSIC_DIR))) {
    await RNFS.mkdir(MUSIC_DIR);
  }
  return MUSIC_DIR;
}

export async function requestAudioPermissions() {
  if (Platform.OS !== 'android') return true;
  const grants = [];
  if (Platform.Version >= 33) {
    grants.push(PermissionsAndroid.PERMISSIONS.READ_MEDIA_AUDIO);
    grants.push(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  } else {
    grants.push(PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE);
  }
  const result = await PermissionsAndroid.requestMultiple(grants);
  return Object.values(result).every((v) => v === PermissionsAndroid.RESULTS.GRANTED);
}

export function parseFilename(name) {
  const clean = String(name || '').replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const parts = clean.split(/\s+[-–—]\s+/);
  if (parts.length >= 2) {
    return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() };
  }
  return { artist: 'Unknown artist', title: clean || 'Untitled' };
}

export function extensionOf(path) {
  const m = String(path || '').toLowerCase().match(/\.([a-z0-9]+)(?:\?|$)/);
  return m ? m[1] : '';
}

export function isAudioPath(path) {
  return AUDIO_EXT.includes(extensionOf(path));
}

export function makeId(prefix = 't') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export async function quickHash(path, limit = 262144) {
  try {
    const blob = await readBlobFile(path);
    let h = 2166136261;
    if (blob) {
      const bytes = new Uint8Array(await blob.slice(0, limit).arrayBuffer());
      for (let i = 0; i < bytes.length; i += 1) {
        h ^= bytes[i];
        h = Math.imul(h, 16777619);
      }
      return (h >>> 0).toString(16) + String(bytes.length);
    }
    const text = await RNFS.readFile(path, 'utf8');
    const content = String(text || '').slice(0, limit);
    for (let i = 0; i < content.length; i += 1) {
      h ^= content.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16) + String(content.length);
  } catch {
    return `${path}:${Date.now()}`;
  }
}

function mapNativeTrack(raw) {
  const path = raw.path || '';
  const parsed = parseFilename(raw.display_name || path.split('/').pop());
  const ext = extensionOf(path);
  return {
    id: `t_${raw.id || quickHashSync(path)}`,
    title: raw.title || parsed.title,
    artist: raw.artist || parsed.artist,
    album: raw.album || 'Unknown album',
    genre: raw.genre || '',
    duration_ms: Number(raw.duration_ms) || 0,
    format: (raw.mime_type || ext).toUpperCase().replace('AUDIO/', ''),
    sample_rate: Number(raw.sample_rate) || 0,
    bit_depth: Number(raw.bit_depth) || 0,
    bitrate: Number(raw.bitrate) || 0,
    path,
    cover_path: raw.cover_path || '',
    hash: '',
    size_bytes: Number(raw.size_bytes) || 0,
    source: 'local',
    external_id: '',
    added_at: Number(raw.date_added) || Date.now(),
    play_count: 0,
    last_played_at: 0,
    liked: 0,
    missing: 0,
  };
}

function quickHashSync(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export async function scanDeviceMusic() {
  const native = NativeModules.ReelScanner;
  if (!native?.getDeviceTracks) return [];
  const allowed = await requestAudioPermissions();
  if (!allowed) return [];
  let raws = [];
  try {
    raws = await native.getDeviceTracks();
  } catch {
    raws = [];
  }
  const tracks = raws.map(mapNativeTrack).filter((t) => t.path && isAudioPath(t.path));
  const seen = new Set();
  return tracks.filter((t) => {
    if (seen.has(t.path)) return false;
    seen.add(t.path);
    return true;
  });
}

export async function pickAudioFiles() {
  try {
    const res = await DocumentPicker.pick({
      type: [DocumentPicker.types.audio, 'public.audio', 'audio/*'],
      allowMultiSelection: true,
      copyTo: 'cachesDirectory',
    });
    return Array.isArray(res) ? res : [res];
  } catch (err) {
    if (DocumentPicker.isCancel(err)) return [];
    throw err;
  }
}

export async function pickMusicFolder() {
  try {
    return await DocumentPicker.pickDirectory();
  } catch (err) {
    if (DocumentPicker.isCancel(err)) return null;
    throw err;
  }
}

function probeAudioDuration(path) {
  return new Promise((resolve) => {
    try {
      const a = new Audio();
      let done = false;
      const finish = (ms) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { a.src = ''; a.load(); } catch {}
        resolve(ms);
      };
      const timer = setTimeout(() => finish(0), 3500);
      a.preload = 'metadata';
      a.onloadedmetadata = () => finish(isFinite(a.duration) ? Math.round(a.duration * 1000) : 0);
      a.onerror = () => finish(0);
      const url = RNFS.getFileUrl(path) || (path.startsWith('file://') || path.startsWith('blob:') ? path : `file://${path}`);
      a.src = url;
    } catch { resolve(0); }
  });
}

export async function importPickedFiles(uris, onProgress) {
  await ensureMusicDir();
  const native = NativeModules.ReelScanner;
  const base = Date.now();
  const list = Array.isArray(uris) ? uris : [];
  const tracks = await Promise.all(list.map(async (item, i) => {
    const src = item.fileCopyUri || item.uri;
    const name = item.name || String(src || '').split('/').pop() || '';
    if (!src || (!isAudioPath(src) && !isAudioPath(name))) return null;
    const id = makeId('t');
    const ext = extensionOf(name) || extensionOf(src) || 'mp3';
    const dest = `${getMusicDir()}/${id}.${ext}`;
    if (src !== dest) await RNFS.copyFile(src, dest);
    if (String(src).startsWith(`${RNFS.DocumentDirectoryPath}/picked/`)) {
      await RNFS.unlink(src).catch(() => {});
    }
    let info = {};
    if (native?.getAudioInfo) {
      try { info = await native.getAudioInfo(dest); } catch { info = {}; }
    }
    const parsed = parseFilename(name);
    const stat = await RNFS.stat(dest);
    let durationMs = Number(info.duration_ms) || 0;
    if (!durationMs) durationMs = await probeAudioDuration(dest);
    const hash = await quickHash(dest);
    if (onProgress) onProgress(i + 1, list.length);
    return {
      id,
      title: info.title || parsed.title,
      artist: info.artist || parsed.artist,
      album: info.album || 'Unknown album',
      genre: info.genre || '',
      duration_ms: durationMs,
      format: ext.toUpperCase(),
      sample_rate: Number(info.sample_rate) || 0,
      bit_depth: 0,
      bitrate: Number(info.bitrate) || 0,
      path: dest,
      cover_path: info.cover_path || '',
      hash,
      size_bytes: Number(stat.size) || Number(item.size) || 0,
      source: 'local',
      external_id: '',
      added_at: base + i,
      play_count: 0,
      last_played_at: 0,
      liked: 0,
      missing: 0,
      encrypted: 0,
      download_url: '',
      license: '',
      cover_url: '',
    };
  }));
  return tracks.filter(Boolean);
}

export async function getLyrics(track) {
  const key = `lyrics:${track.id}`;
  const cached = getPref(key, null);
  if (cached) return cached;
  const native = NativeModules.ReelScanner;
  if (native?.getLyricsForFile && track.path) {
    try {
      const text = await native.getLyricsForFile(track.path);
      if (text) {
        setPref(key, text);
        return text;
      }
    } catch {
    }
  }
  try {
    const dir = track.path.substring(0, track.path.lastIndexOf('/'));
    const base = track.path.split('/').pop().replace(/\.[^.]+$/, '');
    const candidates = [`${dir}/${base}.lrc`, `${dir}/Lyrics/${base}.lrc`, `/storage/emulated/0/Music/Lyrics/${base}.lrc`];
    for (const c of candidates) {
      if (await RNFS.exists(c)) {
        const text = await RNFS.readFile(c, 'utf8');
        setPref(key, text);
        return text;
      }
    }
  } catch {
  }
  return null;
}

export async function saveLyrics(track, text) {
  setPref(`lyrics:${track.id}`, text);
}

export default {
  requestAudioPermissions,
  scanDeviceMusic,
  pickAudioFiles,
  pickMusicFolder,
  importPickedFiles,
  getLyrics,
  saveLyrics,
  parseFilename,
  extensionOf,
  quickHash,
  makeId,
};
