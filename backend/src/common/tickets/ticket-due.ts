import { formatInTimeZone } from 'date-fns-tz';
import { COMPANY_CRON_TIMEZONE } from '../constants/company-time.constants';
import { addDays } from '../../modules/platform/insights/insights-period';

/**
 * The one rule for late, stale, due this week and accepted (owner, 30 Dec 2026).
 * Never write a second one.
 *
 * It reads the due date (the commitment), never the running deadline
 * (executionDueAt), so it differs from TicketTimingService, which the ticket
 * list and analytics still use until they are switched to this file.
 */

const OPEN_STATUSES = ['OPEN', 'IN_PROGRESS'];
export const STALE_AFTER_DAYS = 30;

export interface DueInput {
  status: string;
  dueDate: Date | null;
  isBlocked: boolean;
  /** The last thing anyone did on the ticket. */
  lastActivityAt: Date;
}

/** NOT_APPLICABLE: in review, waiting for approval, done or closed. */
export type DueState = 'NOT_APPLICABLE' | 'NO_DUE_DATE' | 'ON_TIME' | 'LATE' | 'STALE';

export const companyDay = (at: Date) => formatInTimeZone(at, COMPANY_CRON_TIMEZONE, 'yyyy-MM-dd');

export function dueState(t: DueInput, now: Date): { state: DueState; blocked: boolean; dueDay: string | null } {
  const dueDay = t.dueDate ? companyDay(t.dueDate) : null;
  const as = (state: DueState) => ({ state, blocked: t.isBlocked, dueDay });
  if (!OPEN_STATUSES.includes(t.status)) return as('NOT_APPLICABLE');
  if (!dueDay) return as('NO_DUE_DATE');
  // The due day runs to 23:59 company time.
  if (dueDay >= companyDay(now)) return as('ON_TIME');
  const quietMs = now.getTime() - t.lastActivityAt.getTime();
  return as(quietMs >= STALE_AFTER_DAYS * 86_400_000 ? 'STALE' : 'LATE');
}

/** Late in either form. */
export const isLate = (state: DueState) => state === 'LATE' || state === 'STALE';

/** Due in the current Monday to Sunday week, and not already late. */
export function isDueThisWeek(t: DueInput, now: Date): boolean {
  const { state, dueDay } = dueState(t, now);
  if (state !== 'ON_TIME' || !dueDay) return false;
  const today = companyDay(now);
  const weekday = new Date(`${today}T12:00:00.000Z`).getUTCDay(); // 0 = Sunday
  return dueDay <= addDays(today, (7 - weekday) % 7);
}

export interface AcceptedInput {
  status: string;
  assignedToId: string | null;
  reviewCycles: Array<{ decision: string | null; reviewerId: string | null }>;
}

/** Done, with an approved review by someone other than the assignee. */
export function isAccepted(t: AcceptedInput): boolean {
  return t.status === 'DONE'
    && t.reviewCycles.some((c) => c.decision === 'APPROVED' && c.reviewerId !== null && c.reviewerId !== t.assignedToId);
}
