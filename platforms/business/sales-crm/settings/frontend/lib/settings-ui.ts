// Sales CRM Settings — small helpers shared by the settings tabs (WP-18). No HTTP here.

import { classifyCrmError } from "@apex/sales-crm-shared";

/** The actions each settings area needs. Tabs are gated only by these, never by a role name. */
export const SETTINGS_ACTIONS = {
  manage: "crm.settings.manage",
  audit: "crm.audit.view",
  accessAdmin: "crm.access.admin",
  databaseImport: "database.import",
  databaseView: "database.view",
} as const;

export interface SettingsFailure {
  kind: ReturnType<typeof classifyCrmError>["kind"];
  code: string | null;
  message: string;
  /** Field errors the server returned (`SALES_CRM_SETTINGS_INVALID`). */
  fieldErrors: Array<{ path: string; message: string }>;
  /** Unknown placeholders (`SALES_CRM_TEMPLATE_PLACEHOLDER_UNKNOWN`) or read-only keys. */
  keys: string[];
}

/** Turns a failed settings request into what a screen shows, keeping the server's field errors and keys. */
export function settingsFailure(error: unknown): SettingsFailure {
  const base = classifyCrmError(error);
  const body = (error ?? {}) as { errors?: unknown; keys?: unknown };
  const fieldErrors = Array.isArray(body.errors) ? body.errors.filter((e: any) => typeof e?.path === "string" && typeof e?.message === "string") : [];
  const keys = Array.isArray(body.keys) ? body.keys.filter((k): k is string => typeof k === "string") : [];
  return { kind: base.kind, code: base.code, message: base.message, fieldErrors, keys };
}

export const isStale = (failure: SettingsFailure | null) => failure?.code === "SALES_CRM_SETTINGS_STALE";

/** A fresh idempotency key for one save attempt (8-200 chars of the allowed alphabet). */
export function newIdempotencyKey(prefix: string): string {
  const random = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`.replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 120);
}

const DATE_TIME = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

export function formatWhen(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : DATE_TIME.format(date);
}

/** Reasons are single-line text of 3-500 characters (the server checks the same). */
export function reasonProblem(reason: string): string | null {
  const value = reason.trim();
  if (value.length < 3) return "Give a reason of at least 3 characters.";
  if (value.length > 500) return "Keep the reason under 500 characters.";
  if (/[\u0000-\u001F\u007F]/.test(value)) return "Use a single line for the reason.";
  return null;
}
