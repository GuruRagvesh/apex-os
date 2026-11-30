import type { CompanyMetric, DashboardGroupBy, DashboardPeriod, DashboardSectionFilters, DashboardSectionId } from "@apex/sales-crm-shared";

/**
 * The unified Dashboard keeps its state in the address, so refresh, back / forward and shared links reproduce the view:
 *   `?section=` the open report section; the main filters (below); `groupBy=` the local By Day / Week / Month control.
 * Only these keys belong to the Dashboard. Reset removes the filter keys and nothing else.
 */
export const SECTION_ORDER: DashboardSectionId[] = ["dashboard", "leads", "activity", "follow-up", "requirements-clients", "data-health", "revenue"];
export const SECTION_LABELS: Record<DashboardSectionId, string> = {
  dashboard: "Dashboard",
  leads: "Leads",
  activity: "Activity",
  "follow-up": "Follow-up",
  "requirements-clients": "Requirements & Clients",
  "data-health": "Data Health",
  revenue: "Revenue",
};

export const FILTER_KEYS = ["departmentId", "personId", "companyKey", "stage", "source", "ranges", "period", "month", "from", "to"] as const;
export const PERIOD_LABELS: Record<DashboardPeriod, string> = { today: "Today", week: "This week", month: "This month", quarter: "This quarter", year: "This year", all: "All time" };
const PERIODS = new Set(Object.keys(PERIOD_LABELS));
const GROUPS = new Set<DashboardGroupBy>(["day", "week", "month"]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const RANGES = /^\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2}(,\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2})*$/;

type ParamsLike = { get(name: string): string | null };

/** The section asked for, if it is one this person may open; otherwise the first section they may open (no flash of a refused one). */
export function resolveSection(params: ParamsLike, allowed: readonly DashboardSectionId[]): DashboardSectionId | null {
  const asked = params.get("section");
  if (asked && (allowed as readonly string[]).includes(asked)) return asked as DashboardSectionId;
  return allowed[0] ?? null;
}

/**
 * The main filters from the address, well-formed values only. People without the filter bar never send any: their view is their own
 * lifetime data and a hand-edited address cannot change it (the server refuses such parameters too).
 */
export function parseFilters(params: ParamsLike, filtersAllowed: boolean): DashboardSectionFilters {
  if (!filtersAllowed) return {};
  const value = (key: string) => (params.get(key) ?? "").trim();
  const filters: DashboardSectionFilters = {};
  for (const key of ["departmentId", "personId", "companyKey", "stage", "source"] as const) if (value(key)) filters[key] = value(key).slice(0, 200);
  if (RANGES.test(value("ranges")) && value("ranges").length <= 800) {
    filters.ranges = value("ranges");
    return filters;
  }
  if (PERIODS.has(value("period"))) filters.period = value("period") as DashboardPeriod;
  if (MONTH.test(value("month"))) filters.month = value("month");
  const from = value("from"), to = value("to");
  // From and To come together and in order, or not at all.
  if (DATE.test(from) && DATE.test(to) && from <= to) { filters.from = from; filters.to = to; }
  return filters;
}

export function parseGroupBy(params: ParamsLike): DashboardGroupBy | undefined {
  const value = params.get("groupBy");
  return value && GROUPS.has(value as DashboardGroupBy) ? (value as DashboardGroupBy) : undefined;
}

/** A new address with the section and filters rewritten. Keys that do not belong to the Dashboard are kept as they are. */
export function writeDashboardParams(current: URLSearchParams, next: { section?: DashboardSectionId; filters?: DashboardSectionFilters; groupBy?: DashboardGroupBy | null }): URLSearchParams {
  const out = new URLSearchParams(current.toString());
  if (next.section) out.set("section", next.section);
  if (next.filters) {
    for (const key of FILTER_KEYS) out.delete(key);
    for (const key of FILTER_KEYS) { const value = next.filters[key]; if (value) out.set(key, value); }
  }
  if (next.groupBy !== undefined) {
    if (next.groupBy) out.set("groupBy", next.groupBy);
    else out.delete("groupBy");
  }
  return out;
}

/**
 * Company Analytics view options kept in the address (shared links carry them). Presentation only: they are never sent to the server,
 * so they cannot widen what the server returns. `includeZero` is off unless `1`; the metric defaults to leads.
 */
export const VIEW_KEYS = ["includeZero", "companyMetric"] as const;
const METRICS = new Set<CompanyMetric>(["leads", "requirements", "pipeline", "revenue"]);
export interface DashboardView { includeZero: boolean; companyMetric: CompanyMetric }
export function parseView(params: ParamsLike): DashboardView {
  const metric = params.get("companyMetric") as CompanyMetric | null;
  return { includeZero: params.get("includeZero") === "1", companyMetric: metric && METRICS.has(metric) ? metric : "leads" };
}
export function writeView(current: URLSearchParams, view: Partial<DashboardView>): URLSearchParams {
  const out = new URLSearchParams(current.toString());
  if (view.includeZero !== undefined) { if (view.includeZero) out.set("includeZero", "1"); else out.delete("includeZero"); }
  if (view.companyMetric !== undefined) { if (view.companyMetric === "leads") out.delete("companyMetric"); else out.set("companyMetric", view.companyMetric); }
  return out;
}

/** Reset: the main filters and the Company Analytics options go back to their defaults; the section, grouping and unrelated keys stay. */
export function resetFilters(current: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams(current.toString());
  for (const key of [...FILTER_KEYS, ...VIEW_KEYS]) out.delete(key);
  return out;
}

/**
 * The Share link: only the Dashboard's own state (section, validated filters, grouping, Company Analytics options), never any other key.
 * A Person is included only if it is one of the viewer's own server-scoped choices. The link grants nothing: whoever
 * opens it is checked again by the server under their own access, so a narrower viewer never inherits a wider scope.
 */
export function shareUrl(origin: string, pathname: string, state: {
  section: DashboardSectionId; filters: DashboardSectionFilters; groupBy?: DashboardGroupBy; view: DashboardView;
  allowedPeople: ReadonlySet<string>;
}): string {
  const filters = { ...state.filters };
  if (filters.personId && !state.allowedPeople.has(filters.personId)) delete filters.personId;
  let out = writeDashboardParams(new URLSearchParams(), { section: state.section, filters, groupBy: state.groupBy ?? null });
  out = writeView(out, state.view);
  return `${origin}${pathname}?${out.toString()}`;
}

/**
 * Choosing a period, a month or explicit dates replaces the other two, so the address always holds one unambiguous choice
 * (the server applies the same precedence: From + To, then Month, then Period).
 */
export function withRangeChoice(filters: DashboardSectionFilters, choice: { period?: DashboardPeriod; month?: string; from?: string; to?: string }): DashboardSectionFilters {
  const next = { ...filters };
  delete next.ranges; delete next.period; delete next.month; delete next.from; delete next.to;
  if (choice.from !== undefined || choice.to !== undefined) { next.from = choice.from; next.to = choice.to; }
  else if (choice.month) next.month = choice.month;
  else if (choice.period) next.period = choice.period;
  return next;
}

export function withCalendarRanges(filters: DashboardSectionFilters, ranges: string): DashboardSectionFilters {
  const next = { ...filters, ranges };
  delete next.period; delete next.month; delete next.from; delete next.to;
  return next;
}

// ── drilldowns (operational pages; the destination applies the person's own scope again) ──────────────

export const leadsHref = (params: Record<string, string> = {}) => {
  const query = new URLSearchParams(params).toString();
  return query ? `/sales-crm/leads?${query}` : "/sales-crm/leads";
};
export const leadHref = (leadId: string) => `/sales-crm/leads?leadId=${encodeURIComponent(leadId)}`;
export const stagesHref = (stages: readonly string[]) => (stages.length === 1 ? leadsHref({ stage: stages[0] }) : stages.length ? leadsHref({ stages: stages.join(",") }) : leadsHref());
export const ownerHref = (ownerId: string) => leadsHref({ owner: ownerId });
export const REQUIREMENTS_HREF = "/sales-crm/requirements-sourcing";

const LEGACY_VIEW_SECTION: Record<string, DashboardSectionId> = { overview: "leads", managers: "follow-up", lifecycle: "leads" };

/** Where an old `/sales-crm/analytics` address goes: the closest allowed Dashboard section, with only a valid date pair kept. */
export function legacyAnalyticsTarget(params: ParamsLike, access: { sections: readonly DashboardSectionId[]; filters: boolean }): string {
  const wanted = LEGACY_VIEW_SECTION[params.get("view") ?? ""] ?? "dashboard";
  const section = access.sections.includes(wanted) ? wanted : access.sections[0] ?? "dashboard";
  const out = new URLSearchParams({ section });
  const from = params.get("from") ?? "", to = params.get("to") ?? "";
  if (access.filters && DATE.test(from) && DATE.test(to) && from <= to) { out.set("from", from); out.set("to", to); }
  return `/sales-crm/dashboard?${out.toString()}`;
}
