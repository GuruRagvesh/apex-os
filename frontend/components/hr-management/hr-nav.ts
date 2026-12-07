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

// ── Retiring the old pages (behind analytics.hrManagement) ─────────────────
// With the master switch on, the five pages HR Management replaces leave the
// sidebar and their URLs open the matching HR Management tab or view. The old
// page code stays in place (hidden, not deleted); switching off restores it.

/** Sidebar hrefs of the retired pages: My Team, Analytics, Attendance Console, Inventory Management, Insights. */
export const RETIRED_HREFS = ['/team', '/analytics', '/attendance/admin', '/assets', '/insights'] as const;

export const INVENTORY_HREF = '/assets';

const retiring = (access: HrAccess | null | undefined) => access?.retireOldPages === true;

/**
 * Inventory Management retires only when the Assets tab is on as well
 * (analytics.hrManagement AND analytics.hrManagement.assets, owner decision 7 Dec 2026).
 * Until then it stays in the sidebar and its URLs are not redirected.
 */
export const retiringInventory = (access: HrAccess | null | undefined) => retiring(access) && access?.retireInventory === true;

/** The items with the retired pages removed when the switch is on; unchanged otherwise. */
export function withoutRetired<T extends { href: string }>(items: T[], access: HrAccess | null | undefined): T[] {
  if (!retiring(access)) return items;
  const inventory = retiringInventory(access);
  return items.filter((i) => !(RETIRED_HREFS as readonly string[]).includes(i.href) || (i.href === INVENTORY_HREF && !inventory));
}

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

/**
 * Where a retired page's URL should go, or null to stay. A matching tab the
 * person may open wins; otherwise HR Management if they see it, else Home.
 */
export function retiredRedirectTarget(pathname: string, search: string, access: HrAccess | null | undefined): string | null {
  if (!retiring(access)) return null;
  const tabs = access!.tabs ?? { people: false, attendance: false, assets: false };
  const home = access!.visible ? HR_BASE : '/dashboard';
  const tab = (key: HrTab, hash = '') => (tabs[key] ? `${HR_BASE}/${key}${hash}` : home);
  if (pathname === '/attendance/admin') {
    const t = new URLSearchParams(search).get('tab');
    return tab('attendance', t === 'reviews' ? '#requests' : t === 'attendance' ? '#daily' : '');
  }
  if (under(pathname, '/attendance/reviews')) return tab('attendance', '#requests');
  if (under(pathname, INVENTORY_HREF)) return retiringInventory(access) ? tab('assets', '#register') : null;
  // Not /asset-forms: that list ("Asset forms HR has sent you") and /asset-forms/:id
  // (where an employee fills one in, linked from emails and reminders) are self-service
  // pages, not part of the retired Inventory page. Everyone must keep reaching them.
  if (under(pathname, '/team')) return tab('people');
  if (under(pathname, '/insights')) return home;
  if (pathname === '/analytics') return home;
  return null;
}
