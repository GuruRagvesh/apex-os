// Two React copies in the repo: point the code under test at the root one (same as my-assets.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
/**
 * The grouped menu (sidebar v3): one section open at a time, the current page's section opens by
 * itself, the open section is remembered per user for pages outside every section, empty groups
 * hidden, keyboard-usable headers, badges kept. Synthetic data only.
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
const expanded = () => ['APEX HOME', 'APEX WORKFORCE', 'APEX OPERATIONS', 'APEX INTELLIGENCE'].filter((n) => screen.queryByRole('button', { name: new RegExp(`^${n}$`) })?.getAttribute('aria-expanded') === 'true');
const list = (name: string) => document.getElementById(header(name).getAttribute('aria-controls')!)!;

beforeEach(() => localStorage.clear());

describe('SidebarMenu', () => {
  it('section headers are buttons with aria-expanded and aria-controls pointing at their list; no switcher, no Settings', () => {
    const { groups, settings } = menu('ADMIN', OFF);
    render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-1" />);
    for (const name of ['APEX HOME', 'APEX WORKFORCE', 'APEX OPERATIONS', 'APEX INTELLIGENCE']) {
      const button = header(name);
      const panel = document.getElementById(button.getAttribute('aria-controls')!);
      expect(panel).not.toBeNull();
      expect(panel).toHaveAttribute('aria-labelledby', button.id);
    }
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('a section with no items has no header (employee: no Business, Workforce or Intelligence)', () => {
    const { groups, settings } = menu('EMPLOYEE', OFF);
    render(<SidebarMenu groups={[...groups, { id: 'business', label: 'APEX BUSINESS', items: [] }]} settings={settings} pathname="/dashboard" userId="u-1" />);
    for (const name of ['APEX BUSINESS', 'APEX WORKFORCE', 'APEX INTELLIGENCE']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    expect(header('APEX HOME')).toBeInTheDocument();
    expect(header('APEX OPERATIONS')).toBeInTheDocument();
  });

  it('one section open at a time: the current page\'s section, and opening another closes it', () => {
    const { groups, settings } = menu('ADMIN', OFF);
    render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-1" />);
    expect(expanded()).toEqual(['APEX HOME']);
    fireEvent.click(header('APEX OPERATIONS'));
    expect(expanded()).toEqual(['APEX OPERATIONS']);
    expect(screen.getByRole('link', { name: 'Calendar' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Leave' })).not.toBeInTheDocument();
    // Clicking the open section closes it: none open.
    fireEvent.click(header('APEX OPERATIONS'));
    expect(expanded()).toEqual([]);
  });

  it('a page outside every section opens the section this user last had open; other users are not affected', () => {
    const { groups, settings } = menu('ADMIN', OFF);
    const first = render(<SidebarMenu groups={groups} settings={settings} pathname="/nowhere" userId="u-1" />);
    fireEvent.click(header('APEX OPERATIONS'));
    expect(JSON.parse(localStorage.getItem(groupsStorageKey('u-1'))!)).toEqual({ open: 'operations' });
    first.unmount();
    const again = render(<SidebarMenu groups={groups} settings={settings} pathname="/nowhere" userId="u-1" />);
    expect(expanded()).toEqual(['APEX OPERATIONS']);
    again.unmount();
    render(<SidebarMenu groups={groups} settings={settings} pathname="/nowhere" userId="u-2" />);
    expect(expanded()).toEqual([]);
  });

  it('the current page wins over the saved section, and an older saved shape is ignored', () => {
    localStorage.setItem(groupsStorageKey('u-1'), JSON.stringify({ open: 'operations' }));
    const { groups, settings } = menu('TEAM_LEAD', OFF);
    const view = render(<SidebarMenu groups={groups} settings={settings} pathname="/leave" userId="u-1" />);
    expect(expanded()).toEqual(['APEX HOME']);
    // Leave is not a menu link; it is opened from My Attendance, which stays lit (owner, 14 Dec 2026).
    expect(screen.queryByRole('link', { name: 'Leave' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'My Attendance' })).toHaveAttribute('aria-current', 'page');
    view.unmount();
    localStorage.setItem(groupsStorageKey('u-1'), JSON.stringify(['home', 'operations']));
    render(<SidebarMenu groups={groups} settings={settings} pathname="/nowhere" userId="u-1" />);
    expect(expanded()).toEqual([]);
  });

  it('moving to a page in another section opens that section and closes the rest', () => {
    const { groups, settings } = menu('ADMIN', OFF);
    const { rerender } = render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-1" />);
    expect(expanded()).toEqual(['APEX HOME']);
    rerender(<SidebarMenu groups={groups} settings={settings} pathname="/tickets/t-1" userId="u-1" />);
    expect(expanded()).toEqual(['APEX OPERATIONS']);
    expect(screen.getByRole('link', { name: 'Tickets' })).toHaveAttribute('aria-current', 'page');
  });

  it('an HRMS section link is highlighted by its ?section=, and /hrms opens APEX WORKFORCE', () => {
    const { groups, settings } = menu('ADMIN', OFF);
    render(<SidebarMenu groups={groups} settings={settings} pathname="/hrms" search="section=onboarding" userId="u-1" />);
    expect(expanded()).toEqual(['APEX WORKFORCE']);
    expect(screen.getByRole('link', { name: 'Onboarding' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Employees' })).not.toHaveAttribute('aria-current');
  });

  it('one HR Management page, two sections: the view hash picks the section and the item', () => {
    const { groups, settings } = menu('ADMIN', ON);
    const { rerender } = render(<SidebarMenu groups={groups} settings={settings} pathname="/analytics/hr/attendance" hash="#requests" userId="u-1" />);
    expect(expanded()).toEqual(['APEX WORKFORCE']);
    // One Attendance link (owner, 14 Dec 2026): any of the page's Workforce tabs lights it.
    const attendance = within(list('APEX WORKFORCE')).getByRole('link', { name: 'Attendance' });
    expect(attendance).toHaveAttribute('aria-current', 'page');
    expect(attendance).toHaveAttribute('href', '/analytics/hr/attendance#daily');
    expect(within(list('APEX WORKFORCE')).queryByRole('link', { name: 'Requests' })).not.toBeInTheDocument();

    rerender(<SidebarMenu groups={groups} settings={settings} pathname="/analytics/hr/attendance" hash="" userId="u-1" />);
    expect(expanded()).toEqual(['APEX INTELLIGENCE']);
    expect(within(list('APEX INTELLIGENCE')).getByRole('link', { name: 'Attendance' })).toHaveAttribute('aria-current', 'page');
    expect(within(list('APEX INTELLIGENCE')).getByRole('link', { name: 'People' })).toHaveAttribute('href', '/analytics/hr/people#analytics');
  });

  it('keeps the My assets waiting count', () => {
    const { groups, settings } = menu('EMPLOYEE', { ...ON, visible: false, tabs: { people: false, attendance: false, assets: false } });
    render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-1" counts={{ '/my-assets': 3 }} />);
    expect(within(screen.getByRole('link', { name: /My assets/ })).getByText('3')).toBeInTheDocument();
  });

  it('the tucked rail shows every link without headers, headings included as their links', () => {
    const { groups, settings } = menu('ADMIN', OFF);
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
    expect(expanded()).toEqual(['APEX OPERATIONS']);
    expect(localStorage.length).toBe(0);
  });

  it('blocked browser storage never breaks the menu', () => {
    const get = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const set = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const { groups, settings } = menu('ADMIN', OFF);
    render(<SidebarMenu groups={groups} settings={settings} pathname="/dashboard" userId="u-1" />);
    fireEvent.click(header('APEX OPERATIONS'));
    expect(expanded()).toEqual(['APEX OPERATIONS']);
    get.mockRestore(); set.mockRestore();
  });
});

describe('Pipeline (owner, 14 Dec 2026)', () => {
  const CRM = { hasWorkspaceAccess: true, actions: ['crm.workspace.open', 'leads.view', 'clients.view', 'trainers.view', 'deals.work'] };
  const crmMenu = () => sidebarGroups({ role: 'MANAGER', isHR: false, hrAccess: OFF, insightsItem: INSIGHTS_NAV_ITEM, salesCrm: true, crmEntitlement: CRM });

  it('hides Clients, Trainers and Deals until Pipeline is clicked', () => {
    const { groups, settings } = crmMenu();
    render(<SidebarMenu groups={groups} settings={settings} pathname="/sales-crm/leads" userId="u-1" />);
    const pipeline = screen.getByRole('button', { name: 'Pipeline' });
    expect(pipeline).toHaveAttribute('aria-expanded', 'false');
    for (const name of ['Clients', 'Trainers', 'Deals']) expect(screen.queryByRole('link', { name })).toBeNull();
    fireEvent.click(pipeline);
    expect(pipeline).toHaveAttribute('aria-expanded', 'true');
    expect(within(document.getElementById(pipeline.getAttribute('aria-controls')!)!).getAllByRole('link').map((a) => a.textContent)).toEqual(['Clients', 'Trainers', 'Deals']);
    fireEvent.click(pipeline);
    expect(screen.queryByRole('link', { name: 'Deals' })).toBeNull();
  });

  it('is open by itself on one of its pages', () => {
    const { groups, settings } = crmMenu();
    render(<SidebarMenu groups={groups} settings={settings} pathname="/sales-crm/deals" userId="u-1" />);
    expect(screen.getByRole('button', { name: 'Pipeline' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Deals' })).toBeInTheDocument();
  });
});
