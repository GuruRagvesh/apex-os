/**
 * Attendance consequence arithmetic, in exact integer units.
 *
 * WHY UNITS AND NOT FRACTIONS
 *
 * Management's rules are 1/2 a day for a late login and 1/3 of a day for a
 * shortfall, which stack to 5/6. There is no binary floating-point
 * representation of a third, so `0.5 + 0.3333333333333333` is not 5/6 and a
 * month of those does not sum to anything a payroll register can reconcile.
 * DailyAttendance.leaveDeducted is a Float today and the existing values are
 * all halves -- exact by luck, because halves are exact in binary. The first
 * third written to that column starts the drift.
 *
 * Six is the right base: the LCM of 2 and 3, so every rule management has
 * stated is a whole number, and the daily cap is a plain Math.min.
 *
 *     1/3 day = 2 units      shortfall
 *     1/2 day = 3 units      late login, half-day arrival
 *     5/6 day = 5 units      both
 *     1   day = 6 units      after the half-day cutoff, and the daily cap
 *
 * Nothing here produces 0.83. That number is a rendering concern and belongs
 * at the edge, next to the currency symbols.
 *
 * Pure: no Prisma, no clock, no Nest. Every rule below is decidable from its
 * arguments, which is the only way a payroll input should be checkable.
 */

export const UNITS_PER_DAY = 6;

/** A whole number of sixths of a day. Never negative, never fractional. */
export type Units = number;

export function isUnits(value: unknown): value is Units {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function assertUnits(value: number, label = 'units'): Units {
  if (!isUnits(value)) {
    throw new Error(`${label} must be a non-negative whole number of sixths, got ${value}`);
  }
  return value;
}

/** Days as units. Only for converting a configured policy value once. */
export function daysToUnits(days: number): Units {
  const units = days * UNITS_PER_DAY;
  if (!Number.isInteger(units)) {
    throw new Error(`${days} days is not a whole number of sixths.`);
  }
  return units;
}

/**
 * Units as a fraction of a day, for DISPLAY ONLY.
 *
 * Returns a string rather than a number on purpose: handing back 0.8333333
 * invites somebody to do arithmetic with it, and the entire point of this
 * module is that the arithmetic happens in integers.
 */
export function unitsAsDayLabel(units: Units): string {
  if (units === 0) return '0';
  if (units % UNITS_PER_DAY === 0) return String(units / UNITS_PER_DAY);
  const whole = Math.floor(units / UNITS_PER_DAY);
  const rest = units % UNITS_PER_DAY;
  const divisor = gcd(rest, UNITS_PER_DAY);
  const fraction = `${rest / divisor}/${UNITS_PER_DAY / divisor}`;
  return whole > 0 ? `${whole} ${fraction}` : fraction;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/**
 * A legacy Float from DailyAttendance, as units.
 *
 * Returns null when the stored value is not a whole number of sixths, because
 * that is a row somebody must decide about by hand rather than a rounding to
 * be performed silently. The tolerance exists because a third that has been
 * through arithmetic lands a few ulps off and IS a third for our purposes.
 */
export function legacyFloatToUnits(value: number | null | undefined): Units | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const scaled = value * UNITS_PER_DAY;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) > 1e-6) return null;
  if (rounded < 0) return null;
  return rounded;
}

// ─────────────────────────────────────────────────────────────────────────────
// Arrival
// ─────────────────────────────────────────────────────────────────────────────

/**
 * How an arrival is classified. NOT the same thing as its penalty.
 *
 * LATE and HALF_DAY_ARRIVAL both cost three units today, and keeping them
 * separate anyway is deliberate: they are different facts about somebody's day,
 * HR reads them differently, and management may reprice one without the other.
 * Collapsing them because two numbers currently coincide would make that
 * repricing a code change instead of a policy change.
 */
export type ArrivalClass =
  /** At or before the official start. */
  | 'ON_TIME'
  /** Within the flexi window. Not late, and not a consequence. */
  | 'FLEXI'
  | 'LATE'
  | 'HALF_DAY_ARRIVAL'
  | 'FULL_DAY_ABSENCE'
  /** No punch in at all -- not an arrival time, and not classifiable as one. */
  | 'NO_ARRIVAL';

/**
 * The thresholds, as wall-clock company times.
 *
 * Every one of these is an effective-dated policy value. They are passed in
 * rather than imported so that a historical day is always evaluated under the
 * policy that governed it, never under today's.
 */
export interface ArrivalPolicy {
  /** "09:30" */
  officialStart: string;
  /** "10:30" -- arrival at or before this is not late. */
  flexiUntil: string;
  /** "11:30" -- beyond this an arrival is a half day. */
  lateUntil: string;
  /** "14:00" -- beyond this the whole day is lost. */
  halfDayUntil: string;
}

/** Minutes since midnight, or null when the string is not a wall-clock time. */
export function minutesOfDay(hhmm: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Which band an arrival falls in.
 *
 * BOUNDARIES ARE INCLUSIVE OF THE EARLIER BAND. 10:30:00 is flexi; 10:30:01 is
 * late. Working in whole minutes, that means <= flexiUntil is flexi and
 * anything greater is late -- management stated the rule in exactly those
 * terms, and an off-by-one here is somebody's half-day.
 */
export function classifyArrival(
  punchInMinutes: number | null,
  policy: ArrivalPolicy,
): ArrivalClass {
  if (punchInMinutes === null) return 'NO_ARRIVAL';

  const start = minutesOfDay(policy.officialStart);
  const flexi = minutesOfDay(policy.flexiUntil);
  const late = minutesOfDay(policy.lateUntil);
  const half = minutesOfDay(policy.halfDayUntil);
  if (start === null || flexi === null || late === null || half === null) {
    throw new Error('Arrival policy contains a malformed time.');
  }

  if (punchInMinutes <= start) return 'ON_TIME';
  if (punchInMinutes <= flexi) return 'FLEXI';
  if (punchInMinutes <= late) return 'LATE';
  if (punchInMinutes <= half) return 'HALF_DAY_ARRIVAL';
  return 'FULL_DAY_ABSENCE';
}

/**
 * When this employee is expected to have completed their day.
 *
 *     max(actual arrival, official start) + required presence
 *
 * The max is what stops somebody arriving at eight and leaving at five: the
 * clock does not start before the company day does. Arriving late moves the
 * expectation later, so the flexi window is genuinely flexible rather than a
 * free hour.
 */
export function expectedCompletionMinutes(
  punchInMinutes: number | null,
  policy: ArrivalPolicy,
  requiredPresenceMinutes: number,
): number | null {
  if (punchInMinutes === null) return null;
  const start = minutesOfDay(policy.officialStart);
  if (start === null) throw new Error('Arrival policy contains a malformed time.');
  return Math.max(punchInMinutes, start) + requiredPresenceMinutes;
}

// ─────────────────────────────────────────────────────────────────────────────
// Presence
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Office presence: effective punch out minus effective punch in.
 *
 * BREAKS DO NOT REDUCE IT. Management settled this explicitly. A nine-hour span
 * containing a forty-five minute lunch is nine hours of office presence, and
 * the Workday engine's separate notion of effective work is a different number
 * for a different purpose. Conflating them would quietly fail everybody who
 * takes a lunch break.
 */
export function presenceMinutes(
  punchInMinutes: number | null,
  punchOutMinutes: number | null,
): number | null {
  if (punchInMinutes === null || punchOutMinutes === null) return null;
  return punchOutMinutes - punchInMinutes;
}

export function hasPresenceShortfall(
  presence: number | null,
  requiredPresenceMinutes: number,
): boolean {
  if (presence === null) return false;
  return presence < requiredPresenceMinutes;
}

// ─────────────────────────────────────────────────────────────────────────────
// Consequence
// ─────────────────────────────────────────────────────────────────────────────

export interface PenaltyPolicy {
  lateLoginPenaltyUnits: Units;
  halfDayArrivalPenaltyUnits: Units;
  presenceShortfallPenaltyUnits: Units;
  fullDayPenaltyUnits: Units;
  dailyMaximumPenaltyUnits: Units;
}

export const DEFAULT_PENALTY_POLICY: PenaltyPolicy = {
  lateLoginPenaltyUnits: 3, // 1/2 day
  halfDayArrivalPenaltyUnits: 3, // 1/2 day
  presenceShortfallPenaltyUnits: 2, // 1/3 day
  fullDayPenaltyUnits: 6, // 1 day
  dailyMaximumPenaltyUnits: 6, // 1 day, and never more
};

export interface ConsequenceInput {
  arrival: ArrivalClass;
  shortfall: boolean;
  policy: PenaltyPolicy;
}

/**
 * Whether this layer reached a verdict at all.
 *
 * DEFER_TO_CONTEXT is not a small penalty; it is the absence of a decision, and
 * a caller must route it to the evaluator rather than settle it.
 */
export type ConsequenceOutcome = 'SETTLED' | 'DEFER_TO_CONTEXT';

export interface Consequence {
  outcome: ConsequenceOutcome;
  arrivalUnits: Units;
  shortfallUnits: Units;
  /** Before the cap. Kept so the cap is visible rather than implied. */
  rawUnits: Units;
  /** After the cap. This is the number that settles. */
  totalUnits: Units;
  capped: boolean;
  reasons: string[];
}

/**
 * Units for an arrival, or NULL when this layer cannot answer.
 *
 * NO_ARRIVAL returns null, NOT zero. Zero is a verdict -- "nothing owed" -- and
 * an absent punch is not a verdict, it is an open question: approved leave, a
 * holiday, a weekly off, somebody not yet employed, a missing punch, or a
 * genuine no-show. Only the evaluator, holding the calendar and the leave
 * ledger, can tell which.
 *
 * Returning zero would have been numerically identical and semantically a lie,
 * and the lie is the dangerous kind: a no-show and a public holiday would both
 * read as a clean day in every report built on top of this.
 */
export function arrivalPenaltyUnits(arrival: ArrivalClass, policy: PenaltyPolicy): Units | null {
  switch (arrival) {
    case 'ON_TIME':
    case 'FLEXI':
      return 0;
    case 'LATE':
      return policy.lateLoginPenaltyUnits;
    case 'HALF_DAY_ARRIVAL':
      return policy.halfDayArrivalPenaltyUnits;
    case 'FULL_DAY_ABSENCE':
      return policy.fullDayPenaltyUnits;
    case 'NO_ARRIVAL':
      return null;
  }
}

/**
 * The two factors, stacked, then capped.
 *
 * They are INDEPENDENT: arriving late and failing to complete nine hours are
 * different failures and both count. 3 + 2 = 5 units, which is the 5/6
 * management specified.
 *
 * THE CAP IS ABSOLUTE. Somebody arriving after two o'clock has already lost the
 * whole day at six units; adding the shortfall would make it eight, and no
 * single day may cost more than one day. Management said so, and it is the one
 * rule here that protects an employee from arithmetic rather than the reverse.
 */
export function computeConsequence(input: ConsequenceInput): Consequence {
  const reasons: string[] = [];
  const arrivalUnits = arrivalPenaltyUnits(input.arrival, input.policy);

  // No arrival means no verdict. Every field below stays zero so a caller that
  // ignores `outcome` under-charges rather than over-charges, but the honest
  // answer is that this employee-day has not been decided.
  if (arrivalUnits === null) {
    return {
      outcome: 'DEFER_TO_CONTEXT',
      arrivalUnits: 0,
      shortfallUnits: 0,
      rawUnits: 0,
      totalUnits: 0,
      capped: false,
      reasons: ['NO_ARRIVAL', 'DEFER_TO_CONTEXT'],
    };
  }

  if (arrivalUnits > 0) reasons.push(input.arrival);

  const shortfallUnits = input.shortfall ? input.policy.presenceShortfallPenaltyUnits : 0;
  if (shortfallUnits > 0) reasons.push('PRESENCE_SHORTFALL');

  const rawUnits = arrivalUnits + shortfallUnits;
  const totalUnits = Math.min(rawUnits, input.policy.dailyMaximumPenaltyUnits);
  const capped = totalUnits < rawUnits;
  if (capped) reasons.push('DAILY_MAXIMUM_APPLIED');

  return {
    outcome: 'SETTLED',
    arrivalUnits,
    shortfallUnits,
    rawUnits,
    totalUnits,
    capped,
    reasons,
  };
}

/** May this consequence be settled against a leave balance? */
export function maySettle(consequence: Consequence): boolean {
  return consequence.outcome === 'SETTLED';
}

// ─────────────────────────────────────────────────────────────────────────────
// Settlement
// ─────────────────────────────────────────────────────────────────────────────

export interface Settlement {
  /** Casual leave actually consumed. */
  casualLeaveUnits: Units;
  /** What no leave covered. Finance turns this into money; attendance does not. */
  unpaidUnits: Units;
  /** Always zero. Present so its absence is a fact rather than an omission. */
  emergencyLeaveUnits: Units;
}

/**
 * A penalty against the employee's balances.
 *
 * CASUAL LEAVE ONLY, AND NEVER EMERGENCY LEAVE. Management was explicit: even
 * when emergency leave is sitting there unused, an attendance penalty does not
 * touch it. Emergency leave is applied for and approved; it is not something
 * the system spends on somebody's behalf because they were forty minutes late.
 *
 * The remainder becomes unpaid units. Attendance stops there -- it reports a
 * day-equivalent and Finance converts it, because this system has no payroll
 * engine and inventing a rupee figure here would be inventing authority.
 */
export function settle(penaltyUnits: Units, availableCasualLeaveUnits: Units): Settlement {
  assertUnits(penaltyUnits, 'penaltyUnits');
  assertUnits(availableCasualLeaveUnits, 'availableCasualLeaveUnits');

  const casualLeaveUnits = Math.min(penaltyUnits, availableCasualLeaveUnits);
  return {
    casualLeaveUnits,
    unpaidUnits: penaltyUnits - casualLeaveUnits,
    emergencyLeaveUnits: 0,
  };
}
