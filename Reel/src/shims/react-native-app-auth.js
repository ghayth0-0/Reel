export async function authorize() { throw new Error('Spotify sign-in is not available in the web build. Use Spotify JSON/CSV import instead.'); }
export async function revoke() { return true; }
export default { authorize, revoke };