/**
 * Insights dashboard 02 (Leave) against real PostgreSQL.
 *
 * Every expected number below is worked out by hand from the rows seeded
 * here, not from the code under test. Names and ids are synthetic.
 *
 * "Now" is Thursday 2026-11-19 11:30 IST (06:00Z). This week: Mon 16 to
 * Sun 22 November. Next week: Mon 23 to Sun 29. Financial year 2026-2027.
 * Past days of this month: 1 to 18 November.
 *
 * Stand-ins (existing services the page only reads through): processing mode
 * = OFFICIAL, the switch = on, the leave length of an unsettled request =
 * Monday-to-Friday days (throws "calendar setup pending" for December
 * requests), policy versions = a plain read of leave_policies. Everything
 * else is real: the Prisma client, the scope helper,
 * OperationalHierarchyScopeService and the rows.
 *
 * People (department A unless noted): ADM admin; HR employee with the HR
 * flag; TL team lead (E1 and E2 report to TL); E1; E2; EB (department B);
 * LEFT former employee (inactive); SYS system account.
 *
 * Leave policies: company series "lp-co" 14 days from 1 May; series
 * "lp-special" 20 days from 1 April, assigned to EB on EB's attendance
 * profile. Both cover today; for people with no assignment the newest one
 * governs (as the existing resolver orders them), so "lp-co".
 *
 * Leave requests (dates in IST):
 *   R1  E1   ANNUAL  approved      Thu 19 - Fri 20 Nov, settled paid 2
 *   R2  EB   ANNUAL  approved      Thu 19 Nov half day, settled paid 0.5
 *   R3  E2   ANNUAL  approved      Tue 24 - Wed 25 Nov, not settled (length 2)
 *   R4  ADM  ANNUAL  APPROVED, stage HR_REVIEW, 19 Nov  <- counts as approved (owner decision, 20 Nov)
 *   R5  TL   pending, manager stage, sent 10 Nov                <- waited 9 days
 *   R6  E1   pending, HR stage, sent 17 Nov                     <- waited 2 days
 *   R7  E2   pending emergency, proof due 18 Nov, none sent, sent 17 Nov  <- proof, overdue
 *   R8  EB   pending emergency, proof due 20 Nov, one file but no stamp, sent 18 Nov  <- manager, owes nothing
 *   R9  ADM  approved emergency (ANNUAL), 5 Nov, proof due 6 Nov, none  <- owes proof, overdue
 *   R10 ADM  pending, manager stage, sent 1 Nov                 <- waited 18 days; not "waiting" for ADM themself
 *   R11 SYS  pending, sent 1 Oct                                <- never counted
 *   R12 E1   COMP_OFF approved, Mon 12 Oct, not settled (length 1)
 *   R13 E2   UNPAID approved, 14 - 15 Sep, settled unpaid 2
 *   R14 E1   ANNUAL rejected, proof due 10 Nov, none            <- owes nothing
 *   R15 LEFT ANNUAL approved, Mon 16 Nov, settled paid 1
 *   R16 E1   ANNUAL approved, 10 Nov 2025 (last year), paid 1   <- not this year
 *   R17 HR   ANNUAL emergency approved, 1 Dec, not settled, cannot be measured yet
 *
 * Day records (past days unless noted):
 *   E2  14, 15 Sep  unpaid leave (1 each)
 *   ADM  5 Oct      paid leave 1
 *   E1  10 Nov      paid leave 1
 *   EB  11 Nov      half-day paid leave 0.5
 *   E2  12 Nov      unpaid leave 1
 *   TL  13 Nov      approved leave, settlement pending (unsettled 1)
 *   HR  15 Nov      weekly off
 *   E1  19 Nov      paid leave (today: not a past day)       <- not counted
 *   SYS 10 Nov      paid leave                                <- never counted
 *   E1  10 Mar 2026 paid leave (last year)                    <- not counted
 *
 * Comp off credits: E1 two available (expire 1 Dec), one expired, one
 * available but past its expiry (18 Nov). Leave left counts E1's as 2.
 */
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { LeaveInsightsService } from '../../src/modules/platform/insights/leave/leave-insights.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const DA = 'd-i2-a';
const DB = 'd-i2-b';
const ADM = 'u-i2-adm';
const HR = 'u-i2-hr';
const TL = 'u-i2-tl';
const E1 = 'u-i2-e1';
const E2 = 'u-i2-e2';
const EB = 'u-i2-eb';
const LEFT = 'u-i2-left';
const SYS = 'u-i2-sys';

const ROLE_OF: Record<string, string> = {
  [ADM]: 'ADMIN', [HR]: 'EMPLOYEE', [TL]: 'TEAM_LEAD', [E1]: 'EMPLOYEE', [E2]: 'EMPLOYEE', [EB]: 'EMPLOYEE', [LEFT]: 'EMPLOYEE', [SYS]: 'EMPLOYEE',
};
const DEPT_OF: Record<string, string> = { [ADM]: DA, [HR]: DA, [TL]: DA, [E1]: DA, [E2]: DA, [EB]: DB, [LEFT]: DA, [SYS]: DA };
const viewer = (id: string) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], isHR: id === HR });

const ist = (date: string, hhmm = '00:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const d = (date: string) => new Date(`${date}T00:00:00.000Z`);

function leave(id: string, userId: string, start: string, end: string, data: Record<string, unknown> = {}) {
  return {
    id,
    userId,
    type: 'ANNUAL',
    startDate: ist(start),
    endDate: ist(end),
    reason: 'synthetic',
    status: 'APPROVED',
    approvalStage: 'COMPLETE',
    submissionMode: 'STANDARD',
    createdAt: ist('2026-11-01', '09:00'),
    ...data,
  };
}

function day(userId: string, date: string, data: Record<string, unknown>) {
  return {
    userId,
    date: d(date),
    status: 'LEAVE',
    evaluationState: 'CALCULATED',
    workedMinutes: 0,
    lateMinutes: 0,
    leaveDeducted: 0,
    lwpDeducted: 0,
    exceptionFlags: [],
    evaluatedAt: ist(date, '11:20'),
    ...data,
  };
}

/** Monday-to-Friday company days from start to end (the stand-in leave length). */
function weekdayLength(tva: TVAService, start: Date, end: Date): number {
  let n = 0;
  for (let x = tva.companyBusinessDate(start); x <= tva.companyBusinessDate(end); ) {
    const wd = new Date(`${x}T12:00:00Z`).getUTCDay();
    if (wd !== 0 && wd !== 6) n += 1;
    const next = new Date(`${x}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    x = next.toISOString().slice(0, 10);
  }
  return n;
}

describe('I2 insights leave numbers (PostgreSQL)', () => {
  let prisma: PrismaService;
  let insights: LeaveInsightsService;
  let balanceCalls = 0;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAvailabilityService(
      { get: async () => ({ leave: true }) } as any,
      { mode: async () => ({ mode: 'OFFICIAL' }) } as any,
    );
    const leaveBalance = {
      getLeaveBalance: async () => { balanceCalls += 1; throw new Error('must not be called'); },
      getDurationForRequest: async (start: Date, end: Date, isHalfDay: boolean) => {
        if (isHalfDay) return 0.5;
        if (tva.companyBusinessDate(start) >= '2026-12-01') {
          const error = new Error('calendar setup pending');
          error.name = 'LeaveCalendarUnresolvedError';
          throw error;
        }
        return weekdayLength(tva, start, end);
      },
    };
    const policies = { listVersions: (_kind: string, where: any) => prisma.leavePolicy.findMany({ where }) };
    insights = new LeaveInsightsService(prisma, tva, scopes, availability, leaveBalance as any, policies as any);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        leave_evidence, comp_off_credits, leave_requests, daily_attendance,
        employee_attendance_profiles, leave_policies, organization_reporting_lines, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I2 Alpha' }, { id: DB, name: 'I2 Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i2-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({
        data: {
          id,
          roleId: roleIds[ROLE_OF[id]],
          name: id.replace('u-i2-', 'Person '),
          departmentId: DEPT_OF[id],
          email: `${id}@integration.invalid`,
          password: 'x',
          isHR: id === HR,
          isActive: id !== LEFT,
          isSystemAccount: id === SYS,
          joiningDate: ist('2025-04-01'),
          lastWorkingDate: id === LEFT ? ist('2026-11-16') : null,
        } as any,
      });
    }
    await prisma.organizationReportingLine.createMany({
      data: [
        { id: 'orl-i2-e1', subjectUserId: E1, supervisorId: TL, departmentId: DA },
        { id: 'orl-i2-e2', subjectUserId: E2, supervisorId: TL, departmentId: DA },
      ] as any,
    });
    await prisma.leavePolicy.createMany({
      data: [
        { id: 'lp-i2-co', financialYear: '2026-2027', name: 'Company', policyKey: 'lp-co', status: 'ACTIVE', effectiveFrom: ist('2026-05-01'), totalPaidLeaves: 14 },
        { id: 'lp-i2-special', financialYear: '2026-2027', name: 'Special', policyKey: 'lp-special', status: 'ACTIVE', effectiveFrom: ist('2026-04-01'), totalPaidLeaves: 20 },
      ] as any,
    });
    await prisma.employeeAttendanceProfile.createMany({
      data: [{ userId: EB, category: 'REGULAR_EMPLOYEE', attendanceRequired: true, effectiveFrom: ist('2026-04-01'), assignedLeavePolicyId: 'lp-i2-special' }] as any,
    });

    await prisma.leaveRequest.createMany({
      data: [
        leave('R1', E1, '2026-11-19', '2026-11-20', { paidDays: 2, unpaidDays: 0 }),
        leave('R2', EB, '2026-11-19', '2026-11-19', { isHalfDay: true, halfDaySession: 'FIRST_HALF', paidDays: 0.5, unpaidDays: 0 }),
        leave('R3', E2, '2026-11-24', '2026-11-25'),
        leave('R4', ADM, '2026-11-19', '2026-11-19', { approvalStage: 'HR_REVIEW' }),
        leave('R5', TL, '2026-11-26', '2026-11-26', { status: 'PENDING', approvalStage: 'MANAGER_REVIEW', createdAt: ist('2026-11-10', '10:00') }),
        leave('R6', E1, '2026-12-07', '2026-12-07', { status: 'PENDING', approvalStage: 'HR_REVIEW', createdAt: ist('2026-11-17', '09:00') }),
        leave('R7', E2, '2026-11-17', '2026-11-17', { status: 'PENDING', approvalStage: 'MANAGER_REVIEW', submissionMode: 'EMERGENCY', evidenceDueOn: d('2026-11-18'), provisionallyApprovedAt: ist('2026-11-17', '08:00'), createdAt: ist('2026-11-17', '08:00') }),
        leave('R8', EB, '2026-11-18', '2026-11-18', { status: 'PENDING', approvalStage: 'MANAGER_REVIEW', submissionMode: 'EMERGENCY', evidenceDueOn: d('2026-11-20'), createdAt: ist('2026-11-18', '08:00') }),
        leave('R9', ADM, '2026-11-05', '2026-11-05', { submissionMode: 'EMERGENCY', evidenceDueOn: d('2026-11-06'), paidDays: 1, unpaidDays: 0 }),
        leave('R10', ADM, '2026-11-27', '2026-11-27', { status: 'PENDING', approvalStage: 'MANAGER_REVIEW', createdAt: ist('2026-11-01', '09:00') }),
        leave('R11', SYS, '2026-11-27', '2026-11-27', { status: 'PENDING', approvalStage: 'MANAGER_REVIEW', createdAt: ist('2026-10-01', '09:00') }),
        leave('R12', E1, '2026-10-12', '2026-10-12', { type: 'COMP_OFF' }),
        leave('R13', E2, '2026-09-14', '2026-09-15', { type: 'UNPAID', paidDays: 0, unpaidDays: 2 }),
        leave('R14', E1, '2026-11-09', '2026-11-09', { status: 'REJECTED', approvalStage: 'MANAGER_REVIEW', submissionMode: 'EMERGENCY', evidenceDueOn: d('2026-11-10') }),
        leave('R15', LEFT, '2026-11-16', '2026-11-16', { paidDays: 1, unpaidDays: 0 }),
        leave('R16', E1, '2025-11-10', '2025-11-10', { paidDays: 1, unpaidDays: 0 }),
        leave('R17', HR, '2026-12-01', '2026-12-01', { submissionMode: 'EMERGENCY' }),
      ] as any,
    });
    await prisma.leaveEvidence.create({
      data: { id: 'ev-i2-r8', leaveRequestId: 'R8', userId: EB, uploadedById: EB, fileName: 'note.pdf', mimeType: 'application/pdf', sizeBytes: 10, sha256: 'a'.repeat(64), storageKey: 'synthetic' } as any,
    });
    await prisma.compOffCredit.createMany({
      data: [
        { employeeId: E1, earnedFromBusinessDate: d('2026-11-01'), expiresAt: d('2026-12-01'), status: 'AVAILABLE' },
        { employeeId: E1, earnedFromBusinessDate: d('2026-11-08'), expiresAt: d('2026-12-01'), status: 'AVAILABLE' },
        { employeeId: E1, earnedFromBusinessDate: d('2026-10-01'), expiresAt: d('2026-10-31'), status: 'EXPIRED' },
        { employeeId: E1, earnedFromBusinessDate: d('2026-10-15'), expiresAt: d('2026-11-18'), status: 'AVAILABLE' },
      ] as any,
    });
    await prisma.dailyAttendance.createMany({
      data: [
        day(E2, '2026-09-14', { lwpDeducted: 1, calculationReason: 'APPROVED_UNPAID_LEAVE' }),
        day(E2, '2026-09-15', { lwpDeducted: 1, calculationReason: 'APPROVED_UNPAID_LEAVE' }),
        day(ADM, '2026-10-05', { leaveDeducted: 1, calculationReason: 'APPROVED_PAID_LEAVE' }),
        day(E1, '2026-11-10', { leaveDeducted: 1, calculationReason: 'APPROVED_PAID_LEAVE' }),
        day(EB, '2026-11-11', { status: 'HALF_DAY', punchInAt: ist('2026-11-11', '13:30'), punchOutAt: ist('2026-11-11', '18:00'), workedMinutes: 240, leaveDeducted: 0.5, calculationReason: 'APPROVED_HALF_DAY_LEAVE' }),
        day(E2, '2026-11-12', { lwpDeducted: 1, calculationReason: 'APPROVED_UNPAID_LEAVE' }),
        day(TL, '2026-11-13', { calculationReason: 'APPROVED_LEAVE_SETTLEMENT_PENDING' }),
        day(HR, '2026-11-15', { status: 'WEEKLY_OFF', calculationReason: 'WEEKLY_OFF' }),
        day(E1, '2026-11-19', { leaveDeducted: 1, calculationReason: 'APPROVED_PAID_LEAVE' }),
        day(SYS, '2026-11-10', { leaveDeducted: 1, calculationReason: 'APPROVED_PAID_LEAVE' }),
        day(E1, '2026-03-10', { leaveDeducted: 1, calculationReason: 'APPROVED_PAID_LEAVE' }),
      ] as any,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  describe('company view (admin)', () => {
    it('the six numbers', async () => {
      const { data, audience } = await insights.overview(viewer(ADM));
      expect(audience.kind).toBe('COMPANY');
      expect(data!.numbers).toEqual({
        onLeaveToday: 2.5,                                // E1 (R1) 1 + EB half day (R2) 0.5 + ADM (R4, approved at stage HR_REVIEW) 1
        needAnswer: { count: 4, oldestWaitDays: 9 },      // R5, R6, R7, R8; R10 is ADM's own; SYS never. Oldest R5 (10 -> 19 Nov)
        leaveDaysThisMonth: 1.5,                          // E1 10 Nov 1 + EB 11 Nov 0.5; today and SYS not counted
        unpaidDaysThisMonth: 1,                           // E2 12 Nov
        unsettledDaysThisMonth: 1,                        // TL 13 Nov
        offNextWeek: 1,                                   // E2 (R3); R5/R10 still pending
        owesProof: { count: 2, overdue: 2 },              // R7 (due 18) and R9 (due 6); R8 has a file; R14 rejected
      });
      // R4 is approved but its stage is HR_REVIEW, so Attendance does not record it as leave yet (FU6).
      expect(data!.approvedAtReviewStep).toBe(1);
    });

    it('what is waiting, split by who it waits for', async () => {
      const { data } = await insights.overview(viewer(ADM));
      expect(data!.waiting).toEqual({
        manager: { count: 2, oldestWaitDays: 9 },          // R5 (9 days), R8 (1 day)
        hr: { count: 1, oldestWaitDays: 2 },               // R6
        proof: { count: 1, oldestWaitDays: 2 },            // R7
      });
    });

    it('HR sees the admin\'s own pending request as waiting', async () => {
      const { data } = await insights.overview(viewer(HR));
      expect(data!.numbers.needAnswer).toEqual({ count: 5, oldestWaitDays: 18 }); // + R10, sent 1 Nov
      expect(data!.waiting.manager).toEqual({ count: 3, oldestWaitDays: 18 });
    });

    it('who is off this week, A to Z, with people per day', async () => {
      const { data } = await insights.overview(viewer(ADM));
      expect(data!.whoIsOff.people.map((p) => [p.name, p.days])).toEqual([
        ['Person adm', [null, null, null, 'FULL', null, null, null]], // R4: APPROVED at stage HR_REVIEW counts (owner, 20 Nov)
        ['Person e1', [null, null, null, 'FULL', 'FULL', null, null]],
        ['Person eb', [null, null, null, 'HALF', null, null, null]],
        ['Person left', ['FULL', null, null, null, null, null, null]],
      ]);
      expect(data!.whoIsOff.days.map((x) => x.people)).toEqual([1, 0, 0, 2.5, 1, 0, 0]); // Thu: ADM 1 + E1 1 + EB 0.5
    });

    it('leave per month of the year, from day records', async () => {
      const { data } = await insights.overview(viewer(ADM));
      const byMonth = Object.fromEntries(data!.byMonth!.map((m) => [m.month, [m.paid, m.unpaid]]));
      expect(byMonth).toEqual({
        '2026-04': [null, null], '2026-05': [null, null], '2026-06': [null, null], '2026-07': [null, null], '2026-08': [null, null],
        '2026-09': [0, 2],
        '2026-10': [1, 0],
        '2026-11': [1.5, 1],
        '2026-12': [null, null], '2027-01': [null, null], '2027-02': [null, null], '2027-03': [null, null],
      });
    });

    it('kinds of leave this year, in days', async () => {
      const { data } = await insights.overview(viewer(ADM));
      expect(data!.kinds).toEqual({
        planned: 6,        // R1 2 + R3 2 + R15 1 + R4 1 (approved, stage HR_REVIEW; counts since 20 Nov)
        emergency: null,   // R9 1 measured, but R17 cannot be measured yet
        halfDays: 0.5,     // R2
        compOff: 1,        // R12, Mon 12 Oct
        unpaid: 2,         // R13
        unmeasured: 1,     // R17
      });
    });

    it('leave left per person, A to Z, never through getLeaveBalance', async () => {
      const { data } = await insights.overview(viewer(ADM));
      expect(data!.balances.map((b) => [b.name, b.left, b.taken, b.compOffLeft, b.unpaidDays])).toEqual([
        ['Person adm', { value: 12, of: 14 }, 2, 0, 0],           // R9 1 + R4 1 (approved at stage HR_REVIEW counts, as in getLeaveBalance). Oct day record: unpaid 0
        ['Person e1', { value: 12, of: 14 }, 2, 2, 0],            // R1 2; R12 comp off not in the pool; two live credits
        ['Person e2', { value: 12, of: 14 }, 2, 0, 3],            // R3 measured 2; R13 unpaid not in the pool; 14, 15 Sep + 12 Nov
        ['Person eb', { value: 19.5, of: 20 }, 0.5, 0, 0],        // assigned 20-day series; R2 0.5
        ['Person hr', { value: null, of: null }, null, 0, null],  // R17 cannot be measured; only a weekly off on record
        ['Person tl', { value: 14, of: 14 }, 0, 0, 0],            // settlement-pending day: unpaid 0
      ]);
      expect(balanceCalls).toBe(0);
    });

    it('departments short next week', async () => {
      const { data } = await insights.overview(viewer(ADM));
      expect(data!.departmentsNextWeek).toEqual([
        { id: DA, name: 'I2 Alpha', off: 1, people: 5 },   // ADM, HR, TL, E1, E2 active; E2 off
        { id: DB, name: 'I2 Beta', off: 0, people: 1 },
      ]);
    });
  });

  describe('team view (team lead)', () => {
    it('only the people the lead can see: E1, E2, and HR as the scope helper answers', async () => {
      const { data, audience } = await insights.overview(viewer(TL));
      expect(audience).toEqual({ kind: 'TEAM', departmentId: null, currentReportsOnly: true });
      expect(data!.numbers).toEqual({
        onLeaveToday: 1,                                  // E1
        needAnswer: { count: 2, oldestWaitDays: 2 },      // R6, R7 (R5 is the lead's own, not in the team)
        leaveDaysThisMonth: 1,                            // E1 10 Nov
        unpaidDaysThisMonth: 1,                           // E2 12 Nov
        unsettledDaysThisMonth: 0,
        offNextWeek: 1,                                   // E2
        owesProof: { count: 1, overdue: 1 },              // R7
      });
      // The scope helper (visibleUserIds) also gives this lead HR, an employee of
      // the same department with no reporting line; HR has nothing this week.
      expect(data!.balances.map((b) => b.name)).toEqual(['Person e1', 'Person e2', 'Person hr']);
      expect(data!.whoIsOff.people.map((p) => p.name)).toEqual(['Person e1']);
      expect(data!.approvedAtReviewStep).toBe(0);        // R4 is ADM's, outside the team
    });
  });

  describe('a past date', () => {
    it('on Mon 16 Nov: LEFT is off; next week is 23 to 29', async () => {
      const { data } = await insights.overview(viewer(ADM), '2026-11-16');
      expect(data!.numbers.onLeaveToday).toBe(1);   // LEFT (R15)
      expect(data!.numbers.offNextWeek).toBe(1);    // E2 (R3)
      // Waits are counted to the page's day: R5 sent 10 Nov -> 6 days. R7/R8 sent later count 0.
      expect(data!.numbers.needAnswer.oldestWaitDays).toBe(6);
    });
  });
});
