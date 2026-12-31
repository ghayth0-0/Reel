import React from 'react';
import { getFileUrl } from './react-native-fs.js';

export const State = { None: 'none', Ready: 'ready', Playing: 'playing', Paused: 'paused', Stopped: 'stopped', Buffering: 'buffering', Connecting: 'connecting' };
export const Capability = { Play: 'play', Pause: 'pause', Stop: 'stop', SkipToNext: 'next', SkipToPrevious: 'prev', SeekTo: 'seek', JumpForward: 'jf', JumpBackward: 'jb', SetRating: 'rating' };
export const RepeatMode = { Off: 0, Track: 1, One: 1, Queue: 2, All: 2 };
export const AppKilledPlaybackBehavior = { PausePlayback: 'pause' };
export const Event = {
  PlaybackState: 'state',
  PlaybackActiveTrackChanged: 'track',
  PlaybackTrackChanged: 'track-legacy',
  PlaybackQueueChanged: 'queue-changed',
  PlaybackQueueEnded: 'ended',
  PlaybackError: 'error',
  RemotePlay: 'play',
  RemotePause: 'pause',
  RemoteStop: 'stop',
  RemoteNext: 'next',
  RemotePrevious: 'prev',
  RemoteSeek: 'seek',
  RemoteJumpForward: 'jf',
  RemoteJumpBackward: 'jb',
};

let queue = [];
let index = 0;
let rate = 1;
let repeat = RepeatMode.Off;
let shouldPlay = false;
let pos = 0;
let dur = 0;
let nativeBackend = null;
let lastSnapState = State.None;

const plainAudio = typeof Audio !== 'undefined' ? new Audio() : null;
let audio = plainAudio;
let eqAudio = null;
let eqCtx = null;
let eqFilters = null;
let eqEnabled = false;
let eqGains = [0, 0, 0, 0, 0];
const EQ_FREQS = [60, 230, 910, 3600, 14000];

const listeners = new Map();

function isLocalLikeSrc(u) {
  const s = String(u || '');
  if (!s) return true;
  if (/^(blob:|data:|file:|capacitor:)/i.test(s)) return true;
  if (/^https?:\/\//i.test(s)) {
    try { return new URL(s, window.location.href).origin === window.location.origin; } catch { return false; }
  }
  return true;
}

let attachAudioEvents = () => {};

function ensureEqAudio() {
  if (eqAudio || typeof Audio === 'undefined') return eqAudio;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    eqAudio = new Audio();
    if (AC) {
      eqCtx = new AC();
      const src = eqCtx.createMediaElementSource(eqAudio);
      eqFilters = EQ_FREQS.map((f, i) => {
        const b = eqCtx.createBiquadFilter();
        b.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
        b.frequency.value = f;
        b.Q.value = 1.1;
        b.gain.value = eqGains[i] || 0;
        return b;
      });
      src.connect(eqFilters[0]);
      for (let i = 0; i < eqFilters.length - 1; i += 1) eqFilters[i].connect(eqFilters[i + 1]);
      eqFilters[eqFilters.length - 1].connect(eqCtx.destination);
    }
    attachAudioEvents(eqAudio);
  } catch {
    eqAudio = plainAudio;
  }
  return eqAudio;
}

function applyEqGains() {
  if (!eqFilters) return;
  eqFilters.forEach((b, i) => { b.gain.value = eqGains[i] || 0; });
}

function routeAudioFor(url) {
  if (!eqEnabled || !isLocalLikeSrc(url)) return plainAudio;
  const el = ensureEqAudio();
  return el || plainAudio;
}

function switchAudioIfNeeded(url) {
  const target = routeAudioFor(url);
  if (target === audio) {
    if (target === eqAudio && eqCtx?.state === 'suspended') eqCtx.resume().catch(() => {});
    return audio;
  }
  const old = audio;
  const resumeAt = old?.currentTime || 0;
  const wasPlaying = !!(old && !old.paused);
  try { old?.pause(); } catch {}
  audio = target || plainAudio;
  if (audio === eqAudio && eqCtx?.state === 'suspended') eqCtx.resume().catch(() => {});
  applyEqGains();
  if (audio) {
    audio.playbackRate = rate;
    if (url) {
      const resolved = resolveAudioSrc(url);
      if (audio.src !== resolved) audio.src = resolved;
    }
    if (resumeAt > 0 && url) {
      const setT = () => { try { audio.currentTime = resumeAt; } catch {} };
      if (audio.readyState >= 1) setT();
      else audio.addEventListener('loadedmetadata', setT, { once: true });
    }
    if (wasPlaying || shouldPlay) audio.play().catch(() => {});
  }
  return audio;
}

const emit = (event, payload) => {
  try { window.dispatchEvent(new CustomEvent('reel-playback')); } catch {}
  if (event && listeners.has(event)) listeners.get(event).forEach((fn) => { try { fn(payload); } catch {} });
};

function isDirectSrc(u) {
  return /^(blob:|data:|https?:|content:|capacitor:)/i.test(String(u || ''));
}

function resolveAudioSrc(u) {
  if (!u) return '';
  const s = String(u);
  if (isDirectSrc(s)) return s;
  const stripped = s.replace(/^file:\/\//, '');
  if (isDirectSrc(stripped)) return stripped;
  return getFileUrl(s) || getFileUrl(stripped) || s;
}

function currentStateValue() {
  if (!queue.length) return State.None;
  if (!audio && !nativeBackend) return State.None;
  if (audio && !audio.paused && !audio.ended) return State.Playing;
  if (shouldPlay && audio?.readyState === 0) return State.Buffering;
  return pos > 0 ? State.Paused : State.Ready;
}

function updateMediaSession() {
  if (!navigator.mediaSession) return;
  try {
    const t = queue[index];
    if (!t) { navigator.mediaSession.metadata = null; return; }
    const art = resolveAudioSrc(t.artwork || '');
    if (typeof MediaMetadata !== 'undefined') {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title || 'Untitled',
        artist: t.artist || 'Unknown artist',
        album: t.album || '',
        artwork: art ? [{ src: art, sizes: '512x512' }] : [],
      });
    }
    navigator.mediaSession.playbackState = nativeBackend ? (shouldPlay ? 'playing' : 'paused') : (audio && !audio.paused ? 'playing' : 'paused');
  } catch {}
}

function setupMediaSessionActions() {
  if (!navigator.mediaSession || setupMediaSessionActions.done) return;
  setupMediaSessionActions.done = true;
  const bind = (name, fn) => { try { navigator.mediaSession.setActionHandler(name, fn); } catch {} };
  bind('play', () => TrackPlayer.play());
  bind('pause', () => TrackPlayer.pause());
  bind('previoustrack', () => TrackPlayer.skipToPrevious());
  bind('nexttrack', () => TrackPlayer.skipToNext());
  bind('seekbackward', (d) => TrackPlayer.seekTo(Math.max(0, (audio?.currentTime || 0) - (d?.seekOffset || 10))));
  bind('seekforward', (d) => TrackPlayer.seekTo((audio?.currentTime || 0) + (d?.seekOffset || 10)));
  bind('seekto', (d) => { if (typeof d?.seekTime === 'number') TrackPlayer.seekTo(d.seekTime); });
}

async function loadCurrent(autoplay = false) {
  if (!audio || nativeBackend) return;
  setupMediaSessionActions();
  const t = queue[index];
  pos = 0;
  dur = Number(t?.duration) || 0;
  if (!t?.url) {
    audio.pause();
    audio.removeAttribute('src');
    try { audio.load(); } catch {}
    updateMediaSession();
    emit();
    return;
  }
  switchAudioIfNeeded(t.url);
  if (!audio) return;
  audio.src = resolveAudioSrc(t.url);
  audio.playbackRate = rate;
  updateMediaSession();
  if (autoplay) {
    try { await audio.play(); } catch {}
  }
  emit();
}

if (plainAudio) {
  attachAudioEvents = (el) => {
    el.addEventListener('ended', async () => {
      if (el !== audio || nativeBackend) return;
      if (repeat === RepeatMode.Track) { el.currentTime = 0; el.play().catch(() => {}); return; }
      if (index < queue.length - 1) {
        const lastIndex = index;
        const lastTrack = queue[index];
        index += 1;
        const t = queue[index];
        emit(Event.PlaybackActiveTrackChanged, { index, track: t || null, lastIndex, lastTrack });
        await loadCurrent(true);
      } else if (repeat === RepeatMode.Queue && queue.length) {
        const lastIndex = index;
        const lastTrack = queue[index];
        index = 0;
        const t = queue[index];
        emit(Event.PlaybackActiveTrackChanged, { index, track: t || null, lastIndex, lastTrack });
        await loadCurrent(true);
      } else {
        shouldPlay = false;
        pos = 0;
        emit(Event.PlaybackQueueEnded, {});
        emit(Event.PlaybackState, { state: State.Paused });
        emit();
      }
    });
    el.addEventListener('play', () => {
      if (el !== audio || nativeBackend) return;
      shouldPlay = true;
      updateMediaSession();
      emit(Event.PlaybackState, { state: State.Playing });
      emit();
    });
    el.addEventListener('pause', () => {
      if (el !== audio || nativeBackend) return;
      pos = el.currentTime || 0;
      updateMediaSession();
      emit(Event.PlaybackState, { state: State.Paused });
      emit();
    });
    el.addEventListener('timeupdate', () => {
      if (el !== audio || nativeBackend) return;
      pos = el.currentTime || 0;
      if (isFinite(el.duration)) dur = el.duration;
      emit();
    });
    el.addEventListener('loadedmetadata', () => {
      if (el !== audio || nativeBackend) return;
      if (isFinite(el.duration)) dur = el.duration;
      emit(Event.PlaybackState, { state: el.paused ? State.Paused : State.Playing });
      emit();
    });
    el.addEventListener('error', () => {
      if (el !== audio || nativeBackend) return;
      const t = queue[index];
      emit(Event.PlaybackError, { code: 'audio-error', message: `Cannot play ${t?.title || 'track'}` });
    });
  };
  attachAudioEvents(plainAudio);
}

function notifyTrackChange(lastIndex, lastTrack) {
  const t = queue[index] || null;
  updateMediaSession();
  emit(Event.PlaybackActiveTrackChanged, { index, track: t, lastIndex, lastTrack });
}

export function setNativeBackend(backend) {
  nativeBackend = backend || null;
}

export function applyNativeSnapshot(snap = {}) {
  if (Array.isArray(snap.queue)) queue = snap.queue.slice();
  if (snap.state) lastSnapState = snap.state;
  if (typeof snap.index === 'number') index = snap.index;
  if (typeof snap.position === 'number') pos = snap.position;
  if (typeof snap.duration === 'number') dur = snap.duration;
  if (typeof snap.rate === 'number') rate = snap.rate;
  if (typeof snap.repeat === 'number') repeat = snap.repeat;
  if (typeof snap.shouldPlay === 'boolean') shouldPlay = snap.shouldPlay;
  if (snap.event) emit(snap.event, snap.payload);
  if (snap.trackChanged) notifyTrackChange(snap.lastIndex ?? -1, snap.lastTrack || null);
  emit(Event.PlaybackState, { state: snap.state || currentStateValue() });
  updateMediaSession();
  emit();
}

const TrackPlayer = {
  setupPlayer: async () => { setupMediaSessionActions(); },
  updateOptions: async () => {},
  setEqBands: async (bands = [], enabled = true) => {
    eqEnabled = !!enabled;
    if (Array.isArray(bands) && bands.length) {
      if (bands.length === 5 && typeof bands[0] === 'number') eqGains = bands.map((n) => Number(n) || 0);
      else if (bands.length === 5 && typeof bands[0] === 'object') eqGains = bands.map((b) => Number(b?.gain ?? b?.value) || 0);
    }
    applyEqGains();
    if (!nativeBackend) switchAudioIfNeeded(queue[index]?.url || '');
  },
  add: async (tracks, insertIndex) => {
    const arr = (Array.isArray(tracks) ? tracks : [tracks]).filter(Boolean);
    if (!arr.length) return;
    if (nativeBackend) { await nativeBackend.add(arr, insertIndex); return; }
    const wasEmpty = queue.length === 0;
    if (typeof insertIndex === 'number' && insertIndex >= 0 && insertIndex <= queue.length) {
      queue.splice(insertIndex, 0, ...arr);
      if (!wasEmpty && insertIndex <= index) index += arr.length;
    } else {
      queue.push(...arr);
    }
    if (wasEmpty) {
      index = Math.max(0, Math.min(index, queue.length - 1));
      await loadCurrent(false);
      notifyTrackChange(-1, null);
    }
    emit();
  },
  reset: async () => {
    queue = []; index = 0; shouldPlay = false; pos = 0; dur = 0;
    if (nativeBackend) { await nativeBackend.reset(); emit(); return; }
    if (audio) { audio.pause(); audio.removeAttribute('src'); try { audio.load(); } catch {} }
    updateMediaSession();
    emit();
  },
  play: async () => {
    shouldPlay = true;
    if (nativeBackend) { await nativeBackend.play(); return; }
    if (!audio) return;
    if (!audio.src && queue[index]?.url) await loadCurrent(false);
    if (!audio.src) return;
    try { await audio.play(); } catch {}
    updateMediaSession();
    emit(Event.PlaybackState, { state: State.Playing });
    emit();
  },
  pause: async () => {
    shouldPlay = false;
    if (nativeBackend) { await nativeBackend.pause(); return; }
    audio?.pause();
    emit();
  },
  stop: async () => {
    shouldPlay = false;
    if (nativeBackend) { await nativeBackend.stop(); return; }
    audio?.pause();
    if (audio) audio.currentTime = 0;
    pos = 0;
    emit(Event.PlaybackState, { state: State.Stopped });
    emit();
  },
  skip: async (i) => {
    if (i < 0 || i >= queue.length) return;
    if (nativeBackend) { await nativeBackend.skip(i); return; }
    const lastIndex = index;
    const lastTrack = queue[index] || null;
    index = i;
    pos = 0;
    await loadCurrent(shouldPlay);
    if (lastIndex !== index) notifyTrackChange(lastIndex, lastTrack);
  },
  skipToNext: async () => {
    if (nativeBackend) { await nativeBackend.skipToNext(); return; }
    if (index < queue.length - 1) await TrackPlayer.skip(index + 1);
    else if (repeat === RepeatMode.Queue && queue.length) await TrackPlayer.skip(0);
  },
  skipToPrevious: async () => {
    if (nativeBackend) { await nativeBackend.skipToPrevious(); return; }
    if (audio && audio.currentTime > 3) { await TrackPlayer.seekTo(0); return; }
    if (index > 0) await TrackPlayer.skip(index - 1);
    else if (repeat === RepeatMode.Queue && queue.length) await TrackPlayer.skip(queue.length - 1);
  },
  seekTo: async (sec) => {
    if (nativeBackend) { await nativeBackend.seekTo(sec); return; }
    if (audio && audio.src) { audio.currentTime = Math.max(0, Number(sec) || 0); pos = audio.currentTime; emit(); }
  },
  setRate: async (r) => {
    rate = r;
    if (nativeBackend) { await nativeBackend.setRate(r); return; }
    if (audio) audio.playbackRate = r;
    emit();
  },
  getRate: async () => rate,
  setVolume: async (v) => { if (nativeBackend) { await nativeBackend.setVolume(v); return; } if (audio) audio.volume = v; },
  setRepeatMode: async (m) => { repeat = m; if (nativeBackend) await nativeBackend.setRepeatMode(m); emit(); },
  getRepeatMode: async () => repeat,
  getQueue: async () => queue.slice(),
  getActiveTrackIndex: async () => index,
  getActiveTrack: async () => queue[index] || null,
  getTrack: async (i) => queue[i] || null,
  getPlaybackState: async () => {
    if (nativeBackend) return { state: await nativeBackend.getState() };
    return { state: currentStateValue() };
  },
  getProgress: async () => ({ position: pos || audio?.currentTime || 0, duration: dur || (isFinite(audio?.duration) ? audio.duration : 0) || 0, buffered: 0 }),
  getPosition: async () => (nativeBackend ? pos : (audio?.currentTime ?? pos ?? 0)),
  getDuration: async () => (nativeBackend ? dur : (isFinite(audio?.duration) ? audio.duration : dur || 0)),
  remove: async (iOrArr) => {
    const indices = (Array.isArray(iOrArr) ? iOrArr : [iOrArr]).filter((n) => Number.isInteger(n) && n >= 0 && n < queue.length).sort((a, b) => b - a);
    if (!indices.length) return;
    if (nativeBackend) { await nativeBackend.remove(indices); return; }
    const wasPlaying = shouldPlay;
    const oldIndex = index;
    const activeTrack = queue[oldIndex];
    indices.forEach((x) => queue.splice(x, 1));
    if (!queue.length) {
      index = 0; shouldPlay = false; pos = 0; dur = 0;
      if (audio) { audio.pause(); audio.removeAttribute('src'); try { audio.load(); } catch {} }
      updateMediaSession();
    } else if (!activeTrack || !queue.includes(activeTrack)) {
      index = Math.min(Math.max(0, oldIndex), queue.length - 1);
      pos = 0;
      await loadCurrent(wasPlaying);
      notifyTrackChange(oldIndex, activeTrack);
    } else {
      index = queue.indexOf(activeTrack);
    }
    emit(Event.PlaybackQueueChanged, {});
    emit();
  },
  move: async (from, to) => {
    if (from === to || from < 0 || to < 0 || from >= queue.length || to >= queue.length) return;
    if (nativeBackend) { await nativeBackend.move(from, to); return; }
    const activeTrack = queue[index];
    const [it] = queue.splice(from, 1);
    queue.splice(to, 0, it);
    index = queue.indexOf(activeTrack);
    emit(Event.PlaybackQueueChanged, {});
    emit();
  },
  updateTrackUrl: async (id, url) => {
    const key = String(id);
    const idx = queue.findIndex((t) => String(t.id) === key);
    if (idx < 0 || !url) return;
    queue[idx] = { ...queue[idx], url };
    if (idx === index && !nativeBackend && audio) {
      const prevPos = audio.currentTime || 0;
      const wasPlaying = shouldPlay;
      audio.src = resolveAudioSrc(url);
      audio.playbackRate = rate;
      if (prevPos > 0) {
        const restore = () => { try { audio.currentTime = prevPos; } catch {} };
        if (audio.readyState >= 1) restore();
        else audio.addEventListener('loadedmetadata', restore, { once: true });
      }
      if (wasPlaying) audio.play().catch(() => {});
    }
    emit();
  },
  updateMetadataForTrack: async (id, metadata = {}) => {
    const key = String(id);
    const idx = queue.findIndex((t) => String(t.id) === key);
    if (idx < 0) return;
    queue[idx] = { ...queue[idx], ...metadata };
    updateMediaSession();
    emit();
  },
  addEventListener: (event, handler) => {
    if (!event) return { remove: () => {} };
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(handler);
    return { remove: () => listeners.get(event)?.delete(handler) };
  },
  registerPlaybackService: async (service) => { if (service) await service(); },
};

export default TrackPlayer;
export const usePlaybackState = () => {
  const [, setT] = React.useState(0);
  React.useEffect(() => {
    const h = () => setT((x) => x + 1);
    window.addEventListener('reel-playback', h);
    return () => window.removeEventListener('reel-playback', h);
  }, []);
  const s = nativeBackend
    ? (lastSnapState && lastSnapState !== State.None ? lastSnapState : (shouldPlay ? State.Playing : (queue.length ? State.Paused : State.None)))
    : currentStateValue();
  return { state: s, track: queue[index] || null };
};
export const useIsPlaying = () => usePlaybackState().state === State.Playing;
export const useProgress = (interval = 500) => {
  const [p, setP] = React.useState({ position: 0, duration: 0, buffered: 0 });
  React.useEffect(() => {
    const t = setInterval(() => {
      const position = nativeBackend ? pos : (audio?.currentTime || 0);
      const duration = nativeBackend ? dur : (isFinite(audio?.duration) ? audio.duration : (dur || 0));
      setP({ position: position || 0, duration: duration || 0, buffered: 0 });
    }, interval);
    return () => clearInterval(t);
  }, [interval]);
  return p;
};
export const useActiveTrack = () => {
  const [, setT] = React.useState(0);
  React.useEffect(() => { const h = () => setT((x) => x + 1); window.addEventListener('reel-playback', h); return () => window.removeEventListener('reel-playback', h); }, []);
  return queue[index] || null;
};
