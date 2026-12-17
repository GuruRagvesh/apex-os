import type { LeadFilterState, LeadKpiFilter } from "./lead-calculations";

/**
 * Leads filters live in the address so reload, back/forward and shared links reproduce the list.
 *
 * Every dimension is independent and composable: owner, stage (or a funnel group of stages), source, activity dates,
 * alert (a single lead), transferred or received leads and the KPI card. Choosing one never clears another; only
 * "Clear Filters" clears them all. The KPI cards themselves always count every lead the person can see, so a card's
 * number does not move when a table filter changes; clicking a card adds that KPI as one more filter on the table
 * (and replaces only the previously chosen KPI).
 */
const KPI_VALUES: ReadonlySet<string> = new Set<LeadKpiFilter>(["active", "pendingFollowups", "qualified", "noTask"]);

/** Query keys owned by the filters. Everything else in the address (search, leadId, tab, action…) is left alone. */
export const LEAD_FILTER_KEYS = ["owner", "stage", "stages", "source", "alert", "activity", "transfer", "created", "kpi", "overdue", "inScope", "createdFrom", "createdTo", "overdueFollowups"] as const;
const ACTIVITY_DAYS = /^\d{4}-\d{2}-\d{2}(\.\.\d{4}-\d{2}-\d{2})?(;\d{4}-\d{2}-\d{2}(\.\.\d{4}-\d{2}-\d{2})?)*$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export interface LeadFilterSelection {
  filters: LeadFilterState;
  overdueOnly: boolean;
}

type ParamsLike = { get(name: string): string | null };

export function parseLeadFilters(params: ParamsLike): LeadFilterSelection {
  const stages = (params.get("stages") || "").split(",").map((stage) => stage.trim()).filter(Boolean);
  const kpiRaw = params.get("kpi") || "";
  // An address saved before 17 Dec 2026 holds one created day; it stays a created-date filter and shows as a chip.
  const createdDay = DAY.test(params.get("created") || "") ? (params.get("created") as string) : undefined;
  return {
    filters: {
      owner: params.get("owner") || "",
      stage: params.get("stage") || "",
      stages: stages.length ? stages : undefined,
      source: params.get("source") || "",
      alert: params.get("alert") || "",
      activityDates: ACTIVITY_DAYS.test(params.get("activity") || "") ? (params.get("activity") as string) : undefined,
      transfer: params.get("transfer") === "transferred" ? "transferred" : params.get("transfer") === "received" ? "received" : undefined,
      kpi: KPI_VALUES.has(kpiRaw) ? (kpiRaw as LeadKpiFilter) : undefined,
      // Team Dashboard drill-through (2026-12-07). A created range needs both days, in order; anything else is dropped.
      ...(params.get("inScope") === "1" ? { inScope: true } : {}),
      ...(createdDay ? { createdFrom: createdDay, createdTo: createdDay } : {}),
      ...(DAY.test(params.get("createdFrom") || "") && DAY.test(params.get("createdTo") || "") && (params.get("createdFrom") as string) <= (params.get("createdTo") as string)
        ? { createdFrom: params.get("createdFrom") as string, createdTo: params.get("createdTo") as string } : {}),
      ...(params.get("overdueFollowups") === "1" ? { overdueFollowups: true } : {}),
    },
    overdueOnly: params.get("overdue") === "1",
  };
}

/** A new set of params: the unrelated keys of `current` are kept, the filter keys are rewritten from `selection`. Never mutates `current`. */
export function writeLeadFilters(current: URLSearchParams, selection: LeadFilterSelection): URLSearchParams {
  const next = new URLSearchParams(current.toString());
  for (const key of LEAD_FILTER_KEYS) next.delete(key);
  const { filters, overdueOnly } = selection;
  if (filters.owner) next.set("owner", filters.owner);
  if (filters.stages?.length) next.set("stages", filters.stages.join(","));
  else if (filters.stage) next.set("stage", filters.stage);
  if (filters.source) next.set("source", filters.source);
  if (filters.alert) next.set("alert", filters.alert);
  if (filters.activityDates) next.set("activity", filters.activityDates);
  if (filters.transfer) next.set("transfer", filters.transfer);
  if (filters.kpi) next.set("kpi", filters.kpi);
  if (filters.inScope) next.set("inScope", "1");
  if (filters.createdFrom && filters.createdTo) { next.set("createdFrom", filters.createdFrom); next.set("createdTo", filters.createdTo); }
  if (filters.overdueFollowups) next.set("overdueFollowups", "1");
  if (overdueOnly) next.set("overdue", "1");
  return next;
}

export const sameLeadSelection = (a: LeadFilterSelection, b: LeadFilterSelection): boolean =>
  writeLeadFilters(new URLSearchParams(), a).toString() === writeLeadFilters(new URLSearchParams(), b).toString();

export const EMPTY_LEAD_SELECTION: LeadFilterSelection = { filters: { owner: "", stage: "", stages: undefined, source: "", alert: "", activityDates: undefined, transfer: undefined, kpi: undefined }, overdueOnly: false };
