import type { TeamFilterParams } from "@apex/sales-crm-shared/api";

/**
 * The shared filter bar of the team Dashboard and the Analytics reports keeps its state in the address (refresh, back / forward and
 * shared links reproduce the view). Only well-formed values are read; the server checks every value again (a person outside the
 * viewer's evaluated scope is refused there, so a hand-edited address can never widen what is shown).
 *
 *   datePreset   one of DATE_PRESET_KEYS (absent = the page default: Today on the Dashboard, All time on a report page)
 *   date         yyyy-MM-dd, with datePreset=date
 *   from, to     yyyy-MM-dd, with datePreset=custom (From not after To)
 *   personId, stage, activityType, source
 */
export const DATE_PRESET_OPTIONS = [
  { key: "all-time", label: "All time" },
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "last-week", label: "Last week" },
  { key: "last-10-days", label: "Last 10 days" },
  { key: "last-month", label: "Last one month" },
  { key: "last-3-months", label: "Last three months" },
  { key: "this-quarter", label: "This quarter" },
  { key: "last-quarter", label: "Last quarter" },
  { key: "this-fy", label: "This financial year" },
  { key: "last-fy", label: "Last financial year" },
  { key: "date", label: "A particular date" },
  { key: "custom", label: "Custom range" },
] as const;
export type DatePresetKey = (typeof DATE_PRESET_OPTIONS)[number]["key"];
const PRESETS = new Set<string>(DATE_PRESET_OPTIONS.map((option) => option.key));
export const DEFAULT_PRESET: DatePresetKey = "today";
/** Report pages open on All time (owner 2026-12-10); the Dashboard keeps Today. */
export const REPORT_DEFAULT_PRESET: DatePresetKey = "all-time";

export const TEAM_FILTER_KEYS = ["datePreset", "date", "from", "to", "personId", "stage", "activityType", "source"] as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

type ParamsLike = { get(name: string): string | null };

export function isCalendarDay(value: string): boolean {
  if (!DAY.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function parseTeamFilters(params: ParamsLike, defaultPreset: DatePresetKey = DEFAULT_PRESET): TeamFilterParams {
  const value = (key: string) => (params.get(key) ?? "").trim();
  const out: TeamFilterParams = {};
  const preset = value("datePreset");
  if (PRESETS.has(preset) && preset !== defaultPreset) {
    if (preset === "date") {
      if (isCalendarDay(value("date"))) { out.datePreset = preset; out.date = value("date"); }
    } else if (preset === "custom") {
      const from = value("from"), to = value("to");
      if (isCalendarDay(from) && isCalendarDay(to) && from <= to) { out.datePreset = preset; out.from = from; out.to = to; }
    } else {
      out.datePreset = preset;
    }
  }
  const people = value("personId").split(",").map((id) => id.trim()).filter(Boolean);
  if (people.length && people.every((id) => ID.test(id))) out.personId = [...new Set(people)].join(",");
  if (value("stage")) out.stage = value("stage").slice(0, 1000);
  if (value("activityType")) out.activityType = value("activityType").slice(0, 1000);
  if (value("source")) out.source = value("source").slice(0, 2000);
  return out;
}

/** A new address with the filter keys rewritten; keys that do not belong to the filter bar are kept. */
export function writeTeamFilters(current: URLSearchParams, filters: TeamFilterParams): URLSearchParams {
  const out = new URLSearchParams(current.toString());
  for (const key of TEAM_FILTER_KEYS) out.delete(key);
  for (const key of TEAM_FILTER_KEYS) { const v = filters[key]; if (v) out.set(key, v); }
  return out;
}

export const hasTeamFilters = (filters: TeamFilterParams) => TEAM_FILTER_KEYS.some((key) => Boolean(filters[key]));

/** Choosing a preset keeps only the date keys it uses. */
export function withPreset(filters: TeamFilterParams, preset: DatePresetKey, extra: { date?: string; from?: string; to?: string } = {}, defaultPreset: DatePresetKey = DEFAULT_PRESET): TeamFilterParams {
  const next: TeamFilterParams = { ...filters };
  delete next.datePreset; delete next.date; delete next.from; delete next.to;
  if (preset !== defaultPreset) next.datePreset = preset;
  if (preset === "date" && extra.date) next.date = extra.date;
  if (preset === "custom") { if (extra.from) next.from = extra.from; if (extra.to) next.to = extra.to; }
  return next;
}

/** The Leads page with exactly the parameters a KPI card returned (the server built them), so the list reproduces the count. */
export function leadsDrillHref(params: Record<string, string> | null | undefined): string | undefined {
  if (!params) return undefined;
  const query = new URLSearchParams(params).toString();
  return query ? `/sales-crm/leads?${query}` : "/sales-crm/leads";
}
