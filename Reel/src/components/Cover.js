import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { getFileUrl, readBlobFile, hydrateFileUrls } from 'react-native-fs';
import { coverGradient } from '../theme/themes';
import { useTheme } from '../theme/ThemeContext';

function isDirectUrl(u) {
  return /^(https?:|data:|blob:|content:|capacitor:)/i.test(String(u || ''));
}

export default function Cover({ track, size = 48, radius = 8, style }) {
  const { theme, settings } = useTheme();
  const [c1, c2] = coverGradient(`${track?.artist || ''}${track?.album || ''}${track?.title || ''}`);
  const rawCover = String(track?.cover_path || '').trim();
  const fallbackCover = String(track?.cover_url || '').trim();
  const [localUrl, setLocalUrl] = useState(() => (rawCover ? (getFileUrl(rawCover) || (isDirectUrl(rawCover) ? rawCover : null)) : null));
  const [failedLocal, setFailedLocal] = useState(false);
  const [failedFallback, setFailedFallback] = useState(false);
  const r = settings.squareCorners ? 0 : radius;

  useEffect(() => {
    let alive = true;
    let objectUrl = null;
    setFailedLocal(false);
    setFailedFallback(false);
    if (!rawCover) { setLocalUrl(null); return undefined; }
    if (isDirectUrl(rawCover)) { setLocalUrl(rawCover); return undefined; }
    const cached = getFileUrl(rawCover);
    if (cached) { setLocalUrl(cached); return undefined; }
    hydrateFileUrls().then(() => {
      if (!alive) return;
      const u = getFileUrl(rawCover);
      if (u) { setLocalUrl(u); return; }
      readBlobFile(rawCover).then((blob) => {
        if (!alive || !blob) return;
        objectUrl = URL.createObjectURL(blob);
        setLocalUrl(objectUrl);
      }).catch(() => {});
    }).catch(() => {});
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [rawCover]);

  const uri = !failedLocal && localUrl
    ? localUrl
    : (!failedFallback && fallbackCover && isDirectUrl(fallbackCover) ? fallbackCover : null);

  if (uri) {
    return (
      <View style={[styles.box, { width: size, height: size, borderRadius: r, backgroundColor: theme.card2, overflow: 'hidden' }, style]}>
        <Image
          source={{ uri }}
          onError={() => { if (uri === localUrl) setFailedLocal(true); else setFailedFallback(true); }}
          style={{ width: size, height: size, borderRadius: r }}
          resizeMode="cover"
        />
      </View>
    );
  }

  return (
    <View
      style={[
        styles.box,
        { width: size, height: size, borderRadius: r, overflow: 'hidden' },
        style,
      ]}
    >
      <View
        style={{
          position: 'absolute',
          left: 0, right: 0, top: 0, bottom: 0,
          backgroundColor: c1,
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: size * 0.35, right: -size * 0.2, top: -size * 0.1, bottom: size * 0.35,
          backgroundColor: c2,
          opacity: 0.85,
          borderRadius: size,
          transform: [{ rotate: '-18deg' }],
        }}
      />
      <View style={[styles.label, { borderRadius: r }]}>
        <Text style={[styles.initial, { color: theme.ink, fontSize: Math.max(11, size * 0.3) }]}>
          {(track?.title || 'R').slice(0, 1).toUpperCase()}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { justifyContent: 'flex-end' },
  label: {
    backgroundColor: 'rgba(0,0,0,0.22)',
    paddingVertical: 2,
    paddingHorizontal: 4,
    alignItems: 'center',
  },
  initial: { fontWeight: '800', letterSpacing: -1 },
});
