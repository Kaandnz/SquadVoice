/**
 * Links Firebase Auth puts in its emails. Normally a reset link opens Firebase's own page
 * (https://<authDomain>/__/auth/action). If the template's action URL in the Firebase
 * Console points at the app instead, the app gets the same parameters and handles the
 * reset itself, so the link works either way.
 */

const ACTION_PARAMS = ['mode', 'oobCode', 'apiKey', 'continueUrl', 'lang', 'tenantId'];

/** The one-time code of a password-reset link in this page's query, if there is one. */
export function readPasswordResetCode(search: string): string | null {
  const params = new URLSearchParams(search);
  if (params.get('mode') !== 'resetPassword') return null;
  const code = params.get('oobCode')?.trim();
  return code || null;
}

/** The same URL without the reset-link parameters (they shouldn't linger in history). */
export function stripAuthActionParams(href: string): string {
  const url = new URL(href);
  for (const name of ACTION_PARAMS) url.searchParams.delete(name);
  return url.pathname + (url.search === '?' ? '' : url.search) + url.hash;
}

const LOCAL_APP_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', 'tauri.localhost']);

/**
 * Where the "continue" button on Firebase's reset page should lead. On the web that's
 * this site. The Android and desktop apps run from a local origin nobody else can open
 * (https://localhost, http://tauri.localhost, tauri://localhost), so they point at the
 * hosted web app instead.
 */
export function resolveAuthContinueUrl(
  location: Pick<Location, 'protocol' | 'origin' | 'hostname'>,
  firebaseAuthDomain: string | undefined,
  nativeApp: boolean,
): string | null {
  const isWebOrigin = location.protocol === 'http:' || location.protocol === 'https:';
  if (isWebOrigin && !(nativeApp && LOCAL_APP_HOSTS.has(location.hostname))) {
    return `${location.origin}/`;
  }
  const domain = firebaseAuthDomain?.trim();
  return domain ? `https://${domain}/` : null;
}
