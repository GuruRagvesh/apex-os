// Sales CRM — display-safe helpers.
//
// One place that decides what a person may be SHOWN: reports (PDF, share package) and the activity log use these, so an internal
// identifier, a colour code or a raw field name never reaches a screen or a file. IDs may stay in API objects for routing and
// joins; they are simply never rendered. Nothing here looks anything up: a hidden record is never turned into a name.

import { formatDate, formatDateTime } from "./crm-format";

/** Used wherever a person cannot be named safely (removed, historical, or only an identifier is known). */
export const FORMER_MEMBER_LABEL = "Former CRM member";

// ── opaque identifiers ─────────────────────────────────────────────────────────────────────────────────────────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX_DIGEST = /^[0-9a-f]{32,128}$/i;
/** Prisma cuid (c + 24 lowercase alphanumerics) and cuid2-style ids (lowercase alphanumerics with digits, 24-32 long). */
const CUID = /^c[a-z0-9]{24}$/;
const CUID2 = /^(?=.*\d)(?=.*[a-z])[a-z0-9]{24,32}$/;
/** The audit reader's own composite record id: "apex.<id>" / "legacy.<id>". */
const AUDIT_RECORD_ID = /^(apex|legacy)\.[A-Za-z0-9_-]{8,}$/;

/**
 * True for a machine-generated identifier. Deliberately narrow: business codes people read and quote (employee IDs such as
 * "TE-2", requirement or lead codes such as "REQ-2026-0042", phone numbers, names) are NOT opaque and stay visible.
 */
export function isOpaqueId(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const text = value.trim();
  if (text.length < 20 || /\s/.test(text)) return false;
  return CUID.test(text) || UUID.test(text) || HEX_DIGEST.test(text) || AUDIT_RECORD_ID.test(text) || CUID2.test(text);
}

/** A key that names an identifier, a foreign key, an idempotency or storage value, or migration evidence: never shown. */
export function isInternalKey(key: string): boolean {
  const k = key.trim();
  if (/^(id|uuid|guid)$/i.test(k)) return true;
  if (/[_.\- ](id|ids|uuid)$/i.test(k)) return true; // owner_id, owner.id, "owner id"
  if (/[a-z0-9]Id(s)?$/.test(k)) return true; // camelCase …Id / …Ids (ownerId, completedFollowupId); ordinary words such as "paid" or "grid" do not match
  return /idempot|request[-_ ]?key|creationrequest|aggregateid|recordid|entityid|storage[-_ ]?key|object[-_ ]?key|file[-_ ]?key|s3key|migrationbatch|legacy[-_ ]?(id|user|owner|created|updated)/i.test(k);
}

/** "#RRGGBB", "#RGB", "#RRGGBBAA" or an rgb()/hsl() function: a colour code, never a business value. */
export function isColourValue(value: unknown): boolean {
  return typeof value === "string" && /^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(rgb|hsl)a?\([^)]*\))$/i.test(value.trim());
}

/** A key that carries presentation colour (never reported). */
export function isColourKey(key: string): boolean {
  return /^(colou?r|backgroundcolou?r|fillcolou?r|swatch)$/i.test(key.replace(/[\s_-]/g, ""));
}

// ── labels ────────────────────────────────────────────────────────────────────────────────────────────────────────────

const ACRONYMS: Record<string, string> = { id: "ID", api: "API", ip: "IP", url: "URL", gst: "GST", po: "PO", crm: "CRM", sla: "SLA", inr: "INR" };

/** "leadStage" / "lead_stage" / "lead-stage" → "Lead stage". Never leaves camelCase, snake_case or an identifier-style name. */
export function humanizeLabel(key: string, style: "sentence" | "title" = "sentence"): string {
  const words = String(key ?? "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_./]+/g, " ")
    .replace(/^[a-z0-9]+(-[a-z0-9]+)+$/, (kebab) => kebab.replace(/-/g, " ")) // kebab-case keys are split; a readable label such as "Follow-ups" keeps its hyphen
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "";
  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (ACRONYMS[lower]) return ACRONYMS[lower];
      if (style === "title") return lower.charAt(0).toUpperCase() + lower.slice(1);
      return index === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
    })
    .join(" ");
}

/**
 * A stored token written for people: "PRE_SALES" → "Pre sales", "ACTIVE" → "Active", "follow_up" → "Follow up". Ordinary text,
 * codes with a hyphen or digits ("TE-2", "REQ-2026-0042") and short acronyms ("GST") are returned unchanged.
 */
export function friendlyToken(value: string): string {
  const text = value.trim();
  const screaming = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/.test(text) && (text.includes("_") || (text.length >= 4 && !/\d/.test(text)));
  const snake = /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(text);
  return screaming || snake ? humanizeLabel(text) : value;
}

/** The report vocabulary for the dashboard's own controls. */
const DASHBOARD_MODES: Record<string, string> = { personal: "Personal", team: "Team" };
const DATE_RANGES: Record<string, string> = { all: "All time", today: "Today", week: "This week", month: "This month", quarter: "This quarter", year: "This year" };
export const friendlyDashboardMode = (value: string): string => DASHBOARD_MODES[value] ?? friendlyToken(value);
export const friendlyDateRange = (value: string): string => DATE_RANGES[value] ?? friendlyToken(value);

/** The activity log's record types. Anything unknown is humanised, never shown raw. */
export const RECORD_TYPE_LABELS: Readonly<Record<string, string>> = {
  lead: "Lead",
  leads: "Lead",
  followup: "Follow-up",
  follow_up: "Follow-up",
  requirement: "Requirement",
  requirements: "Requirement",
  deal: "Deal",
  deals: "Deal",
  client: "Client",
  clients: "Client",
  contact: "Contact",
  contacts: "Contact",
  trainer: "Trainer",
  trainers: "Trainer",
  vendor: "Vendor",
  vendors: "Vendor",
  "service-lines": "Service line",
  service_line: "Service line",
  service_lines: "Service line",
  "leads-master": "Lead reference",
  master_data: "Master data",
  system: "System",
  export: "Export",
  import_batch: "Import",
  lead_column_preference: "Lead columns",
  settings: "CRM configuration",
  configuration: "CRM configuration",
  communication_template: "Communication template",
  access_profile: "Access profile",
  member: "CRM member",
  membership: "CRM member",
  identity: "Former CRM identity",
};

/** A record type for people; the generic type only, never a record name or id. */
export function recordTypeLabel(entityType: string | null | undefined): string {
  if (!entityType) return "Record";
  const key = entityType.replace(/^sales_crm\./, "");
  return RECORD_TYPE_LABELS[key] ?? RECORD_TYPE_LABELS[key.toLowerCase()] ?? humanizeLabel(key);
}

/** A person's name, or the neutral label when only an identifier (or nothing) is known. Never the raw identifier. */
export function safePersonName(name: unknown, fallback: string = FORMER_MEMBER_LABEL): string {
  if (typeof name !== "string") return fallback;
  const text = name.trim();
  return !text || isOpaqueId(text) ? fallback : text;
}

// ── file names ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** "Sales CRM Dashboard Report" + 2026-11-23 → "Sales_CRM_Dashboard_Report_2026-11-23". */
export function reportFileName(title: string, isoDate: string): string {
  const base = title.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "Sales_CRM_Report";
  const day = /^\d{4}-\d{2}-\d{2}/.test(isoDate) ? isoDate.slice(0, 10) : "";
  return day ? `${base}_${day}` : base;
}

// ── readable values (activity log details) ────────────────────────────────────────────────────────────────────────────

export interface ReadableRow {
  label: string;
  value: string;
}

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Values the activity log itself uses for hidden or removed content. They stay as they are. */
const MARKER = /^\[(HIDDEN|REDACTED)\]$/;

/** One value for people, or null when it must not be shown at all (an identifier or a colour code). */
export function readableValue(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return Number.isFinite(value) ? value.toLocaleString("en-IN") : null;
  if (typeof value === "string") {
    if (MARKER.test(value)) return value;
    if (isOpaqueId(value) || isColourValue(value)) return null;
    if (ISO_INSTANT.test(value)) return formatDateTime(value);
    if (ISO_DAY.test(value)) return formatDate(value);
    return friendlyToken(value);
  }
  if (Array.isArray(value)) {
    const parts = value.map(readableValue).filter((part): part is string => part !== null && part !== "—");
    return parts.length ? parts.join(", ") : null;
  }
  if (typeof value === "object") {
    const rows = readableRows(value as Record<string, unknown>);
    return rows.length ? rows.map((row) => `${row.label}: ${row.value}`).join("; ") : null;
  }
  return null;
}

export interface ReadableChange {
  label: string;
  before: string | null;
  after: string | null;
}

/**
 * The fields of one activity as people read them: a readable label and value for each, with identifiers, foreign keys,
 * idempotency and storage values, and colour codes left out. When both a before and an after exist only what changed is listed.
 */
export function changesOf(before: unknown, after: unknown): ReadableChange[] {
  const was = readableRows(before);
  const now = readableRows(after);
  const byLabel = (rows: ReadableRow[]) => new Map(rows.map((row) => [row.label, row.value]));
  const wasMap = byLabel(was);
  const nowMap = byLabel(now);
  const labels = [...new Set([...now.map((row) => row.label), ...was.map((row) => row.label)])];
  const hasBefore = was.length > 0;
  return labels
    .map((label) => ({ label, before: wasMap.get(label) ?? null, after: nowMap.get(label) ?? null }))
    .filter((change) => !hasBefore || change.before !== change.after);
}

/** Label and value pairs from a payload, with every identifier-like key, identifier-like value and colour code left out. */
export function readableRows(payload: unknown): ReadableRow[] {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
  const rows: ReadableRow[] = [];
  for (const [key, raw] of Object.entries(payload as Record<string, unknown>)) {
    if (isInternalKey(key) || isColourKey(key)) continue;
    const value = readableValue(raw);
    if (value === null) continue;
    rows.push({ label: humanizeLabel(key), value });
  }
  return rows;
}
