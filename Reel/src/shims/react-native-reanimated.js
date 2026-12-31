import React from 'react';
import { View, Text, Image, ScrollView, StyleSheet } from './react-native.js';

const Animated = {
  View,
  Text,
  Image,
  ScrollView,
  createAnimatedComponent: (c) => c,
  addWhitelistedUIProps: () => {},
  addWhitelistedNativeProps: () => {},
};

export default Animated;
export const useSharedValue = (init) => {
  const ref = React.useRef(null);
  if (!ref.current) ref.current = { value: init };
  return ref.current;
};
export const useAnimatedStyle = (fn, _deps) => {
  try { return fn() || {}; } catch { return {}; }
};
export const useDerivedValue = (fn, _deps) => {
  const v = useSharedValue(undefined);
  try { v.value = typeof fn === 'function' ? fn() : fn; } catch {}
  return v;
};
export const useAnimatedScrollHandler = (_handlers) => () => {};
export const useAnimatedProps = (_fn) => ({});
export const useAnimatedReaction = (_prepare, _react, _deps) => {};
export const withTiming = (v, _config, cb) => { if (typeof cb === 'function') cb(true); return v; };
export const withSpring = (v, _config, cb) => { if (typeof cb === 'function') cb(true); return v; };
export const withRepeat = (v) => v;
export const withSequence = (...v) => v[v.length - 1];
export const withDelay = (_d, v) => v;
export const cancelAnimation = (_sv) => {};
export const runOnJS = (fn) => (...args) => (typeof fn === 'function' ? fn(...args) : undefined);
export const runOnUI = (fn) => (...args) => (typeof fn === 'function' ? fn(...args) : undefined);
export const interpolate = (v, input, output) => {
  if (!input?.length || !output?.length) return output?.[0] ?? 0;
  const x = Number(v) || 0;
  if (x <= input[0]) return output[0];
  for (let i = 1; i < input.length; i++) {
    if (x <= input[i]) {
      const i0 = input[i - 1], i1 = input[i], o0 = output[i - 1], o1 = output[i];
      if (i1 === i0) return o1;
      const t = (x - i0) / (i1 - i0);
      return o0 + t * (o1 - o0);
    }
  }
  return output[output.length - 1];
};
export const Extrapolation = { CLAMP: 'clamp', EXTEND: 'extend', IDENTITY: 'identity' };
export const Easing = {
  linear: (x) => x,
  ease: (x) => x,
  quad: (x) => x,
  cubic: (x) => x,
  bezier: () => (x) => x,
  in: (fn) => fn,
  out: (fn) => fn,
  inOut: (fn) => fn,
  sin: (x) => x,
  circle: (x) => x,
  exp: (x) => x,
};
const anim = { duration: () => anim, delay: () => anim, springify: () => anim, damping: () => anim, stiffness: () => anim };
export const FadeIn = anim;
export const FadeOut = anim;
export const FadeInDown = anim;
export const FadeInUp = anim;
export const SlideInDown = anim;
export const SlideOutDown = anim;
export const Layout = anim;
export const FadeOutDown = anim;
export const FadeOutUp = anim;

