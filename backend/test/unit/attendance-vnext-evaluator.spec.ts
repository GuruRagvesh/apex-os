import {
  CONTEXT_RULES,
  evaluateDay,
  statusFor,
  validatePolicy,
  type EvaluationContext,
  type ResolvedPolicy,
} from '../../src/modules/platform/attendance/vnext/vnext-evaluator';
import {
  classifyDifference,
  runShadow,
  type ShadowDay,
} from '../../src/modules/platform/attendance/vnext/shadow-balance';
import { minutesOfDay } from '../../src/modules/platform/attendance/vnext/attendance-units';

/**
 * The VNext evaluator and its shadow run.
 *
 * The evaluator's job is not really arithmetic -- that is proven elsewhere. Its
 * job is to refuse to do arithmetic on a day that has not earned it, and most
 * of these tests are about that refusal.
 */

const POLICY: ResolvedPolicy = {
  officialStart: '09:30',
  flexiUntil: '10:30',
  lateUntil: '11:30',
  halfDayUntil: '14:00',
  requiredPresenceMinutes: 540,
  lateLoginPenaltyUnits: 3,
  halfDayArrivalPenaltyUnits: 3,
  presenceShortfallPenaltyUnits: 2,
  fullDayPenaltyUnits: 6,
  dailyMaximumPenaltyUnits: 6,
  policyKey: 'attendance-standard',
  policyVersion: 4,
  halfDay: {
    firstHalfInEarliest: '09:30',
    firstHalfInLatest: '10:30',
    firstHalfRequiredPresenceMinutes: 240,
    secondHalfInEarliest: '14:00',
    secondHalfInLatest: '14:30',
    secondHalfOutTime: '18:30',
  },
};

const at = (hhmm: string) => minutesOfDay(hhmm)!;
const DATE = new Date(Date.UTC(2026, 5, 15));

const ctx = (over: Partial<EvaluationContext> = {}): EvaluationContext => ({
  userId: 'u1',
  businessDate: DATE,
  joiningDate: new Date(Date.UTC(2025, 0, 1)),
  lastWorkingDate: null,
  employmentCategory: 'CONFIRMED',
  isHoliday: false,
  isWeeklyOff: false,
  approvedLeave: null,
  halfDaySession: null,
  authoritativeCorrection: null,
  punchInMinutes: at('09:30'),
  punchOutMinutes: at('18:30'),
  evidenceConflict: false,
  policy: POLICY,
  availableCasualLeaveUnits: 12,
  ...over,
});

// ════════════════════════════════════════════════════════════════════════════
describe('policy must be readable before anything is classified', () => {
  it('1. a missing policy is a configuration error, not an absence', () => {
    const r = evaluateDay(ctx({ policy: null }));
    expect(r.resolution).toBe('UNRESOLVED');
    expect(r.status).toBe('UNRESOLVED_CONFIGURATION');
    expect(r.reasonCodes).toContain('POLICY_MISSING');
    expect(r.cappedPenaltyUnits).toBe(0);
  });

  it('2. an out-of-order ladder is refused, never guessed around', () => {
    // A late band ending before the flexi window would classify everybody as a
    // half day, silently.
    const r = evaluateDay(ctx({ policy: { ...POLICY, flexiUntil: '12:00' } }));
    expect(r.reasonCodes).toContain('ARRIVAL_LADDER_OUT_OF_ORDER');
    expect(r.resolution).toBe('UNRESOLVED');
  });

  it('3. the ladder is start <= flexi < late < halfDay', () => {
    expect(validatePolicy(POLICY)).toEqual([]);
    // Equal start and flexi is legal: a company with no flexi window.
    expect(validatePolicy({ ...POLICY, officialStart: '10:30' })).toEqual([]);
    expect(validatePolicy({ ...POLICY, lateUntil: '10:30' }))
      .toContain('ARRIVAL_LADDER_OUT_OF_ORDER');
  });

  it('4. missing penalty units are a configuration error', () => {
    expect(validatePolicy({ ...POLICY, lateLoginPenaltyUnits: undefined as any }))
      .toContain('PENALTY_UNITS_MISSING');
    expect(validatePolicy({ ...POLICY, requiredPresenceMinutes: 0 }))
      .toContain('REQUIRED_PRESENCE_MISSING');
  });

  it('5. NOTHING IS DEFAULTED — the policy supplies every value', () => {
    // A custom policy must actually change the answer, or the evaluator is
    // reading constants it hardcoded.
    const custom: ResolvedPolicy = {
      ...POLICY, lateLoginPenaltyUnits: 1, presenceShortfallPenaltyUnits: 1,
      halfDayArrivalPenaltyUnits: 2, fullDayPenaltyUnits: 4, dailyMaximumPenaltyUnits: 4,
    };
    const late = evaluateDay(ctx({ policy: custom, punchInMinutes: at('11:00') }));
    expect(late.arrivalPenaltyUnits).toBe(1);

    const half = evaluateDay(ctx({
      policy: custom, punchInMinutes: at('12:00'), punchOutMinutes: at('21:00'),
    }));
    expect(half.arrivalPenaltyUnits).toBe(2);

    const full = evaluateDay(ctx({
      policy: custom, punchInMinutes: at('15:00'), punchOutMinutes: at('18:00'),
    }));
    expect(full.arrivalPenaltyUnits).toBe(4);
    expect(full.cappedPenaltyUnits).toBe(4); // custom cap, not 6
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('context precedence', () => {
  it('6. the order is explicit and inspectable', () => {
    expect(CONTEXT_RULES.map((r) => r.code)).toEqual([
      'CONFIGURATION',
      'EMPLOYMENT',
      'CALENDAR',
      'FULL_DAY_LEAVE',
      'HALF_DAY_LEAVE',
      'AUTHORITATIVE_CORRECTION',
      'EVIDENCE_CONFLICT',
      'MISSING_EVIDENCE',
    ]);
  });

  it('7. NOT EMPLOYED, NEVER ABSENT', () => {
    // The defect the Stage 2 audit went looking for.
    const before = evaluateDay(ctx({ joiningDate: new Date(Date.UTC(2026, 8, 1)) }));
    expect(before.status).toBe('NOT_EMPLOYED');
    expect(before.resolution).toBe('DEFERRED');
    expect(before.cappedPenaltyUnits).toBe(0);

    const after = evaluateDay(ctx({ lastWorkingDate: new Date(Date.UTC(2026, 4, 1)) }));
    expect(after.status).toBe('NOT_EMPLOYED');
  });

  it('8. the joining day itself is a working day', () => {
    expect(evaluateDay(ctx({ joiningDate: DATE })).status).not.toBe('NOT_EMPLOYED');
  });

  it('9. a missing joining date is unresolved master data', () => {
    const r = evaluateDay(ctx({ joiningDate: null }));
    expect(r.resolution).toBe('UNRESOLVED');
    expect(r.reasonCodes).toContain('MISSING_JOINING_DATE');
  });

  it('10. EMPLOYMENT OUTRANKS THE CALENDAR', () => {
    // Somebody who had not joined has no attendance to classify, holiday or
    // not. Reporting HOLIDAY would imply they were entitled to it.
    const r = evaluateDay(ctx({
      joiningDate: new Date(Date.UTC(2026, 8, 1)), isHoliday: true,
    }));
    expect(r.status).toBe('NOT_EMPLOYED');
  });

  it('11. THE CALENDAR OUTRANKS LEAVE, so nobody spends leave on a holiday', () => {
    const r = evaluateDay(ctx({ isHoliday: true, approvedLeave: 'FULL_DAY_PAID' }));
    expect(r.status).toBe('HOLIDAY');
  });

  it('12. holiday and weekly off both defer with no consequence', () => {
    for (const [over, status] of [
      [{ isHoliday: true }, 'HOLIDAY'],
      [{ isWeeklyOff: true }, 'WEEKLY_OFF'],
    ] as const) {
      const r = evaluateDay(ctx({ ...over, punchInMinutes: null, punchOutMinutes: null }));
      expect(r.status).toBe(status);
      expect(r.resolution).toBe('DEFERRED');
      expect(r.cappedPenaltyUnits).toBe(0);
    }
  });

  it('13. LEAVE OUTRANKS EVIDENCE — approved absence explains a missing punch', () => {
    const r = evaluateDay(ctx({
      approvedLeave: 'FULL_DAY_PAID', punchInMinutes: null, punchOutMinutes: null,
    }));
    expect(r.status).toBe('LEAVE');
    expect(r.resolution).toBe('DEFERRED');
    expect(r.reasonCodes).not.toContain('MISSING_PUNCH');
  });

  it('14. an approved half day never reaches the full-day ladder', () => {
    // Scoring it there would charge somebody for arriving at two o'clock on a
    // day they were approved to arrive at two o'clock, and then charge them
    // again for the shortfall the approval created.
    const r = evaluateDay(ctx({
      approvedLeave: 'HALF_DAY_PAID', halfDaySession: 'SECOND_HALF',
      punchInMinutes: at('14:00'), punchOutMinutes: at('18:30'),
    }));
    expect(r.status).toBe('HALF_DAY');
    expect(r.arrivalClassification).toBeNull();
    expect(r.cappedPenaltyUnits).toBe(0);
  });

  it('15. conflicting evidence stops everything', () => {
    const r = evaluateDay(ctx({ evidenceConflict: true }));
    expect(r.resolution).toBe('CONFLICT');
    expect(r.status).toBe('NEEDS_REVIEW');
    expect(r.cappedPenaltyUnits).toBe(0);
  });

  it('16. A MISSING PUNCH IS NEVER AN AUTOMATIC DEDUCTION', () => {
    // The single most dangerous thing this code could do. An evidence failure
    // and a no-show look identical here, and this system cannot tell them
    // apart with enough confidence to move money.
    for (const over of [
      { punchInMinutes: null },
      { punchOutMinutes: null },
      { punchInMinutes: null, punchOutMinutes: null },
    ]) {
      const r = evaluateDay(ctx(over));
      expect(r.resolution).toBe('UNRESOLVED');
      expect(r.status).toBe('MISSING_PUNCH');
      expect(r.cappedPenaltyUnits).toBe(0);
      expect(r.unpaidUnits).toBe(0);
    }
  });

  it('17. an authoritative correction supplies the missing punch', () => {
    const r = evaluateDay(ctx({
      punchInMinutes: null, punchOutMinutes: null,
      authoritativeCorrection: { punchInMinutes: at('09:30'), punchOutMinutes: at('18:30') },
    }));
    expect(r.resolution).toBe('RESOLVED');
    expect(r.reasonCodes).toContain('AUTHORITATIVE_CORRECTION_APPLIED');
  });

  it('18. a correction OUTRANKS raw evidence', () => {
    const r = evaluateDay(ctx({
      punchInMinutes: at('11:00'), // raw says late
      authoritativeCorrection: { punchInMinutes: at('09:30'), punchOutMinutes: at('18:30') },
    }));
    expect(r.arrivalClassification).toBe('ON_TIME');
    expect(r.cappedPenaltyUnits).toBe(0);
  });

  it('19. an impossible span is a conflict, not a shortfall', () => {
    const r = evaluateDay(ctx({ punchInMinutes: at('18:00'), punchOutMinutes: at('09:00') }));
    expect(r.resolution).toBe('CONFLICT');
    expect(r.reasonCodes).toContain('IMPOSSIBLE_PRESENCE');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('a resolved working day', () => {
  it('20. on time and complete costs nothing', () => {
    const r = evaluateDay(ctx());
    expect(r.resolution).toBe('RESOLVED');
    expect(r.status).toBe('PRESENT');
    expect(r.cappedPenaltyUnits).toBe(0);
    expect(r.presenceMinutes).toBe(540);
  });

  it('21. late but complete = 3 units', () => {
    const r = evaluateDay(ctx({ punchInMinutes: at('11:00'), punchOutMinutes: at('20:00') }));
    expect(r.arrivalPenaltyUnits).toBe(3);
    expect(r.shortfallPenaltyUnits).toBe(0);
    expect(r.cappedPenaltyUnits).toBe(3);
  });

  it('22. late AND short = 5 units', () => {
    const r = evaluateDay(ctx({ punchInMinutes: at('11:00'), punchOutMinutes: at('18:00') }));
    expect(r.cappedPenaltyUnits).toBe(5);
    expect(r.casualLeaveUnitsToConsume).toBe(5);
  });

  it('23. half-day arrival AND short = 5 units', () => {
    const r = evaluateDay(ctx({ punchInMinutes: at('12:00'), punchOutMinutes: at('18:00') }));
    expect(r.status).toBe('HALF_DAY');
    expect(r.cappedPenaltyUnits).toBe(5);
  });

  it('24. after the cutoff, 6 + 2 is capped at 6', () => {
    const r = evaluateDay(ctx({ punchInMinutes: at('15:00'), punchOutMinutes: at('18:00') }));
    expect(r.rawPenaltyUnits).toBe(8);
    expect(r.cappedPenaltyUnits).toBe(6);
    expect(r.reasonCodes).toContain('DAILY_MAXIMUM_APPLIED');
  });

  it('25. expected completion follows the arrival', () => {
    expect(evaluateDay(ctx({ punchInMinutes: at('08:00') })).expectedCompletionMinutes)
      .toBe(at('18:30'));
    expect(evaluateDay(ctx({
      punchInMinutes: at('10:00'), punchOutMinutes: at('19:00'),
    })).expectedCompletionMinutes).toBe(at('19:00'));
  });

  it('26. AN UNKNOWN LEAVE BALANCE REFUSES TO SETTLE', () => {
    // Null is not zero. Zero settles the whole penalty as unpaid; null means we
    // do not know, and guessing here moves money.
    const r = evaluateDay(ctx({
      punchInMinutes: at('11:00'), punchOutMinutes: at('18:00'),
      availableCasualLeaveUnits: null,
    }));
    expect(r.resolution).toBe('UNRESOLVED');
    expect(r.reasonCodes).toContain('UNRESOLVED_LEAVE_BALANCE');
    expect(r.cappedPenaltyUnits).toBe(5); // the penalty IS known
    expect(r.casualLeaveUnitsToConsume).toBe(0); // it just cannot be settled
  });

  it('27. a zero balance settles entirely as unpaid', () => {
    const r = evaluateDay(ctx({
      punchInMinutes: at('11:00'), punchOutMinutes: at('18:00'),
      availableCasualLeaveUnits: 0,
    }));
    expect(r.resolution).toBe('RESOLVED');
    expect(r.casualLeaveUnitsToConsume).toBe(0);
    expect(r.unpaidUnits).toBe(5);
  });

  it('28. statuses are the ones a register would show', () => {
    expect(statusFor('ON_TIME', false)).toBe('PRESENT');
    expect(statusFor('ON_TIME', true)).toBe('PRESENT_SHORT');
    expect(statusFor('LATE', false)).toBe('LATE');
    expect(statusFor('HALF_DAY_ARRIVAL', false)).toBe('HALF_DAY');
    expect(statusFor('FULL_DAY_ABSENCE', false)).toBe('ABSENT');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the shadow run carries the balance forward', () => {
  const workingDay = (day: number, inAt: string, outAt: string): ShadowDay => ({
    context: {
      userId: 'u1',
      businessDate: new Date(Date.UTC(2026, 4, day)),
      joiningDate: new Date(Date.UTC(2025, 0, 1)),
      lastWorkingDate: null,
      employmentCategory: 'CONFIRMED',
      isHoliday: false,
      isWeeklyOff: false,
      approvedLeave: null,
      halfDaySession: null,
      authoritativeCorrection: null,
      punchInMinutes: at(inAt),
      punchOutMinutes: at(outAt),
      evidenceConflict: false,
      policy: POLICY,
    },
  });

  const run = (days: ShadowDay[], over: any = {}) =>
    runShadow({
      userId: 'u1',
      joiningDate: new Date(Date.UTC(2025, 0, 1)),
      lastWorkingDate: null,
      employmentCategory: 'CONFIRMED',
      officiallyConsumedUnits: 0,
      days,
      ...over,
    });

  it('29. THE SAME UNITS ARE NEVER SPENT TWICE', () => {
    // Evaluate independently and each day sees the opening balance: three
    // 3-unit penalties consume 9 units out of 6. Every day individually
    // correct, the total impossible -- and the error runs in the employee's
    // favour, which is the direction nobody checks.
    //
    // May 2026 for a 2025 joiner: 2 months accrued (April, May) = 12 units.
    const result = run([
      workingDay(4, '11:00', '20:00'),  // late, complete -> 3
      workingDay(10, '11:00', '20:00'), // late, complete -> 3
      workingDay(20, '11:00', '20:00'), // late, complete -> 3
    ]);

    expect(result.days.map((d) => d.result.cappedPenaltyUnits)).toEqual([3, 3, 3]);
    expect(result.days.map((d) => d.openingUnits)).toEqual([12, 9, 6]);
    expect(result.days.map((d) => d.closingUnits)).toEqual([9, 6, 3]);
    expect(result.totalCasualLeaveUnits).toBe(9);
    expect(result.totalUnpaidUnits).toBe(0);
  });

  it('30. once the balance is gone, the rest becomes unpaid', () => {
    const days = [4, 6, 8, 10, 12].map((d) => workingDay(d, '11:00', '20:00'));
    const result = run(days, { officiallyConsumedUnits: 6 }); // 12 accrued - 6 spent = 6

    expect(result.days.map((d) => d.result.casualLeaveUnitsToConsume)).toEqual([3, 3, 0, 0, 0]);
    expect(result.days.map((d) => d.result.unpaidUnits)).toEqual([0, 0, 3, 3, 3]);
    expect(result.totalCasualLeaveUnits).toBe(6);
    expect(result.totalUnpaidUnits).toBe(9);
  });

  it('31. days are walked in order even when handed over shuffled', () => {
    const result = run([
      workingDay(20, '11:00', '20:00'),
      workingDay(4, '11:00', '20:00'),
      workingDay(10, '11:00', '20:00'),
    ]);
    expect(result.days.map((d) => d.businessDate.getUTCDate())).toEqual([4, 10, 20]);
    expect(result.days.map((d) => d.openingUnits)).toEqual([12, 9, 6]);
  });

  it('32. FUTURE ACCRUAL CANNOT BE SPENT EARLY', () => {
    // A penalty in April cannot spend the unit that accrues in May. Computing
    // the balance once from the end of the period would hand every early-month
    // penalty the whole year's entitlement.
    const april = runShadow({
      userId: 'u1',
      joiningDate: new Date(Date.UTC(2026, 3, 1)), // joined this April
      lastWorkingDate: null,
      employmentCategory: 'CONFIRMED',
      officiallyConsumedUnits: 0,
      days: [{
        context: { ...workingDay(4, '11:00', '20:00').context,
          businessDate: new Date(Date.UTC(2026, 3, 4)),
          joiningDate: new Date(Date.UTC(2026, 3, 1)) },
      }],
    });
    // One month accrued = 6 units, not twelve months' worth.
    expect(april.days[0].openingUnits).toBe(6);
  });

  it('33. accrual becoming available later IS reflected', () => {
    const joined = new Date(Date.UTC(2026, 3, 1));
    const day = (m: number, d: number): ShadowDay => ({
      context: { ...workingDay(1, '09:30', '18:30').context,
        businessDate: new Date(Date.UTC(2026, m, d)), joiningDate: joined },
    });
    const result = runShadow({
      userId: 'u1', joiningDate: joined, lastWorkingDate: null,
      employmentCategory: 'CONFIRMED', officiallyConsumedUnits: 0,
      days: [day(3, 10), day(4, 10), day(5, 10)],
    });
    // April 6, May 12, June 18 -- accruing a day a month.
    expect(result.days.map((d) => d.openingUnits)).toEqual([6, 12, 18]);
  });

  it('34. AN UNRESOLVED DAY SPENDS NOTHING', () => {
    // A day awaiting a human decision must not quietly consume leave while it
    // waits.
    const missing: ShadowDay = {
      context: { ...workingDay(4, '11:00', '20:00').context, punchInMinutes: null },
    };
    const result = run([missing, workingDay(10, '11:00', '20:00')]);
    expect(result.days[0].result.resolution).toBe('UNRESOLVED');
    expect(result.days[0].closingUnits).toBe(12); // untouched
    expect(result.days[1].openingUnits).toBe(12);
    expect(result.totalCasualLeaveUnits).toBe(3);
  });

  it('34b. A LEDGER THAT DOES NOT RECONCILE SAYS SO', () => {
    // Official consumption exceeding anything that ever accrued. The balance is
    // clamped at zero because a negative entitlement is not a balance -- but
    // clamping silently would present a reconciled-looking number over a ledger
    // that does not reconcile.
    const result = run([workingDay(4, '11:00', '20:00')], {
      officiallyConsumedUnits: 99,
    });
    expect(result.days[0].openingUnits).toBe(0);
    expect(result.days[0].balanceInconsistency).toBe(true);
    expect(result.days[0].result.reasonCodes).toContain('LEAVE_BALANCE_INCONSISTENCY');
    // Clamped, so the whole penalty lands as unpaid rather than throwing.
    expect(result.days[0].result.unpaidUnits).toBe(3);
  });

  it('34c. a reconciling ledger is not flagged', () => {
    const result = run([workingDay(4, '11:00', '20:00')], { officiallyConsumedUnits: 6 });
    expect(result.days[0].balanceInconsistency).toBe(false);
    expect(result.days[0].result.reasonCodes).not.toContain('LEAVE_BALANCE_INCONSISTENCY');
  });

  it('35. an unreadable official ledger refuses the whole run', () => {
    const result = run([workingDay(4, '11:00', '20:00')], {
      officiallyConsumedUnits: null,
    });
    expect(result.unresolvedReason).toBe('OFFICIAL_LEAVE_CONSUMPTION_UNKNOWN');
    expect(result.days[0].result.resolution).toBe('UNRESOLVED');
    expect(result.totalCasualLeaveUnits).toBe(0);
  });

  it('36. an unresolved employment category refuses the whole run', () => {
    const result = run([workingDay(4, '11:00', '20:00')], { employmentCategory: null });
    expect(result.unresolvedReason).toBe('EMPLOYMENT_CATEGORY_UNRESOLVED');
    expect(result.totalCasualLeaveUnits).toBe(0);
  });

  it('37. a consultant cannot be settled against an unruled policy', () => {
    const result = run([workingDay(4, '11:00', '20:00')], {
      employmentCategory: 'CONSULTANT',
    });
    expect(result.days[0].openingUnits).toBeNull();
    expect(result.days[0].result.resolution).toBe('UNRESOLVED');
    expect(result.days[0].result.reasonCodes).toContain('UNRESOLVED_LEAVE_BALANCE');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('an authoritative correction outranks the evidence', () => {
  it('43. it is an explicit step, not something buried in a helper', () => {
    const codes = CONTEXT_RULES.map((r) => r.code);
    expect(codes).toContain('AUTHORITATIVE_CORRECTION');
    // AFTER leave (an approval explains the day) and BEFORE the evidence rules
    // (which must see corrected punches). Position IS the precedence.
    expect(codes.indexOf('AUTHORITATIVE_CORRECTION'))
      .toBeGreaterThan(codes.indexOf('HALF_DAY_LEAVE'));
    expect(codes.indexOf('AUTHORITATIVE_CORRECTION'))
      .toBeLessThan(codes.indexOf('EVIDENCE_CONFLICT'));
    expect(codes.indexOf('AUTHORITATIVE_CORRECTION'))
      .toBeLessThan(codes.indexOf('MISSING_EVIDENCE'));
  });

  it('44. A CORRECTION SETTLES A CONFLICT THE RAW SOURCES COULD NOT', () => {
    const r = evaluateDay(ctx({
      evidenceConflict: true,
      authoritativeCorrection: { punchInMinutes: at('09:30'), punchOutMinutes: at('18:30') },
    }));
    expect(r.resolution).toBe('RESOLVED');
    expect(r.reasonCodes).toContain('AUTHORITATIVE_CORRECTION_APPLIED');
  });

  it('45. an INCOMPLETE correction does not settle a conflict', () => {
    // Half an answer is not adjudication.
    const r = evaluateDay(ctx({
      evidenceConflict: true,
      authoritativeCorrection: { punchInMinutes: at('09:30'), punchOutMinutes: null },
    }));
    expect(r.resolution).toBe('CONFLICT');
  });

  it('46. a correction survives missing raw evidence', () => {
    const r = evaluateDay(ctx({
      punchInMinutes: null, punchOutMinutes: null,
      authoritativeCorrection: { punchInMinutes: at('11:00'), punchOutMinutes: at('20:00') },
    }));
    expect(r.resolution).toBe('RESOLVED');
    expect(r.arrivalClassification).toBe('LATE');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('approved half-day leave, on repository semantics', () => {
  // FIRST_HALF means the employee WORKS the morning and is on leave in the
  // afternoon. Backwards for a leave request, and the shipped meaning.
  const halfDay = (over: Partial<EvaluationContext>) =>
    evaluateDay(ctx({ approvedLeave: 'HALF_DAY_PAID', ...over }));

  it('47. FIRST_HALF: morning window plus the required DURATION', () => {
    const r = halfDay({
      halfDaySession: 'FIRST_HALF',
      punchInMinutes: at('09:30'), punchOutMinutes: at('13:30'),
    });
    expect(r.resolution).toBe('RESOLVED');
    expect(r.status).toBe('HALF_DAY');
    expect(r.reasonCodes).toContain('HALF_DAY_COMPLETED');
    expect(r.cappedPenaltyUnits).toBe(0);
  });

  it('48. FIRST_HALF short of the duration goes to HR, not to a deduction', () => {
    // Management has defined no penalty for failing the half you were supposed
    // to work. Inventing one would be this system writing policy.
    const r = halfDay({
      halfDaySession: 'FIRST_HALF',
      punchInMinutes: at('09:30'), punchOutMinutes: at('12:00'),
    });
    expect(r.resolution).toBe('UNRESOLVED');
    expect(r.reasonCodes).toContain('HALF_DAY_INSUFFICIENT_PRESENCE');
    expect(r.reasonCodes).toContain('HALF_DAY_WORKED_PORTION_INCOMPLETE');
    expect(r.casualLeaveUnitsToConsume).toBe(0);
    expect(r.unpaidUnits).toBe(0);
  });

  it('49. SECOND_HALF: afternoon window plus a minimum OUT TIME', () => {
    const r = halfDay({
      halfDaySession: 'SECOND_HALF',
      punchInMinutes: at('14:00'), punchOutMinutes: at('18:30'),
    });
    expect(r.resolution).toBe('RESOLVED');
    expect(r.reasonCodes).toContain('HALF_DAY_COMPLETED');
  });

  it('50. THE ASYMMETRY IS REAL AND PRESERVED', () => {
    // 14:30 to 18:30 is four hours and valid; 14:00 to 18:30 is four and a half
    // and equally valid. The second half is specified by an out time, the first
    // by a duration. Inventing symmetry would change business behaviour under
    // cover of tidying it up.
    const late = halfDay({
      halfDaySession: 'SECOND_HALF',
      punchInMinutes: at('14:30'), punchOutMinutes: at('18:30'),
    });
    expect(late.resolution).toBe('RESOLVED');
    expect(late.presenceMinutes).toBe(240);

    const early = halfDay({
      halfDaySession: 'SECOND_HALF',
      punchInMinutes: at('14:00'), punchOutMinutes: at('18:30'),
    });
    expect(early.resolution).toBe('RESOLVED');
    expect(early.presenceMinutes).toBe(270);
  });

  it('51. SECOND_HALF leaving before the out time goes to HR', () => {
    const r = halfDay({
      halfDaySession: 'SECOND_HALF',
      punchInMinutes: at('14:00'), punchOutMinutes: at('18:00'),
    });
    expect(r.resolution).toBe('UNRESOLVED');
    expect(r.reasonCodes).toContain('HALF_DAY_EARLY_PUNCH_OUT');
    expect(r.cappedPenaltyUnits).toBe(0);
  });

  it('52. arriving outside the worked half window is flagged', () => {
    const r = halfDay({
      halfDaySession: 'FIRST_HALF',
      punchInMinutes: at('11:00'), punchOutMinutes: at('15:00'),
    });
    expect(r.reasonCodes).toContain('HALF_DAY_PUNCH_IN_OUTSIDE_WINDOW');
    expect(r.resolution).toBe('UNRESOLVED');
  });

  it('53. THE APPROVED HALF IS NEVER CHARGED', () => {
    // A 13:30 finish on a FIRST_HALF day is not an early punch-out and not a
    // shortfall: the afternoon was approved leave. Under the full-day ladder it
    // would have been a shortfall on top of whatever the arrival cost.
    const r = halfDay({
      halfDaySession: 'FIRST_HALF',
      punchInMinutes: at('09:30'), punchOutMinutes: at('13:30'),
    });
    expect(r.presenceShortfall).toBe(false);
    expect(r.shortfallPenaltyUnits).toBe(0);
    expect(r.arrivalPenaltyUnits).toBe(0);
  });

  it('53b. THE HALF-DAY WINDOWS AND DURATION COME FROM POLICY', () => {
    // The same trap as the penalty units, and it caught me: the fixture's
    // required duration is 240, so hardcoding 240 was indistinguishable from
    // reading the policy in every test that existed. A company configuring a
    // 200-minute first half must actually get one.
    const custom: ResolvedPolicy = {
      ...POLICY,
      halfDay: {
        firstHalfInEarliest: '08:00',
        firstHalfInLatest: '08:30',
        firstHalfRequiredPresenceMinutes: 200,
        secondHalfInEarliest: '13:00',
        secondHalfInLatest: '13:30',
        secondHalfOutTime: '17:00',
      },
    };

    // 200 minutes exactly: short under the default 240, complete under this one.
    const shortUnderDefault = halfDay({
      policy: custom, halfDaySession: 'FIRST_HALF',
      punchInMinutes: at('08:00'), punchOutMinutes: at('11:20'),
    });
    expect(shortUnderDefault.resolution).toBe('RESOLVED');
    expect(shortUnderDefault.presenceMinutes).toBe(200);

    // ...and 199 is one minute short of the CONFIGURED duration.
    const oneShort = halfDay({
      policy: custom, halfDaySession: 'FIRST_HALF',
      punchInMinutes: at('08:00'), punchOutMinutes: at('11:19'),
    });
    expect(oneShort.resolution).toBe('UNRESOLVED');
    expect(oneShort.reasonCodes).toContain('HALF_DAY_INSUFFICIENT_PRESENCE');

    // The arrival window moved too -- 09:30 is outside 08:00-08:30.
    const outsideWindow = halfDay({
      policy: custom, halfDaySession: 'FIRST_HALF',
      punchInMinutes: at('09:30'), punchOutMinutes: at('13:30'),
    });
    expect(outsideWindow.reasonCodes).toContain('HALF_DAY_PUNCH_IN_OUTSIDE_WINDOW');

    // ...as did the second-half out time.
    const secondHalf = halfDay({
      policy: custom, halfDaySession: 'SECOND_HALF',
      punchInMinutes: at('13:00'), punchOutMinutes: at('17:00'),
    });
    expect(secondHalf.resolution).toBe('RESOLVED');
    const secondHalfEarly = halfDay({
      policy: custom, halfDaySession: 'SECOND_HALF',
      punchInMinutes: at('13:00'), punchOutMinutes: at('16:59'),
    });
    expect(secondHalfEarly.reasonCodes).toContain('HALF_DAY_EARLY_PUNCH_OUT');
  });

  it('54. an unknown session is unresolved, never guessed', () => {
    expect(halfDay({ halfDaySession: null }).reasonCodes)
      .toContain('HALF_DAY_SESSION_UNRESOLVED');
  });

  it('55. a missing half-day policy is unresolved, never defaulted', () => {
    const r = halfDay({
      halfDaySession: 'FIRST_HALF', policy: { ...POLICY, halfDay: null },
    });
    expect(r.reasonCodes).toContain('HALF_DAY_POLICY_MISSING');
  });

  it('56. a correction applies to a half day too', () => {
    const r = halfDay({
      halfDaySession: 'FIRST_HALF', punchInMinutes: null, punchOutMinutes: null,
      authoritativeCorrection: { punchInMinutes: at('09:30'), punchOutMinutes: at('13:30') },
    });
    expect(r.resolution).toBe('RESOLVED');
    expect(r.reasonCodes).toContain('AUTHORITATIVE_CORRECTION_APPLIED');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the invariant that keeps unresolved days free', () => {
  it('57. NO NON-RESOLVED RESULT EVER CARRIES CONSUMABLE UNITS', () => {
    // The shadow run relies on this, and the reliance is only meaningful if the
    // property actually holds at the source.
    const cases: Partial<EvaluationContext>[] = [
      { policy: null },
      { joiningDate: null },
      { joiningDate: new Date(Date.UTC(2026, 8, 1)) },
      { isHoliday: true },
      { isWeeklyOff: true },
      { approvedLeave: 'FULL_DAY_PAID' },
      { approvedLeave: 'HALF_DAY_PAID', halfDaySession: 'FIRST_HALF',
        punchOutMinutes: at('11:00') },
      { evidenceConflict: true },
      { punchInMinutes: null },
      { availableCasualLeaveUnits: null, punchInMinutes: at('11:00') },
      { punchInMinutes: at('18:00'), punchOutMinutes: at('09:00') },
    ];
    for (const over of cases) {
      const r = evaluateDay(ctx(over));
      if (r.resolution === 'RESOLVED') continue;
      expect(r.casualLeaveUnitsToConsume).toBe(0);
      expect(r.unpaidUnits).toBe(0);
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('difference classification', () => {
  const candidate = (over: any = {}) => ({
    resolution: 'RESOLVED', status: 'LATE', cappedPenaltyUnits: 3,
    casualLeaveUnitsToConsume: 3, unpaidUnits: 0, reasonCodes: ['LATE'], ...over,
  }) as any;

  it('38. identical outcomes are SAME', () => {
    const d = classifyDifference(
      { status: 'LATE', casualLeaveUnits: 3, unpaidUnits: 0, penaltyUnits: 3 },
      candidate(),
    );
    expect(d.differenceClass).toBe('SAME');
  });

  it('38b. SAME STATUS WITH A DIFFERENT FINANCIAL RESULT IS NOT SAME', () => {
    // The gap a mutation found. Comparing status alone reported this as SAME:
    // both say LATE, one deducts half a day and the other deducts nothing.
    // Catching exactly this is why the comparison exists.
    const d = classifyDifference(
      { status: 'LATE', casualLeaveUnits: 0, unpaidUnits: 0, penaltyUnits: 0 },
      candidate(),
    );
    expect(d.differenceClass).not.toBe('SAME');
    expect(d.differenceClass).toBe('POLICY_DIFFERENCE');
  });

  it('38c. every financial field participates, not just one', () => {
    const official = { status: 'LATE', casualLeaveUnits: 3, unpaidUnits: 0, penaltyUnits: 3 };
    expect(classifyDifference(official, candidate()).differenceClass).toBe('SAME');
    // Move each independently; each must break sameness on its own.
    expect(classifyDifference({ ...official, penaltyUnits: 5 }, candidate()).differenceClass)
      .not.toBe('SAME');
    expect(classifyDifference({ ...official, casualLeaveUnits: 2 }, candidate()).differenceClass)
      .not.toBe('SAME');
    expect(classifyDifference({ ...official, unpaidUnits: 1 }, candidate()).differenceClass)
      .not.toBe('SAME');
  });

  it('39. a plain disagreement is a POLICY difference, not a bug', () => {
    // Most disagreements are the new policy doing what management asked for.
    const d = classifyDifference(
      { status: 'PRESENT', casualLeaveUnits: 0, unpaidUnits: 0, penaltyUnits: 0 },
      candidate(),
    );
    expect(d.differenceClass).toBe('POLICY_DIFFERENCE');
  });

  it('40. A LEGACY BUG IS NEVER INFERRED FROM DISAGREEMENT ALONE', () => {
    // It requires a KNOWN old behaviour, named by the caller and matched on
    // this specific day.
    const official = { status: 'LATE_EXEMPTED', casualLeaveUnits: 0, unpaidUnits: 0, penaltyUnits: 0 };
    expect(classifyDifference(official, candidate()).differenceClass)
      .toBe('POLICY_DIFFERENCE');
    expect(classifyDifference(official, candidate(), [
      { code: 'LATE_EXEMPTION_SUPPRESSED_LATENESS', matches: true },
    ]).differenceClass).toBe('LEGACY_BEHAVIOUR_DIFFERENCE');
    expect(classifyDifference(official, candidate(), [
      { code: 'LATE_EXEMPTION_SUPPRESSED_LATENESS', matches: false },
    ]).differenceClass).toBe('POLICY_DIFFERENCE');
  });

  it('41. unresolved and conflicting candidates get their own classes', () => {
    const official = { status: 'PRESENT', casualLeaveUnits: 0, unpaidUnits: 0, penaltyUnits: 0 };
    expect(classifyDifference(official, candidate({ resolution: 'UNRESOLVED' })).differenceClass)
      .toBe('MASTER_DATA_UNRESOLVED');
    expect(classifyDifference(official, candidate({ resolution: 'CONFLICT' })).differenceClass)
      .toBe('EVIDENCE_CONFLICT');
  });

  it('42. a correction-driven difference is labelled as one', () => {
    const d = classifyDifference(
      { status: 'ABSENT', casualLeaveUnits: 0, unpaidUnits: 6, penaltyUnits: 6 },
      candidate({ reasonCodes: ['AUTHORITATIVE_CORRECTION_APPLIED', 'LATE'] }),
    );
    expect(d.differenceClass).toBe('AUTHORITATIVE_CORRECTION_DIFFERENCE');
  });
});
