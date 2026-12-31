import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useLibrary } from '../store/useLibrary';
import { useTheme } from '../theme/ThemeContext';
import { playList, shuffleAndPlay } from '../services/actions';
import { enqueueTrack } from '../services/playback';
import { isVaultId } from '../services/vault';
import TrackRow from '../components/TrackRow';
import { Button, Card, Chip, Empty, Heading, Screen, Tile } from '../components/UI';
import { Icon } from '../components/Icons';
import Sheet from '../components/Sheet';

const TABS = ['Playlists', 'Songs', 'Artists', 'Albums', 'Folders'];
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export default function LibraryScreen({ route }) {
  const { theme, settings } = useTheme();
  const navigation = useNavigation();
  const tab = useLibrary((s) => s.libraryTab);
  const setLibraryTab = useLibrary((s) => s.setLibraryTab);
  useEffect(() => {
    if (route?.params?.tab && TABS.includes(route.params.tab)) setLibraryTab(route.params.tab);
  }, [route?.params?.tab, setLibraryTab]);
  const sortBy = useLibrary((s) => s.sortBy);
  const sortDir = useLibrary((s) => s.sortDir);
  const setSort = useLibrary((s) => s.setSort);
  const viewMode = useLibrary((s) => s.viewMode);
  const setViewMode = useLibrary((s) => s.setViewMode);
  const tracks = useLibrary((s) => s.tracks);
  const playlists = useLibrary((s) => s.playlists);
  const setMenuTrack = useLibrary((s) => s.setMenuTrack);
  const createPlaylist = useLibrary((s) => s.createPlaylist);
  const showToast = useLibrary((s) => s.showToast);
  const [newPl, setNewPl] = useState(false);
  const [plName, setPlName] = useState('');
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState([]);

  const real = useMemo(() => tracks.filter((t) => !t.missing && t.path), [tracks]);
  const sorted = useMemo(() => {
    const arr = [...real];
    const dir = sortDir === 'asc' ? 1 : -1;
    arr.sort((a, b) => {
      if (sortBy === 'title') return String(a.title || '').localeCompare(String(b.title || '')) * dir;
      if (sortBy === 'artist') return String(a.artist || '').localeCompare(String(b.artist || '')) * dir;
      if (sortBy === 'album') return String(a.album || '').localeCompare(String(b.album || '')) * dir;
      return ((a.added_at || 0) - (b.added_at || 0)) * dir;
    });
    return arr;
  }, [real, sortBy, sortDir]);

  const groups = useMemo(() => {
    const byKey = new Map();
    real.forEach((t) => {
      const key = tab === 'Artists' ? t.artist || 'Unknown artist' : `${t.album || 'Unknown album'}::${t.artist || 'Unknown artist'}`;
      if (!byKey.has(key)) byKey.set(key, { key, name: tab === 'Artists' ? key : (t.album || 'Unknown album'), artist: t.artist, items: [] });
      byKey.get(key).items.push(t);
    });
    return Array.from(byKey.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [real, tab]);

  const folders = useMemo(() => {
    const byDir = new Map();
    const labelFor = (path, encrypted) => {
      if (encrypted || isVaultId(path)) return 'Encrypted vault';
      const clean = String(path || '').replace(/^file:\/\//, '');
      if (/^\/reel\//i.test(clean) || /^reel:/i.test(clean)) return 'App storage';
      const parts = clean.split('/').filter(Boolean);
      if (parts.length <= 1) return 'Device storage';
      return parts.slice(-2).join('/');
    };
    real.forEach((t) => {
      const clean = String(t.path || '').replace(/^file:\/\//, '');
      const dir = labelFor(clean, t.encrypted);
      if (!byDir.has(dir)) byDir.set(dir, []);
      byDir.get(dir).push(t);
    });
    return Array.from(byDir.entries()).map(([name, items]) => ({ name, items })).sort((a, b) => a.name.localeCompare(b.name));
  }, [real]);

  const changeTab = (t) => {
    setLibraryTab(t);
    setSelectMode(false);
    setSelected([]);
  };

  const jumpTo = (letter) => {
    const idx = sorted.findIndex((t) => String(t.title || '').toUpperCase().startsWith(letter));
    if (idx < 0) return;
    if (typeof listRef.current?.scrollToIndex === 'function') {
      try {
        listRef.current.scrollToIndex({ index: idx, animated: true });
        showToast(letter);
        return;
      } catch {}
    }
    const node = typeof document !== 'undefined' ? document.querySelector(`[data-jump="${letter}"]`) : null;
    if (node?.scrollIntoView) {
      node.scrollIntoView({ block: 'center', behavior: 'smooth' });
      showToast(letter);
    }
  };

  const listRef = React.useRef(null);

  const toggleSelect = (id) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const renderTrack = ({ item }) => (
    <TrackRow
      track={item}
      showAlbum
      onPlay={() => playList(sorted, sorted.indexOf(item), (m) => showToast(m))}
      onMore={() => (selectMode ? toggleSelect(item.id) : setMenuTrack(item))}
      onLike={(id) => useLibrary.getState().toggleLike(id)}
      onEnqueue={() => enqueueTrack(item).then(() => showToast(`Queued ${item.title}`)).catch(() => showToast('Could not queue'))}
      badge={selectMode ? (selected.includes(item.id) ? 'SELECTED' : '') : undefined}
    />
  );

  return (
    <Screen>
      <Heading
        eyebrow="On this phone"
        title="Library"
        subtitle={`${real.length} songs · ${playlists.length} playlists · ${groups.length} ${tab === 'Artists' ? 'artists' : 'albums'}`}
        action="+"
        onAction={() => setNewPl(true)}
      />

      <View style={styles.chips}>
        {TABS.map((t) => <Chip key={t} label={t} active={tab === t} onPress={() => changeTab(t)} />)}
      </View>

      {tab === 'Playlists' ? (
        <View>
          <Button label="New playlist" icon="plus" primary onPress={() => setNewPl(true)} style={{ marginBottom: 14 }} />
          {playlists.length ? playlists.map((p, i) => (
            <View key={p.id} style={[styles.plCard, { backgroundColor: theme.card, borderColor: theme.line }]}>
              <TouchableOpacity onPress={() => navigation.navigate('Playlist', { id: p.id })} style={styles.plMain}>
                <View style={[styles.plIcon, { backgroundColor: theme.a }]}>
                  <Icon name={p.name === 'Liked songs' ? 'heart' : 'library'} size={20} color="#fff" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.plName, { color: theme.ink }]}>{p.name}</Text>
                  <Text style={[styles.plSub, { color: theme.dim }]}>
                    {p.track_ids.length} songs · {p.source === 'spotify' ? 'Spotify' : p.source === 'spotify-import' ? 'Imported' : 'Local'}
                  </Text>
                </View>
                <Icon name="back" size={16} color={theme.dim} style={{ transform: [{ rotate: '180deg' }] }} />
              </TouchableOpacity>
              {p.source === 'local' ? (
                <View style={styles.plTools}>
                  <TouchableOpacity onPress={() => useLibrary.getState().reorderPlaylists(i, Math.max(0, i - 1))} hitSlop={6} accessibilityLabel={`Move ${p.name} up`}>
                    <Icon name="down" size={16} color={theme.dim} style={{ transform: [{ rotate: '180deg' }] }} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => useLibrary.getState().reorderPlaylists(i, Math.min(playlists.length - 1, i + 1))} hitSlop={6} accessibilityLabel={`Move ${p.name} down`}>
                    <Icon name="down" size={16} color={theme.dim} />
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          )) : <Empty title="No playlists yet" text="Create one or connect Spotify to bring yours over." action="New playlist" onAction={() => setNewPl(true)} />}
        </View>
      ) : null}

      {tab === 'Songs' ? (
        <View>
          <View style={styles.tools}>
            <View style={styles.sortRow}>
              {[['added_at', 'Date'], ['title', 'Title'], ['artist', 'Artist'], ['album', 'Album']].map(([key, label]) => (
                <Chip key={key} label={`${label}${sortBy === key ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}`} active={sortBy === key} onPress={() => (sortBy === key ? setSort(key, sortDir === 'asc' ? 'desc' : 'asc') : setSort(key, 'asc'))} />
              ))}
            </View>
            <View style={styles.toolRow}>
              <Button label="Shuffle all" icon="shuffleAll" onPress={() => shuffleAndPlay(real, (m) => showToast(m))} />
              <Button label={selectMode ? 'Done' : 'Select'} icon={viewMode === 'list' ? 'queue' : 'library'} onPress={() => { setSelectMode(!selectMode); setSelected([]); setViewMode(viewMode === 'list' ? 'grid' : 'list'); }} />
            </View>
            {selectMode && selected.length ? (
              <View style={styles.selectBar}>
                <Text style={[styles.selectText, { color: theme.ink }]}>{selected.length} selected</Text>
                <Button label="Add to playlist" primary onPress={() => {
                  const pl = createPlaylist(`Selection ${new Date().toLocaleDateString()}`, 'local', '', selected);
                  setSelectMode(false);
                  setSelected([]);
                  showToast(`Created ${pl.name}`);
                }} />
              </View>
            ) : null}
          </View>
          <View style={styles.jump}>
            {LETTERS.map((l) => (
              <TouchableOpacity key={l} onPress={() => jumpTo(l)} hitSlop={2}>
                <Text style={[styles.jumpText, { color: theme.dim }]}>{l}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <FlatList
            ref={listRef}
            data={sorted}
            keyExtractor={(item) => item.id}
            renderItem={renderTrack}
            showsVerticalScrollIndicator={false}
            scrollEnabled={false}
            ListEmptyComponent={<Empty title="No songs yet" text="Import your own music to get started." action="Import" onAction={() => navigation.navigate('Import')} />}
          />
        </View>
      ) : null}

      {(tab === 'Albums' || tab === 'Artists') ? (
        <View style={styles.grid}>
          {groups.map((g) => (
            <Tile
              key={g.key}
              track={g.items[0]}
              title={g.name}
              subtitle={`${g.items.length} songs`}
              size={148}
              onPress={() => playList(g.items, 0, (m) => showToast(m))}
            />
          ))}
          {!groups.length ? <Empty title={`No ${tab.toLowerCase()} yet`} /> : null}
        </View>
      ) : null}

      {tab === 'Folders' ? (
        <View>
          {folders.map((f) => (
            <Card key={f.name}>
              <TouchableOpacity onPress={() => playList(f.items, 0, (m) => showToast(m))}>
                <View style={styles.folderHead}>
                  <Icon name="folder" size={18} color={theme.b} />
                  <Text numberOfLines={1} style={[styles.folderName, { color: theme.ink }]}>{f.name}</Text>
                  <Text style={[styles.folderCount, { color: theme.dim }]}>{f.items.length}</Text>
                </View>
              </TouchableOpacity>
            </Card>
          ))}
          {!folders.length ? <Empty title="No folders yet" /> : null}
        </View>
      ) : null}

      <Sheet visible={newPl} onClose={() => setNewPl(false)} title="New playlist">
        <TextInput
          value={plName}
          onChangeText={setPlName}
          maxLength={40}
          placeholder="Playlist name"
          placeholderTextColor={theme.dim}
          style={[styles.input, { color: theme.ink, backgroundColor: theme.card2 }]}
        />
        <Button
          label="Create"
          primary
          style={{ marginTop: 12 }}
          onPress={() => {
            createPlaylist(plName.trim() || 'New playlist');
            setPlName('');
            setNewPl(false);
            showToast('Playlist created');
          }}
        />
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 14 },
  tools: { marginBottom: 12 },
  sortRow: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 },
  toolRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  selectBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  selectText: { fontSize: 13, fontWeight: '800' },
  jump: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginBottom: 10 },
  jumpText: { fontSize: 10, fontWeight: '800', paddingVertical: 4, paddingHorizontal: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  plCard: { borderWidth: 1, marginBottom: 10, flexDirection: 'row', alignItems: 'center' },
  plMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  plIcon: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  plName: { fontSize: 15, fontWeight: '800' },
  plSub: { fontSize: 12, marginTop: 3 },
  plTools: { flexDirection: 'row', paddingRight: 8 },
  tool: { fontSize: 18, paddingHorizontal: 6 },
  input: { padding: 12, fontSize: 15, borderRadius: 10 },
  folderHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  folderName: { flex: 1, fontSize: 14, fontWeight: '700' },
  folderCount: { fontSize: 12 },
});
