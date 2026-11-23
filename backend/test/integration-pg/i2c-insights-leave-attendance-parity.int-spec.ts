/**
 * FU6: does the Leave dashboard's "On Leave Today" (GET /insights/leave/dashboard)
 * count the same people as the Attendance dashboard's "on leave"?
 *
 * The two read different things:
 *  - Leave (02) reads leave requests: status APPROVED at any approval stage
 *    (decision FU5, leave.definitions.ts APPROVED_WHERE).
 *  - Attendance (01) reads the stored day records, which the real attendance
 *    evaluator writes. The evaluator believes a leave only when status is
 *    APPROVED AND approvalStage is COMPLETE (leave-facts.service.ts, the
 *    `covering` query), plus a provisional emergency leave that the
 *    Attendance dashboard deliberately does not count as leave.
 *
 * So the rules genuinely differ for one kind of request: APPROVED but still
 * at a review stage (MANAGER_REVIEW after a one-step approval while the
 * two-step chain is off, or HR_REVIEW). This test does not change either
 * rule. It proves the two dashboards agree on everyone else, and that the
 * people they disagree on are exactly the approved requests still at a
 * review step.
 *
 * Everything on the attendance side is real: the harness builds the real
 * evaluator with a complete synthetic company, and the day records the
 * Attendance dashboard reads are the ones evaluateAndPersist writes. Names
 * and ids are synthetic.
 *
 * Day: Friday 2026-08-14 (a working day in the harness company).
 *
 *   A  APPROVED, stage COMPLETE, settled paid         -> both count
 *   B  APPROVED, stage MANAGER_REVIEW (one-step)      -> Leave only
 *   C  APPROVED, stage HR_REVIEW                      -> Leave only
 *   D  PENDING emergency, provisionally approved      -> neither
 *   E  APPROVED, stage COMPLETE, settled unpaid       -> both count
 *   F  no leave                                       -> neither
 */
import { buildHarness, seedCompany, DATE, type Harness, type Seed } from './harness';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { LeaveInsightsService } from '../../src/modules/platform/insights/leave/leave-insights.service';
import { AttendanceInsightsService } from '../../src/modules/platform/insights/attendance/attendance-insights.service';
import { classifyDay } from '../../src/modules/platform/insights/attendance/attendance-day';

/** 11:30 company time on the day. */
const NOW = new Date(`${DATE}T06:00:00.000Z`);
const ist = (date: string, hhmm = '00:00') => new Date(`${date}T${hhmm}:00.000+05:30`);

describe('I2c Leave "on leave today" vs Attendance "on leave" (PostgreSQL, real evaluator)', () => {
  let h: Harness;
  let seed: Seed;
  let leave: LeaveInsightsService;
  let attendance: AttendanceInsightsService;
  let admin: any;
  const id = (letter: string) => seed.employees[letter].id;

  beforeAll(async () => {
    h = await buildHarness();
    seed = await seedCompany(h.prisma);
    const prisma = h.prisma;

    const request = (letter: string, data: Record<string, unknown>) => ({
      userId: id(letter),
      type: 'CASUAL',
      startDate: ist(DATE),
      endDate: ist(DATE),
      reason: 'synthetic',
      status: 'APPROVED',
      approvalStage: 'COMPLETE',
      submissionMode: 'STANDARD',
      createdAt: ist('2026-08-10', '09:00'),
      ...data,
    });
    await prisma.leaveRequest.createMany({
      data: [
        request('A', { fundingOutcome: 'PAID', paidDays: 1, unpaidDays: 0 }),
        request('B', { approvalStage: 'MANAGER_REVIEW' }),
        request('C', { approvalStage: 'HR_REVIEW' }),
        request('D', { status: 'PENDING', approvalStage: 'MANAGER_REVIEW', submissionMode: 'EMERGENCY', provisionallyApprovedAt: ist(DATE, '08:00') }),
        request('E', { type: 'UNPAID', fundingOutcome: 'UNPAID', paidDays: 0, unpaidDays: 1 }),
      ] as any,
    });

    // The attendance processing writes the day records, exactly as it would.
    for (const user of [seed.actors.operator, seed.actors.hr, seed.actors.admin, ...Object.values(seed.employees)]) {
      await h.evaluator.evaluateAndPersist(user.id, DATE);
    }

    // The two dashboards, reading the same database.
    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAvailabilityService(
      { get: async () => ({ attendance: true, leave: true }) } as any,
      { mode: async () => ({ mode: 'OFFICIAL' }) } as any,
    );
    const leaveBalance = {
      getLeaveBalance: async () => { throw new Error('must not be called'); },
      getDurationForRequest: async (_s: Date, _e: Date, isHalfDay: boolean) => (isHalfDay ? 0.5 : 1),
    };
    const policies = {
      listVersions: (kind: string, where: any) =>
        kind === 'SHIFT' ? prisma.shiftPolicy.findMany({ where }) : prisma.leavePolicy.findMany({ where }),
    };
    leave = new LeaveInsightsService(prisma, tva, scopes, availability, leaveBalance as any, policies as any);
    const calendar = { classifyMonth: async () => ({ days: [] }) };
    const compOff = { listAvailable: async () => [] };
    attendance = new AttendanceInsightsService(prisma, tva, scopes, availability, calendar as any, compOff as any, policies as any);

    admin = { id: seed.actors.admin.id, role: { name: 'ADMIN' }, departmentId: null, isHR: false };
  });

  afterAll(async () => {
    await h?.close();
  });

  /** People the Leave dashboard counts as on leave today (any cover): its On Leave Today, person by person. */
  async function leavePeople(): Promise<{ ids: string[]; total: number }> {
    const { data } = await leave.dashboard(admin, {});
    const ids: string[] = [];
    for (const user of [seed.actors.operator, seed.actors.hr, seed.actors.admin, ...Object.values(seed.employees)]) {
      const one = await leave.dashboard(admin, { personId: user.id });
      if (one.data!.kpis.onLeaveToday.value > 0) ids.push(user.id);
    }
    return { ids: ids.sort(), total: data!.kpis.onLeaveToday.value };
  }

  /** People the Attendance dashboard counts as on leave today (its "On leave" KPI for the Today period), by its own day rule. */
  async function attendancePeople(): Promise<{ ids: string[]; total: number | null }> {
    const { data } = await attendance.dashboard(admin, { period: 'today', date: DATE });
    const rows = await h.prisma.dailyAttendance.findMany({ where: { date: new Date(`${DATE}T00:00:00.000Z`) } });
    return {
      ids: rows.filter((r) => classifyDay(r as any).leaveDays > 0).map((r) => r.userId).sort(),
      total: data!.kpis.onLeave,
    };
  }

  it('the evaluator really wrote the day records the Attendance dashboard reads', async () => {
    const rows = await h.prisma.dailyAttendance.findMany({ where: { userId: { in: ['A', 'B', 'C', 'E'].map(id) } } });
    const reason = new Map(rows.map((r) => [r.userId, r.calculationReason]));
    expect(reason.get(id('A'))).toBe('APPROVED_PAID_LEAVE');
    expect(reason.get(id('E'))).toBe('APPROVED_UNPAID_LEAVE');
    // Approved, but not at stage COMPLETE: the evaluator sees no leave at all.
    expect(reason.get(id('B'))).not.toMatch(/LEAVE/);
    expect(reason.get(id('C'))).not.toMatch(/LEAVE/);
  });

  it('documents the difference: same people except approved requests still at a review step', async () => {
    const l = await leavePeople();
    const a = await attendancePeople();

    expect(l.ids).toEqual([id('A'), id('B'), id('C'), id('E')].sort());
    expect(a.ids).toEqual([id('A'), id('E')].sort());
    expect(l.total).toBe(4);
    expect(a.total).toBe(2);

    // Everyone Attendance counts, Leave counts too.
    expect(a.ids.every((x) => l.ids.includes(x))).toBe(true);

    // The only people Leave counts and Attendance does not are exactly the
    // approved-at-a-review-step requests.
    const onlyInLeave = l.ids.filter((x) => !a.ids.includes(x));
    expect(onlyInLeave).toEqual([id('B'), id('C')].sort());
    const atReview = await h.prisma.leaveRequest.findMany({
      where: { status: 'APPROVED', approvalStage: { not: 'COMPLETE' } },
      select: { userId: true },
    });
    expect(atReview.map((r) => r.userId).sort()).toEqual(onlyInLeave);
  });

  it('a provisional emergency leave is counted by neither dashboard', async () => {
    const l = await leavePeople();
    const a = await attendancePeople();
    expect(l.ids).not.toContain(id('D'));
    expect(a.ids).not.toContain(id('D'));
  });
});
