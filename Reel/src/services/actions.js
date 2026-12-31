import { playCollection } from './playback';
import { useLibrary } from '../store/useLibrary';

export async function playList(tracks, startIndex = 0, onError) {
  const playable = (tracks || []).filter((t) => t && !t.missing && t.path);
  if (!playable.length) {
    if (onError) onError('No playable songs here yet');
    return false;
  }
  const target = (tracks || [])[startIndex];
  const idx = target ? playable.findIndex((t) => t.id === target.id) : 0;
  const safeIdx = idx < 0 ? 0 : idx;
  const ok = await playCollection(playable, safeIdx);
  if (ok) {
    useLibrary.getState().recordPlay(playable[safeIdx].id);
  }
  return ok;
}

export function shuffleAndPlay(tracks, onError) {
  const arr = [...(tracks || [])].filter((t) => !t.missing && t.path);
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return playList(arr, 0, onError);
}

export function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}
