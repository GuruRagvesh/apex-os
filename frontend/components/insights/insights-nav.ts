// The Insights tab registry, and the one app-sidebar item built from it.
//
// INSIGHTS_DASHBOARDS lists the ten tabs of the Insights page in number order,
// 01 to 10. Each tab keeps its own address (href), so it can be bookmarked.
// A new dashboard adds ONE entry here, in its number's place. The dashboards
// are always on: who sees which tab is decided by role only (GET /insights/access,
// enforced on the server with 403).
import { BriefcaseBusiness, Building2, CalendarCheck, CalendarOff, Clock, FolderKanban, Laptop, LayoutDashboard, ShieldCheck, TrendingUp, Users, type LucideIcon } from 'lucide-react';
import type { DashboardKeyName, InsightsAccess } from './insights-types';

export interface InsightsDashboardEntry {
  /** The dashboard key (matches the server's DashboardKey). */
  key: DashboardKeyName;
  /** "01" … "10". */
  number: string;
  /** Short name shown on the tab and in the dashboard's own hero. */
  label: string;
  /** The tab's own address. */
  href: string;
  /** Flat icon, drawn white on a brand square. */
  icon: LucideIcon;
}

export const INSIGHTS_DASHBOARDS: InsightsDashboardEntry[] = [
  { key: 'attendance', number: '01', label: 'Attendance', href: '/insights/attendance', icon: CalendarCheck },
  { key: 'leave', number: '02', label: 'Leave', href: '/insights/leave', icon: CalendarOff },
  { key: 'workday', number: '03', label: 'Workday', href: '/insights/workday', icon: Clock },
  { key: 'tickets', number: '04', label: 'Work and Output', href: '/insights/tickets', icon: BriefcaseBusiness },
  { key: 'projects', number: '05', label: 'Accounts and Projects', href: '/insights/projects', icon: FolderKanban },
  { key: 'people', number: '06', label: 'People', href: '/insights/people', icon: Users },
  { key: 'assets', number: '07', label: 'Assets', href: '/insights/assets', icon: Laptop },
  { key: 'sales', number: '08', label: 'Sales', href: '/insights/sales', icon: TrendingUp },
  { key: 'company', number: '09', label: 'Business Overview', href: '/insights/company', icon: Building2 },
  { key: 'dataHealth', number: '10', label: 'Data Health', href: '/insights/data-health', icon: ShieldCheck },
];

/** The tabs this person's role may open, in number order. Empty while access is unknown. */
export function tabEntries(access: InsightsAccess | null | undefined): InsightsDashboardEntry[] {
  if (!access) return [];
  return INSIGHTS_DASHBOARDS.filter((entry) => access.dashboards?.[entry.key] === true);
}

/** The tab an address belongs to ("/insights/attendance/me" is the Attendance tab); null for "/insights" itself or an unknown address. */
export function tabForPath(pathname: string): InsightsDashboardEntry | null {
  return INSIGHTS_DASHBOARDS.find((e) => pathname === e.href || pathname.startsWith(`${e.href}/`)) ?? null;
}

export function entryFor(key: DashboardKeyName): InsightsDashboardEntry {
  const entry = INSIGHTS_DASHBOARDS.find((e) => e.key === key);
  if (!entry) throw new Error(`No insights dashboard registered for ${key}`);
  return entry;
}

// ── App sidebar ─────────────────────────────────────────────────────────────

export interface InsightsNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

/** The one "Insights" item in the sidebar's Main section; it opens the person's first allowed tab. */
export const INSIGHTS_NAV_ITEM: InsightsNavItem = { href: '/insights', label: 'Insights', icon: LayoutDashboard };

/** The sidebar item, shown to anyone who may open at least one tab; null otherwise (or while access is unknown). */
export function insightsNavItem(access: InsightsAccess | null | undefined): InsightsNavItem | null {
  return tabEntries(access).length > 0 ? INSIGHTS_NAV_ITEM : null;
}
