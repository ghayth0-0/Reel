const mem = new Map();
const urlCache = new Map();
const pathIndex = new Set();
const activeDownloads = new Map();
const INDEX_KEY = 'reel-fs-index-v1';

function loadIndex() {
  try {
    const arr = JSON.parse(localStorage.getItem(INDEX_KEY) || '[]');
    arr.forEach((p) => pathIndex.add(p));
  } catch {}
}
loadIndex();

function rememberPath(p) {
  if (pathIndex.has(p)) return;
  pathIndex.add(p);
  try { localStorage.setItem(INDEX_KEY, JSON.stringify([...pathIndex].slice(-8000))); } catch {}
}

function forgetPath(p) {
  pathIndex.delete(p);
  try { localStorage.setItem(INDEX_KEY, JSON.stringify([...pathIndex])); } catch {}
}
let downloadSeq = 0;
let dbPromise = null;

async function ensureRoot() { try { await navigator.storage?.persist?.(); } catch {} }

export const DocumentDirectoryPath = '/reel';
export const CachesDirectoryPath = '/reel-cache';
export const DownloadDirectoryPath = '/reel-downloads';
export const ExternalStorageDirectoryPath = '/external';

function norm(p) { return String(p || '').replace(/\\/g, '/').replace(/^file:\/\//, ''); }

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open('reel-fs', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('files')) req.result.createObjectStore('files');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbPromise;
}

async function putBlob(path, blob) {
  const p = norm(path);
  rememberPath(p);
  if (!(blob instanceof Blob)) blob = new Blob([String(blob ?? '')], { type: 'text/plain;charset=utf-8' });
  mem.set(p, blob);
  const db = await openDb();
  if (db) await new Promise((res) => {
    try { const tx = db.transaction('files', 'readwrite'); tx.objectStore('files').put(blob, p); tx.oncomplete = () => res(); tx.onerror = () => res(); } catch { res(); }
  });
  const old = urlCache.get(p);
  if (old) URL.revokeObjectURL(old);
  urlCache.set(p, URL.createObjectURL(blob));
}

async function readBlob(path) {
  const p = norm(path);
  const m = mem.get(p);
  if (m instanceof Blob) return m;
  const db = await openDb();
  if (!db) return null;
  return new Promise((res) => {
    try { const tx = db.transaction('files', 'readonly'); const r = tx.objectStore('files').get(p); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); } catch { res(null); }
  });
}

async function deleteBlob(path) {
  const p = norm(path);
  forgetPath(p);
  mem.delete(p);
  const old = urlCache.get(p);
  if (old) URL.revokeObjectURL(old);
  urlCache.delete(p);
  const db = await openDb();
  if (db) await new Promise((res) => {
    try { const tx = db.transaction('files', 'readwrite'); tx.objectStore('files').delete(p); tx.oncomplete = () => res(); tx.onerror = () => res(); } catch { res(); }
  });
}

export async function readBlobFile(path) { return readBlob(path); }

export function getFileUrl(path) {
  if (!path) return undefined;
  const p = norm(path);
  return urlCache.get(p);
}

export async function hydrateFileUrls() {
  await ensureRoot();
  const db = await openDb();
  if (!db) return;
  await new Promise((res) => {
    try {
      const tx = db.transaction('files', 'readonly');
      const req = tx.objectStore('files').openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (cur) {
          rememberPath(cur.key);
          if (cur.value instanceof Blob) {
            if (!urlCache.has(cur.key)) urlCache.set(cur.key, URL.createObjectURL(cur.value));
            if (!mem.has(cur.key)) mem.set(cur.key, cur.value);
          }
          cur.continue();
        } else {
          try { localStorage.setItem(INDEX_KEY, JSON.stringify([...pathIndex].slice(-8000))); } catch {}
          res();
        }
      };
      req.onerror = () => res();
    } catch { res(); }
  });
}

export async function savePickedFile(file, name) {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  const p = `${DocumentDirectoryPath}/picked/${id}-${String(name || file.name || 'audio').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  await putBlob(p, file);
  return p;
}

function parentDir(p) {
  const s = norm(p).replace(/\/+$/, '');
  const i = s.lastIndexOf('/');
  return i > 0 ? s.slice(0, i) : '';
}

export async function exists(path) {
  const p = norm(path);
  if (!p) return false;
  if (mem.has(p) || pathIndex.has(p)) return true;
  if (p === norm(DocumentDirectoryPath) || p === norm(CachesDirectoryPath) || p === norm(DownloadDirectoryPath)) return true;
  // virtual dir exists if any file is under it
  const prefix = p.replace(/\/+$/, '') + '/';
  for (const k of pathIndex) { if (k.startsWith(prefix)) return true; }
  return (await readBlob(p)) != null;
}
export async function mkdir(path) {
  await ensureRoot();
  const p = norm(path).replace(/\/+$/, '');
  if (!p) return;
  // virtual mkdir: just ensure parents conceptually; mark dir by storing no-op marker not needed
  const parent = parentDir(p);
  if (parent && parent !== p) {
    // no-op recursion guard via known roots
    if (parent !== norm(DocumentDirectoryPath) && parent !== norm(CachesDirectoryPath) && parent !== norm(DownloadDirectoryPath)) {
      // ensure ancestors exist virtually; nothing to persist
    }
  }
  return;
}
export async function readDir(dir = '') {
  await hydrateFileUrls();
  const prefix = norm(dir).replace(/\/+$/, '');
  const out = [];
  for (const p of pathIndex) {
    if (!p.startsWith(`${prefix}/`)) continue;
    const rest = p.slice(prefix.length + 1);
    if (!rest || rest.includes('/')) continue;
    out.push({ name: rest, path: p, isFile: () => true, isDirectory: () => false });
  }
  return out;
}

export async function stat(path) {
  const p = norm(path);
  const blob = await readBlob(p);
  if (blob) return { size: blob.size, isFile: () => true, isDirectory: () => false, mtime: new Date(), path: p };
  throw new Error(`ENOENT: no such file or directory, stat '${p}'`);
}

export async function readFile(path, encoding) {
  const p = norm(path);
  const blob = await readBlob(p);
  if (!blob) throw new Error(`ENOENT: no such file or directory, open '${p}'`);
  mem.set(p, blob);
  if (!urlCache.has(p)) urlCache.set(p, URL.createObjectURL(blob));
  if (encoding === 'base64') {
    const buf = new Uint8Array(await blob.arrayBuffer());
    const parts = [];
    for (let i = 0; i < buf.length; i += 0x8000) parts.push(String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)));
    return btoa(parts.join(''));
  }
  return await blob.text();
}

export async function writeFile(path, content, encoding) {
  const p = norm(path);
  if (encoding === 'base64') {
    const bin = atob(typeof content === 'string' ? content : '');
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    await putBlob(p, new Blob([bytes]));
  } else if (content instanceof Blob) {
    await putBlob(p, content);
  } else if (content instanceof ArrayBuffer || ArrayBuffer.isView(content)) {
    await putBlob(p, new Blob([content]));
  } else if (typeof content === 'string') {
    await putBlob(p, new Blob([content], { type: 'text/plain;charset=utf-8' }));
  } else if (content && typeof content === 'object' && typeof content.arrayBuffer === 'function') {
    await putBlob(p, new Blob([await content.arrayBuffer()]));
  } else {
    await putBlob(p, new Blob([String(content ?? '')], { type: 'text/plain;charset=utf-8' }));
  }
}

export async function appendFile(path, content, encoding) {
  let prev = '';
  if (await exists(path)) prev = await readFile(path, encoding).catch(() => '');
  return writeFile(path, prev + content, encoding);
}

export async function unlink(path) {
  await deleteBlob(path);
}

export async function copyFile(src, dest) {
  const s = norm(src); const d = norm(dest);
  let blob = null;
  if (s.startsWith('blob:') || /^https?:\/\//.test(s)) {
    blob = await fetch(s).then((r) => r.blob()).catch(() => null);
  } else {
    blob = await readBlob(s);
  }
  if (!blob) throw new Error(`Cannot copy missing file: ${s}`);
  await putBlob(d, blob);
}

export async function moveFile(src, dest) { await copyFile(src, dest); await unlink(src); }

export async function downloadFile({ fromUrl, toFile, headers, progress, begin }) {
  const controller = new AbortController();
  const jobId = ++downloadSeq;
  const promise = (async () => {
    try {
      const res = await fetch(fromUrl, { signal: controller.signal, headers: headers || {} });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const total = Number(res.headers.get('content-length') || 0);
      try { begin?.({ statusCode: res.status, contentLength: total, headers: {} }); } catch {}
      const reader = res.body && typeof res.body.getReader === 'function' ? res.body.getReader() : null;
      if (!reader) {
        const blob = await res.blob();
        await putBlob(norm(toFile), blob);
        const bytesWritten = blob.size || total || 0;
        try { progress?.({ bytesWritten, contentLength: total || bytesWritten }); } catch {}
        return { statusCode: res.status, bytesWritten, jobId };
      }
      const chunks = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.length;
          try { progress?.({ bytesWritten: received, contentLength: total }); } catch {}
        }
      }
      const blob = new Blob(chunks);
      await putBlob(norm(toFile), blob);
      return { statusCode: res.status, bytesWritten: received || blob.size || 0, jobId };
    } finally {
      activeDownloads.delete(jobId);
    }
  })();
  const handle = { jobId, promise, cancel: () => { try { controller.abort(); } catch {} } };
  activeDownloads.set(jobId, handle);
  return handle;
}
export function stopDownload(jobId) {
  const h = activeDownloads.get(jobId) || (activeDownloads.size === 1 ? [...activeDownloads.values()][0] : null);
  if (h) { h.cancel(); activeDownloads.delete(h.jobId); return true; }
  return false;
}

export default { DocumentDirectoryPath, CachesDirectoryPath, DownloadDirectoryPath, ExternalStorageDirectoryPath, exists, mkdir, readDir, stat, readFile, readBlobFile, writeFile, appendFile, unlink, copyFile, moveFile, downloadFile, stopDownload, getFileUrl, hydrateFileUrls, savePickedFile };
