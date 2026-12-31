import { DueInput, dueState, isLate } from '../../../../common/tickets/ticket-due';

/** The four boxes of My work, plus the tickets that wait on someone else. */
export type Box = 'DO_NOW' | 'PLAN' | 'HAND_OVER' | 'DROP' | 'WAITING';

export const URGENT_WORKING_DAYS = 2;
export const PLAN_LIMIT_DAYS = 14;
export const HIGH_PRIORITIES = ['HIGH', 'URGENT'];
const PRIORITY_ORDER = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

export interface WorkTicket extends DueInput {
  priority: string;
  reworkCount: number;
  /** The ticket's project is linked to a client. */
  hasClient: boolean;
}

/** Decided by the ticket's facts only: nobody marks their own work important. */
export const isImportant = (t: Pick<WorkTicket, 'priority' | 'reworkCount' | 'hasClient'>) => HIGH_PRIORITIES.includes(t.priority) || t.reworkCount > 0 || t.hasClient;

/** `urgentUntil`: the last company day that counts as urgent (today plus two working days). */
export function boxOf(t: WorkTicket, now: Date, urgentUntil: string): Box {
  const { state, dueDay } = dueState(t, now);
  if (state === 'NOT_APPLICABLE') return 'WAITING';
  const urgent = isLate(state) || (dueDay !== null && dueDay <= urgentUntil);
  if (isImportant(t)) return urgent ? 'DO_NOW' : 'PLAN';
  return urgent ? 'HAND_OVER' : 'DROP';
}

export interface PlanningInput {
  createdAt: Date;
  history: Array<{ field: string; oldValue: string | null; newValue: string | null; changedAt: Date }>;
  reviewCycles: Array<{ decision: string | null; reviewEndedAt: Date | null }>;
}

/** When the 14 days in "Plan it" start: created, priority raised, date changed or sent back, whichever is latest. */
export function planningSince(t: PlanningInput): Date {
  const rank = (p: string | null) => PRIORITY_ORDER.indexOf(p ?? '');
  const times = [
    t.createdAt,
    ...t.history
      .filter((h) => h.field === 'dueDate' || (h.field === 'priority' && rank(h.newValue) > rank(h.oldValue)))
      .map((h) => h.changedAt),
    ...t.reviewCycles.filter((c) => c.decision === 'REWORK').map((c) => c.reviewEndedAt),
  ].filter((d): d is Date => d !== null);
  return new Date(Math.max(...times.map((d) => d.getTime())));
}
