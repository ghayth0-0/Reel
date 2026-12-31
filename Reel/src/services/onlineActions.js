import { playCollection } from './playback';
import { startDownload, runDownloads } from './downloadManager';
import { searchOnline, findBestFullTrack, isPreviewItem as isPreviewCatalog, resolveYouTubeItem } from './onlineCatalog';
import { rankResults, isPreviewLike } from './musicRanking';
import { rankLearned, recordFeedback } from './learningRanker';

export function isPreviewItem(item) {
  return isPreviewCatalog(item) || isPreviewLike(item) || item?.isPreview === true;
}

function safeKey(s) {
  return String(s || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 28);
}

function searchQuery(item) {
  return `${item?.title || ''} ${item?.artist || ''}`.trim();
}

async function usableItem(item, { wantDurationMs = 0 } = {}) {
  if (!item) return null;
  if (item.isShort === true) return null;
  const q = searchQuery(item);
  if (item.resolveQuery) {
    try {
      const full = await findBestFullTrack(item.resolveQuery, { wantDurationMs })
        || await findBestFullTrack(`${item.artist || ''} ${item.title || ''}`.trim(), { wantDurationMs });
      return full && !isPreviewItem(full)
        ? { ...full, title: item.title || full.title, artist: item.artist || full.artist, coverUrl: item.coverUrl || full.coverUrl }
        : null;
    } catch { return null; }
  }
  if (item.needsResolve || item.videoId) {
    try {
      const resolved = await resolveYouTubeItem(item);
      if (resolved?.downloadUrl) return resolved;
    } catch {}
    const fallback = q && !/^https?:\/\//i.test(q) ? await findBestFullTrack(q, { wantDurationMs }).catch(() => null) : null;
    return fallback && !isPreviewItem(fallback)
      ? { ...fallback, title: item.title || fallback.title, artist: item.artist || fallback.artist, coverUrl: item.coverUrl || fallback.coverUrl }
      : null;
  }
  if (isPreviewItem(item)) {
    if (!q || /^https?:\/\//i.test(q)) return null;
    const full = await findBestFullTrack(q, { wantDurationMs }).catch(() => null);
    return full && !isPreviewItem(full) ? full : null;
  }
  return item.downloadUrl || item.previewUrl ? item : null;
}

export function toQueueItem(item, prefix = 'stream', index = 0) {
  const prev = isPreviewItem(item);
  const downloadUrl = String(item?.downloadUrl || item?.url || item?.path || '').trim();
  const previewUrl = String(item?.previewUrl || '').trim();
  const url = downloadUrl || previewUrl;
  return {
    id: `${prefix}_${safeKey(item.id || item.externalId || url || index)}_${index}`,
    title: item.title || 'Untitled',
    artist: item.artist || item.source || 'Unknown artist',
    album: item.album || 'Online',
    path: url,
    cover_url: item.coverUrl || item.cover_url || '',
    cover_path: item.coverUrl || item.cover_path || '',
    duration_ms: Number(item.duration_ms) || (prev ? 30000 : 0),
    genre: prev ? 'Preview' : (item.genre || ''),
    license: item.license || '',
    source: item.source || 'online',
    missing: 0,
    encrypted: 0,
    download_url: url,
    format: item.format || '',
  };
}

export async function streamPreviewItem(item, showToast = () => {}) {
  const ready = await usableItem(item);
  const url = ready?.downloadUrl || ready?.previewUrl;
  if (!url) {
    showToast('No playable audio for this song');
    return;
  }
  await playCollection([toQueueItem(ready, 'prev', 0)], 0);
}

export async function playOnlineResult(results, index, showToast = () => {}) {
  const item = results?.[index];
  if (!item) return;
  const chosen = await usableItem(item);
  if (!chosen || !(chosen.downloadUrl || chosen.previewUrl || chosen.path)) {
    showToast("Couldn't find a playable full version of this song");
    return;
  }
  const queue = [toQueueItem(chosen, 'stream', index)];
  recordFeedback(chosen, 'play');
  await playCollection(queue, 0);
}

export async function downloadOnlineItem(item, showToast = () => {}, { allowPreview = false } = {}) {
  if (!item) return null;
  if (item.isShort === true) {
    showToast('Shorts/reels are skipped');
    return null;
  }
  const q = item.resolveQuery || searchQuery(item);
  const candidates = [];
  if (item.needsResolve || item.videoId || item.resolveQuery || isPreviewItem(item)) {
    if (allowPreview && isPreviewItem(item)) candidates.push(item);
    else {
      const full = await usableItem(item);
      if (full) candidates.push(full);
    }
  } else {
    candidates.push(item);
  }
  if (!candidates.length) {
    showToast("Couldn't find a full version of this song");
    return null;
  }

  showToast('Downloading…');
  const tried = new Set();
  let searchedAlternatives = false;
  const maxTries = Math.min(candidates.length + 6, 6);

  for (let i = 0; i < candidates.length && i < maxTries; i += 1) {
    const candidate = candidates[i];
    const url = String(candidate?.downloadUrl || candidate?.url || candidate?.previewUrl || '').trim();
    if (!url || tried.has(url)) continue;
    tried.add(url);
    try {
      const res = await startDownload(candidate);
      recordFeedback(candidate, 'download');
      showToast(`Downloaded ${candidate.title || item.title || 'song'}`);
      return res;
    } catch (err) {
      if (err?.cancelled) return null;
      if (!searchedAlternatives) {
        searchedAlternatives = true;
        try {
          const alternatives = q && !/^https?:\/\//i.test(q) ? await searchOnline(q, { limit: 20, bypassCache: true }) : [];
          const extra = rankLearned(alternatives, q).filter((x) => x && !isPreviewItem(x));
          if (extra.length) {
            showToast("Couldn't download this song, trying another source.");
            candidates.push(...extra);
          }
        } catch {}
      }
    }
  }
  showToast("Couldn't download this song, try another title");
  return null;
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      try { out[i] = await fn(items[i], i); } catch { out[i] = null; }
    }
  }));
  return out;
}

export async function downloadTrackList(results, showToast = () => {}, { label = 'songs' } = {}) {
  const list = (results || []).filter((it) => it && it.isShort !== true
    && (it.downloadUrl || it.previewUrl || it.needsResolve || it.resolveQuery));
  if (!list.length) {
    showToast('No songs to download');
    return { downloaded: 0, total: 0 };
  }
  showToast(`Preparing ${list.length} ${label}…`);
  const resolved = await mapLimit(list, 4, (it) => usableItem(it));
  const chosen = resolved.filter(Boolean);
  if (!chosen.length) {
    showToast("Couldn't find full tracks to download");
    return { downloaded: 0, total: 0 };
  }
  let ok = 0;
  const byId = new Map(chosen.map((x, i) => [String(x.id || i), x]));
  await runDownloads(chosen, {
    concurrency: 2,
    onProgress: (p) => {
      if (p?.status === 'done') {
        ok += 1;
        const done = byId.get(String(p.trackId));
        if (done) recordFeedback(done, 'download');
      }
    },
  });
  showToast(`Downloaded ${ok}/${chosen.length} ${label}`);
  return { downloaded: ok, total: chosen.length };
}

export async function downloadAllOnline(results, showToast = () => {}, options = {}) {
  return downloadTrackList(results, showToast, options);
}
