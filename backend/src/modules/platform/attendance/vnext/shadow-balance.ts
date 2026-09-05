/**
 * A virtual casual-leave balance, walked forward through a shadow run.
 *
 * THE ERROR THIS EXISTS TO PREVENT
 *
 * Evaluate three penalty days independently and each one sees the same opening
 * balance:
 *
 *     available 6 units
 *     4 May   penalty 3  ->  consumes 3
 *     10 May  penalty 3  ->  consumes 3
 *     20 May  penalty 3  ->  consumes 3
 *     candidate casual leave consumed: 9 out of 6
 *
 * Nine units out of a balance of six. Every day is individually correct and the
 * total is impossible, and because the error only ever runs in the employee's
 * favour, the candidate Finance impact looks BETTER than reality -- which is
 * the direction nobody checks.
 *
 * So the shadow run walks one employee's days in order, carrying the balance:
 *
 *     4 May   6 available -> consume 3 -> 3 remain
 *     10 May  3 available -> consume 3 -> 0 remain
 *     20 May  0 available -> consume 0 -> 3 unpaid
 *
 * NOTHING HERE TOUCHES A REAL BALANCE. It is arithmetic over a candidate that
 * exists only for the duration of the comparison.
 *
 * Pure: no Prisma, no clock.
 */

import type { Units } from './attendance-units';
import {
  accrue,
  isEntitlementKnown,
  type EmploymentCategory,
} from './leave-accrual';
import { evaluateDay, type EvaluationContext, type EvaluationResult } from './vnext-evaluator';

export interface ShadowDay {
  /** The context for this day, WITHOUT availableCasualLeaveUnits. */
  context: Omit<EvaluationContext, 'availableCasualLeaveUnits'>;
}

export interface ShadowRunInput {
  userId: string;
  joiningDate: Date | null;
  lastWorkingDate: Date | null;
  employmentCategory: EmploymentCategory | null;
  /**
   * Casual leave units ALREADY consumed through the official leave ledger this
   * financial year -- approved leave somebody actually took.
   *
   * Subtracted before any candidate penalty is simulated, because those units
   * are genuinely gone. NULL means the ledger could not be read, and the whole
   * run returns unresolved rather than inventing a balance.
   */
  officiallyConsumedUnits: Units | null;
  /** Days to evaluate. Sorted internally; callers need not pre-sort. */
  days: ShadowDay[];
}

export interface ShadowDayResult {
  businessDate: Date;
  result: EvaluationResult;
  /** Candidate balance before this day was evaluated. */
  openingUnits: Units | null;
  /** ...and after. */
  closingUnits: Units | null;
  /**
   * Set when the official ledger says more casual leave was consumed than ever
   * accrued.
   *
   * The balance is clamped at zero because a negative entitlement is not a
   * thing -- but clamping silently would present a reconciled-looking balance
   * over a ledger that does not reconcile, and the shadow run is exactly where
   * that should surface.
   */
  balanceInconsistency: boolean;
}

export interface ShadowRunResult {
  userId: string;
  days: ShadowDayResult[];
  /** Total candidate casual leave consumed across the run. */
  totalCasualLeaveUnits: Units;
  totalUnpaidUnits: Units;
  /** Set when the run could not establish a starting balance at all. */
  unresolvedReason: string | null;
}

/**
 * One employee's shadow run.
 *
 * ACCRUAL IS RECOMPUTED PER DAY, not once for the run. Casual leave becomes
 * available month by month, so a penalty on 3 April cannot spend the unit that
 * accrues on 1 May. Computing the balance once from the end of the period would
 * hand every early-month penalty the whole year's entitlement.
 *
 * The candidate balance is therefore the smaller of two things: what has
 * accrued by that date, and what is left after everything already spent --
 * officially, and by earlier days in this same run.
 */
export function runShadow(input: ShadowRunInput): ShadowRunResult {
  const days = [...input.days].sort(
    (a, b) => a.context.businessDate.getTime() - b.context.businessDate.getTime(),
  );

  if (input.officiallyConsumedUnits === null) {
    // The ledger could not be read. Every candidate settlement would be a
    // guess, so none is offered.
    return {
      userId: input.userId,
      days: days.map((d) => ({
        businessDate: d.context.businessDate,
        result: evaluateDay({ ...d.context, availableCasualLeaveUnits: null }),
        openingUnits: null,
        closingUnits: null,
        balanceInconsistency: false,
      })),
      totalCasualLeaveUnits: 0,
      totalUnpaidUnits: 0,
      unresolvedReason: 'OFFICIAL_LEAVE_CONSUMPTION_UNKNOWN',
    };
  }

  if (!input.employmentCategory) {
    return {
      userId: input.userId,
      days: days.map((d) => ({
        businessDate: d.context.businessDate,
        result: evaluateDay({ ...d.context, availableCasualLeaveUnits: null }),
        openingUnits: null,
        closingUnits: null,
        balanceInconsistency: false,
      })),
      totalCasualLeaveUnits: 0,
      totalUnpaidUnits: 0,
      unresolvedReason: 'EMPLOYMENT_CATEGORY_UNRESOLVED',
    };
  }

  // Everything spent so far this year: the official ledger, plus what earlier
  // days in this run have already consumed.
  let spentUnits: Units = input.officiallyConsumedUnits;
  let totalCasualLeaveUnits = 0;
  let totalUnpaidUnits = 0;
  const out: ShadowDayResult[] = [];

  for (const day of days) {
    const accrual = accrue({
      joiningDate: input.joiningDate,
      lastWorkingDate: input.lastWorkingDate,
      category: input.employmentCategory,
      asOf: day.context.businessDate,
    });

    // An entitlement nobody can determine cannot be spent. Passing null makes
    // the evaluator refuse to settle rather than treating it as an empty
    // balance, which would silently convert the whole penalty to unpaid.
    const uncapped = accrual.casualLeaveUnits - spentUnits;
    const inconsistent = isEntitlementKnown(accrual) && uncapped < 0;
    // Clamped by construction. A negative entitlement is not a balance, and
    // handing one to settle() would throw on assertUnits -- but the clamp is
    // reported rather than hidden, because reaching it means official
    // consumption exceeded anything that ever accrued.
    const opening: Units | null = isEntitlementKnown(accrual) ? Math.max(0, uncapped) : null;

    const result = evaluateDay({ ...day.context, availableCasualLeaveUnits: opening });
    if (inconsistent) result.reasonCodes.push('LEAVE_BALANCE_INCONSISTENCY');

    // Only a RESOLVED day spends anything. An unresolved or deferred day leaves
    // the balance exactly where it was -- a day awaiting a human decision must
    // not quietly consume somebody's leave in the meantime.
    const consumed = result.resolution === 'RESOLVED' ? result.casualLeaveUnitsToConsume : 0;
    const unpaid = result.resolution === 'RESOLVED' ? result.unpaidUnits : 0;

    spentUnits += consumed;
    totalCasualLeaveUnits += consumed;
    totalUnpaidUnits += unpaid;

    out.push({
      businessDate: day.context.businessDate,
      result,
      openingUnits: opening,
      closingUnits: opening === null ? null : opening - consumed,
      balanceInconsistency: inconsistent,
    });
  }

  return {
    userId: input.userId,
    days: out,
    totalCasualLeaveUnits,
    totalUnpaidUnits,
    unresolvedReason: null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Comparison
// ─────────────────────────────────────────────────────────────────────────────

/**
 * How a candidate answer differs from the official one.
 *
 * DETERMINISTIC, AND DELIBERATELY CONSERVATIVE ABOUT BLAME. Old and new
 * disagreeing does not make the old one a bug: most disagreements are the new
 * policy doing exactly what management asked for. LEGACY_BEHAVIOUR_DIFFERENCE
 * is reserved for a disagreement traceable to a KNOWN old behaviour, named
 * explicitly by the caller -- never inferred from the mere fact of a
 * difference.
 */
export type DifferenceClass =
  | 'SAME'
  | 'POLICY_DIFFERENCE'
  | 'MASTER_DATA_UNRESOLVED'
  | 'EVIDENCE_CONFLICT'
  | 'AUTHORITATIVE_CORRECTION_DIFFERENCE'
  | 'LEGACY_BEHAVIOUR_DIFFERENCE'
  | 'ERROR';

export interface OfficialSnapshot {
  status: string | null;
  casualLeaveUnits: Units | null;
  unpaidUnits: Units | null;
  penaltyUnits: Units | null;
}

export interface KnownLegacyBehaviour {
  /** e.g. 'LATE_EXEMPTION_SUPPRESSED_LATENESS'. Supplied by the caller. */
  code: string;
  /** True when this specific day matches that known behaviour. */
  matches: boolean;
}

export function classifyDifference(
  official: OfficialSnapshot,
  candidate: EvaluationResult,
  knownLegacy: KnownLegacyBehaviour[] = [],
): { differenceClass: DifferenceClass; reasonCodes: string[] } {
  if (candidate.resolution === 'CONFLICT') {
    return {
      differenceClass: 'EVIDENCE_CONFLICT',
      reasonCodes: candidate.reasonCodes,
    };
  }

  if (candidate.resolution === 'UNRESOLVED') {
    return {
      differenceClass: 'MASTER_DATA_UNRESOLVED',
      reasonCodes: candidate.reasonCodes,
    };
  }

  // STATUS ALONE IS NOT SAMENESS. Official LATE with nothing deducted and
  // candidate LATE with half a day deducted carry the same label and different
  // money, and catching precisely that is why the comparison exists at all.
  const same =
    official.status === candidate.status &&
    (official.penaltyUnits ?? 0) === candidate.cappedPenaltyUnits &&
    (official.casualLeaveUnits ?? 0) === candidate.casualLeaveUnitsToConsume &&
    (official.unpaidUnits ?? 0) === candidate.unpaidUnits;

  if (same) return { differenceClass: 'SAME', reasonCodes: [] };

  const matched = knownLegacy.filter((k) => k.matches).map((k) => k.code);
  if (matched.length > 0) {
    return {
      differenceClass: 'LEGACY_BEHAVIOUR_DIFFERENCE',
      reasonCodes: [...matched, ...candidate.reasonCodes],
    };
  }

  if (candidate.reasonCodes.includes('AUTHORITATIVE_CORRECTION_APPLIED')) {
    return {
      differenceClass: 'AUTHORITATIVE_CORRECTION_DIFFERENCE',
      reasonCodes: candidate.reasonCodes,
    };
  }

  return { differenceClass: 'POLICY_DIFFERENCE', reasonCodes: candidate.reasonCodes };
}
