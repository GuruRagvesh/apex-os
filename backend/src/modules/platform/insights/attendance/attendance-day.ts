import {
  APPROVED_LEAVE_REASONS,
  FORGOT_PUNCH_OUT_FLAG,
  MISSED_STATUSES,
  NEEDS_REVIEW_STATE,
  OFF_STATUSES,
  OUTSIDE_OFFICE_FLAG,
  PRESENT_STATUSES,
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
export type DayState = 'OFF' | 'IN' | 'IN_LATE' | 'LEAVE' | 'HALF_DAY' | 'NOT_IN' | 'TO_CHECK';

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
  /** A half day (worked or half-day leave), counted on its own, never as present (console rule). */
  halfDay: boolean;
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
 * Reads one stored day with the attendance console's rules, the same rules the
 * monthly report uses (report-assembler.ts; owner decision, 24 Nov 2026), so
 * the Attendance tab, the console and the report count a month the same way:
 *  - a day under review (evaluation state NEEDS_REVIEW, or a status the system
 *    could not decide) is "to review": never present, late, absent or leave;
 *  - present: status PRESENT, LATE or LATE_EXEMPTED; no punch-in time needed;
 *  - late: a present day with a punch-in time and late minutes above 0
 *    (an exempted late arrival still arrived late);
 *  - half day: counted on its own; half a leave day when it is half-day leave;
 *  - leave: status LEAVE, or LWP granted as approved unpaid leave;
 *  - absent: status ABSENT, or LWP that is not approved leave;
 *  - an absence stored on a day the company calendar does not schedule is
 *    "to review", never absent (`calendarDayOff`; the report holds it for review).
 * Never evaluates anything: the stored status, state and minutes are the facts.
 */
export function classifyDay(row: StoredDay, context: { calendarDayOff?: boolean } = {}): DayFacts {
  const off = has(OFF_STATUSES, row.status);
  const absenceOutcome = row.status === 'ABSENT' || (row.status === 'LWP' && row.calculationReason !== 'APPROVED_UNPAID_LEAVE');
  const toCheck =
    !off &&
    (row.evaluationState === NEEDS_REVIEW_STATE || has(UNDECIDED_STATUSES, row.status) || (absenceOutcome && context.calendarDayOff === true));
  const settled = !off && !toCheck;
  const halfDay = settled && row.status === 'HALF_DAY';
  const halfDayLeave = halfDay && row.calculationReason === 'APPROVED_HALF_DAY_LEAVE';
  const fullLeave = settled && (row.status === 'LEAVE' || (row.status === 'LWP' && row.calculationReason === 'APPROVED_UNPAID_LEAVE'));
  const isLeave = fullLeave || halfDayLeave;
  const leaveDays = fullLeave ? 1 : halfDayLeave ? 0.5 : 0;
  const paidLeave = isLeave ? Math.min(row.leaveDeducted ?? 0, leaveDays) : 0;
  const unpaidLeave = isLeave ? Math.min(row.lwpDeducted ?? 0, leaveDays - paidLeave) : 0;
  const unsettledLeave = leaveDays - paidLeave - unpaidLeave;
  const present = settled && has(PRESENT_STATUSES, row.status);
  const late = present && row.punchInAt != null && (row.lateMinutes ?? 0) > 0;
  const absent = settled && (row.status === 'ABSENT' || (row.status === 'LWP' && !fullLeave));
  // Today's "Not in, no word" also shows days still under review that have no punch and no leave.
  const noWord = !off && !present && !isLeave && !halfDay && row.punchInAt == null && has(MISSED_STATUSES, row.status);
  const flags = row.exceptionFlags ?? [];
  const closed = present && row.punchInAt != null && row.punchOutAt != null;

  let state: DayState;
  if (off) state = 'OFF';
  else if (toCheck) state = 'TO_CHECK';
  else if (present) state = late ? 'IN_LATE' : 'IN';
  else if (fullLeave) state = 'LEAVE';
  else if (halfDay) state = 'HALF_DAY';
  else if (absent) state = 'NOT_IN';
  else state = 'TO_CHECK';

  return {
    state,
    expected: !off,
    in: present,
    late,
    leaveDays,
    paidLeave,
    unpaidLeave,
    unsettledLeave,
    halfDayLeave,
    halfDay,
    noWord,
    missed: absent,
    toCheck,
    forgotPunchOut: flags.includes(FORGOT_PUNCH_OUT_FLAG),
    outsideOffice: flags.includes(OUTSIDE_OFFICE_FLAG),
    workedMinutes: closed ? row.workedMinutes : null,
  };
}
