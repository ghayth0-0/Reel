import TrackPlayer, { Event, RepeatMode, State, setNativeBackend, applyNativeSnapshot } from 'react-native-track-player';
import { readBlobFile } from 'react-native-fs';
import { getTracks } from '../store/db';
import { preparePlayback } from './vault';

let NativeAudio = null;
let Filesystem = null;
let Directory = null;
let initialized = false;
let configuring = null;

const q = [];
const assetIds = [];
const materialCache = new Map();
let idx = 0;
let pos = 0;
let dur = 0;
let playing = false;
let userWantsPlay = false;
let started = false;
let rate = 1;
let volume = 1;
let repeatMode = RepeatMode.Off;
let seq = 0;
let opChain = Promise.resolve();

const safeId = (s) => String(s || '').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'audio';
const curAssetId = () => assetIds[idx] || '';

function serial(fn) {
  const run = opChain.then(fn, fn);
  opChain = run.catch(() => {});
  return run;
}

function toB64(buf) {
  const bytes = new Uint8Array(buf);
  const parts = [];
  for (let i = 0; i < bytes.length; i += 0x8000) {
    parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)));
  }
  return btoa(parts.join(''));
}

async function ensureFileBytes(relPath, blob) {
  try {
    const st = await Filesystem.stat({ path: relPath, directory: Directory.Data });
    if (st && Number(st.size) === blob.size) {
      const got = await Filesystem.getUri({ path: relPath, directory: Directory.Data });
      return got.uri;
    }
  } catch {}
  const data = toB64(await blob.arrayBuffer());
  await Filesystem.writeFile({ path: relPath, data, directory: Directory.Data, recursive: true });
  const got = await Filesystem.getUri({ path: relPath, directory: Directory.Data });
  return got.uri;
}

async function blobFromRef(ref) {
  if (!ref) return null;
  const s = String(ref);
  if (s.startsWith('blob:') || /^https?:\/\//i.test(s)) {
    try {
      const r = await fetch(s);
      return r.ok ? await r.blob() : null;
    } catch { return null; }
  }
  const clean = s.replace(/^file:\/\//, '');
  return readBlobFile(clean).catch(() => null);
}

async function resolveArtworkUrl(t) {
  const art = String(t?.artwork || '').trim();
  if (!art) return undefined;
  if (/^https?:\/\//i.test(art)) return art;
  try {
    const blob = await blobFromRef(art);
    if (!blob) return undefined;
    return await ensureFileBytes(`reel-covers/${safeId(t.id)}.jpg`, blob);
  } catch {
    return undefined;
  }
}

async function resolveAsset(t) {
  const id = String(t.id);
  const url = String(t.url || '');
  const dbTrack = getTracks().find((x) => String(x.id) === id);
  const ext = String(dbTrack?.format || t.format || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'mp3';

  if (/^https?:\/\//i.test(url)) {
    const out = { assetPath: url, isUrl: true };
    materialCache.set(id, out);
    const artworkUrl = await resolveArtworkUrl(t);
    return { ...out, artworkUrl };
  }

  if (url && !url.startsWith('file:///reel') && !url.startsWith('/reel') && /^file:\/\//i.test(url)) {
    try {
      await Filesystem.stat({ uri: url });
      const artworkUrl = await resolveArtworkUrl(t);
      const out = { assetPath: url, isUrl: true };
      materialCache.set(id, out);
      return { ...out, artworkUrl };
    } catch {}
  }

  const cached = materialCache.get(id);
  let assetPath = null;
  if (cached?.assetPath) assetPath = cached.assetPath;
  else {
    let blob = null;
    if (url) blob = await blobFromRef(url);
    if (!blob && dbTrack && (dbTrack.encrypted || dbTrack.path)) {
      const p = await preparePlayback(dbTrack);
      if (p) blob = await blobFromRef(p);
    }
    if (!blob || !blob.size) throw new Error(`Audio file unavailable for ${t.title || id}`);
    assetPath = await ensureFileBytes(`reel-audio/${safeId(id)}_${blob.size}.${ext}`, blob);
  }
  const artworkUrl = await resolveArtworkUrl(t);
  const out = { assetPath, artworkUrl, isUrl: true };
  materialCache.set(id, out);
  return out;
}

async function mapLimit(list, limit, fn) {
  if (!list.length) return [];
  const out = new Array(list.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (cursor < list.length) {
      const i = cursor++;
      out[i] = await fn(list[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

function makeAssetId(track) {
  seq += 1;
  return `na_${Date.now().toString(36)}_${seq}_${safeId(track.id).slice(0, 24)}`;
}

function queueItemFor(t, assetId, asset, volumeOverride) {
  return {
    assetId,
    assetPath: asset.assetPath,
    isUrl: true,
    volume: typeof volumeOverride === 'number' ? volumeOverride : volume,
    notificationMetadata: {
      title: t.title || 'Untitled',
      artist: t.artist || 'Unknown artist',
      album: t.album || '',
      ...(asset.artworkUrl ? { artworkUrl: asset.artworkUrl } : {}),
    },
  };
}

async function buildEntries(tracks, existingAssetIds = []) {
  const pairs = await mapLimit(tracks, 8, async (t, i) => {
    const assetId = existingAssetIds[i] || makeAssetId(t);
    try {
      const asset = await resolveAsset(t);
      return { track: t, assetId, item: queueItemFor(t, assetId, asset) };
    } catch {
      return null;
    }
  });
  return pairs.filter(Boolean);
}

function currentStateName() {
  if (playing) return State.Playing;
  if (q.length) return started || pos > 0 ? State.Paused : State.Ready;
  return State.None;
}

function push(extra = {}) {
  applyNativeSnapshot({
    queue: q.slice(),
    index: idx,
    position: pos,
    duration: dur,
    rate,
    repeat: repeatMode,
    shouldPlay: playing,
    state: currentStateName(),
    ...extra,
  });
}

async function unloadAssets(ids) {
  if (!NativeAudio || !ids.length) return;
  await Promise.all(ids.map((assetId) => NativeAudio.unload({ assetId }).catch(() => {})));
}

async function applyQueueEntries(entries, targetIndex, autoPlay, savedPos = 0) {
  const oldIds = assetIds.slice();
  const keep = new Set(entries.map((e) => e.assetId));
  const nextTracks = entries.map((e) => e.track);
  const nextIds = entries.map((e) => e.assetId);

  if (!entries.length) {
    try { if (curAssetId()) await NativeAudio.stop({ assetId: curAssetId(), fadeOut: false }); } catch {}
    try { await NativeAudio.clearQueue(); } catch {}
    q.length = 0;
    assetIds.length = 0;
    idx = 0; pos = 0; dur = 0; playing = false; started = false;
    await unloadAssets(oldIds);
    push();
    return;
  }

  q.splice(0, q.length, ...nextTracks);
  assetIds.splice(0, assetIds.length, ...nextIds);
  idx = Math.max(0, Math.min(targetIndex, q.length - 1));
  const startAssetId = assetIds[idx];

  await NativeAudio.setQueue({
    items: entries.map((e) => e.item),
    startIndex: idx,
    autoPlay: !!autoPlay,
  });
  started = true;
  playing = !!autoPlay;
  dur = Number(q[idx]?.duration) || 0;

  if (typeof savedPos === 'number' && savedPos > 0 && startAssetId) {
    try { await NativeAudio.setCurrentTime({ assetId: startAssetId, time: savedPos }); } catch {}
    pos = savedPos;
  } else {
    pos = 0;
  }
  try { await NativeAudio.setRate({ assetId: startAssetId, rate }); } catch {}
  try { await NativeAudio.setVolume({ assetId: startAssetId, volume }); } catch {}
  if (!autoPlay) {
    try { await NativeAudio.pause({ assetId: startAssetId }); } catch {}
  }
  void unloadAssets(oldIds.filter((id) => !keep.has(id)));
  push();
}

const backend = {
  add(arr, insertIndex) {
    return serial(async () => {
      const incoming = (arr || []).filter(Boolean).map((t) => ({ ...t }));
      if (!incoming.length) return;
      const wasEmpty = q.length === 0;
      if (wasEmpty) {
        const entries = await buildEntries(incoming);
        if (!entries.length) throw new Error('No playable audio in selection');
        await applyQueueEntries(entries, 0, false, 0);
        push({ trackChanged: true, lastIndex: -1, lastTrack: null });
        return;
      }
      const oldIdx = idx;
      const insertPos = typeof insertIndex === 'number' ? Math.max(0, Math.min(insertIndex, q.length)) : q.length;
      const entries = await buildEntries(incoming);
      if (!entries.length) return;
      q.splice(insertPos, 0, ...entries.map((e) => e.track));
      assetIds.splice(insertPos, 0, ...entries.map((e) => e.assetId));
      try {
        await NativeAudio.queueAdd({ items: entries.map((e) => e.item), index: insertPos });
        idx = Math.min(q.length - 1, oldIdx + (insertPos <= oldIdx ? entries.length : 0));
      } catch {
        const activeId = assetIds[Math.min(oldIdx, assetIds.length - 1)];
        const rebuilt = await buildEntries(q, assetIds.slice());
        const foundIdx = rebuilt.findIndex((e) => e.assetId === activeId);
        await applyQueueEntries(rebuilt, foundIdx >= 0 ? foundIdx : Math.min(oldIdx, Math.max(0, rebuilt.length - 1)), userWantsPlay && playing, pos);
        return;
      }
      push();
    });
  },
  reset() {
    return serial(async () => {
      const activeId = curAssetId();
      userWantsPlay = false;
      playing = false;
      q.length = 0;
      assetIds.length = 0;
      idx = 0; pos = 0; dur = 0; started = false;
      try { if (activeId) await NativeAudio.stop({ assetId: activeId, fadeOut: false }); } catch {}
      try { await NativeAudio.clearQueue(); } catch {}
      push();
    });
  },
  play() {
    return serial(async () => {
      if (!q.length) return;
      userWantsPlay = true;
      const assetId = curAssetId();
      if (!assetId) return;
      try {
        if (playing && started) {
          push();
          return;
        }
        if (!started) {
          await NativeAudio.play({ assetId, time: pos > 0 ? pos : 0 });
        } else {
          await NativeAudio.resume({ assetId });
        }
        playing = true;
        started = true;
        push({ event: Event.PlaybackState, payload: { state: State.Playing } });
      } catch (err) {
        try {
          await NativeAudio.play({ assetId, time: pos > 0 ? pos : 0 });
          playing = true;
          started = true;
          push({ event: Event.PlaybackState, payload: { state: State.Playing } });
          return;
        } catch {}
        playing = false;
        push({ event: Event.PlaybackError, payload: { code: 'native-play', message: err?.message || String(err || 'Playback failed') } });
      }
    });
  },
  pause() {
    return serial(async () => {
      userWantsPlay = false;
      playing = false;
      const assetId = curAssetId();
      try { if (assetId) await NativeAudio.pause({ assetId }); } catch {}
      push({ event: Event.PlaybackState, payload: { state: State.Paused } });
    });
  },
  stop() {
    return serial(async () => {
      userWantsPlay = false;
      playing = false;
      started = false;
      pos = 0;
      const assetId = curAssetId();
      try { if (assetId) await NativeAudio.stop({ assetId, fadeOut: false }); } catch {}
      push({ event: Event.PlaybackState, payload: { state: State.Stopped } });
    });
  },
  skip(i) {
    return serial(async () => {
      if (i < 0 || i >= q.length || i === idx) return;
      const lastIndex = idx;
      const lastTrack = q[idx] || null;
      const wantPlay = true;
      idx = i;
      pos = 0;
      dur = Number(q[i]?.duration) || 0;
      try {
        await NativeAudio.queueSelect({ assetId: assetIds[i] });
        started = true;
        playing = true;
        userWantsPlay = true;
      } catch {
        const entries = await buildEntries(q, assetIds.slice());
        await applyQueueEntries(entries, entries.findIndex((e) => e.assetId === assetIds[i]), wantPlay, 0);
      }
      push({ trackChanged: lastIndex !== idx, lastIndex, lastTrack, event: Event.PlaybackActiveTrackChanged, payload: { index: idx, track: q[idx] || null, lastIndex, lastTrack } });
    });
  },
  skipToNext() {
    return backend.skip(idx + 1).catch(() => {});
  },
  skipToPrevious() {
    return serial(async () => {
      if (pos > 3 || idx <= 0) {
        const assetId = curAssetId();
        pos = 0;
        try { if (assetId) await NativeAudio.setCurrentTime({ assetId, time: 0 }); } catch {}
        push();
        return;
      }
      const lastIndex = idx;
      const lastTrack = q[idx] || null;
      const wantPlay = userWantsPlay;
      idx -= 1;
      pos = 0;
      try {
        await NativeAudio.queuePrevious();
        started = true;
        if (wantPlay) playing = true;
        else {
          try { await NativeAudio.pause({ assetId: curAssetId() }); } catch {}
          playing = false;
        }
      } catch {}
      push({ trackChanged: true, lastIndex, lastTrack });
    });
  },
  seekTo(sec) {
    return serial(async () => {
      pos = Math.max(0, Number(sec) || 0);
      const assetId = curAssetId();
      try { if (assetId) await NativeAudio.setCurrentTime({ assetId, time: pos }); } catch {}
      push();
    });
  },
  setRate(r) {
    return serial(async () => {
      rate = Number(r) || 1;
      try { if (curAssetId()) await NativeAudio.setRate({ assetId: curAssetId(), rate }); } catch {}
      push();
    });
  },
  setVolume(v) {
    volume = Math.max(0, Math.min(1, Number(v) || 0));
    return NativeAudio && curAssetId() ? NativeAudio.setVolume({ assetId: curAssetId(), volume }).catch(() => {}) : Promise.resolve();
  },
  setRepeatMode(m) {
    return serial(async () => {
      repeatMode = m;
      const mode = m === RepeatMode.Track ? 'one' : m === RepeatMode.Queue ? 'all' : 'none';
      try { await NativeAudio.setRepeatMode({ mode }); } catch {}
      push();
    });
  },
  remove(indices) {
    return serial(async () => {
      const list = (Array.isArray(indices) ? indices : [indices]).filter((n) => Number.isInteger(n) && n >= 0 && n < q.length).sort((a, b) => b - a);
      if (!list.length) return;
      const activeId = curAssetId();
      const activeWasPlaying = userWantsPlay && playing;
      list.forEach((i) => { q.splice(i, 1); assetIds.splice(i, 1); });
      if (!q.length) {
        await backend.reset();
        return;
      }
      const newActiveIdx = assetIds.indexOf(activeId);
      const targetIdx = newActiveIdx >= 0 ? newActiveIdx : Math.min(list[0], q.length - 1);
      const entries = await buildEntries(q, assetIds.slice());
      await applyQueueEntries(entries, targetIdx, newActiveIdx >= 0 ? activeWasPlaying : true, newActiveIdx >= 0 ? pos : 0);
    });
  },
  move(from, to) {
    return serial(async () => {
      if (from === to || from < 0 || to < 0 || from >= q.length || to >= q.length) return;
      const activeId = curAssetId();
      const savedPos = pos;
      const activeWasPlaying = userWantsPlay && playing;
      const [t] = q.splice(from, 1);
      q.splice(to, 0, t);
      const [aid] = assetIds.splice(from, 1);
      assetIds.splice(to, 0, aid);
      const targetIdx = assetIds.indexOf(activeId);
      const entries = await buildEntries(q, assetIds.slice());
      await applyQueueEntries(entries, targetIdx >= 0 ? targetIdx : 0, activeWasPlaying, savedPos);
    });
  },
  async getState() {
    return currentStateName();
  },
};

async function attachListeners() {
  await NativeAudio.addListener('progress', (e) => {
    if (!e) return;
    const activeId = curAssetId();
    if (e.assetId && activeId && e.assetId !== activeId) return;
    if (typeof e.position === 'number' && isFinite(e.position)) pos = e.position;
    if (typeof e.duration === 'number' && e.duration > 0) dur = e.duration;
    push();
  });

  await NativeAudio.addListener('playbackState', (e) => {
    if (!e) return;
    const activeId = curAssetId();
    if (e.assetId && activeId && e.assetId !== activeId) return;
    if (typeof e.currentTime === 'number' && isFinite(e.currentTime)) pos = e.currentTime;
    if (typeof e.duration === 'number' && e.duration > 0) dur = e.duration;
      if (e.reason === 'complete') return;
      if (e.isPlaying || e.state === 'playing') {
        playing = true;
        userWantsPlay = true;
        started = true;
      } else if (e.reason === 'pause' || e.reason === 'remotePause') {
        playing = false;
        userWantsPlay = false;
      } else if (e.state === 'paused' || e.state === 'stopped') {
        playing = false;
      }
      push();
  });

  await NativeAudio.addListener('queueChange', (e) => {
    if (!e || !q.length) return;
    let nextIdx = e.assetId ? assetIds.indexOf(e.assetId) : -1;
    if (nextIdx < 0 && Number.isInteger(e.index) && e.index >= 0 && e.index < q.length) nextIdx = e.index;
    if (nextIdx < 0) return;
    const lastIndex = idx;
    const lastTrack = q[idx] || null;
    idx = nextIdx;
    if (nextIdx !== lastIndex || e.reason === 'repeat' || e.reason === 'select' || e.reason === 'next' || e.reason === 'previous') pos = 0;
    dur = Number(q[idx]?.duration) || dur;
    if (e.reason === 'setQueue') {
      push({ trackChanged: nextIdx !== lastIndex, lastIndex, lastTrack });
      return;
    }
    playing = true;
    userWantsPlay = true;
    started = true;
    if (nextIdx !== lastIndex) {
      push({ trackChanged: true, lastIndex, lastTrack, event: Event.PlaybackActiveTrackChanged, payload: { index: idx, track: q[idx] || null, lastIndex, lastTrack } });
    } else {
      push();
    }
  });

  await NativeAudio.addListener('complete', (e) => {
    const activeId = curAssetId();
    if (e?.assetId && activeId && e.assetId !== activeId) return;
    serial(async () => {
      if (userWantsPlay && idx >= 0 && idx < q.length - 1) {
        try {
          await NativeAudio.queueSelect({ assetId: assetIds[idx + 1] });
          playing = true;
          started = true;
          push();
          return;
        } catch {}
      }
      userWantsPlay = false;
      playing = false;
      pos = 0;
      push({ event: Event.PlaybackQueueEnded, payload: {} });
    });
  });
}

export async function initNativeAudio() {
  if (initialized) return true;
  if (configuring) return configuring;
  configuring = (async () => {
    if (!globalThis.Capacitor?.isNativePlatform?.()) return false;
    try {
      const [audioMod, fsMod] = await Promise.all([
        import('@capgo/capacitor-native-audio'),
        import('@capacitor/filesystem'),
      ]);
      NativeAudio = audioMod?.NativeAudio || audioMod?.default;
      Filesystem = fsMod?.Filesystem;
      Directory = fsMod?.Directory;
      if (!NativeAudio?.setQueue || !Filesystem) return false;
      await NativeAudio.configure({
        focus: true,
        background: true,
        backgroundPlayback: true,
        showNotification: true,
        seekBackwardSeconds: 10,
        seekForwardSeconds: 10,
        progressInterval: 0.5,
      });
      await attachListeners();
      try { await NativeAudio.setRepeatMode({ mode: 'none' }); } catch {}
      setNativeBackend(backend);
      initialized = true;
      return true;
    } catch {
      return false;
    }
  })();
  return configuring;
}

export function isNativeAudioActive() {
  return initialized;
}

export async function clearNativeAudioCache() {
  materialCache.clear();
  if (!Filesystem || !Directory) return 0;
  let count = 0;
  for (const dir of ['reel-audio', 'reel-covers']) {
    try {
      const res = await Filesystem.readdir({ path: dir, directory: Directory.Data });
      for (const f of res.files || []) {
        const name = typeof f === 'string' ? f : f.name;
        try { await Filesystem.deleteFile({ path: `${dir}/${name}`, directory: Directory.Data }); count += 1; } catch {}
      }
    } catch {}
  }
  try { if (NativeAudio?.clearCache) await NativeAudio.clearCache(); } catch {}
  return count;
}
