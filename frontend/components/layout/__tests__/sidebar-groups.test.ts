/**
 * One sidebar, five sections (owner, 14 Dec 2026): APEX HOME · APEX BUSINESS · APEX WORKFORCE ·
 * APEX OPERATIONS · APEX INTELLIGENCE. The exact visible items for every role with the
 * HR Management switches off and on. A section with nothing in it is not listed.
 * Synthetic data only.
 */
import { INSIGHTS_NAV_ITEM } from '@/components/insights/insights-nav';
import type { HrAccess } from '@/components/hr-management/hr-api';
import { CRM_ROUTES, canOpenRoute } from '@apex/sales-crm-shell/crm-routes';
import { allowedTabs } from '@/components/hr-management/hr-nav';
import { activeHref, roleFlags, sectionForPath, sidebarGroups, sidebarNav, visibleLinks, type SidebarGroupsInput } from '../sidebar-nav';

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

const CRM_ALL = { hasWorkspaceAccess: true, actions: ['crm.workspace.open', 'leads.view', 'requirements.manage', 'clients.view', 'trainers.view', 'deals.work', 'dashboard.reports.view', 'database.view', 'crm.settings.manage'] };

const view = (input: SidebarGroupsInput) => {
  const { groups, settings } = sidebarGroups(input);
  const out: Record<string, string[]> = {};
  for (const g of groups) out[g.label] = g.items.map((i) => (i.children?.length ? `${i.label} [${i.children.map((c) => c.label).join(' · ')}]` : i.label));
  expect(settings).toEqual([]);
  return out;
};
const input = (who: string, hrAccess: HrAccess | undefined, crm: typeof CRM_ALL | null = null): SidebarGroupsInput => {
  const p = PEOPLE[who];
  return { role: p.role, isHR: p.isHR, hrAccess, insightsItem: p.insights ? INSIGHTS_NAV_ITEM : null, salesCrm: crm !== null, crmEntitlement: crm };
};

const HOME = ['Home', 'My Attendance', 'Leave', 'Workday notes'];
const ADMIN_OFF = 'Admin [Users & Roles · Departments · Approvals · Activity log · Settings]';
const OPS = ['Tickets', 'Kanban Board', 'Projects', 'Calendar'];
const HRMS = ['Employees', 'Onboarding', 'Offboarding', 'HR approvals', 'Leave management'];
// Payroll is not listed for now (owner, 14 Dec 2026: SHOW_PAYROLL_IN_SIDEBAR).
const WORKFORCE_OFF = [...HRMS, 'Attendance Console', 'Attendance reviews', 'Attendance import'];
// Switch on: Attendance Console and /attendance/reviews redirect to HR Management, so they are not listed.
const WORKFORCE_ON = [...HRMS, 'Attendance import'];
// Team lead and up who are not HR: only the attendance items their role had, while HR Management is off.
const WORKFORCE_LEAD = ['Attendance Console', 'Attendance reviews'];
const OLD_INTELLIGENCE = ['My Team', 'Insights', 'Analytics'];
const HRM = 'HR Management [People · Attendance · Assets]';

describe('switches off', () => {
  const expected: Record<string, Record<string, string[]>> = {
    SUPER_ADMIN: { 'APEX HOME': [...HOME, ADMIN_OFF], 'APEX WORKFORCE': WORKFORCE_OFF, 'APEX OPERATIONS': [...OPS, 'Inventory [Assets · Asset forms]'], 'APEX INTELLIGENCE': OLD_INTELLIGENCE },
    ADMIN: { 'APEX HOME': [...HOME, ADMIN_OFF], 'APEX WORKFORCE': WORKFORCE_OFF, 'APEX OPERATIONS': [...OPS, 'Inventory [Assets · Asset forms]'], 'APEX INTELLIGENCE': OLD_INTELLIGENCE },
    // An HR employee never had Attendance Console, so neither it nor Attendance reviews; Insights as before.
    HR: { 'APEX HOME': [...HOME, 'Departments', 'Settings'], 'APEX WORKFORCE': WORKFORCE_ON, 'APEX OPERATIONS': [...OPS, 'Inventory [Assets · Asset forms]'], 'APEX INTELLIGENCE': ['Insights'] },
    MANAGER: { 'APEX HOME': [...HOME, 'Departments', 'Settings'], 'APEX WORKFORCE': WORKFORCE_LEAD, 'APEX OPERATIONS': OPS, 'APEX INTELLIGENCE': OLD_INTELLIGENCE },
    TEAM_LEAD: { 'APEX HOME': [...HOME, 'Settings'], 'APEX WORKFORCE': WORKFORCE_LEAD, 'APEX OPERATIONS': OPS, 'APEX INTELLIGENCE': OLD_INTELLIGENCE },
    EMPLOYEE: { 'APEX HOME': [...HOME, 'Settings'], 'APEX OPERATIONS': OPS },
    INTERN: { 'APEX HOME': [...HOME, 'Settings'], 'APEX OPERATIONS': OPS },
  };
  it.each(Object.keys(PEOPLE))('%s', (who) => {
    expect(view(input(who, OFF))).toEqual(expected[who]);
    // Access unknown (loading or failed) looks the same as off.
    expect(view(input(who, undefined))).toEqual(expected[who]);
  });
});

describe('switches on: HR Management under APEX INTELLIGENCE, retired pages gone', () => {
  const adminHome = [...HOME, 'My assets', ADMIN_OFF];
  const expected: Record<string, Record<string, string[]>> = {
    SUPER_ADMIN: { 'APEX HOME': adminHome, 'APEX WORKFORCE': WORKFORCE_ON, 'APEX OPERATIONS': [...OPS, 'Inventory [Asset forms]'], 'APEX INTELLIGENCE': [HRM] },
    ADMIN: { 'APEX HOME': adminHome, 'APEX WORKFORCE': WORKFORCE_ON, 'APEX OPERATIONS': [...OPS, 'Inventory [Asset forms]'], 'APEX INTELLIGENCE': [HRM] },
    HR: { 'APEX HOME': [...HOME, 'My assets', 'Departments', 'Settings'], 'APEX WORKFORCE': WORKFORCE_ON, 'APEX OPERATIONS': [...OPS, 'Inventory [Asset forms]'], 'APEX INTELLIGENCE': [HRM] },
    MANAGER: { 'APEX HOME': [...HOME, 'My assets', 'Departments', 'Settings'], 'APEX OPERATIONS': OPS, 'APEX INTELLIGENCE': [HRM] },
    // No HR Management for this team lead and My Team retired: no APEX INTELLIGENCE at all.
    TEAM_LEAD: { 'APEX HOME': [...HOME, 'My assets', 'Settings'], 'APEX OPERATIONS': OPS },
    EMPLOYEE: { 'APEX HOME': [...HOME, 'My assets', 'Settings'], 'APEX OPERATIONS': OPS },
    INTERN: { 'APEX HOME': [...HOME, 'My assets', 'Settings'], 'APEX OPERATIONS': OPS },
  };
  it.each(Object.keys(PEOPLE))('%s', (who) => {
    expect(view(input(who, PEOPLE[who].on))).toEqual(expected[who]);
  });

  it('Assets stays under Inventory until the Assets switch is on too', () => {
    expect(view(input('ADMIN', { ...ON, retireInventory: false }))['APEX OPERATIONS']).toEqual([...OPS, 'Inventory [Assets · Asset forms]']);
  });

  it('HR Management lists only the tabs the person may open', () => {
    const access = { ...ON, tabs: { people: true, attendance: false, assets: true } };
    expect(view(input('ADMIN', access))['APEX INTELLIGENCE']).toEqual(['HR Management [People · Assets]']);
  });
});

describe('retired pages: never listed once their switch is on; some never at all', () => {
  const NEVER = ['/attendance-v2', '/home-v2', '/teams', '/hrms'];
  const UNTIL_SWITCH = ['/attendance/admin', '/attendance/reviews', '/insights', '/analytics', '/team'];
  it.each(Object.keys(PEOPLE))('%s', (who) => {
    for (const hr of [OFF, PEOPLE[who].on, undefined]) {
      const hrefs = visibleLinks(sidebarGroups(input(who, hr, CRM_ALL)).groups).map((l) => l.href);
      for (const href of NEVER) expect(hrefs).not.toContain(href);
      expect(hrefs.some((h) => h.startsWith('/insights/'))).toBe(false);
      if (hr?.retireOldPages) for (const href of UNTIL_SWITCH) expect(hrefs).not.toContain(href);
    }
  });
});

describe('APEX BUSINESS', () => {
  it('only for people with Sales CRM access, and only the pages their entitlement opens', () => {
    expect(view(input('EMPLOYEE', OFF, CRM_ALL))['APEX BUSINESS']).toEqual(['Dashboard', 'Leads', 'Requirements & Sourcing', 'Pipeline [Clients]', 'Trainers', 'Deals', 'Analytics and Reports', 'Database', 'CRM Settings']);
    expect(view(input('EMPLOYEE', OFF, { hasWorkspaceAccess: true, actions: ['crm.workspace.open', 'leads.view'] }))['APEX BUSINESS']).toEqual(['Dashboard', 'Leads']);
    expect(view(input('EMPLOYEE', OFF))['APEX BUSINESS']).toBeUndefined();
    expect(view({ ...input('EMPLOYEE', OFF), salesCrm: true, crmEntitlement: { hasWorkspaceAccess: false, actions: [] } })['APEX BUSINESS']).toBeUndefined();
  });

  it('Business sits right after Home', () => {
    expect(Object.keys(view(input('ADMIN', OFF, CRM_ALL)))).toEqual(['APEX HOME', 'APEX BUSINESS', 'APEX WORKFORCE', 'APEX OPERATIONS', 'APEX INTELLIGENCE']);
  });
});

describe('APEX WORKFORCE', () => {
  it('HR items for HR and admins only; team lead and up get only their attendance items; never the Planned HRMS panels', () => {
    for (const who of ['EMPLOYEE', 'INTERN']) expect(view(input(who, OFF))['APEX WORKFORCE']).toBeUndefined();
    for (const who of ['MANAGER', 'TEAM_LEAD']) {
      expect(view(input(who, OFF))['APEX WORKFORCE']).toEqual(WORKFORCE_LEAD);
      // HR Management on: both redirect, so the section has nothing for them and is not shown.
      expect(view(input(who, PEOPLE[who].on))['APEX WORKFORCE']).toBeUndefined();
    }
    const hrefs = visibleLinks(sidebarGroups(input('ADMIN', OFF)).groups).map((l) => l.href);
    for (const planned of ['attendance-management', 'documents', 'performance', 'reports']) expect(hrefs).not.toContain(`/hrms?section=${planned}`);
    // Payroll is not listed for now (owner, 14 Dec 2026), for anyone.
    for (const who of Object.keys(PEOPLE)) for (const hr of [OFF, PEOPLE[who].on]) {
      expect(visibleLinks(sidebarGroups(input(who, hr)).groups).map((l) => l.href)).not.toContain('/attendance/payroll');
    }
    // Transfers and Exit clearance are switched off (SHOW_TRANSFERS_AND_EXIT): their pages redirect to /users.
    expect(hrefs).not.toContain('/users/transfers');
    expect(hrefs).not.toContain('/users/clearance');
  });
});

describe('activeHref: the one item to highlight', () => {
  const hrefs = ['/dashboard', '/attendance', '/attendance/reviews', '/leave', '/analytics/hr', '/analytics/hr/people', '/settings', '/hrms?section=employees', '/hrms?section=onboarding'];
  it.each([
    ['/attendance', '', '/attendance'],
    ['/attendance/reviews', '', '/attendance/reviews'],
    ['/attendance/import', '', '/attendance'],
    ['/leave', '', '/leave'],
    ['/analytics/hr/people', '', '/analytics/hr/people'],
    ['/analytics/hr', '', '/analytics/hr'],
    ['/hrms', 'section=employees', '/hrms?section=employees'],
    ['/hrms', 'section=onboarding&x=1', '/hrms?section=onboarding'],
    ['/hrms', '', null],
    ['/hrms', 'section=documents', null],
    ['/nowhere', '', null],
  ])('%s?%s -> %s', (pathname, search, expected) => {
    expect(activeHref(pathname, hrefs, search)).toBe(expected);
  });
  it('the ticket Analytics item is never active inside HR Management', () => {
    expect(activeHref('/analytics/hr/assets', ['/analytics'])).toBeNull();
  });
});

describe('sectionForPath: the section that opens for a page', () => {
  it.each([
    ['/sales-crm', 'business'], ['/sales-crm/clients/abc', 'business'], ['/sales-crm/analytics/reports/x', 'business'],
    ['/hrms', 'workforce'], ['/attendance/reviews', 'workforce'], ['/attendance/payroll', 'workforce'], ['/profile/resignation', 'workforce'], ['/attendance/mobile-punch/h1', 'workforce'],
    ['/tickets/new', 'operations'], ['/projects/p1', 'operations'], ['/asset-forms/f1', 'operations'],
    ['/analytics/hr/people', 'intelligence'], ['/analytics/work/tickets', 'intelligence'], ['/analytics/team', 'intelligence'], ['/team', 'intelligence'], ['/reports', 'intelligence'],
    ['/dashboard', 'home'], ['/attendance', 'home'], ['/users/u1/profile', 'home'], ['/teams/t1', 'home'], ['/admin/approvals', 'home'], ['/settings/workspace', 'home'], ['/profile', 'home'],
    ['/nowhere', null],
  ])('%s -> %s', (pathname, expected) => {
    expect(sectionForPath(pathname)).toBe(expected);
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
    expect(view({ ...input('ADMIN', ON), workAccess: WORK_ON })['APEX INTELLIGENCE']).toEqual([HRM, 'Work and Productivity [Tickets · Workday]', 'Team']);
  });

  it('the server decides per person: an HR employee may get Team alone', () => {
    const hrOnly = { ...WORK_OFF, team: { visible: true, scope: 'COMPANY' as const } };
    expect(view({ ...input('HR', ON), workAccess: hrOnly })['APEX INTELLIGENCE']).toEqual([HRM, 'Team']);
  });
});

describe('nobody gets a link to a page they could not open before (owner, 14 Dec 2026)', () => {
  // Before: the main sidebar, the HRMS sidebar (HR and admins) and the Sales CRM sidebar (its entitlement).
  const HRMS_BEFORE = ['overview', 'employees', 'attendance-management', 'leave-management', 'documents', 'hr-approvals', 'onboarding', 'offboarding', 'performance', 'reports'].map((s) => `/hrms?section=${s}`);
  const before = (i: SidebarGroupsInput) => {
    const nav = sidebarNav(i);
    const { isAdmin } = roleFlags(i.role);
    return new Set([
      ...Object.values(nav).flat().map((item) => item.href),
      ...allowedTabs(i.hrAccess).map((tab) => tab.href), // HR Management's tabs, listed under it before too
      ...(i.isHR || isAdmin ? ['/hrms', ...HRMS_BEFORE] : []),
      ...(i.salesCrm ? CRM_ROUTES.filter((r) => canOpenRoute(r, i.crmEntitlement)).map((r) => r.href) : []),
    ]);
  };
  // New sidebar entries, each for a page the person could already open (page guard in brackets).
  const newFor = (i: SidebarGroupsInput) => {
    const { isAdmin, isTeamLead } = roleFlags(i.role);
    return new Set([
      '/workday-notes', // [signed in; your own notes]
      '/calendar', // [signed in; server-scoped tickets and leave]
      ...(isAdmin ? ['/admin/approvals', '/admin/activity'] : []), // [approvals: server-filtered queue] [activity: Settings tab, team lead and up]
      ...(i.isHR || isAdmin ? ['/asset-forms', '/attendance/import', '/attendance/payroll'] : []), // [asset forms: everyone] [import and payroll: HR or admin]
      ...(isTeamLead ? ['/attendance/reviews'] : []), // [the Attendance Console reviews tab they already had]
    ]);
  };

  const CRM_SOME = { hasWorkspaceAccess: true, actions: ['crm.workspace.open', 'leads.view', 'clients.view'] };
  it.each(Object.keys(PEOPLE))('%s', (who) => {
    for (const hr of [OFF, PEOPLE[who].on, undefined]) {
      for (const crm of [null, CRM_SOME, CRM_ALL]) {
        const i = input(who, hr, crm);
        const allowed = before(i);
        newFor(i).forEach((href) => allowed.add(href));
        const extra = visibleLinks(sidebarGroups(i).groups).map((l) => l.href).filter((href) => !allowed.has(href));
        expect(extra).toEqual([]);
      }
    }
  });
});

describe('no role loses a link to a page that is not retired under the current switches (owner review, 14 Dec 2026)', () => {
  // The old menus' links, as the old code gave them (sidebarNav already drops what is retired under these switches).
  const oldLinks = (i: SidebarGroupsInput) => {
    const { isAdmin } = roleFlags(i.role);
    return [
      ...Object.values(sidebarNav(i)).flat().map((item) => item.href),
      ...allowedTabs(i.hrAccess).map((tab) => tab.href),
      ...(i.isHR || isAdmin ? HRMS_KEPT : []),
      ...(i.salesCrm ? CRM_ROUTES.filter((r) => canOpenRoute(r, i.crmEntitlement)).map((r) => r.href) : []),
    ];
  };
  // HRMS sections still listed. Overview and the Planned panels (Attendance management, Documents, Performance, HR reports) are
  // left out by the contract; /hrms itself still opens.
  const HRMS_KEPT = ['employees', 'leave-management', 'hr-approvals', 'onboarding', 'offboarding'].map((s) => `/hrms?section=${s}`);

  const CRM_SOME = { hasWorkspaceAccess: true, actions: ['crm.workspace.open', 'leads.view', 'clients.view'] };
  it.each(Object.keys(PEOPLE))('%s, HR Management off and on', (who) => {
    for (const hr of [OFF, PEOPLE[who].on, undefined]) {
      for (const crm of [null, CRM_SOME, CRM_ALL]) {
        const i = input(who, hr, crm);
        const now = new Set(visibleLinks(sidebarGroups(i).groups).map((l) => l.href));
        const lost = oldLinks(i).filter((href) => !now.has(href));
        expect({ who, retireOldPages: hr?.retireOldPages ?? null, crm: crm?.actions.length ?? 0, lost }).toEqual({ who, retireOldPages: hr?.retireOldPages ?? null, crm: crm?.actions.length ?? 0, lost: [] });
      }
    }
  });
});
