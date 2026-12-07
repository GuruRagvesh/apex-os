import { endOfMonth, format, startOfMonth, startOfQuarter, startOfWeek, startOfYear } from 'date-fns';
import { toZonedTime } from 'date-fns-tz';
import { SalesCrmAction } from '../access/sales-crm-access.constants';

/**
 * The unified Sales Analytics Dashboard (2026-11-25): its sections, which typed action opens each one, and the main filter contract.
 * Pure: no database and no clock of its own, so every rule here is unit-tested.
 */
export const DASHBOARD_SECTIONS = ['dashboard', 'leads-followup', 'activity', 'requirements-clients', 'revenue', 'trainers', 'leads', 'follow-up', 'data-health'] as const;
export type DashboardSection = (typeof DASHBOARD_SECTIONS)[number];

/** The action that opens each section. The Dashboard overview needs only workspace access; every report also needs `dashboard.analytics.view`. */
export const SECTION_ACTION: Record<DashboardSection, SalesCrmAction> = {
  dashboard: 'crm.workspace.open',
  'leads-followup': 'dashboard.analytics.view',
  activity: 'dashboard.analytics.view',
  'requirements-clients': 'dashboard.analytics.view',
  revenue: 'dashboard.revenue.view',
  // Trainer records are read with `trainers.view` everywhere else in the CRM; the Dashboard asks for the same action.
  trainers: 'trainers.view',
  leads: 'dashboard.analytics.view',
  'follow-up': 'dashboard.analytics.view',
  'data-health': 'dashboard.data_health.view',
};

/**
 * The two sales departments Sales Analytics reports on (2026-12-01): the Department filter offers only these (within the viewer's own
 * scope) and Leads by Department has one slice for each. Matched by the department record id, else by the exact department name, so an
 * environment whose records carry other ids still resolves them. Department records and every other department selector are untouched.
 */
export const SALES_ANALYTICS_DEPARTMENTS = [
  { id: 'cmp5643g8000axwtfu2tl62zn', name: 'Sales & Delivery' },
  { id: 'cmp5643990009xwtfspzipam6', name: 'Corporate Training' },
] as const;

/** The index of the sales department a department record is, or -1 for any other department. */
export function salesDepartmentIndex(department: { id: string | null; name: string | null }): number {
  const byId = SALES_ANALYTICS_DEPARTMENTS.findIndex((candidate) => candidate.id === department.id);
  if (byId >= 0) return byId;
  const name = (department.name ?? '').trim().toLowerCase();
  return SALES_ANALYTICS_DEPARTMENTS.findIndex((candidate) => candidate.name.toLowerCase() === name);
}

/** The report tabs, in order (2026-11-30): Leads and Follow-up are one section; Activity and Trainers are their own. */
export const REPORT_SECTIONS = ['leads-followup', 'activity', 'requirements-clients', 'revenue', 'trainers'] as const satisfies readonly DashboardSection[];
/**
 * Earlier report keys. No tab shows them, but the server still answers them under their original actions, so old exports, the
 * drilldown and Action Board hosts and any saved API caller keep working. The browser normalizes `leads` / `follow-up` to `leads-followup`.
 */
export const LEGACY_REPORT_SECTIONS = ['leads', 'follow-up', 'data-health'] as const satisfies readonly DashboardSection[];

export function isDashboardSection(value: unknown): value is DashboardSection {
  return typeof value === 'string' && (DASHBOARD_SECTIONS as readonly string[]).includes(value);
}

const opens = (actions: readonly string[], section: DashboardSection) => actions.includes(SECTION_ACTION[section]);

/** The sections a person may open, in tab order. */
export function allowedSections(actions: readonly string[]): DashboardSection[] {
  if (!actions.includes('crm.workspace.open')) return [];
  // Employees keep the original personal Dashboard; report viewers get the report tabs their actions allow.
  if (!actions.includes('dashboard.analytics.view')) return ['dashboard'];
  return REPORT_SECTIONS.filter((section) => opens(actions, section));
}

/** Every section the server answers for this person: the tabs plus the legacy report keys their actions still allow. */
export function servedSections(actions: readonly string[]): DashboardSection[] {
  const tabs = allowedSections(actions);
  if (!actions.includes('dashboard.analytics.view')) return tabs;
  return [...tabs, ...LEGACY_REPORT_SECTIONS.filter((section) => opens(actions, section))];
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
export const MAIN_FILTER_KEYS = ['departmentId', 'personId', 'companyKey', 'stage', 'source', 'ranges', 'period', 'month', 'from', 'to'] as const;
export const DASHBOARD_PERIODS = ['today', 'week', 'month', 'quarter', 'year', 'all'] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];
export const GROUP_BY = ['day', 'week', 'month'] as const;
export type GroupBy = (typeof GROUP_BY)[number];

/** The first day "all time" covers. Earlier than any CRM record (the standalone CRM started in 2023). */
export const LIFETIME_FROM = '2000-01-01';

export interface RangeInput { period?: string; month?: string; from?: string; to?: string }
export interface ResolvedRange { from: string; to: string; basis: 'custom' | 'month' | 'period' | 'lifetime'; period: DashboardPeriod | null; month: string | null }
export interface ResolvedDateRange { from: string; to: string }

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

/** Parse, sort and merge the multi-range calendar value. Old period/month/from/to links remain valid. */
export function resolveDashboardRanges(input: RangeInput & { ranges?: string }, filtersAllowed: boolean, timezone: string, now: Date): { range: ResolvedRange; ranges: ResolvedDateRange[] } {
  if (!filtersAllowed || !input.ranges) {
    const range = resolveDashboardRange(input, filtersAllowed, timezone, now);
    return { range, ranges: [{ from: range.from, to: range.to }] };
  }
  const parts = input.ranges.split(',').filter(Boolean);
  if (!parts.length || parts.length > 24) throw new DashboardRangeError('Select between 1 and 24 date ranges');
  const parsed = parts.map((part) => {
    const match = /^(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/.exec(part.trim());
    const realDate = (value: string) => {
      const date = new Date(`${value}T00:00:00Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    };
    if (!match || !realDate(match[1]) || !realDate(match[2]) || match[1] > match[2]) throw new DashboardRangeError('The selected date ranges are invalid');
    return { from: match[1], to: match[2] };
  }).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  const merged: ResolvedDateRange[] = [];
  for (const current of parsed) {
    const previous = merged.at(-1);
    const adjacent = previous && new Date(`${current.from}T00:00:00Z`).getTime() <= new Date(`${previous.to}T00:00:00Z`).getTime() + 86_400_000;
    if (previous && adjacent) previous.to = previous.to > current.to ? previous.to : current.to;
    else merged.push({ ...current });
  }
  const range: ResolvedRange = { from: merged[0].from, to: merged.at(-1)!.to, basis: 'custom', period: null, month: null };
  return { range, ranges: merged };
}

/** The default chart grouping for a range when the person has not chosen one. */
export function defaultGroupBy(range: ResolvedRange): GroupBy {
  const days = Math.round((new Date(`${range.to}T00:00:00Z`).getTime() - new Date(`${range.from}T00:00:00Z`).getTime()) / 86_400_000) + 1;
  if (days <= 31) return 'day';
  if (days <= 120) return 'week';
  return 'month';
}
