// Which items the left sidebar shows, by role, the HR flag and the feature switches.
// No React here, so every role can be tested with the switches off and on.
//
// Switches off (or the access call not answered): the sidebar is as it was before
// HR Management existed. Switches on: the retired pages leave (their URLs redirect,
// see hr-nav.ts) and HR Management / My assets appear. Leave is never retired.
import {
  ArrowLeftRight, BarChart3, BriefcaseBusiness, Building2, ChartPie, Clock, House, IdCard, Workflow, CalendarCheck, CalendarDays, CalendarOff, ClipboardCheck, ClipboardList, Database,
  DoorOpen, FileText, FolderKanban, GitBranch, GraduationCap, Handshake, History, Kanban, ListTodo, LayoutDashboard,
  NotebookPen, Package, Settings, ShieldCheck, Target, Ticket, Upload, UserMinus, UserPlus, Users, Wallet, type LucideIcon,
} from 'lucide-react';
import { CRM_ROUTES, canOpenRoute, type CrmEntitlementLike } from '@apex/sales-crm-shell/crm-routes';
import { SHOW_TRANSFERS_AND_EXIT } from '@/components/transitions/feature';
import type { HrAccess } from '@/components/hr-management/hr-api';
import { HR_BASE, MY_ASSETS_HREF, MY_ATTENDANCE_HREF, allowedTabs, hrManagementNavItem, retiredRedirectTarget, retiringInventory, splitSelfService, withoutRetired } from '@/components/hr-management/hr-nav';
import type { WorkAccess } from '@/components/work-analytics/work-api';
import { ANALYTICS_VIEW, sectionForHash } from '@/components/hr-management/hr-view-mode';
import { TEAM_HREF, WP_BASE, allowedWpTabs, workNavItems } from '@/components/work-analytics/work-nav';

export interface SidebarItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const BASE_NAV: SidebarItem[] = [
  { href: '/dashboard', label: 'Home', icon: LayoutDashboard },
  { href: '/my-work', label: 'My work', icon: ListTodo },
  { href: '/tickets', label: 'Tickets', icon: Ticket },
  { href: '/kanban', label: 'Kanban Board', icon: Kanban },
  { href: '/projects', label: 'Projects', icon: FolderKanban },
  // Manage Teams is gone (QC): teams are created and managed inside their
  // department. Managers and HR, who used Manage Teams, reach their own
  // departments here; admins have Departments in the Admin section.
  { href: '/departments', label: 'Departments', icon: Building2 },
  { href: '/attendance', label: 'My Attendance', icon: CalendarCheck },
  // Leave is never retired (owner, 8 Dec 2026): #287 had dropped it from the menu.
  { href: '/leave', label: 'Leave', icon: CalendarOff },
];

// My Team is back for team leads and above while HR Management is off; it retires with the other
// old pages when the switch is on (owner, 9 Dec 2026; it had been removed on 7 Dec).
export const TEAMLEAD_NAV: SidebarItem[] = [{ href: '/team', label: 'My Team', icon: Users }];

// Analytics, Attendance Console (monthly report download) and Insights stay in the menu until
// the HR Management switch retires them; never hard-removed (staging's switch rule).
export const MANAGER_NAV: SidebarItem[] = [
  { href: '/analytics', label: 'Analytics', icon: BarChart3 },
  { href: '/attendance/admin', label: 'Attendance Console', icon: CalendarCheck },
];

// Departments is its own item right below Users & Roles for admins (owner, 7 Dec 2026).
export const ADMIN_NAV: SidebarItem[] = [
  { href: '/users', label: 'Users & Roles', icon: Users },
  { href: '/departments', label: 'Departments', icon: Building2 },
  { href: '/assets', label: 'Inventory Management', icon: Package },
];

export const HR_INVENTORY_ITEM: SidebarItem = { href: '/assets', label: 'Inventory Management', icon: Package };
export const SETTINGS_NAV: SidebarItem[] = [{ href: '/settings', label: 'Settings', icon: Settings }];
// Activity log: APEX WORKFORCE opens /admin/activity, the page alone (owner, 14 Dec 2026).

export interface SidebarNavInput {
  role: string;
  isHR: boolean;
  hrAccess?: HrAccess | null;
  /** GET /work-analytics/access: Work and Productivity and Team (switches off or unknown: nothing new). */
  workAccess?: WorkAccess | null;
  /** The Insights item (insightsNavItem), or null when the person may open no tab. */
  insightsItem?: SidebarItem | null;
}

export interface SidebarNav {
  main: SidebarItem[];
  analytics: SidebarItem[];
  selfService: SidebarItem[];
  admin: SidebarItem[];
  /** HR (a flag, not a role) who is not an admin: Inventory Management, until it retires. */
  hr: SidebarItem[];
  settings: SidebarItem[];
}

export function roleFlags(role: string) {
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const isAdmin = role === 'ADMIN' || isSuperAdmin;
  const isManager = role === 'MANAGER' || isAdmin;
  const isTeamLead = role === 'TEAM_LEAD' || isManager;
  return { isSuperAdmin, isAdmin, isManager, isTeamLead };
}

export function sidebarNav({ role, isHR, hrAccess, insightsItem }: SidebarNavInput): SidebarNav {
  const { isAdmin, isManager, isTeamLead } = roleFlags(role);
  // Departments in the main section is for Managers and HR only; admins see it under Admin.
  const showScopedDepartments = (isManager || isHR) && !isAdmin;
  const scopedMainNav = BASE_NAV.filter((item) => item.href !== '/departments' || showScopedDepartments);
  // My assets switched on: My attendance moves from Main to Self-service. Off: Main is unchanged.
  const { main, selfService } = splitSelfService(scopedMainNav, hrAccess);
  const mainExtra = insightsItem ? withoutRetired([insightsItem], hrAccess) : [];
  const hrItem = hrManagementNavItem(hrAccess);
  const reports = isTeamLead ? withoutRetired(MANAGER_NAV, hrAccess) : [];
  const team = isTeamLead ? withoutRetired(TEAMLEAD_NAV, hrAccess) : [];
  return {
    main: [...main, ...team, ...mainExtra],
    analytics: [...(hrItem ? [hrItem] : []), ...reports],
    selfService: selfService as SidebarItem[],
    admin: isAdmin ? withoutRetired(ADMIN_NAV, hrAccess) : [],
    hr: isHR && !isAdmin && !retiringInventory(hrAccess) ? [HR_INVENTORY_ITEM] : [],
    settings: SETTINGS_NAV,
  };
}

// ── One sidebar, five sections (owner, 14 Dec 2026) ──────────────────────────
// APEX HOME · APEX BUSINESS · APEX WORKFORCE · APEX OPERATIONS · APEX INTELLIGENCE, each its own
// dropdown. Sales CRM and HRMS no longer have their own sidebars: their pages are listed here.
//
// Rule: nobody gets a link to a page they could not open before. Every item carries the same
// rule as its page (role, the HR flag, a switch or the Sales CRM entitlement), and a section
// shows only when the person can open something in it. /attendance-v2, /home-v2 and /teams are
// never listed. Attendance Console, Insights, the old Analytics and My Team leave the menu only
// when their retirement switch is on (owner review of 14 Dec 2026): the same withoutRetired /
// retiredRedirectTarget rules decide, so each disappears exactly when its address redirects.

export type SidebarGroupId = 'home' | 'business' | 'workforce' | 'operations' | 'intelligence';

export interface SidebarEntry extends SidebarItem {
  /** Sub-items shown under the entry (HR Management: People · Attendance · Assets). */
  children?: SidebarItem[];
  /** A label over its children (Admin, Pipeline, Inventory), not a link. Its href is only a key. */
  heading?: boolean;
  /** A heading whose children stay hidden until it is clicked (Pipeline); it opens by itself on one of its pages. */
  collapsible?: boolean;
}

export interface SidebarGroup {
  id: SidebarGroupId;
  label: string;
  items: SidebarEntry[];
}

export interface SidebarGroupsInput extends SidebarNavInput {
  /** The backend says this person may open the Sales CRM workspace. */
  salesCrm?: boolean;
  /** The backend's Sales CRM entitlement: which CRM pages this person may open. */
  crmEntitlement?: CrmEntitlementLike | null;
}

/** A flat icon beside each section heading (owner, 17 Dec 2026). */
export const GROUP_ICONS: Record<SidebarGroupId, LucideIcon> = {
  home: House,
  business: BriefcaseBusiness,
  workforce: IdCard,
  operations: Workflow,
  intelligence: ChartPie,
};

/** Intelligence › Work and Productivity tabs, each with its own icon. */
const WP_TAB_ICONS: Record<string, LucideIcon> = { tickets: Ticket, workday: Clock, productivity: ClipboardList };

export const GROUP_LABELS: Record<SidebarGroupId, string> = {
  home: 'HOME',
  business: 'BUSINESS',
  workforce: 'WORKFORCE',
  operations: 'OPERATIONS',
  intelligence: 'INTELLIGENCE',
};

const heading = (key: string, label: string, icon: LucideIcon, children: SidebarItem[]): SidebarEntry[] =>
  children.length ? [{ href: `#${key}`, label, icon, heading: true, children }] : [];

const CRM_ICONS: Record<string, LucideIcon> = {
  '/sales-crm/dashboard': LayoutDashboard,
  '/sales-crm/leads': Target,
  '/sales-crm/requirements-sourcing': ClipboardList,
  '/sales-crm/clients': Building2,
  '/sales-crm/trainers': GraduationCap,
  '/sales-crm/deals': Handshake,
  '/sales-crm/analytics': BarChart3,
  '/sales-crm/database': Database,
};
/**
 * Database is never listed: it is the Database tab of Settings (owner, 14 Dec 2026). CRM Settings is not listed
 * either: it is opened from the profile menu's CRM settings only (owner, 18 Dec 2026).
 */
const HIDDEN_CRM_PAGES = new Set(['/sales-crm/database', '/sales-crm/settings']);
/** Clients, Trainers and Deals sit under Pipeline, hidden until Pipeline is clicked (owner, 14 Dec 2026). */
const PIPELINE_PAGES = new Set(['/sales-crm/clients', '/sales-crm/trainers', '/sales-crm/deals']);

/** The CRM pages the entitlement opens, in the CRM's own order, with Clients, Trainers and Deals under Pipeline. */
export function businessItems(salesCrm: boolean | undefined, entitlement: CrmEntitlementLike | null | undefined): SidebarEntry[] {
  if (!salesCrm || !entitlement?.hasWorkspaceAccess) return [];
  const items: SidebarEntry[] = [];
  const pipeline: SidebarItem[] = [];
  for (const route of CRM_ROUTES) {
    if (!canOpenRoute(route, entitlement) || HIDDEN_CRM_PAGES.has(route.href)) continue;
    const item = { href: route.href, label: route.label, icon: CRM_ICONS[route.href] ?? LayoutDashboard };
    if (!PIPELINE_PAGES.has(route.href)) { items.push(item); continue; }
    if (!pipeline.length) items.push({ href: '#pipeline', label: 'Pipeline', icon: GitBranch, heading: true, collapsible: true, children: pipeline }); // where its first page is
    pipeline.push(item);
  }
  return items;
}

/** Payroll is not listed for now (owner, 14 Dec 2026: no payroll for now). The page stays; true lists it again. */
export const SHOW_PAYROLL_IN_SIDEBAR = false;

/** HRMS sections listed in the sidebar. The Planned panels (Attendance management, Documents, Performance, HR reports) are not. */
export const HRMS_SECTIONS: SidebarItem[] = [
  { href: '/hrms?section=employees', label: 'Employees', icon: Users },
  { href: '/hrms?section=onboarding', label: 'Onboarding', icon: UserPlus },
  { href: '/hrms?section=offboarding', label: 'Offboarding', icon: UserMinus },
  { href: '/hrms?section=hr-approvals', label: 'HR approvals', icon: ClipboardCheck },
  { href: '/hrms?section=leave-management', label: 'Leave management', icon: CalendarOff },
];

/** True when the retired-page redirect would send this link somewhere else (so it is not listed). */
const redirectsAway = (href: string, hrAccess: HrAccess | null | undefined) => {
  const [path, query = ''] = href.split('?');
  return retiredRedirectTarget(path, query ? `?${query}` : '', hrAccess) !== null;
};

/** An HR Management page opened on one view ('#daily'): the hash says which sidebar section it belongs to (hr-view-mode.ts). */
const hrView = (tab: 'people' | 'attendance' | 'assets', view: string) => `${HR_BASE}/${tab}#${view}`;

/** The five sections in order, each with its visible items; a section with no items is left out. */
export function sidebarGroups(input: SidebarGroupsInput): { groups: SidebarGroup[]; settings: SidebarItem[] } {
  const { role, isHR, hrAccess, workAccess } = input;
  const { isAdmin, isManager, isTeamLead } = roleFlags(role);
  const hrOrAdmin = isHR || isAdmin;
  const nav = sidebarNav(input);
  const mine = [...nav.main, ...nav.selfService];
  const find = (href: string) => mine.find((item) => item.href === href);
  const present = (items: Array<SidebarItem | undefined>) => items.filter((i): i is SidebarItem => Boolean(i));
  const keep = (items: SidebarItem[]) => items.filter((item) => !redirectsAway(item.href, hrAccess));
  // Items sidebarNav already gives this person (role and retirement rules applied there), or nothing.
  const fromNav = (list: SidebarItem[], href: string) => list.filter((item) => item.href === href);
  // HR Management tabs this person may open (GET /hr-analytics/access): each needs its switch.
  const tabs = allowedTabs(hrAccess);
  const has = (key: 'people' | 'attendance' | 'assets') => tabs.some((t) => t.key === key);
  const company = hrAccess?.scope === 'COMPANY';
  const hrms = (section: string) => HRMS_SECTIONS.find((item) => item.href === `/hrms?section=${section}`)!;

  // APEX HOME: your own pages. Settings is in the profile menu; Departments, Users & Roles and Activity log are in APEX WORKFORCE.
  // Leave is opened from My Attendance, so it is not a menu item (owner, 14 Dec 2026).
  const home: SidebarEntry[] = present([find('/dashboard'), find(MY_ATTENDANCE_HREF)]);
  home.push({ href: '/workday-notes', label: 'Workday notes', icon: NotebookPen }, ...present([find(MY_ASSETS_HREF)]));

  // APEX WORKFORCE: everything about people. HR and admins see all of it; others only what their role opens.
  // An HR Management page replaces the old link it duplicates only once it is switched on for this person;
  // until then the old link stays, so nobody loses a page before its switch.
  // Attendance and Assets are one menu link each (owner, 14 Dec 2026): their views (Daily register, Requests,
  // Monthly register, Leave balances, Import sheet; Asset register, Requests and movements) are tabs on the page.
  const attendance: SidebarItem[] = keep([
    ...(has('attendance') ? [{ href: hrView('attendance', 'daily'), label: 'Attendance', icon: CalendarCheck }] : []),
    // The old import page: for HR and admins until Import sheet is theirs (HR who are not admins keep it: owner, 14 Dec 2026).
    ...(hrOrAdmin && !(has('attendance') && company && isAdmin) ? [{ href: '/attendance/import', label: 'Import sheet', icon: Upload }] : []),
    // Attendance Console and its reviews tab, team lead and up, until HR Management retires them (rules from sidebarNav).
    ...fromNav(nav.analytics, '/attendance/admin').map((item) => ({ ...item, icon: CalendarCheck })),
    ...(isTeamLead ? [{ href: '/attendance/reviews', label: 'Attendance reviews', icon: ClipboardCheck }] : []),
    ...(hrOrAdmin && SHOW_PAYROLL_IN_SIDEBAR ? [{ href: '/attendance/payroll', label: 'Payroll', icon: Wallet }] : []),
  ]);
  // Asset forms is a tab on the Assets page (owner, 14 Dec 2026); asset requests are on HR approvals.
  const assets: SidebarItem[] = has('assets') ? [
    { href: hrView('assets', 'register'), label: 'Assets', icon: Package },
  ] : hrOrAdmin ? [
    ...(retiringInventory(hrAccess) ? [] : [{ href: '/assets', label: 'Asset register', icon: Package }]),
    { href: '/asset-forms', label: 'Asset forms', icon: FileText },
  ] : [];
  const workforce: SidebarEntry[] = [
    // Employees: the HR Management People list once it is on for this person; the HRMS Employees panel until then.
    ...(has('people') ? [{ href: hrView('people', 'directory'), label: 'Employees', icon: Users }] : hrOrAdmin ? [hrms('employees')] : []),
    ...(hrOrAdmin ? [hrms('onboarding'), hrms('offboarding'), hrms('hr-approvals')] : []),
    // HRMS Leave management until Attendance (Leave balances) covers it.
    ...(hrOrAdmin && !(has('attendance') && company) ? [hrms('leave-management')] : []),
    ...attendance,
    ...assets,
    // Transfers: hidden with the feature (SHOW_TRANSFERS_AND_EXIT); exit clearance belongs to Offboarding.
    ...(hrOrAdmin && SHOW_TRANSFERS_AND_EXIT ? [{ href: '/users/transfers', label: 'Transfers', icon: ArrowLeftRight }] : []),
    ...(isAdmin ? [{ href: '/users', label: 'Users & Roles', icon: Users }] : []),
    // Departments: admins, and the managers and HR who had their own Departments link.
    ...(isAdmin || isManager || isHR ? [{ href: '/departments', label: 'Departments', icon: Building2 }] : []),
    // Activity log: its own page, without the Settings tabs (owner, 14 Dec 2026); team lead and up, as the Settings tab.
    ...(isTeamLead ? [{ href: '/admin/activity', label: 'Activity log', icon: History }] : []),
  ];

  // APEX OPERATIONS: everyone.
  const operations: SidebarEntry[] = [
    { href: '/my-work', label: 'My work', icon: ListTodo },
    { href: '/tickets', label: 'Tickets', icon: Ticket },
    { href: '/kanban', label: 'Kanban Board', icon: Kanban },
    { href: '/projects', label: 'Projects', icon: FolderKanban },
    { href: '/calendar', label: 'Calendar', icon: CalendarDays },
  ];

  // APEX INTELLIGENCE: analytics only. People, Attendance and Assets open on their analytics view.
  const intelligence: SidebarEntry[] = [
    ...tabs.map((tab) => ({ href: hrView(tab.key, ANALYTICS_VIEW), label: tab.label, icon: tab.key === 'people' ? Users : tab.key === 'attendance' ? CalendarCheck : Package })),
    // One icon each (owner, 17 Dec 2026): Tickets, Workday and Work records were all the same chart.
    ...allowedWpTabs(workAccess).map((tab) => ({ href: tab.href, label: tab.label, icon: WP_TAB_ICONS[tab.key] ?? BarChart3 })),
    ...workNavItems(workAccess).filter((item) => item.href !== WP_BASE),
    // My Team, Insights and the old Analytics, for the roles that had them, until their retirement switch is on (rules from sidebarNav).
    ...(isTeamLead ? withoutRetired(TEAMLEAD_NAV, hrAccess) : []),
    ...fromNav(nav.main, '/insights'),
    ...fromNav(nav.analytics, '/analytics'),
  ];

  const groups: SidebarGroup[] = [
    { id: 'home', label: GROUP_LABELS.home, items: home },
    { id: 'business', label: GROUP_LABELS.business, items: businessItems(input.salesCrm, input.crmEntitlement) },
    { id: 'workforce', label: GROUP_LABELS.workforce, items: workforce },
    { id: 'operations', label: GROUP_LABELS.operations, items: operations },
    { id: 'intelligence', label: GROUP_LABELS.intelligence, items: intelligence },
  ];
  return { groups: groups.filter((group) => group.items.length > 0), settings: [] };
}

/** Every link a person sees, in order (sub-items included, headings left out): for tests and the before/after lists. */
export function visibleLinks(groups: SidebarGroup[]): SidebarItem[] {
  return groups.flatMap((group) => group.items.flatMap((item) => [...(item.heading ? [] : [item]), ...(item.children ?? [])]));
}

const under = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/**
 * A link with a query (/hrms?section=employees) matches only its own path with those parameters.
 * A link with a view hash (/analytics/hr/attendance#daily) matches only that view (#analytics also
 * matches no hash, the page's default view).
 */
function matches(pathname: string, search: string, href: string, hash = ''): boolean {
  const [withoutHash, view] = href.split('#');
  if (view !== undefined) {
    const current = hash.replace(/^#/, '');
    const sameSection = view !== ANALYTICS_VIEW && current !== '' && current !== ANALYTICS_VIEW; // one Workforce link per HR page covers all its views
    if (current !== view && !(view === ANALYTICS_VIEW && current === '') && !sameSection) return false;
  }
  const [path, query] = withoutHash.split('?');
  if (!query) return view !== undefined ? pathname === path : under(pathname, path);
  if (pathname !== path) return false;
  const have = new URLSearchParams(search);
  return Array.from(new URLSearchParams(query).entries()).every(([key, value]) => have.get(key) === value);
}

/**
 * The one href to highlight for this page: the longest visible href the path is on or under
 * (a link with a query must match its parameters too). The ticket Analytics item is never the
 * current page inside HR Management, Work and Productivity or Team.
 */
export function activeHref(pathname: string, hrefs: string[], search = '', hash = ''): string | null {
  // Leave has no menu link (owner, 14 Dec 2026): it is opened from My Attendance, which stays lit.
  if (under(pathname, '/leave') && !hrefs.includes('/leave') && hrefs.includes(MY_ATTENDANCE_HREF)) return MY_ATTENDANCE_HREF;
  let best: string | null = null;
  for (const href of hrefs) {
    if (!matches(pathname, search, href, hash)) continue;
    if (href === '/analytics' && (under(pathname, HR_BASE) || under(pathname, WP_BASE) || under(pathname, TEAM_HREF))) continue;
    if (!best || href.length > best.length) best = href;
  }
  return best;
}

/** Every link href in the groups and Settings, sub-items included, headings left out (for activeHref). */
export function allHrefs(groups: SidebarGroup[], settings: SidebarItem[]): string[] {
  return [...visibleLinks(groups).map((item) => item.href), ...settings.map((item) => item.href)];
}

/** Which section a page belongs to, for pages with no link of their own (detail pages, /hrms itself). */
const SECTION_PATHS: Array<[string, SidebarGroupId]> = [
  ['/sales-crm', 'business'],
  ['/hrms', 'workforce'], ['/attendance/reviews', 'workforce'], ['/attendance/import', 'workforce'], ['/attendance/payroll', 'workforce'],
  ['/users/transfers', 'workforce'], ['/users/clearance', 'workforce'], ['/profile/resignation', 'workforce'], ['/attendance/mobile-punch', 'workforce'],
  ['/attendance/admin', 'workforce'], ['/insights', 'intelligence'], ['/analytics', 'intelligence'],
  ['/my-work', 'operations'], ['/tickets', 'operations'], ['/kanban', 'operations'], ['/projects', 'operations'], ['/calendar', 'operations'], ['/assets', 'workforce'], ['/asset-forms', 'workforce'],
  ['/analytics/hr', 'intelligence'], ['/analytics/work', 'intelligence'], ['/analytics/team', 'intelligence'], ['/team', 'intelligence'], ['/reports', 'intelligence'],
  ['/dashboard', 'home'], ['/attendance', 'home'], ['/leave', 'home'], ['/workday-notes', 'home'], ['/my-assets', 'home'], ['/users', 'workforce'],
  ['/departments', 'workforce'], ['/teams', 'workforce'], ['/admin', 'workforce'], ['/settings', 'home'], ['/profile', 'home'],
];

export function sectionForPath(pathname: string, hash = ''): SidebarGroupId | null {
  // HR Management pages serve two sections; the view hash says which.
  if (under(pathname, HR_BASE)) return sectionForHash(hash);
  let best: [string, SidebarGroupId] | null = null;
  for (const entry of SECTION_PATHS) if (under(pathname, entry[0]) && (!best || entry[0].length > best[0].length)) best = entry;
  return best?.[1] ?? null;
}

/** The group holding the active href, or null. */
export function activeGroupId(groups: SidebarGroup[], href: string | null): SidebarGroupId | null {
  if (!href) return null;
  return groups.find((group) => group.items.some((item) => item.href === href || item.children?.some((child) => child.href === href)))?.id ?? null;
}
