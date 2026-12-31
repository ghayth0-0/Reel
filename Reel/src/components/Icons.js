import React from 'react';

const FILES = {
  home: 'home.png',
  search: 'search.png',
  library: 'library.png',
  settings: 'settings.png',
  play: 'play.png',
  pause: 'pause.png',
  next: 'next.png',
  prev: 'prev.png',
  heart: 'heart.png',
  'heart-filled': 'heart-filled.png',
  shuffle: 'shuffle.png',
  repeat: 'repeat.png',
  queue: 'queue.png',
  sleep: 'sleep.png',
  gear: 'gear.png',
  down: 'down.png',
  back: 'back.png',
  close: 'close.png',
  more: 'more.png',
  plus: 'plus.png',
  minus: 'minus.png',
  download: 'download.png',
  import: 'import.png',
  storage: 'storage.png',
  folder: 'folder.png',
  lyrics: 'lyrics.png',
  eq: 'eq.png',
  back10: 'back10.png',
  fwd10: 'fwd10.png',
  check: 'check.png',
  undo: 'undo.png',
  trash: 'trash.png',
  edit: 'edit.png',
  link: 'link.png',
  shuffleAll: 'shuffleAll.png',
  spark: 'spark.png',
  cloudOff: 'cloudOff.png',
};

export function Icon({ name, size = 22, color = '#fff', fill = 'none', style }) {
  const key = name === 'heart' && fill === 'filled' ? 'heart-filled' : name;
  const file = FILES[key] || FILES.spark;
  const url = `/icons/${file}`;
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-block',
        flexShrink: 0,
        width: size,
        height: size,
        backgroundColor: color,
        WebkitMaskImage: `url(${url})`,
        maskImage: `url(${url})`,
        WebkitMaskSize: '100% 100%',
        maskSize: '100% 100%',
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
        WebkitMaskPosition: 'center',
        maskPosition: 'center',
        ...style,
      }}
    />
  );
}

export default Icon;
