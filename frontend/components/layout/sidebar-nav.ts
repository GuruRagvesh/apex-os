// Which items the left sidebar shows, by role, the HR flag and the feature switches.
// No React here, so every role can be tested with the switches off and on.
//
// Switches off (or the access call not answered): the sidebar is as it was before
// HR Management existed. Switches on: the retired pages leave (their URLs redirect,
// see hr-nav.ts) and HR Management / My assets appear. Leave is never retired.
import {
  BarChart3, Building2, CalendarCheck, CalendarOff, FolderKanban, Kanban,
  LayoutDashboard, Package, Settings, Ticket, Users, type LucideIcon,
} from 'lucide-react';
import type { HrAccess } from '@/components/hr-management/hr-api';
import { hrManagementNavItem, retiringInventory, splitSelfService, withoutRetired } from '@/components/hr-management/hr-nav';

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

// My Team is removed from the menu (owner, 7 Dec 2026).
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
  return {
    main: [...main, ...mainExtra],
    analytics: [...(hrItem ? [hrItem] : []), ...reports],
    selfService: selfService as SidebarItem[],
    admin: isAdmin ? withoutRetired(ADMIN_NAV, hrAccess) : [],
    hr: isHR && !isAdmin && !retiringInventory(hrAccess) ? [HR_INVENTORY_ITEM] : [],
    settings: SETTINGS_NAV,
  };
}
