/**
 * WP-20 S4 F-U2 / F-U16: the extracted notification bell and the TopBar that renders it.
 * The bell must behave exactly as the inline one did; the `notification:new` handler must be unchanged.
 */

// The repository has two React copies (root: 18, frontend/node_modules: 19). Testing Library renders with the root one, so the
// code under test is pointed at it too; without this the two element formats do not mix. Test-only, no config or dependency change.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import React from 'react';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const push = jest.fn();
const pollWhileHealthy = jest.fn((ms: number) => ms);
const toast = jest.fn();
const refresh = jest.fn();

// The bell's "To approve" meeting tab has its own query; these tests cover the notifications list.
jest.mock('../components/workday/MeetingInviteCenter', () => ({ useMeetingApprovals: () => ({ data: [] }), MeetingApprovalsList: () => null }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
jest.mock('@apex/shared-auth', () => ({ pollWhileHealthy: (ms: number) => pollWhileHealthy(ms), onSocketReconnect: jest.fn() }));
jest.mock('@apex/shared-utilities', () => ({ formatRelativeTime: () => '2 min ago' }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: (...args: any[]) => toast(...args) }));
jest.mock('@apex/sales-crm-shared/api', () => ({
  useSalesCrmAccess: { getState: () => ({ refresh }) },
  // the real safe-target rules, so the bell is tested against them and not against a stand-in
  ...jest.requireActual('../../platforms/business/sales-crm/shared/frontend/api/sales-crm-realtime'),
}));
jest.mock('../lib/api', () => ({
  notificationsApi: { getUnreadCount: jest.fn(), getAll: jest.fn(), markRead: jest.fn(), markAllRead: jest.fn() },
  workdayApi: { getToday: jest.fn(async () => ({ session: { status: 'WORKING' } })) },
}));

import { NotificationBell, handleApexNotificationNew } from '@/components/notifications/NotificationBell';
import { useAuthStore } from '@apex/core-identity';
import { notificationsApi } from '../lib/api';

const api = notificationsApi as unknown as Record<'getUnreadCount' | 'getAll' | 'markRead' | 'markAllRead', jest.Mock>;

const row = (over: Record<string, any> = {}) => ({ id: 'n1', title: 'Title one', message: 'Message one', isRead: false, createdAt: new Date().toISOString(), entityType: null, entityId: null, link: null, ...over });

function mount(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const view = render(<QueryClientProvider client={client}><NotificationBell /></QueryClientProvider>);
  return { client, ...view };
}
const openPanel = async () => { fireEvent.click(screen.getAllByRole('button')[0]); await screen.findByText('Notifications'); };

beforeEach(() => {
  jest.clearAllMocks();
  api.getUnreadCount.mockResolvedValue({ count: 3 });
  api.getAll.mockResolvedValue([row(), row({ id: 'n2', title: 'Title two', message: 'Message two', isRead: true })]);
  api.markRead.mockResolvedValue({});
  api.markAllRead.mockResolvedValue({});
});

describe('F-U2 NotificationBell behaves as the inline bell did', () => {
  it('shows the unread count badge, capped at 9+', async () => {
    mount();
    expect(await screen.findByText('3')).toBeInTheDocument();
    api.getUnreadCount.mockResolvedValue({ count: 25 });
    const second = mount();
    expect(await screen.findByText('9+')).toBeInTheDocument();
    second.unmount();
  });

  it('shows no badge when nothing is unread', async () => {
    api.getUnreadCount.mockResolvedValue({ count: 0 });
    mount();
    await waitFor(() => expect(api.getUnreadCount).toHaveBeenCalled());
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  it('opens the list with title, message and relative time; unread rows differ from read rows', async () => {
    mount();
    await openPanel();
    expect(await screen.findByText('Title one')).toBeInTheDocument();
    expect(screen.getByText('Message two')).toBeInTheDocument();
    expect(screen.getAllByText('2 min ago')).toHaveLength(2);
  });

  it('accepts both response shapes: a bare array and { notifications }', async () => {
    api.getAll.mockResolvedValue({ notifications: [row({ title: 'Wrapped' })], total: 1 });
    mount();
    await openPanel();
    expect(await screen.findByText('Wrapped')).toBeInTheDocument();
  });

  it('shows the loading spinner then the empty state', async () => {
    let resolve!: (value: any) => void;
    api.getAll.mockReturnValue(new Promise((r) => { resolve = r; }));
    const { container } = mount();
    await openPanel();
    expect(container.querySelector('.animate-spin')).toBeInTheDocument();
    await act(async () => { resolve([]); });
    expect(await screen.findByText("You're all caught up")).toBeInTheDocument();
    expect(screen.getByText('No new notifications')).toBeInTheDocument();
  });

  it.each([
    ['ticket', { entityType: 'TICKET', entityId: 't9' }, '/tickets/t9'],
    ['project', { entityType: 'PROJECT', entityId: 'p9' }, '/projects/p9'],
    ['leave', { entityType: 'LEAVE' }, '/leave'],
    ['plain link', { link: '/attendance/reviews' }, '/attendance/reviews'],
    ['a Sales CRM link the server built', { entityType: 'sales_crm', link: '/sales-crm/leads?leadId=abc' }, '/sales-crm/leads?leadId=abc'],
  ])('clicking a %s row marks it read, navigates and closes the panel', async (_name, extra, href) => {
    api.getAll.mockResolvedValue([row(extra)]);
    mount();
    await openPanel();
    fireEvent.click(await screen.findByText('Title one'));
    expect(api.markRead).toHaveBeenCalledWith('n1');
    expect(push).toHaveBeenCalledWith(href);
    await waitFor(() => expect(screen.queryByText('Notifications')).not.toBeInTheDocument());
  });

  it('a row with no target is marked read but never navigates; a read row is not marked again', async () => {
    api.getAll.mockResolvedValue([row(), row({ id: 'n2', title: 'Already read', isRead: true })]);
    mount();
    await openPanel();
    fireEvent.click(await screen.findByText('Title one'));
    fireEvent.click(screen.getByText('Already read'));
    expect(api.markRead).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByText('Notifications')).toBeInTheDocument();
  });

  it('marking a row read refreshes the count and the list', async () => {
    const { client } = mount();
    const spy = jest.spyOn(client, 'invalidateQueries');
    await openPanel();
    fireEvent.click(await screen.findByText('Title one'));
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['notifications-count'] }));
    expect(spy).toHaveBeenCalledWith({ queryKey: ['notifications'] });
  });

  it('mark all read calls the API once and refreshes; the button is hidden when nothing is unread', async () => {
    const { client } = mount();
    const spy = jest.spyOn(client, 'invalidateQueries');
    await openPanel();
    fireEvent.click(await screen.findByText('Mark all read'));
    await waitFor(() => expect(api.markAllRead).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['notifications'] }));
  });

  it('hides mark-all-read at zero unread, and Close shuts the panel', async () => {
    api.getUnreadCount.mockResolvedValue({ count: 0 });
    mount();
    await openPanel();
    expect(screen.queryByText('Mark all read')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Close'));
    expect(screen.queryByText('Notifications')).not.toBeInTheDocument();
  });

  it('polls the count every 15 s, and the list and the shared workday query every 60 s, through the backoff helper', async () => {
    mount();
    await waitFor(() => expect(api.getAll).toHaveBeenCalled());
    expect(pollWhileHealthy.mock.calls.slice(0, 3).map(([ms]) => ms).sort((a, b) => a - b)).toEqual([15000, 60000, 60000]);
    expect(api.getUnreadCount).toHaveBeenCalledTimes(1);
    expect(api.getAll).toHaveBeenCalledTimes(1);
  });

  it('opens no socket and starts no timer of its own: the only intervals are the two existing polls', () => {
    const setIntervalSpy = jest.spyOn(globalThis, 'setInterval');
    mount();
    const delays = setIntervalSpy.mock.calls.map((call) => call[1]).filter((delay) => typeof delay === 'number' && delay >= 1000);
    expect(delays.every((delay) => delay === 15000 || delay === 60000)).toBe(true);
    setIntervalSpy.mockRestore();
    const source = readFileSync(join(__dirname, '..', 'components', 'notifications', 'NotificationBell.tsx'), 'utf8');
    expect(source).not.toMatch(/socket\.io|useSocket|setInterval|window\.location|window\.open|dangerouslySetInnerHTML/);
  });
});

// Since the notification-cards redesign (4 Dec 2026) the TopBar draws the one bell itself (with the
// Notifications / Approvals / Achievements tabs) and only reuses the shared socket handler.
describe('F-U2 the TopBar holds exactly one bell', () => {
  const read = (...parts: string[]) => readFileSync(join(__dirname, '..', ...parts), 'utf8');

  it('TopBar draws exactly one bell, reuses the shared socket handler, and mounts no second NotificationBell', () => {
    const source = read('components', 'layout', 'topbar.tsx');
    expect(source.match(/<Bell\b/g)).toHaveLength(1);
    expect(source).toMatch(/handleApexNotificationNew/);
    expect(source).not.toMatch(/<NotificationBell/);
  });

  it('NotificationBell has exactly one implementation in the frontend', () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === '.next' || name === '__tests__') continue;
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(name) && /export function NotificationBell\b/.test(readFileSync(full, 'utf8'))) hits.push(full.replace(join(__dirname, '..'), ''));
      }
    };
    for (const dir of ['components', 'app', 'hooks']) walk(join(__dirname, '..', dir));
    expect(hits).toEqual([join('', 'components', 'notifications', 'NotificationBell.tsx').replace(/^/, require('path').sep)]);
  });
});

describe('F-U16 handleApexNotificationNew is the unchanged notification:new behaviour', () => {
  const client = () => new QueryClient();
  beforeEach(() => useAuthStore.setState({ user: { id: 'u-me' } as any }));

  it('bumps the count, prepends to a loaded list as unread, and toasts the title', () => {
    const qc = client();
    qc.setQueryData(['notifications-count'], { count: 2 });
    qc.setQueryData(['notifications'], [row({ id: 'old' })]);
    handleApexNotificationNew(qc, { id: 'new', title: 'Fresh', message: 'm' });
    expect(qc.getQueryData(['notifications-count'])).toEqual({ count: 3 });
    expect((qc.getQueryData(['notifications']) as any[]).map((r) => r.id)).toEqual(['new', 'old']);
    expect((qc.getQueryData(['notifications']) as any[])[0].isRead).toBe(false);
    expect(toast).toHaveBeenCalledWith('Fresh', { icon: '🔔', duration: 4000, style: { fontSize: '13px' } });
  });

  it('starts the count at 1, leaves a list that is not an array alone, and uses the default toast title', () => {
    const qc = client();
    qc.setQueryData(['notifications'], { notifications: [] });
    handleApexNotificationNew(qc, { id: 'x' });
    expect(qc.getQueryData(['notifications-count'])).toEqual({ count: 1 });
    expect(qc.getQueryData(['notifications'])).toEqual({ notifications: [] });
    expect(toast).toHaveBeenCalledWith('New notification', expect.any(Object));
  });

  it('SalesCrmAccess re-reads the entitlement for the signed-in user; announcements refresh their two queries', () => {
    const qc = client();
    const spy = jest.spyOn(qc, 'invalidateQueries');
    handleApexNotificationNew(qc, { id: 'a', title: 'Access', entityType: 'SalesCrmAccess' });
    expect(refresh).toHaveBeenCalledWith('u-me');
    expect(spy).not.toHaveBeenCalled();
    handleApexNotificationNew(qc, { id: 'b', title: 'News', entityType: 'announcement' });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['current-announcements'] });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['home-carousel'] });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('an ordinary notification triggers neither side effect', () => {
    const qc = client();
    const spy = jest.spyOn(qc, 'invalidateQueries');
    handleApexNotificationNew(qc, { id: 'c', title: 'Plain', entityType: 'TICKET' });
    expect(spy).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('S6 keyboard and assistive-technology semantics (both variants)', () => {
  const mountVariant = (variant?: 'apex' | 'crm') => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(<QueryClientProvider client={client}><NotificationBell {...(variant ? { variant } : {})} /></QueryClientProvider>);
  };

  it.each([[undefined], ['apex'], ['crm']] as const)('the button announces the unread count and controls a non-modal dialog (%s)', async (variant) => {
    mountVariant(variant as any);
    const button = await screen.findByRole('button', { name: /^Notifications, 3 unread/ });
    expect(button).toHaveAttribute('aria-haspopup', 'dialog');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('aria-controls');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAttribute('id', button.getAttribute('aria-controls'));
    expect(dialog).toHaveAttribute('aria-modal', 'false');
    const heading = screen.getByRole('heading', { name: 'Notifications' });
    expect(dialog).toHaveAttribute('aria-labelledby', heading.id);
  });

  it('with nothing unread the button announces no count', async () => {
    api.getUnreadCount.mockResolvedValue({ count: 0 });
    mountVariant();
    expect(await screen.findByRole('button', { name: /^Notifications(\.|$)/ })).toBeInTheDocument();
  });

  it('Escape closes the panel and returns focus to the bell', async () => {
    mountVariant('crm');
    const button = await screen.findByRole('button', { name: /^Notifications/ });
    fireEvent.click(button);
    await screen.findByRole('dialog');
    (screen.getByText('Mark all read') as HTMLElement).focus();
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('a press outside closes the panel; a press inside does not', async () => {
    mountVariant();
    fireEvent.click(await screen.findByRole('button', { name: /^Notifications/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.mouseDown(dialog);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closing the panel with Close returns focus to the bell; the Escape and outside listeners are removed afterwards', async () => {
    const remove = jest.spyOn(document, 'removeEventListener');
    mountVariant();
    const button = await screen.findByRole('button', { name: /^Notifications/ });
    fireEvent.click(button);
    fireEvent.click(await screen.findByText('Close'));
    expect(button).toHaveFocus();
    expect(remove.mock.calls.map(([type]) => type)).toEqual(expect.arrayContaining(['keydown', 'mousedown']));
    remove.mockRestore();
  });

  it('rows are operable from the keyboard with Enter and Space, and are focusable', async () => {
    api.getAll.mockResolvedValue([row({ link: '/attendance/reviews' }), row({ id: 'n2', title: 'Second', isRead: true, link: '/leave' })]);
    mountVariant();
    fireEvent.click(await screen.findByRole('button', { name: /^Notifications/ }));
    const first = (await screen.findByText('Title one')).closest('[role="button"]') as HTMLElement;
    expect(first).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(first, { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/attendance/reviews');
    expect(api.markRead).toHaveBeenCalledWith('n1');
    fireEvent.click(await screen.findByRole('button', { name: /^Notifications/ }));
    const second = (await screen.findByText('Second')).closest('[role="button"]') as HTMLElement;
    fireEvent.keyDown(second, { key: ' ' });
    expect(push).toHaveBeenCalledWith('/leave');
    fireEvent.keyDown(second, { key: 'a' });
    expect(push).toHaveBeenCalledTimes(2);
  });
});

describe('S6 Sales CRM rows open only safe targets', () => {
  const open = async (rows: any[]) => {
    api.getAll.mockResolvedValue(rows);
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><NotificationBell variant="crm" /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('button', { name: /^Notifications/ }));
  };
  const crmRow = (link: any, over: Record<string, any> = {}) => row({ entityType: 'sales_crm', link, ...over });

  it.each([
    ['/sales-crm/leads?leadId=abc123&tab=followup'],
    ['/sales-crm/requirements-sourcing/abc123'],
    ['/sales-crm/dashboard'],
  ])('a catalogue target (%s) is opened as is', async (link) => {
    await open([crmRow(link)]);
    fireEvent.click(await screen.findByText('Title one'));
    expect(push).toHaveBeenCalledWith(link);
  });

  it.each([
    ['an external URL', 'https://evil.test/x'],
    ['a protocol-relative URL', '//evil.test'],
    ['javascript:', 'javascript:alert(1)'],
    ['an unknown CRM path', '/sales-crm/admin'],
    ['an Apex page', '/dashboard'],
    ['an unknown query key', '/sales-crm/leads?next=/login'],
    ['a missing link', null],
    ['an empty link', ''],
  ])('%s falls back to the workspace home', async (_label, link) => {
    await open([crmRow(link)]);
    fireEvent.click(await screen.findByText('Title one'));
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith('/sales-crm');
  });

  it('a CRM row still marks itself read and closes the panel', async () => {
    await open([crmRow('/sales-crm/dashboard')]);
    fireEvent.click(await screen.findByText('Title one'));
    expect(api.markRead).toHaveBeenCalledWith('n1');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('non-CRM rows route exactly as before, whatever the variant', async () => {
    await open([row({ id: 'a', entityType: 'TICKET', entityId: 't1', title: 'A' }), row({ id: 'b', link: '/attendance/reviews', title: 'B' })]);
    fireEvent.click(await screen.findByText('A'));
    expect(push).toHaveBeenLastCalledWith('/tickets/t1');
  });
});

describe('S7 touch-sized controls in the Sales CRM variant', () => {
  const mountVariant = (variant: 'apex' | 'crm') => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><NotificationBell variant={variant} /></QueryClientProvider>);

  it('the CRM bell button takes its size from the shell variable, which the shell sets to 44px below 1024px', async () => {
    mountVariant('crm');
    const button = await screen.findByRole('button', { name: /^Notifications/ });
    expect(button.style.width).toBe('var(--control-size, 36px)');
    expect(button.style.height).toBe('var(--control-size, 36px)');
  });

  it('the CRM panel actions are as tall as that control, and rows are at least that tall', async () => {
    mountVariant('crm');
    fireEvent.click(await screen.findByRole('button', { name: /^Notifications/ }));
    const markAll = await screen.findByText('Mark all read');
    expect((markAll.closest('button') as HTMLElement).style.minHeight).toBe('var(--control-size, 36px)');
    expect((screen.getByText('Close') as HTMLElement).style.minHeight).toBe('var(--control-size, 36px)');
    const row = (await screen.findByText('Title one')).closest('[role="button"]') as HTMLElement;
    expect(row.style.minHeight).toBe('var(--control-size, 36px)');
  });

  it('the Apex variant is untouched: no shell variable anywhere in its controls', async () => {
    mountVariant('apex');
    const button = await screen.findByRole('button', { name: /^Notifications/ });
    expect(button.style.width).toBe('');
    fireEvent.click(button);
    await screen.findByText('Mark all read');
    expect(document.body.innerHTML).not.toContain('--control-size');
  });
});
