import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import DocumentPicker from 'react-native-document-picker';
import RNFS from 'react-native-fs';
import { Button } from './UI';
import { Icon } from './Icons';
import { useTheme } from '../theme/ThemeContext';
import { useLibrary } from '../store/useLibrary';
import { loadSpotifyPublicLink, loadSpotifyExportText } from '../services/spotify';
import { removeMissingPlaceholders } from '../services/syncCatalog';
import { searchOnline, resolveYouTubeItem } from '../services/onlineCatalog';
import { rankLearned } from '../services/learningRanker';
import { startDownload } from '../services/downloadManager';

export default function SpotifyPanel({ compact = false }) {
  const { theme, settings } = useTheme();
  const navigation = useNavigation();
  const tracks = useLibrary((s) => s.tracks);
  const showToast = useLibrary((s) => s.showToast);
  const reload = useLibrary((s) => s.reload);

  const [link, setLink] = useState('');
  const [exportText, setExportText] = useState('');
  const [busy, setBusy] = useState('');
  const [progressLabel, setProgressLabel] = useState('');

  const r = settings.squareCorners ? 0 : 10;
  const missingTracks = tracks.filter((t) => t.missing && /^(spotify|spotify-import|spotify-public|web-import)/.test(String(t.source || '')));
  const missingCount = tracks.filter((t) => t.missing).length;

  const run = async (label, fn) => {
    setBusy(label);
    try {
      return await fn();
    } catch (err) {
      const msg = String(err?.message || '');
      showToast(msg && msg.length < 120 ? msg : 'Could not import that playlist. Check the link and try again.');
      return null;
    } finally {
      setBusy('');
      setProgressLabel('');
    }
  };

  const importLink = () => run('Opening playlist...', async () => {
    if (!link.trim()) {
      showToast('Paste a Spotify playlist, album, or track link');
      return;
    }
    const res = await loadSpotifyPublicLink(link.trim(), {
      onProgress: (p) => {
        if (!p) return;
        if (p.message) setProgressLabel(p.message);
        else if (p.stage === 'fetch') setProgressLabel(`Fetched ${p.count || 0}${p.total ? `/${p.total}` : ''} tracks${p.page ? ` (page ${p.page})` : ''}`);
      },
    });
    setLink('');
    navigation.navigate('SpotifyPlaylist', { catalog: res });
  });

  const importExport = (text, name) => run('Opening export file...', async () => {
    const res = await loadSpotifyExportText(text, name);
    setExportText('');
    const first = res.playlists?.[0];
    navigation.navigate('SpotifyPlaylist', {
      catalog: {
        ...res,
        meta: { title: first?.name || name || 'Spotify export' },
        remoteItems: (res.remoteItems || []).filter((t) => first?.keys?.includes(t.key)),
      },
    });
  });

  const pickExportFile = () => run('Opening export file...', async () => {
    const picked = await DocumentPicker.pick({
      type: [DocumentPicker.types.allFiles, 'application/json', 'text/csv'],
      allowMultiSelection: false,
    });
    const f = Array.isArray(picked) ? picked[0] : picked;
    if (!f) return;
    const text = await RNFS.readFile(f.fileCopyUri || f.uri, 'utf8');
    await importExport(text, f.name || 'Spotify export');
  });

  const clearMissing = () => {
    const n = removeMissingPlaceholders();
    reload();
    showToast(`Removed ${n} missing placeholder(s)`);
  };

  const pickBestMatch = (track, items) => {
    const q = (String(track.title || '') + ' ' + String(track.artist || '')).trim();
    const ranked = rankLearned(items, q, { wantDurationMs: Number(track.duration_ms) || 0 });
    for (const item of ranked) {
      if (!item || item.isShort === true) continue;
      if (!item.downloadUrl && !item.needsResolve && !item.videoId) continue;
      return item;
    }
    return null;
  };

  const findAndDownloadMatches = () => run('Finding full tracks...', async () => {
    const queue = missingTracks.slice(0, 200);
    if (!queue.length) {
      showToast('No missing imported tracks to resolve');
      return;
    }
    let started = 0;
    let scanned = 0;
    let failed = 0;
    for (const track of queue) {
      scanned += 1;
      setProgressLabel('Matching ' + scanned + '/' + queue.length + ': ' + track.title);
      try {
        const q = (String(track.title || '') + ' ' + String(track.artist || '')).trim();
        const items = await searchOnline(q, { source: 'all', limit: 10 });
        const best = pickBestMatch(track, items);
        if (!best) { failed += 1; continue; }
        const ready = best.needsResolve || best.videoId ? await resolveYouTubeItem(best) : best;
        if (!ready?.downloadUrl) { failed += 1; continue; }
        await startDownload({
          ...ready,
          id: ready.id || ('dl_' + track.id),
          linkTrackId: track.id,
          title: track.title || ready.title,
          artist: track.artist || ready.artist,
          album: track.album || ready.album,
          coverUrl: ready.coverUrl || track.cover_url || track.cover_path || '',
          duration_ms: track.duration_ms || ready.duration_ms || 0,
        });
        started += 1;
      } catch {
        failed += 1;
      }
    }
    reload();
    showToast('Downloads started: ' + started + '/' + queue.length + (failed ? ', unresolved: ' + failed : ''));
  });

  return (
    <View style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, width: '100%' }}>
      {busy ? (
        <View style={styles.busyRow}>
          <ActivityIndicator size="small" color={theme.b} />
          <Text style={[styles.sub, { color: theme.ink }]}>{busy}</Text>
        </View>
      ) : null}
      {progressLabel ? <Text style={[styles.sub, { color: theme.dim }]}>{progressLabel}</Text> : null}

      <Text style={[styles.hint, { color: theme.dim }]}>
        Paste a public Spotify playlist link. Reel opens the playlist so you can play or download single songs or all of them (no Spotify login or client ID).
      </Text>

      <View style={[styles.box, { backgroundColor: theme.card, borderColor: theme.line, borderRadius: r }]}>
        <Text style={[styles.label, { color: theme.ink }]}>Open Spotify playlist link</Text>
        <View style={styles.inline}>
          <TextInput
            value={link}
            onChangeText={setLink}
            placeholder="https://open.spotify.com/playlist/..."
            placeholderTextColor={theme.dim}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Spotify public link"
            onSubmitEditing={importLink}
            style={[styles.input, { flex: 1, color: theme.ink, backgroundColor: theme.card2, borderRadius: r }]}
          />
          <Button label="Open" primary onPress={importLink} style={{ paddingHorizontal: 12 }} />
        </View>
      </View>

      <View style={[styles.box, { backgroundColor: theme.card, borderColor: theme.line, borderRadius: r }]}>
        <Text style={[styles.label, { color: theme.ink }]}>Open official Spotify export file</Text>
        <View style={styles.rowButtons}>
          <Button label="Choose file..." onPress={pickExportFile} style={{ flex: 1 }} />
        </View>
        {!compact ? (
          <TextInput
            value={exportText}
            onChangeText={setExportText}
            placeholder="Or paste Playlist1.json / CSV text here"
            placeholderTextColor={theme.dim}
            multiline
            numberOfLines={3}
            accessibilityLabel="Spotify export text"
            style={[styles.input, { minHeight: 72, textAlignVertical: 'top', color: theme.ink, backgroundColor: theme.card2, borderRadius: r }]}
          />
        ) : null}
        {exportText.trim() ? <Button label="Open pasted export" primary onPress={() => importExport(exportText, 'Spotify export')} /> : null}
      </View>

      {missingCount > 0 ? (
        <View style={{ gap: 8 }}>
          <View style={styles.rowBetween}>
            <Text style={[styles.sub, { color: theme.dim, flex: 1 }]}>{missingCount} tracks need a local/full file ({missingTracks.length} from imports)</Text>
            <TouchableOpacity onPress={clearMissing} accessibilityLabel="Remove missing placeholders" style={styles.clearBtn}>
              <Icon name="trash" size={14} color={theme.danger} />
              <Text style={[styles.sub, { color: theme.danger, fontWeight: '700' }]}>Clear missing</Text>
            </TouchableOpacity>
          </View>
          {missingTracks.length > 0 ? <Button label={`Find & download matches (${Math.min(missingTracks.length, 200)})`} onPress={findAndDownloadMatches} /> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, padding: 12, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', alignContent: 'start', gap: 10, width: '100%' },
  label: { fontSize: 13, fontWeight: '800', marginBottom: 6, maxWidth: '100%', overflowWrap: 'anywhere' },
  sub: { fontSize: 12, lineHeight: 17, maxWidth: '100%', overflowWrap: 'anywhere' },
  hint: { fontSize: 11.5, lineHeight: 17, maxWidth: '100%', overflowWrap: 'anywhere' },
  input: { paddingVertical: 10, paddingHorizontal: 11, fontSize: 13, width: '100%' },
  inline: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', alignItems: 'center', gap: 6, minWidth: 0, width: '100%' },
  rowButtons: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8, minWidth: 0, width: '100%' },
  rowBetween: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'center', gap: 8, minWidth: 0, width: '100%' },
  busyRow: { display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 8, width: '100%' },
  clearBtn: { display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 6 },
});
