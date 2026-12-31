import { open } from '@op-engineering/op-sqlite';

let instance = null;

function makeFallbackDB() {
  const noop = () => ({ rows: [] });
  return {
    execute: noop,
    executeAsync: async () => ({ rows: [] }),
    transaction: (fn) => fn({ execute: noop }),
    close: noop,
  };
}

export function getDB() {
  if (instance) return instance;
  try {
    instance = open({ name: 'reel.sqlite' });
    instance.execute(`
      CREATE TABLE IF NOT EXISTS tracks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        artist TEXT,
        album TEXT,
        genre TEXT,
        duration_ms INTEGER DEFAULT 0,
        format TEXT,
        sample_rate INTEGER DEFAULT 0,
        bit_depth INTEGER DEFAULT 0,
        bitrate INTEGER DEFAULT 0,
        path TEXT,
        cover_path TEXT,
        hash TEXT,
        size_bytes INTEGER DEFAULT 0,
        source TEXT DEFAULT 'local',
        external_id TEXT,
        added_at INTEGER,
        play_count INTEGER DEFAULT 0,
        last_played_at INTEGER DEFAULT 0,
        liked INTEGER DEFAULT 0,
        missing INTEGER DEFAULT 0,
        encrypted INTEGER DEFAULT 0,
        download_url TEXT,
        license TEXT,
        cover_url TEXT
      );
    `);
    ['encrypted INTEGER DEFAULT 0', 'download_url TEXT', 'license TEXT', 'cover_url TEXT'].forEach((col) => {
      try { instance.execute(`ALTER TABLE tracks ADD COLUMN ${col}`); } catch {}
    });
    instance.execute(`
      CREATE TABLE IF NOT EXISTS playlists (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        source TEXT DEFAULT 'local',
        external_id TEXT,
        track_ids TEXT DEFAULT '[]',
        synced_at INTEGER DEFAULT 0,
        position INTEGER DEFAULT 0
      );
    `);
    instance.execute(`
      CREATE TABLE IF NOT EXISTS download_jobs (
        id TEXT PRIMARY KEY,
        source TEXT,
        track_id TEXT,
        uri TEXT,
        status TEXT,
        progress REAL DEFAULT 0,
        bytes INTEGER DEFAULT 0,
        error TEXT,
        created_at INTEGER
      );
    `);
    instance.execute(`
      CREATE TABLE IF NOT EXISTS sync_state (
        provider TEXT PRIMARY KEY,
        last_sync INTEGER,
        cursor TEXT
      );
    `);
    instance.execute(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT
      );
    `);
    instance.execute(`CREATE INDEX IF NOT EXISTS idx_tracks_hash ON tracks(hash);`);
    instance.execute(`CREATE INDEX IF NOT EXISTS idx_tracks_path ON tracks(path);`);
  } catch {
    instance = makeFallbackDB();
  }
  return instance;
}

export function rowsOf(result) {
  if (!result) return [];
  if (Array.isArray(result.rows)) return result.rows;
  if (Array.isArray(result.rows?._array)) return result.rows._array;
  if (Array.isArray(result)) return result;
  return [];
}

export function queryAll(sql, args = []) {
  return rowsOf(getDB().execute(sql, args));
}

export function queryOne(sql, args = []) {
  return queryAll(sql, args)[0] || null;
}

export function exec(sql, args = []) {
  return getDB().execute(sql, args);
}

export function getTracks() {
  return queryAll('SELECT * FROM tracks ORDER BY added_at DESC');
}

export function upsertTrack(track) {
  const fields = [
    'id', 'title', 'artist', 'album', 'genre', 'duration_ms', 'format',
    'sample_rate', 'bit_depth', 'bitrate', 'path', 'cover_path', 'hash',
    'size_bytes', 'source', 'external_id', 'added_at', 'play_count',
    'last_played_at', 'liked', 'missing', 'encrypted', 'download_url', 'license', 'cover_url',
  ];
  const values = fields.map((f) => (track[f] == null ? (['duration_ms','sample_rate','bit_depth','bitrate','size_bytes','play_count','last_played_at','encrypted'].includes(f) ? 0 : '') : track[f]));
  const placeholders = fields.map(() => '?').join(',');
  const updates = fields.filter((f) => f !== 'id').map((f) => `${f}=excluded.${f}`).join(',');
  exec(`INSERT INTO tracks (${fields.join(',')}) VALUES (${placeholders}) ON CONFLICT(id) DO UPDATE SET ${updates}`, values);
}

export function upsertTracks(tracks) {
  const db = getDB();
  db.transaction((tx) => {
    const fields = [
      'id', 'title', 'artist', 'album', 'genre', 'duration_ms', 'format',
      'sample_rate', 'bit_depth', 'bitrate', 'path', 'cover_path', 'hash',
      'size_bytes', 'source', 'external_id', 'added_at', 'play_count',
      'last_played_at', 'liked', 'missing', 'encrypted', 'download_url', 'license', 'cover_url',
    ];
    const placeholders = fields.map(() => '?').join(',');
    const updates = fields.filter((f) => f !== 'id').map((f) => `${f}=excluded.${f}`).join(',');
    const sql = `INSERT INTO tracks (${fields.join(',')}) VALUES (${placeholders}) ON CONFLICT(id) DO UPDATE SET ${updates}`;
    for (const track of tracks) {
      const values = fields.map((f) => (track[f] == null ? (['duration_ms','sample_rate','bit_depth','bitrate','size_bytes','play_count','last_played_at','encrypted'].includes(f) ? 0 : '') : track[f]));
      tx.execute(sql, values);
    }
  });
}

export function deleteTrack(id) {
  exec('DELETE FROM tracks WHERE id = ?', [id]);
}

export function deleteTracks(ids) {
  const set = new Set(ids);
  if (!set.size) return;
  getDB().transaction((tx) => {
    ids.forEach((id) => tx.execute('DELETE FROM tracks WHERE id = ?', [id]));
  });
  getPlaylists().forEach((p) => {
    let parsed = [];
    try { parsed = JSON.parse(p.track_ids || '[]'); } catch {}
    const next = parsed.filter((id) => !set.has(id));
    if (next.length !== parsed.length) savePlaylist({ ...p, track_ids: next });
  });
}

export function getPlaylists() {
  return queryAll('SELECT * FROM playlists ORDER BY position ASC, name ASC');
}

export function savePlaylist(playlist) {
  const p = {
    id: playlist.id,
    name: playlist.name || 'Untitled',
    source: playlist.source || 'local',
    external_id: playlist.external_id || '',
    track_ids: JSON.stringify(playlist.track_ids || []),
    synced_at: playlist.synced_at || 0,
    position: playlist.position || 0,
  };
  exec(`INSERT INTO playlists (id,name,source,external_id,track_ids,synced_at,position)
    VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    name=excluded.name, source=excluded.source, external_id=excluded.external_id,
    track_ids=excluded.track_ids, synced_at=excluded.synced_at, position=excluded.position`,
    [p.id, p.name, p.source, p.external_id, p.track_ids, p.synced_at, p.position]);
}

export function deletePlaylist(id) {
  exec('DELETE FROM playlists WHERE id = ?', [id]);
}

export function getJobs() {
  return queryAll('SELECT * FROM download_jobs ORDER BY created_at DESC');
}

export function saveJob(job) {
  exec(`INSERT INTO download_jobs (id,source,track_id,uri,status,progress,bytes,error,created_at)
    VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    status=excluded.status, progress=excluded.progress, bytes=excluded.bytes, error=excluded.error`,
    [job.id, job.source || '', job.track_id || '', job.uri || '', job.status || 'queued',
      job.progress || 0, job.bytes || 0, job.error || '', job.created_at || Date.now()]);
}

export function clearFinishedJobs() {
  exec("DELETE FROM download_jobs WHERE status IN ('done','cancelled','error')");
}

export function getSyncState(provider) {
  return queryOne('SELECT * FROM sync_state WHERE provider = ?', [provider]);
}

export function setSyncState(provider, last_sync, cursor = '') {
  exec(`INSERT INTO sync_state (provider,last_sync,cursor) VALUES (?,?,?)
    ON CONFLICT(provider) DO UPDATE SET last_sync=excluded.last_sync, cursor=excluded.cursor`,
    [provider, last_sync, cursor]);
}

export function getSetting(key, fallback = null) {
  const row = queryOne('SELECT value FROM settings WHERE key = ?', [key]);
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  exec(`INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
    [key, String(value)]);
}
