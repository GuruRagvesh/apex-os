/**
 * Dashboard 04 (Work and Output; was Tickets): every word, number and rule in one place, plus the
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

// ── Night Blue: 04 Work and Output (GET /insights/tickets/dashboard) ─────────

/** KPI keys of the Work and Output dashboard, in hero order. */
export const WORK_KPI_KEYS = ['totalHours', 'outputsDelivered', 'avgHoursPerOutput', 'pendingApproval', 'automatableHours', 'reworkRate'] as const;
export type WorkKpiKey = (typeof WORK_KPI_KEYS)[number];

/** Chart keys of the Work and Output dashboard, in slot order 1-6. */
export const WORK_CHART_KEYS = [
  'hoursByMonth',
  'hoursByWorkType',
  'hoursByDepartment',
  'hoursVsOutputsByPerson',
  'hoursPerOutputTrend',
  'hoursByAutomationRating',
] as const;
export type WorkChartKey = (typeof WORK_CHART_KEYS)[number];

/** The Department filter value for people with no department ("No department"). Not an id. */
export const NO_DEPARTMENT_FILTER = 'none';

/**
 * Hours on a ticket (owner decision C1, 21 Nov 2026: "Elapsed Hours").
 *
 * The same per-row rule as TicketLedgerService.getEmployeeWorkSecondsMany
 * (operations/tickets/ticket-ledger.service.ts:478-493), the figure the ticket
 * export prints as "Elapsed Hours" (tickets.service.ts:3366-3369): only
 * ticket_time_logs rows with ownerType ASSIGNEE and countsAsWork = true; a
 * closed row counts its durationSeconds, a running row (endedAt null) counts
 * from startedAt to now. Hours are never worked out from start/submit stamps.
 *
 * Placing hours in a period (NEW, PROPOSED, awaiting owner approval): a row
 * counts in the period (and the month) its startedAt falls in, in company
 * time, the way the ledger's own window sums place rows
 * (ticket-ledger.service.ts:237-242). Whose hours: the person on the row
 * (TicketTimeLog.userId), counted in that person's department now.
 */
export function workSeconds(row: { endedAt: Date | null; durationSeconds: number | null; startedAt: Date }, now: Date): number {
  if (row.endedAt) return row.durationSeconds ?? 0;
  return Math.max(0, Math.floor((now.getTime() - row.startedAt.getTime()) / 1000));
}

/**
 * Pending Approval (owner definition, 21 Nov 2026): status REVIEW with no
 * finished review. "Finished review" = the ticket's latest review cycle
 * (highest ReviewCycleLog.cycleNo) has reviewEndedAt set. A REVIEW ticket
 * with no cycle at all is pending. A "now" number: not tied to the period.
 */
export function isPendingApproval(row: { status: string; latestReviewEndedAt: Date | null | undefined }): boolean {
  return row.status === 'REVIEW' && !row.latestReviewEndedAt;
}

/**
 * Rework Rate (NEW, PROPOSED, awaiting owner approval): of the tickets
 * completed in the period (finishedAt above: DONE, or CLOSED after DONE),
 * the share whose Ticket.reworkCount is above zero, as a whole percentage.
 * Ticket.reworkCount is the stored count of reviewer send-backs
 * (incremented at tickets.service.ts:2088; an owner withdrawing their own
 * submission does not count). No completed tickets: null ("—").
 */
export function reworkRate(completed: Array<{ reworkCount: number }>): { percent: number | null; reworked: number; completed: number } {
  const reworked = completed.filter((t) => t.reworkCount > 0).length;
  return { percent: completed.length ? Math.round((reworked / completed.length) * 100) : null, reworked, completed: completed.length };
}

/**
 * Hours by Work Type: the work type is the ticket's TaskType (Ticket.taskTypeId);
 * a ticket with none is "No type". The donut shows the biggest
 * WORK_TYPE_SLICES types; smaller ones are one "Other types" slice. Display
 * choice, PROPOSED.
 */
export const WORK_TYPE_SLICES = 5;
export const OTHER_WORK_TYPES = { id: 'other', name: 'Other types' } as const;

/**
 * Items the stored data cannot give (docs/insights/NOT_AVAILABLE.md, 04).
 * Each shows "—" or a "Not available yet" frame. The value is the missing field.
 */
export const WORK_NOT_AVAILABLE: Partial<Record<WorkKpiKey | WorkChartKey, string>> = {
  outputsDelivered: 'a Deliverable model or an output quantity on Ticket',
  avgHoursPerOutput: 'a Deliverable model or an output quantity on Ticket',
  automatableHours: 'an automation rating on Ticket or TaskType',
  hoursVsOutputsByPerson: 'a Deliverable model or an output quantity on Ticket',
  hoursPerOutputTrend: 'a Deliverable model or an output quantity on Ticket',
  hoursByAutomationRating: 'an automation rating on Ticket or TaskType',
};

export const WORK_DASHBOARD_NUMBERS: NumberDefinition[] = [
  { id: 'totalHours', label: 'Total Hours', info: 'Worker timer hours on tickets, running timers counted to now.', rule: 'Sum of ASSIGNEE ticket timer rows with countsAsWork = true started in the period: closed rows their recorded duration, running rows up to now. Reviewer time never counts.' },
  { id: 'outputsDelivered', label: 'Outputs Delivered', info: 'Not available yet: outputs are not recorded.', rule: 'Not available: the schema has no Deliverable or output quantity.' },
  { id: 'avgHoursPerOutput', label: 'Avg Hours per Output', info: 'Not available yet: outputs are not recorded.', rule: 'Not available: needs Outputs Delivered.' },
  { id: 'pendingApproval', label: 'Pending Approval', info: 'Tickets in review with no finished review, right now.', rule: 'Tickets in scope with status REVIEW whose latest review cycle has no end time (or no cycle yet).' },
  { id: 'automatableHours', label: 'Automatable Hours', info: 'Not available yet: no automation rating is recorded.', rule: 'Not available: the schema has no automation rating.' },
  { id: 'reworkRate', label: 'Rework Rate', info: 'Completed tickets that were sent back at least once.', rule: 'Of the tickets completed in the period (DONE, or CLOSED after DONE), the share with a rework count above zero.' },
];

export const WORK_DASHBOARD_CHARTS: Array<{ id: WorkChartKey; title: string; info: string }> = [
  { id: 'hoursByMonth', title: 'Hours by Month', info: 'Total Hours per month of the financial year (April to March).' },
  { id: 'hoursByWorkType', title: 'Hours by Work Type', info: 'Total Hours in the period by the ticket task type; none is "No type".' },
  { id: 'hoursByDepartment', title: 'Hours and Outputs by Department', info: 'Total Hours by the department of the person on the timer; outputs not available yet.' },
  { id: 'hoursVsOutputsByPerson', title: 'Hours vs Outputs by Person', info: 'Not available yet: outputs are not recorded.' },
  { id: 'hoursPerOutputTrend', title: 'Avg Hours per Output Trend', info: 'Not available yet: outputs are not recorded.' },
  { id: 'hoursByAutomationRating', title: 'Hours by Automation Rating', info: 'Not available yet: no automation rating is recorded.' },
];

/**
 * "Needs attention" rules for Work and Output. The server decides every flag
 * from these; the page only draws what it is sent.
 *
 * Total Hours follows the shared long-running timer rule
 * (insights-shared.definitions.ts LONG_RUNNING_TIMER_HOURS).
 *
 * Status: PROPOSED, awaiting owner approval (the thresholds are a first proposal).
 */
export const WORK_FLAG_RULES = {
  /** Pending Approval is flagged when more than this many tickets wait. */
  pendingApprovalAbove: 10,
  /** Rework Rate is flagged when over this share of completed tickets were reworked ... */
  reworkRateAboveShare: 0.2,
  /** ... and at least this many tickets were completed (a share of one or two tickets says little). */
  reworkRateMinCompleted: 5,
} as const;

export const WORK_FLAG_TEXT: Partial<Record<WorkKpiKey | WorkChartKey, string>> = {
  totalHours: 'Includes at least one timer running for more than 10 hours.',
  pendingApproval: 'More than 10 tickets are waiting for review.',
  reworkRate: 'More than 20% of at least 5 completed tickets were sent back.',
};

export interface WorkFlagInput {
  longRunningTimers: number;
  pendingApproval: number | null;
  reworkRate: { reworked: number; completed: number };
}

/** Applies WORK_FLAG_RULES. A number that is not known is never flagged; items not available are never flagged. */
export function workFlags(input: WorkFlagInput): Record<WorkKpiKey | WorkChartKey, boolean> {
  const r = WORK_FLAG_RULES;
  const { reworked, completed } = input.reworkRate;
  return {
    totalHours: input.longRunningTimers > 0,
    outputsDelivered: false,
    avgHoursPerOutput: false,
    pendingApproval: input.pendingApproval != null && input.pendingApproval > r.pendingApprovalAbove,
    automatableHours: false,
    reworkRate: completed >= r.reworkRateMinCompleted && reworked > completed * r.reworkRateAboveShare,
    hoursByMonth: false,
    hoursByWorkType: false,
    hoursByDepartment: false,
    hoursVsOutputsByPerson: false,
    hoursPerOutputTrend: false,
    hoursByAutomationRating: false,
  };
}

export const TICKET_DEFINITIONS = {
  numbers: TICKET_NUMBERS,
  steps: STEP_LABELS,
  dashboard: WORK_DASHBOARD_NUMBERS,
  dashboardCharts: WORK_DASHBOARD_CHARTS,
  flagRules: WORK_FLAG_RULES,
  notAvailable: WORK_NOT_AVAILABLE,
  status: 'PROPOSED' as const,
};
