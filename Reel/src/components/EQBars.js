import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeContext';

function Bar({ index, playing, calm, height, width, a, b }) {
  const scale = useSharedValue(0.18);
  const duration = 350 + ((index * 67) % 500);
  const delay = -((index * 113) % 900);

  useEffect(() => {
    if (playing && !calm) {
      scale.value = withDelay(
        delay,
        withRepeat(
          withSequence(
            withTiming(1, { duration, easing: Easing.inOut(Easing.quad) }),
            withTiming(0.18, { duration: duration * 0.85, easing: Easing.inOut(Easing.quad) }),
          ),
          -1,
          false,
        ),
      );
    } else {
      cancelAnimation(scale);
      scale.value = withTiming(0.18, { duration: 200 });
    }
    return () => cancelAnimation(scale);
  }, [playing, calm, duration, delay, scale]);

  const style = useAnimatedStyle(() => ({
    transform: [{ scaleY: scale.value }],
  }));

  return (
    <Animated.View
      style={[
        styles.bar,
        {
          height,
          width,
          backgroundColor: index % 3 === 0 ? b : a,
          transformOrigin: 'bottom',
        },
        style,
      ]}
    />
  );
}

export default function EQBars({ playing, count = 24, height = 34, width = 160 }) {
  const { theme, settings } = useTheme();
  const gap = 2;
  const barWidth = Math.max(2, (width - gap * (count - 1)) / count);
  return (
    <View style={[styles.row, { width, height }]} pointerEvents="none">
      {Array.from({ length: count }).map((_, i) => (
        <Bar
          key={i}
          index={i}
          playing={playing}
          calm={settings.calmMotion}
          height={height}
          width={barWidth}
          a={theme.a}
          b={theme.b}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 2, alignItems: 'flex-end' },
  bar: { borderRadius: 2, opacity: 0.9 },
});
