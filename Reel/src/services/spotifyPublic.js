const TIMEOUT_MS = 15000;
const DEFAULT_MAX_TRACKS = 5000;
const MAX_ARTIST_TRACKS = 100;
const EMBED_PAGE_SIZE = 100;
const ID_RE = '[A-Za-z0-9]{22}';

export function parseSpotifyUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const web = raw.match(new RegExp(`^https?:\\/\\/(?:open\\.)?spotify\\.com\\/(track|album|playlist|artist)\\/(${ID_RE})(?:[/?#]|$)`, 'i'));
  if (web) return { type: web[1].toLowerCase(), id: web[2] };
  const uri = raw.match(new RegExp(`^spotify:(track|album|playlist|artist):(${ID_RE})$`, 'i'));
  if (uri) return { type: uri[1].toLowerCase(), id: uri[2] };
  return null;
}

function mergeSignal(signal, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Timeout')), ms);
  const onAbort = () => controller.abort(signal?.reason || new Error('Aborted'));
  if (signal) {
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup() {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    },
  };
}

function extractNextData(html) {
  const match = String(html || '').match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match) throw new Error('Spotify embed data not found');
  try {
    return JSON.parse(match[1]);
  } catch {
    throw new Error('Invalid Spotify embed data');
  }
}

function firstArray(...candidates) {
  for (const value of candidates) {
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object') {
      if (Array.isArray(value.items)) return value.items;
      if (Array.isArray(value.tracks)) return value.tracks;
    }
  }
  return null;
}

function findEntity(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 12) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findEntity(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof node.name === 'string' && firstArray(node.trackList, node.tracks, node.items)) return node;
  for (const key of Object.keys(node)) {
    const found = findEntity(node[key], depth + 1);
    if (found) return found;
  }
  return null;
}

function artistNames(artists) {
  if (Array.isArray(artists)) {
    return artists.map((a) => (typeof a === 'string' ? a : a?.name || '')).filter(Boolean).join(', ');
  }
  return typeof artists === 'string' ? artists : '';
}

function imageUrl(node) {
  return String(
    node?.image_url ||
    node?.coverUrl ||
    node?.album?.images?.[0]?.url ||
    node?.images?.[0]?.url ||
    node?.coverArt?.sources?.[0]?.url ||
    '',
  );
}

function normalizeTrack(node, fallbackCover = '') {
  if (!node || typeof node !== 'object') return null;
  const rawUri = String(node.uri || node.id || '');
  const externalId = rawUri.includes(':') ? rawUri.split(':').pop() : rawUri;
  const title = String(node.title || node.name || 'Untitled');
  const artist = artistNames(node.artists) || String(node.subtitle || node.artist || '');
  const album = typeof node.album === 'string' ? node.album : String(node.album?.name || '');
  const duration = Math.round(Number(node.duration_ms ?? node.durationMs) || 0);
  const previewUrl = String(node.preview_url || node.previewUrl || '');
  const coverUrl = imageUrl(node) || fallbackCover;
  if (!externalId && title === 'Untitled' && !previewUrl) return null;
  return {
    id: externalId ? `sp:${externalId}` : `sp:${title}::${artist}`,
    title,
    artist: artist || 'Unknown artist',
    album,
    duration_ms: duration,
    previewUrl,
    coverUrl,
    externalId,
    source: 'Spotify preview',
  };
}

function trackListInfo(entity) {
  const list = entity?.trackList && typeof entity.trackList === 'object' ? entity.trackList : null;
  return {
    total: Number(list?.totalCount ?? entity?.tracks?.total ?? entity?.trackCount ?? 0) || 0,
    uri: String(list?.uri || ''),
  };
}

function getEntityTracks(type, entity) {
  if (!entity || typeof entity !== 'object') return [];
  if (type === 'track') {
    const t = entity.track || entity;
    return t && typeof t === 'object' && (t.name || t.title || t.uri) ? [t] : [];
  }
  if (type === 'artist') {
    return firstArray(
      entity.topTracks,
      entity.popularTracks,
      entity.trackList,
      entity.tracks,
      entity.items,
      entity.artist?.topTracks,
    ) || [];
  }
  return firstArray(
    entity.trackList,
    entity.album?.tracks?.items,
    entity.playlist?.trackList,
    entity.playlist?.tracks?.items,
    entity.tracks,
    entity.items,
  ) || [];
}

function parseEmbed(html, type, id, limit) {
  const nextData = extractNextData(html);
  const pageProps = nextData?.props?.pageProps;
  const entity = pageProps?.state?.data?.entity || findEntity(pageProps);
  if (!entity || typeof entity !== 'object') throw new Error('Spotify embed content not found');

  let primary = entity.track || entity;
  if (type !== 'track') {
    primary = entity.album || entity.playlist || entity.artist || entity;
    if (!firstArray(entity.trackList, entity.tracks, entity.items, entity.album?.tracks?.items, entity.playlist?.trackList)) {
      const found = findEntity(pageProps);
      if (found) primary = found.album || found.playlist || found.artist || found;
    }
  }

  const primaryTracks = getEntityTracks(type, primary);
  const rawTracks = primaryTracks.length ? primaryTracks : getEntityTracks(type, entity);
  const hardCap = type === 'artist' ? MAX_ARTIST_TRACKS : DEFAULT_MAX_TRACKS;
  const cap = Math.min(Math.max(1, Math.floor(Number(limit) || DEFAULT_MAX_TRACKS)), hardCap);
  const coverUrl = String(
    primary?.coverArt?.sources?.[0]?.url ||
    primary?.image_url ||
    primary?.coverUrl ||
    primary?.album?.images?.[0]?.url ||
    primary?.images?.[0]?.url ||
    primary?.trackList?.images?.[0]?.url ||
    rawTracks.map((t) => imageUrl(t)).find(Boolean) ||
    '',
  );
  const title = String(primary?.name || primary?.title || primary?.trackList?.title || primary?.album?.name || primary?.playlist?.name || 'Spotify');
  const subtitle = String(
    primary?.subtitle ||
    artistNames(primary?.artists) ||
    (type === 'track' ? primary?.album?.name || '' : '') ||
    primary?.owner?.display_name ||
    '',
  );
  const listInfo = trackListInfo(primary);

  return {
    type,
    id,
    title,
    subtitle,
    coverUrl,
    trackListUri: listInfo.uri,
    trackTotal: listInfo.total || rawTracks.length,
    tracks: rawTracks.slice(0, cap).map((node) => normalizeTrack(node, coverUrl)).filter(Boolean),
    truncated: rawTracks.length > cap,
  };
}

function uniqTrackKey(track) {
  return String(track?.externalId || track?.id || `${track?.title || ''}::${track?.artist || ''}`).toLowerCase();
}

async function fetchEmbedHtml(url, signal) {
  const merged = mergeSignal(signal, TIMEOUT_MS);
  try {
    const resp = await fetch(url, { signal: merged.signal, headers: { Accept: 'text/html' } });
    if (!resp.ok) throw new Error(`Spotify embed request failed (${resp.status})`);
    return await resp.text();
  } finally {
    merged.cleanup();
  }
}

async function fetchMoreEmbedTracks(type, id, { offset = 0, limit = EMBED_PAGE_SIZE, signal } = {}) {
  // Public embed pagination endpoint observed on open.spotify.com/embed pages.
  const url = `https://open.spotify.com/embed/tracklist-entity/${encodeURIComponent(type)}/${encodeURIComponent(id)}?offset=${Math.max(0, Math.floor(offset))}&limit=${Math.max(1, Math.floor(limit))}`;
  const html = await fetchEmbedHtml(url, signal);
  const nextData = extractNextData(html);
  const entity = nextData?.props?.pageProps?.state?.data?.entity || findEntity(nextData?.props?.pageProps);
  const raw = getEntityTracks(type, entity || {});
  return {
    tracks: raw.map((node) => normalizeTrack(node, '')).filter(Boolean),
    total: Number(trackListInfo(entity || {}).total || 0) || 0,
  };
}

export async function fetchSpotifyEmbed(parsed, { limit = DEFAULT_MAX_TRACKS, signal, onProgress } = {}) {
  if (!parsed || !parsed.type || !parsed.id) throw new Error('Invalid Spotify URL');
  const { type, id } = parsed;
  try {
    const html = await fetchEmbedHtml(`https://open.spotify.com/embed/${type}/${id}`, signal);
    const parsedEmbed = parseEmbed(html, type, id, limit);
    const cap = Math.min(Math.max(1, Math.floor(Number(limit) || DEFAULT_MAX_TRACKS)), type === 'artist' ? MAX_ARTIST_TRACKS : DEFAULT_MAX_TRACKS);
    const tracks = [...parsedEmbed.tracks];
    const seen = new Set(tracks.map(uniqTrackKey));
    const reportedTotal = parsedEmbed.trackTotal || tracks.length;
    let pages = 1;

    onProgress?.({ stage: 'fetch', count: tracks.length, total: reportedTotal, page: pages });

    const canPaginate = type !== 'track';
    while (canPaginate && tracks.length < cap && tracks.length < reportedTotal) {
      const offset = tracks.length;
      let more = null;
      try {
        more = await fetchMoreEmbedTracks(type, id, { offset, limit: Math.min(EMBED_PAGE_SIZE, cap - tracks.length), signal });
      } catch {
        break;
      }
      const batch = (more?.tracks || []).filter((t) => {
        const k = uniqTrackKey(t);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      if (!batch.length) break;
      tracks.push(...batch);
      pages += 1;
      onProgress?.({ stage: 'fetch', count: tracks.length, total: more?.total || reportedTotal, page: pages });
      if ((more?.tracks || []).length < 1) break;
    }

    return {
      ...parsedEmbed,
      tracks: tracks.slice(0, cap),
      truncated: tracks.length >= cap && ((reportedTotal || tracks.length) > cap),
      total: reportedTotal || tracks.length,
      pages,
    };
  } catch (err) {
    if (err?.name === 'AbortError') throw new Error('Spotify embed request timed out');
    if (err?.message?.startsWith('Spotify ')) throw err;
    throw new Error(`Failed to load Spotify embed: ${err?.message || err}`);
  }
}

export default { parseSpotifyUrl, fetchSpotifyEmbed };
