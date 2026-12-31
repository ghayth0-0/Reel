export function parseLrc(text) {
  const lines = [];
  const pattern = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  String(text || '').split(/\r?\n/).forEach((raw) => {
    let match;
    const matches = [];
    while ((match = pattern.exec(raw)) !== null) {
      const min = parseInt(match[1], 10);
      const sec = parseInt(match[2], 10);
      const frac = match[3] ? parseInt(match[3].padEnd(3, '0'), 10) / 1000 : 0;
      matches.push(min * 60 + sec + frac);
    }
    const content = raw.replace(pattern, '').trim();
    matches.forEach((time) => {
      if (content) lines.push({ time, text: content });
    });
  });
  return lines.sort((a, b) => a.time - b.time);
}

export function activeLyricLine(lines, positionSec) {
  if (!lines || !lines.length) return -1;
  let idx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].time <= positionSec + 0.25) idx = i;
    else break;
  }
  return idx;
}
