/**
 * WP-20 S6: the real Sales CRM workspace (layout + shell + Topbar + injected bell + one socket).
 * Proves exactly one bell and one socket, that the Apex TopBar is not part of it, that CRM rows only open safe targets, and
 * that a recipient event makes the one bell refetch through the normal authorized call.
 */

// Two React copies exist in this repository (root 18, frontend/node_modules 19); see notification-bell.test.tsx.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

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
const push = jest.fn();
const replace = jest.fn();
const apiGet = jest.fn();
const notifications = { getUnreadCount: jest.fn(), getAll: jest.fn(), markRead: jest.fn(), markAllRead: jest.fn() };

jest.mock('socket.io-client', () => ({ io: (...args: any[]) => (ioMock as any)(...args) }));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => '/sales-crm/leads',
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('next/link', () => ({ __esModule: true, default: ({ children, href, ...rest }: any) => <a href={href} {...rest}>{children}</a> }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@apex/shared-auth', () => ({
  api: { get: (...args: any[]) => apiGet(...args), post: jest.fn(), put: jest.fn(), delete: jest.fn(), patch: jest.fn() },
  unwrap: (value: any) => value,
  SALES_CRM_FORBIDDEN_EVENT: 'apex:sales-crm-forbidden',
  onSocketReconnect: jest.fn(),
  pollWhileHealthy: (ms: number) => ms,
}));
jest.mock('../lib/api', () => ({ notificationsApi: { getUnreadCount: (...a: any[]) => notifications.getUnreadCount(...a), getAll: (...a: any[]) => notifications.getAll(...a), markRead: (...a: any[]) => notifications.markRead(...a), markAllRead: (...a: any[]) => notifications.markAllRead(...a) } }));

import SalesCrmLayout from '../app/(workspaces)/sales-crm/layout';
import { useAuthStore } from '@apex/core-identity';
import { useSalesCrmAccess } from '@apex/sales-crm-shared/api';

const user = (id: string) => ({ id, email: `${id}@x.test`, name: 'Asha Rao', designation: 'Account Manager', role: { id: 'r', name: 'EMPLOYEE', level: 4 } }) as any;
const entitlement = {
  hasWorkspaceAccess: true, status: 'ACTIVE', accessSource: 'ROLE', startsAt: null, expiresAt: null, functions: ['SALES', 'PRE_SALES'],
  actions: ['crm.workspace.open', 'leads.view', 'leads.import'], scope: { level: 'OWN', overridden: false }, evaluatedAt: new Date().toISOString(),
};
const row = (over: Record<string, any> = {}) => ({ id: 'n1', title: 'New lead assigned', message: 'A lead was assigned to you.', isRead: false, createdAt: new Date().toISOString(), entityType: 'sales_crm', entityId: 'l1', link: '/sales-crm/leads?leadId=abc123', ...over });

function mountWorkspace() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}><SalesCrmLayout><div data-testid="page">Leads page</div></SalesCrmLayout></QueryClientProvider>);
  return { client, ...view };
}

beforeEach(() => {
  jest.clearAllMocks();
  sockets.length = 0;
  localStorage.clear();
  useSalesCrmAccess.getState().clear();
  localStorage.setItem('apex_token', 'tok-u1');
  useAuthStore.setState({ user: user('u1'), token: 'tok-u1', isAuthenticated: true, hasHydrated: true });
  apiGet.mockImplementation(async () => ({ id: 'u1', salesCrm: entitlement }));
  notifications.getUnreadCount.mockResolvedValue({ count: 2 });
  notifications.getAll.mockResolvedValue([row()]);
  notifications.markRead.mockResolvedValue({});
});

describe('one bell and one socket in the Sales CRM workspace', () => {
  it('renders exactly one bell, in the CRM Topbar, with the Apex TopBar absent', async () => {
    mountWorkspace();
    await screen.findByTestId('page');
    const bells = await screen.findAllByRole('button', { name: /^Notifications/ });
    expect(bells).toHaveLength(1);
    const header = screen.getByRole('banner');
    expect(within(header).getByRole('button', { name: 'Notifications, 2 unread' })).toBe(bells[0]);
    // none of the Apex TopBar's own controls exist here
    expect(screen.queryByText('Search…')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Workday status')).not.toBeInTheDocument();
    expect(screen.queryByText(/Phase 1|Local data|Maintenance at 10 PM/)).not.toBeInTheDocument();
  });

  it('opens exactly one socket for the whole workspace: layout, shell, Topbar and bell together', async () => {
    mountWorkspace();
    await screen.findAllByRole('button', { name: /^Notifications/ });
    fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    expect(ioMock).toHaveBeenCalledTimes(1);
    expect(sockets).toHaveLength(1);
  });

  it('shows the person position, hides access functions, and keeps the import entry for leads.import', async () => {
    mountWorkspace();
    expect(await screen.findByText('Account Manager')).toBeInTheDocument();
    expect(screen.queryByText('Sales, Pre-Sales')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import leads' })).toBeInTheDocument();
  });
});

describe('CRM bell rows in the real workspace', () => {
  const openBell = async () => { fireEvent.click(await screen.findByRole('button', { name: /^Notifications/ })); return screen.findByRole('dialog', { name: 'Notifications' }); };

  it('show the stored fixed copy and open a catalogue target', async () => {
    mountWorkspace();
    const panel = await openBell();
    expect(within(panel).getByText('New lead assigned')).toBeInTheDocument();
    fireEvent.click(within(panel).getByText('New lead assigned'));
    expect(push).toHaveBeenCalledWith('/sales-crm/leads?leadId=abc123');
    expect(notifications.markRead).toHaveBeenCalledWith('n1');
  });

  it.each([['https://evil.test/x'], ['//evil.test'], ['javascript:alert(1)'], ['/sales-crm/unknown'], [null]])('an unsafe stored link (%p) opens the workspace home instead', async (link) => {
    notifications.getAll.mockResolvedValue([row({ link })]);
    mountWorkspace();
    const panel = await openBell();
    fireEvent.click(within(panel).getByText('New lead assigned'));
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith('/sales-crm');
  });

  it('Escape closes the open bell and returns focus to it, inside the workspace too', async () => {
    mountWorkspace();
    const button = await screen.findByRole('button', { name: /^Notifications/ });
    await openBell();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Notifications' })).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('a recipient envelope makes the one bell refetch through the normal call, and shows nothing from the envelope', async () => {
    mountWorkspace();
    await screen.findAllByRole('button', { name: /^Notifications/ });
    await waitFor(() => expect(notifications.getUnreadCount).toHaveBeenCalledTimes(1));
    notifications.getUnreadCount.mockClear();
    notifications.getUnreadCount.mockResolvedValue({ count: 3 });
    act(() => { sockets[0].handlers.get('sales-crm:changed')?.({ v: 1, id: 'evt-1', n: 'apex-9', t: ['leads'], p: 0, title: 'Acme Corp', company: 'Acme' }); });
    await waitFor(() => expect(notifications.getUnreadCount).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(await screen.findByRole('button', { name: 'Notifications, 3 unread' })).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(/Acme/);
  });
});
