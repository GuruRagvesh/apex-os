// Sales CRM — formatting and small form helpers shared by the Clients and Trainers screens (WP-13).
// Pure functions: no React, no network. Each one has a unit test next to this file.

const IST_OFFSET = "+05:30";

/** Up to two capital letters from a name: "Acme Training Ltd" -> "AT". */
export function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() || "?"
  );
}

/** The entries without blanks and repeats, trimmed, in their original order. */
export function uniqueList(values: readonly string[] | null | undefined): string[] {
  return Array.from(new Set((values ?? []).map((value) => value.trim()).filter(Boolean)));
}

/** "Bengaluru, Mumbai,, Bengaluru" -> ["Bengaluru","Mumbai"]. */
export function parseList(text: string): string[] {
  return uniqueList(text.split(","));
}

export function listText(values: readonly string[] | null | undefined): string {
  return uniqueList(values).join(", ");
}

/** "5 Nov 2026" in the viewer's locale; "–" for a missing or unreadable date. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return "–";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "–";
  return parsed.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "–";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "–";
  return parsed.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

/**
 * A money value as the server sent it. `null` means the server hid it from this person, which is written as
 * "Hidden" (never as 0 and never as an empty cell, so nobody mistakes it for a real figure).
 */
export function formatMoney(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "Hidden";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "Hidden";
  return `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

/** "2026-11-05" + "10:30" -> "2026-11-05T10:30:00+05:30": follow-up times are entered as India time. */
export function istInstant(date: string, time?: string): string {
  return `${date}T${time && time.trim() ? time.trim() : "09:00"}:00${IST_OFFSET}`;
}

/** Today's date as YYYY-MM-DD in the browser's local time zone, for a date input's minimum. */
export function localToday(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/** The server's code for "someone else saved this record first" (409). */
export const STALE_RECORD_CODE = "SALES_CRM_STALE_RECORD";

export function isStaleRecordError(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === STALE_RECORD_CODE;
}

/** The field a duplicate (409 SALES_CRM_DUPLICATE_RECORD) names, or null. */
export function duplicateField(error: unknown): string | null {
  const e = error as { code?: unknown; field?: unknown } | null;
  return e?.code === "SALES_CRM_DUPLICATE_RECORD" && typeof e.field === "string" ? e.field : null;
}

/** One value per opened form: a retried save is one record on the server (8-200 safe characters). */
export function newRequestKey(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? `req-${crypto.randomUUID()}` : `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function isEmail(value: string): boolean {
  return EMAIL.test(value.trim());
}

/** An empty string becomes undefined, so the API never receives `""` for an optional field. */
export function blankToUndefined(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

/** `http(s)://…` with nothing after it that is whitespace. */
export function isWebAddress(value: string): boolean {
  return /^https?:\/\/\S+$/i.test(value.trim());
}

/** A person's display name, or the fallback when there is none. */
export function personName(person: { id?: string; name?: string | null } | null | undefined, fallback = "–"): string {
  return person?.name?.trim() || fallback;
}
