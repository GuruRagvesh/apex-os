/**
 * WP-20 S4 F-U5 / F-U16: the socket lifecycle and the unchanged non-CRM events.
 */

// The repository has two React copies (root: 18, frontend/node_modules: 19). Testing Library renders with the root one, so the
// code under test is pointed at it too; without this the two element formats do not mix. Test-only, no config or dependency change.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

type Handler = (data?: any) => void;
class FakeSocket {
  handlers = new Map<string, Handler>();
  managerHandlers = new Map<string, Handler>();
  disconnected = false;
  removedAll = false;
  constructor(public auth: any) {}
  on(event: string, handler: Handler) { this.handlers.set(event, handler); return this; }
  removeAllListeners() { this.handlers.clear(); this.removedAll = true; return this; }
  disconnect() { this.disconnected = true; return this; }
  io = {
    on: (event: string, handler: Handler) => { this.managerHandlers.set(event, handler); },
    off: (event: string) => { this.managerHandlers.delete(event); },
  };
  /** Deliver an event the way the transport would, ignoring whether handlers were removed (a late packet). */
  emitLate(event: string, data?: any, saved?: Map<string, Handler>) { (saved ?? this.handlers).get(event)?.(data); }
}
const sockets: FakeSocket[] = [];
const io = jest.fn((_url: string, options: any) => { const socket = new FakeSocket(options.auth.token); sockets.push(socket); return socket; });
const onSocketReconnect = jest.fn();
jest.mock('socket.io-client', () => ({ io: (...args: any[]) => (io as any)(...args) }));
jest.mock('@apex/shared-auth', () => ({ onSocketReconnect: (...args: any[]) => onSocketReconnect(...args) }));

import { useSocket, parseSalesCrmChanged, parseSalesCrmAccessChanged } from '@/hooks/useSocket';
import { useAuthStore } from '@apex/core-identity';

const user = (id: string) => ({ id, email: `${id}@x.test`, name: id, role: { id: 'r', name: 'EMPLOYEE', level: 4 } }) as any;
const signIn = (id: string, token: string) => act(() => { localStorage.setItem('apex_token', token); useAuthStore.setState({ user: user(id), token, isAuthenticated: true }); });
const signOut = () => act(() => { localStorage.removeItem('apex_token'); useAuthStore.setState({ user: null, token: null, isAuthenticated: false }); });

function mount(events: any = {}) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const view = renderHook(({ ev }) => useSocket(ev), { wrapper, initialProps: { ev: events } });
  return { client, ...view };
}

beforeEach(() => {
  jest.clearAllMocks();
  sockets.length = 0;
  localStorage.clear();
  useAuthStore.setState({ user: null, token: null, isAuthenticated: false });
});

describe('F-U5 socket lifecycle', () => {
  it('opens no socket while signed out', () => {
    mount();
    expect(io).not.toHaveBeenCalled();
  });

  it('opens exactly one authenticated socket on sign-in and none extra on ordinary re-renders', () => {
    signIn('u1', 'tok-1');
    const { rerender } = mount();
    expect(io).toHaveBeenCalledTimes(1);
    expect(io.mock.calls[0][1].auth).toEqual({ token: 'tok-1' });
    rerender({ ev: { onNotificationNew: jest.fn() } });
    rerender({ ev: { onNotificationNew: jest.fn() } });
    expect(io).toHaveBeenCalledTimes(1);
    expect(sockets[0].disconnected).toBe(false);
  });

  it('a token change disconnects the old socket, drops its handlers and opens one new authenticated socket', () => {
    signIn('u1', 'tok-1');
    mount();
    signIn('u1', 'tok-2');
    expect(io).toHaveBeenCalledTimes(2);
    expect(sockets[0]).toMatchObject({ disconnected: true, removedAll: true });
    expect(sockets[0].managerHandlers.size).toBe(0);
    expect(sockets[1].auth).toBe('tok-2');
    expect(sockets[1].disconnected).toBe(false);
  });

  it('a user (account) change with the same token also replaces the socket', () => {
    signIn('u1', 'tok-1');
    mount();
    signIn('u2', 'tok-1');
    expect(io).toHaveBeenCalledTimes(2);
    expect(sockets[0].disconnected).toBe(true);
  });

  it('events still delivered by the old socket cannot reach the new session; the new socket can', () => {
    const onNotificationNew = jest.fn();
    const onSalesCrmChanged = jest.fn();
    const onSalesCrmAccessChanged = jest.fn();
    signIn('u1', 'tok-1');
    mount({ onNotificationNew, onSalesCrmChanged, onSalesCrmAccessChanged });
    const oldHandlers = new Map(sockets[0].handlers);
    signIn('u2', 'tok-2');
    const envelope = { v: 1, id: 'e1', n: null, t: ['leads'], p: 0 };
    for (const [event, payload] of [['notification:new', { notification: { id: 'old' } }], ['sales-crm:changed', envelope], ['sales-crm:access-changed', { v: 1 }]] as const) {
      sockets[0].emitLate(event, payload, oldHandlers);
    }
    expect(onNotificationNew).not.toHaveBeenCalled();
    expect(onSalesCrmChanged).not.toHaveBeenCalled();
    expect(onSalesCrmAccessChanged).not.toHaveBeenCalled();
    sockets[1].emitLate('sales-crm:changed', envelope);
    expect(onSalesCrmChanged).toHaveBeenCalledTimes(1);
  });

  it('a reconnect of a retired socket does nothing; a live one reports once', () => {
    signIn('u1', 'tok-1');
    mount();
    const oldReconnect = sockets[0].managerHandlers.get('reconnect')!;
    expect(oldReconnect).toBeDefined();
    signIn('u2', 'tok-2');
    expect(sockets[0].managerHandlers.has('reconnect')).toBe(false); // removed on retire
    oldReconnect();
    expect(onSocketReconnect).not.toHaveBeenCalled();
    sockets[1].managerHandlers.get('reconnect')!();
    expect(onSocketReconnect).toHaveBeenCalledTimes(1);
  });

  it('a live socket reconnect also tells the optional onSocketReconnected callback once; a retired one tells nobody', () => {
    const onSocketReconnected = jest.fn();
    signIn('u1', 'tok-1');
    mount({ onSocketReconnected });
    const oldReconnect = sockets[0].managerHandlers.get('reconnect')!;
    sockets[0].managerHandlers.get('reconnect')!();
    expect(onSocketReconnected).toHaveBeenCalledTimes(1);
    expect(onSocketReconnected).toHaveBeenCalledWith();
    expect(onSocketReconnect).toHaveBeenCalledTimes(1);
    signIn('u2', 'tok-2');
    oldReconnect();
    expect(onSocketReconnected).toHaveBeenCalledTimes(1);
    expect(onSocketReconnect).toHaveBeenCalledTimes(1);
    sockets[1].managerHandlers.get('reconnect')!();
    expect(onSocketReconnected).toHaveBeenCalledTimes(2);
  });

  it('logout disconnects and opens nothing; unmount disconnects', () => {
    signIn('u1', 'tok-1');
    const { unmount } = mount();
    signOut();
    expect(sockets[0].disconnected).toBe(true);
    expect(io).toHaveBeenCalledTimes(1);
    signIn('u3', 'tok-3');
    expect(io).toHaveBeenCalledTimes(2);
    unmount();
    expect(sockets[1].disconnected).toBe(true);
  });

  it('falls back to the stored token before the auth store has one, as before', () => {
    localStorage.setItem('apex_token', 'stored-only');
    mount();
    expect(io).toHaveBeenCalledTimes(1);
    expect(io.mock.calls[0][1].auth).toEqual({ token: 'stored-only' });
  });

  it('keeps the existing connection options and adds no timer', () => {
    const setIntervalSpy = jest.spyOn(globalThis, 'setInterval');
    signIn('u1', 'tok-1');
    mount();
    expect(io.mock.calls[0][1]).toMatchObject({ transports: ['websocket', 'polling'], reconnectionAttempts: Infinity, reconnectionDelay: 2000, reconnectionDelayMax: 30000 });
    expect(setIntervalSpy).not.toHaveBeenCalled();
    setIntervalSpy.mockRestore();
  });
});

describe('F-U16 existing events are unchanged', () => {
  it('forwards ticket, notification and leave events with their payloads untouched, using the latest callbacks without reconnecting', () => {
    signIn('u1', 'tok-1');
    const first = { onTicketCreated: jest.fn(), onTicketStatusChanged: jest.fn(), onNotificationNew: jest.fn(), onLeaveStatusChanged: jest.fn() };
    const { rerender } = mount(first);
    const second = { ...first, onTicketCreated: jest.fn() };
    rerender({ ev: second });
    expect(io).toHaveBeenCalledTimes(1);
    const payloads: Array<[string, any]> = [
      ['ticket:created', { ticket: { id: 't1' } }],
      ['ticket:status_changed', { ticketId: 't1', newStatus: 'DONE', updatedBy: 'u9' }],
      ['notification:new', { notification: { id: 'n1', entityType: 'announcement' } }],
      ['leave:status_changed', { leaveId: 'l1', status: 'APPROVED' }],
    ];
    for (const [event, payload] of payloads) sockets[0].emitLate(event, payload);
    expect(first.onTicketCreated).not.toHaveBeenCalled();
    expect(second.onTicketCreated).toHaveBeenCalledWith(payloads[0][1]);
    expect(first.onTicketStatusChanged).toHaveBeenCalledWith(payloads[1][1]);
    expect(first.onNotificationNew).toHaveBeenCalledWith(payloads[2][1]);
    expect(first.onLeaveStatusChanged).toHaveBeenCalledWith(payloads[3][1]);
  });

  it('changing callback functions alone never reconnects, and the newest callbacks receive the events', () => {
    signIn('u1', 'tok-1');
    const gen = (n: number) => ({ onNotificationNew: jest.fn(), onSalesCrmChanged: jest.fn(), onSalesCrmAccessChanged: jest.fn(), tag: n });
    const g1 = gen(1); const g2 = gen(2); const g3 = gen(3);
    const { rerender } = mount(g1);
    const handlersBefore = [...sockets[0].handlers.entries()];
    rerender({ ev: g2 });
    rerender({ ev: g3 });
    expect(io).toHaveBeenCalledTimes(1);
    expect(sockets[0]).toMatchObject({ disconnected: false, removedAll: false });
    expect([...sockets[0].handlers.entries()]).toEqual(handlersBefore); // not re-subscribed
    sockets[0].emitLate('notification:new', { notification: { id: 'n' } });
    sockets[0].emitLate('sales-crm:changed', { v: 1, id: 'e', n: null, t: ['leads'], p: 0 });
    sockets[0].emitLate('sales-crm:access-changed', { v: 1 });
    for (const stale of [g1, g2]) { expect(stale.onNotificationNew).not.toHaveBeenCalled(); expect(stale.onSalesCrmChanged).not.toHaveBeenCalled(); expect(stale.onSalesCrmAccessChanged).not.toHaveBeenCalled(); }
    expect(g3.onNotificationNew).toHaveBeenCalledTimes(1);
    expect(g3.onSalesCrmChanged).toHaveBeenCalledTimes(1);
    expect(g3.onSalesCrmAccessChanged).toHaveBeenCalledTimes(1);
  });

  it('callbacks passed on the very first render are live before any event, and the hook returns nothing', () => {
    signIn('u1', 'tok-1');
    const first = { onTicketCreated: jest.fn() };
    const { result } = mount(first);
    expect(result.current).toBeUndefined();
    sockets[0].emitLate('ticket:created', { ticket: { id: 't' } });
    expect(first.onTicketCreated).toHaveBeenCalledTimes(1);
  });

  it('missing callbacks are ignored without error', () => {
    signIn('u1', 'tok-1');
    mount();
    expect(() => ['ticket:created', 'notification:new', 'sales-crm:changed', 'sales-crm:access-changed'].forEach((event) => sockets[0].emitLate(event, { v: 1 }))).not.toThrow();
  });
});

describe('F-U5 / S4 negative: the Sales CRM callbacks get the envelope only and create nothing themselves', () => {
  const valid = { v: 1, id: 'evt-1', n: 'notif-1', t: ['leads', 'dashboard'], p: 1 };

  it('passes exactly the five envelope fields; any extra field (title, company, entity id) is dropped', () => {
    const onSalesCrmChanged = jest.fn();
    signIn('u1', 'tok-1');
    mount({ onSalesCrmChanged });
    sockets[0].emitLate('sales-crm:changed', { ...valid, title: 'Acme Corp lead', company: 'Acme', entityId: 'lead-9', notification: { title: 'x' } });
    expect(onSalesCrmChanged).toHaveBeenCalledTimes(1);
    expect(onSalesCrmChanged.mock.calls[0][0]).toEqual(valid);
    expect(Object.keys(onSalesCrmChanged.mock.calls[0][0]).sort()).toEqual(['id', 'n', 'p', 't', 'v']);
    expect(JSON.stringify(onSalesCrmChanged.mock.calls[0][0])).not.toMatch(/Acme|lead-9/);
  });

  it.each([0, 2, 3, -1, 1.5, '1', null, undefined, NaN])('an unknown protocol version (%p) never reaches a callback', (version) => {
    const onSalesCrmChanged = jest.fn();
    const onSalesCrmAccessChanged = jest.fn();
    signIn('u1', 'tok-1');
    mount({ onSalesCrmChanged, onSalesCrmAccessChanged });
    expect(parseSalesCrmChanged({ ...valid, v: version })).toBeNull();
    expect(parseSalesCrmAccessChanged({ v: version })).toBeNull();
    sockets[0].emitLate('sales-crm:changed', { ...valid, v: version });
    sockets[0].emitLate('sales-crm:access-changed', { v: version });
    expect(onSalesCrmChanged).not.toHaveBeenCalled();
    expect(onSalesCrmAccessChanged).not.toHaveBeenCalled();
  });

  it('only version 1 is accepted, and the callback sees v: 1', () => {
    expect(parseSalesCrmChanged(valid)).toEqual(valid);
    expect(parseSalesCrmAccessChanged({ v: 1 })).toEqual({ v: 1 });
    expect(parseSalesCrmAccessChanged({})).toBeNull();
    expect(parseSalesCrmAccessChanged(null)).toBeNull();
  });

  it('access-changed carries only its version', () => {
    const onSalesCrmAccessChanged = jest.fn();
    signIn('u1', 'tok-1');
    mount({ onSalesCrmAccessChanged });
    sockets[0].emitLate('sales-crm:access-changed', { v: 1, userId: 'u9', reason: 'secret' });
    expect(onSalesCrmAccessChanged).toHaveBeenCalledWith({ v: 1 });
  });

  it.each([
    ['null', null], ['a string', 'x'], ['no id', { ...valid, id: undefined }], ['empty id', { ...valid, id: '' }], ['numeric n', { ...valid, n: 5 }],
    ['topics not an array', { ...valid, t: 'leads' }], ['a non-string topic', { ...valid, t: ['leads', { a: 1 }] }], ['p not 0/1', { ...valid, p: 2 }],
    ['too many topics', { ...valid, t: Array.from({ length: 33 }, (_, i) => `t${i}`) }], ['an over-long id', { ...valid, id: 'x'.repeat(101) }],
  ])('a malformed envelope (%s) is dropped before any callback', (_name, payload) => {
    expect(parseSalesCrmChanged(payload)).toBeNull();
    const onSalesCrmChanged = jest.fn();
    signIn('u1', 'tok-1');
    mount({ onSalesCrmChanged });
    sockets[0].emitLate('sales-crm:changed', payload);
    expect(onSalesCrmChanged).not.toHaveBeenCalled();
  });

  it('delivering a CRM envelope never writes to the notification caches or invalidates anything', () => {
    signIn('u1', 'tok-1');
    const onSalesCrmChanged = jest.fn();
    const { client } = mount({ onSalesCrmChanged });
    client.setQueryData(['notifications'], [{ id: 'keep' }]);
    client.setQueryData(['notifications-count'], { count: 4 });
    const setSpy = jest.spyOn(client, 'setQueryData');
    const invalidateSpy = jest.spyOn(client, 'invalidateQueries');
    sockets[0].emitLate('sales-crm:changed', valid);
    sockets[0].emitLate('sales-crm:access-changed', { v: 1 });
    expect(setSpy).not.toHaveBeenCalled();
    expect(invalidateSpy).not.toHaveBeenCalled();
    expect(client.getQueryData(['notifications'])).toEqual([{ id: 'keep' }]);
    expect(client.getQueryData(['notifications-count'])).toEqual({ count: 4 });
  });
});
