import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeContext';

export default function Cassette({ playing, size = 260, variant = 'cassette', title = '', artist = '' }) {
  const { theme, settings } = useTheme();
  const spin = useSharedValue(0);
  const calm = settings.calmMotion;

  useEffect(() => {
    if (playing && !calm) {
      spin.value = withRepeat(withTiming(360, { duration: 3000, easing: Easing.linear }), -1, false);
    } else {
      cancelAnimation(spin);
    }
    return () => cancelAnimation(spin);
  }, [playing, calm, spin]);

  const reelStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value}deg` }],
  }));

  if (variant === 'poster') {
    return (
      <View style={[styles.posterStage, { width: size, height: size, borderRadius: size / 2 }]}>
        <Animated.View
          style={[
            styles.beam,
            { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.disc1 },
            reelStyle,
          ]}
        />
        <Animated.View
          style={[
            styles.beam2,
            { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.disc2 },
            reelStyle,
          ]}
        />
        <View style={[styles.posterCore, { width: size * 0.32, height: size * 0.32, borderRadius: size / 2, backgroundColor: theme.bg }]} />
      </View>
    );
  }

  const w = size;
  const h = Math.round(size * 0.66);
  const reelSize = Math.round(size * 0.19);
  const leftX = w * 0.29 - reelSize / 2;
  const rightX = w * 0.71 - reelSize / 2;
  const topY = h * 0.49 - reelSize / 2;
  const r = settings.squareCorners ? 0 : 10;

  return (
    <View style={[styles.stage, { width: w, height: h }]}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.shell, borderRadius: r }]} />
      <View style={{ position: 'absolute', left: w * 0.09, top: h * 0.07, width: w * 0.82, height: h * 0.42, borderRadius: r / 2, backgroundColor: theme.label }} />
      <View style={{ position: 'absolute', left: w * 0.09, top: h * 0.07, width: w * 0.82, height: h * 0.06, backgroundColor: theme.red }} />
      <View style={{ position: 'absolute', left: w * 0.09, top: h * 0.43, width: w * 0.82, height: h * 0.06, backgroundColor: theme.teal }} />
      <View style={{ position: 'absolute', left: w * 0.08, top: h * 0.32, width: w * 0.84, height: h * 0.46, borderRadius: r / 2, backgroundColor: theme.window }} />
      <View style={{ position: 'absolute', left: leftX + reelSize, top: topY + reelSize * 0.38, width: rightX - leftX - reelSize, height: reelSize * 0.24, backgroundColor: theme.tape }} />
      <View style={{ position: 'absolute', left: w * 0.5 - h * 0.025, top: h * 0.87 - h * 0.025, width: h * 0.05, height: h * 0.05, borderRadius: 999, backgroundColor: theme.shell }} />
      <View style={{ position: 'absolute', left: w * 0.14, top: h * 0.89 - 1, width: w * 0.21, height: 2, backgroundColor: '#6d7686' }} />
      <View style={{ position: 'absolute', left: w * 0.65, top: h * 0.89 - 1, width: w * 0.21, height: 2, backgroundColor: '#6d7686' }} />
      <Animated.View
        style={[
          styles.reel,
          reelStyle,
          { width: reelSize, height: reelSize, left: leftX, top: topY, borderColor: '#eeeeee' },
        ]}
      />
      <Animated.View
        style={[
          styles.reel,
          reelStyle,
          { width: reelSize, height: reelSize, left: rightX, top: topY, borderColor: '#eeeeee' },
        ]}
      />
      <View style={[styles.labelText, { left: w * 0.12, top: h * 0.15, width: w * 0.76 }]}>
        <Text numberOfLines={1} style={[styles.title, { color: '#15161c', fontSize: Math.max(11, w * 0.052) }]}>{title || 'REEL'}</Text>
        <Text numberOfLines={1} style={[styles.artist, { color: '#5b5f6c', fontSize: Math.max(9, w * 0.038) }]}>{artist || 'SIDE A'}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { alignSelf: 'center', justifyContent: 'center' },
  reel: {
    position: 'absolute',
    borderRadius: 999,
    borderWidth: 2,
    borderStyle: 'dashed',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  labelText: { position: 'absolute' },
  title: { fontWeight: '900', letterSpacing: -0.5 },
  artist: { fontWeight: '600', marginTop: 2 },
  posterStage: { alignSelf: 'center', overflow: 'hidden', justifyContent: 'center', alignItems: 'center' },
  beam: { position: 'absolute', opacity: 0.45, transform: [{ rotate: '-14deg' }] },
  beam2: { position: 'absolute', opacity: 0.35, transform: [{ rotate: '14deg' }] },
  posterCore: { position: 'absolute' },
});
