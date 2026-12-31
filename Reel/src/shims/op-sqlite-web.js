const KEY = 'reel-sqlite-v1';

function load() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}
let txDepth = 0;
function save(db) {
  if (txDepth > 0) return;
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {}
}
function persistNow(db) {
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {}
}
function ensure(db) {
  db.tracks ||= [];
  db.playlists ||= [];
  db.download_jobs ||= [];
  db.sync_state ||= [];
  db.settings ||= [];
  return db;
}

function parseInsertCols(sql) {
  const m = sql.match(/\(([^)]+)\)\s*VALUES/i);
  if (!m) return [];
  return m[1].split(',').map((s) => s.trim());
}

function rowFrom(cols, params) {
  const o = {}; cols.forEach((c, i) => { o[c] = params[i]; }); return o;
}

function filterRows(sql, list, params) {
  const m = sql.match(/\bWHERE\b([\s\S]+?)(?:\bORDER\s+BY\b|\bLIMIT\b|$)/i);
  if (!m) return list.slice();
  const cond = m[1].trim();
  let pi = 0;
  const tests = [];
  const inRe = /([a-z_]+)\s+IN\s*\(([^)]+)\)/gi;
  let im;
  while ((im = inRe.exec(cond)) !== null) {
    const col = im[1];
    const vals = im[2].split(',').map((v) => {
      const t = v.trim();
      if (t === '?') return params[pi++];
      const q = t.match(/^'(.*)'$/);
      if (q) return q[1];
      return Number.isNaN(Number(t)) ? t : Number(t);
    });
    tests.push((r) => vals.some((v) => r[col] === v || String(r[col]) === String(v)));
  }
  const withoutIn = cond.replace(inRe, ' ');
  const eqRe = /([a-z_]+)\s*=\s*(\?|'[^']*'|-?\d+(?:\.\d+)?)/gi;
  let em;
  while ((em = eqRe.exec(withoutIn)) !== null) {
    const col = em[1];
    let val = em[2];
    if (val === '?') val = params[pi++];
    else if (val.startsWith("'")) val = val.slice(1, -1);
    else val = Number(val);
    tests.push((r) => r[col] === val || String(r[col] ?? '') === String(val));
  }
  return list.filter((r) => tests.every((fn) => fn(r)));
}

function sortRows(sql, rows) {
  const m = sql.match(/\bORDER\s+BY\s+([\s\S]+?)(?:\bLIMIT\b|$)/i);
  if (!m) return rows;
  const keys = m[1].split(',').map((part) => {
    const [col, dir] = part.trim().split(/\s+/);
    return { col, desc: (dir || '').toUpperCase() === 'DESC' };
  });
  return rows.sort((a, b) => {
    for (const { col, desc } of keys) {
      const av = a[col] ?? ''; const bv = b[col] ?? '';
      let cmp = 0;
      if (typeof av === 'number' || typeof bv === 'number') cmp = (Number(av) || 0) - (Number(bv) || 0);
      else cmp = String(av).localeCompare(String(bv));
      if (cmp !== 0) return desc ? -cmp : cmp;
    }
    return 0;
  });
}

export function open() {
  const db = ensure(load());
  function exec(sql, params = []) {
    const s = String(sql).trim();
    const u = s.toUpperCase();
    if (u.startsWith('CREATE') || u.startsWith('PRAGMA')) return { rows: [] };

    if (u.startsWith('INSERT INTO TRACKS')) {
      const cols = parseInsertCols(s);
      const row = rowFrom(cols, params);
      const i = db.tracks.findIndex((t) => t.id === row.id);
      if (i >= 0) db.tracks[i] = { ...db.tracks[i], ...row };
      else db.tracks.push(row);
      save(db); return { rows: [] };
    }
    if (u.startsWith('INSERT INTO PLAYLISTS')) {
      const cols = parseInsertCols(s); const row = rowFrom(cols, params);
      const i = db.playlists.findIndex((p) => p.id === row.id);
      if (i >= 0) db.playlists[i] = { ...db.playlists[i], ...row };
      else db.playlists.push(row);
      save(db); return { rows: [] };
    }
    if (u.startsWith('INSERT INTO DOWNLOAD_JOBS')) {
      const cols = parseInsertCols(s); const row = rowFrom(cols, params);
      const i = db.download_jobs.findIndex((p) => p.id === row.id);
      if (i >= 0) db.download_jobs[i] = { ...db.download_jobs[i], ...row };
      else db.download_jobs.push(row);
      save(db); return { rows: [] };
    }
    if (u.startsWith('INSERT INTO SYNC_STATE')) {
      const [provider, last_sync, cursor] = params;
      const i = db.sync_state.findIndex((p) => p.provider === provider);
      const row = { provider, last_sync, cursor };
      if (i >= 0) db.sync_state[i] = row; else db.sync_state.push(row);
      save(db); return { rows: [] };
    }
    if (u.startsWith('INSERT INTO SETTINGS')) {
      const [key, value] = params;
      const i = db.settings.findIndex((p) => p.key === key);
      const row = { key, value };
      if (i >= 0) db.settings[i] = row; else db.settings.push(row);
      save(db); return { rows: [] };
    }

    if (u.startsWith('SELECT') && u.includes(' FROM ')) {
      const fromMatch = s.match(/^\s*SELECT\s+([\s\S]+?)\s+FROM\s+([a-z_]+)/i);
      if (fromMatch) {
        const table = fromMatch[2].toLowerCase();
        const list = db[table];
        if (Array.isArray(list)) {
          let rows = filterRows(s, list, params);
          rows = sortRows(s, rows);
          const colsExpr = fromMatch[1].trim();
          if (colsExpr !== '*') {
            const cols = colsExpr.split(',').map((c) => c.trim());
            rows = rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c]])));
          }
          return { rows: rows.map((r) => ({ ...r })) };
        }
      }
    }
    if (u.startsWith('SELECT * FROM SYNC_STATE WHERE PROVIDER')) { const row=db.sync_state.find(r=>r.provider===params[0]); return { rows: row?[{...row}]:[] }; }
    if (u.startsWith('SELECT VALUE FROM SETTINGS WHERE KEY')) { const row=db.settings.find(r=>r.key===params[0]); return { rows: row?[{value:row.value}]:[] }; }
    if (u.startsWith('SELECT * FROM SETTINGS')) return { rows: db.settings.slice() };

    if (u.startsWith('DELETE FROM TRACKS WHERE ID')) { db.tracks = db.tracks.filter(r=>String(r.id)!==String(params[0])); save(db); return { rows: [] }; }
    if (u.startsWith('DELETE FROM PLAYLISTS WHERE ID')) { db.playlists = db.playlists.filter(r=>String(r.id)!==String(params[0])); save(db); return { rows: [] }; }
    if (u.startsWith('DELETE FROM DOWNLOAD_JOBS WHERE STATUS IN')) { db.download_jobs = db.download_jobs.filter(r=>!['done','cancelled','error'].includes(r.status)); save(db); return { rows: [] }; }
    return { rows: [] };
  }
  return {
    execute: exec,
    executeAsync: async (s,p)=>exec(s,p),
    transaction: (fn) => {
      txDepth += 1;
      try {
        const out = fn({ execute: exec, executeAsync: async (s,p)=>exec(s,p) });
        if (out && typeof out.then === 'function') {
          return out.then(
            (v) => { txDepth = Math.max(0, txDepth - 1); if (txDepth === 0) persistNow(db); return v; },
            (e) => { txDepth = Math.max(0, txDepth - 1); if (txDepth === 0) persistNow(db); throw e; },
          );
        }
        txDepth = Math.max(0, txDepth - 1);
        if (txDepth === 0) persistNow(db);
        return out;
      } catch (e) {
        txDepth = Math.max(0, txDepth - 1);
        if (txDepth === 0) persistNow(db);
        throw e;
      }
    },
    close(){},
  };
}
export default { open };