import { classifyDifference, type OfficialSnapshot } from '../vnext/shadow-balance';
import type { EvaluationResult } from '../vnext/vnext-evaluator';
import type { Units } from '../vnext/attendance-units';
import { strictLegacyFloatToUnits, type UnrecognisedReason } from './legacy-units-audit';

/**
 * Comparing a VNext candidate against stored official truth, for Gate 5.
 *
 * READ ONLY. Nothing here writes, persists a candidate, or touches a flag.
 *
 * TWO RULES THIS LAYER EXISTS TO ENFORCE, both of which the raw
 * classifyDifference() cannot know about:
 *
 * 1. THERE IS NO OFFICIAL penaltyUnits COLUMN. DailyAttendance stores
 *    leaveDeducted and lwpDeducted and nothing else; penalty units are a VNext
 *    concept with no production equivalent. classifyDifference compares
 *    `official.penaltyUnits ?? 0` against the candidate's, so handing it a real
 *    snapshot would make EVERY day with any candidate penalty read as
 *    DIFFERENT -- hundreds of manufactured mismatches with nothing behind them.
 *    So the comparison is run with the candidate's own penalty echoed back as
 *    the official value, which neutralises that leg, and the real figure is
 *    reported separately as candidate-only diagnostic data.
 *
 *    The neutralisation is surgical: the leave and unpaid legs, which DO have
 *    official equivalents, are passed through untouched and still decide
 *    SAME/DIFFERENT.
 *
 * 2. AN UNCONVERTIBLE LEGACY FLOAT IS NOT A MISMATCH. A stored 0.41 days is a
 *    row somebody must rule on; calling it DIFFERENT would blame VNext for a
 *    data defect, and calling it SAME would hide one. Those days leave the
 *    percentage entirely and are counted on their own.
 */

/** What the stored official row says, before conversion. */
export interface OfficialRow {
  userId: string;
  businessDate: string;
  status: string | null;
  /** DailyAttendance.leaveDeducted -- legacy Float days. */
  leaveDeducted: number | null;
  /** DailyAttendance.lwpDeducted -- legacy Float days. */
  lwpDeducted: number | null;
}

export type ComparisonClass =
  | 'SAME'
  | 'POLICY_DIFFERENCE'
  | 'MASTER_DATA_UNRESOLVED'
  | 'EVIDENCE_CONFLICT'
  | 'AUTHORITATIVE_CORRECTION_DIFFERENCE'
  | 'LEGACY_BEHAVIOUR_DIFFERENCE'
  | 'ERROR'
  /** This layer's own: the official Float could not be safely converted. */
  | 'LEGACY_VALUE_UNRECOGNISED';

export interface DayComparison {
  userId: string;
  businessDate: string;
  comparisonClass: ComparisonClass;
  reasonCodes: string[];
  /** Populated only for LEGACY_VALUE_UNRECOGNISED. */
  unrecognised: { column: string; days: number; reason: UnrecognisedReason } | null;
  /** Reported, never compared. See rule 1 above. */
  candidateOnlyPenaltyUnits: Units | null;
  /** True when this day counts toward the SAME/DIFFERENT denominator. */
  counted: boolean;
}

/**
 * One employee-day.
 *
 * The official status is compared as stored. No normalisation is applied: if
 * VNext names a status differently from the legacy engine, that IS a finding
 * for Gate 5 to classify, not something for this layer to paper over.
 */
export function compareDay(
  official: OfficialRow,
  candidate: EvaluationResult,
  knownLegacy: Array<{ code: string; matches: boolean }> = [],
): DayComparison {
  const base = {
    userId: official.userId,
    businessDate: official.businessDate,
    candidateOnlyPenaltyUnits: candidate.cappedPenaltyUnits ?? null,
  };

  const leave = strictLegacyFloatToUnits(official.leaveDeducted);
  const unpaid = strictLegacyFloatToUnits(official.lwpDeducted);

  for (const [column, verdict] of [
    ['leaveDeducted', leave] as const,
    ['lwpDeducted', unpaid] as const,
  ]) {
    if (verdict.kind === 'UNRECOGNISED') {
      return {
        ...base,
        comparisonClass: 'LEGACY_VALUE_UNRECOGNISED',
        reasonCodes: [`OFFICIAL_${column.toUpperCase()}_${verdict.reason}`],
        unrecognised: { column, days: verdict.days, reason: verdict.reason },
        counted: false,
      };
    }
  }

  // ABSENT means the column held NULL. Treated as zero units HERE and only
  // here: the stored schema defaults both columns to 0 and declares them NOT
  // NULL, so a null can only mean a row read that did not select them. Keeping
  // it as null would refuse to compare an otherwise perfectly good day.
  const snapshot: OfficialSnapshot = {
    status: official.status,
    casualLeaveUnits: leave.kind === 'RECOGNISED' ? leave.units : 0,
    unpaidUnits: unpaid.kind === 'RECOGNISED' ? unpaid.units : 0,
    // Rule 1: neutralised, not zeroed. Echoing the candidate's own value makes
    // this leg always agree, so only leave, unpaid and status can decide.
    penaltyUnits: candidate.cappedPenaltyUnits ?? 0,
  };

  const { differenceClass, reasonCodes } = classifyDifference(snapshot, candidate, knownLegacy);

  return {
    ...base,
    comparisonClass: differenceClass,
    reasonCodes,
    unrecognised: null,
    counted: true,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Aggregation
// ─────────────────────────────────────────────────────────────────────────────

export interface ClassBreakdown {
  comparisonClass: ComparisonClass;
  count: number;
  /** A few examples, as userId:date only. No names, no PII. */
  examples: string[];
  /** Every distinct reason code seen in this class, with counts. */
  reasonCodes: Array<{ code: string; count: number }>;
}

export interface ComparisonReport {
  totalEligible: number;
  /** Days that entered the SAME/DIFFERENT denominator. */
  compared: number;
  same: number;
  different: number;
  legacyValueUnrecognised: number;
  samePercent: number | null;
  classes: ClassBreakdown[];
  /** Candidate penalty units, reported never compared. */
  candidateOnlyPenaltyDistribution: Array<{ units: Units; count: number }>;
}

const EXAMPLES_PER_CLASS = 5;

/**
 * Rolls per-day comparisons into the Gate 5 report.
 *
 * SAME % IS OVER `compared`, NOT over everything read. Days excluded for an
 * unconvertible legacy value are reported on their own line, so the percentage
 * describes days the comparison could actually speak about. Folding them in
 * either direction would move the headline figure by an amount that has
 * nothing to do with whether VNext agrees with production.
 */
export function summariseComparison(days: DayComparison[]): ComparisonReport {
  const byClass = new Map<ComparisonClass, DayComparison[]>();
  for (const day of days) {
    byClass.set(day.comparisonClass, [...(byClass.get(day.comparisonClass) ?? []), day]);
  }

  const compared = days.filter((d) => d.counted).length;
  const same = byClass.get('SAME')?.length ?? 0;
  const unrecognised = byClass.get('LEGACY_VALUE_UNRECOGNISED')?.length ?? 0;

  const penalties = new Map<Units, number>();
  for (const day of days) {
    if (day.candidateOnlyPenaltyUnits === null) continue;
    penalties.set(
      day.candidateOnlyPenaltyUnits,
      (penalties.get(day.candidateOnlyPenaltyUnits) ?? 0) + 1,
    );
  }

  const classes: ClassBreakdown[] = [...byClass.entries()]
    .map(([comparisonClass, group]) => {
      const codes = new Map<string, number>();
      for (const day of group) {
        for (const code of day.reasonCodes) codes.set(code, (codes.get(code) ?? 0) + 1);
      }
      return {
        comparisonClass,
        count: group.length,
        examples: group.slice(0, EXAMPLES_PER_CLASS).map((d) => `${d.userId}:${d.businessDate}`),
        reasonCodes: [...codes.entries()]
          .map(([code, count]) => ({ code, count }))
          .sort((a, b) => b.count - a.count),
      };
    })
    .sort((a, b) => b.count - a.count);

  return {
    totalEligible: days.length,
    compared,
    same,
    different: compared - same,
    legacyValueUnrecognised: unrecognised,
    // Null rather than zero when nothing could be compared: 0% would read as
    // total disagreement instead of no measurement.
    samePercent: compared > 0 ? Number(((same / compared) * 100).toFixed(2)) : null,
    classes,
    candidateOnlyPenaltyDistribution: [...penalties.entries()]
      .map(([units, count]) => ({ units, count }))
      .sort((a, b) => a.units - b.units),
  };
}
