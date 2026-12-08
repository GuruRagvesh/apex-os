import type { CompanyMetric, DashboardGroupBy, DashboardPeriod, DashboardSectionFilters, DashboardSectionId } from "@apex/sales-crm-shared";

/**
 * The unified Dashboard keeps its state in the address, so refresh, back / forward and shared links reproduce the view:
 *   `?section=` the open report section; the main filters (below); `groupBy=` the local By Day / Week / Month control.
 * Only these keys belong to the Dashboard. Reset removes the filter keys and nothing else.
 */

/**
 * A Dashboard tab: a server section, or the report viewers' Overview, which the page composes from the report sections it summarises
 * (each fetched through its own server section with the same filters, so no figure is calculated twice or outside the viewer's scope).
 */
export type DashboardTab = "overview" | DashboardSectionId;
/** The report sections Overview summarises, in tab order (each only when the viewer may open it). */
export const OVERVIEW_SOURCES = ["leads-followup", "activity", "requirements-clients", "revenue", "trainers"] as const satisfies readonly DashboardSectionId[];
export const isReportSection = (tab: DashboardTab | null): tab is DashboardSectionId => tab !== null && tab !== "overview";

/** Tab order. The legacy keys at the end are never offered as tabs (see `LEGACY_SECTION_TARGET`). */
export const SECTION_ORDER: DashboardTab[] = ["dashboard", "overview", "leads-followup", "activity", "requirements-clients", "revenue", "trainers", "leads", "follow-up", "data-health"];
export const SECTION_LABELS: Record<DashboardTab, string> = {
  dashboard: "Dashboard",
  overview: "Overview",
  "leads-followup": "Leads & Follow-up",
  activity: "Activity",
  "requirements-clients": "Requirements & Clients",
  revenue: "Revenue",
  trainers: "Trainers",
  leads: "Leads",
  "follow-up": "Follow-up",
  "data-health": "Data Health",
};

/** Retired tab addresses and the tab that replaced them (2026-11-30). `data-health` has none: it falls back to the first tab. */
export const LEGACY_SECTION_TARGET: Partial<Record<string, DashboardTab>> = { leads: "leads-followup", "follow-up": "leads-followup" };

export const FILTER_KEYS = ["departmentId", "personId", "companyKey", "stage", "source", "ranges", "period", "month", "from", "to"] as const;
export const PERIOD_LABELS: Record<DashboardPeriod, string> = { today: "Today", week: "This week", month: "This month", quarter: "This quarter", year: "This year", all: "All time" };
const PERIODS = new Set(Object.keys(PERIOD_LABELS));
const GROUPS = new Set<DashboardGroupBy>(["day", "week", "month"]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const RANGES = /^\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2}(,\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2})*$/;

type ParamsLike = { get(name: string): string | null };

/**
 * The section asked for, if it is one this person may open; otherwise the first section they may open (no flash of a refused one).
 * A retired tab is mapped to the tab that replaced it (`leads` and `follow-up` open Leads & Follow-up); one with no replacement, such as
 * `section=data-health`, falls back the same way: to Overview for report viewers. The page then corrects the address.
 */
export function resolveSection(params: ParamsLike, allowed: readonly DashboardTab[]): DashboardTab | null {
  const raw = params.get("section");
  const asked = (raw && LEGACY_SECTION_TARGET[raw]) || raw;
  if (asked && (allowed as readonly string[]).includes(asked)) return asked as DashboardTab;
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

/**
 * Visuals with their own Day / Week / Month (2026-12-01): Leads Over Time (Leads & Follow-up) and Completed Calls vs Meetings (Activity).
 * Each choice lives in its own address key, so the main filters, Reset and the other visuals never touch it. Without a choice of its own a
 * visual follows the page grouping.
 */
export const VISUAL_GROUP_KEYS = { leadsOverTime: "leadsGroupBy", callsMeetings: "callsGroupBy" } as const;
export type GroupedVisual = keyof typeof VISUAL_GROUP_KEYS;
export type VisualGroupings = Partial<Record<GroupedVisual, DashboardGroupBy>>;
export function parseVisualGroupings(params: ParamsLike): VisualGroupings {
  const out: VisualGroupings = {};
  for (const [visual, key] of Object.entries(VISUAL_GROUP_KEYS) as Array<[GroupedVisual, string]>) {
    const value = params.get(key);
    if (value && GROUPS.has(value as DashboardGroupBy)) out[visual] = value as DashboardGroupBy;
  }
  return out;
}
export function writeVisualGrouping(current: URLSearchParams, visual: GroupedVisual, value: DashboardGroupBy): URLSearchParams {
  const out = new URLSearchParams(current.toString());
  out.set(VISUAL_GROUP_KEYS[visual], value);
  return out;
}

/** A new address with the section and filters rewritten. Keys that do not belong to the Dashboard are kept as they are. */
export function writeDashboardParams(current: URLSearchParams, next: { section?: DashboardTab; filters?: DashboardSectionFilters; groupBy?: DashboardGroupBy | null }): URLSearchParams {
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

/**
 * Whether the address holds a filter the person applied; Reset exists only then. The default date range is filled in by the page and
 * never written to the address, so it never counts; neither does a `ranges` value equal to that default, nor an empty parameter.
 */
export function hasExplicitFilters(params: ParamsLike, defaultRanges: string): boolean {
  return [...FILTER_KEYS, ...VIEW_KEYS].some((key) => {
    const value = (params.get(key) ?? "").trim();
    return value !== "" && !(key === "ranges" && value === defaultRanges);
  });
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
  section: DashboardTab; filters: DashboardSectionFilters; groupBy?: DashboardGroupBy; view: DashboardView;
  allowedPeople: ReadonlySet<string>; visualGroupings?: VisualGroupings;
}): string {
  const filters = { ...state.filters };
  if (filters.personId && !state.allowedPeople.has(filters.personId)) delete filters.personId;
  let out = writeDashboardParams(new URLSearchParams(), { section: state.section, filters, groupBy: state.groupBy ?? null });
  out = writeView(out, state.view);
  for (const [visual, value] of Object.entries(state.visualGroupings ?? {}) as Array<[GroupedVisual, DashboardGroupBy]>) out = writeVisualGrouping(out, visual, value);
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

const LEGACY_VIEW_SECTION: Record<string, DashboardTab> = { overview: "overview", managers: "leads-followup", lifecycle: "leads-followup" };

/** The Analytics and Reports pages (2026-12-07): one address per report section, under /sales-crm/analytics. */
export const ANALYTICS_SECTION_PATHS = ["overview", "leads-followup", "activity", "requirements-clients", "revenue", "trainers"] as const satisfies readonly DashboardTab[];
export type AnalyticsSectionPath = (typeof ANALYTICS_SECTION_PATHS)[number];
export const isAnalyticsSectionPath = (value: string | null | undefined): value is AnalyticsSectionPath => (ANALYTICS_SECTION_PATHS as readonly string[]).includes(value ?? "");
export const analyticsSectionHref = (section: AnalyticsSectionPath, query = "") => `/sales-crm/analytics/${section}${query ? `?${query}` : ""}`;

/** Old Dashboard section keys and the Analytics page that replaced each. `data-health` has no page of its own: it opens Overview. */
const LEGACY_DASHBOARD_SECTION: Record<string, AnalyticsSectionPath> = {
  overview: "overview", "leads-followup": "leads-followup", activity: "activity", "requirements-clients": "requirements-clients",
  revenue: "revenue", trainers: "trainers", leads: "leads-followup", "follow-up": "leads-followup", "data-health": "overview",
};

/**
 * Where an old `/sales-crm/dashboard?section=<analytics section>` link goes (2026-12-07): the matching Analytics page, keeping only the
 * well-formed filters and view keys that page reads. Returns null for `section=dashboard` or no section (the Dashboard itself). The
 * Analytics page never redirects back to the Dashboard (a section the person may not open shows the forbidden notice there), so this
 * can never loop. The server checks every kept filter again.
 */
export function legacyDashboardSectionTarget(params: ParamsLike): string | null {
  const target = LEGACY_DASHBOARD_SECTION[params.get("section") ?? ""];
  if (!target) return null;
  const out = writeDashboardParams(new URLSearchParams(), { filters: parseFilters(params, true), groupBy: parseGroupBy(params) ?? null });
  const view = writeView(new URLSearchParams(), parseView(params));
  for (const [key, value] of view) out.set(key, value);
  for (const [visual, value] of Object.entries(parseVisualGroupings(params)) as Array<[GroupedVisual, DashboardGroupBy]>) out.set(VISUAL_GROUP_KEYS[visual], value);
  return analyticsSectionHref(target, out.toString());
}

/** Where an old `/sales-crm/analytics?view=…` address goes: the matching Analytics page (with a valid From / To kept), or null to stay on the catalogue. */
export function legacyAnalyticsTarget(params: ParamsLike): string | null {
  const view = params.get("view");
  if (!view) return null;
  const wanted = (LEGACY_VIEW_SECTION[view] ?? "overview") as AnalyticsSectionPath;
  const out = new URLSearchParams();
  const from = params.get("from") ?? "", to = params.get("to") ?? "";
  if (DATE.test(from) && DATE.test(to) && from <= to) { out.set("from", from); out.set("to", to); }
  return analyticsSectionHref(wanted, out.toString());
}
