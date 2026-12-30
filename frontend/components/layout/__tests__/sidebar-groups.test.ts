/**
 * Sidebar v3 (owner, 14 Dec 2026): APEX HOME · APEX BUSINESS · APEX WORKFORCE · APEX OPERATIONS ·
 * APEX INTELLIGENCE. Everything about people is in Workforce; Intelligence holds analytics only;
 * nothing is listed twice; Settings is in the profile menu. The exact visible items for every role
 * with the HR Management switches off and on. A section with nothing in it is not listed.
 * Synthetic data only.
 */
import { INSIGHTS_NAV_ITEM } from '@/components/insights/insights-nav';
import type { HrAccess } from '@/components/hr-management/hr-api';
import { CRM_ROUTES, canOpenRoute } from '@apex/sales-crm-shell/crm-routes';
import { allowedTabs, retiredRedirectTarget } from '@/components/hr-management/hr-nav';
import { activeHref, roleFlags, sectionForPath, sidebarGroups, sidebarNav, visibleLinks, type SidebarGroupsInput } from '../sidebar-nav';
import { profileMenuGroups } from '../profile-menu-groups';

const OFF: HrAccess = { visible: false, scope: 'NONE', tabs: { people: false, attendance: false, assets: false }, selfService: { myAssets: false }, retireOldPages: false, retireInventory: false };
const ON: HrAccess = { visible: true, scope: 'COMPANY', tabs: { people: true, attendance: true, assets: true }, selfService: { myAssets: true }, retireOldPages: true, retireInventory: true };
const ON_NO_HR: HrAccess = { ...ON, visible: false, scope: 'NONE', tabs: { people: false, attendance: false, assets: false } };

type Case = { role: string; isHR: boolean; insights: boolean; on: HrAccess };
const PEOPLE: Record<string, Case> = {
  SUPER_ADMIN: { role: 'SUPER_ADMIN', isHR: false, insights: true, on: ON },
  ADMIN: { role: 'ADMIN', isHR: false, insights: true, on: ON },
  HR: { role: 'EMPLOYEE', isHR: true, insights: true, on: ON },
  // A manager sees their team: People and Attendance (Assets is company-wide only, the server's rule).
  MANAGER: { role: 'MANAGER', isHR: false, insights: true, on: { ...ON, scope: 'TEAM', tabs: { people: true, attendance: true, assets: false } } },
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
const hrefsOf = (i: SidebarGroupsInput) => visibleLinks(sidebarGroups(i).groups).map((l) => l.href);
// Leave is opened from My Attendance, not the menu (owner, 14 Dec 2026).
const HOME = ['Home', 'My Attendance', 'Workday notes'];
const OPS = ['My work', 'Tickets', 'Kanban Board', 'Projects', 'Calendar'];
const HRMS_OFF = ['Employees', 'Onboarding', 'Offboarding', 'HR approvals', 'Leave management'];
const ADMIN_TAIL = ['Users & Roles', 'Departments', 'Activity log'];
// My Team is back while HR Management is off (owner, 9 Dec 2026).
const OLD_INTELLIGENCE = ['My Team', 'Insights', 'Analytics'];
// Switches on: the HR Management pages replace the duplicates (HRMS Employees and Leave management, the old Attendance pages, Inventory).
// Attendance and Assets are one link each (owner, 14 Dec 2026); their views (Asset forms too) are tabs on the page.
const ASSETS_ON = ['Assets'];
const HR_ON = ['Employees', 'Onboarding', 'Offboarding', 'HR approvals', 'Attendance', ...ASSETS_ON];
const HR_INTEL = ['People', 'Attendance', 'Assets'];

describe('switches off: the old links stay until their switch, now grouped by section', () => {
  const expected: Record<string, Record<string, string[]>> = {
    SUPER_ADMIN: { 'HOME': HOME, 'WORKFORCE': [...HRMS_OFF, 'Import sheet', 'Attendance Console', 'Attendance reviews', 'Asset register', 'Asset forms', ...ADMIN_TAIL], 'OPERATIONS': OPS, 'INTELLIGENCE': OLD_INTELLIGENCE },
    ADMIN: { 'HOME': HOME, 'WORKFORCE': [...HRMS_OFF, 'Import sheet', 'Attendance Console', 'Attendance reviews', 'Asset register', 'Asset forms', ...ADMIN_TAIL], 'OPERATIONS': OPS, 'INTELLIGENCE': OLD_INTELLIGENCE },
    // An HR employee never had Attendance Console, so neither it nor Attendance reviews; Insights as before.
    HR: { 'HOME': HOME, 'WORKFORCE': [...HRMS_OFF, 'Import sheet', 'Asset register', 'Asset forms', 'Departments'], 'OPERATIONS': OPS, 'INTELLIGENCE': ['Insights'] },
    MANAGER: { 'HOME': HOME, 'WORKFORCE': ['Attendance Console', 'Attendance reviews', 'Departments', 'Activity log'], 'OPERATIONS': OPS, 'INTELLIGENCE': OLD_INTELLIGENCE },
    TEAM_LEAD: { 'HOME': HOME, 'WORKFORCE': ['Attendance Console', 'Attendance reviews', 'Activity log'], 'OPERATIONS': OPS, 'INTELLIGENCE': OLD_INTELLIGENCE },
    EMPLOYEE: { 'HOME': HOME, 'OPERATIONS': OPS },
    INTERN: { 'HOME': HOME, 'OPERATIONS': OPS },
  };
  it.each(Object.keys(PEOPLE))('%s', (who) => {
    expect(view(input(who, OFF))).toEqual(expected[who]);
    // Access unknown (loading or failed) looks the same as off.
    expect(view(input(who, undefined))).toEqual(expected[who]);
  });
});

describe('switches on: the v3 tree, retired pages gone, nothing listed twice', () => {
  const home = [...HOME, 'My assets'];
  const expected: Record<string, Record<string, string[]>> = {
    SUPER_ADMIN: { 'HOME': home, 'WORKFORCE': [...HR_ON, ...ADMIN_TAIL], 'OPERATIONS': OPS, 'INTELLIGENCE': HR_INTEL },
    ADMIN: { 'HOME': home, 'WORKFORCE': [...HR_ON, ...ADMIN_TAIL], 'OPERATIONS': OPS, 'INTELLIGENCE': HR_INTEL },
    // HR who are not admins: the old import page, labelled Import sheet (owner, 14 Dec 2026: they keep it).
    HR: { 'HOME': home, 'WORKFORCE': ['Employees', 'Onboarding', 'Offboarding', 'HR approvals', 'Attendance', 'Import sheet', ...ASSETS_ON, 'Departments'], 'OPERATIONS': OPS, 'INTELLIGENCE': HR_INTEL },
    MANAGER: { 'HOME': home, 'WORKFORCE': ['Employees', 'Attendance', 'Departments', 'Activity log'], 'OPERATIONS': OPS, 'INTELLIGENCE': ['People', 'Attendance'] },
    // No HR Management for this team lead and My Team retired: Workforce holds only Activity log, no APEX INTELLIGENCE.
    TEAM_LEAD: { 'HOME': home, 'WORKFORCE': ['Activity log'], 'OPERATIONS': OPS },
    EMPLOYEE: { 'HOME': home, 'OPERATIONS': OPS },
    INTERN: { 'HOME': home, 'OPERATIONS': OPS },
  };
  it.each(Object.keys(PEOPLE))('%s', (who) => {
    expect(view(input(who, PEOPLE[who].on))).toEqual(expected[who]);
  });

  it.each(Object.keys(PEOPLE))('%s: no link is listed twice, with any switches', (who) => {
    for (const hr of [OFF, PEOPLE[who].on, undefined]) {
      const hrefs = hrefsOf(input(who, hr, CRM_ALL));
      expect(hrefs.filter((h, at) => hrefs.indexOf(h) !== at)).toEqual([]);
    }
  });

  it('the old Asset register stays until the Assets switch retires it', () => {
    const access = { ...ON, tabs: { people: true, attendance: true, assets: false }, retireInventory: false };
    expect(view(input('ADMIN', access))['WORKFORCE']).toEqual(expect.arrayContaining(['Asset register', 'Asset forms']));
    expect(hrefsOf(input('ADMIN', access))).toContain('/assets');
  });

  it('each HR Management page is listed only when the person may open it; its old link stays until then', () => {
    const access = { ...ON, tabs: { people: true, attendance: false, assets: true } };
    expect(view(input('ADMIN', access))['INTELLIGENCE']).toEqual(['People', 'Assets']);
    // No Attendance tab: the old import page and HRMS Leave management stay.
    expect(view(input('ADMIN', access))['WORKFORCE']).toEqual(['Employees', 'Onboarding', 'Offboarding', 'HR approvals', 'Leave management', 'Import sheet', ...ASSETS_ON, ...ADMIN_TAIL]);
  });

  it('Workforce links open the work views, Intelligence links the analytics view, of the same pages', () => {
    const hrefs = hrefsOf(input('ADMIN', ON));
    expect(hrefs).toEqual(expect.arrayContaining([
      '/analytics/hr/people#directory', '/analytics/hr/attendance#daily', '/analytics/hr/assets#register',
      '/analytics/hr/people#analytics', '/analytics/hr/attendance#analytics', '/analytics/hr/assets#analytics',
    ]));
    expect(hrefs).not.toContain('/attendance/import');
    // The page views are tabs on the page, not menu items.
    for (const view of ['attendance#requests', 'attendance#monthly', 'attendance#balances', 'attendance#import', 'assets#requests']) expect(hrefs).not.toContain(`/analytics/hr/${view}`);
  });
});

describe('retired pages: never listed once their switch is on; some never at all', () => {
  const NEVER = ['/attendance-v2', '/home-v2', '/teams', '/hrms', '/settings', '/admin/approvals', '/users/clearance'];
  const UNTIL_SWITCH = ['/attendance/admin', '/attendance/reviews', '/insights', '/analytics', '/team'];
  it.each(Object.keys(PEOPLE))('%s', (who) => {
    for (const hr of [OFF, PEOPLE[who].on, undefined]) {
      const hrefs = hrefsOf(input(who, hr, CRM_ALL));
      for (const href of NEVER) expect(hrefs).not.toContain(href);
      expect(hrefs.some((h) => h.startsWith('/insights/'))).toBe(false);
      if (hr?.retireOldPages) for (const href of UNTIL_SWITCH) expect(hrefs).not.toContain(href);
    }
  });
});

describe('BUSINESS', () => {
  it('only for people with Sales CRM access, and only the pages their entitlement opens', () => {
    // Owner 2026-12-14: Sales Dashboard and Sales Reports; Clients, Trainers and Deals under Pipeline; Database is the Database tab of CRM Settings, which opens from the profile menu only (owner 2026-12-18).
    expect(view(input('EMPLOYEE', OFF, CRM_ALL))['BUSINESS']).toEqual(['Sales Dashboard', 'Leads', 'Requirement Sourcing', 'Pipeline [Clients · Trainers · Deals]', 'Sales Reports']);
    expect(view(input('EMPLOYEE', OFF, { hasWorkspaceAccess: true, actions: ['crm.workspace.open', 'leads.view'] }))['BUSINESS']).toEqual(['Sales Dashboard', 'Leads']);
    expect(view(input('EMPLOYEE', OFF))['BUSINESS']).toBeUndefined();
    expect(view({ ...input('EMPLOYEE', OFF), salesCrm: true, crmEntitlement: { hasWorkspaceAccess: false, actions: [] } })['BUSINESS']).toBeUndefined();
  });

  it('Business sits right after Home', () => {
    expect(Object.keys(view(input('ADMIN', OFF, CRM_ALL)))).toEqual(['HOME', 'BUSINESS', 'WORKFORCE', 'OPERATIONS', 'INTELLIGENCE']);
  });
});

describe('WORKFORCE', () => {
  it('HR items for HR and admins only; others only what their role opens; never the Planned HRMS panels', () => {
    for (const who of ['EMPLOYEE', 'INTERN']) for (const hr of [OFF, PEOPLE[who].on]) expect(view(input(who, hr))['WORKFORCE']).toBeUndefined();
    for (const who of ['MANAGER', 'TEAM_LEAD']) for (const hr of [OFF, PEOPLE[who].on]) {
      const hrefs = hrefsOf(input(who, hr));
      for (const hrOnly of ['/hrms?section=onboarding', '/hrms?section=offboarding', '/hrms?section=hr-approvals', '/attendance/import', '/asset-forms', '/analytics/hr/attendance#balances', '/analytics/hr/attendance#import', '/users']) expect(hrefs).not.toContain(hrOnly);
    }
    const hrefs = hrefsOf(input('ADMIN', OFF));
    for (const planned of ['overview', 'attendance-management', 'documents', 'performance', 'reports']) expect(hrefs).not.toContain(`/hrms?section=${planned}`);
    // Payroll is not listed for now (owner, 14 Dec 2026), for anyone. Transfers stays off (SHOW_TRANSFERS_AND_EXIT).
    for (const who of Object.keys(PEOPLE)) for (const hr of [OFF, PEOPLE[who].on]) {
      expect(hrefsOf(input(who, hr))).not.toContain('/attendance/payroll');
      expect(hrefsOf(input(who, hr))).not.toContain('/users/transfers');
    }
  });

  it('Import sheet (the dialog) is a tab on Attendance for admins; HR who are not admins keep the old import page', () => {
    expect(hrefsOf(input('ADMIN', ON))).toContain('/analytics/hr/attendance#daily');
    expect(hrefsOf(input('ADMIN', ON))).not.toContain('/attendance/import');
    expect(hrefsOf(input('HR', ON))).toContain('/attendance/import');
  });
});

describe('activeHref: the one item to highlight', () => {
  const hrefs = ['/dashboard', '/attendance', '/attendance/reviews', '/leave', '/analytics/hr/people#analytics', '/analytics/hr/people#directory', '/analytics/hr/attendance#daily', '/settings?tab=activity-log', '/hrms?section=employees', '/hrms?section=onboarding'];
  it.each([
    ['/attendance', '', '', '/attendance'],
    ['/attendance/reviews', '', '', '/attendance/reviews'],
    ['/attendance/import', '', '', '/attendance'],
    ['/leave', '', '', '/leave'],
    ['/analytics/hr/people', '', '', '/analytics/hr/people#analytics'],
    ['/analytics/hr/people', '', '#analytics', '/analytics/hr/people#analytics'],
    ['/analytics/hr/people', '', '#directory', '/analytics/hr/people#directory'],
    ['/analytics/hr/attendance', '', '#requests', '/analytics/hr/attendance#daily'],
    // Any Workforce view of a page lights its one link (#monthly is a tab on Attendance).
    ['/analytics/hr/attendance', '', '#monthly', '/analytics/hr/attendance#daily'],
    ['/settings', 'tab=activity-log', '', '/settings?tab=activity-log'],
    ['/settings', 'tab=profile', '', null],
    ['/hrms', 'section=employees', '', '/hrms?section=employees'],
    ['/hrms', 'section=onboarding&x=1', '', '/hrms?section=onboarding'],
    ['/hrms', '', '', null],
    ['/hrms', 'section=documents', '', null],
    ['/nowhere', '', '', null],
  ])('%s?%s%s -> %s', (pathname, search, hash, expected) => {
    expect(activeHref(pathname, hrefs, search, hash)).toBe(expected);
  });
  it('the ticket Analytics item is never active inside HR Management', () => {
    expect(activeHref('/analytics/hr/assets', ['/analytics'])).toBeNull();
  });
});

describe('sectionForPath: the section that opens for a page', () => {
  it.each([
    ['/sales-crm', '', 'business'], ['/sales-crm/clients/abc', '', 'business'], ['/sales-crm/analytics/reports/x', '', 'business'],
    ['/hrms', '', 'workforce'], ['/attendance/reviews', '', 'workforce'], ['/attendance/payroll', '', 'workforce'], ['/profile/resignation', '', 'workforce'], ['/attendance/mobile-punch/h1', '', 'workforce'],
    ['/asset-forms/f1', '', 'workforce'], ['/assets', '', 'workforce'], ['/users/u1/profile', '', 'workforce'], ['/departments/d1', '', 'workforce'], ['/teams/t1', '', 'workforce'], ['/admin/approvals', '', 'workforce'],
    ['/analytics/hr/people', '#directory', 'workforce'], ['/analytics/hr/attendance', '#daily', 'workforce'], ['/analytics/hr/assets', '#register', 'workforce'],
    ['/tickets/new', '', 'operations'], ['/projects/p1', '', 'operations'],
    ['/analytics/hr/people', '', 'intelligence'], ['/analytics/hr/attendance', '#analytics', 'intelligence'], ['/analytics/work/tickets', '', 'intelligence'], ['/analytics/team', '', 'intelligence'], ['/team', '', 'intelligence'], ['/reports', '', 'intelligence'],
    ['/dashboard', '', 'home'], ['/attendance', '', 'home'], ['/settings/workspace', '', 'home'], ['/profile', '', 'home'],
    ['/nowhere', '', null],
  ])('%s%s -> %s', (pathname, hash, expected) => {
    expect(sectionForPath(pathname, hash)).toBe(expected);
  });
});

describe('Work and Productivity and Team in APEX INTELLIGENCE (analytics only)', () => {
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

  it('switches on: People, Attendance, Assets, then the allowed Work tabs, then Team', () => {
    expect(view({ ...input('ADMIN', ON), workAccess: WORK_ON })['INTELLIGENCE']).toEqual([...HR_INTEL, 'Tickets', 'Workday', 'Team']);
  });

  it('the server decides per person: an HR employee may get Team alone', () => {
    const hrOnly = { ...WORK_OFF, team: { visible: true, scope: 'COMPANY' as const } };
    expect(view({ ...input('HR', ON), workAccess: hrOnly })['INTELLIGENCE']).toEqual([...HR_INTEL, 'Team']);
  });
});

// The menus before v3 (PR #355 on staging): the old sidebarNav links, HR Management and its tabs, the HRMS
// sections then listed, the Sales CRM pages, and the entries #355 added. Retired links are left out by the
// same rules the pages use (sidebarNav's withoutRetired, and retiredRedirectTarget for the #355 additions).
const HRMS_V2 = ['employees', 'leave-management', 'hr-approvals', 'onboarding', 'offboarding'].map((s) => `/hrms?section=${s}`);
const v2Links = (i: SidebarGroupsInput) => {
  const { isAdmin, isTeamLead } = roleFlags(i.role);
  const hrOrAdmin = i.isHR || isAdmin;
  const added = [
    '/workday-notes', '/calendar',
    ...(isAdmin ? ['/admin/approvals', '/admin/activity'] : []),
    ...(hrOrAdmin ? ['/asset-forms', '/attendance/import'] : []),
    ...(isTeamLead ? ['/attendance/reviews'] : []),
  ].filter((href) => retiredRedirectTarget(href, '', i.hrAccess) === null);
  return [
    ...Object.values(sidebarNav(i)).flat().map((item) => item.href),
    ...allowedTabs(i.hrAccess).map((tab) => tab.href),
    ...(hrOrAdmin ? HRMS_V2 : []),
    ...(i.salesCrm ? CRM_ROUTES.filter((r) => canOpenRoute(r, i.crmEntitlement)).map((r) => r.href) : []),
    ...added,
  ];
};
/** The page a link opens, without the view hash: #directory and #analytics are views of the same page. */
const page = (href: string) => href.split('#')[0];
const CRM_SOME = { hasWorkspaceAccess: true, actions: ['crm.workspace.open', 'leads.view', 'clients.view'] };

describe('nobody gets a link to a page they could not open before (v3)', () => {
  // New sidebar entries, each for a page the person could already open (page guard in brackets).
  const newFor = (i: SidebarGroupsInput) => {
    const { isTeamLead } = roleFlags(i.role);
    return [
      ...(isTeamLead ? ['/settings?tab=activity-log', '/admin/activity'] : []), // [the Activity log: team lead and up, as SettingsCenter shows it]
    ];
  };
  it.each(Object.keys(PEOPLE))('%s', (who) => {
    for (const hr of [OFF, PEOPLE[who].on, undefined]) {
      for (const crm of [null, CRM_SOME, CRM_ALL]) {
        const i = input(who, hr, crm);
        const allowed = new Set([...v2Links(i), ...newFor(i)].map(page));
        const extra = hrefsOf(i).filter((href) => !allowed.has(page(href)));
        expect({ who, extra }).toEqual({ who, extra: [] });
      }
    }
  });
});

describe('no role loses a link to a page that is not retired under the current switches (v3)', () => {
  // Owner's v3 removals (14 Dec 2026): each old link is replaced by another that must then be listed.
  const replacement = (href: string, i: SidebarGroupsInput): string | null => {
    const tabs = allowedTabs(i.hrAccess).map((t) => t.key);
    const company = i.hrAccess?.scope === 'COMPANY';
    const { isAdmin } = roleFlags(i.role);
    if (href === '/settings') return 'profile-menu:/settings?tab=profile'; // Settings → the profile menu
    if (href === '/admin/approvals') return '/hrms?section=hr-approvals'; // Approvals → HR approvals
    if (href === '/leave') return '/attendance'; // Leave → opened from My Attendance (owner, 14 Dec 2026)
    if (href === '/asset-forms' && tabs.includes('assets')) return '/analytics/hr/assets'; // → the Asset forms tab on Assets
    if (href === '/analytics/hr') return `/analytics/hr/${tabs[0]}`; // the HR Management item → its pages
    if (href === '/hrms?section=employees' && tabs.includes('people')) return '/analytics/hr/people'; // HRMS Employees → People list
    if (href === '/hrms?section=leave-management' && tabs.includes('attendance') && company) return '/analytics/hr/attendance'; // → Attendance, Leave balances
    if (href === '/attendance/import' && tabs.includes('attendance') && company && isAdmin) return '/analytics/hr/attendance'; // → Import sheet
    // CRM Settings, and Database (its Database tab, owner 2026-12-14), open from the profile menu's CRM settings (owner 2026-12-18).
    if (href === '/sales-crm/settings' || href === '/sales-crm/database') {
      const first = profileMenuGroups(i.role, (i.salesCrm && i.crmEntitlement?.hasWorkspaceAccess ? i.crmEntitlement.actions : null)).find((g) => g.id === 'crm')?.items[0];
      return first ? `profile-menu:${first.href}` : null;
    }
    return null;
  };
  it.each(Object.keys(PEOPLE))('%s, HR Management off and on', (who) => {
    for (const hr of [OFF, PEOPLE[who].on, undefined]) {
      for (const crm of [null, CRM_SOME, CRM_ALL]) {
        const i = input(who, hr, crm);
        const now = new Set([
          ...hrefsOf(i).map(page),
          ...profileMenuGroups(i.role, (i.salesCrm && i.crmEntitlement?.hasWorkspaceAccess ? i.crmEntitlement.actions : null)).flatMap((g) => g.items.map((item) => `profile-menu:${item.href}`)),
        ]);
        const lost = v2Links(i).filter((href) => {
          if (now.has(page(href))) return false;
          const instead = replacement(href, i);
          return !(instead && now.has(page(instead)));
        });
        expect({ who, retireOldPages: hr?.retireOldPages ?? null, crm: crm?.actions.length ?? 0, lost }).toEqual({ who, retireOldPages: hr?.retireOldPages ?? null, crm: crm?.actions.length ?? 0, lost: [] });
      }
    }
  });
});

describe('profile menu (sidebar v3)', () => {
  const labels = (role: string) => profileMenuGroups(role).map((g) => `${g.label} [${g.items.map((i) => i.label).join(' · ')}]`);
  it.each([
    ['SUPER_ADMIN', 'admin'], ['ADMIN', 'admin'], ['MANAGER', 'lead'], ['TEAM_LEAD', 'lead'], ['EMPLOYEE', 'everyone'], ['INTERN', 'everyone'],
  ])('%s', (role, level) => {
    const expected = [
      'Profile [Profile]',
      'General settings [Security · Display & theme · Notifications · My policies]',
      ...(level !== 'everyone' ? ['Team settings [Operations]'] : []),
      ...(level === 'admin' ? ['Organization settings [Company profile · Policies · Compliance · Hierarchy · Ticket classification]'] : []),
    ];
    expect(labels(role)).toEqual(expected);
  });
  it('CRM settings (owner, 18 Dec 2026): after Team settings, one link per CRM settings section the CRM actions open', () => {
    const crm = (actions: string[] | null) => profileMenuGroups('MANAGER', actions).find((g) => g.id === 'crm');
    expect(profileMenuGroups('ADMIN', ['database.view', 'crm.settings.manage']).map((g) => g.label))
      .toEqual(['Profile', 'General settings', 'Team settings', 'CRM settings', 'Organization settings']);
    expect(crm(['database.view', 'crm.settings.manage'])?.items).toEqual([
      { href: '/sales-crm/settings?tab=database', label: 'Database' },
      { href: '/sales-crm/settings?tab=configuration', label: 'Advanced configuration' },
      { href: '/sales-crm/settings?tab=templates', label: 'Communication templates' },
    ]);
    expect(crm(['database.view'])?.items.map((i) => i.label)).toEqual(['Database']);
    expect(crm(['crm.settings.manage'])?.items.map((i) => i.label)).toEqual(['Advanced configuration', 'Communication templates']);
    // CRM access without a settings action, or no CRM access at all: no group.
    expect(crm(['crm.workspace.open', 'leads.view'])).toBeUndefined();
    expect(crm(null)).toBeUndefined();
  });
  it('lists no Feature switches and no Activity log (it is in APEX WORKFORCE)', () => {
    const hrefs = profileMenuGroups('SUPER_ADMIN').flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs).not.toContain('/settings?tab=feature-switches');
    expect(hrefs).not.toContain('/settings?tab=activity-log');
  });
});
