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

  it('14. an approved half day is UNRESOLVED, not scored under full-day rules', () => {
    // Its own expectations are not modelled yet, and scoring it under the
    // full-day ladder would charge somebody for arriving at two o'clock on a
    // day they were approved to arrive at two o'clock.
    const r = evaluateDay(ctx({ approvedLeave: 'HALF_DAY_PAID', punchInMinutes: at('14:30') }));
    expect(r.resolution).toBe('UNRESOLVED');
    expect(r.reasonCodes).toContain('HALF_DAY_RULES_NOT_MODELLED');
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
describe('difference classification', () => {
  const candidate = (over: any = {}) => ({
    resolution: 'RESOLVED', status: 'LATE', casualLeaveUnitsToConsume: 3,
    unpaidUnits: 0, reasonCodes: ['LATE'], ...over,
  }) as any;

  it('38. identical outcomes are SAME', () => {
    const d = classifyDifference(
      { status: 'LATE', casualLeaveUnits: 3, unpaidUnits: 0, penaltyUnits: 3 },
      candidate(),
    );
    expect(d.differenceClass).toBe('SAME');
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
