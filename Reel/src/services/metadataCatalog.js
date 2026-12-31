import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { searchYouTubeMusic, searchYouTubeMusicCatalog, searchYouTube, browseYouTubeArtist } from './youtubeInnertube.js';
import { findBestFullTrack } from './onlineCatalog.js';
import { normText, artistMatchesQuery, rankResults, cleanTitleForDedupe } from './musicRanking.js';
import { rankLearned } from './learningRanker.js';

const ITUNES = 'https://itunes.apple.com/';
const RSS = 'https://rss.applemarketingtools.com/api/v2/us/music/most-played/';

export async function getPublicJson(url, { signal, timeout = 10000 } = {}) {
  if (signal?.aborted) throw new Error('Aborted');
  if (Capacitor?.isNativePlatform?.() && CapacitorHttp?.get) {
    const res = await CapacitorHttp.get({
      url,
      responseType: 'json',
      connectTimeout: timeout,
      readTimeout: timeout + 3000,
    });
    if (signal?.aborted) throw new Error('Aborted');
    if (res.status < 200 || res.status >= 300) throw new Error('Request failed (' + res.status + ')');
    return typeof res.data === 'string' ? JSON.parse(res.data) : (res.data || {});
  }
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error('Request failed (' + res.status + ')');
  return await res.json();
}

function capOf(v, fallback = 30) {
  return Math.max(1, Math.min(Number(v) || fallback, 100));
}

function art600(url) {
  return String(url || '').replace('100x100bb', '600x600bb');
}

function itunesSearch(term, entity, limit) {
  return ITUNES + 'search?term=' + encodeURIComponent(term) + '&media=music&entity=' + encodeURIComponent(entity) + '&limit=' + limit;
}

function itunesLookup(id, entity = 'song', limit = 200) {
  return ITUNES + 'lookup?id=' + encodeURIComponent(id) + '&entity=' + encodeURIComponent(entity) + '&limit=' + limit;
}

function mapItunesArtist(x) {
  return {
    kind: 'artist',
    id: 'ita:' + String(x.artistId || x.artistName),
    name: String(x.artistName || ''),
    title: String(x.artistName || ''),
    genre: String(x.primaryGenreName || ''),
    subtitle: String(x.primaryGenreName || 'Artist'),
    coverUrl: '',
    source: 'Apple Music',
  };
}

function mapItunesAlbum(x) {
  return {
    kind: 'album',
    id: 'ital:' + String(x.collectionId || x.collectionName),
    collectionId: String(x.collectionId || ''),
    title: String(x.collectionName || 'Untitled album'),
    name: String(x.collectionName || 'Untitled album'),
    artist: String(x.artistName || 'Unknown artist'),
    year: String(String(x.releaseDate || '').slice(0, 4) || ''),
    trackCount: Number(x.trackCount) || 0,
    genre: String(x.primaryGenreName || ''),
    subtitle: [x.artistName, String(x.releaseDate || '').slice(0, 4)].filter(Boolean).join(' • '),
    coverUrl: art600(x.artworkUrl100),
    source: 'Apple Music',
  };
}

function mapItunesTrack(x, coverOverride = '') {
  const previewUrl = String(x.previewUrl || '');
  const coverUrl = coverOverride || art600(x.artworkUrl100);
  return {
    id: 'it:' + String(x.trackId || ''),
    title: String(x.trackName || 'Untitled'),
    artist: String(x.artistName || 'Unknown artist'),
    album: String(x.collectionName || ''),
    duration_ms: Math.round(Number(x.trackTimeMillis) || 0),
    downloadUrl: previewUrl,
    previewUrl,
    coverUrl,
    source: 'Apple Music',
    license: '30s preview',
    externalId: String(x.trackId || ''),
    size_bytes: 0,
    isPreview: true,
    fullTrack: false,
    trackNumber: Number(x.trackNumber) || 0,
  };
}

function dedupeByName(list, keyFn) {
  const seen = new Set();
  return (list || []).filter((item) => {
    if (!item) return false;
    const key = keyFn(item);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function artistCover(name, signal) {
  try {
    const data = await getPublicJson(itunesSearch(name, 'album', 1), { signal, timeout: 6000 });
    return art600(data?.results?.[0]?.artworkUrl100 || '');
  } catch {
    return '';
  }
}

export async function searchArtists(query, { limit = 30, signal } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const cap = capOf(limit);
  const [yt, it] = await Promise.allSettled([
    searchYouTubeMusicCatalog(q, { type: 'artists', limit: cap, signal }),
    getPublicJson(itunesSearch(q, 'musicArtist', cap), { signal, timeout: 8000 }).then((d) => d.results || []),
  ]);
  const items = dedupeByName(
    [...(yt.status === 'fulfilled' ? yt.value : []), ...(it.status === 'fulfilled' ? it.value.map(mapItunesArtist) : [])],
    (x) => normText(x.name),
  ).slice(0, cap);
  await Promise.all(items.filter((x) => !x.coverUrl).slice(0, 6).map(async (x) => {
    x.coverUrl = await artistCover(x.name, signal);
  }));
  return items;
}

export async function searchAlbums(query, { limit = 30, signal } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const cap = capOf(limit);
  const [yt, it] = await Promise.allSettled([
    searchYouTubeMusicCatalog(q, { type: 'albums', limit: cap, signal }),
    getPublicJson(itunesSearch(q, 'album', cap), { signal, timeout: 8000 }).then((d) => d.results || []),
  ]);
  return dedupeByName(
    [...(it.status === 'fulfilled' ? it.value.map(mapItunesAlbum) : []), ...(yt.status === 'fulfilled' ? yt.value : [])],
    (x) => normText(x.title) + '|' + normText(x.artist),
  ).slice(0, cap);
}

export async function getArtistAlbums(artist, { limit = 50, signal } = {}) {
  const q = typeof artist === 'string' ? artist.trim() : String(artist?.name || '').trim();
  if (!q) return [];
  const cap = capOf(limit, 50);
  const rawId = typeof artist === 'object' ? String(artist.id || artist.browseId || '') : '';
  const artistId = rawId.startsWith('ita:') ? rawId.slice(4) : '';
  const browseId = rawId.startsWith('ytb:') ? rawId.slice(4)
    : (typeof artist === 'object' ? String(artist.browseId || (rawId.startsWith('UC') ? rawId : '')) : '');
  const [it, yt, browse] = await Promise.allSettled([
    artistId
      ? getPublicJson(itunesLookup(artistId, 'album', Math.min(200, Math.max(cap, 50))), { signal, timeout: 10000 })
        .then((d) => (d.results || []).filter((x) => String(x.wrapperType) === 'collection'))
      : getPublicJson(itunesSearch(q, 'album', Math.min(200, Math.max(cap, 50))), { signal, timeout: 10000 })
        .then((d) => (d.results || []).filter((x) => String(x.wrapperType) === 'collection' && artistMatchesQuery(x.artistName, q))),
    searchYouTubeMusicCatalog(q, { type: 'albums', limit: cap, signal }),
    browseId ? browseYouTubeArtist(browseId, { limit: cap }).then((p) => p.albums || []) : Promise.resolve([]),
  ]);
  const list = [
    ...(it.status === 'fulfilled' ? it.value.map(mapItunesAlbum) : []),
    ...(browse.status === 'fulfilled' ? browse.value : []),
    ...(yt.status === 'fulfilled' ? yt.value : []),
  ];
  return dedupeByName(list, (x) => normText(x.title) + '|' + normText(x.artist)).slice(0, cap);
}

export async function getArtistTopTracks(artist, { limit = 30, signal } = {}) {
  const q = typeof artist === 'string' ? artist.trim() : String(artist?.name || '').trim();
  if (!q) return [];
  const cap = capOf(limit);
  const coverUrl = typeof artist === 'object' ? (artist.coverUrl || '') : '';
  const [yt, ytv, it] = await Promise.allSettled([
    searchYouTubeMusic(q, { limit: cap, signal }),
    searchYouTube(q, { limit: cap, signal }),
    getPublicJson(itunesSearch(q, 'song', cap), { signal, timeout: 8000 }).then((d) => d.results || []),
  ]);
  const ytList = [
    ...(yt.status === 'fulfilled' ? yt.value : []),
    ...(ytv.status === 'fulfilled' ? ytv.value : []),
  ].map((x) => {
    const a = String(x.artist || '').trim();
    const t = String(x.title || '').trim();
    const prefix = a && t.toLowerCase().startsWith(a.toLowerCase() + ' - ') ? t.slice(a.length + 3).trim() : '';
    return prefix ? { ...x, title: prefix } : x;
  });
  const exactArtist = ytList.filter((x) => artistMatchesQuery(x.artist, q));
  const base = exactArtist.length >= 3 ? exactArtist : ytList;
  const itList = (it.status === 'fulfilled' ? it.value : []).map((x) => mapItunesTrack(x, coverUrl));
  const merged = dedupeByName([...base, ...itList], (x) => cleanTitleForDedupe(x) + '|' + normText(x.artist))
    .map((x) => ({ ...x, coverUrl: x.coverUrl || coverUrl }));
  return rankLearned(merged, q).slice(0, cap);
}

export async function getAlbumTracks(album, { limit = 100, signal } = {}) {
  if (!album) return [];
  const cap = capOf(limit);
  let id = String(album.collectionId || '');
  if (!id) {
    const q = [album.title, album.artist].filter(Boolean).join(' ');
    const data = await getPublicJson(itunesSearch(q, 'album', 10), { signal, timeout: 8000 });
    const match = (data.results || []).find((x) =>
      normText(x.collectionName) === normText(album.title)
      && (!album.artist || normText(x.artistName).includes(normText(album.artist)) || normText(album.artist).includes(normText(x.artistName))),
    ) || (data.results || [])[0];
    id = String(match?.collectionId || '');
  }
  if (!id) return getArtistTopTracks([album.title, album.artist].filter(Boolean).join(' '), { limit: cap, signal });
  const data = await getPublicJson(itunesLookup(id, 'song', cap), { signal, timeout: 10000 });
  const cover = String(album.coverUrl || art600(data?.results?.[0]?.artworkUrl100 || ''));
  const tracks = (data.results || [])
    .filter((x) => String(x.wrapperType) === 'track')
    .map((x) => mapItunesTrack(x, cover))
    .sort((a, b) => a.trackNumber - b.trackNumber);
  return tracks.slice(0, cap);
}

export async function getTopCharts({ limit = 25, signal } = {}) {
  const cap = Math.min(100, capOf(limit, 25));
  try {
    const data = await getPublicJson(RSS + cap + '/songs.json', { signal, timeout: 10000 });
    const rows = Array.isArray(data?.feed?.results) ? data.feed.results : [];
    return rows.map((x, i) => ({
      id: 'chart:' + String(x.id || i),
      title: String(x.name || 'Untitled'),
      artist: String(x.artistName || 'Unknown artist'),
      album: '',
      duration_ms: 0,
      coverUrl: art600(x.artworkUrl100),
      previewUrl: '',
      downloadUrl: '',
      source: 'Top charts',
      resolveQuery: `${x.artistName || ''} ${x.name || ''}`.trim(),
      resultRank: i + 1,
      fullTrack: true,
      isPreview: false,
    })).filter((x) => x.resolveQuery);
  } catch {
    const data = await getPublicJson(itunesSearch('top hits', 'song', cap), { signal, timeout: 10000 });
    return (data.results || []).map((x, i) => ({ ...mapItunesTrack(x), resultRank: i + 1 }));
  }
}

function cleanGenre(genre) {
  return String(genre || '').split('/')[0].replace(/\s+music$/i, '').trim();
}

export async function resolveArtistGenre(artist, signal) {
  const direct = cleanGenre(typeof artist === 'object' ? (artist.genre || artist.subtitle) : '');
  if (direct && direct.toLowerCase() !== 'artist') return direct;
  const q = typeof artist === 'string' ? artist.trim() : String(artist?.name || '').trim();
  if (!q) return '';
  try {
    const data = await getPublicJson(itunesSearch(q, 'musicArtist', 5), { signal, timeout: 7000 });
    const rows = data?.results || [];
    const match = rows.find((x) => artistMatchesQuery(x.artistName, q)) || rows[0];
    return cleanGenre(match?.primaryGenreName);
  } catch {
    return '';
  }
}

async function artistBrowseIdFor(artist, signal) {
  if (typeof artist === 'object' && artist?.browseId) return String(artist.browseId);
  const q = typeof artist === 'string' ? artist.trim() : String(artist?.name || '').trim();
  if (!q) return '';
  try {
    const rows = await searchYouTubeMusic(q, { limit: 10, signal });
    const exact = rows.find((x) => artistMatchesQuery(x.artist, q) && x.artistBrowseId);
    if (exact?.artistBrowseId) return String(exact.artistBrowseId);
  } catch {
  }
  try {
    const catalog = await searchYouTubeMusicCatalog(q, { type: 'artists', limit: 10, signal });
    const exact = catalog.find((x) => normText(x.name) === normText(q) || normText(x.title) === normText(q))
      || catalog.find((x) => artistMatchesQuery(x.name || x.title, q));
    const id = String(exact?.id || '');
    return id.startsWith('UC') ? id : '';
  } catch {
    return '';
  }
}

export async function getSimilarArtists(artist, { limit = 12, signal } = {}) {
  const q = typeof artist === 'string' ? artist.trim() : String(artist?.name || '').trim();
  if (!q) return [];
  const cap = capOf(limit, 12);
  const browseId = await artistBrowseIdFor(artist, signal);
  if (browseId) {
    try {
      const page = await browseYouTubeArtist(browseId, { limit: cap });
      const list = (page.similarArtists || []).filter((x) => x && (x.name || x.title) && !artistMatchesQuery(x.name || x.title, q));
      if (list.length) return list.slice(0, cap);
    } catch {
    }
  }
  const genre = await resolveArtistGenre(artist, signal);
  const terms = Array.from(new Set([genre, genre && `${genre} artists`, `${q} similar`].filter(Boolean))).slice(0, 2);
  const [itunes, yt] = await Promise.allSettled([
    Promise.all(terms.map((t) => getPublicJson(itunesSearch(t, 'musicArtist', 30), { signal, timeout: 8000 }).then((d) => d.results || []))),
    searchYouTubeMusicCatalog(genre || `${q} similar`, { type: 'artists', limit: cap, signal }),
  ]);
  const rows = (itunes.status === 'fulfilled' ? itunes.value.flat() : []).map(mapItunesArtist);
  const ytRows = yt.status === 'fulfilled' ? yt.value : [];
  const list = dedupeByName(
    [...rows, ...ytRows].filter((x) => x && (x.name || x.title) && !artistMatchesQuery(x.name || x.title, q)),
    (x) => normText(x.name || x.title),
  );
  return list.slice(0, cap);
}

export async function getSimilarSongs(artist, { limit = 20, signal } = {}) {
  const q = typeof artist === 'string' ? artist.trim() : String(artist?.name || '').trim();
  if (!q) return [];
  const cap = capOf(limit, 20);
  const browseId = await artistBrowseIdFor(artist, signal);
  if (browseId) {
    try {
      const page = await browseYouTubeArtist(browseId, { limit: cap });
      const list = dedupeByName(
        (page.similarSongs || []).filter((x) => x && x.title && x.artist && !artistMatchesQuery(x.artist, q)),
        (x) => cleanTitleForDedupe(x) + '|' + normText(x.artist),
      );
      if (list.length) return rankLearned(list, q).slice(0, cap);
    } catch {
    }
  }
  const genre = await resolveArtistGenre(artist, signal);
  const term = genre || `${q} similar`;
  const [itunes, yt] = await Promise.allSettled([
    getPublicJson(itunesSearch(term, 'song', 30), { signal, timeout: 8000 }).then((d) => d.results || []),
    searchYouTubeMusic(term, { limit: cap, signal }),
  ]);
  const itunesRows = (itunes.status === 'fulfilled' ? itunes.value : []).map((x) => ({
    id: 'sim:' + String(x.trackId || x.trackName),
    title: String(x.trackName || ''),
    artist: String(x.artistName || ''),
    album: String(x.collectionName || ''),
    coverUrl: art600(x.artworkUrl100),
    duration_ms: 0,
    downloadUrl: '',
    previewUrl: '',
    resolveQuery: `${x.artistName || ''} ${x.trackName || ''}`.trim(),
    source: 'Similar songs',
    fullTrack: true,
    isPreview: false,
  }));
  const ytRows = yt.status === 'fulfilled' ? yt.value : [];
  const list = dedupeByName(
    [...ytRows, ...itunesRows].filter((x) => x && x.title && x.artist && !artistMatchesQuery(x.artist, q)),
    (x) => cleanTitleForDedupe(x) + '|' + normText(x.artist),
  );
  return rankLearned(list, term).slice(0, cap);
}

export function expandMetadataTrack(item) {
  if (!item) return Promise.resolve(null);
  if (item.needsResolve || item.videoId) return findBestFullTrack(`${item.artist || ''} ${item.title || ''}`.trim());
  if (item.resolveQuery) return findBestFullTrack(item.resolveQuery);
  return Promise.resolve(item);
}
