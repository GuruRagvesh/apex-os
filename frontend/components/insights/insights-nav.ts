// The insights dashboard registry, and the app-sidebar items built from it.
//
// INSIGHTS_DASHBOARDS feeds the insights-only dashboard switcher (the side
// list inside the insights layout). A new dashboard adds ONE entry here, in
// stack order by its number; the switcher and the sidebar need no other edit.
// Stack order: 01, 02, 10, 04, 06, 03, 05, 07, 08, 09 (each branch appends its own).
import { BriefcaseBusiness, Building2, CalendarCheck, CalendarOff, CalendarRange, Clock, FolderKanban, Laptop, ShieldCheck, ToggleRight, TrendingUp, Users, type LucideIcon } from 'lucide-react';
import type { Availability, AudienceKind, DashboardKeyName } from './insights-types';

export interface InsightsDashboardEntry {
  /** The dashboard's switch key. */
  key: DashboardKeyName;
  /** "01" … "10". */
  number: string;
  /** Short name shown in the switcher and the hero. */
  label: string;
  href: string;
  /** Flat icon, drawn white on a brand square. */
  icon: LucideIcon;
}

export const INSIGHTS_DASHBOARDS: InsightsDashboardEntry[] = [
  { key: 'attendance', number: '01', label: 'Attendance', href: '/insights/attendance', icon: CalendarCheck },
  { key: 'leave', number: '02', label: 'Leave', href: '/insights/leave', icon: CalendarOff },
  { key: 'dataHealth', number: '10', label: 'Data Health', href: '/insights/data-health', icon: ShieldCheck },
  { key: 'tickets', number: '04', label: 'Work and Output', href: '/insights/tickets', icon: BriefcaseBusiness },
  { key: 'people', number: '06', label: 'People', href: '/insights/people', icon: Users },
  { key: 'workday', number: '03', label: 'Workday', href: '/insights/workday', icon: Clock },
  { key: 'projects', number: '05', label: 'Accounts and Projects', href: '/insights/projects', icon: FolderKanban },
  { key: 'assets', number: '07', label: 'Assets', href: '/insights/assets', icon: Laptop },
  { key: 'sales', number: '08', label: 'Sales', href: '/insights/sales', icon: TrendingUp },
  { key: 'company', number: '09', label: 'Business Overview', href: '/insights/company', icon: Building2 },
];

/** Switcher entries this user may open: the switch is on and the role may read it. */
export function switcherEntries(availability: Availability | null | undefined): InsightsDashboardEntry[] {
  if (!availability) return [];
  return INSIGHTS_DASHBOARDS.filter((entry) => availability.dashboards?.[entry.key] === true);
}

export function entryFor(key: DashboardKeyName): InsightsDashboardEntry {
  const entry = INSIGHTS_DASHBOARDS.find((e) => e.key === key);
  if (!entry) throw new Error(`No insights dashboard registered for ${key}`);
  return entry;
}

// ── App sidebar (unchanged behaviour) ───────────────────────────────────────

export interface InsightsNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

/** The switches screen (/insights/switches), in the sidebar's Admin section. Super Admin only: the sidebar shows it only to them. */
export const INSIGHTS_SWITCHES_NAV_ITEM: InsightsNavItem = { href: '/insights/switches', label: 'Insights switches', icon: ToggleRight };

interface InsightsNavEntry extends InsightsNavItem {
  dashboard: DashboardKeyName;
  /** analytics = the existing "Analytics" section; main = the "Main" section. */
  section: 'analytics' | 'main';
  audiences: AudienceKind[];
}

const ENTRIES: InsightsNavEntry[] = [
  { dashboard: 'attendance', section: 'analytics', audiences: ['TEAM', 'COMPANY'], href: '/insights/attendance', label: 'Attendance overview', icon: CalendarRange },
  { dashboard: 'attendance', section: 'main', audiences: ['SELF'], href: '/insights/attendance/me', label: 'My attendance overview', icon: CalendarRange },
  { dashboard: 'leave', section: 'analytics', audiences: ['TEAM', 'COMPANY'], href: '/insights/leave', label: 'Leave overview', icon: CalendarOff },
  { dashboard: 'tickets', section: 'analytics', audiences: ['TEAM', 'COMPANY'], href: '/insights/tickets', label: 'Work and Output', icon: BriefcaseBusiness },
  { dashboard: 'workday', section: 'analytics', audiences: ['TEAM', 'COMPANY'], href: '/insights/workday', label: 'Workday overview', icon: Clock },
  { dashboard: 'projects', section: 'analytics', audiences: ['TEAM', 'COMPANY'], href: '/insights/projects', label: 'Projects overview', icon: FolderKanban },
  { dashboard: 'people', section: 'analytics', audiences: ['COMPANY'], href: '/insights/people', label: 'People overview', icon: Users },
  { dashboard: 'assets', section: 'analytics', audiences: ['COMPANY'], href: '/insights/assets', label: 'Assets overview', icon: Laptop },
  // Admins only: the availability flag for `sales` is false for HR (readers: ADMIN), so HR never sees it.
  { dashboard: 'sales', section: 'analytics', audiences: ['COMPANY'], href: '/insights/sales', label: 'Sales overview', icon: TrendingUp },
  // Admins only: the availability flag for `company` is false for HR (readers: ADMIN), so HR never sees it.
  { dashboard: 'company', section: 'analytics', audiences: ['COMPANY'], href: '/insights/company', label: 'Business overview', icon: Building2 },
  { dashboard: 'dataHealth', section: 'analytics', audiences: ['COMPANY'], href: '/insights/data-health', label: 'Data health', icon: ShieldCheck },
];

/**
 * Items to show, by section. Nothing while availability is unknown or every
 * switch is off. When the sidebar does not show its "Analytics" section to
 * this user (an HR-flag employee, for example), analytics items move to Main.
 */
export function insightsNavItems(availability: Availability | null | undefined, analyticsSectionShown = true): { analytics: InsightsNavItem[]; main: InsightsNavItem[] } {
  const result = { analytics: [] as InsightsNavItem[], main: [] as InsightsNavItem[] };
  if (!availability) return result;
  for (const entry of ENTRIES) {
    if (availability.dashboards?.[entry.dashboard] !== true) continue;
    if (!entry.audiences.includes(availability.audience)) continue;
    const section = entry.section === 'analytics' && !analyticsSectionShown ? 'main' : entry.section;
    result[section].push({ href: entry.href, label: entry.label, icon: entry.icon });
  }
  return result;
}
