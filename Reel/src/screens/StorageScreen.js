import { useMemo, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLibrary } from '../store/useLibrary';
import { useTheme } from '../theme/ThemeContext';
import { getStorageStats, formatBytes, removeDuplicates, evictDownloaded, convertTrack, hasNativeEncoder } from '../services/storage';
import { clearTempPlayback } from '../services/vault';
import { clearNativeAudioCache } from '../services/nativeAudioBridge';
import { Button, Card, Chip, Heading, Screen } from '../components/UI';
import { Icon } from '../components/Icons';

export default function StorageScreen() {
  const { theme, settings, patch } = useTheme();
  const tracks = useLibrary((s) => s.tracks);
  const reload = useLibrary((s) => s.reload);
  const showToast = useLibrary((s) => s.showToast);
  const [busy, setBusy] = useState('');
  const stats = useMemo(() => getStorageStats(tracks), [tracks]);
  const encoder = hasNativeEncoder();
  const bitrate = Number(settings.opusBitrate) || 192;

  const onDedupe = () => {
    if (!stats.duplicates.length) {
      showToast('No duplicate files');
      return;
    }
    Alert.alert('Remove duplicates', `Delete ${stats.duplicateBytes ? formatBytes(stats.duplicateBytes) : ''} of exact duplicate copies? Your originals stay.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: async () => {
        const n = await removeDuplicates(stats.duplicates);
        reload();
        showToast(`Removed ${n} duplicates`);
      } },
    ]);
  };

  const onEvict = () => {
    if (!stats.downloaded) {
      showToast('No cached download copies');
      return;
    }
    Alert.alert('Clear download cache', `Remove ${formatBytes(stats.downloaded)} of cached download copies? Owned files are untouched.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: async () => {
        const n = await evictDownloaded(tracks);
        reload();
        showToast(`Cleared ${n} cached downloads`);
      } },
    ]);
  };

  const convert = (track, mode) => {
    const isFlac = mode === 'flac';
    Alert.alert(
      isFlac ? 'Pack WAV into FLAC' : 'Save space with Opus',
      isFlac
        ? 'FLAC is bit-for-bit lossless. The new file is verified before replacing the original.'
        : `Convert to Opus ${bitrate} kbps? Some quality is lost. The new file is verified before replacing the original.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Convert', onPress: async () => {
          setBusy(`Converting ${track.title}...`);
          try {
            const out = await convertTrack(track, mode, bitrate);
            const saved = Math.max(0, (track.size_bytes || 0) - (out.size_bytes || 0));
            reload();
            showToast(`${out.note || 'Converted'} · ${formatBytes(out.size_bytes)}${saved > 0 ? ` (saved ${formatBytes(saved)})` : ''}`);
          } catch {
            showToast('Could not convert that file. Please try again.');
          } finally {
            setBusy('');
          }
        } },
      ],
    );
  };

  const wavs = tracks.filter((t) => /WAV|AIFF/i.test(t.format || '') && !t.missing);
  const large = tracks.filter((t) => !t.missing && t.path).sort((a, b) => (b.size_bytes || 0) - (a.size_bytes || 0)).slice(0, 8);

  return (
    <Screen>
      <Heading eyebrow="Lossless first" title="Storage & quality" subtitle={formatBytes(stats.total)} />

      <Card>
        <Text style={[styles.cardTitle, { color: theme.ink }]}>Usage</Text>
        <Text style={[styles.big, { color: theme.a }]}>{formatBytes(stats.total)}</Text>
        <Text style={[styles.sub, { color: theme.dim }]}>
          {tracks.filter((t) => !t.missing).length} songs · {stats.missing} missing · {formatBytes(stats.duplicateBytes)} duplicates
        </Text>
        {stats.byFormat.map((f) => (
          <View key={f.name} style={styles.barRow}>
            <Text style={[styles.fmt, { color: theme.ink }]}>{f.name}</Text>
            <View style={[styles.barBg, { backgroundColor: theme.card2 }]}>
              <View style={[styles.barFill, { width: `${stats.total ? (f.bytes / stats.total) * 100 : 0}%`, backgroundColor: theme.b }]} />
            </View>
            <Text style={[styles.bytes, { color: theme.dim }]}>{formatBytes(f.bytes)}</Text>
          </View>
        ))}
      </Card>

      <SectionTitle text="CACHE" />
      <Card>
        <View style={styles.btnRow}>
          <Button label="Clear playback cache" icon="trash" onPress={async () => {
            await clearTempPlayback().catch(() => {});
            await clearNativeAudioCache().catch(() => {});
            showToast('Playback cache cleared');
          }} style={{ flex: 1 }} />
        </View>
      </Card>

      <SectionTitle text="QUALITY MODE" />
      <Card>
        <View style={styles.chips}>
          <Chip label="Keep original" active={settings.qualityMode === 'keep'} onPress={() => patch({ qualityMode: 'keep' })} />
          <Chip label="Compact Opus" active={settings.qualityMode === 'opus'} onPress={() => patch({ qualityMode: 'opus' })} />
          <Chip label="Lossless" active={settings.qualityMode === 'flac'} onPress={() => patch({ qualityMode: 'flac' })} />
        </View>
        <Text style={[styles.sub, { color: theme.dim, marginTop: 10 }]}>
          {settings.qualityMode === 'keep'
            ? 'Originals are never modified. WAV/AIFF can be packed into bit-exact FLAC. No quality loss.'
            : settings.qualityMode === 'flac'
              ? 'Lossless FLAC mode. WAV/AIFF can be packed bit-for-bit without quality loss.'
              : `Opus ${bitrate} kbps for new downloads & optional conversions. Some quality is lost; you are always asked before replacing an original.`}
        </Text>
        {settings.qualityMode === 'opus' ? (
          <View style={styles.chips}>
            {[128, 192, 256, 320].map((b) => (
              <Chip key={b} label={`${b} kbps`} active={bitrate === b} onPress={() => patch({ opusBitrate: b })} />
            ))}
          </View>
        ) : null}
        {!encoder ? (
          <Text style={[styles.warn, { color: theme.b }]}>
            Native encoder unavailable: browsing and lossless playback work; conversion uses Web Audio fallback where supported.
          </Text>
        ) : null}
      </Card>

      {wavs.length ? (
        <Button label={`Pack ${wavs.length} WAV/AIFF into FLAC`} icon="storage" onPress={() => convert(wavs[0], 'flac')} style={styles.gap} />
      ) : null}

      <SectionTitle text="DUPLICATES & CACHE" />
      <Button label={`Remove duplicates (${formatBytes(stats.duplicateBytes)})`} icon="trash" onPress={onDedupe} style={styles.gap} />
      <Button label={`Clear download cache (${formatBytes(stats.downloaded)})`} icon="download" onPress={onEvict} style={styles.gap} />

      <SectionTitle text="LARGEST FILES" />
      {large.map((t) => (
        <TouchableOpacity
          key={t.id}
          onPress={() => convert(t, 'opus')}
          accessibilityLabel={`Convert ${t.title} to Opus`}
          style={[styles.fileRow, { backgroundColor: theme.card, borderColor: theme.line }]}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={[styles.fileTitle, { color: theme.ink }]}>{t.title}</Text>
            <Text style={[styles.fileSub, { color: theme.dim }]}>{t.format} · {formatBytes(t.size_bytes)}</Text>
          </View>
          <Icon name="storage" size={18} color={theme.b} />
        </TouchableOpacity>
      ))}
      {busy ? <Text style={[styles.warn, { color: theme.b }]}>{busy}</Text> : null}
    </Screen>
  );
}

function SectionTitle({ text }) {
  const { theme } = useTheme();
  return <Text style={[styles.section, { color: theme.b }]}>{text}</Text>;
}

const styles = StyleSheet.create({
  cardTitle: { fontSize: 15, fontWeight: '900', marginBottom: 6 },
  big: { fontSize: 32, fontWeight: '900', letterSpacing: -1 },
  sub: { fontSize: 12, lineHeight: 18, marginTop: 4 },
  warn: { fontSize: 12, marginTop: 10, fontWeight: '700' },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  fmt: { width: 52, fontSize: 11, fontWeight: '800' },
  barBg: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  barFill: { height: 8 },
  bytes: { width: 66, fontSize: 11, textAlign: 'right' },
  section: { fontSize: 11, fontWeight: '900', letterSpacing: 1.5, marginTop: 20, marginBottom: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  gap: { marginBottom: 10 },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, padding: 11, borderRadius: 10, marginBottom: 8 },
  fileTitle: { fontSize: 13, fontWeight: '800' },
  fileSub: { fontSize: 11, marginTop: 3 },
});
