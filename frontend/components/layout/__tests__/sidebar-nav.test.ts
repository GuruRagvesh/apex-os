/**
 * Which sidebar items each role sees, with the HR Management switches off and on.
 * Off (or access unknown) must look like the sidebar before HR Management existed:
 * Leave for everyone, Attendance Console (monthly report download) and Analytics for
 * team leads and above. On: the retired pages leave, HR Management appears; Leave stays.
 */
import { INSIGHTS_NAV_ITEM } from '@/components/insights/insights-nav';
import type { HrAccess } from '@/components/hr-management/hr-api';
import { sidebarNav, type SidebarNavInput } from '../sidebar-nav';

const OFF: HrAccess = { visible: false, scope: 'NONE', tabs: { people: false, attendance: false, assets: false }, selfService: { myAssets: false }, retireOldPages: false, retireInventory: false };
const ON: HrAccess = { visible: true, scope: 'COMPANY', tabs: { people: true, attendance: true, assets: true }, selfService: { myAssets: true }, retireOldPages: true, retireInventory: true };
const ON_EMPLOYEE: HrAccess = { ...ON, visible: false, scope: 'NONE', tabs: { people: false, attendance: false, assets: false } };

const ROLES = ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'TEAM_LEAD', 'EMPLOYEE', 'INTERN'] as const;
const LEAD_OR_ABOVE = new Set(['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'TEAM_LEAD']);

const all = (input: SidebarNavInput) => {
  const nav = sidebarNav(input);
  return [...nav.main, ...nav.analytics, ...nav.selfService, ...nav.admin, ...nav.settings].map((i) => i.href);
};

describe('sidebar with the HR Management switches off', () => {
  it.each(ROLES)('%s: Leave is in the menu', (role) => {
    for (const hrAccess of [OFF, undefined, null]) expect(all({ role, isHR: false, hrAccess })).toContain('/leave');
  });

  it.each(ROLES)('%s: Attendance Console and Analytics only for team leads and above', (role) => {
    const hrefs = all({ role, isHR: false, hrAccess: OFF });
    expect(hrefs.includes('/attendance/admin')).toBe(LEAD_OR_ABOVE.has(role));
    expect(hrefs.includes('/analytics')).toBe(LEAD_OR_ABOVE.has(role));
  });

  it('Insights shows when the person may open a tab', () => {
    expect(all({ role: 'MANAGER', isHR: false, hrAccess: OFF, insightsItem: INSIGHTS_NAV_ITEM })).toContain('/insights');
    expect(all({ role: 'EMPLOYEE', isHR: false, hrAccess: OFF, insightsItem: null })).not.toContain('/insights');
  });

  it('no HR Management, no My assets; the old Inventory Management is in no menu', () => {
    expect(all({ role: 'ADMIN', isHR: false, hrAccess: OFF })).toEqual(expect.arrayContaining(['/users', '/departments']));
    for (const isHR of [true, false]) for (const role of ROLES) expect(all({ role, isHR, hrAccess: OFF })).not.toContain('/assets');
    for (const role of ROLES) {
      const hrefs = all({ role, isHR: false, hrAccess: OFF });
      expect(hrefs).not.toContain('/analytics/hr');
      expect(hrefs).not.toContain('/my-assets');
    }
  });

  it('exact menu for an employee and a team lead', () => {
    expect(all({ role: 'EMPLOYEE', isHR: false, hrAccess: OFF })).toEqual(['/dashboard', '/my-work', '/tickets', '/kanban', '/projects', '/attendance', '/leave', '/settings']);
    expect(all({ role: 'TEAM_LEAD', isHR: false, hrAccess: OFF })).toEqual(['/dashboard', '/my-work', '/tickets', '/kanban', '/projects', '/attendance', '/leave', '/team', '/analytics', '/attendance/admin', '/settings']);
  });

  // Owner, 9 Dec 2026: My Team comes back while HR Management is off, and retires with the other old pages.
  it.each(ROLES)('%s: My Team only for team leads and above', (role) => {
    for (const hrAccess of [OFF, undefined, null]) {
      const nav = sidebarNav({ role, isHR: false, hrAccess });
      const team = nav.main.find((i) => i.href === '/team');
      expect(Boolean(team)).toBe(LEAD_OR_ABOVE.has(role));
      if (team) expect(team.label).toBe('My Team');
    }
  });
});

describe('sidebar with the HR Management switches on', () => {
  it.each(ROLES)('%s: Leave stays; the retired pages leave', (role) => {
    const hrefs = all({ role, isHR: false, hrAccess: role === 'EMPLOYEE' || role === 'INTERN' ? ON_EMPLOYEE : ON, insightsItem: INSIGHTS_NAV_ITEM });
    expect(hrefs).toContain('/leave');
    for (const gone of ['/analytics', '/attendance/admin', '/insights', '/team']) expect(hrefs).not.toContain(gone);
    expect(hrefs).toContain('/my-assets');
  });

  it('HR Management for people who may see it; never Inventory Management', () => {
    expect(all({ role: 'ADMIN', isHR: false, hrAccess: ON })).toContain('/analytics/hr');
    expect(all({ role: 'ADMIN', isHR: false, hrAccess: ON })).not.toContain('/assets');
    expect(all({ role: 'EMPLOYEE', isHR: true, hrAccess: ON })).not.toContain('/assets');
    expect(all({ role: 'ADMIN', isHR: false, hrAccess: { ...ON, retireInventory: false } })).not.toContain('/assets');
    expect(all({ role: 'EMPLOYEE', isHR: false, hrAccess: ON_EMPLOYEE })).not.toContain('/analytics/hr');
  });
});
