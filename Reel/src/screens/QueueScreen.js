import { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeContext';
import {
  clearUpcomingQueue, moveQueueItem, removeQueueItem, TrackPlayer,
} from '../services/playback';
import Cover from '../components/Cover';
import SortableList from '../components/SortableList';
import { Empty, Heading, Screen } from '../components/UI';
import { Icon } from '../components/Icons';

export default function QueueScreen() {
  const { theme, settings } = useTheme();
  const navigation = useNavigation();
  const [queue, setQueue] = useState([]);
  const [current, setCurrent] = useState(-1);

  const refresh = () => {
    Promise.all([TrackPlayer.getQueue(), TrackPlayer.getActiveTrackIndex()])
      .then(([q, idx]) => { setQueue(q || []); setCurrent(idx ?? -1); })
      .catch(() => {});
  };

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 1500);
    return () => clearInterval(id);
  }, []);

  const upcoming = queue.slice(current + 1);
  const r = settings.squareCorners ? 0 : 10;

  return (
    <Screen>
      <Heading title="Queue" subtitle={`${upcoming.length} songs up next`} action="Done" onAction={() => navigation.goBack()} />

      {current >= 0 && queue[current] ? (
        <View style={[styles.now, { backgroundColor: theme.card, borderColor: theme.a, borderRadius: r }]}>
          <Text style={[styles.label, { color: theme.a }]}>NOW PLAYING</Text>
          <View style={styles.row}>
            <Cover track={{ title: queue[current].title, artist: queue[current].artist, cover_url: queue[current].artwork || '', cover_path: queue[current].artwork || '' }} size={44} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={[styles.title, { color: theme.ink }]}>{queue[current].title}</Text>
              <Text numberOfLines={1} style={[styles.sub, { color: theme.dim }]}>{queue[current].artist}</Text>
            </View>
          </View>
        </View>
      ) : null}

      <View style={styles.head}>
        <Text style={[styles.label, { color: theme.dim }]}>UP NEXT</Text>
        {upcoming.length ? (
          <TouchableOpacity onPress={async () => { await clearUpcomingQueue(); refresh(); }} accessibilityLabel="Clear upcoming queue">
            <Text style={[styles.clear, { color: theme.b }]}>Clear</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {upcoming.length ? (
        <SortableList
          ids={upcoming.map((q, i) => `${q.id}::${current + 1 + i}`)}
          onReorder={async (from, to) => {
            await moveQueueItem(current + 1 + from, current + 1 + to);
            refresh();
          }}
          renderItem={(i, handleProps) => {
            const q = upcoming[i];
            const idx = current + 1 + i;
            return (
              <View style={[styles.row, { backgroundColor: theme.card, borderColor: theme.line, borderRadius: r, padding: 10, marginBottom: 8 }]}>
                <TouchableOpacity onPress={async () => { await TrackPlayer.skip(idx); refresh(); }} accessibilityLabel={`Play ${q.title} now`} style={{ flexShrink: 0 }}>
                  <Cover track={{ title: q.title, artist: q.artist, cover_url: q.artwork || '', cover_path: q.artwork || '' }} size={42} />
                </TouchableOpacity>
                <TouchableOpacity onPress={async () => { await TrackPlayer.skip(idx); refresh(); }} style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={[styles.title, { color: theme.ink }]}>{q.title}</Text>
                  <Text numberOfLines={1} style={[styles.sub, { color: theme.dim }]}>{q.artist}</Text>
                </TouchableOpacity>
                <TouchableOpacity {...handleProps} hitSlop={6} accessibilityLabel={`Drag to reorder ${q.title}`} style={styles.iconBtn}>
                  <Icon name="queue" size={16} color={theme.dim} />
                </TouchableOpacity>
                <TouchableOpacity onPress={async () => { await moveQueueItem(idx, Math.max(current + 1, idx - 1)); refresh(); }} hitSlop={6} accessibilityLabel={`Move ${q.title} up`} style={styles.iconBtn}>
                  <Icon name="down" size={15} color={theme.dim} style={{ transform: [{ rotate: '180deg' }] }} />
                </TouchableOpacity>
                <TouchableOpacity onPress={async () => { await moveQueueItem(idx, Math.min(queue.length - 1, idx + 1)); refresh(); }} hitSlop={6} accessibilityLabel={`Move ${q.title} down`} style={styles.iconBtn}>
                  <Icon name="down" size={15} color={theme.dim} />
                </TouchableOpacity>
                <TouchableOpacity onPress={async () => { await removeQueueItem(idx); refresh(); }} hitSlop={6} accessibilityLabel={`Remove ${q.title} from queue`} style={styles.iconBtn}>
                  <Icon name="close" size={17} color={theme.dim} />
                </TouchableOpacity>
              </View>
            );
          }}
        />
      ) : <Empty icon="queue" title="Nothing up next" text="Play a playlist or swipe a song left to add it to the queue." />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  now: { borderWidth: 1, padding: 12, marginBottom: 18 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  label: { fontSize: 11, fontWeight: '900', letterSpacing: 1.4, marginBottom: 8 },
  clear: { fontSize: 12, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1 },
  title: { fontSize: 13, fontWeight: '800' },
  sub: { fontSize: 11, marginTop: 2 },
  iconBtn: { width: 22, height: 28, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
});
