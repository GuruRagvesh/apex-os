import { istDaysBetween } from './asset-form-reminders';

/**
 * Reminders to HR for asset tickets still waiting for a decision.
 *
 * Agreed with HR (20 Nov 2026): on the day a ticket is raised HR gets the Apex
 * notification only. Once it is 1 day old, an email; then one each day, at most
 * 3 emails per ticket. Each morning HR gets one email listing every ticket due,
 * never one email per ticket. The job runs at 10:00 IST on weekdays, so a day
 * that falls on a weekend is caught up on Monday (one reminder per run).
 * Approving, partly approving or rejecting the ticket stops its reminders.
 */
export const HR_REMINDER_LIMIT = 3;

export interface HrReminderState {
  createdAt: Date;
  decision: string | null;
  status: string;
  hrReminderCount: number;
  hrLastReminderAt: Date | null;
}

/** True when the ticket is still undecided and its next reminder is due today. */
export function hrReminderDue(request: HrReminderState, now: Date) {
  if (request.decision || request.status !== 'SUBMITTED' || request.hrReminderCount >= HR_REMINDER_LIMIT) return false;
  if (request.hrLastReminderAt && istDaysBetween(request.hrLastReminderAt, now) < 1) return false;
  return istDaysBetween(request.createdAt, now) >= request.hrReminderCount + 1;
}
