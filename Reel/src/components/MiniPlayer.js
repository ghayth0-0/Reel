import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { usePlaybackState, useProgress, State } from 'react-native-track-player';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLibrary } from '../store/useLibrary';
import { useTheme } from '../theme/ThemeContext';
import { togglePlayback, TrackPlayer } from '../services/playback';
import Cover from './Cover';
import EQBars from './EQBars';
import { Icon } from './Icons';
import Haptics from 'react-native-haptic-feedback';

export default function MiniPlayer() {
  const { theme, settings } = useTheme();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const playback = usePlaybackState();
  const { position, duration } = useProgress(500);
  const tracks = useLibrary((s) => s.tracks);
  const toggleLike = useLibrary((s) => s.toggleLike);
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
  if (!track) return null;

  const pct = duration > 0 ? Math.min(1, position / duration) : 0;
  const r = settings.squareCorners ? 0 : 12;

  const open = () => {
    Haptics.trigger('impactLight');
    navigation.navigate('Player');
  };

  return (
    <View style={[styles.wrap, { bottom: insets.bottom + 58 }]} pointerEvents="box-none">
      <View style={[styles.box, { backgroundColor: theme.glass, borderColor: theme.line, borderRadius: r }]}>
        <View style={[styles.progressTrack, { backgroundColor: theme.line }]}>
          <View style={[styles.progressFill, { width: `${pct * 100}%`, backgroundColor: theme.b }]} />
        </View>
        <TouchableOpacity onPress={open} style={styles.info} activeOpacity={0.85}>
          <Cover track={track} size={42} radius={8} />
          <View style={styles.meta}>
            <Text numberOfLines={1} style={[styles.title, { color: theme.ink }]}>{track.title}</Text>
            <Text numberOfLines={1} style={[styles.artist, { color: theme.dim }]}>{track.artist}</Text>
          </View>
        </TouchableOpacity>
        <View style={styles.bars}>
          <EQBars playing={playing} count={3} height={16} width={16} />
        </View>
        {libTrack ? (
          <TouchableOpacity
            onPress={() => toggleLike(track.id)}
            hitSlop={6}
            accessibilityLabel="Like current track"
            style={styles.iconBtn}
          >
            <Icon name="heart" size={20} color={track.liked ? theme.b : theme.dim} fill={track.liked ? 'filled' : 'none'} />
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          onPress={() => togglePlayback()}
          hitSlop={6}
          accessibilityLabel={playing ? 'Pause' : 'Play'}
          style={styles.iconBtn}
        >
          <Icon name={playing ? 'pause' : 'play'} size={22} color={theme.ink} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => TrackPlayer.skipToNext()}
          hitSlop={6}
          accessibilityLabel="Next track"
          style={styles.iconBtn}
        >
          <Icon name="next" size={20} color={theme.ink} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 10, right: 10, zIndex: 40 },
  box: {
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 20,
    elevation: 12,
    overflow: 'hidden',
  },
  progressTrack: { position: 'absolute', top: 0, left: 0, right: 0, height: 3 },
  progressFill: { height: 3 },
  info: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  meta: { flex: 1, minWidth: 0 },
  title: { fontSize: 14, fontWeight: '800' },
  artist: { fontSize: 12, marginTop: 2 },
  bars: { marginRight: 4, marginLeft: 4 },
  iconBtn: { width: 32, height: 40, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
});
