import { correctionStore } from '../helpers/regularization-double';
import { DailyAttendanceEvaluatorService } from '../../src/modules/platform/attendance/evaluation/daily-attendance-evaluator.service';
import { LeaveFactsService } from '../../src/modules/platform/attendance/evaluation/leave-facts.service';
import { TVAService } from '../../src/common/services/tva.service';
import { ConfigService } from '@nestjs/config';

// AE-1. Real TVAService and a real LeaveFactsService, so leave-window matching
// and company-time arithmetic are genuinely exercised. Prisma and the BL-5
// context resolver are mocked. No database.

const DATE = '2026-08-20'; // a Thursday
const ist = (time: string) => new Date(`${DATE}T${time.length === 5 ? `${time}:00` : time}.000+05:30`);

const BASE_SOURCES = {
  assignedHolidayCalendarId: 'hc-1',
  assignedWeeklyOffPolicyId: 'wo-1',
  assignedAttendanceLocationId: null,
  resolvedHolidayCalendarId: 'hc-1',
  resolvedWeeklyOffPolicyId: 'wo-1',
  holidayCalendarResolution: 'ASSIGNED',
  weeklyOffPolicyResolution: 'ASSIGNED',
  weeklyOffPolicyId: 'wo-1',
  holidayCalendarId: 'hc-1',
  holidayId: null,
  businessDayOverrideId: null,
  employeeProfileId: 'prof-1',
  shiftPolicyId: 'shift-1',
  shiftPolicyVersion: 2,
  attendancePolicyId: 'ap-1',
  attendancePolicyVersion: 3,
  leavePolicyId: 'lp-1',
  leavePolicyVersion: 1,
};

// Shift starts 10:00 with 30 minutes grace, so "late" means after 10:30 —
// the exact rule management has not yet decided the consequence for.
const BASE_SHIFT = {
  policyId: 'shift-1',
  policyKey: 'shift-regular',
  version: 2,
  name: 'Regular',
  category: 'REGULAR_EMPLOYEE',
  startTime: '10:00',
  endTime: '19:00',
  graceMinutes: 30,
  minimumWorkingMinutes: 540,
};

const BASE_POLICY = {
  policyId: 'ap-1',
  policyKey: 'ap-regular',
  version: 3,
  minimumWorkingMinutes: 540,
  lateExemptionEnabled: false,
  regularizationEnabled: true,
  geoFenceEnabled: false,
  // Both default to REQUIRE_REVIEW in the schema: undecided means ask a human.
  afterPunchWindowAction: 'REQUIRE_REVIEW',
  insufficientHoursAction: 'REQUIRE_REVIEW',
  automaticHalfDayEnabled: false,
};

const BASE_LEAVE_POLICY = {
  policyId: 'lp-1',
  policyKey: 'lp',
  version: 1,
  firstHalfInEarliest: '09:30',
  firstHalfInLatest: '10:30',
  firstHalfRequiredPresenceMinutes: 240,
  secondHalfInEarliest: '14:00',
  secondHalfInLatest: '14:30',
  secondHalfOutTime: '18:30',
  compOffExpiryDays: 30,
};

function context(overrides: any = {}) {
  return {
    employeeId: 'emp-1',
    businessDate: DATE,
    employment: { isEmployed: true },
    coverage: 'COVERED',
    coverageReason: 'PROFILE_COVERS_DATE',
    calendar: {
      businessDate: DATE,
      dayOfWeek: 4,
      weekdayOrdinal: 3,
      weeklyOff: { isWeeklyOff: false, reasons: [], policyId: 'wo-1' },
      holiday: { isHoliday: false, holidayId: null, calendarId: 'hc-1', name: null, optional: false },
      override: null,
      expectedCompanyWorkingDay: true,
      resolution: { holidayCalendar: 'ASSIGNED', weeklyOffPolicy: 'ASSIGNED' },
      sources: {},
      ...(overrides.calendar ?? {}),
    },
    profile: { profileId: 'prof-1', category: 'REGULAR_EMPLOYEE', effectiveFrom: '2026-01-01', effectiveTo: null },
    shift: { ...BASE_SHIFT, ...(overrides.shift ?? {}) },
    attendancePolicy: overrides.attendancePolicy === null
      ? null
      : { ...BASE_POLICY, ...(overrides.attendancePolicy ?? {}) },
    leavePolicy: { ...BASE_LEAVE_POLICY, ...(overrides.leavePolicy ?? {}) },
    contextResolved: true,
    attendanceApplicability: 'REQUIRED',
    requiresHrReview: false,
    blockingReasons: [],
    sources: { ...BASE_SOURCES, ...(overrides.sources ?? {}) },
    resolverVersion: 1,
    resolvedAt: new Date().toISOString(),
    ...(overrides.top ?? {}),
  };
}

/**
 * A complete, unremarkable working day: in at 10:00, out at 19:30, half an hour
 * of break, leaving a full 540 working minutes. The span is deliberately longer
 * than the 9-hour minimum so that meeting the requirement does not depend on
 * how breaks are treated.
 */
const COMPLETE_SESSION = {
  id: 'ws-1',
  userId: 'emp-1',
  startWorkAt: ist('10:00'),
  logoutAt: ist('19:30'),
  status: 'LOGGED_OUT',
  totalWorkMinutes: 540,
  totalBreakMinutes: 30,
};

const punch = (type: string, at: Date, extra: any = {}) => ({
  id: `ev-${type}`,
  userId: 'emp-1',
  type,
  serverOccurredAt: at,
  locationVerification: 'NOT_ENFORCED',
  photoVerification: 'CAPTURED',
  ...extra,
});

interface RigOptions {
  ctx?: any;
  leaves?: any[];
  evidence?: any[];
  sessions?: any[];
  existingRecord?: any;
  correction?: any;
  /** Several, when the test is about WHICH one governs. */
  corrections?: any[];
  /** attendance_v2.punchEvidenceRequiredFrom, when the test is about the cut-over. */
  punchEvidenceRequiredFrom?: string;
}

function rig(opts: RigOptions = {}) {
  const prisma: any = {
    leaveRequest: {
      findMany: jest.fn().mockResolvedValue(opts.leaves ?? []),
      update: jest.fn(),
      updateMany: jest.fn(),
      create: jest.fn(),
    },
    attendancePunchEvidence: {
      findMany: jest.fn().mockResolvedValue(opts.evidence ?? []),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
      deleteMany: jest.fn(),
      create: jest.fn(),
    },
    workSession: {
      findMany: jest.fn().mockResolvedValue(opts.sessions ?? []),
      update: jest.fn(),
      updateMany: jest.fn(),
      create: jest.fn(),
    },
    // AR-1 added an approved-correction lookup to the evaluator. Null here, so
    // every AE-1 case below describes an UNCORRECTED day, exactly as before.
    // An honest store: it filters on status and orders on the nullable
    // decision timestamp exactly as PostgreSQL would, so the evaluator's
    // CHOICE of governing correction is genuinely under test here.
    attendanceRegularization: correctionStore(
      opts.corrections ?? (opts.correction ? [opts.correction] : []),
    ),
    dailyAttendance: {
      findUnique: jest.fn().mockResolvedValue(opts.existingRecord ?? null),
      upsert: jest.fn(({ create, update }: any) =>
        Promise.resolve({ id: 'da-1', ...(create ?? update) }),
      ),
    },
    user: { update: jest.fn() },
    appSetting: {
      findUnique: jest.fn().mockResolvedValue(
        opts.punchEvidenceRequiredFrom ? { key: 'attendance_v2', value: { punchEvidenceRequiredFrom: opts.punchEvidenceRequiredFrom } } : null,
      ),
    },
  };

  const tva = new TVAService({ get: () => undefined } as unknown as ConfigService);
  const dailyContext = {
    resolveDailyContext: jest.fn().mockResolvedValue(opts.ctx ?? context()),
  };
  const leaveFacts = new LeaveFactsService(prisma, tva);
  const service = new DailyAttendanceEvaluatorService(
    prisma,
    tva,
    dailyContext as any,
    leaveFacts,
  );

  return { service, prisma, dailyContext, tva };
}

describe('AE-1 working days', () => {
  it('1. a covered complete workday is PRESENT', async () => {
    const { service } = rig({
      evidence: [punch('PUNCH_IN', ist('10:00')), punch('PUNCH_OUT', ist('19:30'))],
      sessions: [COMPLETE_SESSION],
    });

    const r = await service.evaluate('emp-1', DATE);

    expect(r.official).toBe(true);
    expect(r.status).toBe('PRESENT');
    expect(r.evaluationState).toBe('CALCULATED');
    expect(r.calculationReason).toBe('REFINED_FULL_DAY');
    expect(r.exceptionFlags).toEqual([]);
    expect(r.requiresReview).toBe(false);
  });

  it('2. a holiday is HOLIDAY', async () => {
    const { service } = rig({
      ctx: context({
        calendar: {
          expectedCompanyWorkingDay: false,
          holiday: { isHoliday: true, holidayId: 'hol-1', calendarId: 'hc-1', name: 'Independence Day', optional: false },
        },
        sources: { holidayId: 'hol-1' },
      }),
    });

    const r = await service.evaluate('emp-1', DATE);

    expect(r.status).toBe('HOLIDAY');
    expect(r.calculationReason).toBe('HOLIDAY');
    expect(r.provenance.holidayId).toBe('hol-1');
  });

  it('3. a weekly off is WEEKLY_OFF', async () => {
    const { service } = rig({
      ctx: context({
        calendar: {
          expectedCompanyWorkingDay: false,
          weeklyOff: { isWeeklyOff: true, reasons: ['EVERY_SUNDAY'], policyId: 'wo-1' },
        },
      }),
    });

    const r = await service.evaluate('emp-1', DATE);

    expect(r.status).toBe('WEEKLY_OFF');
    expect(r.calculationReason).toBe('WEEKLY_OFF');
  });

  const OFF = { weeklyOff: { isWeeklyOff: true, reasons: ['SUNDAY'], policyId: 'wo-1' }, expectedCompanyWorkingDay: false };
  const HOL = { holiday: { isHoliday: true, holidayId: 'hol-1', calendarId: 'hc-1', name: 'Diwali', optional: false }, expectedCompanyWorkingDay: false };

  it.each([
    ['weekly off', OFF, 'WORKED_ON_WEEKLY_OFF'],
    ['holiday', HOL, 'WORKED_ON_HOLIDAY'],
  ])('3a. a worked %s is PRESENT with its punches and no deduction, even when late and short', async (_label, calendar, reason) => {
    const { service } = rig({ ctx: context({ calendar }), evidence: [punch('PUNCH_IN', ist('14:30')), punch('PUNCH_OUT', ist('17:00'))] });
    const r = await service.evaluate('emp-1', DATE);
    expect(r).toMatchObject({ status: 'PRESENT', calculationReason: reason, evaluationState: 'CALCULATED', punchInAt: ist('14:30'), punchOutAt: ist('17:00'), presenceMinutes: 150, lateMinutes: 0, leaveDeducted: 0, lwpDeducted: 0 });
  });

  it('3b. a weekly off with only a punch in stays WEEKLY_OFF', async () => {
    const { service } = rig({ ctx: context({ calendar: OFF }), evidence: [punch('PUNCH_IN', ist('10:00'))] });
    expect((await service.evaluate('emp-1', DATE)).status).toBe('WEEKLY_OFF');
  });

  it.each([['PRESENT', 'PRESENT'], ['ABSENT', 'WEEKLY_OFF']])('3c. HR\'s sheet saying %s on a weekly off gives %s', async (proposedStatus, expected) => {
    const { service } = rig({
      ctx: context({ calendar: OFF }),
      correction: { id: 'c-1', status: 'APPROVED', applicationStatus: 'APPLIED', decidedAt: ist('20:00'), hrDecisionAt: null, createdAt: ist('20:00'), requestedPunchIn: proposedStatus === 'PRESENT' ? ist('09:11') : null, requestedPunchOut: proposedStatus === 'PRESENT' ? ist('18:00') : null, proposedStatus, entrySource: 'BULK_IMPORT' },
    });
    const r = await service.evaluate('emp-1', DATE);
    expect(r.status).toBe(expected);
    expect(r.punchInAt).toEqual(proposedStatus === 'PRESENT' ? ist('09:11') : null);
  });

  it('4. a SPECIAL_WORKING_DAY override is evaluated as a working day', async () => {
    const { service } = rig({
      ctx: context({
        calendar: {
          // The override is what makes an otherwise-off day expected.
          expectedCompanyWorkingDay: true,
          weeklyOff: { isWeeklyOff: true, reasons: ['EVERY_SUNDAY'], policyId: 'wo-1' },
          override: { id: 'ov-1', type: 'SPECIAL_WORKING_DAY', reason: 'Release weekend', approvedById: 'u-1' },
        },
        sources: { businessDayOverrideId: 'ov-1' },
      }),
      evidence: [punch('PUNCH_IN', ist('10:00')), punch('PUNCH_OUT', ist('19:30'))],
      sessions: [COMPLETE_SESSION],
    });

    const r = await service.evaluate('emp-1', DATE);

    expect(r.status).toBe('PRESENT');
    expect(r.calculationReason).toBe('REFINED_FULL_DAY');
    expect(r.provenance.businessDayOverrideId).toBe('ov-1');
  });

  it('5. a company closure is HOLIDAY with a closure reason', async () => {
    const { service } = rig({
      ctx: context({
        calendar: {
          expectedCompanyWorkingDay: false,
          override: { id: 'ov-2', type: 'COMPANY_CLOSURE', reason: 'Office shutdown', approvedById: 'u-1' },
        },
      }),
    });

    const r = await service.evaluate('emp-1', DATE);
    expect(r.status).toBe('HOLIDAY');
    expect(r.calculationReason).toBe('COMPANY_CLOSURE');
  });
});

describe('AE-1 leave integration', () => {
  const approved = (extra: any = {}) => ({
    id: 'lv-1',
    userId: 'emp-1',
    type: 'ANNUAL',
    status: 'APPROVED',
    startDate: ist('09:30'),
    endDate: ist('18:00'),
    isHalfDay: false,
    halfDayType: null,
    createdAt: new Date('2026-08-01'),
    ...extra,
  });

  it('6. fully approved paid leave is LEAVE', async () => {
    const { service } = rig({ leaves: [approved()] });

    const r = await service.evaluate('emp-1', DATE);

    expect(r.status).toBe('LEAVE');
    expect(r.calculationReason).toBe('APPROVED_PAID_LEAVE');
    expect(r.leaveDeducted).toBe(1);
    expect(r.lwpDeducted).toBe(0);
    expect(r.provenance.leaveRequestId).toBe('lv-1');
  });

  it('7. pending leave is ignored', async () => {
    // The rig returns rows only for the APPROVED query; a PENDING row simply
    // does not match, so the day falls through to the punch path.
    const { service, prisma } = rig({ leaves: [], sessions: [], evidence: [] });

    const r = await service.evaluate('emp-1', DATE);

    expect(prisma.leaveRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: 'APPROVED' }) }),
    );
    expect(r.status).not.toBe('LEAVE');
  });

  it('8. only APPROVED status is ever queried, so rejected leave cannot apply', async () => {
    const { service, prisma } = rig();
    await service.evaluate('emp-1', DATE);

    const where = prisma.leaveRequest.findMany.mock.calls[0][0].where;
    expect(where.status).toBe('APPROVED');
    // Not an "in" list that could quietly grow to include PENDING/REJECTED.
    expect(typeof where.status).toBe('string');
  });

  it('9. LWP is produced only when the leave record itself proves it', async () => {
    const unpaid = rig({ leaves: [approved({ type: 'UNPAID' })] });
    const r1 = await unpaid.service.evaluate('emp-1', DATE);
    expect(r1.status).toBe('LWP');
    expect(r1.lwpDeducted).toBe(1);
    expect(r1.leaveDeducted).toBe(0);

    // An ordinary approved leave never becomes LWP, whatever a balance might
    // say — no balance is consulted at all.
    const paid = rig({ leaves: [approved()] });
    const r2 = await paid.service.evaluate('emp-1', DATE);
    expect(r2.status).toBe('LEAVE');
    expect(r2.lwpDeducted).toBe(0);
  });

  it('10. an approved half-day leave is HALF_DAY even with automatic half-day off', async () => {
    const { service } = rig({
      leaves: [approved({ isHalfDay: true, halfDayType: 'FIRST_HALF' })],
      evidence: [punch('PUNCH_IN', ist('09:30')), punch('PUNCH_OUT', ist('13:30'))],
    });

    const r = await service.evaluate('emp-1', DATE);

    // Proven by an approval, not manufactured from a threshold.
    expect(r.status).toBe('HALF_DAY');
    expect(r.leaveDeducted).toBe(0.5);
    expect(r.evaluationState).toBe('CALCULATED');
  });

  it.each(['09:30', '10:00', '10:30'])(
    '10a. FIRST_HALF accepts inclusive Punch In boundary %s with four hours from actual In',
    async (punchIn) => {
      const [hour, minute] = punchIn.split(':').map(Number);
      const outMinutes = hour * 60 + minute + 240;
      const punchOut = `${String(Math.floor(outMinutes / 60)).padStart(2, '0')}:${String(outMinutes % 60).padStart(2, '0')}`;
      const { service } = rig({
        leaves: [approved({ isHalfDay: true, halfDaySession: 'FIRST_HALF', halfDayType: 'FIRST_HALF' })],
        evidence: [punch('PUNCH_IN', ist(punchIn)), punch('PUNCH_OUT', ist(punchOut))],
      });
      const r = await service.evaluate('emp-1', DATE);
      expect(r.status).toBe('HALF_DAY');
      expect(r.evaluationState).toBe('CALCULATED');
    },
  );

  it('10b. FIRST_HALF short presence remains HALF_DAY but requires review', async () => {
    const { service } = rig({
      leaves: [approved({ isHalfDay: true, halfDaySession: 'FIRST_HALF' })],
      evidence: [punch('PUNCH_IN', ist('10:00')), punch('PUNCH_OUT', ist('13:59'))],
    });
    const r = await service.evaluate('emp-1', DATE);
    expect(r.status).toBe('HALF_DAY');
    expect(r.exceptionFlags).toContain('HALF_DAY_INSUFFICIENT_PRESENCE');
    expect(r.evaluationState).toBe('NEEDS_REVIEW');
  });

  it('10b1. FIRST_HALF Punch In at 09:29 is outside the window and needs review', async () => {
    // The window is inclusive at BOTH ends. Arriving a minute early is as much
    // a deviation from the approved half day as arriving a minute late.
    const { service } = rig({
      leaves: [approved({ isHalfDay: true, halfDaySession: 'FIRST_HALF' })],
      evidence: [punch('PUNCH_IN', ist('09:29')), punch('PUNCH_OUT', ist('13:29'))],
    });
    const r = await service.evaluate('emp-1', DATE);

    expect(r.exceptionFlags).toContain('HALF_DAY_PUNCH_IN_OUTSIDE_WINDOW');
    expect(r.evaluationState).toBe('NEEDS_REVIEW');
    // Still a half day, and still no manufactured penalty.
    expect(r.status).toBe('HALF_DAY');
    expect(r.status).not.toBe('ABSENT');
    expect(r.lwpDeducted).toBe(0);
  });

  it('10b2. FIRST_HALF Punch In at 10:31 requires review for the window', async () => {
    const { service } = rig({
      leaves: [approved({ isHalfDay: true, halfDaySession: 'FIRST_HALF' })],
      evidence: [punch('PUNCH_IN', ist('10:31')), punch('PUNCH_OUT', ist('14:31'))],
    });
    const r = await service.evaluate('emp-1', DATE);
    expect(r.exceptionFlags).toContain('HALF_DAY_PUNCH_IN_OUTSIDE_WINDOW');
    expect(r.evaluationState).toBe('NEEDS_REVIEW');
  });

  it.each(['14:00', '14:15', '14:30'])(
    '10c. SECOND_HALF accepts inclusive Punch In boundary %s and fixed 18:30 Out',
    async (punchIn) => {
      const { service } = rig({
        leaves: [approved({ isHalfDay: true, halfDaySession: 'SECOND_HALF' })],
        evidence: [punch('PUNCH_IN', ist(punchIn)), punch('PUNCH_OUT', ist('18:30'))],
      });
      const r = await service.evaluate('emp-1', DATE);
      expect(r.status).toBe('HALF_DAY');
      expect(r.evaluationState).toBe('CALCULATED');
    },
  );

  it('a second-half leave with four hours stays calculated and reports the 4.5-hour requirement', async () => {
    const { service } = rig({
      leaves: [approved({ isHalfDay: true, halfDaySession: 'SECOND_HALF' })],
      evidence: [punch('PUNCH_IN', ist('14:30')), punch('PUNCH_OUT', ist('18:30'))],
    });
    const r = await service.evaluate('emp-1', DATE);
    expect(r).toMatchObject({ status: 'HALF_DAY', evaluationState: 'CALCULATED', presenceMinutes: 240, requiredMinutes: 270 });
  });

  it('10d. SECOND_HALF before 18:30 remains HALF_DAY but requires review', async () => {
    const { service } = rig({
      leaves: [approved({ isHalfDay: true, halfDaySession: 'SECOND_HALF' })],
      evidence: [punch('PUNCH_IN', ist('14:00')), punch('PUNCH_OUT', ist('18:29'))],
    });
    const r = await service.evaluate('emp-1', DATE);
    expect(r.exceptionFlags).toContain('HALF_DAY_EARLY_PUNCH_OUT');
    expect(r.evaluationState).toBe('NEEDS_REVIEW');
  });

  it('10d1. SECOND_HALF Punch In at 13:59 is outside the window and needs review', async () => {
    const { service } = rig({
      leaves: [approved({ isHalfDay: true, halfDaySession: 'SECOND_HALF' })],
      evidence: [punch('PUNCH_IN', ist('13:59')), punch('PUNCH_OUT', ist('18:30'))],
    });
    const r = await service.evaluate('emp-1', DATE);

    expect(r.exceptionFlags).toContain('HALF_DAY_PUNCH_IN_OUTSIDE_WINDOW');
    expect(r.evaluationState).toBe('NEEDS_REVIEW');
    expect(r.status).toBe('HALF_DAY');
    expect(r.lwpDeducted).toBe(0);
  });

  it('10d2. SECOND_HALF Punch In at 14:31 requires review for the window', async () => {
    const { service } = rig({
      leaves: [approved({ isHalfDay: true, halfDaySession: 'SECOND_HALF' })],
      evidence: [punch('PUNCH_IN', ist('14:31')), punch('PUNCH_OUT', ist('18:30'))],
    });
    const r = await service.evaluate('emp-1', DATE);
    expect(r.exceptionFlags).toContain('HALF_DAY_PUNCH_IN_OUTSIDE_WINDOW');
    expect(r.evaluationState).toBe('NEEDS_REVIEW');
  });

  it('10e. four hours without approved leave is an unplanned half day, half unpaid', async () => {
    const { service } = rig({
      evidence: [punch('PUNCH_IN', ist('10:00')), punch('PUNCH_OUT', ist('14:00'))],
    });
    const r = await service.evaluate('emp-1', DATE);
    expect(r.status).toBe('HALF_DAY');
    expect(r.exceptionFlags).toEqual([]);
    expect(r.evaluationState).toBe('CALCULATED');
    expect(r.calculationReason).toBe('REFINED_HALF_DAY');
    expect(r.lwpDeducted).toBe(0.5);
    expect(r.leaveDeducted).toBe(0);
  });

  it('10f. an approved half day without a validated session cannot bypass punch review', async () => {
    const { service } = rig({
      leaves: [approved({ isHalfDay: true, halfDayType: 'legacy-unknown' })],
      evidence: [punch('PUNCH_IN', ist('09:30')), punch('PUNCH_OUT', ist('13:30'))],
    });
    const r = await service.evaluate('emp-1', DATE);
    expect(r.status).toBe('HALF_DAY');
    expect(r.exceptionFlags).toContain('HALF_DAY_SESSION_UNRESOLVED');
    expect(r.evaluationState).toBe('NEEDS_REVIEW');
  });

  it('11. approved leave on a non-working day deducts nothing', async () => {
    const { service } = rig({
      ctx: context({
        calendar: {
          expectedCompanyWorkingDay: false,
          holiday: { isHoliday: true, holidayId: 'hol-1', calendarId: 'hc-1', name: 'Diwali', optional: false },
        },
      }),
      leaves: [approved()],
    });

    const r = await service.evaluate('emp-1', DATE);

    expect(r.status).toBe('HOLIDAY');
    expect(r.leaveDeducted).toBe(0);
    expect(r.lwpDeducted).toBe(0);
    expect(r.exceptionFlags).toContain('LEAVE_ON_NON_WORKING_DAY');
  });

  it('12. two approved leaves covering one date go to review, not a guess', async () => {
    const { service } = rig({
      leaves: [approved(), approved({ id: 'lv-2' })],
      evidence: [punch('PUNCH_IN', ist('10:00')), punch('PUNCH_OUT', ist('19:30'))],
      sessions: [COMPLETE_SESSION],
    });

    const r = await service.evaluate('emp-1', DATE);

    expect(r.exceptionFlags).toContain('AMBIGUOUS_APPROVED_LEAVE');
    expect(r.evaluationState).toBe('NEEDS_REVIEW');
    // The day worked is not thrown away just because the leave data is messy.
    expect(r.status).toBe('PRESENT');
    expect(r.leaveDeducted).toBe(0);
  });
});

describe('AE-1 missing evidence', () => {
  it('13. a working day with no punch and no leave is ABSENT, one day unpaid', async () => {
    const { service } = rig({ evidence: [], sessions: [] });

    const r = await service.evaluate('emp-1', DATE);

    expect(r.status).toBe('ABSENT');
    expect(r.evaluationState).toBe('CALCULATED');
    expect(r.calculationReason).toBe('NO_EVIDENCE_ON_WORKING_DAY');
    expect(r.exceptionFlags).toContain('NO_ATTENDANCE_EVIDENCE');
    expect(r.leaveDeducted).toBe(0);
    expect(r.lwpDeducted).toBe(1);
  });

  it('14. a punch in with no punch out needs review and fabricates no end time', async () => {
    const { service } = rig({
      evidence: [punch('PUNCH_IN', ist('10:00'))],
      sessions: [{ ...COMPLETE_SESSION, logoutAt: ist('23:59'), status: 'AUTO_CLOSED' }],
    });

    const r = await service.evaluate('emp-1', DATE);

    expect(r.status).toBe('MISSING_PUNCH');
    expect(r.evaluationState).toBe('NEEDS_REVIEW');
    expect(r.calculationReason).toBe('INCOMPLETE_PUNCH_PAIR');
    expect(r.exceptionFlags).toContain('MISSING_PUNCH_OUT');
    expect(r.punchOutAt).toBeNull();
  });

  it('15. a still-open workday is provisional, never finalized', async () => {
    const { service } = rig({
      evidence: [punch('PUNCH_IN', ist('10:00'))],
      sessions: [{ ...COMPLETE_SESSION, logoutAt: null, status: 'WORKING' }],
    });

    const r = await service.evaluate('emp-1', DATE);

    expect(r.calculationReason).toBe('WORKDAY_IN_PROGRESS');
    expect(r.exceptionFlags).toContain('WORKDAY_STILL_OPEN');
    expect(r.evaluationState).not.toBe('FINALIZED');
    expect(r.punchOutAt).toBeNull();
  });
});

describe('AE-1 location and photo exceptions', () => {
  const withVerification = (v: string) =>
    rig({
      evidence: [
        punch('PUNCH_IN', ist('10:00'), { locationVerification: v }),
        punch('PUNCH_OUT', ist('19:00'), { locationVerification: v }),
      ],
      sessions: [COMPLETE_SESSION],
    });

  it('16. OUTSIDE_GEOFENCE is recorded and the day counts normally', async () => {
    const r = await withVerification('OUTSIDE_GEOFENCE').service.evaluate('emp-1', DATE);

    expect(r.exceptionFlags).toContain('LOCATION_OUTSIDE_GEOFENCE');
    expect(r.evaluationState).toBe('CALCULATED');
    expect(r.status).toBe('PRESENT');
    expect(r.status).not.toBe('ABSENT');
    expect(r.lwpDeducted).toBe(0);
    expect(r.leaveDeducted).toBe(0);
  });

  it('17. LOW_ACCURACY is recorded and the day counts normally', async () => {
    const r = await withVerification('LOW_ACCURACY').service.evaluate('emp-1', DATE);

    expect(r.exceptionFlags).toContain('LOCATION_LOW_ACCURACY');
    expect(r.evaluationState).toBe('CALCULATED');
    expect(r.status).toBe('PRESENT');
  });

  it('18. NOT_ENFORCED creates no location exception', async () => {
    const r = await withVerification('NOT_ENFORCED').service.evaluate('emp-1', DATE);

    expect(r.exceptionFlags.filter((f) => f.startsWith('LOCATION_'))).toEqual([]);
    expect(r.evaluationState).toBe('CALCULATED');
    expect(r.status).toBe('PRESENT');
  });

  it('19. VERIFIED creates no location exception either', async () => {
    const r = await withVerification('VERIFIED').service.evaluate('emp-1', DATE);
    expect(r.exceptionFlags.filter((f) => f.startsWith('LOCATION_'))).toEqual([]);
  });

  it('20. a punch without a captured photo is flagged', async () => {
    const { service } = rig({
      evidence: [
        punch('PUNCH_IN', ist('10:00'), { photoVerification: 'MISSING' }),
        punch('PUNCH_OUT', ist('19:30')),
      ],
      sessions: [COMPLETE_SESSION],
    });

    const r = await service.evaluate('emp-1', DATE);
    expect(r.exceptionFlags).toContain('PHOTO_MISSING');
    expect(r.status).toBe('PRESENT');
  });
});

describe('AE-1 undecided policy rules', () => {
  it('21. a late punch with a complete nine-hour presence remains a refined full day', async () => {
    const { service } = rig({
      evidence: [punch('PUNCH_IN', ist('11:15')), punch('PUNCH_OUT', ist('20:15'))],
      sessions: [COMPLETE_SESSION],
    });

    const r = await service.evaluate('emp-1', DATE);

    expect(r.lateMinutes).toBe(45); // 11:15 against a 10:30 cutoff
    expect(r.exceptionFlags).toEqual([]);
    expect(r.evaluationState).toBe('CALCULATED');
    expect(r.calculationReason).toBe('REFINED_FULL_DAY');
    expect(r.status).toBe('PRESENT');
    expect(r.leaveDeducted).toBe(0);
    expect(r.lwpDeducted).toBe(0);
  });

  it('22. arriving within the grace window is not late', async () => {
    const { service } = rig({
      evidence: [punch('PUNCH_IN', ist('10:29')), punch('PUNCH_OUT', ist('19:30'))],
      sessions: [COMPLETE_SESSION],
    });

    const r = await service.evaluate('emp-1', DATE);

    expect(r.lateMinutes).toBe(0);
    expect(r.exceptionFlags).not.toContain('LATE_BEYOND_PUNCH_WINDOW');
    expect(r.status).toBe('PRESENT');
  });

  it('23. a seven-hour span is short hours, not a half day', async () => {
    const { service } = rig({
      evidence: [punch('PUNCH_IN', ist('10:00')), punch('PUNCH_OUT', ist('17:00'))],
      sessions: [{ ...COMPLETE_SESSION, logoutAt: ist('17:00'), totalWorkMinutes: 390 }],
    });

    const r = await service.evaluate('emp-1', DATE);

    expect(r.exceptionFlags).toEqual([]);
    expect(r.evaluationState).toBe('CALCULATED');
    expect(r.status).toBe('PRESENT');
    expect(r.calculationReason).toBe('REFINED_SHORT_DAY');
    expect(r.status).not.toBe('ABSENT');
    expect(r.leaveDeducted).toBe(0);
  });

  it('24. short-hours classification is independent of the legacy half-day switch', async () => {
    const { service } = rig({
      ctx: context({
        attendancePolicy: { insufficientHoursAction: 'MARK_HALF_DAY', automaticHalfDayEnabled: false },
      }),
      evidence: [punch('PUNCH_IN', ist('10:00')), punch('PUNCH_OUT', ist('17:00'))],
      sessions: [{ ...COMPLETE_SESSION, logoutAt: ist('17:00'), totalWorkMinutes: 390 }],
    });

    const r = await service.evaluate('emp-1', DATE);

    expect(r.status).toBe('PRESENT');
    expect(r.calculationReason).toBe('REFINED_SHORT_DAY');
    expect(r.evaluationState).toBe('CALCULATED');
  });

  it('25. automatic half-day does not override the explicit short-hours rule', async () => {
    const { service } = rig({
      ctx: context({
        attendancePolicy: { insufficientHoursAction: 'MARK_HALF_DAY', automaticHalfDayEnabled: true },
      }),
      evidence: [punch('PUNCH_IN', ist('10:00')), punch('PUNCH_OUT', ist('17:00'))],
      sessions: [{ ...COMPLETE_SESSION, logoutAt: ist('17:00'), totalWorkMinutes: 390 }],
    });

    const r = await service.evaluate('emp-1', DATE);
    expect(r.status).toBe('PRESENT');
    expect(r.calculationReason).toBe('REFINED_SHORT_DAY');
  });

  it('26. a paid-leave deduction action is deferred, never executed here', async () => {
    const { service, prisma } = rig({
      ctx: context({
        attendancePolicy: { insufficientHoursAction: 'DEDUCT_FULL_PAID_LEAVE' },
      }),
      evidence: [punch('PUNCH_IN', ist('10:00')), punch('PUNCH_OUT', ist('17:00'))],
      sessions: [{ ...COMPLETE_SESSION, logoutAt: ist('17:00'), totalWorkMinutes: 390 }],
    });

    const r = await service.evaluate('emp-1', DATE);

    // Attendance classification never spends the annual-leave balance.
    expect(r.evaluationState).toBe('CALCULATED');
    expect(r.status).toBe('PRESENT');
    expect(r.calculationReason).toBe('REFINED_SHORT_DAY');
    expect(r.leaveDeducted).toBe(0);
    expect(prisma.leaveRequest.update).not.toHaveBeenCalled();
  });
});

describe('staging 09:30-10:30 punch-in window and employee-relative span', () => {
  const stagingContext = () => context({
    shift: {
      startTime: '09:30',
      endTime: '18:30',
      graceMinutes: 60,
      minimumWorkingMinutes: 540,
    },
    attendancePolicy: {
      lateExemptionEnabled: true,
      afterPunchWindowAction: 'REQUIRE_REVIEW',
      insufficientHoursAction: 'REQUIRE_REVIEW',
      automaticHalfDayEnabled: false,
    },
  });

  const evaluateSpan = async (punchIn: string, punchOut: string) => {
    const { service } = rig({
      ctx: stagingContext(),
      evidence: [punch('PUNCH_IN', ist(punchIn)), punch('PUNCH_OUT', ist(punchOut))],
      sessions: [{
        ...COMPLETE_SESSION,
        startWorkAt: ist(punchIn),
        logoutAt: ist(punchOut),
        totalWorkMinutes: 480,
        totalBreakMinutes: 60,
      }],
    });
    return service.evaluate('emp-1', DATE);
  };

  it.each([
    ['09:30', '18:30'],
    ['10:00', '19:00'],
    ['10:30', '19:30'],
  ])('%s Punch In is not late through the inclusive 10:30 cutoff', async (punchIn, punchOut) => {
    const result = await evaluateSpan(punchIn, punchOut);

    expect(result.lateMinutes).toBe(0);
    expect(result.exceptionFlags).not.toContain('LATE_BEYOND_PUNCH_WINDOW');
    expect(result.exceptionFlags).not.toContain('INSUFFICIENT_PRESENCE_SPAN');
    expect(result.evaluationState).toBe('CALCULATED');
  });

  it('10:31 Punch In with a full nine-hour presence is present and late', async () => {
    const result = await evaluateSpan('10:31', '19:31');

    expect(result.lateMinutes).toBe(1);
    expect(result.exceptionFlags).toEqual([]);
    expect(result.exceptionFlags).not.toContain('INSUFFICIENT_PRESENCE_SPAN');
    expect(result.evaluationState).toBe('CALCULATED');
    expect(result.calculationReason).toBe('REFINED_FULL_DAY');
    expect(result.leaveDeducted).toBe(0);
    expect(result.lwpDeducted).toBe(0);
    expect(result.status).toBe('PRESENT');
  });

  it('10:30:01 Punch In is late at the exact second boundary', async () => {
    const result = await evaluateSpan('10:30:01', '19:30:01');

    expect(result.lateMinutes).toBe(1);
    expect(result.exceptionFlags).toEqual([]);
    expect(result.evaluationState).toBe('CALCULATED');
    expect(result.calculationReason).toBe('REFINED_FULL_DAY');
    expect(result.leaveDeducted).toBe(0);
    expect(result.lwpDeducted).toBe(0);
  });

  it('10:00 to 19:00 satisfies the 540-minute presence span', async () => {
    const result = await evaluateSpan('10:00', '19:00');

    expect(result.exceptionFlags).not.toContain('INSUFFICIENT_PRESENCE_SPAN');
    expect(result.evaluationState).toBe('CALCULATED');
  });

  it('10:00 to 18:30 with 480 worked minutes is a refined short day', async () => {
    const result = await evaluateSpan('10:00', '18:30');

    expect(result.exceptionFlags).toEqual([]);
    expect(result.evaluationState).toBe('CALCULATED');
    expect(result.status).toBe('PRESENT');
    expect(result.calculationReason).toBe('REFINED_SHORT_DAY');
    expect(result.leaveDeducted).toBe(0);
    // Short hours are flagged, never deducted.
    expect(result.lwpDeducted).toBe(0);
  });

  it('10:31 to 19:00 keeps late and short-hours facts independently', async () => {
    const result = await evaluateSpan('10:31', '19:00');

    expect(result.lateMinutes).toBe(1);
    expect(result.status).toBe('PRESENT');
    expect(result.calculationReason).toBe('REFINED_SHORT_DAY');
    expect(result.evaluationState).toBe('CALCULATED');
  });
});

describe('AE-1 applicability gate', () => {
  const skipped = async (applicability: string, extra: any = {}) => {
    const { service, prisma } = rig({
      ctx: context({ top: { attendanceApplicability: applicability, ...extra } }),
    });
    const r = await service.evaluate('emp-1', DATE);
    return { r, prisma, service };
  };

  it('27. an EXEMPT employee gets no official classification', async () => {
    const { r } = await skipped('EXEMPT');
    expect(r.official).toBe(false);
    expect(r.status).toBeNull();
    expect(r.calculationReason).toBe('NOT_APPLICABLE_EXEMPT');
  });

  it('28. a NOT_EMPLOYED date gets no official classification', async () => {
    const { r } = await skipped('NOT_EMPLOYED');
    expect(r.official).toBe(false);
    expect(r.status).toBeNull();
    expect(r.calculationReason).toBe('NOT_APPLICABLE_NOT_EMPLOYED');
  });

  it('29. a BLOCKED context produces no classification and is never persisted', async () => {
    const { service, prisma } = rig({
      ctx: context({
        top: {
          attendanceApplicability: 'BLOCKED',
          contextResolved: false,
          blockingReasons: ['MISSING_SHIFT_ASSIGNMENT'],
        },
      }),
    });

    const out = await service.evaluateAndPersist('emp-1', DATE);

    expect(out.result.official).toBe(false);
    expect(out.result.status).toBeNull();
    expect(out.result.calculationReason).toBe('CONTEXT_BLOCKED');
    expect(out.result.requiresReview).toBe(true);
    expect(out.persisted).toBe(false);
    expect(prisma.dailyAttendance.upsert).not.toHaveBeenCalled();
  });
});

describe('AE-1 persistence, provenance and safety', () => {
  const completeDay = () => ({
    evidence: [punch('PUNCH_IN', ist('10:00')), punch('PUNCH_OUT', ist('19:30'))],
    sessions: [COMPLETE_SESSION],
  });

  it('30. repeated evaluation with identical facts writes once', async () => {
    const first = rig(completeDay());
    const written = await first.service.evaluateAndPersist('emp-1', DATE);
    expect(written.persisted).toBe(true);
    expect(first.prisma.dailyAttendance.upsert).toHaveBeenCalledTimes(1);

    // Second pass, same facts, with the row now present.
    const second = rig({
      ...completeDay(),
      existingRecord: {
        id: 'da-1',
        locked: false,
        evaluationState: 'CALCULATED',
        sourceFingerprint: written.result.sourceFingerprint,
      },
    });
    const again = await second.service.evaluateAndPersist('emp-1', DATE);

    expect(again.persisted).toBe(false);
    expect(again.reason).toBe('UNCHANGED');
    expect(second.prisma.dailyAttendance.upsert).not.toHaveBeenCalled();
  });

  it('31. changed source facts produce a controlled update, not a duplicate', async () => {
    const { service, prisma } = rig({
      ...completeDay(),
      existingRecord: {
        id: 'da-1',
        locked: false,
        evaluationState: 'CALCULATED',
        sourceFingerprint: 'a-stale-digest',
      },
    });

    const out = await service.evaluateAndPersist('emp-1', DATE);

    expect(out.persisted).toBe(true);
    // upsert on the unique (userId, date) key: one row, updated in place.
    expect(prisma.dailyAttendance.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.dailyAttendance.upsert.mock.calls[0][0].where).toEqual({
      userId_date: expect.objectContaining({ userId: 'emp-1' }),
    });
  });

  it('32. a locked or finalized day is never recalculated over', async () => {
    for (const existing of [
      { id: 'da-1', locked: true, evaluationState: 'CALCULATED', sourceFingerprint: 'x' },
      { id: 'da-1', locked: false, evaluationState: 'FINALIZED', sourceFingerprint: 'x' },
    ]) {
      const { service, prisma } = rig({ ...completeDay(), existingRecord: existing });
      const out = await service.evaluateAndPersist('emp-1', DATE);

      expect(out.persisted).toBe(false);
      expect(out.reason).toBe('LOCKED');
      expect(prisma.dailyAttendance.upsert).not.toHaveBeenCalled();
    }
  });

  it('33. full source provenance is retained on the result and the row', async () => {
    const { service, prisma } = rig(completeDay());
    const out = await service.evaluateAndPersist('emp-1', DATE);

    expect(out.result.provenance).toMatchObject({
      resolverVersion: 1,
      evaluatorVersion: 3,
      employeeProfileId: 'prof-1',
      attendancePolicyId: 'ap-1',
      attendancePolicyVersion: 3,
      shiftPolicyId: 'shift-1',
      shiftPolicyVersion: 2,
      holidayCalendarId: 'hc-1',
      weeklyOffPolicyId: 'wo-1',
      punchInEvidenceId: 'ev-PUNCH_IN',
      punchOutEvidenceId: 'ev-PUNCH_OUT',
      workSessionIds: ['ws-1'],
    });

    const row = prisma.dailyAttendance.upsert.mock.calls[0][0].create;
    expect(row.attendancePolicyVersion).toBe(3);
    expect(row.shiftPolicyId).toBe('shift-1');
    expect(row.workSessionIds).toEqual(['ws-1']);
    expect(row.evaluatorVersion).toBe(3);
    expect(row.sourceFingerprint).toEqual(expect.any(String));
    expect(row.calculationReason).toBe('REFINED_FULL_DAY');
  });

  it('34. punch evidence is never updated or deleted', async () => {
    const { service, prisma } = rig(completeDay());
    await service.evaluateAndPersist('emp-1', DATE);

    expect(prisma.attendancePunchEvidence.update).not.toHaveBeenCalled();
    expect(prisma.attendancePunchEvidence.updateMany).not.toHaveBeenCalled();
    expect(prisma.attendancePunchEvidence.delete).not.toHaveBeenCalled();
    expect(prisma.attendancePunchEvidence.deleteMany).not.toHaveBeenCalled();
    expect(prisma.attendancePunchEvidence.create).not.toHaveBeenCalled();
  });

  it('35. workday totals are read, not recomputed', async () => {
    // The punch span is 570 minutes (10:00 to 19:30). The session says 540
    // worked and 30 break. Reading 540 proves the evaluator trusts the workday
    // engine's totals instead of re-deriving them from the punch timestamps.
    const { service } = rig(completeDay());
    const r = await service.evaluate('emp-1', DATE);

    expect(r.workedMinutes).toBe(540);
    expect(r.breakMinutes).toBe(30);
    const spanMinutes =
      (ist('19:30').getTime() - ist('10:00').getTime()) / 60_000;
    expect(spanMinutes).toBe(570);
    expect(r.workedMinutes).not.toBe(spanMinutes);
  });

  it('36. no work session or leave record is ever mutated', async () => {
    const { service, prisma } = rig(completeDay());
    await service.evaluateAndPersist('emp-1', DATE);

    expect(prisma.workSession.update).not.toHaveBeenCalled();
    expect(prisma.workSession.updateMany).not.toHaveBeenCalled();
    expect(prisma.workSession.create).not.toHaveBeenCalled();
    expect(prisma.leaveRequest.update).not.toHaveBeenCalled();
    expect(prisma.leaveRequest.updateMany).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('37. the fingerprint ignores evaluation time so idempotency holds', async () => {
    const a = rig(completeDay());
    const b = rig(completeDay());

    const r1 = await a.service.evaluate('emp-1', DATE);
    await new Promise((r) => setTimeout(r, 5));
    const r2 = await b.service.evaluate('emp-1', DATE);

    expect(r1.evaluatedAt.getTime()).not.toBe(0);
    expect(r1.sourceFingerprint).toBe(r2.sourceFingerprint);
  });
});

/**
 * Canonical figures exposed on the result: presenceMinutes and requiredMinutes.
 *
 * These were already computed inside the evaluator and compared against each
 * other; they simply never reached DailyAttendanceResult, so every consumer
 * re-derived them. The frontend still does, against a hardcoded 540.
 *
 * The rule under test is narrow: expose what was measured, and expose NOTHING
 * where nothing was measured. A zero would assert a shortfall, and a
 * substituted requirement would invent a bar for a day nobody was judged
 * against. Both are worse than an absent figure.
 */
describe('AE-1 canonical figures', () => {
  // -- 1. Normal complete day --------------------------------------------
  it('F1. a complete workday exposes the measured presence and the bar it met', async () => {
    const { service } = rig({
      evidence: [punch('PUNCH_IN', ist('10:00')), punch('PUNCH_OUT', ist('19:30'))],
      sessions: [COMPLETE_SESSION],
    });
    const r = await service.evaluate('emp-1', DATE);

    // 10:00 to 19:30 is 570 minutes of presence against a 540 requirement.
    expect(r.presenceMinutes).toBe(570);
    expect(r.requiredMinutes).toBe(540);
    // The status must be exactly what it was before these fields existed.
    expect(r.status).toBe('PRESENT');
    expect(r.evaluationState).toBe('CALCULATED');
  });

  it('F1b. presence is punch out minus punch in, not the session total', async () => {
    const { service } = rig({
      evidence: [punch('PUNCH_IN', ist('10:00')), punch('PUNCH_OUT', ist('19:30'))],
      sessions: [COMPLETE_SESSION],
    });
    const r = await service.evaluate('emp-1', DATE);

    // The session reports 540 worked minutes. Presence is the 570-minute span.
    // If these two ever coincide the test stops proving anything, so the
    // fixture keeps them deliberately different.
    expect(r.presenceMinutes).toBe(570);
    expect(r.workedMinutes).toBe(540);
    expect(r.presenceMinutes).not.toBe(r.workedMinutes);
  });

  // -- 2. Active current day ---------------------------------------------
  it('F2. an open day has no presence yet, but does report the requirement', async () => {
    const { service } = rig({
      evidence: [punch('PUNCH_IN', ist('10:00'))],
      sessions: [{ ...COMPLETE_SESSION, logoutAt: null, status: 'LOGGED_IN' }],
    });
    const r = await service.evaluate('emp-1', DATE);

    // A mid-day presence figure compared against the requirement would read as
    // a shortfall all morning.
    expect(r.presenceMinutes).toBeNull();
    expect(r.requiredMinutes).toBe(540);
    expect(r.exceptionFlags).toContain('WORKDAY_STILL_OPEN');
  });

  // -- 3. A date with nothing on it --------------------------------------
  it('F3. a day with no evidence reports no presence, never zero', async () => {
    const { service } = rig({ evidence: [], sessions: [] });
    const r = await service.evaluate('emp-1', DATE);

    expect(r.presenceMinutes).toBeNull();
    expect(r.presenceMinutes).not.toBe(0);
    expect(r.requiredMinutes).toBe(540);
    expect(r.exceptionFlags).toContain('NO_ATTENDANCE_EVIDENCE');
  });

  // -- 4. Holiday --------------------------------------------------------
  it('F4. a holiday has no presence and no requirement', async () => {
    const { service } = rig({
      ctx: context({
        calendar: {
          expectedCompanyWorkingDay: false,
          holiday: {
            isHoliday: true,
            holidayId: 'h-1',
            calendarId: 'hc-1',
            name: 'Onam',
            optional: false,
          },
        },
      }),
    });
    const r = await service.evaluate('emp-1', DATE);

    expect(r.status).toBe('HOLIDAY');
    // No nine-hour bar is substituted for a day nobody was expected to work.
    expect(r.requiredMinutes).toBeNull();
    expect(r.presenceMinutes).toBeNull();
  });

  // -- 5. Weekly off -----------------------------------------------------
  it('F5. a weekly off has no presence and no requirement', async () => {
    const { service } = rig({
      ctx: context({
        calendar: {
          expectedCompanyWorkingDay: false,
          weeklyOff: { isWeeklyOff: true, reasons: ['SUNDAY'], policyId: 'wo-1' },
        },
      }),
    });
    const r = await service.evaluate('emp-1', DATE);

    expect(r.status).toBe('WEEKLY_OFF');
    expect(r.requiredMinutes).toBeNull();
    expect(r.presenceMinutes).toBeNull();
  });

  // -- 6 and 7. Context blocked: policy or calendar unresolved -----------
  it('F6. a blocked context fabricates neither figure', async () => {
    const { service } = rig({
      ctx: context({ top: { attendanceApplicability: 'BLOCKED', contextResolved: false } }),
    });
    const r = await service.evaluate('emp-1', DATE);

    expect(r.official).toBe(false);
    expect(r.calculationReason).toBe('CONTEXT_BLOCKED');
    expect(r.evaluationState).toBe('NEEDS_REVIEW');
    expect(r.presenceMinutes).toBeNull();
    expect(r.requiredMinutes).toBeNull();
  });

  // -- 8. Exempt and not employed ----------------------------------------
  it.each([
    ['EXEMPT', 'NOT_APPLICABLE_EXEMPT'],
    ['NOT_EMPLOYED', 'NOT_APPLICABLE_NOT_EMPLOYED'],
  ])('F8. %s produces no figures at all', async (applicability, reason) => {
    const { service } = rig({
      ctx: context({ top: { attendanceApplicability: applicability } }),
    });
    const r = await service.evaluate('emp-1', DATE);

    expect(r.official).toBe(false);
    expect(r.calculationReason).toBe(reason);
    expect(r.presenceMinutes).toBeNull();
    expect(r.requiredMinutes).toBeNull();
  });

  // -- 9. Incomplete punch pair ------------------------------------------
  it('F9. a missing punch out leaves presence unmeasured', async () => {
    const { service } = rig({
      evidence: [punch('PUNCH_IN', ist('10:00'))],
      sessions: [COMPLETE_SESSION],
    });
    const r = await service.evaluate('emp-1', DATE);

    expect(r.exceptionFlags).toContain('MISSING_PUNCH_OUT');
    // No end time is fabricated, so presence has no right edge.
    expect(r.presenceMinutes).toBeNull();
    expect(r.requiredMinutes).toBe(540);
  });

  // -- Full-day leave ----------------------------------------------------
  it('F10. an approved full-day leave carries no presence requirement', async () => {
    const { service } = rig({
      leaves: [
        {
          id: 'lr-1',
          userId: 'emp-1',
          status: 'APPROVED',
          startDate: new Date(DATE + 'T00:00:00.000Z'),
          endDate: new Date(DATE + 'T00:00:00.000Z'),
          isHalfDay: false,
          leaveType: 'CASUAL',
          paidDays: 1,
          unpaidDays: 0,
          totalDays: 1,
        },
      ],
    });
    const r = await service.evaluate('emp-1', DATE);

    expect(r.status).toBe('LEAVE');
    expect(r.requiredMinutes).toBeNull();
    expect(r.presenceMinutes).toBeNull();
  });

  // -- The requirement follows the policy, never a constant --------------
  it('F11. the requirement comes from the shift, then the policy', async () => {
    const fromShift = rig({
      ctx: context({ shift: { minimumWorkingMinutes: 480 } }),
      evidence: [punch('PUNCH_IN', ist('10:00')), punch('PUNCH_OUT', ist('19:30'))],
      sessions: [COMPLETE_SESSION],
    });
    expect((await fromShift.service.evaluate('emp-1', DATE)).requiredMinutes).toBe(480);

    // With no shift figure the attendance policy answers instead.
    const fromPolicy = rig({
      ctx: context({
        shift: { minimumWorkingMinutes: undefined },
        attendancePolicy: { minimumWorkingMinutes: 420 },
      }),
      evidence: [punch('PUNCH_IN', ist('10:00')), punch('PUNCH_OUT', ist('19:30'))],
      sessions: [COMPLETE_SESSION],
    });
    expect((await fromPolicy.service.evaluate('emp-1', DATE)).requiredMinutes).toBe(420);
  });

  // -- The exposure must not have moved any judgment ---------------------
  it('F12. exposing the figures changed no shortfall judgment', async () => {
    // 420 minutes of presence against a 540 requirement: short hours, a
    // calculated verdict with no deduction.
    const { service } = rig({
      evidence: [punch('PUNCH_IN', ist('10:00')), punch('PUNCH_OUT', ist('17:00'))],
      sessions: [{ ...COMPLETE_SESSION, logoutAt: ist('17:00'), totalWorkMinutes: 390 }],
    });
    const r = await service.evaluate('emp-1', DATE);

    expect(r.presenceMinutes).toBe(420);
    expect(r.requiredMinutes).toBe(540);
    expect(r.exceptionFlags).toEqual([]);
    expect(r.status).toBe('PRESENT');
    expect(r.calculationReason).toBe('REFINED_SHORT_DAY');
    expect(r.evaluationState).toBe('CALCULATED');
  });
});

describe('confirmed attendance rules (2026-10-31)', () => {
  const span = async (from: string, to: string) =>
    rig({ evidence: [punch('PUNCH_IN', ist(from)), punch('PUNCH_OUT', ist(to))] }).service.evaluate('emp-1', DATE);

  it('nine hours first punch-in to last punch-out, breaks included, is Present', async () => {
    const r = await span('09:30', '18:30');
    expect(r).toMatchObject({ status: 'PRESENT', calculationReason: 'REFINED_FULL_DAY', evaluationState: 'CALCULATED', lwpDeducted: 0 });
  });

  it('five hours or less is a half day; just over five hours is short hours', async () => {
    expect((await span('11:30', '16:30')).status).toBe('HALF_DAY');
    const short = await span('11:29', '16:30');
    expect(short).toMatchObject({ status: 'PRESENT', calculationReason: 'REFINED_SHORT_DAY', lwpDeducted: 0 });
  });

  it('arriving at or after 1:00 PM is a half day', async () => {
    expect((await span('13:00', '20:00')).status).toBe('HALF_DAY');
    expect((await span('12:59', '20:00')).calculationReason).toBe('REFINED_SHORT_DAY');
  });

  it('leaving at or before 4:00 PM without nine hours is a half day', async () => {
    expect((await span('09:30', '16:00')).status).toBe('HALF_DAY');
    expect((await span('09:30', '16:01')).calculationReason).toBe('REFINED_SHORT_DAY');
  });

  // Owner's rule, 7 Dec 2026: a half day is complete at 4.5 hours (first or
  // second half); fewer hours is a half day with short hours; over 5 and under
  // 9 hours on a full day is short hours.
  it('two to three hours is a half day judged against the 4.5-hour half-day requirement', async () => {
    const r = await span('10:00', '12:30');
    expect(r).toMatchObject({ status: 'HALF_DAY', calculationReason: 'REFINED_HALF_DAY', evaluationState: 'CALCULATED' });
    expect(r.presenceMinutes).toBe(150);
    expect(r.requiredMinutes).toBe(270);
  });

  it('four and a half to five hours is a complete half day', async () => {
    const r = await span('10:00', '14:45');
    expect(r).toMatchObject({ status: 'HALF_DAY', requiredMinutes: 270 });
    expect(r.presenceMinutes).toBeGreaterThanOrEqual(270);
  });

  it('five hours is the half-day limit whatever the saved half-day setting says', async () => {
    const { service } = rig({
      evidence: [punch('PUNCH_IN', ist('11:30')), punch('PUNCH_OUT', ist('16:30'))],
      ctx: context({ attendancePolicy: { halfDayMaximumMinutes: 270 } }),
    });
    expect((await service.evaluate('emp-1', DATE)).status).toBe('HALF_DAY');
  });

  it('six and a half hours on a full day is short hours against nine hours', async () => {
    const r = await span('10:00', '16:30');
    expect(r).toMatchObject({ status: 'PRESENT', calculationReason: 'REFINED_SHORT_DAY', requiredMinutes: 540, presenceMinutes: 390 });
  });

  it('a punch-in after the last punch-out leaves the departure unknown: Needs Review', async () => {
    const r = await rig({
      evidence: [punch('PUNCH_IN', ist('09:30')), punch('PUNCH_OUT', ist('13:00')), punch('PUNCH_IN', ist('14:00'))],
      sessions: [{ ...COMPLETE_SESSION, autoClosed: true, logoutAt: ist('21:00') }],
    }).service.evaluate('emp-1', DATE);
    expect(r).toMatchObject({ status: 'MISSING_PUNCH', evaluationState: 'NEEDS_REVIEW', punchOutAt: null });
    expect(r.exceptionFlags).toContain('MISSING_PUNCH_OUT');
  });

  it('a punch-out with no punch-in is Needs Review', async () => {
    const r = await rig({ evidence: [punch('PUNCH_OUT', ist('18:30'))], sessions: [COMPLETE_SESSION] }).service.evaluate('emp-1', DATE);
    expect(r).toMatchObject({ status: 'MISSING_PUNCH', evaluationState: 'NEEDS_REVIEW', punchInAt: null });
  });

  describe('Start Work / End Work sessions with no punch', () => {
    const sessionOnly = (punchEvidenceRequiredFrom?: string, session: any = COMPLETE_SESSION) =>
      rig({ evidence: [], sessions: [session], punchEvidenceRequiredFrom }).service.evaluate('emp-1', DATE);

    it('before photo punches went live, the session times decide the day', async () => {
      const r = await sessionOnly('2026-09-01');
      expect(r).toMatchObject({ status: 'PRESENT', calculationReason: 'REFINED_FULL_DAY', evaluationState: 'CALCULATED' });
      expect(r.punchInAt).toEqual(ist('10:00'));
      expect(r.punchOutAt).toEqual(ist('19:30'));
    });

    it('before go-live, a 21:00 auto-close is never a punch-out', async () => {
      const r = await sessionOnly('2026-09-01', { ...COMPLETE_SESSION, autoClosed: true, logoutAt: ist('21:00') });
      expect(r).toMatchObject({ status: 'MISSING_PUNCH', evaluationState: 'NEEDS_REVIEW', punchOutAt: null });
    });

    it('from go-live, a session is not attendance evidence: Absent', async () => {
      const r = await sessionOnly(DATE);
      expect(r).toMatchObject({ status: 'ABSENT', evaluationState: 'CALCULATED', lwpDeducted: 1 });
    });

    it('with no go-live date configured, the day waits for review', async () => {
      const r = await sessionOnly(undefined);
      expect(r.evaluationState).toBe('NEEDS_REVIEW');
      expect(r.exceptionFlags).toContain('MISSING_PUNCH');
    });
  });
});
