/**
 * Dashboard 04 (Tickets): every word, number and rule in one place, plus the
 * small pure functions that apply them to one ticket.
 *
 * The tickets service reads rows and adds up what these functions answer, so
 * changing a rule here changes the count, and the rule text sent to the page
 * is the same text this file holds.
 *
 * "Overdue" is NOT defined here: it is the existing server timing rule,
 * TicketTimingService.getTimingState (common/services/ticket-timing.service.ts:72),
 * the same rule the ticket list, the Kanban and the home dashboard use. That
 * service only reads (getSlaConfig reads the `sla` and `review_sla` settings).
 *
 * Status: PROPOSED. Nothing here is an approved KPI.
 */

/** Ticket statuses (prisma/schema.prisma enum TicketStatus). */
export const OPEN_STATUSES = ['OPEN', 'IN_PROGRESS', 'REVIEW'] as const;

/** The Ticket fields the rules below read. */
export interface TicketRow {
  status: string;
  isBlocked: boolean;
  scheduledStartAt: Date | null;
  actualCompletedAt: Date | null;
  resolvedAt: Date | null;
  closedAt: Date | null;
  cancelledAt: Date | null;
}

/**
 * Open = work that was accepted and is not finished or closed: status OPEN,
 * IN_PROGRESS or REVIEW. PENDING_APPROVAL is not open work yet (its creation
 * still waits for approval and may be refused), the same exclusion the
 * ticket list's overdue filter and the home dashboard make
 * (tickets.service.ts:731, dashboard.service.ts:36).
 */
export function isOpen(row: Pick<TicketRow, 'status'>): boolean {
  return (OPEN_STATUSES as readonly string[]).includes(row.status);
}

function earliest(...values: Array<Date | null | undefined>): Date | null {
  const times = values.filter((v): v is Date => v instanceof Date && !Number.isNaN(v.getTime())).map((v) => v.getTime());
  return times.length ? new Date(Math.min(...times)) : null;
}

/**
 * When a ticket was finished, or null when it is not finished.
 *
 *  - DONE: finished at the first of its completed, resolved and closed times.
 *  - CLOSED: CLOSED is also how a ticket is cancelled. Every move to CLOSED
 *    stamps completed, closed, cancelled and resolved with the same instant
 *    unless they are already set (tickets.service.ts:2165-2170), and an
 *    approval refused at creation sets none of them (tickets.service.ts:635).
 *    So a CLOSED ticket counts as finished only when it was completed BEFORE
 *    it was closed (it was DONE first, then closed): completed earlier than
 *    cancelled. A ticket closed straight from open work was cancelled, not
 *    finished.
 *  - A DONE ticket with no time at all is finished but cannot be placed on a
 *    day; it returns null here and is left out of dated counts.
 */
export function finishedAt(row: TicketRow): Date | null {
  if (row.status === 'DONE') return earliest(row.actualCompletedAt, row.resolvedAt, row.closedAt);
  if (row.status === 'CLOSED') {
    if (!row.actualCompletedAt || !row.cancelledAt) return null;
    if (row.actualCompletedAt.getTime() >= row.cancelledAt.getTime()) return null;
    return earliest(row.actualCompletedAt, row.resolvedAt, row.closedAt);
  }
  return null;
}

export type Step = 'NOT_STARTED' | 'IN_PROGRESS' | 'WAITING_FOR_REVIEW' | 'SENT_BACK' | 'BLOCKED';

/**
 * Where an open ticket is. One step per ticket, first match wins, so the
 * steps add up to the "tickets are open" number:
 *  1. waiting for review: status REVIEW (blocked or not; same as the number);
 *  2. blocked: marked blocked;
 *  3. sent back: IN_PROGRESS with a rework cycle still open (a reviewer's
 *     REWORK decision whose rework has not been handed back yet);
 *  4. in progress: IN_PROGRESS;
 *  5. not started: OPEN.
 */
export function stepOf(row: Pick<TicketRow, 'status' | 'isBlocked'>, reworkOpen: boolean): Step | null {
  if (!isOpen(row)) return null;
  if (row.status === 'REVIEW') return 'WAITING_FOR_REVIEW';
  if (row.isBlocked) return 'BLOCKED';
  if (row.status === 'IN_PROGRESS') return reworkOpen ? 'SENT_BACK' : 'IN_PROGRESS';
  return 'NOT_STARTED';
}

/** The part of the server timing answer these rules read. */
export interface TimingAnswer {
  isOverdue: boolean;
  dueAt: Date | null;
  overdueMs: number;
}

/**
 * Due today = open, not blocked, not already overdue, and the due time the
 * server timing rule gives falls before the end of company today. An OPEN
 * ticket whose scheduled start is still ahead has no due time yet: the
 * timing rule then answers with the scheduled start (ticket-timing.service.ts:145),
 * which is when work begins, not when it is due. A blocked ticket's timing
 * answer is the moment it was blocked (ticket-timing.service.ts:90), not a due time.
 */
export function isDueToday(row: Pick<TicketRow, 'status' | 'isBlocked' | 'scheduledStartAt'>, timing: TimingAnswer, now: Date, endOfToday: Date): boolean {
  if (!isOpen(row) || row.isBlocked || timing.isOverdue || !timing.dueAt) return false;
  if (row.status === 'OPEN' && row.scheduledStartAt && row.scheduledStartAt.getTime() > now.getTime()) return false;
  return timing.dueAt.getTime() >= now.getTime() && timing.dueAt.getTime() < endOfToday.getTime();
}

/** A reviewer's decision that asked for the work to be done again (ReviewCycleLog.decision, tickets.service.ts:3082). */
export const SENT_BACK_DECISION = 'REWORK';

/** Worker time on a ticket: the assignee's productive timer rows (ticket-ledger.service.ts:14, :133). */
export const WORKER_OWNER_TYPE = 'ASSIGNEE';

export const FLOW_DAYS = 14;
export const SENT_BACK_WEEKS = 8;
/** Planned against real: tickets finished in the same eight weeks as the sent-back chart. */
export const PLAN_WEEKS = SENT_BACK_WEEKS;

export interface NumberDefinition {
  id: string;
  /** One to three words under the number on screen. */
  label: string;
  /** One line (under 90 characters) shown by the "i" next to the number. */
  info: string;
  /** How it is counted, in plain words. Not shown on screen. */
  rule: string;
}

export const TICKET_NUMBERS: NumberDefinition[] = [
  { id: 'open', label: 'Open', info: 'Tickets not started, in progress or waiting for review.', rule: 'Tickets not started, in progress or waiting for review. Tickets still waiting for approval to be created are not counted.' },
  { id: 'dueToday', label: 'Due today', info: 'Open tickets, not blocked and not yet late, due later today.', rule: 'Open tickets, not blocked and not yet late, whose due time is later today. Reviews due today count too.' },
  { id: 'overdue', label: 'Overdue', info: 'Open tickets past their due time. Blocked tickets are not counted.', rule: 'Open tickets past their due time, by the same timing rule the ticket list uses. Blocked tickets are paused and not counted.' },
  { id: 'finishedThisWeek', label: 'Completed', info: 'Tickets marked done this week, Monday to Sunday.', rule: 'Tickets marked done this week, Monday to Sunday. A ticket closed without being done first was cancelled and is not counted.' },
  { id: 'waitingForReview', label: 'In review', info: 'Open tickets handed in and waiting for someone to check them.', rule: 'Open tickets handed in and waiting for someone to check them.' },
  { id: 'sentBackThisWeek', label: 'Sent back', info: 'Times a reviewer sent work back this week, Monday to Sunday.', rule: 'Times a reviewer sent work back to be done again this week. A ticket sent back twice counts twice. Work taken back by its own owner is not counted.' },
];

export const STEP_LABELS: Record<Step, string> = {
  NOT_STARTED: 'Not started',
  IN_PROGRESS: 'In progress',
  WAITING_FOR_REVIEW: 'Waiting for review',
  SENT_BACK: 'Sent back',
  BLOCKED: 'Blocked',
};

export const TICKET_DEFINITIONS = { numbers: TICKET_NUMBERS, steps: STEP_LABELS, status: 'PROPOSED' as const };
