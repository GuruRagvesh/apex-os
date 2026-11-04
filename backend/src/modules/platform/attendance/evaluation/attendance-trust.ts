/**
 * How far an attendance figure can be trusted (P1-6).
 *
 * Per day:
 *   FINALIZED      evaluationState FINALIZED: settled, locked.
 *   PROVISIONAL    evaluationState CALCULATED: the evaluator's current answer,
 *                  which can still change on re-evaluation or correction.
 *   NEEDS_REVIEW   evaluationState NEEDS_REVIEW: unresolved, not an outcome.
 *   NOT_EVALUATED  no stored result: unknown, never an absence and never 0.
 *
 * Per summary: UNRESOLVED if any day needs review or was not evaluated;
 * otherwise PROVISIONAL if any day is still calculated, or if how many days
 * were expected is unknown; otherwise FINAL. UNAVAILABLE when there is
 * nothing to summarise at all.
 *
 * This labels figures only. It changes no attendance outcome and computes no
 * percentage (the official attendance percentage awaits BD-01).
 */

export type AttendanceDayTrust = 'FINALIZED' | 'PROVISIONAL' | 'NEEDS_REVIEW' | 'NOT_EVALUATED';
export type AttendanceTrustState = 'FINAL' | 'PROVISIONAL' | 'UNRESOLVED' | 'UNAVAILABLE';

export interface AttendanceTrust {
  finalized: number;
  provisional: number;
  needsReview: number;
  /** Expected days with no stored result; null when the expectation is unknown. */
  notEvaluated: number | null;
  state: AttendanceTrustState;
}

export function attendanceDayTrust(evaluationState: string | null | undefined): AttendanceDayTrust {
  if (evaluationState === 'FINALIZED') return 'FINALIZED';
  if (evaluationState === 'CALCULATED') return 'PROVISIONAL';
  if (evaluationState === 'NEEDS_REVIEW') return 'NEEDS_REVIEW';
  return 'NOT_EVALUATED';
}

export function summarizeAttendanceTrust(
  rows: Array<{ evaluationState: string | null | undefined }>,
  notEvaluated: number | null,
): AttendanceTrust {
  let finalized = 0;
  let provisional = 0;
  let needsReview = 0;
  for (const row of rows) {
    const trust = attendanceDayTrust(row.evaluationState);
    if (trust === 'FINALIZED') finalized += 1;
    else if (trust === 'PROVISIONAL') provisional += 1;
    else if (trust === 'NEEDS_REVIEW') needsReview += 1;
  }
  const state: AttendanceTrustState =
    rows.length === 0 && !notEvaluated ? 'UNAVAILABLE'
      : needsReview > 0 || (notEvaluated ?? 0) > 0 ? 'UNRESOLVED'
        : provisional > 0 || notEvaluated === null ? 'PROVISIONAL'
          : 'FINAL';
  return { finalized, provisional, needsReview, notEvaluated, state };
}
