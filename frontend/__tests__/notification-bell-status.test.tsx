/** The bell shows the work status by colour and rings while anything is unread. */

// Two React copies exist in this repository (root 18, frontend/node_modules 19); see notification-bell.test.tsx.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import React from 'react';
import { readFileSync } from 'fs';
import { join } from 'path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

jest.mock('../components/workday/MeetingInviteCenter', () => ({ useMeetingApprovals: () => ({ data: [] }), MeetingApprovalsList: () => null }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@apex/shared-auth', () => ({ pollWhileHealthy: (ms: number) => ms, onSocketReconnect: jest.fn() }));
jest.mock('@apex/shared-utilities', () => ({ formatRelativeTime: () => 'now' }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@apex/sales-crm-shared/api', () => ({ useSalesCrmAccess: { getState: () => ({ refresh: jest.fn() }) }, isSafeCrmTarget: () => true, SALES_CRM_HOME: '/sales-crm' }));
jest.mock('../lib/api', () => ({
  notificationsApi: { getUnreadCount: jest.fn(), getAll: jest.fn(), markRead: jest.fn(), markAllRead: jest.fn() },
  workdayApi: { getToday: jest.fn() },
}));

import { NotificationBell, handleApexNotificationNew } from '@/components/notifications/NotificationBell';
import { useAuthStore } from '@apex/core-identity';
import { notificationsApi, workdayApi } from '../lib/api';

const api = notificationsApi as unknown as Record<string, jest.Mock>;
const getToday = workdayApi.getToday as unknown as jest.Mock;
const read = (...parts: string[]) => readFileSync(join(__dirname, '..', ...parts), 'utf8');

// A stand-in server: the unread count is whatever is still unread there.
let unread: string[] = [];
const bell = () => screen.getByRole('button', { name: /^Notifications/ });
const ringing = () => bell().querySelector('[data-ringing]')!.getAttribute('data-ringing') === 'true';
const on = (status: string, breakLogs: any[] = []) => ({ session: { status, breakLogs } });

function mount(variant: 'apex' | 'crm' = 'apex') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><NotificationBell variant={variant} /></QueryClientProvider>);
  return client;
}

beforeEach(() => {
  jest.clearAllMocks();
  unread = ['n1', 'n2'];
  api.getUnreadCount.mockImplementation(async () => ({ count: unread.length }));
  api.getAll.mockImplementation(async () => ['n1', 'n2'].map((id) => ({ id, title: id, message: '', isRead: !unread.includes(id), createdAt: '' })));
  api.markRead.mockImplementation(async (id: string) => { unread = unread.filter((n) => n !== id); });
  api.markAllRead.mockImplementation(async () => { unread = []; });
  getToday.mockResolvedValue(on('WORKING'));
  useAuthStore.setState({ user: { id: 'u1' } as any });
});

describe('bell colour follows the work status', () => {
  it.each([
    ['Working', on('WORKING'), 'var(--apex-success)'],
    ['On break', on('ON_BREAK', [{ breakType: 'LUNCH', endAt: null }]), '#FF6A13'],
    ['In meeting', on('ON_BREAK', [{ breakType: 'LUNCH', endAt: 'x' }, { breakType: 'MEETING', endAt: null }]), '#2563EB'],
    ['On break', on('ON_BREAK', [{ breakType: 'MEETING', endAt: 'x' }, { breakType: 'LUNCH', endAt: null }]), '#FF6A13'],
    ['Day ended', on('LOGGED_OUT'), 'var(--text-primary)'],
    ['Not started', { session: null }, 'var(--text-primary)'],
  ])('%s', async (label, today, color) => {
    getToday.mockResolvedValue(today);
    mount();
    const button = await screen.findByRole('button', { name: `Notifications, 2 unread. Status: ${label}.` });
    const expected = document.createElement('i');
    expected.style.color = color;
    expect(button.style.color).toBe(expected.style.color);
    // The whole bell is filled for the three live statuses and an outline otherwise.
    expect(button.querySelector('.lucide-bell')).toHaveAttribute('fill', color.startsWith('var(--text') ? 'none' : 'currentColor');
  });

  it('the working token is the green the old indicator used', () => {
    expect(read('app', 'globals.css')).toMatch(/--apex-success:\s*#10B981;/);
  });

  it('stays neutral, with no status announced, while the status is unknown; the CRM uses its own theme colour', async () => {
    getToday.mockRejectedValue(new Error('down'));
    mount('crm');
    const button = await screen.findByRole('button', { name: 'Notifications, 2 unread' });
    await waitFor(() => expect(getToday).toHaveBeenCalled());
    expect(button.style.color).toBe('var(--color-text-primary)');
  });

  it('recolours as soon as the shared workday query changes', async () => {
    const client = mount();
    await screen.findByRole('button', { name: /Status: Working/ });
    act(() => { client.setQueryData(['workday-today'], on('ON_BREAK')); });
    expect(await screen.findByRole('button', { name: /Status: On break/ })).toBeInTheDocument();
  });
});

describe('the bell rings until the server says nothing is unread', () => {
  const start = async () => { const client = mount(); await waitFor(() => expect(ringing()).toBe(true)); return client; };

  it('opening and closing the panel reads nothing and keeps it ringing', async () => {
    await start();
    fireEvent.click(bell());
    await screen.findByText('n1');
    fireEvent.click(bell());
    expect(api.markRead).not.toHaveBeenCalled();
    expect(api.markAllRead).not.toHaveBeenCalled();
    expect(ringing()).toBe(true);
  });

  it('keeps ringing after a partial read, stops after the last one, and restarts for a new one', async () => {
    const client = await start();
    fireEvent.click(bell());
    fireEvent.click(await screen.findByText('n1'));
    await screen.findByRole('button', { name: /^Notifications, 1 unread/ });
    expect(ringing()).toBe(true);
    fireEvent.click(screen.getByText('n2'));
    await waitFor(() => expect(ringing()).toBe(false));
    act(() => handleApexNotificationNew(client, { id: 'n3', title: 'n3' }));
    await waitFor(() => expect(ringing()).toBe(true));
  });

  it('stops after mark all read', async () => {
    await start();
    fireEvent.click(bell());
    fireEvent.click(await screen.findByText('Mark all read'));
    await waitFor(() => expect(ringing()).toBe(false));
  });

  it('a failed read leaves it ringing with the server count', async () => {
    api.markRead.mockRejectedValue(new Error('500'));
    api.markAllRead.mockRejectedValue(new Error('500'));
    await start();
    fireEvent.click(bell());
    const before = api.getUnreadCount.mock.calls.length;
    fireEvent.click(await screen.findByText('n1'));
    await waitFor(() => expect(api.getUnreadCount.mock.calls.length).toBe(before + 1));
    fireEvent.click(screen.getByText('Mark all read'));
    await waitFor(() => expect(api.getUnreadCount.mock.calls.length).toBe(before + 2));
    expect(bell()).toHaveAccessibleName(/^Notifications, 2 unread/);
    expect(ringing()).toBe(true);
  });

  it('reduced motion stops the swing and shows the arcs', () => {
    const css = read('components', 'notifications', 'notification-bell.module.css');
    const reduced = css.slice(css.indexOf('prefers-reduced-motion'));
    expect(reduced).toMatch(/\.ringing \.bell, \.ringing \.arcs \{ animation: none; \}/);
    expect(reduced).toMatch(/\.ringing \.arcs \{ opacity: 1; \}/);
  });
});

it('the header has no separate status indicator, and the workday controls remain', () => {
  expect(read('components', 'layout', 'topbar.tsx')).not.toMatch(/Workday status|workStatus/);
  const bar = read('components', 'workday', 'WorkdayBar.tsx');
  for (const control of ['handleStartWork', 'setShowBreakModal(true)', 'handleStartMeeting', 'handleEndBreak', 'openEndDay']) expect(bar).toContain(control);
});
