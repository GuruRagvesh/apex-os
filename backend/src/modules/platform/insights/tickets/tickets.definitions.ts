/**
 * Dashboard 04 (Work and Output; was Tickets): every word, number and rule in one place, plus the
 * small pure functions that apply them to one ticket.
 *
 * The tickets service reads rows and adds up what these functions answer, so
 * changing a rule here changes the count, and the rule text sent to the page
 * is the same text this file holds.
 *
 * Status: PROPOSED. Nothing here is an approved KPI.
 */
import { percentOf } from '../insights-shared.definitions';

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

/** Worker time on a ticket: the assignee's productive timer rows (ticket-ledger.service.ts:14, :133). */
export const WORKER_OWNER_TYPE = 'ASSIGNEE';

export interface NumberDefinition {
  id: string;
  /** One to three words under the number on screen. */
  label: string;
  /** One line (under 90 characters) shown by the "i" next to the number. */
  info: string;
  /** How it is counted, in plain words. Not shown on screen. */
  rule: string;
}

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
 * the share whose Ticket.reworkCount is above zero, as a percentage with one
 * decimal (shared percentOf; review fix 5, 23 Nov 2026: was a whole number).
 * Ticket.reworkCount is the stored count of reviewer send-backs
 * (incremented at tickets.service.ts:2088; an owner withdrawing their own
 * submission does not count). No completed tickets: null ("—").
 */
export function reworkRate(completed: Array<{ reworkCount: number }>): { percent: number | null; reworked: number; completed: number } {
  const reworked = completed.filter((t) => t.reworkCount > 0).length;
  return { percent: percentOf(reworked, completed.length), reworked, completed: completed.length };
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
  { id: 'hoursByMonth', title: 'Hours by Month', info: 'Total Hours per month of the financial year (the year shown above the chart).' },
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
