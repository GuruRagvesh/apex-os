import { endOfMonth, format, startOfMonth, startOfQuarter, startOfWeek, startOfYear } from 'date-fns';
import { toZonedTime } from 'date-fns-tz';
import { SalesCrmAction } from '../access/sales-crm-access.constants';

/**
 * The unified Sales Analytics Dashboard (2026-11-25): its sections, which typed action opens each one, and the main filter contract.
 * Pure: no database and no clock of its own, so every rule here is unit-tested.
 */
export const DASHBOARD_SECTIONS = ['dashboard', 'leads', 'activity', 'follow-up', 'requirements-clients', 'data-health', 'revenue'] as const;
export type DashboardSection = (typeof DASHBOARD_SECTIONS)[number];

/** The action that opens each section. The Dashboard overview needs only workspace access. */
export const SECTION_ACTION: Record<DashboardSection, SalesCrmAction> = {
  dashboard: 'crm.workspace.open',
  leads: 'dashboard.analytics.view',
  activity: 'dashboard.analytics.view',
  'follow-up': 'dashboard.analytics.view',
  'requirements-clients': 'dashboard.analytics.view',
  'data-health': 'dashboard.data_health.view',
  revenue: 'dashboard.revenue.view',
};

export function isDashboardSection(value: unknown): value is DashboardSection {
  return typeof value === 'string' && (DASHBOARD_SECTIONS as readonly string[]).includes(value);
}

/** The sections a person may open, in tab order. */
export function allowedSections(actions: readonly string[]): DashboardSection[] {
  if (!actions.includes('crm.workspace.open')) return [];
  return DASHBOARD_SECTIONS.filter((section) => actions.includes(SECTION_ACTION[section]));
}

/** What the page may show besides the sections. The main filter bar comes with the report sections (Team Lead and above). */
export function dashboardCapabilities(actions: readonly string[]) {
  const open = actions.includes('crm.workspace.open');
  return {
    sections: allowedSections(actions),
    filters: open && actions.includes('dashboard.analytics.view'),
    export: open && actions.includes('dashboard.export'),
    // Import on the Dashboard is Admin / Super Admin only (approved 2026-11-25): the admin-only Database import action marks it.
    import: open && actions.includes('database.import') && actions.includes('leads.import'),
    quickAdd: open,
  };
}

/** The main filter keys. A person without the filter bar may send none of them: hidden parameters never widen or narrow their view. */
export const MAIN_FILTER_KEYS = ['personId', 'businessUnitId', 'companyKey', 'stage', 'source', 'period', 'month', 'from', 'to'] as const;
export const DASHBOARD_PERIODS = ['today', 'week', 'month', 'quarter', 'year', 'all'] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];
export const GROUP_BY = ['day', 'week', 'month'] as const;
export type GroupBy = (typeof GROUP_BY)[number];

/** The first day "all time" covers. Earlier than any CRM record (the standalone CRM started in 2023). */
export const LIFETIME_FROM = '2000-01-01';

export interface RangeInput { period?: string; month?: string; from?: string; to?: string }
export interface ResolvedRange { from: string; to: string; basis: 'custom' | 'month' | 'period' | 'lifetime'; period: DashboardPeriod | null; month: string | null }

export class DashboardRangeError extends Error {}

const day = (date: Date) => format(date, 'yyyy-MM-dd');

/**
 * The reporting days, deterministic precedence: explicit From + To, then Month, then the Period preset (default This month).
 * People without the filter bar always get their lifetime ("all"). From and To must come together, and From may not be after To.
 * Days are local calendar days in `timezone`.
 */
export function resolveDashboardRange(input: RangeInput, filtersAllowed: boolean, timezone: string, now: Date): ResolvedRange {
  const today = toZonedTime(now, timezone);
  if (!filtersAllowed) return { from: LIFETIME_FROM, to: day(today), basis: 'lifetime', period: 'all', month: null };
  if (input.from || input.to) {
    if (!input.from || !input.to) throw new DashboardRangeError('From and To must be given together');
    const from = input.from.slice(0, 10);
    const to = input.to.slice(0, 10);
    if (from > to) throw new DashboardRangeError('From must not be later than To');
    return { from, to, basis: 'custom', period: null, month: null };
  }
  if (input.month) {
    const [year, month] = input.month.split('-').map(Number);
    const first = new Date(year, month - 1, 1);
    return { from: day(startOfMonth(first)), to: day(endOfMonth(first)), basis: 'month', period: null, month: input.month };
  }
  const period = (input.period ?? 'month') as DashboardPeriod;
  if (period === 'all') return { from: LIFETIME_FROM, to: day(today), basis: 'lifetime', period, month: null };
  const start = period === 'today' ? today
    : period === 'week' ? startOfWeek(today, { weekStartsOn: 1 })
    : period === 'quarter' ? startOfQuarter(today)
    : period === 'year' ? startOfYear(today)
    : startOfMonth(today);
  return { from: day(start), to: day(today), basis: 'period', period, month: null };
}

/** The default chart grouping for a range when the person has not chosen one. */
export function defaultGroupBy(range: ResolvedRange): GroupBy {
  const days = Math.round((new Date(`${range.to}T00:00:00Z`).getTime() - new Date(`${range.from}T00:00:00Z`).getTime()) / 86_400_000) + 1;
  if (days <= 31) return 'day';
  if (days <= 120) return 'week';
  return 'month';
}
