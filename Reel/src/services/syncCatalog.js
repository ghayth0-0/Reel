import { getTracks, upsertTrack, upsertTracks, getPlaylists, savePlaylist, setSyncState, deleteTrack } from '../store/db';
import { matchCatalog } from './matcher';

export function applyRemoteCatalog(playlists, remoteItems, provider = 'spotify') {
  const local = getTracks();
  const realTracks = local.filter((t) => !t.missing && t.path);
  const matched = matchCatalog(remoteItems, realTracks);
  const keyToId = new Map();
  const placeholders = [];
  const existingByExternal = new Map(local.filter((t) => t.missing).map((t) => [String(t.external_id), t]));

  const likedKeys = new Set();
  playlists.forEach((pl) => {
    if (String(pl.name).toLowerCase() === 'liked songs') (pl.keys || []).forEach((k) => likedKeys.add(k));
  });

  matched.forEach((item) => {
    if (item.matchedTrackId) {
      keyToId.set(item.key, item.matchedTrackId);
      return;
    }
    const prevPlaceholder = existingByExternal.get(String(item.key));
    const id = prevPlaceholder?.id || `rem_${provider}_${hashKey(item.key)}`;
    keyToId.set(item.key, id);
    placeholders.push({
      id,
      title: item.title,
      artist: item.artist,
      album: item.album || '',
      genre: prevPlaceholder?.genre || '',
      duration_ms: item.duration_ms || 0,
      format: prevPlaceholder?.format || '',
      sample_rate: 0,
      bit_depth: 0,
      bitrate: 0,
      path: '',
      cover_path: item.cover_path || prevPlaceholder?.cover_path || '',
      cover_url: item.cover_url || item.cover_path || prevPlaceholder?.cover_url || '',
      hash: '',
      size_bytes: 0,
      source: provider,
      external_id: item.key,
      added_at: prevPlaceholder?.added_at || Date.now(),
      play_count: prevPlaceholder?.play_count || 0,
      last_played_at: prevPlaceholder?.last_played_at || 0,
      liked: likedKeys.has(item.key) ? 1 : (prevPlaceholder?.liked || 0),
      missing: 1,
      encrypted: 0,
      download_url: '',
      license: '',
    });
  });

  if (placeholders.length) upsertTracks(placeholders);

  const likedLocalIds = Array.from(likedKeys).map((k) => keyToId.get(k)).filter(Boolean);
  if (likedLocalIds.length) {
    const likedSet = new Set(likedLocalIds);
    const toUpdate = realTracks.filter((t) => likedSet.has(t.id) && !t.liked).map((t) => ({ ...t, liked: 1 }));
    if (toUpdate.length) upsertTracks(toUpdate);
  }

  const existing = getPlaylists();
  playlists.forEach((pl, index) => {
    const track_ids = Array.from(new Set((pl.keys || []).map((k) => keyToId.get(k)).filter(Boolean)));
    const found = existing.find((p) => p.id === pl.id || (p.source === pl.source && p.name === pl.name));
    savePlaylist({
      id: found ? found.id : pl.id,
      name: pl.name,
      source: pl.source,
      external_id: pl.external_id || '',
      track_ids,
      synced_at: Date.now(),
      position: found ? found.position : existing.length + index,
    });
  });

  setSyncState(provider, Date.now());
  return {
    found: matched.filter((m) => m.matchedTrackId).length,
    missing: matched.filter((m) => !m.matchedTrackId).length,
    playlists: playlists.length,
  };
}

export function fillMissingPlaceholder(placeholder, localPatch) {
  if (!placeholder?.id) throw new Error('Missing track not found');
  const updated = {
    ...placeholder,
    ...localPatch,
    id: placeholder.id,
    missing: 0,
    external_id: localPatch.external_id || placeholder.external_id || '',
    cover_path: localPatch.cover_path || placeholder.cover_path || '',
    cover_url: localPatch.cover_url || placeholder.cover_url || '',
    duration_ms: localPatch.duration_ms || placeholder.duration_ms || 0,
    album: localPatch.album || placeholder.album || '',
  };
  upsertTrack(updated);
  return updated;
}

export function linkMissingTrack(placeholderId, localTrackId) {
  const playlists = getPlaylists();
  playlists.forEach((p) => {
    if (p.track_ids.includes(placeholderId)) {
      const next = Array.from(new Set(p.track_ids.map((id) => (id === placeholderId ? localTrackId : id))));
      savePlaylist({ ...p, track_ids: next, synced_at: Date.now() });
    }
  });
  deleteTrack(placeholderId);
}

export function removeMissingPlaceholders(provider) {
  const tracks = getTracks().filter((t) => t.missing && (!provider || t.source === provider));
  const ids = new Set(tracks.map((t) => t.id));
  getPlaylists().forEach((p) => {
    if (p.track_ids.some((id) => ids.has(id))) {
      savePlaylist({ ...p, track_ids: p.track_ids.filter((id) => !ids.has(id)) });
    }
  });
  tracks.forEach((t) => deleteTrack(t.id));
  return tracks.length;
}

function hashKey(text) {
  let h = 2166136261;
  const s = String(text || '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}
