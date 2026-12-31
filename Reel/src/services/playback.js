import TrackPlayer, { AppKilledPlaybackBehavior, Capability, Event, RepeatMode, State } from 'react-native-track-player';
import { NativeModules } from 'react-native';
import { getFileUrl } from 'react-native-fs';
import { getPref, setPref } from '../store/prefs';
import { preparePlayback, setProtectedPlaybackIds } from './vault';

let setupPromise = null;
let sleepTimer = null;
let hydrating = false;
let nativeInitialized = false;

export async function setupTrackPlayer() {
  if (setupPromise) return setupPromise;
  setupPromise = (async () => {
    try {
      await TrackPlayer.setupPlayer({ autoHandleInterruptions: true });
      await TrackPlayer.updateOptions({
        android: {
          appKilledPlaybackBehavior: AppKilledPlaybackBehavior.PausePlayback,
          alwaysPauseOnInterruption: true,
        },
        capabilities: [
          Capability.Play, Capability.Pause, Capability.Stop, Capability.SkipToNext,
          Capability.SkipToPrevious, Capability.SeekTo, Capability.JumpForward, Capability.JumpBackward,
        ],
        compactCapabilities: [Capability.Play, Capability.Pause, Capability.SkipToNext],
        forwardJumpInterval: 10,
        backwardJumpInterval: 10,
      });
    } catch (err) {
      if (!String(err?.message || '').includes('already initialized')) throw err;
    }
    if (!nativeInitialized && globalThis.Capacitor?.isNativePlatform?.()) {
      nativeInitialized = true;
      try {
        const { initNativeAudio } = await import('./nativeAudioBridge');
        await initNativeAudio();
      } catch {
      }
    }
  })();
  return setupPromise;
}

function toUri(path) {
  if (!path) return undefined;
  const s = String(path);
  if (/^(file|content|blob|data|capacitor|https?):/i.test(s)) return s;
  return `file://${s}`;
}

function resolveArtwork(track) {
  const raw = String(track?.cover_path || '').trim();
  if (raw) {
    if (/^(https?:|data:|blob:|file:)/i.test(raw)) return raw;
    return getFileUrl(raw) || track?.cover_url || raw;
  }
  return track?.cover_url || undefined;
}

export async function toPlayerTrack(track) {
  const encrypted = !!track?.encrypted || track?.path?.includes?.('/vault/');
  const resolved = encrypted ? null : track.path;
  return {
    id: String(track.id),
    url: encrypted ? '' : toUri(resolved),
    vault: encrypted,
    vaultId: encrypted ? track.path : undefined,
    title: track.title || 'Untitled',
    artist: track.artist || 'Unknown artist',
    album: track.album || '',
    duration: Number(track.duration_ms) > 0 ? Number(track.duration_ms) / 1000 : undefined,
    artwork: resolveArtwork(track),
    type: 'audio',
  };
}

async function hydrateVaultQueue(tracksById) {
  if (hydrating) return;
  hydrating = true;
  try {
    for (let pass = 0; pass < 20; pass += 1) {
      const q = await TrackPlayer.getQueue();
      const active = (await TrackPlayer.getActiveTrackIndex()) ?? 0;
      setProtectedPlaybackIds(q.map((x) => x.vaultId || x.id));
      const ordered = q
        .map((item, idx) => ({ item, idx }))
        .filter(({ item }) => item.vault && !item.url)
        .sort((a, b) => {
          const da = a.idx >= active ? a.idx - active : active - a.idx + 100000;
          const db = b.idx >= active ? b.idx - active : active - b.idx + 100000;
          return da - db;
        });
      if (!ordered.length) break;
      const batch = ordered.slice(0, 4);
      let progressed = false;
      for (const { item } of batch) {
        const src = tracksById.get(String(item.id));
        if (!src) continue;
        const url = await preparePlayback(src);
        if (url) {
          await TrackPlayer.updateTrackUrl(item.id, url);
          progressed = true;
        }
      }
      if (!progressed) break;
    }
  } catch {
  } finally {
    hydrating = false;
  }
}

export async function playCollection(tracks, startIndex = 0) {
  const source = (tracks || []).filter((t) => t && !t.missing && t.path);
  if (!source.length) return false;
  await setupTrackPlayer();
  let idx = -1;
  const requested = source.length === tracks.length ? tracks[startIndex] : tracks?.[startIndex];
  if (requested) idx = source.findIndex((t) => t.id === requested.id);
  if (idx < 0) idx = Math.max(0, Math.min(Number(startIndex) || 0, source.length - 1));

  const tracksById = new Map(source.map((t) => [String(t.id), t]));
  const playerTracks = source.map((t) => ({
    id: String(t.id),
    url: t.encrypted ? '' : toUri(t.path),
    vault: !!t.encrypted,
    vaultId: t.encrypted ? t.path : undefined,
    title: t.title || 'Untitled',
    artist: t.artist || 'Unknown artist',
    album: t.album || '',
    duration: Number(t.duration_ms) > 0 ? Number(t.duration_ms) / 1000 : undefined,
    artwork: resolveArtwork(t),
    type: 'audio',
  }));

  const firstUrl = await preparePlayback(source[idx]);
  if (firstUrl && playerTracks[idx]) playerTracks[idx].url = playerTracks[idx].vault ? firstUrl : toUri(firstUrl);

  await TrackPlayer.reset();
  setProtectedPlaybackIds([]);
  await TrackPlayer.add(playerTracks);
  if (idx > 0) await TrackPlayer.skip(idx);
  setProtectedPlaybackIds(playerTracks.map((t) => t.vaultId || t.id));
  await TrackPlayer.play();
  setPref('lastTrackId', source[idx].id);
  hydrateVaultQueue(tracksById);
  return true;
}

export async function playOne(track) {
  return playCollection([track], 0);
}

export async function loadTrackPaused(track, position = 0) {
  if (!track?.path || track.missing) return false;
  await setupTrackPlayer();
  const playerTrack = {
    id: String(track.id),
    url: toUri(await preparePlayback(track) || track.path),
    vault: !!track.encrypted,
    vaultId: track.encrypted ? track.path : undefined,
    title: track.title || 'Untitled',
    artist: track.artist || 'Unknown artist',
    album: track.album || '',
    duration: Number(track.duration_ms) > 0 ? Number(track.duration_ms) / 1000 : undefined,
    artwork: resolveArtwork(track),
    type: 'audio',
  };
  await TrackPlayer.reset();
  setProtectedPlaybackIds([track.path]);
  await TrackPlayer.add([playerTrack]);
  await TrackPlayer.pause();
  if (position > 0) {
    const applySeek = () => TrackPlayer.seekTo(position).catch(() => {});
    applySeek();
    setTimeout(applySeek, 350);
    setTimeout(applySeek, 1200);
  }
  return true;
}

export async function resumeTrack(track, position = 0) {
  const ok = await playOne(track);
  if (!ok) return false;
  if (position > 0) await TrackPlayer.seekTo(position);
  return true;
}

export async function enqueueTrack(track, playNext = false) {
  if (!track?.path || track.missing) return;
  await setupTrackPlayer();
  const current = await TrackPlayer.getActiveTrackIndex();
  const insertAt = playNext ? (current ?? -1) + 1 : undefined;
  const item = await toPlayerTrack(track);
  if (!item.vault) item.url = toUri(track.path);
  await TrackPlayer.add([item], insertAt);
  if (item.vault) {
    const map = new Map([[String(track.id), track]]);
    hydrateVaultQueue(map);
  }
}

export async function togglePlayback() {
  const state = await TrackPlayer.getPlaybackState();
  if (state.state === State.Playing || state.state === State.Buffering) {
    await TrackPlayer.pause();
  } else {
    await TrackPlayer.play();
  }
}

export async function skipBy(seconds) {
  const pos = await TrackPlayer.getPosition();
  const dur = await TrackPlayer.getDuration();
  const next = dur > 0 ? Math.max(0, Math.min(dur, pos + seconds)) : Math.max(0, pos + seconds);
  await TrackPlayer.seekTo(next);
}

export async function setSpeed(rate) {
  await TrackPlayer.setRate(rate);
}

export async function cycleRepeat() {
  const current = await TrackPlayer.getRepeatMode();
  const order = [RepeatMode.Off, RepeatMode.Queue, RepeatMode.Track];
  const next = order[(order.indexOf(current) + 1) % order.length];
  await TrackPlayer.setRepeatMode(next);
  return next;
}

export async function moveQueueItem(from, to) {
  await TrackPlayer.move(from, to);
}

export async function removeQueueItem(index) {
  await TrackPlayer.remove(index);
}

export async function clearUpcomingQueue() {
  const queue = await TrackPlayer.getQueue();
  const current = await TrackPlayer.getActiveTrackIndex();
  const toRemove = [];
  for (let i = queue.length - 1; i > (current ?? -1); i -= 1) toRemove.push(i);
  if (toRemove.length) await TrackPlayer.remove(toRemove);
}

export function startSleepTimer(minutes, onEnd) {
  cancelSleepTimer();
  if (!minutes || minutes <= 0) return;
  const endsAt = Date.now() + minutes * 60000;
  sleepTimer = {
    endsAt,
    handle: setTimeout(async () => {
      sleepTimer = null;
      try { await TrackPlayer.pause(); } catch {}
      setPref('sleepMinutes', 0);
      if (onEnd) onEnd();
    }, minutes * 60000),
  };
}

export function cancelSleepTimer() {
  if (sleepTimer) {
    clearTimeout(sleepTimer.handle);
    sleepTimer = null;
  }
}

export function getSleepStatus() {
  if (!sleepTimer) return null;
  const remaining = Math.max(0, Math.ceil((sleepTimer.endsAt - Date.now()) / 60000));
  return { endsAt: sleepTimer.endsAt, remaining };
}

export async function setEqualizer(bands, enabled = true) {
  const mod = NativeModules?.ReelAudio;
  if (mod?.setEqualizer) {
    try {
      const ok = await mod.setEqualizer(bands, enabled);
      if (ok !== false) return true;
    } catch {}
  }
  try {
    if (TrackPlayer.setEqBands) {
      await TrackPlayer.setEqBands(bands, enabled);
      return true;
    }
  } catch {}
  return false;
}

export { TrackPlayer, State, RepeatMode, Event, getPref };
