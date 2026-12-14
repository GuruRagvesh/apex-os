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
  const ALL = ['APEX HOME', 'APEX WORKFORCE', 'APEX OPERATIONS', 'APEX INTELLIGENCE'];

  it('section headers are buttons with aria-expanded and aria-controls pointing at their list; no switcher, no Settings footer', () => {
    const { groups, settings } = menu('ADMIN', OFF);
    render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-1" />);
    for (const name of ALL) {
      const button = header(name);
      expect(button).toHaveAttribute('aria-expanded', 'true');
      const list = document.getElementById(button.getAttribute('aria-controls')!);
      expect(list).not.toBeNull();
      expect(list).toHaveAttribute('aria-labelledby', button.id);
    }
    // Settings is inside APEX HOME's Admin block for admins.
    const home = document.getElementById(header('APEX HOME').getAttribute('aria-controls')!)!;
    expect(within(home).getByRole('group', { name: 'Admin' })).toBeInTheDocument();
    expect(within(home).getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('a section with no items has no header (employee: no Business, Workforce or Intelligence)', () => {
    const { groups, settings } = menu('EMPLOYEE', OFF);
    render(<SidebarMenu groups={[...groups, { id: 'business', label: 'APEX BUSINESS', items: [] }]} settings={settings} pathname="/dashboard" userId="u-1" />);
    for (const name of ['APEX BUSINESS', 'APEX WORKFORCE', 'APEX INTELLIGENCE']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    expect(header('APEX HOME')).toBeInTheDocument();
    expect(header('APEX OPERATIONS')).toBeInTheDocument();
  });

  it('closing a section hides its items and is remembered for that user only; several stay open at once', () => {
    const { groups, settings } = menu('ADMIN', OFF);
    const { unmount } = render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-1" />);
    fireEvent.click(header('APEX OPERATIONS'));
    expect(header('APEX OPERATIONS')).toHaveAttribute('aria-expanded', 'false');
    expect(header('APEX WORKFORCE')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByRole('link', { name: 'Calendar' })).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(groupsStorageKey('u-1'))!)).toEqual(['operations']);
    unmount();

    const again = render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-1" />);
    expect(header('APEX OPERATIONS')).toHaveAttribute('aria-expanded', 'false');
    again.unmount();

    render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-2" />);
    expect(header('APEX OPERATIONS')).toHaveAttribute('aria-expanded', 'true');
  });

  it('clicking a closed section opens it again', () => {
    localStorage.setItem(groupsStorageKey('u-1'), JSON.stringify(['operations']));
    const { groups, settings } = menu('ADMIN', OFF);
    render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-1" />);
    fireEvent.click(header('APEX OPERATIONS'));
    expect(header('APEX OPERATIONS')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Calendar' })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(groupsStorageKey('u-1'))!)).toEqual([]);
  });

  it('the current page is highlighted and its section opens by itself; other closed sections stay closed', () => {
    localStorage.setItem(groupsStorageKey('u-1'), JSON.stringify(['home', 'operations']));
    const { groups, settings } = menu('TEAM_LEAD', OFF);
    render(<SidebarMenu groups={groups} settings={settings} pathname="/leave" userId="u-1" />);
    expect(header('APEX HOME')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Leave' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'My Attendance' })).not.toHaveAttribute('aria-current');
    expect(header('APEX OPERATIONS')).toHaveAttribute('aria-expanded', 'false');
    expect(JSON.parse(localStorage.getItem(groupsStorageKey('u-1'))!)).toEqual(['operations']);
  });

  it('an HRMS section link is highlighted by its ?section=, and /hrms opens APEX WORKFORCE', () => {
    localStorage.setItem(groupsStorageKey('u-1'), JSON.stringify(['workforce']));
    const { groups, settings } = menu('ADMIN', OFF);
    render(<SidebarMenu groups={groups} settings={settings} pathname="/hrms" search="section=onboarding" userId="u-1" />);
    expect(header('APEX WORKFORCE')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Onboarding' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Employees' })).not.toHaveAttribute('aria-current');
  });

  it('a page with no link of its own (a ticket) still opens its section', () => {
    localStorage.setItem(groupsStorageKey('u-1'), JSON.stringify(['operations']));
    const { groups, settings } = menu('EMPLOYEE', OFF);
    render(<SidebarMenu groups={groups} settings={settings} pathname="/tickets/t-1" userId="u-1" />);
    expect(header('APEX OPERATIONS')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Tickets' })).toHaveAttribute('aria-current', 'page');
  });

  it('HR Management sits under APEX INTELLIGENCE with its tabs; a tab page highlights the tab', () => {
    const { groups, settings } = menu('ADMIN', ON);
    render(<SidebarMenu groups={groups} settings={settings} pathname="/analytics/hr/attendance" userId="u-1" />);
    const intelligence = document.getElementById(header('APEX INTELLIGENCE').getAttribute('aria-controls')!)!;
    expect(within(intelligence).getByRole('link', { name: 'HR Management' })).toBeInTheDocument();
    expect(within(intelligence).getByRole('link', { name: 'People' })).toHaveAttribute('href', '/analytics/hr/people');
    expect(within(intelligence).getByRole('link', { name: 'Attendance' })).toHaveAttribute('aria-current', 'page');
    expect(within(intelligence).getByRole('link', { name: 'Assets' })).toBeInTheDocument();
  });

  it('keeps the My assets waiting count', () => {
    const { groups, settings } = menu('EMPLOYEE', { ...ON, visible: false, tabs: { people: false, attendance: false, assets: false } });
    render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-1" counts={{ '/my-assets': 3 }} />);
    expect(within(screen.getByRole('link', { name: /My assets/ })).getByText('3')).toBeInTheDocument();
  });

  it('the tucked rail shows every link without headers, headings included as their links', () => {
    const { groups, settings } = menu('ADMIN', OFF);
    localStorage.setItem(groupsStorageKey('u-1'), JSON.stringify(['operations']));
    render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-1" rail />);
    expect(screen.queryByRole('button', { name: 'APEX OPERATIONS' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Calendar' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Users & Roles' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Asset forms' })).toBeInTheDocument();
  });

  it('without a user id nothing is saved', () => {
    const { groups, settings } = menu('ADMIN', OFF);
    render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId={null} />);
    fireEvent.click(header('APEX OPERATIONS'));
    expect(header('APEX OPERATIONS')).toHaveAttribute('aria-expanded', 'false');
    expect(localStorage.length).toBe(0);
  });

  it('blocked browser storage never breaks the menu', () => {
    const get = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const set = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const { groups, settings } = menu('ADMIN', OFF);
    render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-1" />);
    fireEvent.click(header('APEX OPERATIONS'));
    expect(header('APEX OPERATIONS')).toHaveAttribute('aria-expanded', 'false');
    get.mockRestore(); set.mockRestore();
  });
});
