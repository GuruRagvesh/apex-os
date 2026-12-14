// Which items the left sidebar shows, by role, the HR flag and the feature switches.
// No React here, so every role can be tested with the switches off and on.
//
// Switches off (or the access call not answered): the sidebar is as it was before
// HR Management existed. Switches on: the retired pages leave (their URLs redirect,
// see hr-nav.ts) and HR Management / My assets appear. Leave is never retired.
import {
  ArrowLeftRight, BarChart3, Building2, CalendarCheck, CalendarDays, CalendarOff, ClipboardCheck, ClipboardList, Database,
  DoorOpen, FileText, FolderKanban, GitBranch, GraduationCap, Handshake, History, Kanban, LayoutDashboard,
  NotebookPen, Package, Settings, ShieldCheck, Target, Ticket, Upload, UserMinus, UserPlus, Users, Wallet, type LucideIcon,
} from 'lucide-react';
import { CRM_ROUTES, canOpenRoute, type CrmEntitlementLike } from '@apex/sales-crm-shell/crm-routes';
import { SHOW_TRANSFERS_AND_EXIT } from '@/components/transitions/feature';
import type { HrAccess } from '@/components/hr-management/hr-api';
import { HR_BASE, MY_ASSETS_HREF, MY_ATTENDANCE_HREF, allowedTabs, hrManagementNavItem, retiredRedirectTarget, retiringInventory, splitSelfService, withoutRetired } from '@/components/hr-management/hr-nav';
import type { WorkAccess } from '@/components/work-analytics/work-api';
import { TEAM_HREF, WP_BASE, allowedWpTabs, workNavItems } from '@/components/work-analytics/work-nav';

export interface SidebarItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const BASE_NAV: SidebarItem[] = [
  { href: '/dashboard', label: 'Home', icon: LayoutDashboard },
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
// Activity Log lives in Settings (owner, 2026-11-26); /admin/activity redirects there. Not a menu item.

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

export const GROUP_LABELS: Record<SidebarGroupId, string> = {
  home: 'APEX HOME',
  business: 'APEX BUSINESS',
  workforce: 'APEX WORKFORCE',
  operations: 'APEX OPERATIONS',
  intelligence: 'APEX INTELLIGENCE',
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
  '/sales-crm/settings': Settings,
};
const CRM_LABELS: Record<string, string> = { '/sales-crm/settings': 'CRM Settings' };

/** The CRM pages the entitlement opens, in the CRM's own order; Clients sits under Pipeline, as in the CRM sidebar. */
export function businessItems(salesCrm: boolean | undefined, entitlement: CrmEntitlementLike | null | undefined): SidebarEntry[] {
  if (!salesCrm || !entitlement?.hasWorkspaceAccess) return [];
  const items: SidebarEntry[] = [];
  for (const route of CRM_ROUTES) {
    if (!canOpenRoute(route, entitlement)) continue;
    const item = { href: route.href, label: CRM_LABELS[route.href] ?? route.label, icon: CRM_ICONS[route.href] ?? LayoutDashboard };
    if (route.href === '/sales-crm/clients') items.push(...heading('pipeline', 'Pipeline', GitBranch, [item]));
    else items.push(item);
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

/** The five sections in order, each with its visible items; a section with no items is left out. */
export function sidebarGroups(input: SidebarGroupsInput): { groups: SidebarGroup[]; settings: SidebarItem[] } {
  const { role, isHR, hrAccess, workAccess } = input;
  const { isAdmin, isTeamLead } = roleFlags(role);
  const hrOrAdmin = isHR || isAdmin;
  const nav = sidebarNav(input);
  const mine = [...nav.main, ...nav.selfService];
  const find = (href: string) => mine.find((item) => item.href === href);
  const keep = (items: SidebarItem[]) => items.filter((item) => !redirectsAway(item.href, hrAccess));
  // Items sidebarNav already gives this person (role and retirement rules applied there), or nothing.
  const fromNav = (list: SidebarItem[], href: string) => list.filter((item) => item.href === href);

  // APEX HOME: everyone. Admins get the Admin block (Settings in it); everyone else keeps Settings as a plain item.
  // Managers and HR who are not admins keep their own Departments link (they had it in MAIN).
  const home: SidebarEntry[] = [
    ...[find('/dashboard'), find(MY_ATTENDANCE_HREF), find('/leave')].filter((i): i is SidebarItem => Boolean(i)),
    { href: '/workday-notes', label: 'Workday notes', icon: NotebookPen },
    ...[find(MY_ASSETS_HREF), find('/departments')].filter((i): i is SidebarItem => Boolean(i)),
    ...(isAdmin
      ? heading('admin', 'Admin', ShieldCheck, [
        { href: '/users', label: 'Users & Roles', icon: Users },
        { href: '/departments', label: 'Departments', icon: Building2 },
        { href: '/admin/approvals', label: 'Approvals', icon: ClipboardCheck },
        { href: '/admin/activity', label: 'Activity log', icon: History },
        ...nav.settings,
      ])
      : nav.settings),
  ];

  // APEX WORKFORCE: HR and admins get the HR items (HRMS sections, import, payroll: the people those pages admit).
  // Team lead and up get the attendance items their role already had (Attendance Console and its reviews tab).
  const workforce: SidebarEntry[] = keep([
    ...(hrOrAdmin ? HRMS_SECTIONS : []),
    // Attendance Console, team lead and up, until HR Management retires it (rule from sidebarNav).
    ...fromNav(nav.analytics, '/attendance/admin').map((item) => ({ ...item, icon: CalendarCheck })),
    // Attendance reviews opens the Attendance Console's reviews tab: only for people who had Attendance Console (team lead and up).
    ...(isTeamLead ? [{ href: '/attendance/reviews', label: 'Attendance reviews', icon: ClipboardCheck }] : []),
    ...(hrOrAdmin ? [
      { href: '/attendance/import', label: 'Attendance import', icon: Upload },
      ...(SHOW_PAYROLL_IN_SIDEBAR ? [{ href: '/attendance/payroll', label: 'Payroll', icon: Wallet }] : []),
    ] : []),
    // Hidden with the feature (SHOW_TRANSFERS_AND_EXIT): while it is off both pages redirect to /users.
    ...(hrOrAdmin && SHOW_TRANSFERS_AND_EXIT ? [
      { href: '/users/transfers', label: 'Transfers', icon: ArrowLeftRight },
      { href: '/users/clearance', label: 'Exit clearance', icon: DoorOpen },
    ] : []),
  ]);

  // APEX OPERATIONS: everyone; Inventory (Assets, Asset forms) for HR and admins, Assets until it retires.
  const operations: SidebarEntry[] = [
    { href: '/tickets', label: 'Tickets', icon: Ticket },
    { href: '/kanban', label: 'Kanban Board', icon: Kanban },
    { href: '/projects', label: 'Projects', icon: FolderKanban },
    { href: '/calendar', label: 'Calendar', icon: CalendarDays },
    ...(hrOrAdmin ? heading('inventory', 'Inventory', Package, [
      ...(retiringInventory(hrAccess) ? [] : [{ href: '/assets', label: 'Assets', icon: Package }]),
      { href: '/asset-forms', label: 'Asset forms', icon: FileText },
    ]) : []),
  ];

  // APEX INTELLIGENCE: HR Management, Work and Productivity, Team, each only while its switch says so.
  const hrItem = hrManagementNavItem(hrAccess);
  const intelligence: SidebarEntry[] = [
    ...(hrItem ? [{ ...hrItem, children: allowedTabs(hrAccess).map((tab) => ({ href: tab.href, label: tab.label, icon: hrItem.icon })) }] : []),
    ...workNavItems(workAccess).map((item) => (item.href === WP_BASE ? { ...item, children: allowedWpTabs(workAccess).map((tab) => ({ href: tab.href, label: tab.label, icon: item.icon })) } : item)),
    // My Team (/team) stays for team leads and above until HR Management retires it.
    ...(isTeamLead ? withoutRetired(TEAMLEAD_NAV, hrAccess) : []),
    // Insights and the old Analytics, for the roles that had them, until their retirement switch is on (rules from sidebarNav).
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

/** A link with a query (/hrms?section=employees) matches only its own path with those parameters. */
function matches(pathname: string, search: string, href: string): boolean {
  const [path, query] = href.split('?');
  if (!query) return under(pathname, path);
  if (pathname !== path) return false;
  const have = new URLSearchParams(search);
  return Array.from(new URLSearchParams(query).entries()).every(([key, value]) => have.get(key) === value);
}

/**
 * The one href to highlight for this page: the longest visible href the path is on or under
 * (a link with a query must match its parameters too). The ticket Analytics item is never the
 * current page inside HR Management, Work and Productivity or Team.
 */
export function activeHref(pathname: string, hrefs: string[], search = ''): string | null {
  let best: string | null = null;
  for (const href of hrefs) {
    if (!matches(pathname, search, href)) continue;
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
  ['/tickets', 'operations'], ['/kanban', 'operations'], ['/projects', 'operations'], ['/calendar', 'operations'], ['/assets', 'operations'], ['/asset-forms', 'operations'],
  ['/analytics/hr', 'intelligence'], ['/analytics/work', 'intelligence'], ['/analytics/team', 'intelligence'], ['/team', 'intelligence'], ['/reports', 'intelligence'],
  ['/dashboard', 'home'], ['/attendance', 'home'], ['/leave', 'home'], ['/workday-notes', 'home'], ['/my-assets', 'home'], ['/users', 'home'],
  ['/departments', 'home'], ['/teams', 'home'], ['/admin', 'home'], ['/settings', 'home'], ['/profile', 'home'],
];

export function sectionForPath(pathname: string): SidebarGroupId | null {
  let best: [string, SidebarGroupId] | null = null;
  for (const entry of SECTION_PATHS) if (under(pathname, entry[0]) && (!best || entry[0].length > best[0].length)) best = entry;
  return best?.[1] ?? null;
}

/** The group holding the active href, or null. */
export function activeGroupId(groups: SidebarGroup[], href: string | null): SidebarGroupId | null {
  if (!href) return null;
  return groups.find((group) => group.items.some((item) => item.href === href || item.children?.some((child) => child.href === href)))?.id ?? null;
}
