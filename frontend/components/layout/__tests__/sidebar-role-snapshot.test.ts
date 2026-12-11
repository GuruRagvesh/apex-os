/**
 * Owner, 9 Dec 2026: a snapshot of the whole sidebar for every role, with the
 * HR Management switches off and on, so any change to who sees what shows up
 * in review. My Team (/team) is visible only while HR Management is off.
 */
import { INSIGHTS_NAV_ITEM } from '@/components/insights/insights-nav';
import type { HrAccess } from '@/components/hr-management/hr-api';
import { sidebarNav, type SidebarNavInput } from '../sidebar-nav';

const OFF: HrAccess = { visible: false, scope: 'NONE', tabs: { people: false, attendance: false, assets: false }, selfService: { myAssets: false }, retireOldPages: false, retireInventory: false };
const ON_COMPANY: HrAccess = { visible: true, scope: 'COMPANY', tabs: { people: true, attendance: true, assets: true }, selfService: { myAssets: true }, retireOldPages: true, retireInventory: true };
const ON_TEAM: HrAccess = { ...ON_COMPANY, scope: 'TEAM', tabs: { people: true, attendance: true, assets: false } };
const ON_SELF: HrAccess = { ...ON_COMPANY, visible: false, scope: 'NONE', tabs: { people: false, attendance: false, assets: false } };

/** What the server gives each viewer when the switches are on. */
const CASES: Array<{ name: string; role: string; isHR: boolean; on: HrAccess; lead: boolean }> = [
  { name: 'SUPER_ADMIN', role: 'SUPER_ADMIN', isHR: false, on: ON_COMPANY, lead: true },
  { name: 'ADMIN', role: 'ADMIN', isHR: false, on: ON_COMPANY, lead: true },
  { name: 'HR (employee with the HR flag)', role: 'EMPLOYEE', isHR: true, on: ON_COMPANY, lead: false },
  { name: 'MANAGER', role: 'MANAGER', isHR: false, on: ON_TEAM, lead: true },
  { name: 'TEAM_LEAD', role: 'TEAM_LEAD', isHR: false, on: ON_TEAM, lead: true },
  { name: 'EMPLOYEE', role: 'EMPLOYEE', isHR: false, on: ON_SELF, lead: false },
  { name: 'INTERN', role: 'INTERN', isHR: false, on: ON_SELF, lead: false },
];

const menu = (input: SidebarNavInput) => {
  const nav = sidebarNav(input);
  const group = (items: Array<{ href: string; label: string }>) => items.map((i) => `${i.label} -> ${i.href}`);
  return {
    main: group(nav.main),
    analytics: group(nav.analytics),
    selfService: group(nav.selfService),
    admin: group(nav.admin),
    hr: group(nav.hr),
    settings: group(nav.settings),
  };
};
const hrefs = (input: SidebarNavInput) => Object.values(menu(input)).flat().map((l) => l.split(' -> ')[1]);

describe('sidebar snapshot per role', () => {
  describe.each(CASES)('$name', ({ role, isHR, on, lead }) => {
    const insightsItem = lead ? INSIGHTS_NAV_ITEM : null;

    it('switches off', () => {
      expect(menu({ role, isHR, hrAccess: OFF, insightsItem })).toMatchSnapshot();
    });

    it('switches on', () => {
      expect(menu({ role, isHR, hrAccess: on, insightsItem })).toMatchSnapshot();
    });

    it('My Team only while HR Management is off, and only for team leads and above', () => {
      expect(hrefs({ role, isHR, hrAccess: OFF, insightsItem }).includes('/team')).toBe(lead);
      expect(hrefs({ role, isHR, hrAccess: on, insightsItem })).not.toContain('/team');
    });
  });
});
