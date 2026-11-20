/**
 * "Leave left" parity: the insights layer's read-only calculation
 * (LeaveInsightsService.leaveLeftFor and the "How much leave does each person
 * have left?" list) against the existing LeaveBalanceService.getLeaveBalance,
 * for the same person and financial year, on real PostgreSQL.
 *
 * The existing service is constructed and run ONLY here, on the throwaway
 * integration database. Its policy lookup (PolicyVersionService
 * .resolveWithHealth) may write a PolicyHealthIssue row when no policy covers
 * the day; that is expected here and asserted below so it is visible.
 *
 * Everything is real: Prisma, SettingsService (reads app_settings),
 * PolicyVersionService, EmployeeTimelineService, BusinessCalendarService,
 * LeaveWorkingDayService, LeaveBalanceService. The insights service gets the
 * same LeaveBalanceService instance for leave lengths, as it does in the app.
 *
 * "Now" is Thursday 2026-11-19 11:30 IST. Financial year 2026-2027
 * (getLeaveBalance(userId, 2026)). Every expected value is worked out by hand.
 *
 * Leave lengths with the leave authority OFF (the default): Monday to Saturday,
 * minus the legacy holiday list (3 Oct 2026 is on it).
 *
 * Leave policies (seeded after case 7):
 *   lp-co    company series, 14 days, ACTIVE from 1 Sep 2026
 *   lp-sp v1 18 days, SUPERSEDED, 1 Apr - 31 Jul 2026
 *   lp-sp v2 20 days, ACTIVE from 1 Aug 2026
 * On 19 Nov both lp-co and lp-sp v2 cover the day; with no assignment the
 * newest (lp-co, 1 Sep) governs -> 14. P6's profile names lp-sp v1, which
 * no longer covers the day, so the series is followed to v2 -> 20.
 *
 * People and leave (dates IST; "settled" = paidDays recorded):
 *   P1 no leave                                                     -> 14
 *   P2 paid: ANNUAL settled 2 (6-7 Jul); SICK unsettled Mon 7 - Wed 9 Sep = 3;
 *      EMERGENCY unsettled Fri 2 - Mon 5 Oct = 2 (3 Oct holiday, 4 Oct Sunday);
 *      ANNUAL pending 1 Dec (not taken); ANNUAL rejected 12 Oct (not taken);
 *      ANNUAL settled 1 on 10 Mar 2026 (last year)          taken 7 -> 7
 *   P3 unpaid: UNPAID settled unpaid 2 (10-11 Aug); UNPAID unsettled 17 Aug;
 *      ANNUAL settled as UNPAID (paid 0, unpaid 1) 24 Aug;
 *      ANNUAL settled PARTIAL 3 days (paid 1, unpaid 2) 7-9 Sep  taken 1 -> 13
 *   P4 half days: ANNUAL half day unsettled 14 Sep = 0.5;
 *      CASUAL half day settled 0.5 on 12 Oct                 taken 1 -> 13
 *   P5 comp off: one credit USED by a COMP_OFF leave on 19 Oct (not paid
 *      leave), one AVAILABLE; ANNUAL settled 1 on 26 Oct      taken 1 -> 13
 *   P6 joined 1 Aug 2026, profile from 1 Aug naming lp-sp v1; ANNUAL settled
 *      2 on 7-8 Sep (no proration in either calculation)     20 - 2 -> 18
 *   P7 no leave policy at all (case 7 runs before any policy exists): both
 *      say unknown. Has an ANNUAL settled 1 on 2 Nov; once policies exist -> 13.
 *   P8 ANNUAL marked APPROVED but approval stage still MANAGER_REVIEW
 *      (the approve path used while the two-stage chain is off), unsettled
 *      2-3 Nov = 2; ANNUAL settled 1 on 9 Nov (stage COMPLETE).
 *      getLeaveBalance counts both: 14 - 3 = 11. The insights layer does not
 *      treat the first as approved, so it would say 13: THE TWO DIFFER, and
 *      the insights answer is now unknown ("—").
 *   ADM admin viewer, no leave                                      -> 14
 *
 * Leave authority ON (attendance_v2.leaveAuthorityEnabled = true): no holiday
 * calendar / weekly-off policy is seeded, so every unsettled full-day request
 * cannot be measured. getLeaveBalance then skips it (counts it in
 * unmeasuredRequests) and still gives a number; the insights layer gives
 * unknown. Half days (0.5 before any calendar) and settled requests measure.
 */
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { SettingsService } from '../../src/modules/platform/settings/settings.service';
import { PolicyVersionService } from '../../src/modules/platform/attendance/policy/policy-version.service';
import { EmployeeTimelineService } from '../../src/modules/platform/attendance/timeline/employee-timeline.service';
import { BusinessCalendarService } from '../../src/modules/platform/attendance/calendar/business-calendar.service';
import { LeaveWorkingDayService } from '../../src/modules/operations/leave/leave-working-day.service';
import { LeaveBalanceService, LeavePolicyUnresolvedError } from '../../src/modules/operations/leave/leave-balance.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { LeaveInsightsService } from '../../src/modules/platform/insights/leave/leave-insights.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const FY_START_YEAR = 2026;
const DEPT = 'd-i2b';
const ADM = 'u-i2b-adm';
const P = (n: number) => `u-i2b-p${n}`;
const PEOPLE = [1, 2, 3, 4, 5, 6, 7, 8].map(P);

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
    createdAt: ist('2026-04-02', '09:00'),
    ...data,
  };
}
const settled = (paidDays: number, unpaidDays = 0, fundingOutcome = unpaidDays === 0 ? 'PAID' : paidDays === 0 ? 'UNPAID' : 'PARTIAL') => ({
  paidDays,
  unpaidDays,
  fundingOutcome,
});

type Answer = { balance: number | null; allocation: number | null };

describe('I2b leave left: insights read-only calculation vs LeaveBalanceService.getLeaveBalance (PostgreSQL)', () => {
  let prisma: PrismaService;
  let balance: LeaveBalanceService;
  let insights: LeaveInsightsService;

  /** The existing answer; "no policy" (thrown or null allocation) maps to unknown. */
  async function existing(userId: string): Promise<Answer & { unmeasured: number }> {
    try {
      const r = await balance.getLeaveBalance(userId, FY_START_YEAR);
      return { balance: r.allocation === null ? null : r.balance, allocation: r.allocation, unmeasured: r.unmeasuredRequests };
    } catch (error) {
      if (error instanceof LeavePolicyUnresolvedError) return { balance: null, allocation: null, unmeasured: 0 };
      throw error;
    }
  }

  /** The per-person list, read the way the page reads it (admin, company view). */
  async function listRows(): Promise<Map<string, Answer>> {
    const { data } = await insights.overview({ id: ADM, role: { name: 'ADMIN' }, departmentId: DEPT, isHR: false });
    return new Map(data!.balances.map((b) => [b.userId, { balance: b.left.value, allocation: b.left.of }]));
  }

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const settings = new SettingsService(prisma, {} as any);
    const policies = new PolicyVersionService(prisma, tva);
    const timeline = new EmployeeTimelineService(prisma, tva);
    const workingDays = new LeaveWorkingDayService(tva, timeline, new BusinessCalendarService(prisma, tva));
    balance = new LeaveBalanceService(prisma, settings, tva, workingDays, policies, timeline);

    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAvailabilityService(
      { get: async () => ({ leave: true }) } as any,
      { mode: async () => ({ mode: 'OFFICIAL' }) } as any,
    );
    insights = new LeaveInsightsService(prisma, tva, scopes, availability, balance, policies);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        leave_evidence, comp_off_credits, leave_requests, daily_attendance, policy_health_issues,
        employee_attendance_profiles, leave_policies, organization_reporting_lines, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.appSetting.deleteMany({ where: { key: { in: ['attendance_v2', 'leave_policy'] } } });

    await prisma.department.create({ data: { id: DEPT, name: 'I2b Dept' } as any });
    const roles: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roles[name] = (await prisma.role.create({ data: { id: `r-i2b-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const id of [ADM, ...PEOPLE]) {
      await prisma.user.create({
        data: {
          id,
          roleId: id === ADM ? roles.ADMIN : roles.EMPLOYEE,
          name: id.replace('u-i2b-', 'Person '),
          departmentId: DEPT,
          email: `${id}@integration.invalid`,
          password: 'x',
          isActive: true,
          joiningDate: id === P(6) ? ist('2026-08-01') : ist('2025-04-01'),
        } as any,
      });
    }

    await prisma.leaveRequest.createMany({
      data: [
        // P2 paid leave
        leave('L2a', P(2), '2026-07-06', '2026-07-07', settled(2)),
        leave('L2b', P(2), '2026-09-07', '2026-09-09', { type: 'SICK' }),
        leave('L2c', P(2), '2026-10-02', '2026-10-05', { type: 'EMERGENCY', submissionMode: 'EMERGENCY' }),
        leave('L2d', P(2), '2026-12-01', '2026-12-01', { status: 'PENDING', approvalStage: 'MANAGER_REVIEW' }),
        leave('L2e', P(2), '2026-10-12', '2026-10-12', { status: 'REJECTED' }),
        leave('L2f', P(2), '2026-03-10', '2026-03-10', settled(1)),
        // P3 unpaid leave
        leave('L3a', P(3), '2026-08-10', '2026-08-11', { type: 'UNPAID', ...settled(0, 2) }),
        leave('L3b', P(3), '2026-08-17', '2026-08-17', { type: 'UNPAID' }),
        leave('L3c', P(3), '2026-08-24', '2026-08-24', settled(0, 1)),
        leave('L3d', P(3), '2026-09-07', '2026-09-09', settled(1, 2)),
        // P4 half days
        leave('L4a', P(4), '2026-09-14', '2026-09-14', { isHalfDay: true, halfDaySession: 'FIRST_HALF' }),
        leave('L4b', P(4), '2026-10-12', '2026-10-12', { type: 'CASUAL', isHalfDay: true, halfDaySession: 'SECOND_HALF', ...settled(0.5) }),
        // P5 comp off earned and used
        leave('L5a', P(5), '2026-10-19', '2026-10-19', { type: 'COMP_OFF' }),
        leave('L5b', P(5), '2026-10-26', '2026-10-26', settled(1)),
        // P6 joined mid-year
        leave('L6a', P(6), '2026-09-07', '2026-09-08', settled(2)),
        // P7 no policy (later: company policy)
        leave('L7a', P(7), '2026-11-02', '2026-11-02', settled(1)),
        // P8 approved without a complete approval chain
        leave('L8a', P(8), '2026-11-02', '2026-11-03', { approvalStage: 'MANAGER_REVIEW' }),
        leave('L8b', P(8), '2026-11-09', '2026-11-09', settled(1)),
      ] as any,
    });
    await prisma.compOffCredit.createMany({
      data: [
        { employeeId: P(5), earnedFromBusinessDate: d('2026-10-10'), expiresAt: d('2026-11-09'), status: 'USED', usedAt: ist('2026-10-19', '09:00'), leaveRequestId: 'L5a' },
        { employeeId: P(5), earnedFromBusinessDate: d('2026-11-07'), expiresAt: d('2026-12-07'), status: 'AVAILABLE' },
      ] as any,
    });
  });

  afterAll(async () => {
    await prisma?.appSetting.deleteMany({ where: { key: 'attendance_v2' } });
    await prisma?.$disconnect();
  });

  it('case 7, no leave policy at all: both say unknown', async () => {
    const before = await (prisma as any).policyHealthIssue.count();
    expect(await existing(P(7))).toEqual({ balance: null, allocation: null, unmeasured: 0 });
    expect(await insights.leaveLeftFor(P(7))).toEqual({ balance: null, allocation: null });
    expect((await listRows()).get(P(7))).toEqual({ balance: null, allocation: null });
    // The existing lookup records one "no policy" health finding
    // (LEAVE_POLICY:NO_POLICY), a write allowed only on this throwaway
    // database. The insights reads never write.
    const afterExisting = await (prisma as any).policyHealthIssue.count();
    expect(afterExisting).toBe(before + 1);
    await insights.leaveLeftFor(P(7));
    await listRows();
    expect(await (prisma as any).policyHealthIssue.count()).toBe(afterExisting);
  });

  describe('with leave policies', () => {
    beforeAll(async () => {
      await prisma.leavePolicy.createMany({
        data: [
          { id: 'lp-i2b-co', financialYear: '2026-2027', name: 'Company', policyKey: 'lp-co', version: 1, status: 'ACTIVE', effectiveFrom: ist('2026-09-01'), totalPaidLeaves: 14 },
          { id: 'lp-i2b-sp1', financialYear: '2026-2027', name: 'Special', policyKey: 'lp-sp', version: 1, status: 'SUPERSEDED', effectiveFrom: ist('2026-04-01'), effectiveTo: ist('2026-07-31'), totalPaidLeaves: 18 },
          { id: 'lp-i2b-sp2', financialYear: '2026-2027', name: 'Special', policyKey: 'lp-sp', version: 2, status: 'ACTIVE', effectiveFrom: ist('2026-08-01'), totalPaidLeaves: 20 },
        ] as any,
      });
      await prisma.employeeAttendanceProfile.create({
        data: { userId: P(6), category: 'REGULAR_EMPLOYEE', attendanceRequired: true, effectiveFrom: ist('2026-08-01'), assignedLeavePolicyId: 'lp-i2b-sp1' } as any,
      });
    });

    describe('leave authority OFF (the default; no attendance_v2 setting stored)', () => {
      const cases: Array<[string, string, Answer]> = [
        ['1 no leave taken', P(1), { balance: 14, allocation: 14 }],
        ['2 paid leave taken (settled 2 + 3 + 2 with a holiday and a Sunday)', P(2), { balance: 7, allocation: 14 }],
        ['3 unpaid leave taken (only the paid part of a partial counts)', P(3), { balance: 13, allocation: 14 }],
        ['4 half days', P(4), { balance: 13, allocation: 14 }],
        ['5 comp off earned and used', P(5), { balance: 13, allocation: 14 }],
        ['6 joined mid-year, assigned series followed to its current version', P(6), { balance: 18, allocation: 20 }],
        ['7 once a company policy exists', P(7), { balance: 13, allocation: 14 }],
        ['admin, no leave', ADM, { balance: 14, allocation: 14 }],
      ];

      it.each(cases)('case %s: same answer', async (_label, userId, expected) => {
        const old = await existing(userId);
        expect({ balance: old.balance, allocation: old.allocation }).toEqual(expected);
        expect(old.unmeasured).toBe(0);
        expect(await insights.leaveLeftFor(userId)).toEqual(expected);
        expect((await listRows()).get(userId)).toEqual(expected);
      });

      it('case 8, approved without a complete approval chain (legacy single-step approval): same answer since 20 Nov', async () => {
        // Owner decision 20 Nov: APPROVED counts whatever the approval stage,
        // exactly as getLeaveBalance counts it. Until then this case was "—".
        const old = await existing(P(8));
        expect(old).toEqual({ balance: 11, allocation: 14, unmeasured: 0 }); // 14 - (2 + 1)
        expect(await insights.leaveLeftFor(P(8))).toEqual({ balance: 11, allocation: 14 });
        expect((await listRows()).get(P(8))).toEqual({ balance: 11, allocation: 14 });
      });

      it('the list shows the same leave left as leaveLeftFor for every person', async () => {
        const rows = await listRows();
        for (const id of [ADM, ...PEOPLE]) expect(rows.get(id)).toEqual(await insights.leaveLeftFor(id));
      });
    });

    describe('leave authority ON (attendance_v2.leaveAuthorityEnabled), no working calendar set up', () => {
      beforeAll(async () => {
        await prisma.appSetting.create({ data: { key: 'attendance_v2', value: { leaveAuthorityEnabled: true } } as any });
      });

      const matching: Array<[string, string, Answer]> = [
        ['1 no leave taken', P(1), { balance: 14, allocation: 14 }],
        ['3 unpaid leave taken (all settled)', P(3), { balance: 13, allocation: 14 }],
        ['4 half days (0.5 needs no calendar)', P(4), { balance: 13, allocation: 14 }],
        ['5 comp off earned and used', P(5), { balance: 13, allocation: 14 }],
        ['6 joined mid-year', P(6), { balance: 18, allocation: 20 }],
        ['7 company policy', P(7), { balance: 13, allocation: 14 }],
      ];

      it.each(matching)('case %s: same answer', async (_label, userId, expected) => {
        const old = await existing(userId);
        expect({ balance: old.balance, allocation: old.allocation }).toEqual(expected);
        expect(await insights.leaveLeftFor(userId)).toEqual(expected);
        expect((await listRows()).get(userId)).toEqual(expected);
      });

      it('case 2, requests that cannot be measured: the existing balance skips them, insights says unknown', async () => {
        const old = await existing(P(2));
        // 14 - settled 2. L2b, L2c skipped; the pending L2d cannot be measured either (3).
        expect(old).toEqual({ balance: 12, allocation: 14, unmeasured: 3 });
        expect(await insights.leaveLeftFor(P(2))).toEqual({ balance: null, allocation: null });
        expect((await listRows()).get(P(2))).toEqual({ balance: null, allocation: null });
      });

      it('case 8 is unknown here for the same reason as case 2: L8a is unsettled and cannot be measured without a calendar', async () => {
        expect(await insights.leaveLeftFor(P(8))).toEqual({ balance: null, allocation: null });
      });
    });
  });
});
