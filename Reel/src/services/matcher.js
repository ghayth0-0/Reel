export function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\(feat\.?[^)]*\)|\[feat\.?[^\]]*\]|ft\.?\s+\w+/g, ' ')
    .replace(/\(official[^)]*\)|\[official[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokens(value) {
  return normalizeText(value).split(' ').filter(Boolean);
}

function scorePair(remote, local) {
  const rt = tokens(remote.title);
  const lt = tokens(local.title);
  const ra = tokens(remote.artist);
  const la = tokens(local.artist);
  if (!rt.length || !lt.length) return 0;
  const overlap = (a, b) => {
    const set = new Set(b);
    let hits = 0;
    a.forEach((w) => {
      if (set.has(w)) hits += 1;
    });
    return a.length ? hits / a.length : 0;
  };
  const titleScore = overlap(rt, lt);
  const artistScore = ra.length && la.length ? overlap(ra, la) : 0.4;
  let score = titleScore * 0.7 + artistScore * 0.3;
  const rd = Number(remote.duration_ms) || 0;
  const ld = Number(local.duration_ms) || 0;
  if (rd > 0 && ld > 0) {
    const diff = Math.abs(rd - ld);
    if (diff <= 2000) score += 0.15;
    else score -= Math.min(0.3, diff / 60000);
  }
  if (remote.album && local.album && normalizeText(remote.album) === normalizeText(local.album)) {
    score += 0.05;
  }
  return score;
}

export function matchCatalog(remoteItems, localTracks, threshold = 0.72) {
  const byArtist = new Map();
  const byExternal = new Map();
  const byId = new Map();
  localTracks.forEach((t) => {
    const key = normalizeText(t.artist).split(' ')[0] || '';
    if (!byArtist.has(key)) byArtist.set(key, []);
    byArtist.get(key).push(t);
    if (t.external_id) byExternal.set(String(t.external_id), t);
    byId.set(String(t.id), t);
  });

  return remoteItems.map((item) => {
    const itemKey = String(item.key || '');
    const exact = (itemKey && (byExternal.get(itemKey) || byId.get(itemKey))) || null;
    if (exact) {
      return {
        ...item,
        matchedTrackId: exact.id,
        confidence: 100,
        candidateIds: [exact.id],
      };
    }
    const keyArtist = normalizeText(item.artist).split(' ')[0] || '';
    const pool = [
      ...(byArtist.get(keyArtist) || []),
      ...localTracks.filter((t) => normalizeText(t.title) === normalizeText(item.title)),
    ];
    const unique = Array.from(new Map(pool.map((t) => [t.id, t])).values());
    let best = null;
    let bestScore = 0;
    unique.forEach((t) => {
      const s = scorePair(item, t);
      if (s > bestScore) {
        bestScore = s;
        best = t;
      }
    });
    return {
      ...item,
      matchedTrackId: bestScore >= threshold && best ? best.id : null,
      confidence: Math.round(bestScore * 100),
      candidateIds: unique.slice(0, 5).map((t) => t.id),
    };
  });
}

export function groupMatches(remoteItems, localTracks) {
  const matched = matchCatalog(remoteItems, localTracks);
  return {
    items: matched,
    found: matched.filter((m) => m.matchedTrackId).length,
    missing: matched.filter((m) => !m.matchedTrackId).length,
  };
}
