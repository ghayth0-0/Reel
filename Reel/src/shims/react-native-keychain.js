export async function setGenericPassword(username, password, { service } = {}) {
  try { localStorage.setItem('reel-keychain:' + (service || 'default'), JSON.stringify({ username, password })); return true; } catch { return false; }
}
export async function getGenericPassword({ service } = {}) {
  try { const v = localStorage.getItem('reel-keychain:' + (service || 'default')); return v ? JSON.parse(v) : false; } catch { return false; }
}
export async function resetGenericPassword({ service } = {}) {
  try { localStorage.removeItem('reel-keychain:' + (service || 'default')); return true; } catch { return false; }
}
export default { setGenericPassword, getGenericPassword, resetGenericPassword };