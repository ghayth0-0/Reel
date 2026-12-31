import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import DocumentPicker from 'react-native-document-picker';
import RNFS from 'react-native-fs';
import { useTheme } from '../theme/ThemeContext';
import { ACCENTS, THEMES } from '../theme/themes';
import { useLibrary } from '../store/useLibrary';
import {
  exportEncryptedBackup,
  importEncryptedBackup,
  importBackup,
  saveBackupToDevice,
  listSavedBackups,
  readSavedBackup,
} from '../services/backup';
import { clearTempPlayback } from '../services/vault';
import { clearNativeAudioCache } from '../services/nativeAudioBridge';
import { formatBytes } from '../services/storage';
import { Button, Card, Chip, Heading, Screen } from '../components/UI';
import SpotifyPanel from '../components/SpotifyPanel';

function Toggle({ label, sub, value, onChange, theme }) {
  return (
    <TouchableOpacity onPress={() => onChange(!value)} accessibilityLabel={`${label}: ${value ? 'On' : 'Off'}`} style={styles.toggleRow} activeOpacity={0.8}>
      <View style={{ flex: 1, minWidth: 0, paddingRight: 8 }}>
        <Text style={[styles.rowLabel, { color: theme.ink }]}>{label}</Text>
        {sub ? <Text style={[styles.sub, { color: theme.dim }]}>{sub}</Text> : null}
      </View>
      <View pointerEvents="none" style={{ flexShrink: 0 }}>
        <Switch value={!!value} onValueChange={onChange} trackColor={{ false: theme.line, true: theme.a }} thumbColor="#ffffff" />
      </View>
    </TouchableOpacity>
  );
}

export default function SettingsScreen() {
  const { theme, settings, patch } = useTheme();
  const navigation = useNavigation();
  const reload = useLibrary((s) => s.reload);
  const showToast = useLibrary((s) => s.showToast);

  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [includeAudio, setIncludeAudio] = useState(false);
  const [backups, setBackups] = useState([]);
  const [restorePass, setRestorePass] = useState('');
  const [selectedBackup, setSelectedBackup] = useState(null);
  const [pendingFile, setPendingFile] = useState(null);
  const [busy, setBusy] = useState('');
  const [lastSummary, setLastSummary] = useState('');

  const r = settings.squareCorners ? 0 : 10;

  const refreshBackups = useCallback(() => {
    listSavedBackups().then(setBackups).catch(() => setBackups([]));
  }, []);

  useEffect(() => {
    refreshBackups();
  }, [refreshBackups]);

  const run = async (label, fn) => {
    setBusy(label);
    try {
      await fn();
    } catch {
      showToast('That did not work. Please try again.');
    } finally {
      setBusy('');
    }
  };

  const doExport = () => {
    if (pass.length < 4) {
      showToast('Choose a passphrase of at least 4 characters');
      return;
    }
    if (pass !== pass2) {
      showToast('Passphrases do not match');
      return;
    }
    run('Saving backup…', async () => {
    const text = await exportEncryptedBackup(pass, { includeAudio });
    const saved = await saveBackupToDevice(text);
    setPass('');
    setPass2('');
    refreshBackups();
    showToast(`Backup saved (${saved.name})`);
    });
  };

  const restoreFromText = async (text, passphrase, label) => {
    try {
      const trimmed = String(text || '').trim();
      if (!trimmed) throw new Error('Backup file is empty');
      const looksPlain = trimmed.startsWith('{') && !trimmed.includes('"cipherText"') && !trimmed.includes('"salt"');
      const res = looksPlain
        ? await importBackup(trimmed)
        : await importEncryptedBackup(trimmed, passphrase);
      reload();
      setLastSummary(
        `Restored ${res.playlistsRestored || 0} playlists, ${res.matchedTracks || 0} matched tracks, ${res.audioRestored || 0} audio files${res.placeholders ? `, ${res.placeholders} placeholders` : ''}`,
      );
      showToast('Backup restored successfully');
      setSelectedBackup(null);
      setPendingFile(null);
      setRestorePass('');
    } catch {
      showToast('Could not restore that backup. Check your passphrase and try again.');
    }
  };

  const doRestoreSelected = () => run('Restoring backup…', async () => {
    const text = await readSavedBackup(selectedBackup.path);
    await restoreFromText(text, restorePass, selectedBackup.name);
  });

  const doRestorePending = () => run('Restoring backup…', async () => {
    await restoreFromText(pendingFile.text, restorePass, pendingFile.name);
  });

  const pickBackupFile = () => run('Opening backup file…', async () => {
    const picked = await DocumentPicker.pick({
      type: [DocumentPicker.types.allFiles, 'application/json'],
      allowMultiSelection: false,
    });
    const f = Array.isArray(picked) ? picked[0] : picked;
    if (!f) return;
    const text = await RNFS.readFile(f.fileCopyUri || f.uri, 'utf8');
    setSelectedBackup(null);
    setPendingFile({ text, name: f.name || 'Imported backup' });
    setRestorePass('');
  });

  return (
    <Screen contentContainerStyle={styles.pageGrid}>
      <Heading title="Settings" action="Import" onAction={() => navigation.navigate('Import')} />

      {busy ? (
        <View style={[styles.busyBox, { backgroundColor: theme.card, borderRadius: r }]}>
          <ActivityIndicator color={theme.b} size="small" />
          <Text style={[styles.rowLabel, { color: theme.ink }]}>{busy}</Text>
        </View>
      ) : null}

      <Text style={[styles.groupTitle, { color: theme.b }]}>Appearance</Text>
      <Card>
        <Text style={[styles.rowLabel, { color: theme.ink, marginBottom: 8 }]}>Theme</Text>
        <View style={styles.wrapChips}>
          {Object.entries(THEMES).map(([key, t]) => (
            <Chip key={key} label={t.name} active={settings.theme === key} onPress={() => patch({ theme: key })} />
          ))}
        </View>
        <Text style={[styles.rowLabel, { color: theme.ink, marginTop: 14, marginBottom: 8 }]}>Accent</Text>
        <View style={styles.wrapChips}>
          {Object.entries(ACCENTS).map(([key]) => (
            <Chip key={key} label={key === 'neon' ? 'Purple / Pink' : key === 'teal' ? 'Teal' : 'Sunset'} active={settings.accent === key} onPress={() => patch({ accent: key })} />
          ))}
        </View>
        <View style={{ marginTop: 8 }}>
          <Toggle label="Pure black background" value={settings.pureBlack} onChange={(v) => patch({ pureBlack: v })} theme={theme} />
          <Toggle label="Larger text" sub="Scales titles and labels across the app" value={settings.largerText} onChange={(v) => patch({ largerText: v })} theme={theme} />
          <Toggle label="Film grain texture" value={settings.grain} onChange={(v) => patch({ grain: v })} theme={theme} />
          <Toggle label="Calm motion" sub="Reduces animations and motion effects" value={settings.calmMotion} onChange={(v) => patch({ calmMotion: v })} theme={theme} />
          <Toggle label="Square corners" value={settings.squareCorners} onChange={(v) => patch({ squareCorners: v })} theme={theme} />
        </View>
      </Card>

      <Text style={[styles.groupTitle, { color: theme.b }]}>Storage</Text>
      <Card>
        <View style={styles.btnRow}>
          <Button label="Storage & conversion" icon="storage" onPress={() => navigation.navigate('Storage')} style={{ flex: 1, minWidth: 140 }} />
          <Button
            label="Clear cache"
            icon="trash"
            onPress={() => run('Clearing cache…', async () => {
              await clearTempPlayback();
              await clearNativeAudioCache();
              showToast('Cache cleared');
            })}
            style={{ flex: 1, minWidth: 140 }}
          />
        </View>
      </Card>

      <Text style={[styles.groupTitle, { color: theme.b }]}>Audio</Text>
      <Card>
        <Text style={[styles.rowLabel, { color: theme.ink, marginBottom: 8 }]}>Import quality preference</Text>
        <View style={styles.wrapChips}>
          <Chip label="Keep original" active={settings.qualityMode === 'keep'} onPress={() => patch({ qualityMode: 'keep' })} />
          <Chip label="Compact Opus" active={settings.qualityMode === 'opus'} onPress={() => patch({ qualityMode: 'opus' })} />
          <Chip label="Lossless" active={settings.qualityMode === 'flac'} onPress={() => patch({ qualityMode: 'flac' })} />
        </View>
        {settings.qualityMode === 'opus' ? (
          <View style={styles.wrapChips}>
            {[128, 192, 256, 320].map((b) => (
              <Chip key={b} label={`${b} kbps`} active={Number(settings.opusBitrate) === b} onPress={() => patch({ opusBitrate: b })} />
            ))}
          </View>
        ) : null}
        <Toggle label="Gapless playback" value={settings.gapless} onChange={(v) => patch({ gapless: v })} theme={theme} />
        <Text style={[styles.sub, { color: theme.dim, marginTop: 4 }]}>5-band equalizer and EQ presets live in the Now Playing screen (EQ button).</Text>
      </Card>

      <Text style={[styles.groupTitle, { color: theme.b }]}>Local backup</Text>
      <Card>
        <Text style={[styles.sub, { color: theme.dim, marginBottom: 8 }]}>
          Passphrase-protected backups store playlists, settings, lyrics, liked songs and track metadata on this device. No PC or cloud server needed.
        </Text>
        <Toggle label="Also include audio files" sub="Restores audio without needing original files again (larger backup)" value={includeAudio} onChange={setIncludeAudio} theme={theme} />
        <TextInput
          value={pass}
          onChangeText={setPass}
          placeholder="Backup passphrase (min 4 chars)"
          placeholderTextColor={theme.dim}
          secureTextEntry
          autoCapitalize="none"
          accessibilityLabel="Backup passphrase"
          style={[styles.input, { color: theme.ink, backgroundColor: theme.card2, borderRadius: r }]}
        />
        <TextInput
          value={pass2}
          onChangeText={setPass2}
          placeholder="Confirm passphrase"
          placeholderTextColor={theme.dim}
          secureTextEntry
          autoCapitalize="none"
          accessibilityLabel="Confirm backup passphrase"
          style={[styles.input, { marginTop: 8, color: theme.ink, backgroundColor: theme.card2, borderRadius: r }]}
        />
        <Button label="Create backup" icon="storage" primary onPress={doExport} style={{ marginTop: 10 }} />

        <View style={{ marginTop: 14, borderTopWidth: 1, borderTopColor: theme.line, paddingTop: 12 }}>
          <Button label="Choose backup file to restore…" icon="import" onPress={pickBackupFile} />

          {pendingFile ? (
            <View style={[styles.restoreBox, { backgroundColor: theme.card2, borderColor: theme.line, borderRadius: r }]}>
              <Text numberOfLines={1} style={[styles.rowLabel, { color: theme.ink }]}>{pendingFile.name}</Text>
              <TextInput
                value={restorePass}
                onChangeText={setRestorePass}
                placeholder="Enter passphrase (or leave blank for plain JSON)"
                placeholderTextColor={theme.dim}
                secureTextEntry
                autoCapitalize="none"
                accessibilityLabel="Restore passphrase"
                style={[styles.input, { marginTop: 8, color: theme.ink, backgroundColor: theme.card, borderRadius: r }]}
              />
              <View style={[styles.btnRow, { marginTop: 8, marginBottom: 0 }]}>
                <Button label="Cancel" onPress={() => setPendingFile(null)} style={{ flex: 1 }} />
                <Button label="Restore backup" primary onPress={doRestorePending} style={{ flex: 1 }} />
              </View>
            </View>
          ) : null}

          <Text style={[styles.rowLabel, { color: theme.ink, marginTop: 14, marginBottom: 6 }]}>Saved on this device ({backups.length})</Text>
          {!backups.length ? (
            <Text style={[styles.sub, { color: theme.dim }]}>No saved backups yet. Backups you create are listed here and in Documents/Reel Backups.</Text>
          ) : backups.map((b) => (
            <View key={b.path} style={[styles.savedRow, { borderColor: theme.line, borderRadius: r }]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={[styles.rowLabel, { color: theme.ink }]}>{b.name}</Text>
                <Text style={[styles.sub, { color: theme.dim }]}>{formatBytes(b.size)}{b.mtime ? ` · ${new Date(b.mtime).toLocaleString()}` : ''}</Text>
              </View>
              <Button label="Restore" onPress={() => { setPendingFile(null); setSelectedBackup(b); setRestorePass(''); }} style={{ paddingVertical: 8 }} />
            </View>
          ))}
          {selectedBackup ? (
            <View style={[styles.restoreBox, { backgroundColor: theme.card2, borderColor: theme.line, borderRadius: r }]}>
              <Text numberOfLines={1} style={[styles.rowLabel, { color: theme.ink }]}>Restore {selectedBackup.name}</Text>
              <TextInput
                value={restorePass}
                onChangeText={setRestorePass}
                placeholder="Backup passphrase"
                placeholderTextColor={theme.dim}
                secureTextEntry
                autoCapitalize="none"
                accessibilityLabel="Saved backup passphrase"
                style={[styles.input, { marginTop: 8, color: theme.ink, backgroundColor: theme.card, borderRadius: r }]}
              />
              <View style={[styles.btnRow, { marginTop: 8, marginBottom: 0 }]}>
                <Button label="Cancel" onPress={() => setSelectedBackup(null)} style={{ flex: 1 }} />
                <Button label="Restore backup" primary onPress={doRestoreSelected} style={{ flex: 1 }} />
              </View>
            </View>
          ) : null}
          {lastSummary ? <Text style={[styles.sub, { color: theme.success || '#4be0b0', marginTop: 10, fontWeight: '700' }]}>{lastSummary}</Text> : null}
        </View>
      </Card>

      <Text style={[styles.groupTitle, { color: theme.b }]}>Spotify</Text>
      <SpotifyPanel compact />

      <View style={{ height: 20 }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  pageGrid: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', alignContent: 'start', gap: 6, width: '100%' },
  groupTitle: { fontSize: 12, fontWeight: '900', letterSpacing: 1.4, textTransform: 'uppercase', marginTop: 8, marginBottom: 4 },
  rowLabel: { fontSize: 14, fontWeight: '700', maxWidth: '100%', overflowWrap: 'anywhere' },
  sub: { fontSize: 11.5, lineHeight: 16, marginTop: 2, maxWidth: '100%', overflowWrap: 'anywhere' },
  toggleRow: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'center', gap: 12, paddingVertical: 11, minWidth: 0, width: '100%' },
  wrapChips: { display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4, width: '100%' },
  btnRow: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8, marginTop: 10, marginBottom: 4, minWidth: 0, width: '100%' },
  input: { paddingVertical: 10, paddingHorizontal: 12, fontSize: 14, width: '100%' },
  busyBox: { display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', alignItems: 'center', gap: 10, padding: 12, marginBottom: 12, width: '100%' },
  restoreBox: { borderWidth: 1, padding: 10, marginTop: 10, width: '100%' },
  savedRow: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: 1, minWidth: 0, width: '100%' },
});
