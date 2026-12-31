const HARD_REPLICA_TERMS = [
  'cover', 'karaoke', 'nightcore', 'sped up', 'slowed', '8d', 'reverb',
  'tribute', 'ringtone', 'instrumental', 'lofi', 'lo-fi', 'piano version',
  'mashup', 'parody', 'reaction', 'tutorial', 'replica', 'bootleg',
  'ai cover', 'lyrics', 'lyric video',
];

const SOFT_DEMOTE_TERMS = [
  'remix', 'extended mix', 'club mix', 'radio edit', 'live at', 'live in',
  'live', 'acoustic version', 'performance', 'concert', 'mix',
];

const NOISE_RE = /[\[(][^\])]*[\])]/g;
const TAG_RE = /\b(official\s*(video|audio|music\s*video|lyric\s*video)?|vevo|topic|provided\s*to\s*youtube|hd|hq|4k|remaster(?:ed)?|lyrics?|lyric\s*video|mono|stereo)\b/gi;

export function normText(v) {
  return String(v || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const GENERIC_ARTIST_WORDS = new Set(['official', 'topic', 'vevo', 'music', 'channel', 'records', 'recordings']);

function cleanSongText(v) {
  return normText(String(v || '').replace(NOISE_RE, ' ').replace(TAG_RE, ' '));
}

function artistParts(v) {
  return cleanSongText(String(v || '').replace(/\s*&\s*/g, ' ').replace(/\bfeat\.?\b|\bfeaturing\b/g, ' '))
    .split(' ')
    .filter((w) => w.length >= 2 && !GENERIC_ARTIST_WORDS.has(w));
}

export function artistMatchesQuery(artist, query) {
  const a = cleanSongText(artist);
  const q = normText(query);
  if (!a || a === 'unknown artist' || !q) return false;
  const parts = artistParts(artist);
  if (!parts.length) return false;
  if (q.includes(a) || a.includes(q)) return true;
  const qWords = new Set(q.split(' '));
  const overlap = parts.filter((w) => qWords.has(w)).length;
  return overlap / parts.length >= 0.5;
}

export function detectWantedArtist(items, query) {
  const q = normText(query);
  if (!q) return '';
  const sep = normText(String(query || '').split(/\s+[-–—]\s+/)[0]);
  if (sep && sep !== q && sep.split(' ').length <= 5) return sep;
  let best = '';
  const seen = new Set();
  (items || []).forEach((item) => {
    const a = cleanSongText(item?.artist);
    if (!a || a === 'unknown artist' || seen.has(a) || a.length < 3) return;
    seen.add(a);
    if (q === a || q.startsWith(a + ' ') || q.endsWith(' ' + a) || q.includes(' ' + a + ' ')) {
      if (a.length > best.length) best = a;
    }
  });
  return best;
}

export function cleanTitleForDedupe(item) {
  let t = cleanSongText(item?.title);
  const a = cleanSongText(item?.artist);
  if (a && a !== 'unknown artist' && t.startsWith(a + ' ')) t = t.slice(a.length).trim();
  return t;
}

export function isPreviewLike(item) {
  if (item?.isPreview === true || item?.fullTrack === false) return true;
  if (item?.source === 'YouTube' || item?.source === 'YouTube Music' || item?.videoId) return false;
  return /preview|30s/i.test(String(item?.license || '') + ' ' + String(item?.source || '') + ' ' + String(item?.genre || ''));
}

export function isShortItem(item) {
  if (item?.isShort === true) return true;
  if (/#shorts|\bshorts\b|\breel\b|\btiktok\b/i.test(String(item?.title || '') + ' ' + String(item?.source || ''))) return true;
  const d = Number(item?.duration_ms) || 0;
  return d > 0 && d < 60000;
}

export function isReplicaItem(item, query = '') {
  const q = normText(query);
  const hay = normText(String(item?.title || '') + ' ' + String(item?.artist || '') + ' ' + String(item?.album || ''));
  return HARD_REPLICA_TERMS.some((term) => hay.includes(normText(term)) && !q.includes(normText(term)));
}

function softDemote(item, query = '') {
  const q = normText(query);
  const hay = normText(String(item?.title || '') + ' ' + String(item?.artist || '') + ' ' + String(item?.album || ''));
  return SOFT_DEMOTE_TERMS.some((term) => hay.includes(normText(term)) && !q.includes(normText(term)));
}

function logViews(views) {
  const n = Number(views) || 0;
  if (n <= 0) return 0;
  return Math.min(30, Math.log10(n + 1) * 4.8);
}

export function scoreSong(item, query = '', { wantDurationMs = 0 } = {}) {
  if (!item) return -9999;
  const q = normText(query);
  const title = cleanSongText(item.title);
  const artist = cleanSongText(item.artist);
  const hay = normText(String(item.title || '') + ' ' + String(item.artist || '') + ' ' + String(item.album || ''));
  let score = 0;

  if (q) {
    if (title === q || hay === q) score += 130;
    else if (title.startsWith(q)) score += 85;
    else if (title.includes(q)) score += 70;
    else if (hay.includes(q)) score += 50;
    const qWords = q.split(' ').filter((w) => w.length > 1);
    let hit = 0;
    qWords.forEach((w) => {
      if (title.includes(w)) { score += 12; hit += 1; }
      else if (artist.includes(w)) { score += 10; hit += 1; }
      else if (hay.includes(w)) { score += 4; }
      else score -= 9;
    });
    if (qWords.length && hit === qWords.length) score += 35;
    if (artist && artist.length >= 3 && q.includes(artist)) score += 95;
    else if (artist && artist.split(' ').some((w) => w.length >= 4 && q.includes(w))) score += 25;
    const lead = q.split(' ').slice(0, 2).join(' ');
    if (lead.length >= 5 && title.startsWith(lead) && artist && !q.includes(artist)) score -= 65;
    const artistRaw = cleanSongText(item.artist);
    if (qWords.length >= 2 && artistRaw && artistRaw !== 'unknown artist' && !artistMatchesQuery(item.artist, query)) score -= 175;
    const nonArtistWords = qWords.filter((w) => !artistRaw.includes(w) && w.length > 1);
    if (nonArtistWords.length && !nonArtistWords.some((w) => title.includes(w))) score -= 90;
  }

  const isOfficial = item.isOfficial === true || /\bofficial\b|\bvevo\b/i.test(String(item.title || '') + ' ' + String(item.artist || ''));
  if (isOfficial) score += 55;
  score += logViews(item.viewCount);

  if (item.source === 'YouTube' || item.source === 'YouTube Music' || item.videoId) score += 25;
  if (item.fullTrack === true) score += 14;
  if (isPreviewLike(item)) score -= 150;
  if (isShortItem(item)) score -= 170;
  if (isReplicaItem(item, query)) score -= 140;
  if (softDemote(item, query)) score -= 55;

  const dur = Number(item.duration_ms) || 0;
  if (dur >= 90000 && dur <= 600000) score += 18;
  else if (dur > 600000) score -= 60;
  if (item.source === 'Internet Archive') score -= 25;
  else if (dur > 0 && dur < 60000) score -= 45;
  if (wantDurationMs > 0 && dur > 0) {
    const diff = Math.abs(wantDurationMs - dur);
    if (diff <= 3000) score += 32;
    else if (diff <= 10000) score += 20;
    else if (diff <= 20000) score += 8;
    else if (diff > 45000) score -= 18;
  }

  const rank = Number(item.resultRank || item.rank || 0);
  if (rank > 0 && rank <= 5) score += Math.max(0, 24 - rank * 4);
  if (item.downloadUrl || item.needsResolve || item.previewUrl) score += 5;
  return score;
}

export function rankResults(items, query, { wantDurationMs = 0, hideReplicas = true } = {}) {
  const list = [];
  const seen = new Set();
  const seenSong = new Set();
  (items || []).forEach((item) => {
    if (!item) return;
    if (hideReplicas && (isShortItem(item) || isReplicaItem(item, query))) return;
    const dl = String(item.downloadUrl || item.previewUrl || '');
    const key = String(item.videoId || item.externalId || item.id || dl).toLowerCase();
    if (key && seen.has(key)) return;
    const songKey = cleanTitleForDedupe(item) + '|' + cleanSongText(item.artist);
    if (hideReplicas && songKey !== '|' && seenSong.has(songKey)) return;
    if (key) seen.add(key);
    if (hideReplicas && songKey !== '|') seenSong.add(songKey);
    list.push(item);
  });
  let finalList = list;
  const wanted = hideReplicas ? detectWantedArtist(list, query) : '';
  if (wanted && list.filter((i) => artistMatchesQuery(i.artist, wanted)).length >= 2) {
    finalList = list.filter((i) => {
      const a = cleanSongText(i.artist);
      return !a || a === 'unknown artist' || artistMatchesQuery(i.artist, wanted);
    });
    const titleWords = normText(query).split(' ').filter((w) => w.length > 2 && !wanted.includes(w));
    if (titleWords.length) {
      const withTitle = finalList.filter((i) => titleWords.some((w) => cleanSongText(i.title).includes(w)));
      if (withTitle.length >= 1) finalList = withTitle;
    }
  }
  finalList.sort((a, b) => scoreSong(b, query, { wantDurationMs }) - scoreSong(a, query, { wantDurationMs })
    || (Number(b.duration_ms) || 0) - (Number(a.duration_ms) || 0));
  return finalList;
}

export default { normText, artistMatchesQuery, detectWantedArtist, isPreviewLike, isShortItem, isReplicaItem, scoreSong, rankResults };
