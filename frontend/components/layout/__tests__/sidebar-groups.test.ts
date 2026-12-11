/**
 * The grouped sidebar (MAIN · MY WORK · ANALYTICS · SALES · ADMIN, then Settings):
 * the exact visible items for every role with the HR Management switches off and on.
 * A group with nothing in it is not listed. Synthetic data only.
 */
import { INSIGHTS_NAV_ITEM } from '@/components/insights/insights-nav';
import type { HrAccess } from '@/components/hr-management/hr-api';
import { activeHref, sidebarGroups, type SidebarGroupsInput } from '../sidebar-nav';

const OFF: HrAccess = { visible: false, scope: 'NONE', tabs: { people: false, attendance: false, assets: false }, selfService: { myAssets: false }, retireOldPages: false, retireInventory: false };
const ON: HrAccess = { visible: true, scope: 'COMPANY', tabs: { people: true, attendance: true, assets: true }, selfService: { myAssets: true }, retireOldPages: true, retireInventory: true };
const ON_NO_HR: HrAccess = { ...ON, visible: false, scope: 'NONE', tabs: { people: false, attendance: false, assets: false } };

type Case = { role: string; isHR: boolean; insights: boolean; on: HrAccess };
const PEOPLE: Record<string, Case> = {
  SUPER_ADMIN: { role: 'SUPER_ADMIN', isHR: false, insights: true, on: ON },
  ADMIN: { role: 'ADMIN', isHR: false, insights: true, on: ON },
  HR: { role: 'EMPLOYEE', isHR: true, insights: true, on: ON },
  MANAGER: { role: 'MANAGER', isHR: false, insights: true, on: { ...ON, scope: 'TEAM' } },
  TEAM_LEAD: { role: 'TEAM_LEAD', isHR: false, insights: true, on: ON_NO_HR },
  EMPLOYEE: { role: 'EMPLOYEE', isHR: false, insights: false, on: ON_NO_HR },
  INTERN: { role: 'INTERN', isHR: false, insights: false, on: ON_NO_HR },
};

const view = (input: SidebarGroupsInput) => {
  const { groups, settings } = sidebarGroups(input);
  const out: Record<string, string[]> = {};
  for (const g of groups) out[g.label] = g.items.map((i) => (i.children?.length ? `${i.label} [${i.children.map((c) => c.label).join(' · ')}]` : i.label));
  out.bottom = settings.map((i) => i.label);
  return out;
};
const input = (who: string, hrAccess: HrAccess | undefined, salesCrm = false): SidebarGroupsInput => {
  const p = PEOPLE[who];
  return { role: p.role, isHR: p.isHR, hrAccess, insightsItem: p.insights ? INSIGHTS_NAV_ITEM : null, salesCrm };
};

const MAIN4 = ['Home', 'Tickets', 'Kanban Board', 'Projects'];
const MAIN_SCOPED = [...MAIN4, 'Departments'];
const MY_WORK_OFF = ['My Attendance', 'Leave'];
const MY_WORK_ON = ['My Attendance', 'Leave', 'My assets'];
const OLD_ANALYTICS = ['Insights', 'Analytics', 'Attendance Console'];
const HRM = 'HR Management [People · Attendance · Assets]';

describe('switches off: the old items in their groups, as before HR Management', () => {
  const expected: Record<string, Record<string, string[]>> = {
    SUPER_ADMIN: { MAIN: [...MAIN4, 'My Team'], 'MY WORK': MY_WORK_OFF, ANALYTICS: OLD_ANALYTICS, ADMIN: ['Users & Roles', 'Departments', 'Inventory Management'], bottom: ['Settings'] },
    ADMIN: { MAIN: [...MAIN4, 'My Team'], 'MY WORK': MY_WORK_OFF, ANALYTICS: OLD_ANALYTICS, ADMIN: ['Users & Roles', 'Departments', 'Inventory Management'], bottom: ['Settings'] },
    HR: { MAIN: MAIN_SCOPED, 'MY WORK': MY_WORK_OFF, ANALYTICS: ['Insights'], ADMIN: ['Inventory Management'], bottom: ['Settings'] },
    MANAGER: { MAIN: [...MAIN_SCOPED, 'My Team'], 'MY WORK': MY_WORK_OFF, ANALYTICS: OLD_ANALYTICS, bottom: ['Settings'] },
    TEAM_LEAD: { MAIN: [...MAIN4, 'My Team'], 'MY WORK': MY_WORK_OFF, ANALYTICS: OLD_ANALYTICS, bottom: ['Settings'] },
    EMPLOYEE: { MAIN: MAIN4, 'MY WORK': MY_WORK_OFF, bottom: ['Settings'] },
    INTERN: { MAIN: MAIN4, 'MY WORK': MY_WORK_OFF, bottom: ['Settings'] },
  };
  it.each(Object.keys(PEOPLE))('%s', (who) => {
    expect(view(input(who, OFF))).toEqual(expected[who]);
    // Access unknown (loading or failed) looks the same as off.
    expect(view(input(who, undefined))).toEqual(expected[who]);
  });
});

describe('switches on: HR Management under ANALYTICS, the retired pages gone, Leave stays', () => {
  const expected: Record<string, Record<string, string[]>> = {
    SUPER_ADMIN: { MAIN: MAIN4, 'MY WORK': MY_WORK_ON, ANALYTICS: [HRM], ADMIN: ['Users & Roles', 'Departments'], bottom: ['Settings'] },
    ADMIN: { MAIN: MAIN4, 'MY WORK': MY_WORK_ON, ANALYTICS: [HRM], ADMIN: ['Users & Roles', 'Departments'], bottom: ['Settings'] },
    // Inventory retired: HR's ADMIN group is empty, so it is not listed.
    HR: { MAIN: MAIN_SCOPED, 'MY WORK': MY_WORK_ON, ANALYTICS: [HRM], bottom: ['Settings'] },
    MANAGER: { MAIN: MAIN_SCOPED, 'MY WORK': MY_WORK_ON, ANALYTICS: [HRM], bottom: ['Settings'] },
    // No HR Management for this team lead and the old pages retired: no ANALYTICS group at all.
    TEAM_LEAD: { MAIN: MAIN4, 'MY WORK': MY_WORK_ON, bottom: ['Settings'] },
    EMPLOYEE: { MAIN: MAIN4, 'MY WORK': MY_WORK_ON, bottom: ['Settings'] },
    INTERN: { MAIN: MAIN4, 'MY WORK': MY_WORK_ON, bottom: ['Settings'] },
  };
  it.each(Object.keys(PEOPLE))('%s', (who) => {
    expect(view(input(who, PEOPLE[who].on))).toEqual(expected[who]);
  });

  it('Inventory Management stays under ADMIN until the Assets switch is on too', () => {
    expect(view(input('ADMIN', { ...ON, retireInventory: false })).ADMIN).toEqual(['Users & Roles', 'Departments', 'Inventory Management']);
    expect(view(input('HR', { ...ON, retireInventory: false })).ADMIN).toEqual(['Inventory Management']);
  });

  it('HR Management lists only the tabs the person may open', () => {
    const access = { ...ON, tabs: { people: true, attendance: false, assets: true } };
    expect(view(input('ADMIN', access)).ANALYTICS).toEqual(['HR Management [People · Assets]']);
  });
});

describe('SALES', () => {
  it('Sales CRM only for people with access', () => {
    expect(view(input('EMPLOYEE', OFF, true)).SALES).toEqual(['Sales CRM']);
    expect(view(input('EMPLOYEE', OFF, false)).SALES).toBeUndefined();
  });
});

describe('activeHref: the one item to highlight', () => {
  const hrefs = ['/dashboard', '/attendance', '/attendance/admin', '/leave', '/analytics', '/analytics/hr', '/analytics/hr/people', '/settings'];
  it.each([
    ['/attendance', '/attendance'],
    ['/attendance/admin', '/attendance/admin'],
    ['/attendance/import', '/attendance'],
    ['/leave', '/leave'],
    ['/analytics/hr/people', '/analytics/hr/people'],
    ['/analytics/hr', '/analytics/hr'],
    ['/analytics', '/analytics'],
    ['/nowhere', null],
  ])('%s -> %s', (pathname, expected) => {
    expect(activeHref(pathname, hrefs)).toBe(expected);
  });
  it('the ticket Analytics item is never active inside HR Management', () => {
    expect(activeHref('/analytics/hr/assets', ['/analytics'])).toBeNull();
  });
});

describe('Work and Productivity and Team (owner, 9 Dec 2026)', () => {
  const WORK_ON = {
    workProductivity: { visible: true, scope: 'COMPANY' as const, tabs: { tickets: true, workday: true, productivity: false } },
    team: { visible: true, scope: 'COMPANY' as const },
  };
  const WORK_OFF = {
    workProductivity: { visible: false, scope: 'COMPANY' as const, tabs: { tickets: false, workday: false, productivity: false } },
    team: { visible: false, scope: 'COMPANY' as const },
  };

  it.each(Object.keys(PEOPLE))('%s: switches off adds nothing', (who) => {
    expect(view({ ...input(who, OFF), workAccess: WORK_OFF })).toEqual(view(input(who, OFF)));
    expect(view({ ...input(who, ON), workAccess: null })).toEqual(view(input(who, ON)));
  });

  it('switches on: right under HR Management, with the allowed tabs, then Team', () => {
    expect(view({ ...input('ADMIN', ON), workAccess: WORK_ON }).ANALYTICS).toEqual([HRM, 'Work and Productivity [Tickets · Workday]', 'Team']);
  });

  it('the server decides per person: an HR employee may get Team alone', () => {
    const hrOnly = { ...WORK_OFF, team: { visible: true, scope: 'COMPANY' as const } };
    expect(view({ ...input('HR', ON), workAccess: hrOnly }).ANALYTICS).toEqual([HRM, 'Team']);
  });

  it('the old Analytics item never lights up inside the new pages', () => {
    const hrefs = ['/analytics', '/analytics/work', '/analytics/work/tickets', '/analytics/team'];
    expect(activeHref('/analytics/work/tickets', hrefs)).toBe('/analytics/work/tickets');
    expect(activeHref('/analytics/team', ['/analytics'])).toBeNull();
    expect(activeHref('/analytics/work', ['/analytics'])).toBeNull();
  });
});
