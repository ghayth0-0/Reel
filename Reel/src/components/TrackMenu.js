import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Sheet from './Sheet';
import { Button } from './UI';
import { Icon } from './Icons';
import Cover from './Cover';
import { useTheme } from '../theme/ThemeContext';
import { useLibrary } from '../store/useLibrary';
import { enqueueTrack, playOne, playCollection } from '../services/playback';
import { importPickedFiles, pickAudioFiles } from '../services/scanner';
import { linkMissingTrack, fillMissingPlaceholder } from '../services/syncCatalog';
import { searchOnline, resolveYouTubeItem } from '../services/onlineCatalog';
import { startDownload } from '../services/downloadManager';
import { isPreviewItem as isPreviewSource, streamPreviewItem } from '../services/onlineActions';
import { fetchLyrics } from '../services/lyricsFetch';
import { fetchArtwork } from '../services/artwork';
import { removeTrackFiles, readTrackBlob } from '../services/storage';
import { encryptToVault, isVaultEnabled, vaultLabel } from '../services/vault';
import { getTracks, upsertTrack, deleteTrack } from '../store/db';
import TrackPlayer from 'react-native-track-player';

function isPreviewItem(item) {
  return isPreviewSource(item);
}

async function vaultifyIfNeeded(track) {
  if (!isVaultEnabled() || !track?.path || track.encrypted) return track;
  try {
    const blob = await readTrackBlob(track);
    if (!blob) return track;
    const enc = await encryptToVault(blob, vaultLabel(track.artist, track.title));
    const oldPath = track.path;
    const next = { ...track, path: enc.id, encrypted: 1, size_bytes: enc.size };
    upsertTrack(next);
    const RNFS = (await import('react-native-fs')).default;
    await RNFS.unlink(oldPath).catch(() => {});
    return next;
  } catch {
    return track;
  }
}

export default function TrackMenu({ track, playlist, visible, onClose }) {
  const { theme, settings } = useTheme();
  const [mode, setMode] = useState(null);
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState('');
  const [onlineQuery, setOnlineQuery] = useState('');
  const [onlineResults, setOnlineResults] = useState([]);
  const [localQuery, setLocalQuery] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const playlists = useLibrary((s) => s.playlists);
  const tracks = useLibrary((s) => s.tracks);
  const reload = useLibrary((s) => s.reload);
  const showToast = useLibrary((s) => s.showToast);
  const toggleLike = useLibrary((s) => s.toggleLike);
  const updateTrack = useLibrary((s) => s.updateTrack);
  const addToPlaylist = useLibrary((s) => s.addToPlaylist);
  const createPlaylist = useLibrary((s) => s.createPlaylist);
  const removeFromPlaylist = useLibrary((s) => s.removeFromPlaylist);
  const removeTrack = useLibrary((s) => s.removeTrack);
  const setPlaylistTracks = useLibrary((s) => s.setPlaylistTracks);

  useEffect(() => {
    if (visible) {
      setMode(null);
      setBusy('');
      setOnlineResults([]);
      setOnlineQuery('');
      setLocalQuery('');
      setConfirmDelete(false);
    }
  }, [visible, track?.id]);

  if (!track) return null;

  const r = settings.squareCorners ? 0 : 10;
  const isMissing = !!track.missing || !track.path;
  const isPreview = /preview/i.test(`${track.license || ''} ${track.source || ''} ${track.genre || ''}`);

  const close = () => {
    setMode(null);
    setBusy('');
    onClose?.();
  };

  const run = async (label, fn) => {
    setBusy(label);
    try {
      await fn();
    } catch (err) {
      showToast(err?.message || `${label} failed`);
    } finally {
      setBusy('');
    }
  };

  const row = (icon, label, onPress, color, sub) => (
    <TouchableOpacity key={label} onPress={onPress} accessibilityLabel={label} style={[styles.row, { borderRadius: r, borderColor: 'transparent' }]} activeOpacity={0.75}>
      <Icon name={icon} size={19} color={color || theme.dim} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.rowText, { color: color || theme.ink }]}>{label}</Text>
        {sub ? <Text style={[styles.rowSub, { color: theme.dim }]}>{sub}</Text> : null}
      </View>
    </TouchableOpacity>
  );

  const beginEdit = () => {
    setTitle(track.title || '');
    setArtist(track.artist || '');
    setAlbum(track.album || '');
    setMode('edit');
  };

  const saveEdit = () => {
    updateTrack(track.id, {
      title: title.trim() || track.title || 'Untitled',
      artist: artist.trim() || 'Unknown artist',
      album: album.trim(),
    });
    showToast('Tags saved');
    close();
  };

  const linkFile = () => run('Importing file…', async () => {
    const picked = await pickAudioFiles();
    if (!picked?.length) return;
    const imported = await importPickedFiles(picked);
    if (!imported.length) {
      showToast('No supported audio file found');
      return;
    }
    if (isMissing) {
      const raw = imported[0];
      const kept = await vaultifyIfNeeded({ ...raw, title: track.title, artist: track.artist });
      const filePatch = {
        path: kept.path,
        encrypted: kept.encrypted || 0,
        size_bytes: kept.size_bytes || raw.size_bytes,
        format: raw.format,
        duration_ms: raw.duration_ms || track.duration_ms || 0,
        hash: kept.encrypted ? '' : raw.hash,
        missing: 0,
      };
      if (track.missing) {
        fillMissingPlaceholder(track, filePatch);
      } else {
        updateTrack(track.id, { ...filePatch, title: track.title });
      }
      reload();
      showToast(`Linked audio to ${track.title}`);
    } else {
      const saved = imported.map((t) => ({ ...t, id: t.id || `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` }));
      for (const t of saved) upsertTrack(t);
      reload();
      showToast(`Imported ${saved[0].title}`);
    }
    close();
  });

  const linkExisting = (localTrack) => {
    linkMissingTrack(track.id, localTrack.id);
    reload();
    showToast(`Linked to ${localTrack.title}`);
    close();
  };

  const doOnlineSearch = (qText) => run('Searching free sources…', async () => {
    const q = (qText || onlineQuery || `${track.title} ${track.artist || ''}`).trim();
    setOnlineQuery(q);
    const res = await searchOnline(q, { source: 'all', limit: 20 });
    setOnlineResults(res);
    if (!res.length) showToast('No online matches found — try another search term');
  });

  const downloadMatch = (item) => run(`Downloading ${item.title}…`, async () => {
    let ready = item;
    if (item.needsResolve || item.videoId) {
      ready = await resolveYouTubeItem(item);
    } else if (isPreviewItem(item)) {
      const q = `${item.title || ''} ${item.artist || ''}`.trim();
      const full = await searchOnline(q, { limit: 12 });
      const best = full.find((x) => !isPreviewItem(x) && (x.downloadUrl || x.needsResolve));
      ready = best?.needsResolve ? await resolveYouTubeItem(best) : best;
      if (!ready) {
        showToast("Couldn't find a full version of this song");
        return;
      }
    }
    const payload = {
      ...ready,
      ...(isMissing ? {
        linkTrackId: track.id,
        title: track.title || ready.title,
        artist: track.artist || ready.artist,
        album: track.album || ready.album,
        duration_ms: track.duration_ms || ready.duration_ms,
      } : {}),
    };
    const res = await startDownload(payload);
    reload();
    showToast(`Downloaded ${payload.title || item.title}`);
    if (isMissing) {
      close();
    } else if (res?.id) {
      close();
    }
  });

  const streamPreview = (item) => run('Starting preview…', async () => {
    if (item.needsResolve || item.videoId || isPreviewItem(item)) {
      await streamPreviewItem(item, showToast);
      close();
      return;
    }
    const url = item.previewUrl || item.downloadUrl;
    if (!url) throw new Error('No preview stream URL');
    await playCollection([{
      id: `preview_${String(item.id).replace(/[^a-zA-Z0-9]/g, '').slice(0, 24)}`,
      title: item.title,
      artist: item.artist || item.source,
      album: item.album || 'Preview',
      path: url,
      cover_url: item.coverUrl || '',
      cover_path: item.coverUrl || '',
      duration_ms: item.duration_ms || 30000,
      genre: 'Preview',
      license: 'Preview',
      source: item.source || 'Preview',
      missing: 0,
    }], 0);
    close();
  });

  const fetchLyricsNow = () => run('Fetching lyrics…', async () => {
    const res = await fetchLyrics(track, { force: true });
    if (res?.text) showToast(`Lyrics found (${res.source})`);
    else showToast('No lyrics found online');
    close();
  });

  const fetchArtworkNow = () => run('Finding artwork…', async () => {
    const path = await fetchArtwork(track, { force: true });
    if (path) {
      updateTrack(track.id, { cover_path: path });
      showToast('Artwork updated');
    } else {
      showToast('No cover art found');
    }
    close();
  });

  const removeCurrentFromPlaylist = () => {
    const p = useLibrary.getState().playlists.find((x) => x.id === playlist.id) || playlist;
    const prevIds = (p.track_ids || []).slice();
    removeFromPlaylist(playlist.id, track.id, () => setPlaylistTracks(playlist.id, prevIds, p.synced_at));
    close();
  };

  const doRemoveFromLibrary = () => {
    const prev = { ...track };
    removeTrack(track.id, () => {
      upsertTrack(prev);
      reload();
    });
    close();
  };

  const doDeleteFile = () => run('Deleting file…', async () => {
    if (track.path) {
      await removeTrackFiles(track);
      try {
        const q = await TrackPlayer.getQueue();
        const idx = q.findIndex((x) => String(x.id) === String(track.id));
        if (idx >= 0) await TrackPlayer.remove(idx);
      } catch {}
    }
    deleteTrack(track.id);
    reload();
    showToast('File and library entry deleted');
    close();
  });

  const localCandidates = tracks
    .filter((t) => !t.missing && t.path && t.id !== track.id)
    .filter((t) => {
      const q = localQuery.trim().toLowerCase();
      if (!q) return true;
      return `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(q);
    })
    .slice(0, 30);

  const sheetTitle = mode === 'edit'
    ? 'Edit tags'
    : mode === 'playlist'
      ? 'Add to playlist'
      : mode === 'link-local'
        ? 'Link existing library track'
        : mode === 'online'
          ? 'Search free sources'
          : 'Track options';

  return (
    <Sheet visible={visible} onClose={close} title={sheetTitle}>
      <View style={styles.headTrack}>
        <Cover track={track} size={44} radius={r} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={2} style={[styles.headTitle, { color: theme.ink }]}>{track.title || 'Untitled'}</Text>
          <Text numberOfLines={1} style={[styles.rowSub, { color: theme.dim }]}>
            {track.artist || 'Unknown artist'}{track.encrypted ? ' · Encrypted vault' : ''}{isPreview ? ' · 30s preview' : ''}
          </Text>
        </View>
      </View>

      {busy ? (
        <View style={styles.busyRow}>
          <ActivityIndicator color={theme.b} />
          <Text style={[styles.rowSub, { color: theme.ink, flexShrink: 1 }]}>{busy}</Text>
        </View>
      ) : null}

      {mode === 'edit' ? (
        <View>
          <Text style={[styles.label, { color: theme.dim }]}>Title</Text>
          <TextInput value={title} onChangeText={setTitle} accessibilityLabel="Edit title" style={[styles.input, { color: theme.ink, backgroundColor: theme.card2, borderRadius: r }]} />
          <Text style={[styles.label, { color: theme.dim }]}>Artist</Text>
          <TextInput value={artist} onChangeText={setArtist} accessibilityLabel="Edit artist" style={[styles.input, { color: theme.ink, backgroundColor: theme.card2, borderRadius: r }]} />
          <Text style={[styles.label, { color: theme.dim }]}>Album</Text>
          <TextInput value={album} onChangeText={setAlbum} accessibilityLabel="Edit album" style={[styles.input, { color: theme.ink, backgroundColor: theme.card2, borderRadius: r }]} />
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
            <Button label="Back" onPress={() => setMode(null)} style={{ flex: 1 }} />
            <Button label="Save tags" primary onPress={saveEdit} style={{ flex: 1 }} />
          </View>
        </View>
      ) : mode === 'playlist' ? (
        <View>
          <View style={styles.newRow}>
            <TextInput
              value={newName}
              onChangeText={setNewName}
              placeholder="New playlist name"
              placeholderTextColor={theme.dim}
              accessibilityLabel="New playlist name"
              style={[styles.input, { flex: 1, color: theme.ink, backgroundColor: theme.card2, borderRadius: r }]}
            />
            <Button
              label="Create"
              primary
              onPress={() => {
                const name = newName.trim() || 'New playlist';
                const pl = createPlaylist(name);
                addToPlaylist(pl.id, track.id);
                setNewName('');
                close();
              }}
            />
          </View>
          {playlists.map((p) => (
            <TouchableOpacity key={p.id} accessibilityLabel={`Add to ${p.name}`} onPress={() => { addToPlaylist(p.id, track.id); close(); }} style={styles.row}>
              <Icon name="library" size={18} color={theme.dim} />
              <Text style={[styles.rowText, { color: theme.ink }]} numberOfLines={1}>{p.name}</Text>
              <Text style={[styles.count, { color: theme.dim }]}>{p.track_ids?.length || 0}</Text>
            </TouchableOpacity>
          ))}
          <Button label="Back" onPress={() => setMode(null)} style={{ marginTop: 8 }} />
        </View>
      ) : mode === 'link-local' ? (
        <View>
          <TextInput
            value={localQuery}
            onChangeText={setLocalQuery}
            placeholder="Filter your playable tracks"
            placeholderTextColor={theme.dim}
            style={[styles.input, { color: theme.ink, backgroundColor: theme.card2, borderRadius: r, marginBottom: 8 }]}
          />
          {localCandidates.map((t) => (
            <TouchableOpacity key={t.id} onPress={() => linkExisting(t)} style={styles.row}>
              <Cover track={t} size={36} radius={6} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={[styles.rowText, { color: theme.ink }]}>{t.title}</Text>
                <Text numberOfLines={1} style={[styles.rowSub, { color: theme.dim }]}>{t.artist}</Text>
              </View>
              <Icon name="link" size={18} color={theme.b} />
            </TouchableOpacity>
          ))}
          {!localCandidates.length ? <Text style={[styles.rowSub, { color: theme.dim, paddingVertical: 10 }]}>No playable tracks match.</Text> : null}
          <Button label="Back" onPress={() => setMode('main')} style={{ marginTop: 8 }} />
        </View>
      ) : mode === 'online' ? (
        <View>
          <View style={styles.newRow}>
            <TextInput
              value={onlineQuery}
              onChangeText={setOnlineQuery}
              placeholder="Song or artist (Archive, ccMixter, Audius)"
              placeholderTextColor={theme.dim}
              onSubmitEditing={() => doOnlineSearch()}
              accessibilityLabel="Online source search"
              style={[styles.input, { flex: 1, color: theme.ink, backgroundColor: theme.card2, borderRadius: r }]}
            />
            <Button label="Search" primary onPress={() => doOnlineSearch()} />
          </View>
          <Text style={[styles.note, { color: theme.dim }]}>Full tracks are preferred automatically. Preview-only sources are labeled and can still be streamed/downloaded as clips.</Text>
          {onlineResults.map((item, i) => {
            const prev = isPreviewItem(item);
            return (
              <View key={item.id || i} style={[styles.resultCard, { backgroundColor: theme.card2, borderColor: theme.line, borderRadius: r }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={[styles.rowText, { color: theme.ink }]}>{item.title}</Text>
                    <Text numberOfLines={1} style={[styles.rowSub, { color: theme.dim }]}>{item.artist || item.source} · {prev ? '30s preview' : (item.license || item.source || 'Free audio')}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <Button label={prev ? 'Play' : 'Preview'} onPress={() => streamPreview(item)} style={{ paddingVertical: 8 }} />
                    <Button label="Download" primary onPress={() => downloadMatch(item)} style={{ paddingVertical: 8 }} />
                  </View>
                </View>
              </View>
            );
          })}
          <Button label="Back" onPress={() => setMode('main')} style={{ marginTop: 8 }} />
        </View>
      ) : (
        <View>
          {isMissing ? (
            <>
              {row('link', 'Link a local audio file', linkFile, theme.b, 'Fills this entry while keeping playlist positions')}
              {tracks.some((t) => !t.missing && t.path) ? row('library', 'Link a track already in my library', () => setMode('link-local')) : null}
              {row('search', 'Search free online sources & download', () => { setOnlineQuery(`${track.title} ${track.artist || ''}`.trim()); setMode('online'); }, theme.b)}
              {row('close', 'Remove placeholder from library', doRemoveFromLibrary, theme.danger)}
            </>
          ) : (
            <>
              {row('play', 'Play now', () => run('Playing…', async () => { await playOne(track); close(); }), theme.ink)}
              {row('queue', 'Play next', async () => { await enqueueTrack(track, true); showToast('Will play next'); close(); })}
              {row('import', 'Add to end of queue', async () => { await enqueueTrack(track, false); showToast('Added to queue'); close(); })}
              {row('heart', track.liked ? 'Remove from favorites' : 'Add to favorites', () => { toggleLike(track.id); close(); }, track.liked ? theme.b : undefined)}
              {row('plus', 'Add to playlist', () => setMode('playlist'))}
              {row('link', 'Link a different audio file', linkFile)}
              {row('search', 'Find a better source online', () => { setOnlineQuery(`${track.title} ${track.artist || ''}`.trim()); setMode('online'); })}
              {row('lyrics', 'Fetch lyrics online', fetchLyricsNow)}
              {row('spark', 'Fetch artwork / cover', fetchArtworkNow)}
              {row('edit', 'Edit tags', beginEdit)}
            </>
          )}

          {!isMissing && playlist && (playlist.track_ids || []).includes(track.id) ? (
            row('close', `Remove from ${playlist.name}`, removeCurrentFromPlaylist, theme.danger)
          ) : null}
          {!isMissing && getTracks().some((t) => t.id === track.id && !t.missing) ? row('trash', 'Remove from library (keep file)', doRemoveFromLibrary, theme.danger) : null}
          {!isMissing && !confirmDelete
            ? row('trash', 'Delete audio file permanently…', () => setConfirmDelete(true), theme.danger)
            : null}
          {confirmDelete && !isMissing
            ? (
              <View style={{ marginVertical: 8, gap: 8 }}>
                <Text style={[styles.note, { color: theme.danger }]}>This permanently deletes the audio file (and vault copy if encrypted).</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button label="Cancel" onPress={() => setConfirmDelete(false)} style={{ flex: 1 }} />
                  <Button label="Delete file" danger onPress={doDeleteFile} style={{ flex: 1 }} />
                </View>
              </View>
            )
            : null}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  headTrack: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(128,128,128,0.16)', minWidth: 0 },
  headTitle: { fontSize: 14, fontWeight: '800' },
  busyRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 8, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 4, minWidth: 0 },
  rowText: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  rowSub: { fontSize: 12, marginTop: 2 },
  count: { fontSize: 12 },
  label: { fontSize: 12, fontWeight: '700', marginTop: 10, marginBottom: 5 },
  input: { paddingVertical: 11, paddingHorizontal: 12, fontSize: 14 },
  newRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 8, minWidth: 0 },
  note: { fontSize: 11, lineHeight: 16, marginBottom: 8, marginTop: 2 },
  resultCard: { borderWidth: 1, padding: 10, marginBottom: 8 },
});
