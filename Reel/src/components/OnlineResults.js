import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Empty } from './UI';
import Cover from './Cover';
import { Icon } from './Icons';
import { useTheme } from '../theme/ThemeContext';
import { isPreviewItem } from '../services/onlineActions';

export { isPreviewItem };

export default function OnlineResults({
  results = [],
  searching = false,
  batchBusy = false,
  loadingMore = false,
  hasMore = false,
  onLoadMore,
  downloadingId = '',
  searched = false,
  query = '',
  totalCount = 0,
  downloadLabel = 'Download all',
  alwaysHeader = false,
  headerTitle = 'Top songs',
  showReplicas,
  onToggleReplicas,
  onPlay,
  onDownload,
  onDownloadAll,
}) {
  const { theme, settings } = useTheme();
  const r = settings.squareCorners ? 0 : 10;

  return (
    <View>
      {results.length || alwaysHeader ? (
        <View style={styles.head}>
          <Text style={[styles.sectionTitle, { color: theme.ink }]}>{headerTitle}{totalCount > results.length ? ` (${totalCount})` : ''}</Text>
          <View style={styles.headRight}>
            {typeof showReplicas === 'boolean' && onToggleReplicas ? (
              <TouchableOpacity onPress={onToggleReplicas} hitSlop={6} accessibilityLabel="Include covers and remixes">
                <Text style={[styles.miniToggle, { color: theme.dim }]}>{showReplicas ? 'All versions' : 'Originals'}</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              onPress={onDownloadAll}
              disabled={batchBusy || !results.length}
              accessibilityLabel="Download all songs"
              style={[styles.saveAll, { backgroundColor: theme.a, borderColor: theme.a, borderRadius: r }]}
            >
              <Icon name="download" size={13} color="#fff" />
              <Text style={[styles.saveAllText, { color: '#fff' }]}>{batchBusy ? 'Saving…' : downloadLabel}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {searching || batchBusy ? (
        <View style={styles.busyBox}>
          <ActivityIndicator color={theme.b} size="small" />
          <Text style={[styles.sub, { color: theme.dim }]}>{batchBusy ? 'Downloading songs…' : 'Searching songs…'}</Text>
        </View>
      ) : null}

      {!query.trim() ? (
        <Empty icon="search" title="Find a song" text="Search by artist and song, or paste a link." />
      ) : !searching && searched && !results.length ? (
        <Empty icon="search" title="No songs found" text="Try a different song or artist." />
      ) : null}

      {results.map((item, i) => {
        const prev = isPreviewItem(item);
        const dur = Number(item.duration_ms) || 0;
        const durLabel = dur > 0 ? Math.floor(dur / 60000) + ':' + String(Math.floor((dur % 60000) / 1000)).padStart(2, '0') : '';
        const busy = batchBusy || downloadingId === item.id;
        const meta = [item.artist || 'Unknown artist', durLabel, item.isOfficial ? 'Official' : prev ? 'Preview' : '']
          .filter(Boolean)
          .join('  •  ');
        return (
          <View key={`${item.id}_${i}`} style={[styles.row, { borderBottomColor: theme.line }]}>
            <TouchableOpacity onPress={() => onPlay(i)} accessibilityLabel={`Play ${item.title}`} style={{ flexShrink: 0 }}>
              <Cover track={{ title: item.title, artist: item.artist, cover_url: item.coverUrl || '' }} size={48} radius={8} />
            </TouchableOpacity>
            <View style={styles.info}>
              <Text numberOfLines={1} style={[styles.trackTitle, { color: theme.ink }]}>{item.title}</Text>
              <Text numberOfLines={1} style={[styles.sub, { color: theme.dim }]}>{meta}</Text>
            </View>
            <View style={styles.actions}>
              <TouchableOpacity
                onPress={() => onPlay(i)}
                disabled={busy}
                accessibilityLabel="Play"
                style={[styles.iconBtn, { backgroundColor: theme.card, borderColor: theme.line, borderRadius: r }]}
              >
                <Icon name="play" size={15} color={theme.ink} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => onDownload(item)}
                disabled={busy}
                accessibilityLabel="Download"
                style={[styles.iconBtn, { backgroundColor: theme.a, borderRadius: r }]}
              >
                {downloadingId === item.id ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Icon name="download" size={15} color="#fff" />
                )}
              </TouchableOpacity>
            </View>
          </View>
        );
      })}

      {hasMore || loadingMore ? (
        <TouchableOpacity
          onPress={onLoadMore}
          disabled={loadingMore}
          accessibilityLabel="Load more songs"
          style={[styles.moreBtn, { backgroundColor: theme.card, borderColor: theme.line, borderRadius: r }]}
        >
          {loadingMore ? (
            <ActivityIndicator size="small" color={theme.b} />
          ) : (
            <Text style={[styles.moreText, { color: theme.b }]}>Load more songs</Text>
          )}
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6, minWidth: 0 },
  headRight: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 },
  sectionTitle: { fontSize: 16, fontWeight: '900' },
  miniToggle: { fontSize: 11, fontWeight: '700' },
  saveAll: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 6, borderWidth: 1 },
  saveAllText: { fontSize: 11, fontWeight: '800' },
  sub: { fontSize: 12, lineHeight: 16, marginTop: 2 },
  busyBox: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: 1, minWidth: 0 },
  info: { flex: 1, minWidth: 0 },
  trackTitle: { fontSize: 14, fontWeight: '800' },
  actions: { flexDirection: 'row', gap: 6, flexShrink: 0 },
  iconBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  moreBtn: { marginTop: 12, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  moreText: { fontSize: 13, fontWeight: '800' },
});
