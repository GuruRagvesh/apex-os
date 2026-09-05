/**
 * The VNext evaluator — what happened on one employee-day, and what it costs.
 *
 * NON-AUTHORITATIVE. Nothing here writes. It returns a candidate answer that
 * the shadow orchestrator compares against the official record; making it
 * authoritative is a separate, deliberate act behind a flag that is off.
 *
 * CONTEXT BEFORE CONSEQUENCE
 *
 * The single most dangerous thing this code could do is turn an absent punch
 * into a salary deduction. A missing punch, a public holiday, an approved
 * leave, a weekly off and somebody who had not joined yet all look identical at
 * the arithmetic layer -- they are all "no arrival". So the arithmetic is never
 * consulted until the context rules below have had their say, in order.
 *
 * The precedence is DATA, not nested conditionals. A reader can see the whole
 * order in one list, and a test can assert the order itself rather than
 * inferring it from which branch happened to run.
 *
 * Pure: no Prisma, no clock, no Nest. Everything is a function of the context
 * handed in, which is what makes a payroll input checkable.
 */

import {
  classifyArrival,
  computeConsequence,
  expectedCompletionMinutes,
  hasPresenceShortfall,
  maySettle,
  minutesOfDay,
  presenceMinutes,
  settle,
  type ArrivalClass,
  type ArrivalPolicy,
  type PenaltyPolicy,
  type Units,
} from './attendance-units';
import { employmentEligibility, type EmploymentCategory } from './leave-accrual';

// ─────────────────────────────────────────────────────────────────────────────
// Policy
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Every business value the evaluator needs, resolved for ONE business date.
 *
 * NOTHING IS DEFAULTED HERE. A missing value produces UNRESOLVED_CONFIGURATION
 * rather than a sensible-looking fallback, because a fallback is this system
 * inventing a policy nobody approved and then charging somebody for it. The
 * defaults live in the settings layer where HR can see and change them.
 */
/**
 * Half-day windows, from the EXISTING LeavePolicy. Not a second policy system.
 *
 * FIRST_HALF AND SECOND_HALF NAME THE HALF THAT IS *WORKED*, not the half taken
 * as leave. That reads backwards for a leave request, and it is nonetheless the
 * shipped, tested meaning -- daily-attendance-evaluator.spec.ts pins a
 * FIRST_HALF day to a 09:30-10:30 arrival with four hours of presence.
 * Reinterpreting it would silently invert every half-day already recorded.
 *
 * THE TWO HALVES ARE SPECIFIED IN DIFFERENT UNITS, and that asymmetry is
 * preserved rather than corrected: the first half requires a DURATION, the
 * second a minimum OUT TIME. So an employee arriving 14:00 owes 4h30 while one
 * arriving 14:30 owes 4h00. Inventing a secondHalfRequiredPresenceMinutes to
 * make it symmetrical would be changing business behaviour under cover of
 * tidying it up.
 */
export interface HalfDayPolicy {
  firstHalfInEarliest: string;
  firstHalfInLatest: string;
  firstHalfRequiredPresenceMinutes: number;
  secondHalfInEarliest: string;
  secondHalfInLatest: string;
  /** An absolute time, deliberately -- not a duration. See above. */
  secondHalfOutTime: string;
}

export interface ResolvedPolicy extends ArrivalPolicy, PenaltyPolicy {
  requiredPresenceMinutes: number;
  /** Absent until a half-day arises; validated only when one does. */
  halfDay?: HalfDayPolicy | null;
  /** Provenance, carried into the shadow row so a comparison is explainable. */
  policyKey: string;
  policyVersion: number;
}

export type ConfigurationProblem =
  | 'POLICY_MISSING'
  | 'ARRIVAL_LADDER_INCOMPLETE'
  | 'ARRIVAL_LADDER_OUT_OF_ORDER'
  | 'PENALTY_UNITS_MISSING'
  | 'REQUIRED_PRESENCE_MISSING';

/**
 * Is this policy usable at all?
 *
 * Runs BEFORE any classification. The database CHECK proves ordering within
 * attendance_policies, but the required-presence minutes may arrive from
 * ShiftPolicy, so ordering across the two models can only be validated once
 * they are resolved together -- here.
 *
 * A policy that fails this is a configuration error, never a reason to classify
 * somebody's attendance under a guess.
 */
export function validatePolicy(policy: ResolvedPolicy | null): ConfigurationProblem[] {
  if (!policy) return ['POLICY_MISSING'];
  const problems: ConfigurationProblem[] = [];

  const start = minutesOfDay(policy.officialStart);
  const flexi = minutesOfDay(policy.flexiUntil);
  const late = minutesOfDay(policy.lateUntil);
  const half = minutesOfDay(policy.halfDayUntil);

  if (start === null || flexi === null || late === null || half === null) {
    problems.push('ARRIVAL_LADDER_INCOMPLETE');
  } else if (!(start <= flexi && flexi < late && late < half)) {
    // official start <= flexi < late < half-day. There is deliberately no
    // "full day cutoff": everything after the half-day cutoff IS a full day,
    // so a fifth threshold would have nothing to mean.
    problems.push('ARRIVAL_LADDER_OUT_OF_ORDER');
  }

  for (const field of [
    'lateLoginPenaltyUnits',
    'halfDayArrivalPenaltyUnits',
    'presenceShortfallPenaltyUnits',
    'fullDayPenaltyUnits',
    'dailyMaximumPenaltyUnits',
  ] as const) {
    if (typeof policy[field] !== 'number' || !Number.isInteger(policy[field])) {
      problems.push('PENALTY_UNITS_MISSING');
      break;
    }
  }

  if (
    typeof policy.requiredPresenceMinutes !== 'number' ||
    policy.requiredPresenceMinutes <= 0
  ) {
    problems.push('REQUIRED_PRESENCE_MISSING');
  }

  return problems;
}

// ─────────────────────────────────────────────────────────────────────────────
// Context
// ─────────────────────────────────────────────────────────────────────────────

export type LeaveKind =
  | 'FULL_DAY_PAID'
  | 'FULL_DAY_UNPAID'
  | 'HALF_DAY_PAID'
  | 'HALF_DAY_UNPAID';

export interface EvaluationContext {
  userId: string;
  businessDate: Date;

  // Employment
  joiningDate: Date | null;
  lastWorkingDate: Date | null;
  employmentCategory: EmploymentCategory | null;

  // Calendar
  isHoliday: boolean;
  isWeeklyOff: boolean;

  // Leave, already approved through its own workflow
  approvedLeave: LeaveKind | null;
  /** Which half is WORKED. See HalfDayPolicy -- the naming is inverted. */
  halfDaySession: 'FIRST_HALF' | 'SECOND_HALF' | null;

  /** An HR-approved correction outranks raw evidence. */
  authoritativeCorrection: {
    punchInMinutes: number | null;
    punchOutMinutes: number | null;
  } | null;

  // Effective evidence, in minutes since company midnight
  punchInMinutes: number | null;
  punchOutMinutes: number | null;
  /** Two sources disagree in a way nothing can settle automatically. */
  evidenceConflict: boolean;

  policy: ResolvedPolicy | null;

  /**
   * Casual leave accrued AND still unspent as of this date, in units.
   *
   * NULL means the balance could not be determined -- missing master data, an
   * unruled employment category, or an ambiguous leave ledger. Null is not
   * zero: zero settles as unpaid, null refuses to settle at all.
   */
  availableCasualLeaveUnits: Units | null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Result
// ─────────────────────────────────────────────────────────────────────────────

export type EvaluationResolution =
  /** A confident answer that may be compared and eventually settled. */
  | 'RESOLVED'
  /** Something is missing. A human must supply it. */
  | 'UNRESOLVED'
  /** Legitimately nothing to charge: holiday, leave, not employed. */
  | 'DEFERRED'
  /** The evidence disagrees with itself. A human must decide. */
  | 'CONFLICT';

export interface EvaluationResult {
  resolution: EvaluationResolution;
  /** The classification a person would recognise. */
  status: string;
  arrivalClassification: ArrivalClass | null;
  presenceMinutes: number | null;
  presenceShortfall: boolean;
  expectedCompletionMinutes: number | null;

  arrivalPenaltyUnits: Units;
  shortfallPenaltyUnits: Units;
  rawPenaltyUnits: Units;
  cappedPenaltyUnits: Units;

  casualLeaveUnitsToConsume: Units;
  unpaidUnits: Units;

  /** Why. Every branch contributes at least one code. */
  reasonCodes: string[];
  policyKey: string | null;
  policyVersion: number | null;
}

/** Nothing owed, and nothing unresolved. The shape every early return uses. */
function nothingOwed(
  resolution: EvaluationResolution,
  status: string,
  reasonCodes: string[],
  policy: ResolvedPolicy | null,
): EvaluationResult {
  return {
    resolution,
    status,
    arrivalClassification: null,
    presenceMinutes: null,
    presenceShortfall: false,
    expectedCompletionMinutes: null,
    arrivalPenaltyUnits: 0,
    shortfallPenaltyUnits: 0,
    rawPenaltyUnits: 0,
    cappedPenaltyUnits: 0,
    casualLeaveUnitsToConsume: 0,
    unpaidUnits: 0,
    reasonCodes,
    policyKey: policy?.policyKey ?? null,
    policyVersion: policy?.policyVersion ?? null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// The precedence
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A step in the precedence. Most decide; one transforms.
 *
 * AUTHORITATIVE_CORRECTION is a transform, and it is IN THIS LIST rather than
 * buried inside an evidence helper. Its position is the whole point: everything
 * after it sees corrected evidence, which is what "a correction outranks raw
 * evidence" actually means. Hiding it downstream would make that precedence a
 * property of call order rather than a stated rule.
 */
export interface ContextRule {
  code: string;
  /** Returns a verdict, or null to hand on to the next rule. */
  decide?(ctx: EvaluationContext): EvaluationResult | null;
  /** Replaces the context for every later rule. Never returns a verdict. */
  transform?(ctx: EvaluationContext): EvaluationContext;
}

/**
 * The order in which an employee-day is reasoned about.
 *
 * ORDER IS THE WHOLE POINT, so it is a list rather than a nest of conditionals.
 * Configuration is checked before anything -- classifying under a policy we
 * cannot read is guessing. Employment comes next, because somebody who had not
 * joined has no attendance to classify, holiday or not. Calendar precedes
 * leave, so nobody spends a leave day on a public holiday. Leave precedes
 * evidence, because an approved absence explains a missing punch. A conflict in
 * the evidence stops everything, because a number nobody can defend is worse
 * than no number.
 */
export const CONTEXT_RULES: ContextRule[] = [
  {
    code: 'CONFIGURATION',
    decide: (ctx) => {
      const problems = validatePolicy(ctx.policy);
      if (problems.length === 0) return null;
      return nothingOwed(
        'UNRESOLVED',
        'UNRESOLVED_CONFIGURATION',
        ['UNRESOLVED_CONFIGURATION', ...problems],
        ctx.policy,
      );
    },
  },
  {
    code: 'EMPLOYMENT',
    decide: (ctx) => {
      const verdict = employmentEligibility(
        ctx.businessDate,
        ctx.joiningDate,
        ctx.lastWorkingDate,
      );
      if (verdict === 'UNKNOWN_JOINING_DATE') {
        return nothingOwed(
          'UNRESOLVED',
          'UNRESOLVED_MASTER_DATA',
          ['UNRESOLVED_MASTER_DATA', 'MISSING_JOINING_DATE'],
          ctx.policy,
        );
      }
      if (verdict === 'BEFORE_JOINING' || verdict === 'AFTER_LEAVING') {
        // NOT_EMPLOYED, never ABSENT. Marking somebody absent for a day they
        // were not employed is the defect the Stage 2 audit went looking for.
        return nothingOwed('DEFERRED', 'NOT_EMPLOYED', ['NOT_EMPLOYED', verdict], ctx.policy);
      }
      return null;
    },
  },
  {
    code: 'CALENDAR',
    decide: (ctx) => {
      if (ctx.isHoliday) {
        return nothingOwed('DEFERRED', 'HOLIDAY', ['HOLIDAY'], ctx.policy);
      }
      if (ctx.isWeeklyOff) {
        return nothingOwed('DEFERRED', 'WEEKLY_OFF', ['WEEKLY_OFF'], ctx.policy);
      }
      return null;
    },
  },
  {
    code: 'FULL_DAY_LEAVE',
    decide: (ctx) => {
      if (ctx.approvedLeave === 'FULL_DAY_PAID') {
        return nothingOwed('DEFERRED', 'LEAVE', ['APPROVED_FULL_DAY_LEAVE'], ctx.policy);
      }
      if (ctx.approvedLeave === 'FULL_DAY_UNPAID') {
        return nothingOwed('DEFERRED', 'LWP', ['APPROVED_FULL_DAY_UNPAID'], ctx.policy);
      }
      return null;
    },
  },
  {
    code: 'HALF_DAY_LEAVE',
    decide: (ctx) => {
      if (ctx.approvedLeave !== 'HALF_DAY_PAID' && ctx.approvedLeave !== 'HALF_DAY_UNPAID') {
        return null;
      }
      return evaluateHalfDay(ctx);
    },
  },
  {
    // A TRANSFORM, not a verdict, and explicitly positioned. Everything after
    // this point sees corrected evidence -- which is what it means to say an
    // approved correction outranks the raw punches.
    code: 'AUTHORITATIVE_CORRECTION',
    transform: (ctx) => {
      const correction = ctx.authoritativeCorrection;
      if (!correction) return ctx;
      const complete =
        correction.punchInMinutes !== null && correction.punchOutMinutes !== null;
      return {
        ...ctx,
        punchInMinutes: correction.punchInMinutes,
        punchOutMinutes: correction.punchOutMinutes,
        // HR has adjudicated. A complete correction settles a disagreement the
        // raw sources could not, so the conflict no longer stands.
        evidenceConflict: complete ? false : ctx.evidenceConflict,
      };
    },
  },
  {
    code: 'EVIDENCE_CONFLICT',
    decide: (ctx) => {
      if (!ctx.evidenceConflict) return null;
      return nothingOwed('CONFLICT', 'NEEDS_REVIEW', ['EVIDENCE_CONFLICT'], ctx.policy);
    },
  },
  {
    code: 'MISSING_EVIDENCE',
    decide: (ctx) => {
      // Reads ctx directly: AUTHORITATIVE_CORRECTION ran earlier in the list
      // and has already substituted the punches, so a correction that supplies
      // a missing punch is simply not missing by the time we get here.
      const punchIn = ctx.punchInMinutes;
      const punchOut = ctx.punchOutMinutes;
      if (punchIn !== null && punchOut !== null) return null;

      // NO PUNCH IS NOT A NO-SHOW. On an ordinary working day with no approved
      // absence, an absent punch may be a genuine absence or an evidence
      // failure, and this system cannot currently tell them apart with enough
      // confidence to deduct pay. A human decides.
      const codes = ['MISSING_PUNCH'];
      if (punchIn === null) codes.push('MISSING_PUNCH_IN');
      if (punchOut === null) codes.push('MISSING_PUNCH_OUT');
      return nothingOwed('UNRESOLVED', 'MISSING_PUNCH', codes, ctx.policy);
    },
  },
];

/**
 * An approved half-day, judged only on the half the employee was expected to
 * work.
 *
 * THE APPROVED HALF IS NOT CHARGED. It is an authorised absence that already
 * went through its own approval; passing the day through the full-day arrival
 * ladder would charge somebody for arriving at two o'clock on a day they were
 * approved to arrive at two o'clock, and then charge them again for the
 * shortfall the approval created.
 *
 * A worked half that falls short is NOT automatically deducted either.
 * Management has defined penalties for late arrival, shortfall, half-day
 * arrival and full-day absence -- but not for "had an approved half day, then
 * failed the half they were supposed to work". Inventing one would be this
 * system writing policy, so it goes to HR instead.
 */
export function evaluateHalfDay(ctx: EvaluationContext): EvaluationResult {
  const base = ['APPROVED_HALF_DAY_LEAVE'];
  const policy = ctx.policy as ResolvedPolicy;

  if (!ctx.halfDaySession) {
    return nothingOwed('UNRESOLVED', 'HALF_DAY', [...base, 'HALF_DAY_SESSION_UNRESOLVED'], policy);
  }
  const half = policy.halfDay;
  if (!half) {
    return nothingOwed('UNRESOLVED', 'HALF_DAY', [...base, 'HALF_DAY_POLICY_MISSING'], policy);
  }

  const correction = ctx.authoritativeCorrection;
  const punchIn = correction ? correction.punchInMinutes : ctx.punchInMinutes;
  const punchOut = correction ? correction.punchOutMinutes : ctx.punchOutMinutes;
  const codes = correction ? [...base, 'AUTHORITATIVE_CORRECTION_APPLIED'] : [...base];

  if (punchIn === null || punchOut === null) {
    return nothingOwed('UNRESOLVED', 'HALF_DAY', [...codes, 'MISSING_PUNCH'], policy);
  }

  const worksFirstHalf = ctx.halfDaySession === 'FIRST_HALF';
  const earliest = minutesOfDay(
    worksFirstHalf ? half.firstHalfInEarliest : half.secondHalfInEarliest,
  );
  const latest = minutesOfDay(
    worksFirstHalf ? half.firstHalfInLatest : half.secondHalfInLatest,
  );
  if (earliest === null || latest === null) {
    return nothingOwed('UNRESOLVED', 'HALF_DAY', [...codes, 'HALF_DAY_POLICY_MISSING'], policy);
  }

  const problems: string[] = [];
  if (punchIn < earliest || punchIn > latest) {
    problems.push('HALF_DAY_PUNCH_IN_OUTSIDE_WINDOW');
  }

  const presence = presenceMinutes(punchIn, punchOut);
  if (presence !== null && presence <= 0) {
    return nothingOwed('CONFLICT', 'NEEDS_REVIEW', [...codes, 'IMPOSSIBLE_PRESENCE'], policy);
  }

  if (worksFirstHalf) {
    // A DURATION.
    if ((presence ?? 0) < half.firstHalfRequiredPresenceMinutes) {
      problems.push('HALF_DAY_INSUFFICIENT_PRESENCE');
    }
  } else {
    // AN ABSOLUTE OUT TIME. Asymmetric with the first half on purpose.
    const requiredOut = minutesOfDay(half.secondHalfOutTime);
    if (requiredOut === null) {
      return nothingOwed('UNRESOLVED', 'HALF_DAY', [...codes, 'HALF_DAY_POLICY_MISSING'], policy);
    }
    if (punchOut < requiredOut) problems.push('HALF_DAY_EARLY_PUNCH_OUT');
  }

  if (problems.length > 0) {
    return {
      ...nothingOwed(
        'UNRESOLVED',
        'HALF_DAY',
        [...codes, ...problems, 'HALF_DAY_WORKED_PORTION_INCOMPLETE'],
        policy,
      ),
      presenceMinutes: presence,
    };
  }

  // The worked half was completed. The approved half costs nothing.
  return {
    ...nothingOwed('RESOLVED', 'HALF_DAY', [...codes, 'HALF_DAY_COMPLETED'], policy),
    presenceMinutes: presence,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Evaluation
// ─────────────────────────────────────────────────────────────────────────────

/**
 * One employee-day, evaluated.
 *
 * Context rules first, in order. Only a day that survives all of them reaches
 * the arithmetic, and by then it is known to be a working day, for an employed
 * person, with no approved absence, under a readable policy, with both punches
 * present.
 */
export function evaluateDay(input: EvaluationContext): EvaluationResult {
  let ctx = input;
  for (const rule of CONTEXT_RULES) {
    if (rule.transform) {
      ctx = rule.transform(ctx);
      continue;
    }
    const verdict = rule.decide!(ctx);
    if (verdict) return verdict;
  }

  // validatePolicy has already passed, so the policy is readable. The punches
  // are whatever survived AUTHORITATIVE_CORRECTION.
  const policy = ctx.policy as ResolvedPolicy;
  const punchIn = ctx.punchInMinutes;
  const punchOut = ctx.punchOutMinutes;

  const reasonCodes: string[] = [];
  if (ctx.authoritativeCorrection) reasonCodes.push('AUTHORITATIVE_CORRECTION_APPLIED');

  const arrival = classifyArrival(punchIn, policy);
  const presence = presenceMinutes(punchIn, punchOut);

  // A negative or zero span is not a day somebody worked, and scoring it would
  // charge a shortfall for what is really corrupt evidence.
  if (presence !== null && presence <= 0) {
    return nothingOwed(
      'CONFLICT',
      'NEEDS_REVIEW',
      [...reasonCodes, 'IMPOSSIBLE_PRESENCE'],
      policy,
    );
  }

  const shortfall = hasPresenceShortfall(presence, policy.requiredPresenceMinutes);
  const consequence = computeConsequence({ arrival, shortfall, policy });

  if (!maySettle(consequence)) {
    // The pure layer declined. Every legitimate reason for that was handled
    // above, so reaching here means the context rules missed something.
    return nothingOwed(
      'UNRESOLVED',
      'NEEDS_REVIEW',
      [...reasonCodes, ...consequence.reasons],
      policy,
    );
  }

  reasonCodes.push(...consequence.reasons);

  // A balance we could not determine cannot be spent. Zero settles as unpaid;
  // null refuses to settle at all, because guessing here moves money.
  if (ctx.availableCasualLeaveUnits === null) {
    return {
      ...nothingOwed('UNRESOLVED', statusFor(arrival, shortfall), [
        ...reasonCodes,
        'UNRESOLVED_LEAVE_BALANCE',
      ], policy),
      arrivalClassification: arrival,
      presenceMinutes: presence,
      presenceShortfall: shortfall,
      expectedCompletionMinutes: expectedCompletionMinutes(
        punchIn,
        policy,
        policy.requiredPresenceMinutes,
      ),
      arrivalPenaltyUnits: consequence.arrivalUnits,
      shortfallPenaltyUnits: consequence.shortfallUnits,
      rawPenaltyUnits: consequence.rawUnits,
      cappedPenaltyUnits: consequence.totalUnits,
    };
  }

  const settlement = settle(consequence.totalUnits, ctx.availableCasualLeaveUnits);

  return {
    resolution: 'RESOLVED',
    status: statusFor(arrival, shortfall),
    arrivalClassification: arrival,
    presenceMinutes: presence,
    presenceShortfall: shortfall,
    expectedCompletionMinutes: expectedCompletionMinutes(
      punchIn,
      policy,
      policy.requiredPresenceMinutes,
    ),
    arrivalPenaltyUnits: consequence.arrivalUnits,
    shortfallPenaltyUnits: consequence.shortfallUnits,
    rawPenaltyUnits: consequence.rawUnits,
    cappedPenaltyUnits: consequence.totalUnits,
    casualLeaveUnitsToConsume: settlement.casualLeaveUnits,
    unpaidUnits: settlement.unpaidUnits,
    reasonCodes,
    policyKey: policy.policyKey,
    policyVersion: policy.policyVersion,
  };
}

/** The classification a person would recognise on a register. */
export function statusFor(arrival: ArrivalClass, shortfall: boolean): string {
  switch (arrival) {
    case 'FULL_DAY_ABSENCE':
      return 'ABSENT';
    case 'HALF_DAY_ARRIVAL':
      return 'HALF_DAY';
    case 'LATE':
      return 'LATE';
    case 'ON_TIME':
    case 'FLEXI':
      return shortfall ? 'PRESENT_SHORT' : 'PRESENT';
    case 'NO_ARRIVAL':
      return 'MISSING_PUNCH';
  }
}
