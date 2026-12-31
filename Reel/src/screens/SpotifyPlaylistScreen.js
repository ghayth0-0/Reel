import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLibrary } from '../store/useLibrary';
import { useTheme } from '../theme/ThemeContext';
import { normalizeText } from '../services/matcher';
import { applyRemoteCatalog } from '../services/syncCatalog';
import { playOnlineResult, downloadOnlineItem, downloadTrackList } from '../services/onlineActions';
import OnlineResults from '../components/OnlineResults';
import Cover from '../components/Cover';
import { Button, Screen } from '../components/UI';

export default function SpotifyPlaylistScreen({ route, navigation }) {
  const { theme, settings } = useTheme();
  const insets = useSafeAreaInsets();
  const catalog = route?.params?.catalog || {};
  const tracks = useLibrary((s) => s.tracks);
  const showToast = useLibrary((s) => s.showToast);
  const reload = useLibrary((s) => s.reload);
  const [downloadingId, setDownloadingId] = useState('');
  const [batchBusy, setBatchBusy] = useState(false);
  const r = settings.squareCorners ? 0 : 10;

  const real = useMemo(() => tracks.filter((t) => !t.missing && t.path), [tracks]);
  const localByKey = useMemo(() => {
    const map = new Map();
    real.forEach((t) => map.set(normalizeText(`${t.artist || ''} ${t.title || ''}`), t));
    return map;
  }, [real]);

  const items = useMemo(() => (catalog.remoteItems || []).map((it) =>
    localByKey.get(normalizeText(`${it.artist || ''} ${it.title || ''}`)) || it,
  ), [catalog.remoteItems, localByKey]);

  const title = catalog.meta?.title || catalog.playlists?.[0]?.name || 'Spotify playlist';
  const cover = catalog.meta?.coverUrl || items.find((x) => x.coverUrl || x.cover_url)?.coverUrl || '';
  const onPhone = items.filter((x) => x.path).length;

  const handleDownload = async (item) => {
    if (item.path) {
      showToast('Already on this phone');
      return;
    }
    setDownloadingId(item.id);
    try {
      await downloadOnlineItem(item, showToast);
    } finally {
      setDownloadingId('');
    }
  };

  const handleDownloadAll = async () => {
    const missing = items.filter((x) => !x.path);
    if (!missing.length) {
      showToast('All songs are already on this phone');
      return;
    }
    setBatchBusy(true);
    try {
      await downloadTrackList(missing, showToast, { label: 'songs' });
    } finally {
      setBatchBusy(false);
    }
  };

  const saveToLibrary = () => {
    if (!catalog.playlists?.length) return;
    applyRemoteCatalog(catalog.playlists, catalog.remoteItems || [], 'spotify-public');
    reload();
    showToast('Playlist saved to your library');
    navigation.goBack();
  };

  return (
    <Screen noScroll style={styles.fill}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + 190, paddingTop: 8 }}>
        <View style={[styles.hero, { backgroundColor: theme.card, borderColor: theme.line }]}>
          <Cover track={{ title, artist: `${items.length} songs`, cover_url: cover }} size={92} radius={r} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.eyebrow, { color: theme.b }]}>SPOTIFY PLAYLIST</Text>
            <Text numberOfLines={2} style={[styles.title, { color: theme.ink }]}>{title}</Text>
            <Text style={[styles.sub, { color: theme.dim }]}>{items.length} songs · {onPhone} on this phone</Text>
          </View>
        </View>

        <View style={styles.actions}>
          <Button
            label="Download all"
            icon="download"
            primary
            onPress={handleDownloadAll}
            disabled={batchBusy || !items.some((x) => !x.path)}
            style={{ flex: 1 }}
          />
          <Button label="Save playlist" icon="plus" onPress={saveToLibrary} style={{ flex: 1 }} />
        </View>

        <OnlineResults
          results={items}
          searching={false}
          searched
          query={title}
          alwaysHeader
          batchBusy={batchBusy}
          downloadingId={downloadingId}
          downloadLabel="Download all"
          onPlay={(i) => playOnlineResult(items, i, showToast)}
          onDownload={handleDownload}
          onDownloadAll={handleDownloadAll}
        />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 14, borderWidth: 1, padding: 12, marginBottom: 12 },
  eyebrow: { fontSize: 10, fontWeight: '900', letterSpacing: 1.4 },
  title: { fontSize: 19, fontWeight: '900', marginTop: 4 },
  sub: { fontSize: 12, marginTop: 4 },
  actions: { flexDirection: 'row', gap: 8, marginBottom: 8 },
});
