import type { DailyAttendanceStatus, HalfDaySession, LeaveType } from '@prisma/client';
import type { CutLine } from '../rules/attendance-rules';

/**
 * Daily attendance evaluation contract (AE-1).
 *
 * The evaluator turns resolved context, approved leave and immutable punch
 * evidence into the ONE official answer to "what is my attendance for this
 * date?". Two ideas run through the whole file and are worth stating once:
 *
 *  1. Classification and trust are separate. `status` says what happened;
 *     `evaluationState` says whether a human still needs to look. A full day
 *     worked from the wrong location is PRESENT with an exception, not absent.
 *
 *  2. Nothing payroll-affecting is ever manufactured. Where policy has not
 *     decided, the result is NEEDS_REVIEW — never ABSENT, LWP, HALF_DAY or a
 *     leave deduction.
 */

/** Bumped whenever the evaluation rules change, so old rows stay explainable. */
export const EVALUATOR_VERSION = 3;

export type LeaveDayKind =
  | 'NONE'
  | 'PAID'
  | 'UNPAID'
  | 'HALF_DAY_PAID'
  | 'HALF_DAY_UNPAID'
  /**
   * LH-2: approved, but funded partly paid and partly unpaid. The model records
   * totals for the whole request, not which individual dates were unpaid, so a
   * per-date paid/unpaid answer cannot be proven here.
   */
  | 'PARTIALLY_FUNDED'
  /** More than one approved leave covers the date. A human must settle it. */
  | 'AMBIGUOUS'
  /**
   * Phase 3: a same-day Emergency Leave still awaiting TL/Manager review. The
   * day is protected as leave (never absent), deducts nothing yet, and stays
   * in review until the request is decided.
   */
  | 'PROVISIONAL_EMERGENCY'
  /** Phase 3: approved while leave setup was pending; funding not settled yet. */
  | 'SETTLEMENT_PENDING';

export interface LeaveDayFacts {
  hasApprovedLeave: boolean;
  kind: LeaveDayKind;
  leaveRequestId: string | null;
  leaveType?: LeaveType;
  halfDaySession?: HalfDaySession | null;
  halfDayType?: string | null;
}

/**
 * Factual exceptions attached to a result.
 *
 * These are observations, not verdicts. Each one explains why a day may need
 * review; none of them decides pay.
 */
export type AttendanceExceptionFlag =
  // Evidence gaps
  | 'MISSING_PUNCH'
  | 'MISSING_PUNCH_OUT'
  | 'NO_ATTENDANCE_EVIDENCE'
  | 'WORKDAY_STILL_OPEN'
  // Location and photo (PE-2 / PE-3)
  | 'LOCATION_OUTSIDE_GEOFENCE'
  | 'LOCATION_LOW_ACCURACY'
  | 'LOCATION_UNAVAILABLE'
  | 'PHOTO_MISSING'
  // A correction somebody approved, carrying no record of WHEN it was
  // approved. It cannot be ordered against other decisions, so it is not
  // allowed to govern the day -- and this flag exists so that exclusion is
  // visible rather than silent. No current code path can produce one; the
  // column is nullable and a backfill or manual edit could.
  | 'APPROVED_CORRECTION_WITHOUT_DECISION_TIME'
  // Policy questions management has not answered yet
  | 'LATE_BEYOND_PUNCH_WINDOW'
  // Three distinct duration questions. Collapsing them into one was the bug:
  // an ordinary lunch break made effective work look like a short day.
  | 'INSUFFICIENT_PRESENCE_SPAN'
  | 'BREAK_EXCEEDS_ALLOWANCE'
  | 'INSUFFICIENT_EFFECTIVE_WORK'
  // Data problems
  | 'AMBIGUOUS_APPROVED_LEAVE'
  | 'LEAVE_ON_NON_WORKING_DAY'
  | 'PARTIALLY_FUNDED_LEAVE'
  | 'HALF_DAY_SESSION_UNRESOLVED'
  | 'HALF_DAY_PUNCH_IN_OUTSIDE_WINDOW'
  | 'HALF_DAY_INSUFFICIENT_PRESENCE'
  | 'HALF_DAY_EARLY_PUNCH_OUT'
  // AR-1. Informational, NOT a reason to review: an approved correction is a
  // decision that has already been made, not an open question.
  | 'CORRECTED_BY_REGULARIZATION'
  // HR set this day in the registers and excused the late arrival or short hours.
  | 'EXCUSED_BY_HR'
  // Phase 3
  | 'EMERGENCY_LEAVE_PROVISIONAL'
  | 'UNREPORTED_ABSENCE_3_DAYS'
  | 'LEAVE_SETTLEMENT_PENDING';


/**
 * Flags that explain a result without demanding a human look at it again.
 *
 * Everything else in AttendanceExceptionFlag routes the day to NEEDS_REVIEW, so
 * this list is what stops an approved correction from re-opening the very day
 * it just settled.
 */
export const NON_REVIEW_FLAGS: AttendanceExceptionFlag[] = [
  'CORRECTED_BY_REGULARIZATION',
  'EXCUSED_BY_HR',
  // No punch on a working day is a decided ABSENT (or the three-day LWP), not
  // an open question; a correction can still change it.
  'NO_ATTENDANCE_EVIDENCE',
  'UNREPORTED_ABSENCE_3_DAYS',
  // A punch outside the office area counts normally. The location is stored
  // and printed in the daily export for HR to see.
  'LOCATION_OUTSIDE_GEOFENCE',
  'LOCATION_LOW_ACCURACY',
  'LOCATION_UNAVAILABLE',
];

/** Machine-readable summary of how the status was reached. */
export type AttendanceCalculationReason =
  | 'COMPANY_CLOSURE'
  | 'HOLIDAY'
  | 'WEEKLY_OFF'
  | 'WORKED_ON_HOLIDAY'
  | 'WORKED_ON_WEEKLY_OFF'
  | 'SPECIAL_WORKING_DAY_WORKED'
  | 'APPROVED_PAID_LEAVE'
  | 'APPROVED_UNPAID_LEAVE'
  | 'APPROVED_HALF_DAY_LEAVE'
  | 'APPROVED_PARTIALLY_FUNDED_LEAVE'
  | 'COMPLETE_WORKDAY'
  | 'WORKDAY_IN_PROGRESS'
  | 'NO_EVIDENCE_ON_WORKING_DAY'
  | 'INCOMPLETE_PUNCH_PAIR'
  | 'POLICY_DECISION_DEFERRED'
  | 'REFINED_FULL_DAY'
  | 'REFINED_HALF_DAY'
  | 'REFINED_SHORT_DAY'
  | 'CORRECTED_WORKDAY'
  | 'AMBIGUOUS_LEAVE'
  // Phase 3
  | 'PROVISIONAL_EMERGENCY_LEAVE'
  | 'UNREPORTED_ABSENCE_LWP'
  | 'APPROVED_LEAVE_SETTLEMENT_PENDING'
  // Stored by the historical recovery import; the evaluator itself never produces it.
  | 'HISTORICAL_RECOVERY_IMPORT'
  // Non-classifications: attendance simply does not apply.
  | 'NOT_APPLICABLE_EXEMPT'
  | 'NOT_APPLICABLE_NOT_EMPLOYED'
  | 'CONTEXT_BLOCKED';

export type EvaluationState = 'CALCULATED' | 'NEEDS_REVIEW' | 'FINALIZED';

/** Provenance: everything needed to re-explain this result years from now. */
export interface EvaluationProvenance {
  resolverVersion: number;
  evaluatorVersion: number;
  employeeProfileId: string | null;
  attendancePolicyId: string | null;
  attendancePolicyVersion: number | null;
  shiftPolicyId: string | null;
  shiftPolicyVersion: number | null;
  holidayCalendarId: string | null;
  weeklyOffPolicyId: string | null;
  holidayId: string | null;
  businessDayOverrideId: string | null;
  leaveRequestId: string | null;
  punchInEvidenceId: string | null;
  punchOutEvidenceId: string | null;
  workSessionIds: string[];
}

/** What the attendance and leave rules made of a day. */
export interface DayRuleResult {
  units: number;
  /** May be taken from leave; false goes straight to salary. */
  leaveEligible: boolean;
  detail: CutLine[];
  ruleVersionId: string;
  decidedBy: 'CORRECTION' | 'IMPORT' | 'LEAVE' | 'LIVE' | 'AUTO';
  leaveType: LeaveType | null;
  halfDaySession: HalfDaySession | null;
}

/**
 * The evaluator's answer.
 *
 * `official: false` means attendance does not apply to this person on this date
 * (exempt, not employed) or the foundation could not resolve the day at all.
 * Nothing is written and nothing is classified in that case — a configuration
 * gap must never silently become an attendance outcome.
 */
export interface DailyAttendanceResult {
  employeeId: string;
  businessDate: string;

  official: boolean;
  status: DailyAttendanceStatus | null;
  evaluationState: EvaluationState;
  calculationReason: AttendanceCalculationReason;
  exceptionFlags: AttendanceExceptionFlag[];

  punchInAt: Date | null;
  punchOutAt: Date | null;
  workedMinutes: number;
  breakMinutes: number;
  lateMinutes: number;

  /**
   * Attendance presence: punch out minus punch in, and nothing else.
   *
   * NULL MEANS "CANNOT BE MEASURED" — not zero, and not "insufficient". A day
   * with an incomplete punch pair has no presence figure, and reporting 0 would
   * assert a shortfall the evidence cannot support.
   *
   * Exposed so consumers stop re-deriving it. The frontend currently computes
   * this from punch times against a hardcoded 540, which is a second authority
   * for a payroll-facing number.
   */
  presenceMinutes: number | null;

  /**
   * The required PRESENCE SPAN this day was judged against.
   *
   * Resolved from shift, then policy, then the system fallback, and recorded so
   * a settled day can say which bar applied to it rather than re-asking today's
   * policy.
   *
   * IT IS A SPAN REQUIREMENT, NOT AN EFFECTIVE-WORK REQUIREMENT. It is compared
   * against `presenceMinutes` only. The separate effective-work floor is
   * `AttendancePolicy.minimumEffectiveWorkMinutes`, which is nullable and
   * usually unset. Comparing this value against `workedMinutes` would fail
   * everyone who takes a normal lunch — see the note at the comparison site in
   * the evaluator.
   *
   * NULL where no presence requirement applies (holiday, weekly off, full-day
   * leave) or where it genuinely could not be resolved. It is never defaulted
   * for display convenience.
   */
  requiredMinutes: number | null;

  /**
   * Leave consumed by this result. AE-1 never writes a balance; these are
   * recorded so a later payroll wave has an auditable number to work from.
   */
  leaveDeducted: number;
  lwpDeducted: number;

  /**
   * The day's cut under the attendance and leave rules, in 1/3600 of a day.
   * Absent when no rule version governs the date. leaveDeducted / lwpDeducted
   * above are then provisional: the leave ledger decides how the cut is paid.
   */
  cut?: DayRuleResult;

  requiresReview: boolean;
  /**
   * Why the foundation could not explain this day, when it could not.
   * Empty for every official result; populated only when official is false and
   * the reason is CONTEXT_BLOCKED, so an operator can see what to configure.
   */
  blockingReasons: string[];
  provenance: EvaluationProvenance;
  /** Digest of the source facts, used to make re-evaluation idempotent. */
  sourceFingerprint: string;
  evaluatedAt: Date;
}
