// Which items the left sidebar shows, by role, the HR flag and the feature switches.
// No React here, so every role can be tested with the switches off and on.
//
// Switches off (or the access call not answered): the sidebar is as it was before
// HR Management existed. Switches on: the retired pages leave (their URLs redirect,
// see hr-nav.ts) and HR Management / My assets appear. Leave is never retired.
import {
  BarChart3, Building2, CalendarCheck, CalendarOff, FolderKanban, Handshake, Kanban,
  LayoutDashboard, Package, Settings, Ticket, Users, type LucideIcon,
} from 'lucide-react';
import type { HrAccess } from '@/components/hr-management/hr-api';
import { HR_BASE, MY_ASSETS_HREF, MY_ATTENDANCE_HREF, allowedTabs, hrManagementNavItem, retiringInventory, splitSelfService, withoutRetired } from '@/components/hr-management/hr-nav';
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

// ── Labelled, collapsible groups (MAIN · MY WORK · ANALYTICS · SALES · ADMIN) ──
// Built from sidebarNav above, so the role and switch rules stay in one place.

export type SidebarGroupId = 'main' | 'myWork' | 'analytics' | 'sales' | 'admin';

export interface SidebarEntry extends SidebarItem {
  /** Sub-items shown under the entry (HR Management: People · Attendance · Assets). */
  children?: SidebarItem[];
}

export interface SidebarGroup {
  id: SidebarGroupId;
  label: string;
  items: SidebarEntry[];
}

export interface SidebarGroupsInput extends SidebarNavInput {
  /** The backend says this person may open the Sales CRM workspace. */
  salesCrm?: boolean;
}

export const SALES_CRM_ITEM: SidebarItem = { href: '/sales-crm', label: 'Sales CRM', icon: Handshake };
const LEAVE_HREF = '/leave';
const INSIGHTS_HREF = '/insights';
const MY_WORK_HREFS = [MY_ATTENDANCE_HREF, LEAVE_HREF, MY_ASSETS_HREF];

/** The groups in order, each with its visible items; a group with no items is left out. Settings sits below them. */
export function sidebarGroups(input: SidebarGroupsInput): { groups: SidebarGroup[]; settings: SidebarItem[] } {
  const nav = sidebarNav(input);
  const mine = [...nav.main, ...nav.selfService];
  const myWork = MY_WORK_HREFS.map((href) => mine.find((item) => item.href === href)).filter((item): item is SidebarItem => Boolean(item));
  const insights = nav.main.filter((item) => item.href === INSIGHTS_HREF);
  const analytics: SidebarEntry[] = [
    ...nav.analytics.filter((item) => item.href === HR_BASE).map((item) => ({ ...item, children: allowedTabs(input.hrAccess).map((tab) => ({ href: tab.href, label: tab.label, icon: item.icon })) })),
    // Work and Productivity (with its tabs) and Team, right under HR Management, only while switched on.
    ...workNavItems(input.workAccess).map((item) => (item.href === WP_BASE ? { ...item, children: allowedWpTabs(input.workAccess).map((tab) => ({ href: tab.href, label: tab.label, icon: item.icon })) } : item)),
    ...insights,
    ...nav.analytics.filter((item) => item.href !== HR_BASE),
  ];
  const groups: SidebarGroup[] = [
    { id: 'main', label: 'MAIN', items: nav.main.filter((item) => !MY_WORK_HREFS.includes(item.href) && item.href !== INSIGHTS_HREF) },
    { id: 'myWork', label: 'MY WORK', items: myWork },
    { id: 'analytics', label: 'ANALYTICS', items: analytics },
    { id: 'sales', label: 'SALES', items: input.salesCrm ? [SALES_CRM_ITEM] : [] },
    { id: 'admin', label: 'ADMIN', items: [...nav.admin, ...nav.hr] },
  ];
  return { groups: groups.filter((group) => group.items.length > 0), settings: nav.settings };
}

const under = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/**
 * The one href to highlight for this page: the longest visible href the path is on or under,
 * so /attendance/admin lights Attendance Console, not My Attendance. The ticket Analytics
 * item is never the current page inside HR Management, Work and Productivity or Team.
 */
export function activeHref(pathname: string, hrefs: string[]): string | null {
  let best: string | null = null;
  for (const href of hrefs) {
    if (!under(pathname, href)) continue;
    if (href === '/analytics' && (under(pathname, HR_BASE) || under(pathname, WP_BASE) || under(pathname, TEAM_HREF))) continue;
    if (!best || href.length > best.length) best = href;
  }
  return best;
}

/** Every href in the groups and Settings, sub-items included (for activeHref). */
export function allHrefs(groups: SidebarGroup[], settings: SidebarItem[]): string[] {
  return [...groups.flatMap((group) => group.items.flatMap((item) => [item.href, ...(item.children ?? []).map((child) => child.href)])), ...settings.map((item) => item.href)];
}

/** The group holding the active href, or null. */
export function activeGroupId(groups: SidebarGroup[], href: string | null): SidebarGroupId | null {
  if (!href) return null;
  return groups.find((group) => group.items.some((item) => item.href === href || item.children?.some((child) => child.href === href)))?.id ?? null;
}
