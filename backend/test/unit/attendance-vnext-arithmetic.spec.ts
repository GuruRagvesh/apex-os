import {
  DEFAULT_PENALTY_POLICY,
  UNITS_PER_DAY,
  arrivalPenaltyUnits,
  classifyArrival,
  computeConsequence,
  daysToUnits,
  expectedCompletionMinutes,
  hasPresenceShortfall,
  legacyFloatToUnits,
  maySettle,
  minutesOfDay,
  presenceMinutes,
  settle,
  unitsAsDayLabel,
  type ArrivalPolicy,
} from '../../src/modules/platform/attendance/vnext/attendance-units';
import {
  ENTITLEMENT_BY_CATEGORY,
  accrue,
  availableCasualLeaveUnits,
  employmentEligibility,
  financialYearLabel,
  financialYearOf,
  inclusiveMonthSpan,
  isEntitlementKnown,
  isPolicyRuled,
} from '../../src/modules/platform/attendance/vnext/leave-accrual';

/**
 * The Attendance VNext arithmetic.
 *
 * Every number here becomes somebody's leave balance or somebody's salary, so
 * the tests are written against management's own worked examples rather than
 * against the implementation.
 */

const POLICY: ArrivalPolicy = {
  officialStart: '09:30',
  flexiUntil: '10:30',
  lateUntil: '11:30',
  halfDayUntil: '14:00',
};

const at = (hhmm: string) => minutesOfDay(hhmm)!;
const REQUIRED = 9 * 60;

// ════════════════════════════════════════════════════════════════════════════
describe('units are exact', () => {
  it('1. the four rules management stated are whole numbers', () => {
    expect(daysToUnits(1 / 3)).toBe(2);
    expect(daysToUnits(1 / 2)).toBe(3);
    expect(daysToUnits(5 / 6)).toBe(5);
    expect(daysToUnits(1)).toBe(6);
  });

  it('2. 1/2 + 1/3 IS 5/6, WHICH FLOATS CANNOT SAY', () => {
    // The reason this module exists. In binary, 0.5 + 1/3 is 0.8333333333333333
    // and a month of those reconciles to nothing.
    expect(3 + 2).toBe(5);
    expect(0.5 + 1 / 3).not.toBe(5 / 6);
  });

  it('3. units render as fractions, never as 0.83', () => {
    expect(unitsAsDayLabel(0)).toBe('0');
    expect(unitsAsDayLabel(2)).toBe('1/3');
    expect(unitsAsDayLabel(3)).toBe('1/2');
    expect(unitsAsDayLabel(5)).toBe('5/6');
    expect(unitsAsDayLabel(6)).toBe('1');
    expect(unitsAsDayLabel(8)).toBe('1 1/3');
    expect(unitsAsDayLabel(5)).not.toContain('.');
  });

  it('4. a day that is not a whole number of sixths is refused', () => {
    expect(() => daysToUnits(0.4)).toThrow(/whole number of sixths/);
  });

  it('5. legacy halves convert, and a drifted third survives', () => {
    expect(legacyFloatToUnits(0.5)).toBe(3);
    expect(legacyFloatToUnits(1)).toBe(6);
    expect(legacyFloatToUnits(1 / 3 + Number.EPSILON)).toBe(2);
  });

  it('6. a legacy value that is not a sixth is null, never rounded', () => {
    // A row somebody must decide about by hand, not one to round silently.
    expect(legacyFloatToUnits(0.4)).toBeNull();
    expect(legacyFloatToUnits(-0.5)).toBeNull();
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('arrival bands, on the exact boundaries', () => {
  it('7. 10:30:00 IS FLEXI; 10:31 IS LATE', () => {
    // Management stated the boundary in these terms. An off-by-one here is
    // somebody's half day.
    expect(classifyArrival(at('10:30'), POLICY)).toBe('FLEXI');
    expect(classifyArrival(at('10:31'), POLICY)).toBe('LATE');
  });

  it('8. on time, and inside the flexi window', () => {
    expect(classifyArrival(at('09:00'), POLICY)).toBe('ON_TIME');
    expect(classifyArrival(at('09:30'), POLICY)).toBe('ON_TIME');
    expect(classifyArrival(at('09:31'), POLICY)).toBe('FLEXI');
    expect(classifyArrival(at('10:00'), POLICY)).toBe('FLEXI');
  });

  it('9. the late band ends at 11:30 inclusive', () => {
    expect(classifyArrival(at('11:30'), POLICY)).toBe('LATE');
    expect(classifyArrival(at('11:31'), POLICY)).toBe('HALF_DAY_ARRIVAL');
  });

  it('10. the half-day band ends at 14:00 inclusive', () => {
    expect(classifyArrival(at('14:00'), POLICY)).toBe('HALF_DAY_ARRIVAL');
    expect(classifyArrival(at('14:01'), POLICY)).toBe('FULL_DAY_ABSENCE');
  });

  it('11. NO PUNCH IS NOT AN ARRIVAL, AND HAS NO VERDICT HERE', () => {
    // NULL, not zero. Zero is a verdict -- "nothing owed" -- and an absent
    // punch is an open question: leave, holiday, weekly off, not yet employed,
    // missing punch, or a genuine no-show. Returning zero would be numerically
    // identical and semantically a lie, and the lie is the dangerous kind: a
    // no-show and a public holiday would both read as a clean day.
    expect(classifyArrival(null, POLICY)).toBe('NO_ARRIVAL');
    expect(arrivalPenaltyUnits('NO_ARRIVAL', DEFAULT_PENALTY_POLICY)).toBeNull();
  });

  it('11b. and the consequence DEFERS rather than settling at zero', () => {
    const result = computeConsequence({
      arrival: 'NO_ARRIVAL', shortfall: true, policy: DEFAULT_PENALTY_POLICY,
    });
    expect(result.outcome).toBe('DEFER_TO_CONTEXT');
    expect(maySettle(result)).toBe(false);
    expect(result.reasons).toContain('DEFER_TO_CONTEXT');
    // Every number stays zero, so a caller ignoring `outcome` under-charges
    // rather than over-charges -- but it must not settle on this.
    expect(result.totalUnits).toBe(0);
  });

  it('11c. a real arrival always reaches a verdict', () => {
    for (const arrival of ['ON_TIME', 'FLEXI', 'LATE', 'HALF_DAY_ARRIVAL', 'FULL_DAY_ABSENCE'] as const) {
      const r = computeConsequence({ arrival, shortfall: false, policy: DEFAULT_PENALTY_POLICY });
      expect(r.outcome).toBe('SETTLED');
      expect(maySettle(r)).toBe(true);
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('expected completion', () => {
  it('12. management’s worked examples, exactly', () => {
    const cases: Array<[string, string]> = [
      ['09:00', '18:30'],
      ['09:30', '18:30'],
      ['10:00', '19:00'],
      ['10:30', '19:30'],
      ['10:31', '19:31'],
    ];
    for (const [arrive, expected] of cases) {
      expect(expectedCompletionMinutes(at(arrive), POLICY, REQUIRED)).toBe(at(expected));
    }
  });

  it('13. ARRIVING EARLY DOES NOT LET YOU LEAVE EARLY', () => {
    // The clock does not start before the company day does. Without the max,
    // an 08:00 arrival could leave at 17:00.
    expect(expectedCompletionMinutes(at('08:00'), POLICY, REQUIRED)).toBe(at('18:30'));
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('presence', () => {
  it('14. BREAKS DO NOT REDUCE OFFICE PRESENCE', () => {
    // 09:30 to 18:30 with a 45-minute lunch is nine hours of presence.
    // Management settled this explicitly; conflating it with effective work
    // would fail everybody who eats.
    expect(presenceMinutes(at('09:30'), at('18:30'))).toBe(540);
    expect(hasPresenceShortfall(540, REQUIRED)).toBe(false);
  });

  it('15. one minute short is short', () => {
    expect(presenceMinutes(at('09:30'), at('18:29'))).toBe(539);
    expect(hasPresenceShortfall(539, REQUIRED)).toBe(true);
  });

  it('16. a late arrival completing nine hours has no shortfall', () => {
    expect(hasPresenceShortfall(presenceMinutes(at('10:31'), at('19:31')), REQUIRED)).toBe(false);
  });

  it('17. an unknown span is not a shortfall', () => {
    // Absent evidence is not evidence of a short day.
    expect(hasPresenceShortfall(null, REQUIRED)).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('stacking and the daily cap', () => {
  const c = (arrival: any, shortfall: boolean) =>
    computeConsequence({ arrival, shortfall, policy: DEFAULT_PENALTY_POLICY });

  it('18. a clean day costs nothing', () => {
    expect(c('ON_TIME', false).totalUnits).toBe(0);
    expect(c('FLEXI', false).totalUnits).toBe(0);
  });

  it('19. late only = 3 units (1/2 day)', () => {
    expect(c('LATE', false).totalUnits).toBe(3);
  });

  it('20. shortfall only = 2 units (1/3 day)', () => {
    expect(c('ON_TIME', true).totalUnits).toBe(2);
  });

  it('21. LATE + SHORTFALL = 5 UNITS, WHICH IS 5/6', () => {
    // The headline rule, and the one floats cannot represent.
    const result = c('LATE', true);
    expect(result.totalUnits).toBe(5);
    expect(unitsAsDayLabel(result.totalUnits)).toBe('5/6');
    expect(result.capped).toBe(false);
  });

  it('22. THE CAP HOLDS AFTER TWO O’CLOCK', () => {
    // Six for the lost day plus two for the shortfall is eight, and no single
    // day may cost more than one day.
    const result = c('FULL_DAY_ABSENCE', true);
    expect(result.rawUnits).toBe(8);
    expect(result.totalUnits).toBe(6);
    expect(result.capped).toBe(true);
    expect(result.reasons).toContain('DAILY_MAXIMUM_APPLIED');
  });

  it('23. no combination ever exceeds one day', () => {
    for (const arrival of ['ON_TIME', 'FLEXI', 'LATE', 'HALF_DAY_ARRIVAL', 'FULL_DAY_ABSENCE'] as const) {
      for (const shortfall of [true, false]) {
        expect(c(arrival, shortfall).totalUnits).toBeLessThanOrEqual(UNITS_PER_DAY);
      }
    }
  });

  it('24. the raw total is kept, so the cap is visible not implied', () => {
    const result = c('HALF_DAY_ARRIVAL', true);
    expect(result.arrivalUnits).toBe(3);
    expect(result.shortfallUnits).toBe(2);
    expect(result.rawUnits).toBe(5);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('settlement never touches emergency leave', () => {
  it('25. management’s worked example: 5 units against 3 available', () => {
    const s = settle(5, 3);
    expect(s.casualLeaveUnits).toBe(3);
    expect(s.unpaidUnits).toBe(2);
    expect(s.emergencyLeaveUnits).toBe(0);
  });

  it('26. EMERGENCY LEAVE IS NEVER CONSUMED, EVEN WHEN AVAILABLE', () => {
    // Emergency leave is applied for and approved. It is not something the
    // system spends because somebody was forty minutes late.
    for (const penalty of [1, 2, 3, 5, 6]) {
      for (const cl of [0, 1, 3, 6, 60]) {
        expect(settle(penalty, cl).emergencyLeaveUnits).toBe(0);
      }
    }
  });

  it('27. an exhausted balance makes the whole penalty unpaid', () => {
    expect(settle(6, 0)).toEqual({ casualLeaveUnits: 0, unpaidUnits: 6, emergencyLeaveUnits: 0 });
  });

  it('28. a sufficient balance leaves nothing unpaid', () => {
    expect(settle(3, 12)).toEqual({ casualLeaveUnits: 3, unpaidUnits: 0, emergencyLeaveUnits: 0 });
  });

  it('29. units in, units out — nothing fractional is accepted', () => {
    expect(() => settle(2.5, 6)).toThrow(/whole number of sixths/);
    expect(() => settle(3, -1)).toThrow(/whole number of sixths/);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the financial year', () => {
  it('30. April starts it; January belongs to the year before', () => {
    expect(financialYearOf(new Date(Date.UTC(2026, 3, 1)))).toBe(2026);
    expect(financialYearOf(new Date(Date.UTC(2026, 2, 31)))).toBe(2025);
    expect(financialYearOf(new Date(Date.UTC(2027, 0, 15)))).toBe(2026);
    expect(financialYearLabel(new Date(Date.UTC(2027, 0, 15)))).toBe('2026-27');
  });

  it('31. month spans are inclusive of both ends', () => {
    expect(inclusiveMonthSpan(new Date(Date.UTC(2026, 3, 1)), new Date(Date.UTC(2026, 3, 30)))).toBe(1);
    expect(inclusiveMonthSpan(new Date(Date.UTC(2026, 3, 1)), new Date(Date.UTC(2027, 2, 31)))).toBe(12);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('casual leave accrues; emergency leave does not', () => {
  const march = new Date(Date.UTC(2027, 2, 31)); // end of FY 2026-27
  const joined = (m: number) => new Date(Date.UTC(2026, m, 1));

  it('31b. an ordinary accrual is RESOLVED', () => {
    const a = accrue({
      joiningDate: joined(3), lastWorkingDate: null, category: 'CONFIRMED', asOf: march,
    });
    expect(a.resolution).toBe('RESOLVED');
    expect(isEntitlementKnown(a)).toBe(true);
  });

  it('32. MANAGEMENT’S PRORATION TABLE, EXACTLY', () => {
    const expected: Array<[number, number]> = [
      [3, 12], // April
      [4, 11], // May
      [5, 10], // June
      [6, 9], // July
    ];
    for (const [month, days] of expected) {
      const a = accrue({
        joiningDate: joined(month), lastWorkingDate: null,
        category: 'CONFIRMED', asOf: march,
      });
      expect(a.casualLeaveUnits).toBe(days * UNITS_PER_DAY);
      expect(a.emergencyLeaveUnits).toBe(2 * UNITS_PER_DAY);
    }
  });

  it('32b. A LONG-TENURED EMPLOYEE GETS THIS YEAR, NOT EVERY YEAR', () => {
    // THE GAP EVERY OTHER TEST IN THIS FILE MISSED. Every accrual case above
    // uses a joining date INSIDE the current financial year, where
    // max(joining, fyStart) and joining are the same date -- so none of them
    // could tell the two apart. Most of the company joined before this year
    // began, which makes the untested path the COMMON path.
    //
    // Dropping the fyStart floor gives somebody who joined in June 2024 a span
    // of 34 months and therefore 34 casual leaves, against a true entitlement
    // of 12. Last year's accrual belongs to last year's balance.
    const a = accrue({
      joiningDate: new Date(Date.UTC(2024, 5, 1)),
      lastWorkingDate: null,
      category: 'CONFIRMED',
      asOf: march,
    });
    expect(a.eligibleMonths).toBe(12);
    expect(a.casualLeaveUnits).toBe(12 * UNITS_PER_DAY);
    expect(a.casualLeaveUnits).not.toBe(34 * UNITS_PER_DAY);
  });

  it('32c. mid-year, a long-tenured employee has accrued only to date', () => {
    // April through September of THIS year, not since they joined.
    const a = accrue({
      joiningDate: new Date(Date.UTC(2023, 0, 9)),
      lastWorkingDate: null,
      category: 'CONFIRMED',
      asOf: new Date(Date.UTC(2026, 8, 15)),
    });
    expect(a.eligibleMonths).toBe(6);
    expect(a.casualLeaveUnits).toBe(6 * UNITS_PER_DAY);
  });

  it('32d. a long-tenured leaver accrues from April to their last day', () => {
    // Both bounds active at once: the floor from the financial year, the
    // ceiling from the leaving date.
    const a = accrue({
      joiningDate: new Date(Date.UTC(2022, 10, 3)),
      lastWorkingDate: new Date(Date.UTC(2026, 6, 31)),
      category: 'CONFIRMED',
      asOf: march,
    });
    expect(a.eligibleMonths).toBe(4); // April, May, June, July
  });

  it('33. AN APRIL JOINER CANNOT SPEND TWELVE LEAVES IN APRIL', () => {
    // The sentence that shapes this whole module.
    const april = accrue({
      joiningDate: joined(3), lastWorkingDate: null,
      category: 'CONFIRMED', asOf: new Date(Date.UTC(2026, 3, 20)),
    });
    expect(april.eligibleMonths).toBe(1);
    expect(april.casualLeaveUnits).toBe(UNITS_PER_DAY); // one day, not twelve
  });

  it('34. the joining month itself counts', () => {
    const a = accrue({
      joiningDate: new Date(Date.UTC(2026, 5, 28)), lastWorkingDate: null,
      category: 'CONFIRMED', asOf: new Date(Date.UTC(2026, 5, 30)),
    });
    expect(a.eligibleMonths).toBe(1);
  });

  it('35. EMERGENCY LEAVE IS NOT PRORATED', () => {
    // A December joiner still gets both. An emergency does not scale with
    // tenure.
    const dec = accrue({
      joiningDate: joined(11), lastWorkingDate: null,
      category: 'CONFIRMED', asOf: march,
    });
    expect(dec.casualLeaveUnits).toBe(4 * UNITS_PER_DAY); // Dec-Mar
    expect(dec.emergencyLeaveUnits).toBe(2 * UNITS_PER_DAY);
  });

  it('36. probation and interns get casual leave and no emergency leave', () => {
    for (const category of ['PROBATION', 'INTERN'] as const) {
      const a = accrue({ joiningDate: joined(3), lastWorkingDate: null, category, asOf: march });
      expect(a.casualLeaveUnits).toBe(12 * UNITS_PER_DAY);
      expect(a.emergencyLeaveUnits).toBe(0);
    }
  });

  it('37. ACCRUAL STOPS AT THE LAST WORKING DATE', () => {
    // Continuing to accrue for a leaver is how a final settlement overpays.
    const a = accrue({
      joiningDate: joined(3), lastWorkingDate: new Date(Date.UTC(2026, 8, 30)),
      category: 'CONFIRMED', asOf: march,
    });
    expect(a.eligibleMonths).toBe(6); // April-September
  });

  it('38. A MISSING JOINING DATE IS UNRESOLVED, NOT A VALID ZERO', () => {
    // Treating it as "joined in April" would hand a full year to whoever has
    // the worst master data. But a bare zero is equally wrong in the other
    // direction: analytics would read it as a real entitlement of nothing.
    // "We cannot say" and "nothing" are different facts.
    const a = accrue({
      joiningDate: null, lastWorkingDate: null, category: 'CONFIRMED', asOf: march,
    });
    expect(a.resolution).toBe('UNRESOLVED');
    expect(a.unresolvedReasons).toContain('MISSING_JOINING_DATE');
    expect(isEntitlementKnown(a)).toBe(false);
    expect(a.casualLeaveUnits).toBe(0);
    expect(a.warnings).toContain('MISSING_JOINING_DATE');
  });

  it('39. CONSULTANT IS UNRESOLVED POLICY, NOT A ZERO ENTITLEMENT', () => {
    // Nobody has ruled on a consultant leave policy. Reporting zero as though
    // it were the answer would let a policy nobody wrote become the policy.
    expect(isPolicyRuled('CONSULTANT')).toBe(false);
    const a = accrue({
      joiningDate: joined(3), lastWorkingDate: null, category: 'CONSULTANT', asOf: march,
    });
    expect(a.resolution).toBe('UNRESOLVED');
    expect(a.unresolvedReasons).toContain('NO_POLICY_FOR_CATEGORY');
    expect(isEntitlementKnown(a)).toBe(false);
    expect(a.warnings).toContain('NO_LEAVE_POLICY_FOR_CONSULTANT');
  });

  it('39b. two unknowns are both reported, not collapsed to one', () => {
    // A consultant with no joining date is unresolved twice over, and fixing
    // one does not make the answer knowable.
    const a = accrue({
      joiningDate: null, lastWorkingDate: null, category: 'CONSULTANT', asOf: march,
    });
    expect(a.unresolvedReasons).toEqual(
      expect.arrayContaining(['NO_POLICY_FOR_CATEGORY', 'MISSING_JOINING_DATE']),
    );
  });

  it('40. JOINING LATER IS A RESOLVED ZERO — we know exactly why', () => {
    // The contrast that makes UNRESOLVED meaningful. Nothing is missing here:
    // the employee had not joined yet, so zero is the correct answer and may
    // be settled against.
    const a = accrue({
      joiningDate: new Date(Date.UTC(2027, 0, 1)), lastWorkingDate: null,
      category: 'CONFIRMED', asOf: new Date(Date.UTC(2026, 5, 1)),
    });
    expect(a.resolution).toBe('RESOLVED');
    expect(a.unresolvedReasons).toEqual([]);
    expect(isEntitlementKnown(a)).toBe(true);
    expect(a.casualLeaveUnits).toBe(0);
  });

  it('41. a balance never goes negative', () => {
    const a = accrue({
      joiningDate: joined(3), lastWorkingDate: null, category: 'CONFIRMED',
      asOf: new Date(Date.UTC(2026, 3, 20)),
    });
    expect(availableCasualLeaveUnits(a, 60)).toBe(0);
  });

  it('42. the confirmed-employee entitlement is 12 CL + 2 EL', () => {
    expect(ENTITLEMENT_BY_CATEGORY.CONFIRMED.casualLeaveUnitsPerMonth).toBe(6);
    expect(ENTITLEMENT_BY_CATEGORY.CONFIRMED.emergencyLeaveUnitsPerYear).toBe(12);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('employment eligibility', () => {
  const join = new Date(Date.UTC(2026, 5, 15));
  const leave = new Date(Date.UTC(2026, 8, 30));

  it('43. a day before joining is not attendance at all', () => {
    expect(employmentEligibility(new Date(Date.UTC(2026, 5, 14)), join, null)).toBe('BEFORE_JOINING');
  });

  it('44. a day after leaving likewise', () => {
    expect(employmentEligibility(new Date(Date.UTC(2026, 9, 1)), join, leave)).toBe('AFTER_LEAVING');
  });

  it('45. BOTH BOUNDARY DAYS ARE WORKING DAYS', () => {
    expect(employmentEligibility(join, join, leave)).toBe('ELIGIBLE');
    expect(employmentEligibility(leave, join, leave)).toBe('ELIGIBLE');
  });

  it('46. an unknown joining date is unanswerable, not eligible', () => {
    // Answering in either direction is worse than reporting the gap.
    expect(employmentEligibility(new Date(Date.UTC(2026, 5, 20)), null, null))
      .toBe('UNKNOWN_JOINING_DATE');
  });

  it('47. a current employee has no upper bound', () => {
    expect(employmentEligibility(new Date(Date.UTC(2030, 0, 1)), join, null)).toBe('ELIGIBLE');
  });
});
