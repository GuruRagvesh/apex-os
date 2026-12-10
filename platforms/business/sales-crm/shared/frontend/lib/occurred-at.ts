// Sales CRM — the "Date & time" of an activity, stage change, call or completed follow-up.
//
// The picker opens on the current date and time and may be moved to any later moment, never an earlier one
// (past days are greyed out, and on today the times before the current minute).
// Like the follow-up fields, the date and time are read in India Standard Time (the workspace's time zone,
// +05:30, no daylight saving), so the instant sent to the server is the same whatever the browser's zone.
// The server refuses an earlier time too (common/occurred-at.ts), so the rule cannot be bypassed.

const IST_OFFSET = "+05:30";
const IST_OFFSET_MS = 330 * 60 * 1000;

export const OCCURRED_AT_PAST_ERROR = "Date & time cannot be in the past";
export const OCCURRED_AT_REQUIRED_ERROR = "Choose a date and time";

export interface OccurredAtParts {
  /** YYYY-MM-DD in IST. */
  date: string;
  /** HH:MM (24 h) in IST. */
  time: string;
}

/** The IST calendar date and minute of an instant (default: now). */
export function istParts(at: Date = new Date()): OccurredAtParts {
  const shifted = new Date(at.getTime() + IST_OFFSET_MS).toISOString();
  return { date: shifted.slice(0, 10), time: shifted.slice(11, 16) };
}

/** "2026-12-01" + "14:05" -> "2026-12-01T14:05:00+05:30" (the zoned form the server requires). */
export function occurredAtInstant(parts: OccurredAtParts): string {
  return `${parts.date}T${parts.time}:00${IST_OFFSET}`;
}

/** The problem with a chosen date and time, or "" when it can be saved. */
export function occurredAtError(parts: OccurredAtParts, now: Date = new Date()): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(parts.date) || !/^\d{2}:\d{2}$/.test(parts.time)) return OCCURRED_AT_REQUIRED_ERROR;
  const at = Date.parse(occurredAtInstant(parts));
  if (Number.isNaN(at)) return OCCURRED_AT_REQUIRED_ERROR;
  // The picker works in whole minutes, so the current minute itself still counts as now.
  const currentMinute = Math.floor(now.getTime() / 60_000) * 60_000;
  return at < currentMinute ? OCCURRED_AT_PAST_ERROR : "";
}

/**
 * What to send as `occurredAt`: nothing while the person left the picker on the time it opened with (the server then
 * stamps its own clock, exactly as before), otherwise the chosen IST instant.
 */
export function occurredAtForRequest(parts: OccurredAtParts, opened: OccurredAtParts): string | undefined {
  return parts.date === opened.date && parts.time === opened.time ? undefined : occurredAtInstant(parts);
}
