import RNFS, { readBlobFile, getFileUrl } from 'react-native-fs';
import { getPref, setPref } from '../store/prefs';

const MAGIC = 'REELVAULT1';
const CHUNK = 1024 * 1024;
const MASTER_KEY = 'reel-vault-master';
const VAULT_DB = 'reel-vault';
const encoder = new TextEncoder();
const decoder = new TextDecoder();
let dbPromise = null;
const blobCache = new Map();
const protectedIds = new Set();

export function vaultLabel(artist, title) {
  const a = String(artist || '').trim() || 'Unknown artist';
  const t = String(title || '').trim() || 'Untitled';
  return `${a}::${t}`;
}

const b64 = (buf) => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
  return btoa(s);
};
const unb64 = (str) => {
  const bin = atob(str);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
};
const subtle = () => globalThis.crypto?.subtle || null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(VAULT_DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('manifests')) req.result.createObjectStore('manifests');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbPromise;
}

async function putManifest(id, manifest) {
  const db = await openDb();
  if (!db) throw new Error('Vault storage unavailable');
  await new Promise((res, rej) => {
    const tx = db.transaction('manifests', 'readwrite');
    tx.objectStore('manifests').put(manifest, id);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error || new Error('Vault write failed'));
  });
}

async function getManifest(id) {
  const db = await openDb();
  if (!db) return null;
  return new Promise((res) => {
    const tx = db.transaction('manifests', 'readonly');
    const r = tx.objectStore('manifests').get(id);
    r.onsuccess = () => res(r.result || null);
    r.onerror = () => res(null);
  });
}

async function deleteManifest(id) {
  const db = await openDb();
  if (!db) return;
  await new Promise((res) => {
    const tx = db.transaction('manifests', 'readwrite');
    tx.objectStore('manifests').delete(id);
    tx.oncomplete = () => res();
    tx.onerror = () => res();
  });
}

async function masterKey() {
  if (!subtle()) throw new Error('Encrypted vault requires WebCrypto');
  let raw = localStorage.getItem(MASTER_KEY);
  if (!raw) {
    const key = await subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt', 'wrapKey', 'unwrapKey']);
    raw = b64(await subtle().exportKey('raw', key));
    localStorage.setItem(MASTER_KEY, raw);
  }
  return subtle().importKey('raw', unb64(raw), 'AES-GCM', false, ['encrypt', 'decrypt', 'wrapKey', 'unwrapKey']);
}

export function isVaultEnabled() {
  return false;
}

export function setVaultEnabled() {
  setPref('vaultEnabled', 0);
  return false;
}

export function vaultPath(id) {
  return `${RNFS.DocumentDirectoryPath}/vault/${String(id).replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

export function isVaultId(path) {
  return !String(path || '').includes('.') && /^[a-zA-Z0-9_-]{12,}$/.test(String(path));
}

export async function hasVaultFile(id) {
  return !!(await getManifest(id));
}

export async function encryptToVault(blob, label = '') {
  const s = subtle();
  if (!s) throw new Error('Encrypted vault requires WebCrypto');
  const master = await masterKey();
  const fileKey = await s.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const wrapIv = crypto.getRandomValues(new Uint8Array(12));
  const wrappedKey = await s.wrapKey('raw', fileKey, master, { name: 'AES-GCM', iv: wrapIv });
  const buf = blob instanceof Blob ? await blob.arrayBuffer() : await new Blob([blob]).arrayBuffer();
  const parts = [];
  const ivs = [];
  for (let offset = 0; offset < buf.byteLength || (offset === 0 && buf.byteLength === 0); offset += CHUNK) {
    const slice = new Uint8Array(buf, offset, Math.min(CHUNK, buf.byteLength - offset));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await s.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(`${label}:${ivs.length}`) }, fileKey, slice);
    ivs.push(b64(iv));
    parts.push(new Uint8Array(ct));
  }
  const meta = { v: 1, label, wrappedKey: b64(wrappedKey), wrapIv: b64(wrapIv), chunkSize: CHUNK, ivs, size: buf.byteLength };
  const metaBytes = encoder.encode(JSON.stringify(meta));
  const header = new Uint8Array(MAGIC.length + 4 + metaBytes.length);
  header.set(encoder.encode(MAGIC), 0);
  new DataView(header.buffer).setUint32(MAGIC.length, metaBytes.length, true);
  header.set(metaBytes, MAGIC.length + 4);
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}_${Math.random().toString(36).slice(2, 10)}`;
  const out = new Blob([header, ...parts]);
  await RNFS.writeFile(vaultPath(id), out);
  await putManifest(id, meta);
  return { id, size: buf.byteLength, encryptedBytes: out.size };
}

export async function decryptFromVault(id, label = '') {
  const s = subtle();
  if (!s) throw new Error('Encrypted vault requires WebCrypto');
  const meta = await getManifest(id);
  if (!meta) throw new Error('Vault file not found');
  const master = await masterKey();
  const fileKey = await s.unwrapKey('raw', unb64(meta.wrappedKey), master,
    { name: 'AES-GCM', iv: unb64(meta.wrapIv) }, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const cipher = await readBlobFile(vaultPath(id));
  if (!cipher) throw new Error('Vault audio missing');
  const buf = await cipher.arrayBuffer();
  const headerLen = MAGIC.length + 4;
  const view = new DataView(buf);
  const magic = decoder.decode(new Uint8Array(buf, 0, MAGIC.length));
  if (magic !== MAGIC) throw new Error('Invalid vault file');
  const metaLen = view.getUint32(MAGIC.length, true);
  const metaStart = headerLen + metaLen;
  const parts = [];
  let offset = metaStart;
  const effectiveLabel = meta.label != null ? meta.label : (label || '');
  for (let i = 0; i < meta.ivs.length; i += 1) {
    const plainLen = Math.min(meta.chunkSize, Math.max(0, meta.size - i * meta.chunkSize));
    const ctLen = plainLen + 16;
    const ct = new Uint8Array(buf, offset, ctLen);
    const pt = await s.decrypt({ name: 'AES-GCM', iv: unb64(meta.ivs[i]), additionalData: encoder.encode(`${effectiveLabel}:${i}`) }, fileKey, ct);
    parts.push(new Uint8Array(pt));
    offset += ctLen;
  }
  return new Blob(parts);
}

function revokeCached(id) {
  const hit = blobCache.get(id);
  if (hit) {
    try { URL.revokeObjectURL(hit.url); } catch {}
    blobCache.delete(id);
  }
}

export async function deleteVaultFile(id) {
  if (!id) return;
  revokeCached(String(id));
  await deleteManifest(id);
  await RNFS.unlink(vaultPath(id)).catch(() => {});
}

export function setProtectedPlaybackIds(ids = []) {
  const next = new Set((ids || []).map((x) => String(x)));
  protectedIds.clear();
  next.forEach((id) => protectedIds.add(id));
  for (const [id] of [...blobCache.keys()]) {
    if (!protectedIds.has(id)) revokeCached(id);
  }
}

export async function clearTempPlayback() {
  blobCache.forEach((_, id) => revokeCached(id));
}

export async function preparePlayback(track) {
  const id = String(track?.path || '');
  if (!track?.encrypted && !isVaultId(id)) return track?.path || null;
  if (!(await hasVaultFile(id))) return null;
  const hit = blobCache.get(id);
  if (hit) { hit.touched = Date.now(); return hit.url; }
  const meta = await getManifest(id);
  const label = meta?.label || `${track.artist || ''}::${track.title || ''}`;
  let blob;
  try {
    blob = await decryptFromVault(id, label);
  } catch {
    blob = await decryptFromVault(id, `${track.artist || 'Unknown artist'}::${track.title || 'Untitled'}`);
  }
  const ext = String(track.format || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp3';
  const typed = new Blob([blob], { type: ext === 'wav' ? 'audio/wav' : ext === 'flac' ? 'audio/flac' : ext === 'ogg' || ext === 'opus' ? 'audio/ogg' : 'audio/mpeg' });
  const url = URL.createObjectURL(typed);
  blobCache.set(id, { url, touched: Date.now() });
  return url;
}

export async function vaultStats() {
  const db = await openDb();
  if (!db) return { count: 0, bytes: 0, encryptedBytes: 0 };
  return new Promise((res) => {
    let count = 0;
    let bytes = 0;
    let encryptedBytes = 0;
    const tx = db.transaction('manifests', 'readonly');
    const req = tx.objectStore('manifests').openCursor();
    req.onsuccess = () => {
      const cur = req.result;
      if (cur) {
        count += 1;
        bytes += cur.value?.size || 0;
        encryptedBytes += cur.value?.ivs?.length ? (cur.value.size + cur.value.ivs.length * 28 + 256) : 0;
        cur.continue();
      } else res({ count, bytes, encryptedBytes });
    };
    req.onerror = () => res({ count, bytes, encryptedBytes });
  });
}

export async function decodeEncryptedBackupEntry(id, label = '') {
  const meta = await getManifest(id);
  const blob = await decryptFromVault(id, meta?.label || label || '');
  return b64(await blob.arrayBuffer());
}

export async function restoreEncryptedBackupEntry(dataBase64, label = '') {
  const bin = atob(dataBase64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const { id } = await encryptToVault(new Blob([bytes]), label);
  return id;
}
