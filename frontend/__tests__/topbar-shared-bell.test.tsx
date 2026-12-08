/**
 * WP-20 S4 F-U2: the TopBar renders one bell, and the socket it opens feeds the shared bell handler unchanged.
 * Since the notification-cards redesign (4 Dec 2026) the TopBar draws that one bell itself, with the
 * Notifications / Approvals / Achievements tabs, so this checks for one "Notifications and achievements" button.
 * The leave toast stays in the TopBar, and S4 adds no Sales CRM handling there.
 */

// Two React copies exist in this repository (root 18, frontend/node_modules 19); see notification-bell.test.tsx.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const captured: { events?: any } = {};
const toast = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }), usePathname: () => '/dashboard' }));
jest.mock('next/image', () => ({ __esModule: true, default: () => null }));
jest.mock('next/link', () => ({ __esModule: true, default: ({ children }: any) => <a>{children}</a> }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: (...args: any[]) => toast(...args) }));
jest.mock('@apex/shared-auth', () => ({ pollWhileHealthy: (ms: number) => ms, onSocketReconnect: jest.fn() }));
jest.mock('../lib/api', () => ({
  workdayApi: { getToday: jest.fn(async () => ({ session: { status: 'WORKING' } })) },
  notificationsApi: { getUnreadCount: jest.fn(async () => ({ count: 0 })), getAll: jest.fn(async () => []), markRead: jest.fn(async () => ({})), markAllRead: jest.fn(async () => ({})) },
}));
jest.mock('../components/layout/DefaultDepartment', () => ({ DepartmentFilter: () => null }));
jest.mock('../components/workday/MeetingInviteCenter', () => ({ MeetingApprovalsList: () => null, useMeetingApprovals: () => ({ data: [] }) }));
jest.mock('../../apps/web/components/command-palette', () => ({ CommandPalette: () => null }));
jest.mock('@apex/intelligence-dashboard', () => ({ PersonalHighlightsTopbar: () => null, QuickAccessTopbar: () => null, AchievementsList: () => null }));
jest.mock('../hooks/useSocket', () => ({ useSocket: (events: any) => { captured.events = events; return null; } }));
jest.mock('../components/notifications/NotificationBell', () => ({
  NotificationBell: jest.fn(() => <div data-testid="shared-bell" />),
  handleApexNotificationNew: jest.fn(),
}));

import { TopBar } from '../components/layout/topbar';
import { handleApexNotificationNew } from '../components/notifications/NotificationBell';
import { useAuthStore } from '@apex/core-identity';

describe('F-U2 TopBar with one bell', () => {
  it('shows exactly one bell button, and nothing else that looks like one', () => {
    const client = new QueryClient();
    useAuthStore.setState({ user: { id: 'u1', role: { id: 'r', name: 'EMPLOYEE', level: 4 } } as any, token: 't' });
    render(<QueryClientProvider client={client}><TopBar /></QueryClientProvider>);
    expect(screen.getAllByRole('button', { name: /notifications/i })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Notifications and achievements' })).toBeInTheDocument();
    // The panel stays closed until the bell is clicked.
    expect(screen.queryByText('Notifications')).not.toBeInTheDocument();
  });

  it('passes notification:new to the bell handler with the live query client and the untouched payload', () => {
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><TopBar /></QueryClientProvider>);
    captured.events.onNotificationNew({ notification: { id: 'x', title: 'T' } });
    expect(handleApexNotificationNew).toHaveBeenCalledWith(client, { id: 'x', title: 'T' });
  });

  it('keeps the leave toast in the TopBar', () => {
    render(<QueryClientProvider client={new QueryClient()}><TopBar /></QueryClientProvider>);
    captured.events.onLeaveStatusChanged({ leaveId: 'l', status: 'APPROVED' });
    expect(toast).toHaveBeenCalledWith('Leave request approved ✓', { icon: '✅', duration: 5000 });
    captured.events.onLeaveStatusChanged({ leaveId: 'l', status: 'REJECTED' });
    expect(toast).toHaveBeenCalledWith('Leave request rejected', { icon: '❌', duration: 5000 });
  });

  it('adds no Sales CRM socket handling in S4 (that belongs to the CRM layout)', () => {
    render(<QueryClientProvider client={new QueryClient()}><TopBar /></QueryClientProvider>);
    expect(captured.events.onSalesCrmChanged).toBeUndefined();
    expect(captured.events.onSalesCrmAccessChanged).toBeUndefined();
  });
});
