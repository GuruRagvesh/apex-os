// Pure navigation rules for Analytics -> Work and Productivity and Team.
// No React here, so the sidebar's behaviour can be tested on its own.
//
// With every switch off (the default) or the access call not answered, every
// function returns "nothing new" and the sidebar is exactly as before.
import { ChartNoAxesCombined, UsersRound, type LucideIcon } from 'lucide-react';
import type { WorkAccess, WpTab } from './work-api';

export interface WorkNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const WP_BASE = '/analytics/work';
export const TEAM_HREF = '/analytics/team';

export const WP_TABS: { key: WpTab; label: string; href: string }[] = [
  { key: 'tickets', label: 'Tickets', href: `${WP_BASE}/tickets` },
  { key: 'workday', label: 'Workday', href: `${WP_BASE}/workday` },
  // Owner, 15 Dec: the tab is called "Work records"; the address stays /productivity.
  { key: 'productivity', label: 'Work records', href: `${WP_BASE}/productivity` },
];

/** The Analytics items, in order (after HR Management): Work and Productivity, then Team. */
export function workNavItems(access: WorkAccess | null | undefined): WorkNavItem[] {
  const items: WorkNavItem[] = [];
  if (access?.workProductivity?.visible) items.push({ href: WP_BASE, label: 'Work and Productivity', icon: ChartNoAxesCombined });
  if (access?.team?.visible) items.push({ href: TEAM_HREF, label: 'Team', icon: UsersRound });
  return items;
}

/** The tabs this person may open, in order. Empty while access is unknown. */
export function allowedWpTabs(access: WorkAccess | null | undefined) {
  if (!access?.workProductivity?.visible) return [];
  return WP_TABS.filter((t) => access.workProductivity.tabs?.[t.key] === true);
}

/** The tab a path belongs to, or null. */
export function wpTabForPath(pathname: string): WpTab | null {
  return WP_TABS.find((t) => pathname === t.href || pathname.startsWith(`${t.href}/`))?.key ?? null;
}

/** /analytics/work, or a tab that is off for this person, goes to their first allowed tab. Null to stay. */
export function wpRedirectTarget(pathname: string, access: WorkAccess | null | undefined): string | null {
  const tabs = allowedWpTabs(access);
  if (tabs.length === 0) return null;
  const current = wpTabForPath(pathname);
  if (current && tabs.some((t) => t.key === current)) return null;
  return tabs[0].href;
}
