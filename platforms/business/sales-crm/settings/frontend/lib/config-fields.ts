// Sales CRM Settings — the editable configuration keys as field schemas (WP-18). The server validates the same bounds
// (crm-configuration.schema.ts); these drive the form and give early, friendly feedback.

import type { SalesCrmEditableConfig } from "@apex/sales-crm-shared/api";

export type RuleFieldType = "text" | "number" | "select" | "boolean" | "list";

export interface RuleField {
  key: string;
  label: string;
  type: RuleFieldType;
  options?: readonly string[];
  min?: number;
  max?: number;
  /** For `list`: values are separated by commas in the input. */
  placeholder?: string;
}

export interface RuleKind {
  key: "sla_rules" | "follow_up_rules" | "notification_rules" | "import_mappings" | "duplicate_rules";
  title: string;
  max: number;
  fields: readonly RuleField[];
  blank: () => Record<string, unknown>;
}

const COLLECTIONS = ["leads", "clients", "trainers", "requirements", "deals"] as const;
const DUPLICATE_FIELDS = ["email", "phone", "company_name", "contact_name", "linkedin_url", "website"] as const;

export const SLA_FIELDS = [
  { key: "sla_profile_sharing", label: "Profile sharing" },
  { key: "sla_req_response", label: "Requirement response" },
  { key: "sla_follow_up", label: "Follow-up" },
  { key: "sla_payment_follow_up", label: "Payment follow-up" },
  { key: "sla_sourcing", label: "Sourcing" },
] as const;

export const RULE_KINDS: readonly RuleKind[] = [
  {
    key: "duplicate_rules",
    title: "Duplicate rules",
    max: 20,
    fields: [
      { key: "collection", label: "Records", type: "select", options: COLLECTIONS },
      { key: "fields", label: "Match on", type: "list", options: DUPLICATE_FIELDS, placeholder: "email, phone" },
      { key: "action", label: "When matched", type: "select", options: ["reject", "flag"] },
    ],
    blank: () => ({ collection: "leads", fields: ["email"], action: "flag" }),
  },
  {
    key: "sla_rules",
    title: "SLA rules",
    max: 100,
    fields: [
      { key: "name", label: "Name", type: "text" },
      { key: "entity", label: "Entity", type: "text" },
      { key: "start_condition", label: "Starts when", type: "text" },
      { key: "stop_condition", label: "Stops when", type: "text" },
      { key: "priority", label: "Priority", type: "select", options: ["High", "Medium", "Low"] },
      { key: "response_time", label: "Response (h)", type: "number", min: 0, max: 100000 },
      { key: "resolution_time", label: "Resolution (h)", type: "number", min: 0, max: 100000 },
      { key: "warning_threshold", label: "Warning (%)", type: "number", min: 0, max: 100000 },
      { key: "breach_threshold", label: "Breach (%)", type: "number", min: 0, max: 100000 },
      { key: "business_hours", label: "Business hours", type: "boolean" },
      { key: "calendar_hours", label: "Calendar hours", type: "boolean" },
      { key: "escalation_rules", label: "Escalation", type: "text" },
      { key: "notification_rules", label: "Notify", type: "text" },
    ],
    blank: () => ({ name: "New SLA rule", entity: "leads", start_condition: "", stop_condition: "", priority: "Medium", response_time: 24, resolution_time: 72, business_hours: true, calendar_hours: false, escalation_rules: "", warning_threshold: 75, breach_threshold: 100, notification_rules: "" }),
  },
  {
    key: "follow_up_rules",
    title: "Follow-up rules",
    max: 100,
    fields: [
      { key: "name", label: "Name", type: "text" },
      { key: "trigger", label: "Trigger", type: "text" },
      { key: "interval_days", label: "Every (days)", type: "number", min: 0, max: 365 },
      { key: "max_attempts", label: "Max attempts", type: "number", min: 0, max: 100 },
    ],
    blank: () => ({ name: "New follow-up rule", trigger: "", interval_days: 3, max_attempts: 3 }),
  },
  {
    key: "notification_rules",
    title: "Notification rules",
    max: 100,
    fields: [
      { key: "event", label: "Event", type: "text" },
      { key: "channels", label: "Channels", type: "list", placeholder: "email, in-app" },
      { key: "recipients", label: "Recipients", type: "list", placeholder: "owner, manager" },
    ],
    blank: () => ({ event: "New event", channels: [], recipients: [] }),
  },
  {
    key: "import_mappings",
    title: "Import mappings",
    max: 200,
    fields: [
      { key: "source_field", label: "Source column", type: "text" },
      { key: "target_field", label: "CRM field", type: "text" },
      { key: "collection", label: "Records", type: "select", options: COLLECTIONS },
    ],
    blank: () => ({ source_field: "Column", target_field: "field", collection: "leads" }),
  },
];

/** A rule id the server accepts (1-64 letters, digits, dash or underscore), unique within the list. */
export function newRuleId(prefix: string, existing: Array<{ id?: unknown }>): string {
  const taken = new Set(existing.map((rule) => String(rule.id)));
  let n = existing.length + 1;
  while (taken.has(`${prefix}-${n}`)) n += 1;
  return `${prefix}-${n}`;
}

/** The editable keys whose values differ, so a save sends only what changed. */
export function changedKeys(before: SalesCrmEditableConfig, after: SalesCrmEditableConfig): Array<keyof SalesCrmEditableConfig> {
  return (Object.keys(after) as Array<keyof SalesCrmEditableConfig>).filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
}

export function splitList(value: string): string[] {
  return value.split(",").map((part) => part.trim()).filter(Boolean);
}

/** A deep copy of the (plain JSON) configuration for editing. */
export function cloneConfig(config: SalesCrmEditableConfig): SalesCrmEditableConfig {
  return JSON.parse(JSON.stringify(config)) as SalesCrmEditableConfig;
}
