import RNFS, { readBlobFile } from 'react-native-fs';
import { getJobs, getTracks, saveJob, upsertTrack } from '../store/db';
import { useLibrary } from '../store/useLibrary';
import { makeId, extensionOf, quickHash } from './scanner';
import { encryptToVault, isVaultEnabled, vaultLabel } from './vault';

const active = new Map();
const lastJobWrite = new Map();

const safe = (s) => String(s || '').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 48);

function friendlyStatus(status) {
  const code = Number(status);
  if (code === 401 || code === 403) return "Couldn't download this song (source blocked the request)";
  if (code === 404) return "Couldn't download this song (audio not found)";
  if (code >= 500) return "Couldn't download this song (source temporarily unavailable)";
  return "Couldn't download this song";
}

function friendlyError(err) {
  const raw = String(err?.message || '');
  if (/^HTTP\s*\d+/i.test(raw) || /\b(401|403|404|500|502|503)\b/.test(raw)) return friendlyStatus(raw.match(/\d+/)?.[0]);
  if (/no valid audio url|empty audio file/i.test(raw)) return "Couldn't download this song (no playable audio)";
  if (/abort|cancel/i.test(raw)) return 'Cancelled';
  return raw || "Couldn't download this song";
}

function base64ToBlob(b64, type = '') {
  const clean = String(b64 || '').replace(/\s/g, '');
  if (!clean) return null;
  try {
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type });
  } catch {
    return null;
  }
}

async function nativeHttpBlob(url, headers = {}, onProgress, signal) {
  const { Capacitor, CapacitorHttp } = await import('@capacitor/core');
  if (!Capacitor?.isNativePlatform?.() || !CapacitorHttp?.get) return null;
  const res = await CapacitorHttp.get({
    url,
    headers: headers || {},
    responseType: 'blob',
    connectTimeout: 15000,
    readTimeout: 90000,
    shouldEncodeUrlParams: false,
  });
  if (signal?.aborted) {
    const e = new Error('Cancelled');
    e.cancelled = true;
    throw e;
  }
  const status = Number(res?.status || 0);
  if (status < 200 || status >= 300) throw new Error(friendlyStatus(status));
  const contentType = String(res?.headers?.['content-type'] || res?.headers?.['Content-Type'] || '');
  const data = res?.data;
  let blob = null;
  if (typeof data === 'string') blob = /^data:/i.test(data) ? await blobFromAny(data) : base64ToBlob(data, contentType);
  else if (data instanceof Blob) blob = data;
  else if (data && typeof data === 'object' && typeof data.arrayBuffer === 'function') blob = await blobFromAny(data);
  if (!blob || !blob.size) throw new Error("Couldn't download this song (empty audio file)");
  const total = Number(res?.headers?.['content-length'] || res?.headers?.['Content-Length'] || 0) || blob.size;
  onProgress?.({ bytes: blob.size, total });
  return blob;
}

async function saveCover(trackId, coverUrl) {
  if (!coverUrl) return { cover_path: '', cover_url: '' };
  try {
    let blob = null;
    try { blob = await nativeHttpBlob(coverUrl); } catch {}
    if (!blob) {
      blob = await fetch(coverUrl).then((r) => {
        if (!r.ok) throw new Error('cover');
        return r.blob();
      });
    }
    const p = RNFS.DocumentDirectoryPath + '/covers/' + safe(trackId) + '.jpg';
    await RNFS.writeFile(p, blob);
    return { cover_path: p, cover_url: coverUrl };
  } catch {
    return { cover_path: '', cover_url: coverUrl };
  }
}

function writeJobThrottled(job, force = false) {
  const now = Date.now();
  const last = lastJobWrite.get(job.id) || 0;
  if (!force && now - last < 350) return;
  lastJobWrite.set(job.id, now);
  saveJob(job);
  if (force) useLibrary.getState().reload();
}

async function blobFromAny(input) {
  if (input instanceof Blob) return input;
  if (input && typeof input === 'object' && typeof input.arrayBuffer === 'function') {
    const ab = await input.arrayBuffer();
    return new Blob([ab]);
  }
  if (typeof input === 'string' && /^data:/i.test(input)) {
    const res = await fetch(input);
    return await res.blob();
  }
  return null;
}

async function downloadToBlob(url, headers, onProgress, signal) {
  const res = await fetch(url, { headers: headers || {}, signal });
  if (!res.ok) throw new Error(friendlyStatus(res.status));
  const total = Number(res.headers.get('content-length') || 0);
  const reader = res.body?.getReader?.();
  if (!reader) {
    const blob = await res.blob();
    onProgress?.({ bytes: blob.size, total: total || blob.size });
    return { blob, total: total || blob.size };
  }
  const chunks = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.length;
      onProgress?.({ bytes: received, total });
    }
  }
  return { blob: new Blob(chunks), total: total || received };
}

function guessExt(item, url, blob) {
  const fromItem = String(item?.format || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const fromUrl = extensionOf(url);
  const fromType = String(blob?.type || '').split('/').pop()?.split(';')[0]?.toLowerCase() || '';
  const typeMap = { mpeg: 'mp3', 'x-m4a': 'm4a', 'mp4': 'm4a', 'ogg': 'ogg', 'flac': 'flac', 'wav': 'wav', 'wave': 'wav', 'x-wav': 'wav', 'opus': 'opus', 'aac': 'aac' };
  const t = typeMap[fromType] || fromType;
  return (fromItem || fromUrl || t || 'mp3').replace(/^mpeg$/, 'mp3');
}

export function isPreviewItem(item) {
  return /preview/i.test(String(item?.license || '') + ' ' + String(item?.source || '') + ' ' + String(item?.genre || '')) || item?.isPreview === true;
}

export async function startDownload(item, onProgress) {
  const jobId = item.jobId || makeId('dl');
  const url = item.downloadUrl || item.url || item.previewUrl;
  if (!url || !/^https?:|^blob:|^data:/i.test(url)) throw new Error("Couldn't download this song (no playable audio)");
  const partPath = RNFS.CachesDirectoryPath + '/dl/' + jobId + '.part';
  await RNFS.mkdir(RNFS.CachesDirectoryPath + '/dl').catch(() => {});
  const job = {
    id: jobId,
    source: item.source || 'online',
    track_id: item.id || '',
    uri: url,
    status: 'downloading',
    progress: 0,
    bytes: 0,
    error: '',
    created_at: Date.now(),
  };
  saveJob(job);
  const controller = new AbortController();
  active.set(jobId, { cancelled: false, handle: null, controller });
  useLibrary.getState().reload();

  const markCancelled = () => {
    const e = new Error('Cancelled');
    e.cancelled = true;
    return e;
  };

  try {
    let blob = null;
    let bytesWritten = 0;
    const state = active.get(jobId);

    // 1) Native CapacitorHttp: same HTTP client as Innertube search, bypasses WebView CORS
    if (/^https?:/i.test(url)) {
      try {
        writeJobThrottled({ ...job, status: 'downloading', progress: 0.12, bytes: 0 });
        onProgress?.({ jobId, progress: 0.12, bytes: 0, total: Number(item.size_bytes) || 0 });
        blob = await nativeHttpBlob(url, item.headers || {}, ({ bytes, total }) => {
          if (state?.cancelled) return;
          bytesWritten = bytes || 0;
          const progress = total > 0 ? Math.min(0.95, bytesWritten / total) : 0.9;
          writeJobThrottled({ ...job, status: 'downloading', progress, bytes: bytesWritten });
          onProgress?.({ jobId, progress, bytes: bytesWritten, total: total || 0 });
        }, controller.signal);
        if (state?.cancelled) throw markCancelled();
      } catch (err) {
        if (state?.cancelled || err?.cancelled || /abort|cancel/i.test(String(err?.message || ''))) throw markCancelled();
        blob = null;
      }
    }

    // 2) RNFS.downloadFile fallback for http(s) URLs
    if (!blob && /^https?:/i.test(url)) {
      try {
        const handle = RNFS.downloadFile({
          fromUrl: url,
          toFile: partPath,
          headers: item.headers || {},
          progress: ({ bytesWritten: bw, contentLength }) => {
            if (state?.cancelled) return;
            bytesWritten = bw || 0;
            const progress = contentLength > 0 ? Math.min(0.99, bytesWritten / contentLength) : 0;
            writeJobThrottled({ ...job, status: 'downloading', progress, bytes: bytesWritten });
            onProgress?.({ jobId, progress, bytes: bytesWritten, total: contentLength || 0 });
          },
        });
        state.handle = handle;
        if (state?.cancelled) {
          if (handle?.cancel) handle.cancel();
          throw markCancelled();
        }
        const result = await (handle?.promise || handle);
        if (state?.cancelled) throw markCancelled();
        if (result?.statusCode && (result.statusCode < 200 || result.statusCode >= 300)) {
          throw new Error(friendlyStatus(result.statusCode));
        }
        blob = await readBlobFile(partPath);
        if (state?.cancelled) throw markCancelled();
      } catch (err) {
        if (state?.cancelled || err?.cancelled || /abort|cancel/i.test(String(err?.message || ''))) throw markCancelled();
        blob = null;
      }
    }

    // 3) Fetch fallback (CORS-enabled sources, blob:/data: URLs)
    if (!blob) {
      const fetched = await downloadToBlob(url, item.headers || {}, ({ bytes, total }) => {
        if (state?.cancelled) return;
        bytesWritten = bytes || 0;
        const progress = total > 0 ? Math.min(0.99, bytesWritten / total) : 0;
        writeJobThrottled({ ...job, status: 'downloading', progress, bytes: bytesWritten });
        onProgress?.({ jobId, progress, bytes: bytesWritten, total: total || 0 });
      }, controller.signal);
      blob = fetched.blob;
      bytesWritten = fetched.total || blob?.size || bytesWritten;
    }

    if (state?.cancelled) throw markCancelled();
    blob = await blobFromAny(blob);
    if (!blob || !blob.size) throw new Error("Couldn't download this song (no playable audio)");

    const ext = guessExt(item, url, blob);
    const artist = item.artist || 'Unknown artist';
    const title = item.title || 'Untitled';
    const vault = isVaultEnabled();
    let path;
    let encrypted = 0;
    let size = blob.size;
    if (vault) {
      const enc = await encryptToVault(blob, vaultLabel(artist, title));
      path = enc.id;
      encrypted = 1;
      size = enc.size;
    } else {
      path = RNFS.DocumentDirectoryPath + '/downloads/' + jobId + '.' + ext;
      await RNFS.mkdir(RNFS.DocumentDirectoryPath + '/downloads').catch(() => {});
      await RNFS.writeFile(path, blob);
    }
    await RNFS.unlink(partPath).catch(() => {});

    const linkId = item.linkTrackId && String(item.linkTrackId) !== String(item.id) ? item.linkTrackId : '';
    const id = linkId || item.id || makeId('t');
    const cover = item.coverUrl || item.cover_url
      ? await saveCover(id, item.coverUrl || item.cover_url)
      : { cover_path: item.cover_path || '', cover_url: item.cover_url || '' };
    const isPreview = isPreviewItem(item);
    const hash = !encrypted ? await quickHash(path) : '';
    const existing = getTracks().find((t) => t.id === id);
    const track = {
      id,
      title,
      artist,
      album: item.album || existing?.album || '',
      genre: isPreview ? 'Preview' : (item.genre || existing?.genre || ''),
      duration_ms: item.duration_ms || existing?.duration_ms || 0,
      format: ext.toUpperCase(),
      path,
      encrypted,
      size_bytes: size,
      source: 'downloaded',
      external_id: item.external_id || item.externalId || existing?.external_id || '',
      download_url: url,
      license: item.license || existing?.license || '',
      cover_path: cover.cover_path || existing?.cover_path || '',
      cover_url: cover.cover_url || item.cover_url || existing?.cover_url || '',
      hash,
      added_at: existing?.added_at || Date.now(),
      missing: 0,
      liked: existing?.liked ?? (item.liked || 0),
      play_count: existing?.play_count || 0,
      last_played_at: existing?.last_played_at || 0,
    };
    upsertTrack(track);
    saveJob({ ...job, status: 'done', progress: 1, bytes: size, track_id: id });
    active.delete(jobId);
    useLibrary.getState().reload();
    onProgress?.({ jobId, status: 'done', progress: 1, trackId: id });
    return { id, path, encrypted, size, cover };
  } catch (err) {
    active.delete(jobId);
    await RNFS.unlink(partPath).catch(() => {});
    const cancelled = !!(err?.cancelled || err?.name === 'AbortError' || /abort|cancel/i.test(String(err?.message || '')));
    const message = friendlyError(err);
    writeJobThrottled({ ...job, status: cancelled ? 'cancelled' : 'error', error: cancelled ? '' : message }, true);
    onProgress?.({ jobId, status: cancelled ? 'cancelled' : 'error', error: cancelled ? '' : message });
    if (cancelled) throw markCancelled();
    throw new Error(message);
  }
}

export function cancelDownload(jobId) {
  const entry = active.get(jobId);
  if (!entry) return false;
  entry.cancelled = true;
  try { entry.controller?.abort?.(); } catch {}
  if (entry.handle?.cancel) entry.handle.cancel();
  else RNFS.stopDownload(entry.handle?.jobId || jobId);
  saveJob({ id: jobId, source: 'online', status: 'cancelled', progress: 0, created_at: Date.now() });
  active.delete(jobId);
  useLibrary.getState().reload();
  return true;
}

export async function runDownloads(items, { concurrency = 2, onProgress } = {}) {
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) {
      const item = items[cursor];
      cursor += 1;
      try { await startDownload(item, onProgress); } catch {}
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, () => worker()));
}

export async function downloadPickedFile(file, name) {
  const blob = await blobFromAny(file);
  if (!blob) return null;
  const path = await RNFS.savePickedFile(blob, name);
  const ext = extensionOf(name) || extensionOf(path) || 'mp3';
  return {
    path,
    size_bytes: blob.size,
    format: ext.toUpperCase(),
    hash: await quickHash(path),
  };
}

export { getJobs };
