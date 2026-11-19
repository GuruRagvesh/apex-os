import {
  APPROVED_LEAVE_REASONS,
  FORGOT_PUNCH_OUT_FLAG,
  IN_STATUSES,
  MISSED_STATUSES,
  NEEDS_REVIEW_STATE,
  OFF_STATUSES,
  OUTSIDE_OFFICE_FLAG,
  UNDECIDED_STATUSES,
} from './attendance.definitions';

/** The stored DailyAttendance fields the insights pages read. Nothing else. */
export interface StoredDay {
  status: string;
  evaluationState: string;
  punchInAt: Date | null;
  punchOutAt: Date | null;
  workedMinutes: number;
  lateMinutes: number;
  leaveDeducted: number;
  lwpDeducted: number;
  calculationReason: string | null;
  exceptionFlags: string[];
}

/** One answer per day, used for stacked bars and person lists. */
export type DayState = 'OFF' | 'IN' | 'IN_LATE' | 'LEAVE' | 'NOT_IN' | 'TO_CHECK';

export interface DayFacts {
  state: DayState;
  expected: boolean;
  in: boolean;
  late: boolean;
  /** 0, 0.5 or 1. */
  leaveDays: number;
  paidLeave: number;
  unpaidLeave: number;
  /** Approved leave whose paid/unpaid split is not settled yet. */
  unsettledLeave: number;
  halfDayLeave: boolean;
  /** Recorded with no punch and no leave (today's "Not in, no word"), settled or not. */
  noWord: boolean;
  /** Settled missed working day. */
  missed: boolean;
  toCheck: boolean;
  forgotPunchOut: boolean;
  outsideOffice: boolean;
  /** Worked minutes on a closed day; null when the day is not closed. */
  workedMinutes: number | null;
}

const has = (list: readonly string[], value: string | null | undefined) => value != null && list.includes(value);

/**
 * Reads one stored day exactly as the words-and-rules table describes it.
 * Never evaluates anything: the stored status, state and minutes are the facts.
 */
export function classifyDay(row: StoredDay): DayFacts {
  const off = has(OFF_STATUSES, row.status);
  const toCheck = !off && (row.evaluationState === NEEDS_REVIEW_STATE || has(UNDECIDED_STATUSES, row.status));
  const isLeave = !off && has(APPROVED_LEAVE_REASONS, row.calculationReason);
  const leaveDays = isLeave ? (row.status === 'HALF_DAY' ? 0.5 : 1) : 0;
  const paidLeave = isLeave ? Math.min(row.leaveDeducted ?? 0, leaveDays) : 0;
  const unpaidLeave = isLeave ? Math.min(row.lwpDeducted ?? 0, leaveDays - paidLeave) : 0;
  const unsettledLeave = leaveDays - paidLeave - unpaidLeave;
  const punchedIn = !off && row.punchInAt != null && has(IN_STATUSES, row.status);
  const late = punchedIn && (row.lateMinutes ?? 0) > 0;
  const noWord = !off && !isLeave && !punchedIn && has(MISSED_STATUSES, row.status);
  const missed = noWord && !toCheck;
  const flags = row.exceptionFlags ?? [];
  const closed = punchedIn && row.punchOutAt != null && row.status !== 'MISSING_PUNCH';

  let state: DayState;
  if (off) state = 'OFF';
  else if (punchedIn) state = late ? 'IN_LATE' : 'IN';
  else if (leaveDays > 0) state = 'LEAVE';
  else if (noWord) state = 'NOT_IN';
  else state = 'TO_CHECK';

  return {
    state,
    expected: !off,
    in: punchedIn,
    late,
    leaveDays,
    paidLeave,
    unpaidLeave,
    unsettledLeave,
    halfDayLeave: isLeave && row.status === 'HALF_DAY',
    noWord,
    missed,
    toCheck,
    forgotPunchOut: flags.includes(FORGOT_PUNCH_OUT_FLAG),
    outsideOffice: flags.includes(OUTSIDE_OFFICE_FLAG),
    workedMinutes: closed ? row.workedMinutes : null,
  };
}
