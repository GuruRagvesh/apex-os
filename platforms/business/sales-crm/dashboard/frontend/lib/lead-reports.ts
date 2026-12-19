import type { ActivityKind, DuplicateField, LeadReportFilters, LeadReportSlug, ReportDateValue } from "@apex/sales-crm-shared/api";

/**
 * The six lead reports (2026-12-08): which filters each page offers, their defaults and validation, and the record links. The server
 * applies every filter again; nothing here decides a count.
 */
export const LEAD_REPORT_SLUGS: readonly LeadReportSlug[] = ["follow-up-analysis", "leads-no-contact", "stage-changes", "duplicates", "leads-no-information", "sources", "first-contact", "leads-no-task", "activity", "new-leads"];
export const isLeadReportSlug = (value: string): value is LeadReportSlug => (LEAD_REPORT_SLUGS as readonly string[]).includes(value);

/** The report date presets, in display order (the server resolves them; the same keys and meanings as the Dashboard's, plus more). */
export const REPORT_DATE_OPTIONS = [
  { key: "all-time", label: "All time" },
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "this-week", label: "This week" },
  { key: "last-week", label: "Last week" },
  { key: "last-10-days", label: "Last 10 days" },
  { key: "this-month", label: "This month" },
  { key: "last-month", label: "Last month" },
  { key: "last-3-months", label: "Last three months" },
  { key: "last-30-days", label: "Last 30 days" },
  { key: "last-60-days", label: "Last 60 days" },
  { key: "last-90-days", label: "Last 90 days" },
  { key: "last-180-days", label: "Last 180 days" },
  { key: "last-365-days", label: "Last 365 days" },
  { key: "this-quarter", label: "This quarter" },
  { key: "last-quarter", label: "Last quarter" },
  { key: "this-year", label: "This year" },
  { key: "last-year", label: "Last year" },
  { key: "this-fy", label: "This financial year" },
  { key: "last-fy", label: "Last financial year" },
  { key: "date", label: "Particular date" },
  { key: "custom", label: "Custom range" },
] as const;
export const DEFAULT_REPORT_DATE: ReportDateValue = { preset: "all-time" };

export type FilterKey = "created" | "activity" | "personIds" | "ownerIds" | "stages" | "stageRange" | "dataFields" | "activityTypes" | "sources" | "leadName" | "status" | "sort" | "field";

/** Lead Stage Change Report (owner 2026-12-09): the Date Range and Lead Created choices, and the stage order of Stage From → To. */
export const STAGE_CHANGE_DATE_PRESETS = ["today", "yesterday", "this-week", "this-month", "last-month", "this-quarter", "this-year", "last-year", "custom"] as const;
export const STAGE_CHANGE_CREATED_PRESETS = ["all-time", ...STAGE_CHANGE_DATE_PRESETS] as const;
export const STAGE_ORDER = ["Created", "Cold", "Level 0", "Level 0(A)", "Level 1", "Level 1(A)", "Level 2", "Level 3", "Level 3(A)", "Level 4", "Level 4(A)", "Level 4(B)", "Level 5", "Level 6", "Hold", "Closed", "Invalid"] as const;

/** Contact Report (owner 2026-12-11): every stage is ticked by default, Hold, Closed and Invalid included. */
export const CONTACT_DEFAULT_STAGES: string[] = [...STAGE_ORDER];

/** Leads with Incomplete Information (owner 2026-12-09): the data fields of Add Lead, in its order. */
export const LEAD_DATA_FIELD_OPTIONS = [
  { value: "company", label: "Company Name" }, { value: "poc", label: "POC" }, { value: "email", label: "Email" }, { value: "phone", label: "Phone" },
  { value: "linkedin", label: "LinkedIn" }, { value: "companySize", label: "Company Size" }, { value: "headquarters", label: "Headquarters" },
  { value: "location", label: "Location" }, { value: "designation", label: "Designation" }, { value: "leadSource", label: "Lead Source" },
];

/** The stages a From → To choice covers (lowest From to highest To), or null for every stage. */
export function stageRangeOf(from: readonly string[] | undefined, to: readonly string[] | undefined): string[] | null {
  const order = STAGE_ORDER as readonly string[];
  const at = (list: readonly string[] | undefined) => (list ?? []).map((stage) => order.indexOf(stage)).filter((i) => i >= 0);
  const f = at(from); const t = at(to);
  if (!f.length && !t.length) return null;
  return order.slice(f.length ? Math.min(...f) : 0, (t.length ? Math.max(...t) : order.length - 1) + 1);
}

/** The controls each report offers, in display order. */
export const REPORT_FILTERS: Record<LeadReportSlug, FilterKey[]> = {
  "follow-up-analysis": ["created", "activity", "personIds", "stages", "activityTypes"],
  "leads-no-contact": ["created", "ownerIds", "stages", "activityTypes", "status", "sort"],
  "stage-changes": ["activity", "created", "ownerIds", "stageRange", "sources", "sort"],
  duplicates: ["field"],
  "leads-no-information": ["activity", "created", "dataFields", "ownerIds", "stageRange", "sources", "sort"],
  sources: ["leadName", "sources", "ownerIds", "created", "stages"],
  "first-contact": ["activity", "created", "ownerIds", "stages", "sources"],
  "leads-no-task": ["activity", "created", "ownerIds", "stages", "sources"],
  activity: ["activity", "created", "activityTypes", "ownerIds", "stages", "sources"],
  "new-leads": ["created", "ownerIds", "stages", "sources"],
};

/** Activity Report: the previous Activity Type names, kept under "Other" (owner 2026-12-19). */
export const ACTIVITY_KIND_OPTIONS: Array<{ value: ActivityKind; label: string }> = [
  { value: "stage-change", label: "Stage Change" },
  { value: "activity", label: "Add Activity" },
  { value: "follow-up", label: "Add Follow-up" },
  { value: "follow-up-done", label: "Follow-up Done" },
  { value: "requirement", label: "Add Requirement" },
  { value: "note", label: "Add Note" },
  { value: "follow-up-edited", label: "Follow-up Edited" },
  { value: "lead-created", label: "Lead Created" },
  { value: "lead-edited", label: "Lead Edited" },
  { value: "owner-changed", label: "Change Owner" },
  { value: "requirement-edited", label: "Requirement Edited" },
  { value: "merged", label: "Leads Merged" },
];

const KIND = "kind:";
const OTHER_GROUP = "Other";
/** The Activity Type list: the Add Activity types, then "Other" with the previous names. */
export function activityTypeOptions(slug: LeadReportSlug, types: readonly string[], older: readonly string[]): Array<{ value: string; label: string; group?: string }> {
  const other = slug === "activity" ? ACTIVITY_KIND_OPTIONS.map(({ value, label }) => ({ value: KIND + value, label })) : older.map((value) => ({ value, label: value }));
  return [...types.map((value) => ({ value, label: value })), ...other.map((option) => ({ ...option, group: OTHER_GROUP }))];
}
/** One list on the page, two filters in the request: types and previous names. Undefined = All. */
export const activityTypeSelection = (filters: LeadReportFilters): string[] | undefined =>
  filters.activityTypes || filters.activityKinds ? [...(filters.activityTypes ?? []), ...(filters.activityKinds ?? []).map((kind) => KIND + kind)] : undefined;
export function activityTypeFilters(selected: string[] | undefined): Pick<LeadReportFilters, "activityTypes" | "activityKinds"> {
  if (!selected) return { activityTypes: undefined, activityKinds: undefined };
  const kinds = selected.filter((value) => value.startsWith(KIND)).map((value) => value.slice(KIND.length) as ActivityKind);
  return { activityTypes: selected.filter((value) => !value.startsWith(KIND)), activityKinds: kinds.length ? kinds : undefined };
}

export const DATE_LABELS: Partial<Record<FilterKey, string>> = { created: "Leads Created", activity: "Activity Time" };
export const createdLabel = (slug: LeadReportSlug) => (slug === "sources" ? "Created On" : slug === "stage-changes" ? "Lead Created" : slug === "leads-no-information" || slug === "first-contact" || slug === "leads-no-task" || slug === "activity" || slug === "new-leads" ? "Created At" : "Leads Created");

export const DUPLICATE_FIELD_OPTIONS: Array<{ key: DuplicateField; label: string }> = [
  { key: "poc", label: "Lead Name (POC + Company)" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone Number" },
  { key: "linkedin", label: "LinkedIn URL" },
];

/** The filters a page starts with: what the report builds when nothing is changed. */
export function defaultFilters(slug: LeadReportSlug): LeadReportFilters {
  const keys = REPORT_FILTERS[slug];
  const out: LeadReportFilters = {};
  // New Lead Addition Report (owner 2026-12-10): Created At starts at Today; every other report starts at All time.
  if (keys.includes("created")) out.created = slug === "new-leads" ? { preset: "today" } : { ...DEFAULT_REPORT_DATE };
  if (keys.includes("activity")) out.activity = { ...DEFAULT_REPORT_DATE }; // All time on every report (owner 2026-12-10)
  if (keys.includes("status")) out.status = "not-contacted";
  if (keys.includes("sort")) out.sort = slug === "stage-changes" ? "desc" : "asc";
  if (keys.includes("field")) out.field = "poc";
  if (slug === "first-contact") { out.contact = "first"; out.stages = [...CONTACT_DEFAULT_STAGES]; }
  return out;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export function isCalendarDay(value: string | undefined): value is string {
  if (!value || !DAY.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** A message for an incomplete or invalid date choice, or null. Other filters are never touched by it. */
export function dateError(value: ReportDateValue | undefined): string | null {
  if (!value?.preset) return null;
  if (value.preset === "date") return isCalendarDay(value.date) ? null : "Choose a date";
  if (value.preset === "custom") {
    if (!isCalendarDay(value.from) || !isCalendarDay(value.to)) return "Choose From and To dates";
    if (value.from > value.to) return "From must not be later than To";
  }
  return null;
}

/** Every validation message for the filters, keyed by control. Empty = the report can be built. */
export function filterErrors(slug: LeadReportSlug, filters: LeadReportFilters): Partial<Record<FilterKey, string>> {
  const out: Partial<Record<FilterKey, string>> = {};
  for (const key of ["created", "activity"] as const) {
    if (!REPORT_FILTERS[slug].includes(key)) continue;
    const message = dateError(filters[key]);
    if (message) out[key] = message;
  }
  for (const key of ["personIds", "ownerIds", "stages", "activityTypes", "sources", "dataFields"] as const) {
    if (REPORT_FILTERS[slug].includes(key) && filters[key] && filters[key]!.length === 0 && !(key === "activityTypes" && filters.activityKinds?.length)) out[key] = "Choose at least one";
  }
  if (REPORT_FILTERS[slug].includes("stageRange")) {
    if ((filters.stageFrom && !filters.stageFrom.length) || (filters.stageTo && !filters.stageTo.length)) out.stageRange = "Choose at least one stage on each side";
    else if (stageRangeOf(filters.stageFrom, filters.stageTo)?.length === 0) out.stageRange = "To must not be before From";
  }
  return out;
}

/** Only the filters this report offers, with empty lists and blank text dropped, so equal choices always produce one request. */
export function requestFilters(slug: LeadReportSlug, filters: LeadReportFilters): LeadReportFilters {
  const keys = REPORT_FILTERS[slug];
  const out: LeadReportFilters = {};
  const date = (value: ReportDateValue | undefined): ReportDateValue | undefined => {
    if (!value?.preset) return undefined;
    if (value.preset === "date") return { preset: "date", date: value.date };
    if (value.preset === "custom") return { preset: "custom", from: value.from, to: value.to };
    return { preset: value.preset };
  };
  if (keys.includes("created")) out.created = date(filters.created);
  if (keys.includes("activity")) out.activity = date(filters.activity);
  for (const key of ["personIds", "ownerIds", "stages", "activityTypes", "sources", "dataFields"] as const) {
    if (keys.includes(key) && filters[key]?.length) (out as Record<string, string[]>)[key] = [...filters[key]!].sort();
  }
  if (slug === "activity" && filters.activityKinds?.length) out.activityKinds = [...filters.activityKinds].sort();
  if (keys.includes("leadName") && filters.leadName?.trim()) out.leadName = filters.leadName.trim();
  if (keys.includes("status")) out.status = filters.status;
  if (keys.includes("sort")) out.sort = filters.sort;
  if (keys.includes("field")) out.field = filters.field;
  if (slug === "first-contact") out.contact = filters.contact === "last" ? "last" : "first";
  if (keys.includes("stageRange")) {
    if (filters.stageFrom?.length) out.stageFrom = [...filters.stageFrom];
    if (filters.stageTo?.length) out.stageTo = [...filters.stageTo];
  }
  return JSON.parse(JSON.stringify(out));
}

export const sameFilters = (slug: LeadReportSlug, a: LeadReportFilters, b: LeadReportFilters) =>
  JSON.stringify(requestFilters(slug, { ...a, view: undefined })) === JSON.stringify(requestFilters(slug, { ...b, view: undefined }));

/** The exact lead (the Leads screen authorises it again). */
export const leadRecordHref = (leadId: string) => `/sales-crm/leads?leadId=${encodeURIComponent(leadId)}`;

/** Readable date and time in the organisation's zone, e.g. "8 Dec 2026, 10:30 am". */
export function formatDateTime(value: string | null | undefined, timeZone = "Asia/Kolkata"): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone }).format(date);
}
export function formatDate(value: string | null | undefined, timeZone = "Asia/Kolkata"): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone }).format(date);
}

/** "All", the single choice, or "N selected" — what a closed multi-select shows. */
export function selectionSummary(selected: readonly string[], labelOf: (value: string) => string, total: number): string {
  if (!selected.length || selected.length === total) return "All";
  if (selected.length === 1) return labelOf(selected[0]);
  return `${selected.length} selected`;
}
