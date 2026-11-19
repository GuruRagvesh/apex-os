// Sidebar items for the insights dashboards. The sidebar maps over this, so a
// new dashboard only needs a line here, never another sidebar edit.
import { Building2, CalendarOff, CalendarRange, Clock, FolderKanban, Laptop, ShieldCheck, Ticket, TrendingUp, Users, type LucideIcon } from 'lucide-react';
import type { Availability, AudienceKind, DashboardKeyName } from './insights-types';

export interface InsightsNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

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
  { dashboard: 'workday', section: 'analytics', audiences: ['TEAM', 'COMPANY'], href: '/insights/workday', label: 'Workday overview', icon: Clock },
  { dashboard: 'tickets', section: 'analytics', audiences: ['TEAM', 'COMPANY'], href: '/insights/tickets', label: 'Tickets overview', icon: Ticket },
  { dashboard: 'projects', section: 'analytics', audiences: ['TEAM', 'COMPANY'], href: '/insights/projects', label: 'Projects overview', icon: FolderKanban },
  { dashboard: 'people', section: 'analytics', audiences: ['COMPANY'], href: '/insights/people', label: 'People overview', icon: Users },
  { dashboard: 'assets', section: 'analytics', audiences: ['COMPANY'], href: '/insights/assets', label: 'Assets overview', icon: Laptop },
  // Admins only: the availability flag for `sales` is false for HR (readers: ADMIN), so HR never sees it.
  { dashboard: 'sales', section: 'analytics', audiences: ['COMPANY'], href: '/insights/sales', label: 'Sales overview', icon: TrendingUp },
  // Admins only: the availability flag for `company` is false for HR (readers: ADMIN), so HR never sees it.
  { dashboard: 'company', section: 'analytics', audiences: ['COMPANY'], href: '/insights/company', label: 'Company today', icon: Building2 },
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
