import { useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useLibrary } from '../store/useLibrary';
import { useTheme } from '../theme/ThemeContext';
import { playList, shuffleAndPlay } from '../services/actions';
import { enqueueTrack } from '../services/playback';
import TrackRow from '../components/TrackRow';
import SortableList from '../components/SortableList';
import { Button, Empty, Heading, Screen } from '../components/UI';
import Sheet from '../components/Sheet';
import { Icon } from '../components/Icons';

export default function PlaylistScreen({ route }) {
  const { id } = route.params;
  const { theme } = useTheme();
  const navigation = useNavigation();
  const playlists = useLibrary((s) => s.playlists);
  const tracks = useLibrary((s) => s.tracks);
  const setMenuTrack = useLibrary((s) => s.setMenuTrack);
  const renamePlaylist = useLibrary((s) => s.renamePlaylist);
  const reorderPlaylist = useLibrary((s) => s.reorderPlaylist);
  const showToast = useLibrary((s) => s.showToast);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState('');

  const playlist = playlists.find((p) => p.id === id);
  const items = useMemo(() => {
    if (!playlist) return [];
    const byId = new Map(tracks.map((t) => [t.id, t]));
    return playlist.track_ids.map((tid) => byId.get(tid)).filter(Boolean);
  }, [playlist, tracks]);

  if (!playlist) {
    return <Screen><Empty title="Playlist not found" action="Back" onAction={() => navigation.goBack()} /></Screen>;
  }

  const local = playlist.source === 'local';
  const playable = items.filter((t) => !t.missing && t.path);
  const found = playable.length;
  const missing = items.length - found;

  return (
    <Screen>
      <Heading
        eyebrow={playlist.source === 'spotify' ? 'SPOTIFY SYNC' : playlist.source === 'spotify-import' ? 'IMPORTED' : 'LOCAL PLAYLIST'}
        title={playlist.name}
        subtitle={`${found} available · ${missing} missing${playlist.synced_at ? ` · synced ${new Date(playlist.synced_at).toLocaleDateString()}` : ''}`}
        action="Rename"
        onAction={() => { setName(playlist.name); setRenaming(true); }}
      />

      <View style={styles.actions}>
        <Button label="Play" icon="play" primary onPress={() => playList(items, 0, (m) => showToast(m))} style={{ flex: 1 }} />
        <Button label="Shuffle" icon="shuffleAll" onPress={() => shuffleAndPlay(items, (m) => showToast(m))} style={{ flex: 1 }} />
      </View>

      {missing > 0 ? (
        <View style={[styles.notice, { backgroundColor: theme.card, borderColor: theme.b }]}>
          <Icon name="link" size={18} color={theme.b} />
          <Text style={[styles.noticeText, { color: theme.ink }]}>
            {missing} songs have no local file yet. Tap "Link" on a row to attach a file you own.
          </Text>
        </View>
      ) : null}

      {items.length ? (
        <SortableList
          ids={items.map((t) => t.id)}
          enabled={local}
          onReorder={(from, to) => reorderPlaylist(playlist.id, from, to)}
          renderItem={(index, handleProps) => {
            const t = items[index];
            return (
              <View style={styles.rowWrap}>
                <TrackRow
                  track={t}
                  compact
                  onPlay={() => playList(items, index, (m) => showToast(m))}
                  onMore={() => setMenuTrack(t, playlist)}
                  onLike={(tid) => useLibrary.getState().toggleLike(tid)}
                  onEnqueue={() => enqueueTrack(t).then(() => showToast(`Queued ${t.title}`)).catch(() => showToast('Could not queue'))}
                />
                {local ? (
                  <View style={styles.reorder}>
                    <TouchableOpacity
                      {...handleProps}
                      hitSlop={6}
                      accessibilityLabel={`Drag to reorder ${t.title}`}
                      style={[styles.handle, { backgroundColor: theme.card }]}
                    >
                      <Icon name="queue" size={16} color={theme.dim} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => reorderPlaylist(playlist.id, index, Math.max(0, index - 1))}
                      hitSlop={6}
                      accessibilityLabel={`Move ${t.title} up`}
                    >
                      <Icon name="down" size={15} color={theme.dim} style={{ transform: [{ rotate: '180deg' }] }} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => reorderPlaylist(playlist.id, index, Math.min(items.length - 1, index + 1))}
                      hitSlop={6}
                      accessibilityLabel={`Move ${t.title} down`}
                    >
                      <Icon name="down" size={15} color={theme.dim} />
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            );
          }}
        />
      ) : <Empty title="Empty playlist" text="Add songs using the ⋯ menu on any track." />}

      <Sheet visible={renaming} onClose={() => setRenaming(false)} title="Rename playlist">
        <TextInput
          value={name}
          onChangeText={setName}
          maxLength={40}
          style={[styles.input, { color: theme.ink, backgroundColor: theme.card2 }]}
        />
        <Button
          label="Save"
          primary
          style={{ marginTop: 12 }}
          onPress={() => {
            if (name.trim()) renamePlaylist(playlist.id, name.trim());
            setRenaming(false);
          }}
        />
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, padding: 12, marginBottom: 14 },
  noticeText: { flex: 1, fontSize: 12, lineHeight: 17 },
  rowWrap: { marginBottom: 4 },
  reorder: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8, paddingRight: 4, marginTop: -4, marginBottom: 4 },
  handle: { width: 30, height: 26, alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: 'transparent' },
  input: { padding: 12, fontSize: 15, borderRadius: 10 },
});
