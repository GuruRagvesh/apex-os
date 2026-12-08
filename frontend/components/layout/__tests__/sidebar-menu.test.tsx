// Two React copies in the repo: point the code under test at the root one (same as my-assets.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
/**
 * The grouped menu: collapse remembered per user, empty groups hidden, the current
 * page's group opens by itself, keyboard-usable headers, badges kept. Synthetic data only.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { INSIGHTS_NAV_ITEM } from '@/components/insights/insights-nav';
import type { HrAccess } from '@/components/hr-management/hr-api';
import { sidebarGroups } from '../sidebar-nav';
import { SidebarMenu, groupsStorageKey } from '../sidebar-groups';

const OFF: HrAccess = { visible: false, scope: 'NONE', tabs: { people: false, attendance: false, assets: false }, selfService: { myAssets: false }, retireOldPages: false, retireInventory: false };
const ON: HrAccess = { visible: true, scope: 'COMPANY', tabs: { people: true, attendance: true, assets: true }, selfService: { myAssets: true }, retireOldPages: true, retireInventory: true };

const menu = (role: string, hrAccess: HrAccess, extra: { isHR?: boolean } = {}) =>
  sidebarGroups({ role, isHR: extra.isHR ?? false, hrAccess, insightsItem: role === 'EMPLOYEE' ? null : INSIGHTS_NAV_ITEM });

const header = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}$`) });

beforeEach(() => localStorage.clear());

describe('SidebarMenu', () => {
  it('headers are buttons with aria-expanded and aria-controls pointing at their list', () => {
    const { groups, settings } = menu('ADMIN', OFF);
    render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-1" />);
    for (const name of ['MAIN', 'MY WORK', 'ANALYTICS', 'ADMIN']) {
      const button = header(name);
      expect(button).toHaveAttribute('aria-expanded', 'true');
      const list = document.getElementById(button.getAttribute('aria-controls')!);
      expect(list).not.toBeNull();
      expect(list).toHaveAttribute('aria-labelledby', button.id);
    }
    expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();
  });

  it('a group with no items has no header (employee: no ANALYTICS, no ADMIN, no SALES)', () => {
    const { groups, settings } = menu('EMPLOYEE', OFF);
    render(<SidebarMenu groups={[...groups, { id: 'sales', label: 'SALES', items: [] }]} settings={settings} pathname="/dashboard" userId="u-1" />);
    expect(screen.queryByRole('button', { name: 'ANALYTICS' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'ADMIN' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'SALES' })).not.toBeInTheDocument();
    expect(header('MY WORK')).toBeInTheDocument();
  });

  it('closing a group hides its items and is remembered for that user only', () => {
    const { groups, settings } = menu('ADMIN', OFF);
    const { unmount } = render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-1" />);
    fireEvent.click(header('ANALYTICS'));
    expect(header('ANALYTICS')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Attendance Console' })).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(groupsStorageKey('u-1'))!)).toEqual(['analytics']);
    unmount();

    const again = render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-1" />);
    expect(header('ANALYTICS')).toHaveAttribute('aria-expanded', 'false');
    again.unmount();

    render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-2" />);
    expect(header('ANALYTICS')).toHaveAttribute('aria-expanded', 'true');
  });

  it('the current page is highlighted and its group opens by itself', () => {
    localStorage.setItem(groupsStorageKey('u-1'), JSON.stringify(['myWork', 'analytics']));
    const { groups, settings } = menu('TEAM_LEAD', OFF);
    render(<SidebarMenu groups={groups} settings={settings} pathname="/leave" userId="u-1" />);
    expect(header('MY WORK')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Leave' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'My Attendance' })).not.toHaveAttribute('aria-current');
    // The other closed group stays closed.
    expect(header('ANALYTICS')).toHaveAttribute('aria-expanded', 'false');
    expect(JSON.parse(localStorage.getItem(groupsStorageKey('u-1'))!)).toEqual(['analytics']);
  });

  it('Attendance Console, not My Attendance, is the current page on /attendance/admin', () => {
    const { groups, settings } = menu('MANAGER', OFF);
    render(<SidebarMenu groups={groups} settings={settings} pathname="/attendance/admin" userId="u-1" />);
    expect(screen.getByRole('link', { name: 'Attendance Console' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'My Attendance' })).not.toHaveAttribute('aria-current');
  });

  it('HR Management sits under ANALYTICS with its tabs; a tab page highlights the tab', () => {
    const { groups, settings } = menu('ADMIN', ON);
    render(<SidebarMenu groups={groups} settings={settings} pathname="/analytics/hr/attendance" userId="u-1" />);
    const analytics = document.getElementById(header('ANALYTICS').getAttribute('aria-controls')!)!;
    expect(within(analytics).getByRole('link', { name: 'HR Management' })).toBeInTheDocument();
    expect(within(analytics).getByRole('link', { name: 'People' })).toHaveAttribute('href', '/analytics/hr/people');
    expect(within(analytics).getByRole('link', { name: 'Attendance' })).toHaveAttribute('aria-current', 'page');
    expect(within(analytics).getByRole('link', { name: 'Assets' })).toBeInTheDocument();
  });

  it('keeps the My assets waiting count', () => {
    const { groups, settings } = menu('EMPLOYEE', { ...ON, visible: false, tabs: { people: false, attendance: false, assets: false } });
    render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-1" counts={{ '/my-assets': 3 }} />);
    expect(within(screen.getByRole('link', { name: /My assets/ })).getByText('3')).toBeInTheDocument();
  });

  it('the tucked rail shows every item without headers', () => {
    const { groups, settings } = menu('ADMIN', OFF);
    localStorage.setItem(groupsStorageKey('u-1'), JSON.stringify(['analytics']));
    render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-1" rail />);
    expect(screen.queryByRole('button', { name: 'ANALYTICS' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Attendance Console' })).toBeInTheDocument();
  });

  it('without a user id nothing is saved', () => {
    const { groups, settings } = menu('ADMIN', OFF);
    render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId={null} />);
    fireEvent.click(header('MAIN'));
    expect(header('MAIN')).toHaveAttribute('aria-expanded', 'false');
    expect(localStorage.length).toBe(0);
  });
});
