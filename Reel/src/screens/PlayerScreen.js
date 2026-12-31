import { useEffect, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePlaybackState, useProgress, State } from 'react-native-track-player';
import Haptics from 'react-native-haptic-feedback';
import { useLibrary } from '../store/useLibrary';
import { useTheme } from '../theme/ThemeContext';
import {
  cancelSleepTimer,
  clearUpcomingQueue,
  cycleRepeat,
  getSleepStatus,
  moveQueueItem,
  removeQueueItem,
  setEqualizer,
  setSpeed,
  skipBy,
  startSleepTimer,
  togglePlayback,
  TrackPlayer,
  RepeatMode,
} from '../services/playback';
import { getLyrics } from '../services/scanner';
import { fetchLyrics, saveLyricsOverride } from '../services/lyricsFetch';
import { fetchArtwork } from '../services/artwork';
import { activeLyricLine, parseLrc } from '../services/lyrics';
import { getPref, setPref } from '../store/prefs';
import EQBars from '../components/EQBars';
import Cover from '../components/Cover';
import { Icon } from '../components/Icons';
import { Chip } from '../components/UI';

const SPEEDS = [0.75, 1, 1.25, 1.5];
const EQ_PRESETS = {
  Flat: [0, 0, 0, 0, 0],
  Bass: [9, 5, 0, -1, -2],
  Vocal: [-2, 2, 6, 3, -1],
  Treble: [-2, -1, 0, 5, 9],
  Loudness: [4, 2, 0, 3, 5],
};

function fmt(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export default function PlayerScreen() {
  const { theme, settings } = useTheme();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const playback = usePlaybackState();
  const { position, duration } = useProgress(250);
  const tracks = useLibrary((s) => s.tracks);
  const toggleLike = useLibrary((s) => s.toggleLike);
  const showToast = useLibrary((s) => s.showToast);
  const [tab, setTab] = useState(null);
  const [speed, setSpeedState] = useState(() => getPref('playbackRate', 1));
  const [repeat, setRepeat] = useState('off');
  const [sleepLeft, setSleepLeft] = useState(null);
  const [lyricsText, setLyricsText] = useState('');
  const [lyricsBusy, setLyricsBusy] = useState(false);
  const [lyricsEditing, setLyricsEditing] = useState(false);
  const [lyricsDraft, setLyricsDraft] = useState('');
  const [eqEnabled, setEqEnabled] = useState(() => getPref('eqEnabled', false));
  const [eqBands, setEqBands] = useState(() => getPref('eqBands', EQ_PRESETS.Flat));
  const [queue, setQueue] = useState([]);
  const [queueIndex, setQueueIndex] = useState(-1);
  const [rateOpen, setRateOpen] = useState(false);
  const glow = useSharedValue(0.35);
  const translateY = useSharedValue(0);

  const playing = playback.state === State.Playing || playback.state === State.Buffering;
  const activeId = playback.track?.id;
  const libTrack = tracks.find((t) => String(t.id) === String(activeId)) || null;
  const track = libTrack || (playback.track
    ? {
        ...playback.track,
        path: playback.track.url || '',
        cover_path: playback.track.artwork || '',
        cover_url: playback.track.artwork || '',
        duration_ms: (Number(playback.track.duration) || 0) * 1000,
      }
    : null);

  useEffect(() => {
    if (playing && !settings.calmMotion) {
      glow.value = withRepeat(withTiming(0.65, { duration: 1800, easing: Easing.inOut(Easing.quad) }), -1, true);
    } else {
      cancelAnimation(glow);
      glow.value = withTiming(0.28, { duration: 300 });
    }
    return () => cancelAnimation(glow);
  }, [playing, settings.calmMotion, glow]);

  useEffect(() => {
    const t = setInterval(() => {
      const s = getSleepStatus();
      setSleepLeft(s ? s.remaining : null);
    }, 5000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    TrackPlayer.getRepeatMode().then((m) => setRepeat(Number(m))).catch(() => {});
    setEqualizer(getPref('eqBands', EQ_PRESETS.Flat), getPref('eqEnabled', false)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!track) {
      setLyricsText('');
      return;
    }
    getLyrics(track).then((text) => setLyricsText(text || '')).catch(() => setLyricsText(''));
  }, [track?.id]);

  useEffect(() => {
    if (tab !== 'queue') return;
    Promise.all([TrackPlayer.getQueue(), TrackPlayer.getActiveTrackIndex()])
      .then(([q, idx]) => { setQueue(q); setQueueIndex(idx); })
      .catch(() => {});
  }, [tab]);

  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value }));
  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.value }] }));

  const dismiss = (() => {
    try {
      const g = Gesture?.Pan?.();
      if (!g || typeof g.onUpdate !== 'function') return Gesture?.Pan?.() || g;
      return g
        .activeOffsetY?.([20, 20])
        ?.failOffsetX?.([-30, 30])
        ?.onUpdate?.((e) => { translateY.value = Math.max(0, e?.translationY || 0); })
        ?.onEnd?.((e) => {
          if ((e?.translationY || 0) > 100) runOnJS(navigation.goBack)();
          translateY.value = withTiming(0, { duration: 220 });
        }) || g;
    } catch {
      return Gesture?.Pan?.();
    }
  })();

  const seekGesture = (() => {
    try {
      const g = Gesture?.Pan?.();
      if (!g || typeof g.onUpdate !== 'function') return g;
      return g.onUpdate((e) => {
        if (!duration) return;
        const pos = Math.max(0, Math.min(duration, position + (e?.translationX || 0) * (duration / 320)));
        runOnJS(TrackPlayer.seekTo)(pos);
      }) || g;
    } catch {
      return Gesture?.Pan?.();
    }
  })();

  const applyEq = async (bands, enabled) => {
    setEqBands(bands);
    setEqEnabled(enabled);
    setPref('eqBands', bands);
    setPref('eqEnabled', enabled);
    const ok = await setEqualizer(bands, enabled);
    if (!ok) showToast('Equalizer unavailable on this device');
    else showToast(enabled ? 'Equalizer on' : 'Equalizer off');
  };

  const doFetchLyrics = async () => {
    if (!track) return;
    setLyricsBusy(true);
    try {
      const res = await fetchLyrics(track, { force: true });
      if (res?.text) {
        setLyricsText(res.text);
        showToast(`Lyrics found (${res.source})`);
      } else {
        showToast('No lyrics found online — you can enter your own');
      }
    } catch {
      showToast('Lyrics lookup failed');
    } finally {
      setLyricsBusy(false);
    }
  };

  const doFetchArtwork = async () => {
    if (!libTrack) return;
    try {
      const path = await fetchArtwork(libTrack, { force: true });
      if (path) {
        useLibrary.getState().updateTrack(libTrack.id, { cover_path: path });
        showToast('Artwork updated');
      } else {
        showToast('No cover art found online');
      }
    } catch {
      showToast('Artwork lookup failed');
    }
  };

  if (!track) {
    return (
      <View style={[styles.root, { backgroundColor: theme.bg, paddingTop: insets.top + 16 }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.topRow}>
          <Icon name="down" size={24} color={theme.ink} />
          <Text style={[styles.topTitle, { color: theme.dim }]}>Now playing</Text>
        </TouchableOpacity>
        <View style={[styles.emptyArt, { backgroundColor: theme.card, borderColor: theme.line, borderRadius: settings.squareCorners ? 0 : 16 }]}>
          <Icon name="library" size={64} color={theme.b} />
        </View>
        <Text style={[styles.emptyHint, { color: theme.dim }]}>Play a song to see its cover here.</Text>
      </View>
    );
  }

  const pct = duration > 0 ? Math.min(1, position / duration) : 0;
  const artSize = Math.max(180, Math.min(320, width - 48, Math.floor(height * 0.34)));
  const lyrics = parseLrc(lyricsText);
  const plainLyrics = lyrics.length ? [] : String(lyricsText || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const activeLine = activeLyricLine(lyrics, position);
  const formatLabel = track.format
    ? `${track.format}${track.sample_rate ? ` ${(track.sample_rate / 1000).toFixed(1)} kHz` : ''}`
    : 'AUDIO';
  const repeatLabel = repeat === RepeatMode.Track ? 'Repeat one' : repeat === RepeatMode.Queue ? 'Repeat all' : 'Repeat off';

  return (
    <GestureDetector gesture={dismiss}>
      <Animated.View style={[styles.rootWrap, { backgroundColor: theme.bg }, sheetStyle]}>
        <ScrollView style={styles.root} contentContainerStyle={[styles.rootContent, { paddingTop: insets.top + 10 }]} showsVerticalScrollIndicator={false}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.glow,
            { backgroundColor: theme.b, opacity: 0.18, top: insets.top + 40 },
            glowStyle,
          ]}
        />
        <View style={styles.topRow}>
          <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12} style={styles.iconBtn}>
            <Icon name="down" size={24} color={theme.ink} />
          </TouchableOpacity>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={[styles.eyebrow, { color: theme.dim }]}>NOW PLAYING</Text>
            <Text numberOfLines={1} style={[styles.context, { color: theme.ink }]}>{track.album || 'On this phone'}</Text>
          </View>
          <TouchableOpacity onPress={() => setTab(tab === 'queue' ? null : 'queue')} hitSlop={12} accessibilityLabel="Queue" style={styles.iconBtn}>
            <Icon name="queue" size={22} color={theme.b} />
          </TouchableOpacity>
        </View>

        <View style={styles.stage}>
          <View style={[styles.artFrame, { borderRadius: settings.squareCorners ? 0 : 18, borderColor: theme.line }]}>
            <Cover track={track} size={artSize} radius={settings.squareCorners ? 0 : 16} />
          </View>
          {playing ? <EQBars playing count={12} height={16} width={100} /> : null}
        </View>

        <View style={styles.meta}>
          <View style={styles.metaText}>
            <Text numberOfLines={1} style={[styles.title, { color: theme.ink }]}>{track.title}</Text>
            <Text numberOfLines={1} style={[styles.artist, { color: theme.dim }]}>{track.artist || 'Unknown artist'}</Text>
            <View style={styles.metaBadges}>
              {track.encrypted ? <Text style={[styles.badge, { color: theme.a }]}>VAULT</Text> : null}
              {/preview/i.test(`${track.license || ''} ${track.source || ''} ${track.genre || ''}`) ? <Text style={[styles.badge, { color: theme.b }]}>30s PREVIEW</Text> : null}
              {libTrack ? <TouchableOpacity onPress={doFetchArtwork} accessibilityLabel="Fetch artwork"><Text style={[styles.badge, { color: theme.dim, textDecorationLine: 'underline' }]}>Fetch cover</Text></TouchableOpacity> : null}
            </View>
          </View>
          {libTrack ? (
            <TouchableOpacity onPress={() => toggleLike(track.id)} hitSlop={10} accessibilityLabel="Like current track" style={styles.iconBtn}>
              <Icon name="heart" size={24} color={track.liked ? theme.b : theme.dim} fill={track.liked ? 'filled' : 'none'} />
            </TouchableOpacity>
          ) : null}
        </View>

        <GestureDetector gesture={seekGesture}>
          <View style={styles.seekWrap} hitSlop={{ top: 14, bottom: 14, left: 0, right: 0 }}>
            <View style={[styles.seekTrack, { backgroundColor: theme.line }]}>
              <View style={[styles.seekFill, { width: `${pct * 100}%`, backgroundColor: theme.b }]} />
              <View style={[styles.seekThumb, { left: `${pct * 100}%`, backgroundColor: theme.b }]} />
            </View>
            <View style={styles.times}>
              <Text style={[styles.time, { color: theme.dim }]}>{fmt(position)}</Text>
              <Text style={[styles.format, { color: theme.a }]}>{formatLabel}</Text>
              <Text style={[styles.time, { color: theme.dim }]}>{fmt(duration)}</Text>
            </View>
          </View>
        </GestureDetector>

        <View style={styles.controls}>
          <TouchableOpacity
            onPress={async () => { const m = await cycleRepeat(); setRepeat(Number(m)); }}
            hitSlop={8}
            accessibilityLabel={repeatLabel}
            style={styles.ctrlSmall}
          >
            <Icon name="repeat" size={20} color={repeat === RepeatMode.Off ? theme.dim : theme.b} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => TrackPlayer.skipToPrevious()} hitSlop={8} accessibilityLabel="Previous track" style={styles.ctrlSmall}>
            <Icon name="prev" size={24} color={theme.ink} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => skipBy(-10)} hitSlop={8} style={styles.ctrlSmall}>
            <Icon name="back10" size={22} color={theme.dim} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => { Haptics.trigger('impactMedium'); togglePlayback(); }}
            accessibilityLabel={playing ? 'Pause' : 'Play'}
            style={[styles.bigPlay, { backgroundColor: theme.a }]}
          >
            <Icon name={playing ? 'pause' : 'play'} size={30} color="#fff" />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => skipBy(10)} hitSlop={8} accessibilityLabel="Skip forward 10 seconds" style={styles.ctrlSmall}>
            <Icon name="fwd10" size={22} color={theme.dim} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => TrackPlayer.skipToNext()} hitSlop={8} accessibilityLabel="Next track" style={styles.ctrlSmall}>
            <Icon name="next" size={24} color={theme.ink} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setRateOpen(true)}
            hitSlop={8}
            accessibilityLabel="Playback speed"
            style={styles.ctrlSmall}
          >
            <Text style={[styles.speedText, { color: theme.b }]}>{speed}×</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.tabs}>
          {[
            ['queue', 'queue', 'Queue'],
            ['lyrics', 'lyrics', 'Lyrics'],
            ['eq', 'eq', 'Equalizer'],
            ['sleep', 'sleep', 'Sleep'],
          ].map(([key, icon, label]) => (
            <TouchableOpacity
              key={key}
              onPress={() => setTab(tab === key ? null : key)}
              style={[styles.tab, { backgroundColor: tab === key ? theme.a : theme.card, borderColor: theme.line }]}
            >
              <Icon name={icon} size={17} color={tab === key ? '#fff' : theme.dim} />
              <Text style={[styles.tabText, { color: tab === key ? '#fff' : theme.dim }]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {sleepLeft ? <Text style={[styles.sleepHint, { color: theme.b }]}>Sleep timer: {sleepLeft} min left</Text> : null}

        {tab === 'lyrics' ? (
          <View style={[styles.panel, { backgroundColor: theme.card, borderColor: theme.line }]}>
            <View style={styles.panelHead}>
              <Text style={[styles.section, { color: theme.ink }]}>Lyrics</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity onPress={doFetchLyrics} disabled={lyricsBusy} accessibilityLabel="Fetch lyrics">
                  <Text style={[styles.lyricBtn, { color: theme.a }]}>{lyricsBusy ? 'Searching…' : 'Fetch'}</Text>
                </TouchableOpacity>
                {lyricsEditing ? (
                  <TouchableOpacity
                    accessibilityLabel="Save lyrics"
                    onPress={async () => {
                      saveLyricsOverride(track.id, lyricsDraft);
                      setLyricsText(lyricsDraft);
                      setLyricsEditing(false);
                      showToast('Lyrics saved');
                    }}
                  >
                    <Text style={[styles.lyricBtn, { color: theme.b }]}>Save</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    accessibilityLabel="Edit lyrics"
                    onPress={() => { setLyricsDraft(lyricsText); setLyricsEditing(true); }}
                  >
                    <Text style={[styles.lyricBtn, { color: theme.dim }]}>Edit</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
            {lyricsEditing ? (
              <TextInput
                multiline
                value={lyricsDraft}
                onChangeText={setLyricsDraft}
                placeholder="[00:12.00] Paste .lrc or plain lyrics…"
                placeholderTextColor={theme.dim}
                accessibilityLabel="Lyrics text"
                style={[styles.lyricEditor, { color: theme.ink, backgroundColor: theme.bg, borderColor: theme.line }]}
              />
            ) : lyrics.length ? (
              <ScrollView>
                {lyrics.map((l, i) => (
                  <TouchableOpacity key={i} onPress={() => TrackPlayer.seekTo(l.time)} accessibilityLabel={`Seek to lyric ${l.text}`}>
                    <Text style={[styles.lyric, { color: i === activeLine ? theme.b : theme.dim, fontWeight: i === activeLine ? '900' : '600' }]}>
                      {l.text}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            ) : plainLyrics.length ? (
              <ScrollView>
                {plainLyrics.map((line, i) => (
                  <Text key={i} style={[styles.lyric, { color: theme.dim, fontWeight: '600', fontSize: 15 }]}>{line}</Text>
                ))}
              </ScrollView>
            ) : (
              <Text style={[styles.panelEmpty, { color: theme.dim }]}>No lyrics yet. Tap Fetch to search LRCLIB, or Edit to write your own (supports [mm:ss.xx] timestamps).</Text>
            )}
          </View>
        ) : null}

        {tab === 'eq' ? (
          <View style={[styles.panel, { backgroundColor: theme.card, borderColor: theme.line }]}>
            <View style={styles.chips}>
              <Chip label={eqEnabled ? 'EQ On' : 'EQ Off'} active={eqEnabled} onPress={() => applyEq(eqBands, !eqEnabled)} />
              {Object.entries(EQ_PRESETS).map(([name, bands]) => (
                <Chip key={name} label={name} onPress={() => applyEq(bands, true)} />
              ))}
            </View>
            <View style={styles.eqBands}>
              {['60', '230', '910', '3.6k', '14k'].map((label, i) => (
                <View key={label} style={styles.eqCol}>
                  <Text style={[styles.eqVal, { color: theme.b }]}>{eqBands[i] > 0 ? `+${eqBands[i]}` : eqBands[i]}</Text>
                  <TouchableOpacity
                    onPress={() => {
                      const next = [...eqBands];
                      next[i] = Math.max(-12, Math.min(12, next[i] + 3));
                      applyEq(next, true);
                    }}
                    accessibilityLabel={`Increase ${label} Hz band`}
                    style={[styles.eqBar, { backgroundColor: theme.card2, height: 90, justifyContent: 'flex-end' }]}
                  >
                    <View style={{ height: `${((eqBands[i] + 12) / 24) * 100}%`, backgroundColor: theme.a }} />
                  </TouchableOpacity>
                  <Text style={[styles.eqLabel, { color: theme.dim }]}>{label}</Text>
                </View>
              ))}
            </View>
            <Text style={[styles.eqNote, { color: theme.dim }]}>5-band EQ · 60 / 230 / 910 / 3.6k / 14k Hz · active on local tracks</Text>
          </View>
        ) : null}

        {tab === 'sleep' ? (
          <View style={[styles.panel, { backgroundColor: theme.card, borderColor: theme.line }]}>
            <View style={styles.chips}>
              {[0, 15, 30, 60].map((m) => (
                <Chip
                  key={m}
                  label={m === 0 ? 'Off' : `${m} min`}
                  active={m === 0 ? !sleepLeft : sleepLeft === m}
                  onPress={() => {
                    cancelSleepTimer();
                    setSleepLeft(null);
                    if (m > 0) {
                      startSleepTimer(m, () => showToast('Sleep timer ended'));
                      setSleepLeft(m);
                    }
                    setPref('sleepMinutes', m);
                  }}
                />
              ))}
              <Chip label="End of song" onPress={async () => {
                const remaining = Math.max(1, Math.ceil((duration || 0) - position));
                startSleepTimer(remaining / 60, () => showToast('Sleep timer ended'));
                setSleepLeft(1);
                showToast('Pauses at end of song');
              }} />
            </View>
          </View>
        ) : null}

        {tab === 'queue' ? (
          <View style={[styles.panel, { backgroundColor: theme.card, borderColor: theme.line }]}>
            <View style={styles.queueHead}>
              <Text style={[styles.section, { color: theme.ink }]}>Up next ({Math.max(0, queue.length - queueIndex - 1)})</Text>
              <TouchableOpacity onPress={async () => { await clearUpcomingQueue(); setQueue(await TrackPlayer.getQueue()); }} accessibilityLabel="Clear upcoming queue">
                <Text style={[styles.clear, { color: theme.b }]}>Clear</Text>
              </TouchableOpacity>
            </View>
            {queue.slice(queueIndex + 1).map((q, i) => {
              const idx = queueIndex + 1 + i;
              return (
                <View key={String(q.id) + idx} style={styles.qRow}>
                  <Cover track={{ title: q.title, artist: q.artist, cover_url: q.artwork || '', cover_path: q.artwork || '' }} size={36} radius={6} />
                  <Text numberOfLines={1} style={[styles.qTitle, { color: theme.ink }]}>{q.title}</Text>
                  <TouchableOpacity onPress={async () => { await moveQueueItem(idx, Math.max(queueIndex + 1, idx - 1)); setQueue(await TrackPlayer.getQueue()); }} accessibilityLabel={`Move ${q.title} up`}>
                    <Icon name="down" size={16} color={theme.dim} style={{ transform: [{ rotate: '180deg' }] }} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={async () => { await removeQueueItem(idx); setQueue(await TrackPlayer.getQueue()); }} accessibilityLabel={`Remove ${q.title} from queue`}>
                    <Icon name="close" size={16} color={theme.dim} />
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        ) : null}

        <Modal visible={rateOpen} transparent animationType="fade" onRequestClose={() => setRateOpen(false)}>
          <TouchableOpacity style={styles.modalBackdrop} onPress={() => setRateOpen(false)}>
            <View style={[styles.modalBox, { backgroundColor: theme.card }]}>
              <Text style={[styles.modalTitle, { color: theme.ink }]}>Playback speed</Text>
              <View style={styles.chips}>
                {SPEEDS.map((r) => (
                  <Chip key={r} label={`${r}×`} active={speed === r} onPress={async () => {
                    setSpeedState(r);
                    setPref('playbackRate', r);
                    await setSpeed(r);
                    setRateOpen(false);
                  }} />
                ))}
              </View>
            </View>
          </TouchableOpacity>
        </Modal>
        </ScrollView>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  rootWrap: { flex: 1, overflow: 'hidden' },
  root: { flex: 1, paddingHorizontal: 14 },
  rootContent: { paddingBottom: 24 },
  glow: { position: 'absolute', left: -60, right: -60, width: undefined, height: 420, borderRadius: 300 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  topTitle: { fontSize: 15, fontWeight: '700' },
  eyebrow: { fontSize: 10, fontWeight: '900', letterSpacing: 1.8 },
  context: { fontSize: 13, fontWeight: '700', marginTop: 2 },
  iconBtn: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  stage: { alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: 12 },
  artFrame: { borderWidth: 1, padding: 4, shadowColor: 'rgba(0,0,0,0.45)', shadowOpacity: 0.35, shadowRadius: 24, elevation: 8 },
  emptyArt: { width: 220, height: 220, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginTop: 60 },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 10 },
  metaText: { flex: 1, minWidth: 0, alignItems: 'center' },
  title: { fontSize: 21, fontWeight: '900', letterSpacing: -0.5, textAlign: 'center' },
  artist: { fontSize: 14, marginTop: 3, textAlign: 'center' },
  seekWrap: { marginTop: 18 },
  seekTrack: { height: 6, borderRadius: 3, position: 'relative' },
  seekFill: { height: 6, borderRadius: 3 },
  seekThumb: { position: 'absolute', top: -5, width: 16, height: 16, borderRadius: 8, marginLeft: -8 },
  times: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 9 },
  time: { fontSize: 12, fontVariant: ['tabular-nums'] },
  format: { fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 14, gap: 2, flexWrap: 'nowrap' },
  ctrlSmall: { width: 30, minWidth: 30, height: 42, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  bigPlay: { width: 56, height: 56, borderRadius: 999, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  speedText: { fontSize: 12, fontWeight: '900' },
  tabs: { flexDirection: 'row', gap: 6, marginTop: 14 },
  tab: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderWidth: 1, paddingVertical: 9, borderRadius: 10 },
  tabText: { fontSize: 10, fontWeight: '800' },
  sleepHint: { fontSize: 11, fontWeight: '800', marginTop: 8, textAlign: 'center' },
  metaBadges: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 5 },
  badge: { fontSize: 9.5, fontWeight: '900', letterSpacing: 0.5 },
  panel: { borderWidth: 1, borderRadius: 12, padding: 12, marginTop: 12, maxHeight: 220 },
  panelHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  lyricBtn: { fontSize: 12, fontWeight: '800' },
  lyricEditor: { borderWidth: 1, borderRadius: 8, padding: 10, minHeight: 130, textAlignVertical: 'top', fontSize: 13, lineHeight: 19 },
  panelEmpty: { fontSize: 13, lineHeight: 19 },
  lyric: { fontSize: 18, lineHeight: 30, marginVertical: 4 },
  eqNote: { fontSize: 10, textAlign: 'center', marginTop: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  eqBands: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  eqCol: { alignItems: 'center', gap: 5 },
  eqVal: { fontSize: 11, fontWeight: '800' },
  eqBar: { width: 22, borderRadius: 6, overflow: 'hidden' },
  eqLabel: { fontSize: 10, fontWeight: '700' },
  queueHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 },
  section: { fontSize: 14, fontWeight: '800' },
  clear: { fontSize: 12, fontWeight: '800' },
  qRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7 },
  qTitle: { flex: 1, fontSize: 13, fontWeight: '700' },
  arrow: { fontSize: 16, paddingHorizontal: 6 },
  emptyHint: { textAlign: 'center', marginTop: 20, fontSize: 14 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center' },
  modalBox: { width: '82%', padding: 20, borderRadius: 16 },
  modalTitle: { fontSize: 17, fontWeight: '900', marginBottom: 14 },
});
