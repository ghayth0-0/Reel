import { Capacitor } from '@capacitor/core';
import { normText, artistMatchesQuery, rankResults, scoreSong } from './musicRanking.js';

const KEY = 'searchLearned';
const defaultProfile = () => ({ artists: {}, sources: {}, terms: {}, downloads: 0, plays: 0 });
let cache = defaultProfile();
let hydrated = false;

function canPersist() {
  return typeof window !== 'undefined' || typeof Capacitor?.isNativePlatform === 'function';
}

async function hydrate() {
  if (hydrated || !canPersist()) return;
  hydrated = true;
  try {
    const { getPref } = await import('../store/prefs.js');
    const saved = getPref(KEY, null);
    if (saved && typeof saved === 'object') cache = { ...defaultProfile(), ...saved };
  } catch {}
}

function persist() {
  if (!canPersist()) return;
  import('../store/prefs.js').then(({ setPref }) => setPref(KEY, cache)).catch(() => {});
}

hydrate();

function bump(map, key, amount = 1, cap = 40) {
  if (!key) return;
  const k = String(key).toLowerCase();
  map[k] = Math.min(cap, Number(map[k] || 0) + amount);
}

export function recordFeedback(item, kind = 'play') {
  try {
    cache.artists = cache.artists || {};
    cache.sources = cache.sources || {};
    cache.terms = cache.terms || {};
    const artist = normText(item?.artist || '');
    const source = normText(item?.source || '');
    const weight = kind === 'download' ? 3 : 1;
    if (artist && artist !== 'unknown artist') bump(cache.artists, artist, weight);
    if (source) bump(cache.sources, source, weight, 20);
    String(item?.title || '').toLowerCase().match(/[a-z0-9]{3,}/g)?.slice(0, 6)
      .forEach((word) => bump(cache.terms, word, weight, 20));
    const field = kind === 'download' ? 'downloads' : 'plays';
    cache[field] = Number(cache[field] || 0) + 1;
    persist();
  } catch {}
}

function penalty(item) {
  const s = `${item?.title || ''} ${item?.source || ''}`;
  let p = 0;
  if (/\b(live|karaoke|cover|remix|reverb|reaction|tribute|slowed|sped up|8d|mashup)\b/i.test(s)) p -= 22;
  if (item?.isShort || item?.isPreview) p -= 30;
  if (item?.source === 'YouTube Music') p += 6;
  if (item?.source === 'YouTube') p += 4;
  if (item?.isOfficial) p += 8;
  const views = Number(item?.viewCount) || 0;
  if (views > 0) p += Math.min(20, Math.log10(views + 1) * 2.6);
  return p;
}

export function learnedScore(item, query = '', wantDurationMs = 0) {
  const p = cache || defaultProfile();
  const artist = normText(item?.artist || '');
  const source = normText(item?.source || '');
  let score = penalty(item);
  score += Math.min(32, Number(p.artists?.[artist] || 0) * 1.8);
  score += Math.min(10, Number(p.sources?.[source] || 0) * 1.2);
  const words = String(query || '').toLowerCase().match(/[a-z0-9]{3,}/g) || [];
  words.forEach((w) => { score += Math.min(9, Number(p.terms?.[w] || 0) * 2); });
  if (wantDurationMs > 0 && Number(item?.duration_ms) > 0) {
    const diff = Math.abs(Number(item.duration_ms) - wantDurationMs);
    if (diff < 8000) score += 12;
    else if (diff < 25000) score += 4;
    else if (diff > 60000) score -= 10;
  }
  return score;
}

export function rankLearned(items, query = '', opts = {}) {
  const base = rankResults(items || [], query, opts);
  const wantDurationMs = Number(opts?.wantDurationMs) || 0;
  return base
    .map((item, idx) => ({
      item,
      idx,
      score: scoreSong(item, query, { wantDurationMs }) + learnedScore(item, query, wantDurationMs) * 0.5,
    }))
    .sort((a, b) => (b.score - a.score) || (a.idx - b.idx))
    .map((x) => x.item);
}

export function bestLearnedArtist(query = '') {
  const p = cache || defaultProfile();
  let best = '';
  let max = 0;
  Object.entries(p.artists || {}).forEach(([a, n]) => {
    if (Number(n) > max && (!query || artistMatchesQuery(a, query) || normText(query).includes(a))) {
      best = a;
      max = Number(n);
    }
  });
  return best;
}

export default { recordFeedback, learnedScore, rankLearned, bestLearnedArtist };
