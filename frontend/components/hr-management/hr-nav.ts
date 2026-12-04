// Pure navigation rules for Analytics -> HR Management and Self-service.
// No React here, so the sidebar's behaviour can be tested on its own.
//
// With every feature switch off (the default) or the access call not answered,
// every function returns "nothing new" and the sidebar is exactly as before.
import { BriefcaseBusiness, CalendarCheck, Laptop, type LucideIcon } from 'lucide-react';
import type { HrAccess, HrTab } from './hr-api';

export interface HrNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const HR_BASE = '/analytics/hr';
export const MY_ATTENDANCE_HREF = '/attendance';
export const MY_ASSETS_HREF = '/my-assets';

export const HR_TABS: { key: HrTab; label: string; href: string }[] = [
  { key: 'people', label: 'People', href: `${HR_BASE}/people` },
  { key: 'attendance', label: 'Attendance', href: `${HR_BASE}/attendance` },
  { key: 'assets', label: 'Assets', href: `${HR_BASE}/assets` },
];

/** The "HR Management" item for the Analytics section, or null. */
export function hrManagementNavItem(access: HrAccess | null | undefined): HrNavItem | null {
  if (!access?.visible) return null;
  return { href: HR_BASE, label: 'HR Management', icon: BriefcaseBusiness };
}

/** The tabs this person may open, in order. Empty while access is unknown. */
export function allowedTabs(access: HrAccess | null | undefined) {
  if (!access?.visible) return [];
  return HR_TABS.filter((t) => access.tabs?.[t.key] === true);
}

/** The tab a path belongs to, or null (for /analytics/hr itself or anything else). */
export function tabForPath(pathname: string): HrTab | null {
  return HR_TABS.find((t) => pathname === t.href || pathname.startsWith(`${t.href}/`))?.key ?? null;
}

/**
 * Where the HR Management area should send this person, or null to stay.
 * /analytics/hr, or a tab that is switched off for them, goes to their first
 * allowed tab. Nothing happens while access is unknown or nothing is allowed
 * (the page then says it is not available).
 */
export function hrRedirectTarget(pathname: string, access: HrAccess | null | undefined): string | null {
  const tabs = allowedTabs(access);
  if (tabs.length === 0) return null;
  const current = tabForPath(pathname);
  if (current && tabs.some((t) => t.key === current)) return null;
  return tabs[0].href;
}

/**
 * Splits the Main items when My assets is switched on: My attendance moves to
 * a Self-service section next to My assets. Off: Main is returned unchanged
 * and there is no Self-service section.
 */
export function splitSelfService<T extends { href: string }>(
  mainNav: T[],
  access: HrAccess | null | undefined,
): { main: T[]; selfService: (T | HrNavItem)[] } {
  if (access?.selfService?.myAssets !== true) return { main: mainNav, selfService: [] };
  const myAttendance = mainNav.find((item) => item.href === MY_ATTENDANCE_HREF);
  const myAssets: HrNavItem = { href: MY_ASSETS_HREF, label: 'My assets', icon: Laptop };
  return {
    main: mainNav.filter((item) => item.href !== MY_ATTENDANCE_HREF),
    selfService: [myAttendance ?? { href: MY_ATTENDANCE_HREF, label: 'My Attendance', icon: CalendarCheck }, myAssets],
  };
}
