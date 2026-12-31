import RNFS, { readBlobFile } from 'react-native-fs';
import { NativeModules } from 'react-native';
import { deleteTracks, upsertTrack } from '../store/db';
import { useLibrary } from '../store/useLibrary';
import { deleteVaultFile, encryptToVault, isVaultEnabled, isVaultId, preparePlayback, vaultLabel } from './vault';
import { makeId, quickHash } from './scanner';
import TrackPlayer from 'react-native-track-player';

async function removeTracksFromQueue(ids) {
  try {
    const q = await TrackPlayer.getQueue();
    const gone = q.map((t, i) => (ids.includes(String(t.id)) ? i : -1)).filter((i) => i >= 0).sort((a, b) => b - a);
    if (gone.length) await TrackPlayer.remove(gone);
  } catch {}
}

export function getStorageStats(tracks) {
  const byFormat = {};
  const byHash = new Map();
  let total = 0;
  let downloaded = 0;
  let missing = 0;

  tracks.forEach((t) => {
    if (t.missing) {
      missing += 1;
      return;
    }
    const size = Number(t.size_bytes) || 0;
    const fmt = t.format || 'UNKNOWN';
    total += size;
    byFormat[fmt] = (byFormat[fmt] || 0) + size;
    if (t.source === 'downloaded') downloaded += size;
    if (t.hash) {
      if (!byHash.has(t.hash)) byHash.set(t.hash, []);
      byHash.get(t.hash).push(t);
    }
  });

  const duplicates = [];
  let duplicateBytes = 0;
  byHash.forEach((group) => {
    if (group.length > 1) {
      const sorted = [...group].sort((a, b) => (a.added_at || 0) - (b.added_at || 0));
      duplicates.push(sorted);
      for (let i = 1; i < sorted.length; i += 1) {
        duplicateBytes += Number(sorted[i].size_bytes) || 0;
      }
    }
  });

  const formats = Object.entries(byFormat)
    .map(([name, bytes]) => ({ name, bytes }))
    .sort((a, b) => b.bytes - a.bytes);

  return { total, byFormat: formats, duplicates, duplicateBytes, downloaded, missing };
}

export async function removeTrackFiles(track) {
  if (!track?.path) return;
  if (track.encrypted || isVaultId(track.path)) {
    await deleteVaultFile(track.path).catch(() => {});
  } else {
    await RNFS.unlink(track.path).catch(() => {});
  }
  await RNFS.unlink(`${track.path}.part`).catch(() => {});
}

export async function removeDuplicates(duplicates) {
  let removed = 0;
  const ids = [];
  const groups = Array.isArray(duplicates) ? duplicates : [];
  for (const group of groups) {
    for (let i = 1; i < group.length; i += 1) {
      const track = group[i];
      if (!track?.id) continue;
      ids.push(String(track.id));
      await removeTrackFiles(track);
      removed += 1;
    }
  }
  deleteTracks(ids);
  await removeTracksFromQueue(ids);
  useLibrary.getState().reload();
  return removed;
}

export async function evictDownloaded(tracks, keepIds = []) {
  const keep = new Set(keepIds.map(String));
  let removed = 0;
  const ids = [];
  for (const t of tracks || []) {
    if ((t.source === 'downloaded' || (!!t.download_url && t.source !== 'local')) && !keep.has(String(t.id))) {
      ids.push(String(t.id));
      await removeTrackFiles(t);
      removed += 1;
    }
  }
  deleteTracks(ids);
  await removeTracksFromQueue(ids);
  useLibrary.getState().reload();
  return removed;
}

export function hasNativeEncoder() {
  return !!NativeModules.ReelEncoder;
}

export async function readTrackBlob(track) {
  if (!track) return null;
  const url = await preparePlayback(track);
  if (url) {
    const r = await fetch(url);
    if (r.ok) return await r.blob();
  }
  return readBlobFile(track.path).catch(() => null);
}

function encodeWavBuffer(audioBuffer) {
  const numCh = Math.min(2, audioBuffer.numberOfChannels || 1);
  const rate = audioBuffer.sampleRate || 44100;
  const len = audioBuffer.length;
  const bytesPerSample = 2;
  const blockAlign = numCh * bytesPerSample;
  const dataSize = len * blockAlign;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i += 1) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numCh, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  const channels = Array.from({ length: numCh }, (_, c) => audioBuffer.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < len; i += 1) {
    for (let c = 0; c < numCh; c += 1) {
      const s = Math.max(-1, Math.min(1, channels[c][i] || 0));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([buf], { type: 'audio/wav' });
}

async function recordOpusBuffer(audioBuffer, bitrate = 192) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC();
  const dest = ctx.createMediaStreamDestination();
  const src = ctx.createBufferSource();
  src.buffer = audioBuffer;
  src.connect(dest);
  const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
  const rec = new MediaRecorder(dest.stream, { mimeType, audioBitsPerSecond: bitrate * 1000 });
  const chunks = [];
  const done = new Promise((res, rej) => {
    rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
    rec.onstop = () => res(new Blob(chunks, { type: mimeType }));
    rec.onerror = rej;
  });
  rec.start(250);
  src.start(0);
  await new Promise((res) => { src.onended = res; });
  if (rec.state !== 'inactive') rec.stop();
  const blob = await done;
  await ctx.close().catch(() => {});
  return blob;
}

export async function convertTrack(track, mode, bitrate = 192) {
  const encoder = NativeModules.ReelEncoder;
  if (encoder && !track.encrypted && !isVaultEnabled()) {
    const method = mode === 'flac' ? 'packWavToFlac' : 'encodeOpus';
    if (!encoder[method]) throw new Error('Encoder mode unsupported on this Android version');
    const result = mode === 'flac'
      ? await encoder.packWavToFlac(track.path)
      : await encoder.encodeOpus(track.path, bitrate);
    if (!result?.path) throw new Error(result?.error || 'Conversion failed');
    const stat = await RNFS.stat(result.path);
    const updated = {
      ...track,
      id: track.id,
      path: result.path,
      encrypted: 0,
      size_bytes: Number(stat.size) || 0,
      format: mode === 'flac' ? 'FLAC' : 'OPUS',
      bitrate: Number(result.bitrate) || bitrate * 1000,
      sample_rate: Number(result.sample_rate) || 0,
      hash: await quickHash(result.path),
    };
    upsertTrack(updated);
    if (track.path && track.path !== updated.path) await removeTrackFiles(track);
    useLibrary.getState().reload();
    return { ...updated, note: mode === 'flac' ? 'Saved as FLAC' : 'Saved as Opus audio' };
  }

  const srcBlob = await readTrackBlob(track);
  if (!srcBlob) throw new Error('Audio file could not be read');
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) throw new Error('Web Audio unavailable');
  const ctx = new AC();
  let audioBuffer;
  try {
    const raw = await srcBlob.arrayBuffer();
    audioBuffer = await ctx.decodeAudioData(raw.slice(0));
  } finally {
    await ctx.close().catch(() => {});
  }

  let outBlob;
  let outExt;
  let outFormat;
  if (mode === 'opus' && typeof MediaRecorder !== 'undefined') {
    try {
      outBlob = await recordOpusBuffer(audioBuffer, bitrate);
      outExt = 'webm';
      outFormat = 'OPUS';
    } catch {
      outBlob = null;
    }
  }
  if (!outBlob) {
    outBlob = encodeWavBuffer(audioBuffer);
    outExt = 'wav';
    outFormat = 'WAV';
  }

  const id = makeId('conv');
  let newPath;
  let encrypted = 0;
  let size = outBlob.size;
  if (isVaultEnabled() || track.encrypted) {
    const enc = await encryptToVault(outBlob, vaultLabel(track.artist, track.title));
    newPath = enc.id;
    encrypted = 1;
    size = enc.size;
  } else {
    newPath = `${RNFS.DocumentDirectoryPath}/music/${id}.${outExt}`;
    await RNFS.mkdir(`${RNFS.DocumentDirectoryPath}/music`);
    await RNFS.writeFile(newPath, outBlob);
  }

  const updated = {
    ...track,
    id: track.id,
    path: newPath,
    encrypted,
    size_bytes: size,
    format: outFormat,
    bitrate: outFormat === 'OPUS' ? bitrate * 1000 : Math.round(audioBuffer.sampleRate * Math.min(2, audioBuffer.numberOfChannels) * 16),
    sample_rate: audioBuffer.sampleRate,
    duration_ms: Math.round(audioBuffer.duration * 1000) || track.duration_ms,
    hash: encrypted ? '' : await quickHash(newPath),
  };
  upsertTrack(updated);
  await removeTrackFiles(track);
  useLibrary.getState().upsertTrack(updated);
  useLibrary.getState().reload();
  return { ...updated, note: outFormat === 'WAV' ? 'Saved as lossless WAV (16-bit PCM)' : 'Saved as Opus audio' };
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
