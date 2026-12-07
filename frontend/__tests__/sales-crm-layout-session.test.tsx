/**
 * WP-20 S5: the Sales CRM workspace layout, with the real realtime helper, the real session guard, the real entitlement
 * store and the real useSocket; only the network, the socket transport and the shell chrome are replaced.
 *   F-U1  exactly one io() socket for the workspace
 *   F-U4  account switch removes every CRM query, keeps unrelated ones, drops the previous user's events
 *   F-U6  a forged or inaccessible-record event renders nothing and only re-runs authorized reads; a refusal follows the guard path
 *   F-U9  revocation with a CRM dialog open closes it, removes CRM data and leaves for /dashboard
 *   F-U13 reconnect: at most one CRM-wide refetch and one entitlement refresh per 30 s, with no new interval timer
 */

// Two React copies exist in this repository (root 18, frontend/node_modules 19); see notification-bell.test.tsx.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import React from 'react';
import { readFileSync } from 'fs';
import { join } from 'path';
import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';

type Handler = (data?: any) => void;
class FakeSocket {
  handlers = new Map<string, Handler>();
  managerHandlers = new Map<string, Handler>();
  disconnected = false;
  constructor(public auth: any) {}
  on(event: string, handler: Handler) { this.handlers.set(event, handler); return this; }
  removeAllListeners() { this.handlers.clear(); return this; }
  disconnect() { this.disconnected = true; return this; }
  io = { on: (event: string, handler: Handler) => { this.managerHandlers.set(event, handler); }, off: (event: string) => { this.managerHandlers.delete(event); } };
}
const sockets: FakeSocket[] = [];
const ioMock = jest.fn((_url: string, options: any) => { const socket = new FakeSocket(options.auth.token); sockets.push(socket); return socket; });
const replace = jest.fn();
const toast = jest.fn();
const apiGet = jest.fn();
const onSocketReconnect = jest.fn();

jest.mock('socket.io-client', () => ({ io: (...args: any[]) => (ioMock as any)(...args) }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ replace, push: jest.fn() }), usePathname: () => '/sales-crm/leads' }));
jest.mock('next/link', () => ({ __esModule: true, default: ({ children, href }: any) => <a href={href}>{children}</a> }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: (...args: any[]) => toast(...args) }));
jest.mock('@apex/shared-auth', () => ({
  api: { get: (...args: any[]) => apiGet(...args), post: jest.fn(), put: jest.fn(), delete: jest.fn(), patch: jest.fn() },
  unwrap: (value: any) => value,
  SALES_CRM_FORBIDDEN_EVENT: 'apex:sales-crm-forbidden',
  onSocketReconnect: (...args: any[]) => onSocketReconnect(...args),
  pollWhileHealthy: (ms: number) => ms,
}));
// The real guard and route helpers, with the shell chrome replaced by a plain container.
jest.mock('@apex/sales-crm-shell', () => {
  const guard = jest.requireActual('../../platforms/business/sales-crm/shell/frontend/lib/use-session-guard');
  const routes = jest.requireActual('../../platforms/business/sales-crm/shell/frontend/lib/crm-routes');
  const { getPaletteSnapshot, getServerPaletteSnapshot, subscribeToPalette } = jest.requireActual('../../platforms/business/sales-crm/shell/frontend/lib/theme');
  return { ...guard, ...routes, getPaletteSnapshot, getServerPaletteSnapshot, subscribeToPalette, SalesCrmShell: ({ children }: any) => <div data-testid="shell">{children}</div> };
});

import SalesCrmLayout from '../app/(workspaces)/sales-crm/layout';
import { useAuthStore } from '@apex/core-identity';
import { useSalesCrmAccess } from '@apex/sales-crm-shared/api';

const user = (id: string) => ({ id, email: `${id}@x.test`, name: id, role: { id: 'r', name: 'EMPLOYEE', level: 4 } }) as any;
const entitlement = (granted: boolean) => ({
  hasWorkspaceAccess: granted, status: granted ? 'ACTIVE' : 'EXPLICIT_DENY', accessSource: 'ROLE', startsAt: null, expiresAt: null,
  functions: granted ? ['SALES'] : [], actions: granted ? ['crm.workspace.open', 'leads.view'] : [], scope: { level: 'OWN', overridden: false }, evaluatedAt: new Date().toISOString(),
});
let granted = true;
const UI_PREFERENCES = { apexMode: 'light', theme: 'dark', 'salescrm:theme': 'dark' };

let leadReads: jest.Mock;
function Probe() {
  const result = useQuery({ queryKey: ['sales-crm', 'leads', 'u1'], queryFn: () => leadReads(), staleTime: 60_000 });
  return <div><div role="dialog">Open CRM dialog</div><span data-testid="probe">{result.isSuccess ? 'loaded' : 'loading'}</span></div>;
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const view = render(<QueryClientProvider client={client}><SalesCrmLayout><Probe /></SalesCrmLayout></QueryClientProvider>);
  return { client, ...view };
}
const signIn = (id: string, token = `tok-${id}`) => act(() => { localStorage.setItem('apex_token', token); useAuthStore.setState({ user: user(id), token, isAuthenticated: true, hasHydrated: true }); });
const emit = (socket: FakeSocket, event: string, data: any) => act(() => { socket.handlers.get(event)?.(data); });
const crmQueries = (client: QueryClient) => client.getQueryCache().findAll({ queryKey: ['sales-crm'] });
const ready = async () => { await screen.findByTestId('shell'); await waitFor(() => expect(screen.getByTestId('probe')).toHaveTextContent('loaded')); };

beforeEach(() => {
  jest.clearAllMocks();
  sockets.length = 0;
  granted = true;
  leadReads = jest.fn(async () => ({ rows: [] }));
  localStorage.clear();
  Object.entries(UI_PREFERENCES).forEach(([key, value]) => localStorage.setItem(key, value));
  useSalesCrmAccess.getState().clear();
  useAuthStore.setState({ user: null, token: null, isAuthenticated: false, hasHydrated: true });
  apiGet.mockImplementation(async (url: string) => {
    if (url !== '/auth/me') throw new Error(`unexpected GET ${url}`);
    const id = useAuthStore.getState().user?.id;
    return { id, salesCrm: entitlement(granted) };
  });
});

describe('F-U1 one socket for the workspace', () => {
  it('creates exactly one io() socket, and re-renders and CRM events do not add another', async () => {
    signIn('u1');
    const { rerender, client } = mount();
    await ready();
    expect(ioMock).toHaveBeenCalledTimes(1);
    expect(sockets[0].auth).toBe('tok-u1');
    rerender(<QueryClientProvider client={client}><SalesCrmLayout><Probe /></SalesCrmLayout></QueryClientProvider>);
    emit(sockets[0], 'sales-crm:changed', { v: 1, id: 'e1', n: null, t: ['leads'], p: 0 });
    expect(ioMock).toHaveBeenCalledTimes(1);
    expect(sockets[0].disconnected).toBe(false);
  });

  it('the layout calls useSocket once and nothing else in the workspace opens a socket', () => {
    const read = (...parts: string[]) => readFileSync(join(__dirname, '..', ...parts), 'utf8');
    expect(read('app', '(workspaces)', 'sales-crm', 'layout.tsx').match(/useSocket\(/g)).toHaveLength(1);
    const { readdirSync, statSync } = require('fs');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === '__tests__' || name === '.next') continue;
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(name) && /socket\.io-client|useSocket\(|\bio\(/.test(readFileSync(full, 'utf8'))) offenders.push(full);
      }
    };
    walk(join(__dirname, '..', '..', 'platforms', 'business', 'sales-crm'));
    expect(offenders).toEqual([]);
    expect(read('components', 'notifications', 'NotificationBell.tsx')).not.toMatch(/socket\.io-client|useSocket\(/);
  });

  it('adds no interval timer of its own', async () => {
    const spy = jest.spyOn(globalThis, 'setInterval');
    signIn('u1');
    mount();
    await ready();
    emit(sockets[0], 'sales-crm:changed', { v: 1, id: 'e1', n: null, t: ['leads', 'dashboard'], p: 0 });
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(spy.mock.calls.filter(([, delay]) => delay !== 50 /* Testing Library's own polling */)).toEqual([]);
    spy.mockRestore();
  });
});

describe('F-U4 account switch and logout', () => {
  it('removes every CRM query, keeps unrelated ones, replaces the socket and ignores the previous user\'s events', async () => {
    signIn('u1');
    const { client } = mount();
    await ready();
    client.setQueryData(['sales-crm', 'clients', 'u1', '', 1], { rows: ['Secret'] });
    client.setQueryData(['tickets', 'u1'], { rows: [1] });
    client.setQueryData(['notifications'], [{ id: 'n' }]);
    expect(crmQueries(client).length).toBeGreaterThan(1);
    const oldHandlers = new Map(sockets[0].handlers);
    leadReads.mockClear();

    signIn('u2');
    await waitFor(() => expect(crmQueries(client)).toHaveLength(0));
    expect(client.getQueryData(['tickets', 'u1'])).toEqual({ rows: [1] });
    expect(client.getQueryData(['notifications'])).toEqual([{ id: 'n' }]);
    expect(ioMock).toHaveBeenCalledTimes(2);
    expect(sockets[0].disconnected).toBe(true);
    expect(sockets[1].auth).toBe('tok-u2');

    // an event still delivered by the old account's socket does nothing at all
    await act(async () => { oldHandlers.get('sales-crm:changed')?.({ v: 1, id: 'late', n: 'n1', t: ['leads', 'database'], p: 1 }); await new Promise((r) => setTimeout(r, 300)); });
    expect(leadReads).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    expect(screen.queryByText('Secret')).not.toBeInTheDocument();
  });

  it('never shows the previous account\'s CRM data while the new account\'s access is being checked', async () => {
    signIn('u1');
    mount();
    await ready();
    let release!: (value: any) => void;
    apiGet.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    signIn('u2');
    await waitFor(() => expect(screen.queryByTestId('probe')).not.toBeInTheDocument());
    expect(screen.queryByText('Open CRM dialog')).not.toBeInTheDocument();
    await act(async () => { release({ id: 'u2', salesCrm: entitlement(true) }); });
    await screen.findByTestId('shell');
  });

  it('logout clears the CRM queries and leaves other data and UI preferences alone', async () => {
    signIn('u1');
    const { client } = mount();
    await ready();
    client.setQueryData(['tickets'], { rows: [1] });
    act(() => { localStorage.removeItem('apex_token'); useAuthStore.setState({ user: null, token: null, isAuthenticated: false }); });
    await waitFor(() => expect(crmQueries(client)).toHaveLength(0));
    expect(client.getQueryData(['tickets'])).toEqual({ rows: [1] });
    for (const [key, value] of Object.entries(UI_PREFERENCES)) expect(localStorage.getItem(key)).toBe(value);
    expect(sockets[0].disconnected).toBe(true);
  });
});

describe('F-U6 forged and inaccessible-record events', () => {
  it('render nothing from the payload; they only re-run the authorized read', async () => {
    signIn('u1');
    mount();
    await ready();
    leadReads.mockClear();
    emit(sockets[0], 'sales-crm:changed', { v: 1, id: 'forged-1', n: null, t: ['leads'], p: 0, title: 'Acme Corp renewal', company: 'Acme', entityId: 'lead-77', message: 'Secret deal' });
    await waitFor(() => expect(leadReads).toHaveBeenCalledTimes(1)); // the re-authorized read, nothing else
    expect(screen.queryByText(/Acme|Secret deal|lead-77/)).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(/Acme|Secret deal|lead-77/);
    expect(toast).not.toHaveBeenCalled();
  });

  it('a malformed or wrong-version envelope does not even reach the read', async () => {
    signIn('u1');
    mount();
    await ready();
    leadReads.mockClear();
    emit(sockets[0], 'sales-crm:changed', { v: 2, id: 'x', n: null, t: ['leads'], p: 0 });
    emit(sockets[0], 'sales-crm:changed', { v: 1, id: 'y', n: null, t: 'leads', p: 0 });
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(leadReads).not.toHaveBeenCalled();
  });

  it('when the record is no longer reachable the refusal follows the guard path out of the workspace', async () => {
    signIn('u1');
    const { client } = mount();
    await ready();
    granted = false; // the backend now answers "no workspace access"
    act(() => { window.dispatchEvent(new CustomEvent('apex:sales-crm-forbidden', { detail: { code: 'SALES_CRM_ACCESS_DENIED' } })); });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
    expect(crmQueries(client)).toHaveLength(0);
    expect(screen.queryByTestId('probe')).not.toBeInTheDocument();
  });
});

describe('F-U9 revocation', () => {
  it('with a CRM dialog open: closes it, removes the CRM data and sends the person to /dashboard once', async () => {
    signIn('u1');
    const { client } = mount();
    await ready();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    granted = false;
    emit(sockets[0], 'sales-crm:access-changed', { v: 1 });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(crmQueries(client)).toHaveLength(0));
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('Apex OS Home'), expect.objectContaining({ id: 'sales-crm-access-ended' }));
    // another event for the same revocation does not navigate twice
    emit(sockets[0], 'sales-crm:access-changed', { v: 1 });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(replace.mock.calls.filter(([href]) => href === '/dashboard')).toHaveLength(1);
  });

  it('access that is still granted stays in the workspace and re-runs the on-screen reads', async () => {
    signIn('u1');
    mount();
    await ready();
    leadReads.mockClear();
    emit(sockets[0], 'sales-crm:access-changed', { v: 1 });
    await waitFor(() => expect(leadReads).toHaveBeenCalledTimes(1));
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('a failed entitlement check keeps the person where they are (fail closed on the server)', async () => {
    signIn('u1');
    mount();
    await ready();
    apiGet.mockRejectedValueOnce(new Error('network down'));
    emit(sockets[0], 'sales-crm:access-changed', { v: 1 });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(replace).not.toHaveBeenCalledWith('/dashboard');
  });

  it('an access-changed event for a previous account is ignored after the switch', async () => {
    signIn('u1');
    mount();
    await ready();
    const oldHandlers = new Map(sockets[0].handlers);
    signIn('u2');
    await screen.findByTestId('shell');
    granted = false;
    const before = apiGet.mock.calls.length;
    await act(async () => { oldHandlers.get('sales-crm:access-changed')?.({ v: 1 }); await new Promise((r) => setTimeout(r, 50)); });
    expect(apiGet.mock.calls.length).toBe(before);
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('F-U13 reconnect recovery in the workspace', () => {
  it('refetches the on-screen CRM reads and the entitlement once, then not again inside 30 s', async () => {
    signIn('u1');
    mount();
    await ready();
    const real = Date.now();
    let offset = 0;
    const nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => real + offset);
    leadReads.mockClear();
    apiGet.mockClear();
    const reconnect = () => act(async () => { sockets[0].managerHandlers.get('reconnect')?.(); await new Promise((r) => setTimeout(r, 20)); });
    await reconnect();
    expect(leadReads).toHaveBeenCalledTimes(1);
    expect(apiGet.mock.calls.filter(([url]) => url === '/auth/me')).toHaveLength(1);
    expect(onSocketReconnect).toHaveBeenCalledTimes(1); // the existing coordinator is still told

    offset = 29_000;
    await reconnect();
    await reconnect();
    expect(leadReads).toHaveBeenCalledTimes(1);
    expect(apiGet.mock.calls.filter(([url]) => url === '/auth/me')).toHaveLength(1);

    offset = 31_000;
    await reconnect();
    expect(leadReads).toHaveBeenCalledTimes(2);
    expect(apiGet.mock.calls.filter(([url]) => url === '/auth/me')).toHaveLength(2);
    nowSpy.mockRestore();
  });
});
