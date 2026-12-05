/**
 * Handing a signed-in session to the Apex widget on another website.
 *
 * The widget's frame cannot see Apex's own sign-in (browsers keep a separate
 * store for each website a frame sits on), so the person confirms in an Apex
 * window, and that window posts the session to the frame that opened it. Both
 * ends are Apex pages: the message is addressed to Apex's own origin and is
 * only accepted from it, so the website around the frame never receives it.
 */
export const EMBED_SESSION_MESSAGE = 'apex-embed-session';

type Session = { user: { id: string }; token: string };

export function sendEmbedSession(target: Window, user: Session['user'], token: string) {
  target.postMessage({ type: EMBED_SESSION_MESSAGE, user, token }, window.location.origin);
}

/** Stores a session posted by the Apex confirmation window. Returns whether it was one. */
export function acceptEmbedSession(event: MessageEvent): boolean {
  const data = event.data as Partial<Session> & { type?: string };
  if (event.origin !== window.location.origin || data?.type !== EMBED_SESSION_MESSAGE) return false;
  if (typeof data.token !== 'string' || !data.user || typeof data.user.id !== 'string') return false;
  localStorage.setItem('apex_token', data.token);
  localStorage.setItem('apex-auth', JSON.stringify({ state: { user: data.user, token: data.token, isAuthenticated: true }, version: 0 }));
  return true;
}

/** The website the frame is on, for the person to confirm. */
export function embeddingSite(): string {
  const ancestors = (window.location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins;
  if (ancestors?.length) return ancestors[ancestors.length - 1];
  try { return document.referrer ? new URL(document.referrer).origin : 'this website'; } catch { return 'this website'; }
}
