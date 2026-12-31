import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Button, Card, Chip, Heading, Screen, Empty } from '../components/UI';
import TrackRow from '../components/TrackRow';
import SpotifyPanel from '../components/SpotifyPanel';
import OnlineResults from '../components/OnlineResults';
import { useTheme } from '../theme/ThemeContext';
import { useLibrary } from '../store/useLibrary';
import { upsertTracks } from '../store/db';
import { formatBytes } from '../services/storage';
import { importPickedFiles, pickAudioFiles, pickMusicFolder } from '../services/scanner';
import { searchOnline } from '../services/onlineCatalog';
import { playOnlineResult, downloadOnlineItem, downloadAllOnline } from '../services/onlineActions';
import { cancelDownload } from '../services/downloadManager';
import { playCollection } from '../services/playback';
import { loadPlaylistFromWebUrl } from '../services/spotify';

function jobLabel(j, tracks) {
  const t = tracks.find((x) => String(x.id) === String(j.track_id));
  if (t?.title) return t.title;
  try { return decodeURIComponent(String(j.uri || '').split('/').pop().split('?')[0]) || j.id; } catch { return j.id; }
}

export default function ImportScreen() {
  const { theme, settings } = useTheme();
  const navigation = useNavigation();
  const tracks = useLibrary((s) => s.tracks);
  const jobs = useLibrary((s) => s.jobs);
  const reload = useLibrary((s) => s.reload);
  const showToast = useLibrary((s) => s.showToast);
  const setMenuTrack = useLibrary((s) => s.setMenuTrack);
  const clearJobs = useLibrary((s) => s.clearJobs);

  const [tab, setTab] = useState('online');
  const [importBusy, setImportBusy] = useState(false);
  const [progress, setProgress] = useState(null);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [visibleCount, setVisibleCount] = useState(20);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [downloadingId, setDownloadingId] = useState('');
  const [webPlaylistUrl, setWebPlaylistUrl] = useState('');
  const [webPlaylistBusy, setWebPlaylistBusy] = useState(false);
  const [webPlaylistProgress, setWebPlaylistProgress] = useState('');
  const searchSeq = useRef(0);
  const searchAbort = useRef(null);
  const loadingMoreRef = useRef(false);

  const r = settings.squareCorners ? 0 : 10;

  const doImportFiles = async (mode) => {
    if (importBusy) return;
    setImportBusy(true);
    setProgress({ done: 0, total: 0, label: 'Opening picker…' });
    try {
      const picked = mode === 'folder' ? await pickMusicFolder() : await pickAudioFiles();
      const list = Array.isArray(picked) ? picked : (picked?.files || []);
      if (!list.length) return;
      setProgress({ done: 0, total: list.length, label: 'Copying and hashing files…' });
      const imported = await importPickedFiles(list, (done, total) => setProgress({ done, total, label: 'Importing audio…' }));
      if (!imported.length) {
        showToast('No supported audio files found');
        return;
      }
      upsertTracks(imported);
      reload();
      showToast(`Imported ${imported.length} track${imported.length === 1 ? '' : 's'}`);
      setTab('local');
    } catch (err) {
      showToast(err?.message || 'Import failed');
    } finally {
      setImportBusy(false);
      setProgress(null);
    }
  };

  useEffect(() => {
    if (tab !== 'online') return undefined;
    const controller = new AbortController();
    searchAbort.current = controller;
    const q = query.trim();
    if (!q) {
      setResults([]);
      setSearched(false);
      setSearching(false);
      return undefined;
    }
    const seq = ++searchSeq.current;
    setSearching(true);
    setVisibleCount(20);
    const timer = setTimeout(async () => {
      try {
        await searchOnline(q, {
          limit: 20,
          signal: controller.signal,
          onPartial: (partial) => {
            if (searchSeq.current === seq) {
              setResults(partial);
              setSearched(true);
            }
          },
        });
      } catch {
        if (searchSeq.current === seq && !controller.signal.aborted) {
          setResults([]);
          setSearched(true);
        }
      } finally {
        if (searchSeq.current === seq) setSearching(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, tab]);

  const loadMore = async () => {
    const q = query.trim();
    if (!q || loadingMoreRef.current || tab !== 'online') return;
    if (visibleCount < results.length) {
      setVisibleCount((v) => v + 20);
      return;
    }
    if (results.length >= 200 || searching) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const next = Math.min(200, results.length + 40);
      const more = await searchOnline(q, {
        limit: next,
        signal: searchAbort.current?.signal,
        bypassCache: true,
      });
      setResults(more);
      setVisibleCount((v) => Math.max(v + 20, Math.min(next, more.length)));
    } catch {
      showToast('Could not load more songs');
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (tab !== 'jobs') return undefined;
    reload();
    const h = setInterval(() => reload(), 1200);
    return () => clearInterval(h);
  }, [tab, reload]);

  const importWebPlaylist = async () => {
    const url = webPlaylistUrl.trim();
    if (!url) {
      showToast('Paste a playlist URL');
      return;
    }
    setWebPlaylistBusy(true);
    setWebPlaylistProgress('Fetching playlist...');
    try {
      const res = await loadPlaylistFromWebUrl(url, {
        onProgress: (p) => {
          if (!p) return;
          if (p.message) setWebPlaylistProgress(p.message);
          else if (p.stage === 'fetch') setWebPlaylistProgress(`Fetched ${p.count || 0}${p.total ? `/${p.total}` : ''} tracks`);
        },
      });
      setWebPlaylistUrl('');
      navigation.navigate('SpotifyPlaylist', { catalog: res });
    } catch (err) {
      showToast(err?.message || 'Web playlist import failed');
    } finally {
      setWebPlaylistBusy(false);
      setWebPlaylistProgress('');
    }
  };

  const localTracks = tracks.filter((t) => !t.missing && t.path);
  const missingCount = tracks.filter((t) => t.missing).length;
  const activeJobs = (jobs || []).filter((j) => j.status === 'downloading').length;

  return (
    <Screen>
      <Heading title="Import" subtitle="Local files, songs, and Spotify" action="Storage" onAction={() => navigation.navigate('Storage')} />

      <Card style={{ gap: 8 }}>
        <Text style={[styles.cardTitle, { color: theme.ink }]}>Import your audio files</Text>
        <View style={styles.btnRow}>
          <Button label="Audio files" icon="import" primary onPress={() => doImportFiles('files')} style={{ flex: 1 }} />
          <Button label="Folder" icon="folder" onPress={() => doImportFiles('folder')} style={{ flex: 1 }} />
        </View>
        {importBusy && progress ? (
          <View style={styles.busyBox}>
            <ActivityIndicator color={theme.b} size="small" />
            <Text style={[styles.sub, { color: theme.ink, flex: 1 }]}>
              {progress.label} {progress.total ? `${progress.done}/${progress.total}` : ''}
            </Text>
          </View>
        ) : null}
      </Card>

      <Card style={{ gap: 8 }}>
        <Text style={[styles.cardTitle, { color: theme.ink }]}>Import playlist from web URL</Text>
        <Text style={[styles.sub, { color: theme.dim }]}>Supports Spotify links and public pages like Chosic playlists (extracts track title/artist from page).</Text>
        <View style={styles.btnRow}>
          <TextInput
            value={webPlaylistUrl}
            onChangeText={setWebPlaylistUrl}
            placeholder="https://www.chosic.com/playlist/... or Spotify link"
            placeholderTextColor={theme.dim}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Web playlist URL"
            onSubmitEditing={importWebPlaylist}
            style={[styles.input, { flex: 1, minWidth: 220, color: theme.ink, backgroundColor: theme.card2, borderRadius: r }]}
          />
          <Button label={webPlaylistBusy ? 'Opening...' : 'Open URL'} primary onPress={importWebPlaylist} style={{ paddingHorizontal: 14 }} />
        </View>
        {webPlaylistProgress ? <Text style={[styles.sub, { color: theme.dim }]}>{webPlaylistProgress}</Text> : null}
      </Card>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRail}>
        <Chip label="Songs" active={tab === 'online'} onPress={() => setTab('online')} />
        <Chip label={`Local (${tracks.length})`} active={tab === 'local'} onPress={() => setTab('local')} />
        <Chip label="Spotify" active={tab === 'spotify'} onPress={() => setTab('spotify')} />
        <Chip label={`Downloads${activeJobs ? ` (${activeJobs})` : ''}`} active={tab === 'jobs'} onPress={() => setTab('jobs')} />
      </ScrollView>

      {tab === 'online' ? (
        <View>
          <Card style={{ gap: 8 }}>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search songs or paste a link"
              placeholderTextColor={theme.dim}
              autoCapitalize="none"
              accessibilityLabel="Song search"
              style={[styles.input, { color: theme.ink, backgroundColor: theme.card2, borderRadius: r }]}
            />
          </Card>

          <OnlineResults
            results={results.slice(0, visibleCount)}
            totalCount={results.length}
            alwaysHeader={!!query.trim()}
            searching={searching}
            batchBusy={batchBusy}
            loadingMore={loadingMore}
            hasMore={!!query.trim() && (visibleCount < results.length || results.length < 200)}
            onLoadMore={loadMore}
            downloadingId={downloadingId}
            searched={searched}
            query={query}
            onPlay={(i) => playOnlineResult(results.slice(0, visibleCount), i, showToast)}
            onDownload={async (item) => {
              setDownloadingId(item.id);
              try { await downloadOnlineItem(item, showToast); }
              finally { setDownloadingId(''); }
            }}
            onDownloadAll={async () => {
              setBatchBusy(true);
              try { await downloadAllOnline(results, showToast); } finally { setBatchBusy(false); }
            }}
          />
        </View>
      ) : tab === 'local' ? (
        <View>
          {missingCount ? <Text style={[styles.sub, { color: theme.dim, marginBottom: 10 }]}>{missingCount} unmatched placeholder(s) — tap a Link badge or open a row's options to link a file.</Text> : null}
          {tracks.map((t) => (
            <TrackRow
              key={t.id}
              track={t}
              onPlay={() => {
                if (t.missing || !t.path) setMenuTrack(t);
                else {
                  const playable = tracks.filter((x) => !x.missing && x.path);
                  playCollection(playable, playable.findIndex((x) => x.id === t.id));
                }
              }}
              onMore={(tr) => setMenuTrack(tr)}
            />
          ))}
        </View>
      ) : tab === 'spotify' ? (
        <SpotifyPanel />
      ) : (
        <View>
          <View style={styles.rowBetween}>
            <Text style={[styles.sectionTitle, { color: theme.ink }]}>Download jobs</Text>
            <Button label="Clear finished" onPress={clearJobs} style={{ paddingVertical: 8 }} />
          </View>
          {!jobs?.length ? (
            <Empty icon="download" title="No downloads yet" text="Downloaded songs appear here." />
          ) : jobs.map((j) => {
            const pct = Math.max(0, Math.min(100, Math.round((Number(j.progress) || 0) * 100)));
            return (
              <Card key={j.id} style={{ paddingVertical: 12 }}>
                <View style={styles.rowBetween}>
                  <Text numberOfLines={1} style={[styles.trackTitle, { color: theme.ink, flex: 1 }]}>{jobLabel(j, tracks)}</Text>
                  <Text style={[styles.sub, { color: j.status === 'error' ? theme.danger : (j.status === 'done' ? (theme.success || '#4be0b0') : theme.dim) }]}>
                    {j.status === 'downloading' ? `${pct}%` : j.status}
                  </Text>
                </View>
                <View style={[styles.progressTrack, { backgroundColor: theme.card2, borderRadius: r }]}>
                  <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: j.status === 'error' ? theme.danger : theme.a, borderRadius: r }]} />
                </View>
                {j.error ? <Text numberOfLines={2} style={[styles.sub, { color: theme.danger, marginTop: 4 }]}>{j.error}</Text> : null}
                {j.status === 'downloading' ? (
                  <Button label="Cancel download" onPress={() => cancelDownload(j.id)} style={{ marginTop: 8, paddingVertical: 8 }} />
                ) : null}
                {j.bytes ? <Text style={[styles.sub, { color: theme.dim, marginTop: 4 }]}>{formatBytes(j.bytes)}</Text> : null}
              </Card>
            );
          })}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  cardTitle: { fontSize: 14, fontWeight: '800' },
  sectionTitle: { fontSize: 17, fontWeight: '900' },
  sub: { fontSize: 11.5, lineHeight: 16, marginTop: 2 },
  input: { paddingVertical: 11, paddingHorizontal: 12, fontSize: 14 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6, minWidth: 0 },
  rowBetween: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8, minWidth: 0 },
  chipRail: { gap: 8, paddingBottom: 12, paddingRight: 8 },
  busyBox: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, minWidth: 0 },
  progressTrack: { height: 6, overflow: 'hidden', marginTop: 8 },
  progressFill: { height: 6 },
  trackTitle: { fontSize: 14, fontWeight: '800' },
});
