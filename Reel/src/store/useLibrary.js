import { create } from 'zustand';
import {
  getTracks, getPlaylists, getJobs, upsertTrack, upsertTracks, deleteTrack, deleteTracks,
  savePlaylist, deletePlaylist, saveJob, clearFinishedJobs, getSyncState,
} from './db';
import { getPref } from './prefs';

function readSpotifyState() {
  const conn = getPref('spotifyConnected', false);
  const sync = getSyncState('spotify');
  return {
    connected: conn === true || conn === 1,
    user: String(getPref('spotifyUser', '') || ''),
    lastSync: Number(sync?.last_sync) || Number(getPref('spotifyLastSync', 0)) || 0,
  };
}

export const useLibrary = create((set, get) => ({
  tracks: [],
  playlists: [],
  jobs: [],
  loaded: false,
  libraryTab: 'Songs',
  sortBy: 'added_at',
  sortDir: 'desc',
  viewMode: 'list',
  toast: null,
  undo: null,
  menuTrack: null,
  menuPlaylist: null,
  setMenuTrack: (track, playlist = null) => set({ menuTrack: track, menuPlaylist: playlist }),
  spotify: { connected: false, user: '', lastSync: 0 },
  syncProgress: null,

  hydrate: async () => {
    try {
      const [tracks, playlists, jobs] = await Promise.all([
        Promise.resolve(getTracks()),
        Promise.resolve(getPlaylists()),
        Promise.resolve(getJobs()),
      ]);
      set({ tracks, playlists: playlists.map(parsePlaylist), jobs, loaded: true, spotify: readSpotifyState() });
    } catch {
      set({ loaded: true });
    }
  },

  reload: () => {
    set({
      tracks: getTracks(),
      playlists: getPlaylists().map(parsePlaylist),
      jobs: getJobs(),
      spotify: readSpotifyState(),
    });
  },

  upsertTrack: (track) => {
    upsertTrack(track);
    get().reload();
  },

  addTracks: (list) => {
    if (!list.length) return;
    upsertTracks(list);
    get().reload();
  },

  removeTrack: (id, onUndo) => {
    const prev = get().tracks.find((t) => t.id === id);
    if (!prev) return;
    deleteTrack(id);
    set({
      playlists: get().playlists.map((p) => ({
        ...p,
        track_ids: p.track_ids.filter((tid) => tid !== id),
      })),
    });
    get().playlists.forEach(savePlaylist);
    get().reload();
    if (onUndo) {
      get().showToast('Removed from library', onUndo);
    } else {
      get().showToast('Removed from library');
    }
  },

  updateTrack: (id, patch) => {
    const track = get().tracks.find((t) => t.id === id);
    if (!track) return;
    upsertTrack({ ...track, ...patch });
    get().reload();
  },

  toggleLike: (id) => {
    const track = get().tracks.find((t) => t.id === id);
    if (!track) return;
    const liked = track.liked ? 0 : 1;
    get().updateTrack(id, { liked });
    get().showToast(liked ? 'Added to favorites' : 'Removed from favorites');
  },

  recordPlay: (id) => {
    const track = get().tracks.find((t) => t.id === id);
    if (!track) return;
    get().updateTrack(id, {
      play_count: (track.play_count || 0) + 1,
      last_played_at: Date.now(),
    });
  },

  createPlaylist: (name, source = 'local', externalId = '', trackIds = []) => {
    const playlist = {
      id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name: name || 'New playlist',
      source,
      external_id: externalId,
      track_ids: trackIds,
      synced_at: source === 'local' ? 0 : Date.now(),
      position: get().playlists.length,
    };
    savePlaylist(playlist);
    get().reload();
    return playlist;
  },

  renamePlaylist: (id, name) => {
    const p = get().playlists.find((x) => x.id === id);
    if (!p) return;
    savePlaylist({ ...p, name, synced_at: p.source === 'local' ? 0 : p.synced_at });
    get().reload();
  },

  deletePlaylist: (id, onUndo) => {
    const p = get().playlists.find((x) => x.id === id);
    if (!p) return;
    deletePlaylist(id);
    get().reload();
    get().showToast(`Deleted ${p.name}`, onUndo);
  },

  setPlaylistTracks: (id, trackIds, syncedAt) => {
    const p = get().playlists.find((x) => x.id === id);
    if (!p) return;
    savePlaylist({ ...p, track_ids: trackIds, synced_at: syncedAt ?? Date.now() });
    get().reload();
  },

  addToPlaylist: (playlistId, trackId) => {
    const p = get().playlists.find((x) => x.id === playlistId);
    if (!p) return;
    if (p.track_ids.includes(trackId)) {
      get().showToast('Already in playlist');
      return;
    }
    savePlaylist({ ...p, track_ids: [...p.track_ids, trackId] });
    get().reload();
    get().showToast(`Added to ${p.name}`);
  },

  removeFromPlaylist: (playlistId, trackId, onUndo) => {
    const p = get().playlists.find((x) => x.id === playlistId);
    if (!p) return;
    savePlaylist({ ...p, track_ids: p.track_ids.filter((tid) => tid !== trackId) });
    get().reload();
    get().showToast('Removed from playlist', onUndo);
  },

  reorderPlaylist: (playlistId, from, to) => {
    const p = get().playlists.find((x) => x.id === playlistId);
    if (!p) return;
    const ids = [...p.track_ids];
    if (from < 0 || to < 0 || from >= ids.length || to >= ids.length) return;
    const [item] = ids.splice(from, 1);
    ids.splice(to, 0, item);
    savePlaylist({ ...p, track_ids: ids });
    get().reload();
  },

  reorderPlaylists: (from, to) => {
    const list = [...get().playlists];
    if (from < 0 || to < 0 || from >= list.length || to >= list.length) return;
    const [item] = list.splice(from, 1);
    list.splice(to, 0, item);
    list.forEach((p, i) => savePlaylist({ ...p, position: i }));
    get().reload();
  },

  upsertJob: (job) => {
    saveJob(job);
    get().reload();
  },

  clearJobs: () => {
    clearFinishedJobs();
    get().reload();
  },

  setLibraryTab: (tab) => set({ libraryTab: tab }),
  setSort: (sortBy, sortDir) => set({ sortBy, sortDir }),
  setViewMode: (viewMode) => set({ viewMode }),
  setSpotify: (patch) => set((s) => ({ spotify: { ...s.spotify, ...patch } })),
  setSyncProgress: (syncProgress) => set({ syncProgress }),

  showToast: (message, undo = null) => {
    const id = Date.now();
    set({ toast: { id, message, undo }, undo });
    setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null, undo: null });
    }, undo ? 5000 : 2200);
  },

  clearToast: () => set({ toast: null, undo: null }),
}));

function parsePlaylist(row) {
  let track_ids = [];
  try {
    track_ids = JSON.parse(row.track_ids || '[]');
  } catch {
    track_ids = [];
  }
  return { ...row, track_ids };
}
