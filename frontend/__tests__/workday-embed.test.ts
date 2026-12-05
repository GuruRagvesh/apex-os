/** The workday widget on other websites: who may hand it a session, and which pages may be framed. */
import { acceptEmbedSession, sendEmbedSession } from '@/components/workday/widget/embed-session';

const message = (data: unknown, origin = window.location.origin) => new MessageEvent('message', { data, origin });
const session = { type: 'apex-embed-session', token: 't1', user: { id: 'u1', name: 'Asha' } };

describe('handing a session to the widget on another website', () => {
  beforeEach(() => localStorage.clear());

  it('takes a session only from an Apex page, and only a well-formed one', () => {
    expect(acceptEmbedSession(message(session, 'https://some-website.example'))).toBe(false);
    expect(acceptEmbedSession(message({ ...session, type: 'other' }))).toBe(false);
    expect(acceptEmbedSession(message({ ...session, token: 5 }))).toBe(false);
    expect(acceptEmbedSession(message({ ...session, user: {} }))).toBe(false);
    expect(localStorage.length).toBe(0);
    expect(acceptEmbedSession(message(session))).toBe(true);
    expect(localStorage.getItem('apex_token')).toBe('t1');
    expect(JSON.parse(localStorage.getItem('apex-auth')!).state).toEqual({ user: session.user, token: 't1', isAuthenticated: true });
  });

  it('addresses the session to Apex itself, so the website around the frame cannot read it', () => {
    const target = { postMessage: jest.fn() } as unknown as Window;
    sendEmbedSession(target, session.user, 't1');
    expect(target.postMessage).toHaveBeenCalledWith({ type: 'apex-embed-session', user: session.user, token: 't1' }, window.location.origin);
  });

  it('lets any website frame the time, never the window that allows it, and nothing else changes', async () => {
    const rules = await require('../next.config.js').headers();
    expect(rules).toEqual([
      { source: '/embed/workday', headers: [{ key: 'Content-Security-Policy', value: 'frame-ancestors *' }] },
      { source: '/embed/connect', headers: [{ key: 'Content-Security-Policy', value: "frame-ancestors 'none'" }, { key: 'X-Frame-Options', value: 'DENY' }] },
    ]);
  });
});
