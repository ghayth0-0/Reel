import { getPref, setPref } from '../store/prefs';

export const SPOTIFY_REDIRECT = 'com.reel.app://oauth';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const PKCE_KEY = 'reel-spotify-pkce';
const TOKENS_KEY = 'reel-spotify-tokens';
const SCOPES = [
  'user-read-private',
  'user-read-email',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
];
const VERIFIER_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const SHA_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

const DEFAULT_CLIENT_ID = String(globalThis.__REEL_SPOTIFY_CLIENT_ID__ || '').trim();

export function getClientId() {
  return String(getPref('spotifyClientId', '') || '').trim() || DEFAULT_CLIENT_ID;
}

export function setClientId(id) {
  const clean = String(id || '').trim();
  setPref('spotifyClientId', clean);
  return clean;
}

export function isOAuthConfigured() {
  return Boolean(getClientId());
}

function randomString(length) {
  let out = '';
  if (globalThis.crypto?.getRandomValues) {
    const buf = new Uint8Array(length);
    globalThis.crypto.getRandomValues(buf);
    for (let i = 0; i < length; i += 1) out += VERIFIER_CHARS[buf[i] % VERIFIER_CHARS.length];
  } else {
    for (let i = 0; i < length; i += 1) out += VERIFIER_CHARS[Math.floor(Math.random() * VERIFIER_CHARS.length)];
  }
  return out;
}

function rotr(value, shift) {
  return (value >>> shift) | (value << (32 - shift));
}

function sha256Sync(bytes) {
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  const bitLen = bytes.length * 8;
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 4294967296));
  view.setUint32(paddedLen - 4, bitLen >>> 0);
  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + s1 + ch + SHA_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }
  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  h.forEach((v, i) => outView.setUint32(i * 4, v));
  return out;
}

async function sha256Bytes(text) {
  const bytes = typeof TextEncoder !== 'undefined'
    ? new TextEncoder().encode(text)
    : Uint8Array.from(String(text).split('').map((ch) => ch.charCodeAt(0)));
  if (globalThis.crypto?.subtle?.digest) {
    try {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
      return new Uint8Array(digest);
    } catch {
      return sha256Sync(bytes);
    }
  }
  return sha256Sync(bytes);
}

function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  const b64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function readTokens() {
  try {
    const parsed = JSON.parse(localStorage.getItem(TOKENS_KEY) || 'null');
    return parsed?.access_token ? parsed : null;
  } catch {
    return null;
  }
}

function saveTokens(data, previous) {
  const tokens = {
    access_token: data.access_token,
    refresh_token: data.refresh_token || previous?.refresh_token || '',
    expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000,
  };
  localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
  return tokens;
}

async function exchangeToken(params) {
  try {
    const resp = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
    });
    if (!resp.ok) throw new Error('Spotify login could not be completed');
    const data = await resp.json();
    if (!data?.access_token) throw new Error('Spotify login could not be completed');
    return data;
  } catch {
    throw new Error('Spotify login could not be completed');
  }
}

async function forceRefreshAccessToken() {
  const tokens = readTokens();
  if (!tokens?.refresh_token) return null;
  try {
    const data = await exchangeToken({
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token,
      client_id: getClientId(),
    });
    return saveTokens(data, tokens).access_token;
  } catch {
    return null;
  }
}

export async function getAccessToken() {
  const tokens = readTokens();
  if (!tokens) return null;
  if (!tokens.expires_at || Date.now() < tokens.expires_at - 60000) return tokens.access_token;
  return forceRefreshAccessToken();
}

export async function prepareSpotifyAuthAsync() {
  const clientId = getClientId();
  if (!clientId) throw new Error('Spotify login unavailable in this build');
  const code_verifier = randomString(64);
  const code_challenge = toBase64Url(await sha256Bytes(code_verifier));
  const state = randomString(24);
  localStorage.setItem(PKCE_KEY, JSON.stringify({ code_verifier, code_challenge, state }));
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: SPOTIFY_REDIRECT,
    scope: SCOPES.join(' '),
    state,
    code_challenge_method: 'S256',
    code_challenge,
  });
  const authorizeUrl = `https://accounts.spotify.com/authorize?${params.toString().replace(/\+/g, '%20')}`;
  return { authorizeUrl, code_verifier, state };
}

export async function completeSpotifyAuthUrl(url) {
  const saved = JSON.parse(localStorage.getItem(PKCE_KEY) || 'null');
  if (!saved?.code_verifier || !saved?.state) throw new Error('Please start Spotify sign-in again');
  const s = String(url || '').trim();
  let got;
  const q = s.indexOf('?');
  if (q >= 0) got = new URLSearchParams(s.slice(q + 1).split('#')[0]);
  else if (s.includes('code=')) got = new URLSearchParams(s);
  else throw new Error('Paste the link you were sent to after login');
  if (got.get('state') !== saved.state) throw new Error('Spotify sign-in did not match this session');
  const error = got.get('error');
  if (error) throw new Error('Spotify sign-in was cancelled');
  const code = got.get('code');
  if (!code) throw new Error('Paste the link you were sent to after login');
  const data = await exchangeToken({
    grant_type: 'authorization_code',
    code,
    redirect_uri: SPOTIFY_REDIRECT,
    client_id: getClientId(),
    code_verifier: saved.code_verifier,
  });
  const tokens = saveTokens(data, null);
  localStorage.removeItem(PKCE_KEY);
  setPref('spotifyConnected', true);
  setPref('spotifyClientId', getClientId());
  return tokens;
}

export async function connectSpotify() {
  const isNative = !!globalThis.Capacitor?.isNativePlatform?.();
  if (!isNative) {
    const { authorizeUrl } = await prepareSpotifyAuthAsync();
    return { needsManualRedirect: true, authorizeUrl };
  }

  let Browser;
  let App;
  try {
    const [browserPkg, appPkg] = await Promise.all([import('@capacitor/browser'), import('@capacitor/app')]);
    Browser = browserPkg?.Browser;
    App = appPkg?.App;
  } catch {
    return { needsManualRedirect: true, authorizeUrl: (await prepareSpotifyAuthAsync()).authorizeUrl };
  }
  if (!Browser?.open || !App?.addListener) {
    const { authorizeUrl } = await prepareSpotifyAuthAsync();
    return { needsManualRedirect: true, authorizeUrl };
  }

  const { authorizeUrl, code_verifier, state } = await prepareSpotifyAuthAsync();

  const code = await new Promise((resolve, reject) => {
    let settled = false;
    let listener = null;
    const finish = async (error, value) => {
      if (settled) return;
      settled = true;
      if (listener) {
        try { await listener.remove(); } catch {}
      }
      try { await Browser.close(); } catch {}
      localStorage.removeItem(PKCE_KEY);
      if (error) reject(error);
      else resolve(value);
    };
    App.addListener('appUrlOpen', (event) => {
      const url = String(event?.url || '');
      if (!url.startsWith(SPOTIFY_REDIRECT)) return;
      const q = url.indexOf('?');
      const query = q >= 0 ? url.slice(q + 1).split('#')[0] : '';
      const got = new URLSearchParams(query);
      if (got.get('state') !== state) {
        finish(new Error('Spotify sign-in did not match this session'));
        return;
      }
      const error = got.get('error');
      if (error) {
        finish(new Error('Spotify sign-in was cancelled'));
        return;
      }
      const authCode = got.get('code');
      if (!authCode) {
        finish(new Error('Paste the link you were sent to after login'));
        return;
      }
      finish(null, authCode);
    }).then((handle) => {
      listener = handle;
      if (settled) handle.remove().catch(() => {});
    }).catch(() => {
      finish(new Error('Spotify sign-in could not be started'));
    });
    Browser.open({ url: authorizeUrl }).catch(() => {
      finish(new Error('Spotify sign-in could not be opened'));
    });
  });

  const data = await exchangeToken({
    grant_type: 'authorization_code',
    code,
    redirect_uri: SPOTIFY_REDIRECT,
    client_id: getClientId(),
    code_verifier,
  });
  const tokens = saveTokens(data, null);
  setPref('spotifyConnected', true);
  setPref('spotifyClientId', getClientId());
  return tokens;
}

export async function disconnectSpotify() {
  try { localStorage.removeItem(TOKENS_KEY); } catch {}
  try { localStorage.removeItem(PKCE_KEY); } catch {}
  setPref('spotifyConnected', false);
}

export async function spotifyApi(path, opts = {}) {
  const token = await getAccessToken();
  if (!token) throw new Error('Connect Spotify to sync your library');
  const url = /^https?:\/\//i.test(path) ? path : `https://api.spotify.com/v1${path.startsWith('/') ? '' : '/'}${path}`;
  const method = opts.method || 'GET';
  const headers = { ...(opts.headers || {}) };
  let body = opts.body;
  if (body && typeof body === 'object' && !(body instanceof URLSearchParams) && !(typeof FormData !== 'undefined' && body instanceof FormData)) {
    body = JSON.stringify(body);
    if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json';
  }
  const send = (accessToken) => fetch(url, {
    ...opts,
    method,
    headers: { ...headers, Authorization: `Bearer ${accessToken}` },
    body: method === 'GET' || method === 'HEAD' ? undefined : body,
  });
  try {
    let resp = await send(token);
    if (resp.status === 401) {
      const fresh = await forceRefreshAccessToken();
      if (!fresh) throw new Error('Please connect Spotify again');
      resp = await send(fresh);
      if (resp.status === 401) throw new Error('Please connect Spotify again');
    }
    if (!resp.ok) throw new Error('Could not load your Spotify library');
    return await resp.json();
  } catch (err) {
    if (err?.message?.startsWith('Spotify ') || err?.message?.startsWith('Please connect')) throw err;
    throw new Error('Could not load your Spotify library');
  }
}

function mapLibraryTrack(track) {
  if (!track?.id) return null;
  return {
    id: `sp:${track.id}`,
    title: track.name || 'Untitled',
    artist: (track.artists || []).map((a) => a.name).filter(Boolean).join(', ') || 'Unknown artist',
    album: track.album?.name || '',
    duration_ms: Math.round(Number(track.duration_ms) || 0),
    coverUrl: track.album?.images?.[0]?.url || '',
    externalId: track.id,
    source: 'Spotify',
  };
}

export async function fetchSpotifyProfile() {
  const me = await spotifyApi('/me');
  return { id: me?.id || '', name: me?.display_name || me?.email || 'Spotify user' };
}

export async function fetchSpotifyLibrary({ playlists = true, liked = true, limit = 5000, trackLimit = 5000, onProgress } = {}) {
  const maxPlaylists = Math.max(1, Math.floor(Number(limit) || 5000));
  const maxTracks = Math.max(1, Math.floor(Number(trackLimit) || 5000));
  const result = { playlists: [], liked: [], counts: { playlists: 0, playlistTracks: 0, liked: 0 } };

  if (playlists) {
    let url = '/me/playlists?limit=50';
    while (url && result.playlists.length < maxPlaylists) {
      const page = await spotifyApi(url);
      const items = Array.isArray(page?.items) ? page.items : [];
      for (const pl of items) {
        if (!pl?.id || result.playlists.length >= maxPlaylists) break;
        const tracks = [];
        try {
          let turl = `/playlists/${encodeURIComponent(pl.id)}/tracks?limit=100&fields=items(track(id,name,artists(name),album(name,images),duration_ms,uri,external_urls)),next,total`;
          let pageNum = 0;
          while (turl && tracks.length < maxTracks) {
            const tp = await spotifyApi(turl);
            const entries = Array.isArray(tp?.items) ? tp.items : [];
            for (const entry of entries) {
              const mapped = mapLibraryTrack(entry?.track || entry);
              if (mapped) tracks.push(mapped);
              if (tracks.length >= maxTracks) break;
            }
            pageNum += 1;
            onProgress?.({ stage: 'playlist', name: pl.name || 'Playlist', count: tracks.length, total: Number(tp?.total) || 0, page: pageNum });
            turl = tp?.next || '';
          }
        } catch {
          onProgress?.({ stage: 'skip', name: pl.name || 'Playlist', count: tracks.length });
        }
        result.playlists.push({
          id: pl.id,
          name: pl.name || 'Playlist',
          tracks,
          total: Number(pl?.tracks?.total) || tracks.length,
          truncated: tracks.length >= maxTracks && (Number(pl?.tracks?.total) || 0) > tracks.length,
        });
        result.counts.playlistTracks += tracks.length;
        onProgress?.({ stage: 'playlists', count: result.playlists.length, total: Number(page?.total) || 0 });
      }
      url = page?.next || '';
    }
    result.counts.playlists = result.playlists.length;
  }

  if (liked) {
    try {
      let url = '/me/tracks?limit=50';
      let pageNum = 0;
      while (url && result.liked.length < maxTracks) {
        const page = await spotifyApi(url);
        const items = Array.isArray(page?.items) ? page.items : [];
        for (const entry of items) {
          const mapped = mapLibraryTrack(entry?.track || entry);
          if (mapped) result.liked.push(mapped);
          if (result.liked.length >= maxTracks) break;
        }
        pageNum += 1;
        result.counts.liked = result.liked.length;
        onProgress?.({ stage: 'liked', count: result.liked.length, total: Number(page?.total) || 0, page: pageNum });
        url = page?.next || '';
      }
    } catch {
      onProgress?.({ stage: 'liked-error', count: result.liked.length });
    }
  }

  return result;
}

export default {
  SPOTIFY_REDIRECT,
  isOAuthConfigured,
  setClientId,
  getClientId,
  connectSpotify,
  prepareSpotifyAuthAsync,
  completeSpotifyAuthUrl,
  fetchSpotifyProfile,
  getAccessToken,
  disconnectSpotify,
  spotifyApi,
  fetchSpotifyLibrary,
};
