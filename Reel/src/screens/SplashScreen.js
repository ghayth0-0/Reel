import { useEffect, useRef } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeOut, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeContext';

function Dot({ delay }) {
  const opacity = useSharedValue(0.25);
  useEffect(() => {
    opacity.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 350, delay }),
        withTiming(0.25, { duration: 350 }),
      ),
      -1,
      false,
    );
  }, [delay, opacity]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return <Animated.View style={[{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#ff4fa3' }, style]} />;
}

export default function SplashScreen({ ready, onFinish }) {
  const { theme, settings } = useTheme();
  const started = useRef(Date.now());

  useEffect(() => {
    if (!ready) return;
    const wait = Math.max(0, 950 - (Date.now() - started.current));
    const t = setTimeout(onFinish, wait);
    return () => clearTimeout(t);
  }, [ready, onFinish]);

  return (
    <Animated.View exiting={FadeOut.duration(360)} style={[styles.root, { backgroundColor: theme.bg }]}>
      <View style={styles.logo}>
        <Image
          source={{ uri: '/icon.png' }}
          resizeMode="contain"
          style={{ width: 112, height: 112, borderRadius: settings.squareCorners ? 0 : 26 }}
        />
      </View>
      <Text style={[styles.name, { color: theme.ink }]}>REEL</Text>
      <Text style={[styles.tag, { color: theme.dim }]}>Works offline. No account.</Text>
      <View style={styles.dots}>
        <Dot delay={0} />
        <Dot delay={140} />
        <Dot delay={280} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', zIndex: 100 },
  logo: { marginBottom: 18 },
  name: { fontSize: 36, fontWeight: '900', letterSpacing: 6 },
  tag: { fontSize: 13, marginTop: 8 },
  dots: { flexDirection: 'row', gap: 8, marginTop: 34 },
});
