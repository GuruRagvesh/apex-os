/**
 * Casual and emergency leave entitlement, accrued month by month.
 *
 * THE RULE THAT SHAPES EVERYTHING HERE
 *
 * "An employee cannot join in April and consume all twelve casual leaves in
 * April." Entitlement is not granted up front and drawn down; it ACCRUES, one
 * month at a time, and only what has accrued may be spent. That single sentence
 * is why this is a function of a date rather than a column.
 *
 * Emergency leave does not work that way. It is two per financial year for a
 * confirmed employee, not prorated, available from the start -- because it
 * exists for emergencies, and an emergency in April does not wait for accrual.
 *
 * Financial year runs 1 April to 31 March.
 *
 * Pure: no Prisma, no clock. Everything is a function of a joining date, an
 * employment category and the date being asked about.
 */

import { UNITS_PER_DAY, type Units } from './attendance-units';

/**
 * Employment category. NOT the organisational role.
 *
 * A TEAM_LEAD on probation is a perfectly ordinary combination, and conflating
 * seniority with employment status would deny them leave they are owed or grant
 * leave they are not. The two are answered by different columns and different
 * people.
 */
export type EmploymentCategory = 'CONFIRMED' | 'PROBATION' | 'INTERN' | 'CONSULTANT';

export interface LeaveEntitlementPolicy {
  /** Units of casual leave accrued per eligible month. 6 units = 1 day. */
  casualLeaveUnitsPerMonth: Units;
  /** Units of emergency leave per financial year, not prorated. */
  emergencyLeaveUnitsPerYear: Units;
}

/**
 * Entitlement by category, as management stated it.
 *
 * CONSULTANT is deliberately zero on both counts and is NOT a guess: nobody has
 * stated a consultant leave policy, and inventing one would quietly grant leave
 * to a category management has not ruled on. Zero with a flag is honest; a
 * plausible number is not.
 */
export const ENTITLEMENT_BY_CATEGORY: Record<EmploymentCategory, LeaveEntitlementPolicy> = {
  CONFIRMED: {
    casualLeaveUnitsPerMonth: UNITS_PER_DAY, // 1 day per month -> 12/year
    emergencyLeaveUnitsPerYear: 2 * UNITS_PER_DAY, // 2 days, not prorated
  },
  PROBATION: {
    casualLeaveUnitsPerMonth: UNITS_PER_DAY,
    emergencyLeaveUnitsPerYear: 0, // none, explicitly
  },
  INTERN: {
    casualLeaveUnitsPerMonth: UNITS_PER_DAY,
    emergencyLeaveUnitsPerYear: 0, // none, explicitly
  },
  CONSULTANT: {
    casualLeaveUnitsPerMonth: 0,
    emergencyLeaveUnitsPerYear: 0,
  },
};

/** Categories whose leave policy management has actually ruled on. */
export const RULED_CATEGORIES: EmploymentCategory[] = ['CONFIRMED', 'PROBATION', 'INTERN'];

export function isPolicyRuled(category: EmploymentCategory): boolean {
  return RULED_CATEGORIES.includes(category);
}

// ─────────────────────────────────────────────────────────────────────────────
// The financial year
// ─────────────────────────────────────────────────────────────────────────────

/** April to March. A date in January belongs to the year that began last April. */
export function financialYearOf(date: Date): number {
  const year = date.getUTCFullYear();
  return date.getUTCMonth() >= 3 ? year : year - 1;
}

export function financialYearLabel(date: Date): string {
  const start = financialYearOf(date);
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function financialYearStart(date: Date): Date {
  return new Date(Date.UTC(financialYearOf(date), 3, 1));
}

/** Whole months from one date's month to another's, inclusive of both. */
export function inclusiveMonthSpan(from: Date, to: Date): number {
  const months =
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 +
    (to.getUTCMonth() - from.getUTCMonth()) +
    1;
  return Math.max(0, months);
}

// ─────────────────────────────────────────────────────────────────────────────
// Accrual
// ─────────────────────────────────────────────────────────────────────────────

export interface AccrualInput {
  joiningDate: Date | null;
  lastWorkingDate: Date | null;
  category: EmploymentCategory;
  /** The date entitlement is being asked about. */
  asOf: Date;
  policy?: LeaveEntitlementPolicy;
}

/**
 * Whether this entitlement is an ANSWER or an OPEN QUESTION.
 *
 * The distinction that must survive into analytics. "This employee has accrued
 * nothing" and "we cannot say what this employee has accrued" are different
 * facts that happen to carry the same number, and a report that averages them
 * together, or shows both as a clean zero, is quietly wrong about people.
 *
 * UNRESOLVED never settles. A caller may DISPLAY zero provisionally, but it may
 * not deduct against it.
 */
export type AccrualResolution = 'RESOLVED' | 'UNRESOLVED';

export type UnresolvedReason =
  /** No joining date on the employee master. Accrual has no start. */
  | 'MISSING_JOINING_DATE'
  /** Management has not defined a leave policy for this category. */
  | 'NO_POLICY_FOR_CATEGORY';

export interface Accrual {
  resolution: AccrualResolution;
  /** Empty when RESOLVED. Never collapsed to a single reason -- a consultant
   *  with no joining date is unresolved twice over, and fixing one does not
   *  make the answer knowable. */
  unresolvedReasons: UnresolvedReason[];
  financialYear: string;
  eligibleMonths: number;
  casualLeaveUnits: Units;
  emergencyLeaveUnits: Units;
  /** Set when the answer rests on something nobody has ruled on. */
  warnings: string[];
}

/** May this entitlement be settled against? Never true when unresolved. */
export function isEntitlementKnown(accrual: Accrual): boolean {
  return accrual.resolution === 'RESOLVED';
}

/**
 * What has accrued for this employee, by this date.
 *
 * THE JOINING MONTH COUNTS. Somebody joining in June has accrued their first
 * casual leave in June, not July -- management's own worked example gives a
 * June joiner ten casual leaves for the year, which is June through March
 * inclusive.
 *
 * ACCRUAL STOPS AT THE LAST WORKING DATE. Somebody who left in September has
 * not accrued October's leave, and continuing to accrue for a leaver is how a
 * final settlement ends up overpaying.
 *
 * A MISSING JOINING DATE ACCRUES NOTHING AND SAYS SO. Treating it as "joined at
 * the start of the year" would hand a full year's entitlement to whoever has
 * incomplete master data, which is exactly backwards -- the least-known
 * employee would get the most generous answer.
 */
export function accrue(input: AccrualInput): Accrual {
  const policy = input.policy ?? ENTITLEMENT_BY_CATEGORY[input.category];
  const warnings: string[] = [];
  const unresolvedReasons: UnresolvedReason[] = [];
  const fyStart = financialYearStart(input.asOf);
  const label = financialYearLabel(input.asOf);

  if (!isPolicyRuled(input.category)) {
    warnings.push(`NO_LEAVE_POLICY_FOR_${input.category}`);
    unresolvedReasons.push('NO_POLICY_FOR_CATEGORY');
  }

  if (!input.joiningDate) {
    warnings.push('MISSING_JOINING_DATE');
    unresolvedReasons.push('MISSING_JOINING_DATE');
  }

  const unresolved = (over: Partial<Accrual> = {}): Accrual => ({
    resolution: 'UNRESOLVED',
    unresolvedReasons,
    financialYear: label,
    eligibleMonths: 0,
    casualLeaveUnits: 0,
    emergencyLeaveUnits: 0,
    warnings,
    ...over,
  });

  if (unresolvedReasons.length > 0) return unresolved();

  // Accrual begins at the later of joining and the start of this financial
  // year: last year's entitlement belongs to last year's balance.
  const from = input.joiningDate > fyStart ? input.joiningDate : fyStart;

  // ...and ends at the earlier of today and the last working date.
  const to =
    input.lastWorkingDate && input.lastWorkingDate < input.asOf
      ? input.lastWorkingDate
      : input.asOf;

  if (to < from) {
    // Joined after the date being asked about, or left before this year began.
    // This IS a resolved answer: we know exactly why it is zero.
    return {
      resolution: 'RESOLVED',
      unresolvedReasons: [],
      financialYear: label,
      eligibleMonths: 0,
      casualLeaveUnits: 0,
      emergencyLeaveUnits: 0,
      warnings,
    };
  }

  const eligibleMonths = inclusiveMonthSpan(from, to);

  return {
    resolution: 'RESOLVED',
    unresolvedReasons: [],
    financialYear: label,
    eligibleMonths,
    casualLeaveUnits: eligibleMonths * policy.casualLeaveUnitsPerMonth,
    // NOT PRORATED. A confirmed employee joining in December still gets both
    // emergency leaves, because an emergency does not scale with tenure.
    emergencyLeaveUnits: policy.emergencyLeaveUnitsPerYear,
    warnings,
  };
}

/**
 * What is actually spendable right now.
 *
 * Accrued minus consumed, floored at zero. The floor matters: a correction that
 * retroactively reduces accrual below what somebody already took would
 * otherwise produce a negative balance that then reads as credit somewhere
 * downstream.
 */
export function availableCasualLeaveUnits(accrual: Accrual, consumedUnits: Units): Units {
  return Math.max(0, accrual.casualLeaveUnits - consumedUnits);
}

export function availableEmergencyLeaveUnits(accrual: Accrual, consumedUnits: Units): Units {
  return Math.max(0, accrual.emergencyLeaveUnits - consumedUnits);
}

// ─────────────────────────────────────────────────────────────────────────────
// Eligibility
// ─────────────────────────────────────────────────────────────────────────────

export type EligibilityVerdict =
  | 'ELIGIBLE'
  | 'BEFORE_JOINING'
  | 'AFTER_LEAVING'
  | 'UNKNOWN_JOINING_DATE';

/**
 * Whether this employee-day is one attendance may judge at all.
 *
 * Marking somebody absent for a day before they joined, or after they left, is
 * the defect the Stage 2 audit went looking for. It is not a classification
 * problem -- there is nothing to classify, because there was no employment.
 *
 * UNKNOWN_JOINING_DATE is separated from ELIGIBLE deliberately. Without the
 * date the question cannot be answered, and answering it anyway in either
 * direction is worse than reporting that the master data is incomplete.
 */
export function employmentEligibility(
  businessDate: Date,
  joiningDate: Date | null,
  lastWorkingDate: Date | null,
): EligibilityVerdict {
  if (!joiningDate) return 'UNKNOWN_JOINING_DATE';
  const day = utcDay(businessDate);
  if (day < utcDay(joiningDate)) return 'BEFORE_JOINING';
  // The last working day IS a working day.
  if (lastWorkingDate && day > utcDay(lastWorkingDate)) return 'AFTER_LEAVING';
  return 'ELIGIBLE';
}

function utcDay(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}
