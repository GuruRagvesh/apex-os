import { UNITS_PER_DAY, type Units } from '../vnext/attendance-units';

/**
 * STRICT legacy Float -> units conversion, for AUDIT and COMPARISON only.
 *
 * WHY THIS IS NOT legacyFloatToUnits(). That function accepts any whole number
 * of sixths -- 1/6 becomes 1, 4/6 becomes 4, two days become 12 -- which is the
 * right contract for arithmetic inside the VNext engine. It is the wrong
 * contract for auditing production, where the question is narrower and the cost
 * of a wrong answer is higher: is this stored value one of the five consequence
 * amounts this system has ever been able to produce? Anything else is a row a
 * person must look at, not a number to convert.
 *
 * Nothing here mutates anything. It reads a stored Float and returns a verdict.
 *
 * THE RECOGNISED SET, and nothing outside it:
 *
 *   0     -> 0 units
 *   1/3   -> 2 units
 *   1/2   -> 3 units
 *   5/6   -> 5 units
 *   1     -> 6 units
 *
 * 2/3 (4 units) is deliberately absent. No consequence path produces it: a
 * late arrival costs 3, a presence shortfall costs 3, and the two stack to 5.
 * If production contains 4 units, that is a finding, not a conversion.
 */

/** The only day-fractions any consequence path has ever produced. */
export const RECOGNISED_UNITS: readonly Units[] = [0, 2, 3, 5, 6];

/**
 * How far a stored double may sit from a whole sixth and still BE that sixth.
 *
 * MEASURED, NOT GUESSED. Multiplying the double nearest 1/3 or 5/6 by six is
 * exact in IEEE-754 (error 0). The worst case found across realistic
 * arithmetic-derived values -- summing a sixth six times, which is how a value
 * would actually drift in practice -- is 8.882e-16, about four ulps at this
 * magnitude. 1e-12 clears that by three orders of magnitude and is still six
 * orders NARROWER than the 1e-6 the engine's own helper uses.
 *
 * The width matters in one direction only: too wide and a hand-typed 0.33333
 * (scaled error 2e-5) would be silently promoted to a clean third. It is not,
 * under either tolerance -- but the narrow one leaves no room for the next
 * value to be absorbed by accident.
 */
export const UNIT_TOLERANCE = 1e-12;

export type LegacyVerdict =
  /** A value from the recognised set. `units` is safe to compare. */
  | { kind: 'RECOGNISED'; units: Units; days: number }
  /** No value stored. Distinct from a value that cannot be read. */
  | { kind: 'ABSENT' }
  /** A real value this converter refuses to interpret. `reason` says why. */
  | { kind: 'UNRECOGNISED'; days: number; reason: UnrecognisedReason };

export type UnrecognisedReason =
  /** Not a number at all: NaN, Infinity. */
  | 'NOT_FINITE'
  /** Below zero. A negative consequence is not a thing. */
  | 'NEGATIVE'
  /** More than one day. No single-day consequence can exceed a whole day. */
  | 'EXCEEDS_ONE_DAY'
  /** A whole number of sixths, but not one the system can produce (e.g. 4). */
  | 'UNSUPPORTED_FRACTION'
  /** Not a whole number of sixths at all (e.g. 0.41). */
  | 'NOT_A_SIXTH';

/**
 * Reads one stored leaveDeducted or lwpDeducted.
 *
 * NEVER ROUNDS INTO THE RECOGNISED SET. Every rejection path returns the
 * original value alongside the reason, because the point of the audit is to
 * hand somebody the row, not to make the row go away.
 */
export function strictLegacyFloatToUnits(value: number | null | undefined): LegacyVerdict {
  if (value === null || value === undefined) return { kind: 'ABSENT' };
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { kind: 'UNRECOGNISED', days: Number(value), reason: 'NOT_FINITE' };
  }
  if (value < 0) return { kind: 'UNRECOGNISED', days: value, reason: 'NEGATIVE' };

  const scaled = value * UNITS_PER_DAY;
  const rounded = Math.round(scaled);

  if (Math.abs(scaled - rounded) > UNIT_TOLERANCE) {
    return { kind: 'UNRECOGNISED', days: value, reason: 'NOT_A_SIXTH' };
  }
  // Checked AFTER the sixth test so 1.5 reports the more specific reason.
  if (rounded > UNITS_PER_DAY) {
    return { kind: 'UNRECOGNISED', days: value, reason: 'EXCEEDS_ONE_DAY' };
  }
  if (!RECOGNISED_UNITS.includes(rounded)) {
    return { kind: 'UNRECOGNISED', days: value, reason: 'UNSUPPORTED_FRACTION' };
  }
  return { kind: 'RECOGNISED', units: rounded, days: value };
}

// ─────────────────────────────────────────────────────────────────────────────
// Distribution report
// ─────────────────────────────────────────────────────────────────────────────

export interface ValueTally {
  days: number;
  count: number;
  verdict: LegacyVerdict['kind'];
  units: Units | null;
  reason: UnrecognisedReason | null;
}

export interface DistributionReport {
  column: string;
  totalRows: number;
  values: ValueTally[];
  byUnits: Record<string, number>;
  unrecognisedRows: number;
  unrecognisedValues: ValueTally[];
  /** Whether the whole column can be converted without a human decision. */
  safeToConvert: boolean;
}

/**
 * Turns "distinct value, count" pairs from the restored database into a verdict
 * per value and a total per unit amount.
 *
 * Takes the pairs rather than querying, so the same function serves the SQL
 * report, a script, and the tests without any of them needing a database.
 */
export function summariseDistribution(
  column: string,
  pairs: Array<{ days: number | null; count: number }>,
): DistributionReport {
  const values: ValueTally[] = [];
  const byUnits: Record<string, number> = { '0': 0, '2': 0, '3': 0, '5': 0, '6': 0, UNRECOGNISED: 0 };
  let totalRows = 0;
  let unrecognisedRows = 0;

  for (const pair of pairs) {
    const verdict = strictLegacyFloatToUnits(pair.days);
    totalRows += pair.count;
    const tally: ValueTally = {
      days: pair.days ?? NaN,
      count: pair.count,
      verdict: verdict.kind,
      units: verdict.kind === 'RECOGNISED' ? verdict.units : null,
      reason: verdict.kind === 'UNRECOGNISED' ? verdict.reason : null,
    };
    values.push(tally);

    if (verdict.kind === 'RECOGNISED') {
      byUnits[String(verdict.units)] += pair.count;
    } else if (verdict.kind === 'UNRECOGNISED') {
      byUnits.UNRECOGNISED += pair.count;
      unrecognisedRows += pair.count;
    }
    // ABSENT rows are counted in totalRows and in no unit bucket: a NULL is
    // not zero days, and folding it into the 0 bucket would report a column as
    // fully convertible when part of it has no value at all.
  }

  return {
    column,
    totalRows,
    values: values.sort((a, b) => b.count - a.count),
    byUnits,
    unrecognisedRows,
    unrecognisedValues: values.filter((v) => v.verdict === 'UNRECOGNISED'),
    safeToConvert: unrecognisedRows === 0,
  };
}
