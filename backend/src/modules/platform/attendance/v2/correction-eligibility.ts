import type { DailyAttendanceResult } from '../evaluation/daily-attendance.types';

/**
 * When "Request correction" is offered for a day: the same rule as production.
 *
 * Every past day, and today once the person has punched out (an open day has
 * nothing settled to correct yet). Future days never.
 *
 * Whether a submitted request is ACCEPTED remains the regularization route's
 * decision: ten punch corrections plus four attendance-status corrections per
 * employee per month, and one open request per day.
 */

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

/** The day's work sessions added up, shown as "Work sessions N · X h" in the home day pop-up. */
export function sessionRecord(sessions: readonly WorkSessionSpan[]): SessionRecord {
  let workedMinutes: number | null = null;
  for (const s of sessions) {
    if (!s.start || !s.end) continue;
    workedMinutes = (workedMinutes ?? 0) + Math.max(0, Math.floor((s.end.getTime() - s.start.getTime()) / 60_000));
  }
  return { count: sessions.length, workedMinutes };
}

export interface CorrectionEligibilityInput {
  date: string;
  companyToday: string;
  result: Pick<DailyAttendanceResult, 'exceptionFlags'> | null;
}

export function correctionNeeded({ date, companyToday, result }: CorrectionEligibilityInput): boolean {
  if (date < companyToday) return true;
  if (date > companyToday) return false;
  // Today: only once the workday is closed.
  return !!result && !result.exceptionFlags.includes('WORKDAY_STILL_OPEN');
}
