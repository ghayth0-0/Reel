import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeContext';
import Cover from './Cover';
import { Icon } from './Icons';

function formatDuration(ms) {
  const total = Math.floor((Number(ms) || 0) / 1000);
  if (!total) return '--:--';
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function TrackRow({
  track,
  onPlay,
  onMore,
  onLike,
  onEnqueue,
  showAlbum = false,
  badge,
  compact = false,
}) {
  const { theme, settings } = useTheme();
  const dx = useSharedValue(0);
  const r = settings.squareCorners ? 0 : 12;

  const pan = Gesture.Pan()
    .activeOffsetX([-18, 18])
    .failOffsetY([-14, 14])
    .onUpdate((e) => {
      dx.value = Math.max(-120, Math.min(0, e.translationX));
    })
    .onEnd((e) => {
      if (e.translationX < -62 && onEnqueue) {
        runOnJS(onEnqueue)(track);
      }
      dx.value = withSpring(0, { damping: 18, stiffness: 220 });
    });

  const animated = useAnimatedStyle(() => ({
    transform: [{ translateX: dx.value }],
  }));

  const missing = !!track.missing || !track.path;
  const isPreview = /preview/i.test(`${track.license || ''} ${track.source || ''} ${track.genre || ''}`);
  const shownBadge = badge !== undefined ? badge : (track.encrypted ? 'VAULT' : (isPreview ? '30s PREVIEW' : ''));
  const badgeColor = shownBadge === 'VAULT' ? theme.a : theme.b;

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={animated}>
        <View
          style={[
            styles.row,
            {
              backgroundColor: theme.card,
              borderRadius: r,
              borderColor: theme.line,
              paddingVertical: compact ? 7 : 9,
            },
          ]}
          data-track-id={String(track.id)}
          data-jump={String(track.title || '').charAt(0).toUpperCase()}
        >
          <TouchableOpacity
            onPress={missing ? onMore : () => onPlay(track)}
            style={styles.left}
            activeOpacity={0.75}
            accessibilityLabel={`${missing ? 'Link or find' : 'Play'} ${track.title || 'Untitled'}`}
          >
            <Cover track={track} size={compact ? 38 : 44} radius={8} />
            <View style={styles.meta}>
              <Text numberOfLines={1} style={[styles.title, { color: missing ? theme.dim : theme.ink, fontSize: compact ? 14 : 15 * (theme.fontScale || 1) }]}>
                {track.title || 'Untitled'}
              </Text>
              <Text numberOfLines={1} style={[styles.sub, { color: theme.dim }]}>
                {track.artist || 'Unknown artist'}{showAlbum && track.album ? ` · ${track.album}` : ''}
              </Text>
            </View>
          </TouchableOpacity>
          <View style={styles.right}>
            {shownBadge && !missing ? (
              <View style={[styles.badge, { backgroundColor: theme.card2, borderRadius: settings.squareCorners ? 0 : 6 }]}>
                <Text style={[styles.badgeText, { color: badgeColor }]}>{shownBadge}</Text>
              </View>
            ) : null}
            {!missing && !shownBadge ? (
              <Text style={[styles.duration, { color: theme.dim }]}>
                {formatDuration(track.duration_ms)}
              </Text>
            ) : null}
            {missing ? (
              <View style={[styles.missing, { borderColor: theme.b, borderRadius: settings.squareCorners ? 0 : 6 }]}>
                <Text style={[styles.missingText, { color: theme.b }]}>Link</Text>
              </View>
            ) : null}
            {onLike && !missing ? (
              <TouchableOpacity onPress={() => onLike(track.id)} hitSlop={6} accessibilityLabel={`Like ${track.title}`} style={styles.icon}>
                <Icon name="heart" size={18} color={track.liked ? theme.b : theme.dim} fill={track.liked ? 'filled' : 'none'} />
              </TouchableOpacity>
            ) : null}
            {onMore ? (
              <TouchableOpacity onPress={() => onMore(track)} hitSlop={6} accessibilityLabel={`Options for ${track.title}`} style={styles.icon}>
                <Icon name="more" size={18} color={theme.dim} />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    borderWidth: 1,
    marginBottom: 8,
    gap: 8,
  },
  left: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  meta: { flex: 1, minWidth: 0 },
  title: { fontSize: 15, fontWeight: '700' },
  sub: { fontSize: 12, marginTop: 3 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 },
  badge: { paddingHorizontal: 5, paddingVertical: 2, borderRadius: 6 },
  badgeText: { fontSize: 8.5, fontWeight: '800', letterSpacing: 0.3 },
  duration: { fontSize: 11, fontVariant: ['tabular-nums'], minWidth: 32, textAlign: 'right' },
  missing: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  missingText: { fontSize: 10, fontWeight: '800' },
  icon: { width: 28, height: 36, alignItems: 'center', justifyContent: 'center' },
});
