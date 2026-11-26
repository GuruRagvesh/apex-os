import type { DailyAttendanceResult } from '../evaluation/daily-attendance.types';

/**
 * When "Request correction" is offered for a day.
 *
 * Only after the day is closed (the person has punched out), and only when
 * something about the day is off: a late punch-in (after the flexi window), a
 * punch-out before office end, a half day, a missing punch, an absence, or
 * worked time below the requirement.
 *
 * Worked time is the SUM of the recorded work sessions (each punch-in to its
 * punch-out). The gap between one session's punch-out and the next punch-in is
 * not recorded as work and is never counted. This decides only whether the
 * button shows; the day's status and colour stay the evaluator's.
 *
 * Whether a submitted request is ACCEPTED remains the regularization route's
 * decision (monthly limit, one open request per day).
 */

/** 6:30 PM, the end of the 9:30–6:30 shift. A punch-out before it is early. */
export const OFFICE_END_MINUTES = 18 * 60 + 30;
const DEFAULT_REQUIRED_MINUTES = 540;

/** Statuses where there is nothing for the employee to correct. */
const NOTHING_TO_CORRECT = new Set(['HOLIDAY', 'WEEKLY_OFF', 'LEAVE', 'LWP']);
/** Statuses that always need a look. */
const ALWAYS_OFFER = new Set(['ABSENT', 'HALF_DAY', 'MISSING_PUNCH', 'GEO_MISMATCH', 'FACE_MISSING', 'PENDING_REGULARIZATION']);

export interface WorkSessionSpan {
  start: Date | null;
  end: Date | null;
}

export interface SessionRecord {
  /** Recorded work sessions on the day. */
  count: number;
  /** Sum of closed sessions, gaps between them excluded. Null when nothing closed. */
  workedMinutes: number | null;
}

export function sessionRecord(sessions: readonly WorkSessionSpan[]): SessionRecord {
  let workedMinutes: number | null = null;
  for (const s of sessions) {
    if (!s.start || !s.end) continue;
    workedMinutes = (workedMinutes ?? 0) + Math.max(0, Math.floor((s.end.getTime() - s.start.getTime()) / 60_000));
  }
  return { count: sessions.length, workedMinutes };
}

function localMinutes(value: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(value);
  return Number(parts.find((p) => p.type === 'hour')?.value ?? 0) * 60 + Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
}

export interface CorrectionEligibilityInput {
  date: string;
  companyToday: string;
  result: DailyAttendanceResult | null;
  sessions: readonly WorkSessionSpan[];
  timeZone: string;
  officeEndMinutes?: number;
}

export function correctionNeeded(input: CorrectionEligibilityInput): boolean {
  const { date, companyToday, result, sessions, timeZone } = input;
  if (date > companyToday) return false;
  if (!result || !result.official || result.status === null) return false;

  const flags = result.exceptionFlags;
  // Not punched out yet: nothing settled to correct.
  if (flags.includes('WORKDAY_STILL_OPEN') || sessions.some((s) => s.start && !s.end)) return false;
  // No punch at all: only once the day is over (today may still start), and
  // only when it was not approved leave. An unreported absence is recorded as
  // unpaid leave, but the person may simply have forgotten to punch in.
  const unreportedAbsence = result.status === 'ABSENT' || result.calculationReason === 'UNREPORTED_ABSENCE_LWP';
  if (unreportedAbsence) return date < companyToday;
  if (NOTHING_TO_CORRECT.has(result.status)) return false;

  if (ALWAYS_OFFER.has(result.status)) return true;
  if (flags.includes('MISSING_PUNCH') || flags.includes('MISSING_PUNCH_OUT')) return true;

  // Punched in after the flexi window (10:30).
  if ((result.lateMinutes ?? 0) > 0) return true;

  // Punched out before office end.
  if (!result.punchOutAt) return true;
  if (localMinutes(result.punchOutAt, timeZone) < (input.officeEndMinutes ?? OFFICE_END_MINUTES)) return true;

  // Worked time: the sessions added up. An approved correction replaces the
  // recorded punches, so the corrected span is used for a corrected day.
  const required = result.requiredMinutes ?? DEFAULT_REQUIRED_MINUTES;
  const corrected = flags.includes('CORRECTED_BY_REGULARIZATION');
  const worked = corrected ? result.presenceMinutes : sessionRecord(sessions).workedMinutes ?? result.presenceMinutes;
  if (worked === null || worked < required) return true;

  return false;
}
