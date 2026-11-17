/**
 * Where to go after signing in. A signed-out person who opens an Apex link
 * (for example "Fill now" in an asset form email) is sent to /login?next=<path>
 * and lands back on that page once signed in, even after the forced password
 * change and the first-time welcome screen.
 *
 * Only same-site paths are accepted, so a crafted link cannot send someone to
 * another website after they sign in.
 */

const KEY = 'apexReturnPath';
const AUTH_PAGES = ['/login', '/change-password', '/welcome', '/forgot-password'];

export function safeReturnPath(raw: string | null | undefined): string | null {
  if (!raw || raw.length > 500) return null;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return null;
  if (/[\u0000-\u001f]/.test(raw)) return null;
  const path = raw.split(/[?#]/)[0];
  if (path === '/' || path === '/dashboard') return null;
  if (AUTH_PAGES.some((page) => path === page || path.startsWith(`${page}/`))) return null;
  return raw;
}

const SIGNED_OUT_KEY = 'apexSignedOut';

/** Call before a deliberate sign-out, so the next person to sign in starts on the dashboard. */
export function markDeliberateSignOut() {
  try { window.sessionStorage.setItem(SIGNED_OUT_KEY, '1'); } catch { /* storage blocked */ }
}

/** The login URL that brings the person back to `current` afterwards (not after a deliberate sign-out). */
export function loginUrlFor(current: string): string {
  try {
    if (window.sessionStorage.getItem(SIGNED_OUT_KEY)) {
      window.sessionStorage.removeItem(SIGNED_OUT_KEY);
      return '/login';
    }
  } catch { /* storage blocked */ }
  const path = safeReturnPath(current);
  return path ? `/login?next=${encodeURIComponent(path)}` : '/login';
}

/** Keep the return path across the password-change and welcome screens (this tab only). */
export function rememberReturnPath(raw: string | null | undefined) {
  const path = safeReturnPath(raw);
  try {
    if (path) window.sessionStorage.setItem(KEY, path);
    else window.sessionStorage.removeItem(KEY);
  } catch { /* storage blocked: the person lands on the dashboard instead */ }
}

/** Read and forget the remembered return path. */
export function takeReturnPath(): string | null {
  try {
    const path = safeReturnPath(window.sessionStorage.getItem(KEY));
    window.sessionStorage.removeItem(KEY);
    return path;
  } catch {
    return null;
  }
}
