import { MMKV } from 'react-native-mmkv';

let storage = null;
const memory = new Map();

function getStorage() {
  if (storage) return storage;
  try {
    storage = new MMKV({ id: 'reel-prefs' });
  } catch {
    storage = null;
  }
  return storage;
}

export function getPref(key, fallback) {
  try {
    const store = getStorage();
    const raw = store ? store.getString(key) : memory.get(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function setPref(key, value) {
  const serialized = JSON.stringify(value);
  try {
    const store = getStorage();
    if (store) store.set(key, serialized);
    else memory.set(key, serialized);
  } catch {
    memory.set(key, serialized);
  }
}

export function removePref(key) {
  try {
    const store = getStorage();
    if (store) store.delete(key);
    else memory.delete(key);
  } catch {
    memory.delete(key);
  }
}

export const DEFAULT_SETTINGS = {
  theme: 'neon',
  accent: 'neon',
  pureBlack: false,
  largerText: false,
  grain: true,
  calmMotion: false,
  squareCorners: false,
  qualityMode: 'keep',
  opusBitrate: 192,
  crossfadeSec: 0,
  gapless: true,
  connectorUrl: '',
  connectorToken: '',
  spotifyConnected: false,
  spotifyUser: '',
  spotifyClientId: '',
  vaultEnabled: false,
  recentSearches: [],
  sleepMinutes: 0,
};

export function getSettings() {
  return { ...DEFAULT_SETTINGS, ...getPref('settings', {}) };
}

export function setSettings(patch) {
  const next = { ...getSettings(), ...patch };
  setPref('settings', next);
  try {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('reel-settings-changed'));
  } catch {}
  return next;
}

export default { getPref, setPref, removePref, getSettings, setSettings };
