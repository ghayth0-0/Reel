export class MMKV {
  constructor({ id } = {}) { this.id = id || 'default'; }
  getString(key) { try { const v = localStorage.getItem(`mmkv:${this.id}:${key}`); return v == null ? undefined : v; } catch { return undefined; } }
  set(key, value) { try { localStorage.setItem(`mmkv:${this.id}:${key}`, String(value)); } catch {} }
  delete(key) { try { localStorage.removeItem(`mmkv:${this.id}:${key}`); } catch {} }
}
export default { MMKV };