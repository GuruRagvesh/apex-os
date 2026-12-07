/**
 * Insights dashboard 02 (Leave) in the Night Blue layout, against real
 * PostgreSQL: GET /insights/leave/dashboard.
 *
 * Three kinds of check:
 *  - every KPI that shows a number equals a count-only SQL query over the
 *    same rows and the same scope (company, team lead, manager) for This
 *    week, This month and This year;
 *  - scope: a manager sees only the people below them, an employee is
 *    refused (Leave is for team leads and above), and the Department and
 *    Person filters only ever narrow;
 *  - empty groups: a person with no department forms the "No department"
 *    group with the right counts, and the groups add up to the KPIs.
 *
 * "Now" is Thursday 2026-11-19 11:30 IST (06:00Z). Names are invented;
 * addresses use @integration.invalid.
 *
 * People (department A unless noted): ADM admin; HR employee with the HR
 * flag; TL team lead (E1, E2 report to TL); MGR manager in B (EB reports to
 * MGR); E1; E2; EB in B; ND an employee with NO department; LEFT former
 * employee (inactive); SYS system account.
 *
 * Leave requests (IST):
 *   R1  E1  approved 19-20 Nov, paid 2; sent 10 Nov 09:00, approved 11 Nov 09:00 (24h)
 *   R2  EB  approved half day 19 Nov, paid 0.5; sent 12 Nov 09:00, approved 15:00 (6h)
 *   R3  E2  approved 24-25 Nov, not settled; sent 13 Nov 10:00, approved 16 Nov 10:00 (72h)
 *   R4  ND  approved 19 Nov, paid 1; sent 1 Nov 09:00, approved 2 Nov 09:00 (24h)
 *   R5  TL  pending, sent 10 Nov
 *   R6  E1  pending at HR, sent 17 Nov
 *   R7  ND  pending emergency, proof due 18 Nov, none sent, sent 17 Nov
 *   R8  ADM pending, sent 1 Nov (not "waiting" for ADM themself)
 *   R9  SYS pending (never counted)
 *   R10 E2  approved UNPAID 5 Oct, unpaid 1; sent 1 Oct 09:00, approved 3 Oct 09:00 (48h)
 *   R11 LEFT approved 16 Nov, paid 1; sent 14 Nov 09:00, approved 21:00 (12h)
 *   R12 HR  approved emergency 1 Dec, not settled, cannot be measured yet
 */
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAccessService } from '../../src/modules/platform/insights/insights-access.service';
import { AttendanceInsightsService } from '../../src/modules/platform/insights/attendance/attendance-insights.service';
import { LeaveInsightsService } from '../../src/modules/platform/insights/leave/leave-insights.service';
import { EMPTY_GROUP_LABEL, NO_DEPARTMENT_FILTER } from '../../src/modules/platform/insights/insights-shared.definitions';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const DA = 'd-i2n-a';
const DB = 'd-i2n-b';
const ADM = 'u-i2n-adm';
const HR = 'u-i2n-hr';
const TL = 'u-i2n-tl';
const MGR = 'u-i2n-mgr';
const E1 = 'u-i2n-e1';
const E2 = 'u-i2n-e2';
const EB = 'u-i2n-eb';
const ND = 'u-i2n-nd';
const LEFT = 'u-i2n-left';
const SYS = 'u-i2n-sys';

const ROLE_OF: Record<string, string> = {
  [ADM]: 'ADMIN', [HR]: 'EMPLOYEE', [TL]: 'TEAM_LEAD', [MGR]: 'MANAGER', [E1]: 'EMPLOYEE', [E2]: 'EMPLOYEE',
  [EB]: 'EMPLOYEE', [ND]: 'EMPLOYEE', [LEFT]: 'EMPLOYEE', [SYS]: 'EMPLOYEE',
};
const DEPT_OF: Record<string, string | null> = {
  [ADM]: DA, [HR]: DA, [TL]: DA, [MGR]: DB, [E1]: DA, [E2]: DA, [EB]: DB, [ND]: null, [LEFT]: DA, [SYS]: DA,
};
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

describe('I2N insights leave Night Blue dashboard (PostgreSQL)', () => {
  let prisma: PrismaService;
  let insights: LeaveInsightsService;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAccessService({ mode: async () => ({ mode: 'OFFICIAL' }) } as any);
    const leaveBalance = {
      getLeaveBalance: async () => { throw new Error('must not be called'); },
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
    // Coverage of stored day records comes from the Attendance insights service; its calendar
    // is unavailable here, so coverage is null (I1N tests coverage against a calendar).
    const attendance = new AttendanceInsightsService(prisma, tva, scopes, availability, { classifyMonth: async () => { throw new Error('no calendar in this suite'); } } as any, {} as any, {} as any);
    insights = new LeaveInsightsService(prisma, tva, scopes, availability, leaveBalance as any, attendance);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        leave_evidence, comp_off_credits, leave_requests, daily_attendance, attendance_regularizations,
        employee_attendance_profiles, leave_policies, organization_reporting_lines, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I2N Alpha' }, { id: DB, name: 'I2N Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i2n-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({
        data: {
          id,
          roleId: roleIds[ROLE_OF[id]],
          name: id.replace('u-i2n-', 'Person '),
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
        { id: 'orl-i2n-e1', subjectUserId: E1, supervisorId: TL, departmentId: DA },
        { id: 'orl-i2n-e2', subjectUserId: E2, supervisorId: TL, departmentId: DA },
        { id: 'orl-i2n-eb', subjectUserId: EB, supervisorId: MGR, departmentId: DB },
      ] as any,
    });

    await prisma.leaveRequest.createMany({
      data: [
        leave('R1', E1, '2026-11-19', '2026-11-20', { paidDays: 2, unpaidDays: 0, createdAt: ist('2026-11-10', '09:00'), approvedAt: ist('2026-11-11', '09:00') }),
        leave('R2', EB, '2026-11-19', '2026-11-19', { isHalfDay: true, halfDaySession: 'FIRST_HALF', paidDays: 0.5, unpaidDays: 0, createdAt: ist('2026-11-12', '09:00'), approvedAt: ist('2026-11-12', '15:00') }),
        leave('R3', E2, '2026-11-24', '2026-11-25', { createdAt: ist('2026-11-13', '10:00'), approvedAt: ist('2026-11-16', '10:00') }),
        leave('R4', ND, '2026-11-19', '2026-11-19', { paidDays: 1, unpaidDays: 0, createdAt: ist('2026-11-01', '09:00'), approvedAt: ist('2026-11-02', '09:00') }),
        leave('R5', TL, '2026-11-26', '2026-11-26', { status: 'PENDING', approvalStage: 'MANAGER_REVIEW', createdAt: ist('2026-11-10', '10:00') }),
        leave('R6', E1, '2026-12-07', '2026-12-07', { status: 'PENDING', approvalStage: 'HR_REVIEW', createdAt: ist('2026-11-17', '09:00') }),
        leave('R7', ND, '2026-11-17', '2026-11-17', { status: 'PENDING', approvalStage: 'MANAGER_REVIEW', submissionMode: 'EMERGENCY', evidenceDueOn: d('2026-11-18'), createdAt: ist('2026-11-17', '08:00') }),
        leave('R8', ADM, '2026-11-27', '2026-11-27', { status: 'PENDING', approvalStage: 'MANAGER_REVIEW', createdAt: ist('2026-11-01', '09:00') }),
        leave('R9', SYS, '2026-11-27', '2026-11-27', { status: 'PENDING', approvalStage: 'MANAGER_REVIEW', createdAt: ist('2026-10-01', '09:00') }),
        leave('R10', E2, '2026-10-05', '2026-10-05', { type: 'UNPAID', paidDays: 0, unpaidDays: 1, createdAt: ist('2026-10-01', '09:00'), approvedAt: ist('2026-10-03', '09:00') }),
        leave('R11', LEFT, '2026-11-16', '2026-11-16', { paidDays: 1, unpaidDays: 0, createdAt: ist('2026-11-14', '09:00'), approvedAt: ist('2026-11-14', '21:00') }),
        leave('R12', HR, '2026-12-01', '2026-12-01', { submissionMode: 'EMERGENCY' }),
      ] as any,
    });
    await prisma.dailyAttendance.createMany({
      data: [
        day(E2, '2026-10-05', { lwpDeducted: 1, calculationReason: 'APPROVED_UNPAID_LEAVE' }),
        day(ND, '2026-11-03', { leaveDeducted: 1, calculationReason: 'APPROVED_PAID_LEAVE' }),
        day(ND, '2026-11-04', { lwpDeducted: 1, calculationReason: 'APPROVED_UNPAID_LEAVE' }),
        day(E1, '2026-11-10', { leaveDeducted: 1, calculationReason: 'APPROVED_PAID_LEAVE' }),
        day(EB, '2026-11-11', { status: 'HALF_DAY', punchInAt: ist('2026-11-11', '13:30'), punchOutAt: ist('2026-11-11', '18:00'), workedMinutes: 240, leaveDeducted: 0.5, calculationReason: 'APPROVED_HALF_DAY_LEAVE' }),
        day(E2, '2026-11-12', { lwpDeducted: 1, calculationReason: 'APPROVED_UNPAID_LEAVE' }),
        day(TL, '2026-11-13', { calculationReason: 'APPROVED_LEAVE_SETTLEMENT_PENDING' }),
        day(HR, '2026-11-15', { status: 'WEEKLY_OFF', calculationReason: 'WEEKLY_OFF' }),
        day(LEFT, '2026-11-16', { leaveDeducted: 1, calculationReason: 'APPROVED_PAID_LEAVE' }),
        day(E1, '2026-11-17', { status: 'PRESENT', punchInAt: ist('2026-11-17', '09:00'), punchOutAt: ist('2026-11-17', '18:00'), workedMinutes: 480, calculationReason: 'REFINED_FULL_DAY' }),
        day(E1, '2026-11-19', { leaveDeducted: 1, calculationReason: 'APPROVED_PAID_LEAVE' }),
        day(SYS, '2026-11-10', { leaveDeducted: 1, calculationReason: 'APPROVED_PAID_LEAVE' }),
      ] as any,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  // ── Count-only SQL, written from the definitions, not from the code ─────

  const OFF_STATUSES = `('HOLIDAY','WEEKLY_OFF')`;
  const LEAVE_REASONS = `('APPROVED_PAID_LEAVE','APPROVED_UNPAID_LEAVE','APPROVED_HALF_DAY_LEAVE','APPROVED_PARTIALLY_FUNDED_LEAVE','APPROVED_LEAVE_SETTLEMENT_PENDING')`;
  const SCOPE = {
    company: `u."isSystemAccount" = false`,
    // A team lead sees the active employees and interns of their home department, plus their reporting tree.
    team: `u."isActive" AND u."isSystemAccount" = false AND (
      (u."departmentId" = '${DA}' AND u."roleId" IN (SELECT id FROM roles WHERE name IN ('EMPLOYEE','INTERN')))
      OR u.id IN (SELECT "subjectUserId" FROM organization_reporting_lines WHERE "supervisorId" = '${TL}'))`,
    manager: `u.id IN (SELECT "subjectUserId" FROM organization_reporting_lines WHERE "supervisorId" = '${MGR}')`,
  };

  /** A company-time (IST) instant as the stored UTC timestamp (DateTime columns have no zone). */
  const at = (date: string) => `(('${date}'::date)::timestamp AT TIME ZONE 'Asia/Kolkata' AT TIME ZONE 'UTC')`;

  async function n(sql: string): Promise<number | null> {
    const [r] = await prisma.$queryRawUnsafe<Array<{ n: unknown }>>(sql);
    return r.n == null ? null : Number(r.n);
  }

  /** Leave days of one day record: 0.5 for a half day, else 1, only for leave reasons on expected days. */
  const LEAVE_DAY = `CASE WHEN da.status::text = 'HALF_DAY' THEN 0.5 ELSE 1 END`;
  const leaveRows = (scope: string, from: string, to: string) =>
    `FROM daily_attendance da JOIN users u ON u.id = da."userId"
     WHERE ${scope} AND da.date BETWEEN '${from}' AND '${to}' AND da.status::text NOT IN ${OFF_STATUSES}`;
  const PAID = `LEAST(da."leaveDeducted", ${LEAVE_DAY})`;
  const UNPAID = `LEAST(da."lwpDeducted", ${LEAVE_DAY} - ${PAID})`;

  interface Case {
    name: string;
    viewer: any;
    scope: string;
    query: Record<string, string>;
    from: string;
    to: string;
    until: string;
  }

  const CASES: Case[] = [
    { name: 'company, This month', viewer: viewer(ADM), scope: SCOPE.company, query: { period: 'month' }, from: '2026-11-01', to: '2026-11-30', until: '2026-11-18' },
    { name: 'company (HR), This week', viewer: viewer(HR), scope: SCOPE.company, query: { period: 'week' }, from: '2026-11-16', to: '2026-11-22', until: '2026-11-18' },
    { name: 'company, This year', viewer: viewer(ADM), scope: SCOPE.company, query: { period: 'year' }, from: '2026-04-01', to: '2027-03-31', until: '2026-11-18' },
    { name: 'company, Last month', viewer: viewer(ADM), scope: SCOPE.company, query: { period: 'month', month: '2026-10' }, from: '2026-10-01', to: '2026-10-31', until: '2026-10-31' },
    { name: 'team lead, This month', viewer: viewer(TL), scope: SCOPE.team, query: { period: 'month' }, from: '2026-11-01', to: '2026-11-30', until: '2026-11-18' },
    { name: 'manager, This year', viewer: viewer(MGR), scope: SCOPE.manager, query: { period: 'year' }, from: '2026-04-01', to: '2027-03-31', until: '2026-11-18' },
  ];

  describe.each(CASES)('every KPI equals a count-only SQL query: $name', (c) => {
    let kpis: any;
    beforeAll(async () => {
      const { data } = await insights.dashboard(c.viewer, c.query as any);
      kpis = data!.kpis;
    });

    const notOwn = (column: string) => (c.scope === SCOPE.company ? `AND ${column} <> '${c.viewer.id}'` : '');

    it('On Leave Today (approved requests covering today; a half day counts half; at most 1 a person)', async () => {
      const value = await n(`
        SELECT COALESCE(SUM(c), 0) n FROM (
          SELECT lr."userId", MAX(CASE WHEN lr."isHalfDay" THEN 0.5 ELSE 1 END) c
          FROM leave_requests lr JOIN users u ON u.id = lr."userId"
          WHERE ${c.scope} AND lr.status::text = 'APPROVED'
            AND lr."startDate" < ${at('2026-11-20')} AND lr."endDate" >= ${at('2026-11-19')}
          GROUP BY lr."userId") x`);
      const headcount = await n(`SELECT count(*) n FROM users u WHERE ${c.scope} AND u."isActive"`);
      expect(kpis.onLeaveToday).toEqual({ value, headcount });
    });

    it('Pending Requests (PENDING; not the company reader\'s own)', async () => {
      const value = await n(`SELECT count(*) n FROM leave_requests lr JOIN users u ON u.id = lr."userId" WHERE ${c.scope} AND lr.status::text = 'PENDING' ${notOwn('lr."userId"')}`);
      expect(kpis.pendingRequests.value).toBe(value);
      expect(kpis.pendingRequests.manager + kpis.pendingRequests.hr + kpis.pendingRequests.proof).toBe(value);
    });

    it('Leave Days and Unpaid Days (day records, period start to yesterday)', async () => {
      const records = await n(`SELECT count(*) n ${leaveRows(c.scope, c.from, c.until)}`);
      const paid = await n(`SELECT COALESCE(SUM(${PAID}), 0) n ${leaveRows(c.scope, c.from, c.until)} AND da."calculationReason" IN ${LEAVE_REASONS}`);
      const unpaid = await n(`SELECT COALESCE(SUM(${UNPAID}), 0) n ${leaveRows(c.scope, c.from, c.until)} AND da."calculationReason" IN ${LEAVE_REASONS}`);
      expect(kpis.leaveDays).toBe(records ? paid : null);
      expect(kpis.unpaidDays).toBe(records ? unpaid : null);
    });

    it('Off Next Week (distinct people with approved leave touching Mon 23 - Sun 29 Nov)', async () => {
      const value = await n(`
        SELECT count(DISTINCT lr."userId") n FROM leave_requests lr JOIN users u ON u.id = lr."userId"
        WHERE ${c.scope} AND lr.status::text = 'APPROVED'
          AND lr."startDate" < ${at('2026-11-30')} AND lr."endDate" >= ${at('2026-11-23')}`);
      expect(kpis.offNextWeek.value).toBe(value);
    });

    it('Avg Approval Time (approvedAt in the period; approvedAt minus createdAt)', async () => {
      const where = `FROM leave_requests lr JOIN users u ON u.id = lr."userId"
        WHERE ${c.scope} AND lr.status::text = 'APPROVED' AND lr."approvedAt" IS NOT NULL
          AND lr."approvedAt" >= ${at(c.from)} AND lr."approvedAt" < ${at(c.to)} + interval '1 day'`;
      const approvals = await n(`SELECT count(*) n ${where}`);
      const avg = await n(`SELECT ROUND((AVG(EXTRACT(EPOCH FROM (lr."approvedAt" - lr."createdAt"))) / 3600)::numeric, 1) n ${where}`);
      expect(kpis.avgApprovalTime).toEqual({ hours: avg, approvals });
    });
  });

  describe('hand-worked numbers', () => {
    it('company This month', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'month' });
      expect(data!.kpis).toEqual({
        onLeaveToday: { value: 2.5, headcount: 8 },                                   // E1 1 + EB 0.5 + ND 1; active non-system 8
        pendingRequests: { value: 3, oldestWaitDays: 9, manager: 1, hr: 1, proof: 1 }, // R5, R6, R7; R8 own; R9 system
        leaveDays: 3.5,                                                               // ND 3, E1 10, EB 11 (0.5), LEFT 16
        unpaidDays: 2,                                                                // ND 4, E2 12
        offNextWeek: { value: 1, headcount: 8 },                                      // E2 (R3)
        avgApprovalTime: { hours: 27.6, approvals: 5 },                               // (24 + 6 + 72 + 24 + 12) / 5
      });
      expect(data!.charts.byType.slices.map((s) => [s.kind, s.days])).toEqual([
        ['PLANNED', 6], ['EMERGENCY', 0], ['HALF_DAY', 0.5], ['COMP_OFF', 0], ['UNPAID', 0], // R1 2 + R3 2 + R4 1 + R11 1; R2
      ]);
      const trend = Object.fromEntries(data!.charts.approvalTimeTrend.map((m) => [m.month, m.avgHours]));
      expect([trend['2026-10'], trend['2026-11'], trend['2026-12']]).toEqual([48, 27.6, null]);
      expect(data!.flags.unpaidDays).toBe(true);          // 2 of 5.5 is over 25%
      expect(data!.flags.pendingRequests).toBe(true);     // R5 waited 9 days
      expect(data!.flags.onLeaveToday).toBe(true);        // 2.5 of 8 is over 20%
      expect(data!.flags.avgApprovalTime).toBe(false);
    });

    it('percentages are sent by the server, one decimal', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'month' });
      expect(data!.percents).toEqual({
        onLeaveToday: 31.3,      // 2.5 of 8
        unpaidOfLeaveDays: 36.4, // 2 of 3.5 + 2
      });
    });

    it('This year: the request that cannot be measured is counted, not guessed', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'year' });
      expect(data!.charts.byType.unmeasured).toBe(1); // R12
      expect(data!.charts.byType.slices.find((s) => s.kind === 'UNPAID')!.days).toBe(1); // R10
    });

    it('sends the financial year span from TVAService (the screen formats it as "Apr 2026 – Mar 2027")', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'month', month: '2026-10' });
      expect(data!.fy).toEqual({ label: '2026-2027', from: '2026-04-01', to: '2027-03-31' });
    });
  });

  describe('empty groups: "No department"', () => {
    const NONE = EMPTY_GROUP_LABEL.department;

    it('appears in every department chart and the filter list with the right counts, and the groups add up', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'month' });
      const charts = data!.charts;
      expect(charts.paidVsUnpaidByDepartment).toEqual([
        { id: DA, label: 'I2N Alpha', paid: 2, unpaid: 1 }, // E1 1, LEFT 1; E2 1
        { id: DB, label: 'I2N Beta', paid: 0.5, unpaid: 0 },
        { id: null, label: NONE, paid: 1, unpaid: 1 },     // ND
      ]);
      expect(charts.leaveVsHeadcount).toEqual([
        { id: DA, label: 'I2N Alpha', leaveDays: 3, headcount: 5 },   // ADM, HR, TL, E1, E2
        { id: DB, label: 'I2N Beta', leaveDays: 0.5, headcount: 2 },  // MGR, EB
        { id: null, label: NONE, leaveDays: 2, headcount: 1 },
      ]);
      expect(charts.pendingByDepartment.find((p) => p.id === null)).toEqual({ id: null, label: NONE, manager: 0, hr: 0, proof: 1, oldestWaitDays: 2 });
      expect(data!.filters.departments).toEqual([
        { value: DA, label: 'I2N Alpha' },
        { value: DB, label: 'I2N Beta' },
        { value: NO_DEPARTMENT_FILTER, label: NONE },
      ]);

      const total = (rows: any[], key: string) => rows.reduce((t, r) => t + r[key], 0);
      expect(total(charts.paidVsUnpaidByDepartment!, 'paid')).toBe(data!.kpis.leaveDays);
      expect(total(charts.paidVsUnpaidByDepartment!, 'unpaid')).toBe(data!.kpis.unpaidDays);
      expect(total(charts.leaveVsHeadcount, 'headcount')).toBe(data!.kpis.onLeaveToday.headcount);
      expect(charts.pendingByDepartment.reduce((t, r) => t + r.manager + r.hr + r.proof, 0)).toBe(data!.kpis.pendingRequests.value);
    });

    it('the "No department" filter counts exactly the people with no department', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'month', departmentId: NO_DEPARTMENT_FILTER });
      expect(data!.filters.departmentId).toBe(NO_DEPARTMENT_FILTER);
      expect(data!.kpis.onLeaveToday).toEqual({ value: 1, headcount: 1 });
      expect(data!.kpis.pendingRequests.value).toBe(1);
      expect([data!.kpis.leaveDays, data!.kpis.unpaidDays]).toEqual([1, 1]);
      const sqlCount = await n(`SELECT count(*) n FROM leave_requests lr JOIN users u ON u.id = lr."userId" WHERE u."departmentId" IS NULL AND u."isSystemAccount" = false AND lr.status::text = 'PENDING'`);
      expect(data!.kpis.pendingRequests.value).toBe(sqlCount);
    });
  });

  describe('scope: who sees whom', () => {
    it('a manager sees only the people below them', async () => {
      const { data, audience } = await insights.dashboard(viewer(MGR), { period: 'month' });
      expect(audience.kind).toBe('TEAM');
      expect(data!.filters.people.map((p) => p.id)).toEqual([EB]);
      expect(data!.kpis.onLeaveToday).toEqual({ value: 0.5, headcount: 1 });
      expect(data!.kpis.leaveDays).toBe(0.5);
      expect(data!.charts.paidVsUnpaidByDepartment!.map((g) => g.id)).toEqual([DB]);
    });

    it('a manager cannot reach a person or department outside their team through the filters', async () => {
      const person = await insights.dashboard(viewer(MGR), { period: 'month', personId: E1 });
      expect(person.data!.kpis.onLeaveToday).toEqual({ value: 0, headcount: 0 });
      expect(person.data!.kpis.leaveDays).toBeNull();
      expect(person.data!.kpis.pendingRequests.value).toBe(0);
      const dept = await insights.dashboard(viewer(MGR), { period: 'month', departmentId: DA });
      expect(dept.data!.kpis.onLeaveToday.headcount).toBe(0);
      expect(dept.data!.kpis.leaveDays).toBeNull();
      const none = await insights.dashboard(viewer(MGR), { period: 'month', departmentId: NO_DEPARTMENT_FILTER });
      expect(none.data!.kpis.onLeaveToday.headcount).toBe(0);
    });

    it('an employee is refused (Leave is for team leads and above), whatever filter they send', async () => {
      await expect(insights.dashboard(viewer(E1), { period: 'month' })).rejects.toBeInstanceOf(ForbiddenException);
      await expect(insights.dashboard(viewer(ND), { period: 'month', personId: E2 })).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('the Department and Person filters narrow the company view', async () => {
      const dept = await insights.dashboard(viewer(ADM), { period: 'month', departmentId: DB });
      expect(dept.data!.kpis.onLeaveToday).toEqual({ value: 0.5, headcount: 2 });
      const person = await insights.dashboard(viewer(ADM), { period: 'month', personId: E2 });
      expect(person.data!.kpis.unpaidDays).toBe(1);
      expect(person.data!.kpis.offNextWeek.value).toBe(1);
    });
  });

  describe('an admin with a top-bar department (Beta) plus page filters', () => {
    // The top-bar view of Beta: its members (MGR, EB) and the admin themself,
    // who always stays in their own view.
    const topBar = (id: string) => ({ id, role: { name: 'ADMIN' }, departmentId: DEPT_OF[id], isHR: false, viewDepartmentId: DB });

    it('the top-bar view alone', async () => {
      const { data } = await insights.dashboard(topBar(ADM), { period: 'month' });
      expect(data!.filters.people.map((p) => p.id).sort()).toEqual([ADM, EB, MGR].sort());
      expect(data!.kpis.onLeaveToday).toEqual({ value: 0.5, headcount: 3 }); // EB
    });

    it('a Department outside the top-bar view brings in nobody from outside', async () => {
      const { data } = await insights.dashboard(topBar(ADM), { period: 'month', departmentId: DA });
      // Alpha inside the Beta view is only the admin; E1, E2, TL, HR and LEFT stay out.
      expect(data!.kpis.onLeaveToday).toEqual({ value: 0, headcount: 1 }); // E1 is off today, outside
      expect(data!.kpis.pendingRequests.value).toBe(0);                     // R5 TL, R6 E1 outside; R8 own
      expect(data!.kpis.leaveDays).toBeNull();                              // E1, E2, TL, LEFT records outside
      expect(data!.kpis.unpaidDays).toBeNull();
      expect(data!.kpis.offNextWeek.value).toBe(0);                         // E2 outside
      expect(data!.kpis.avgApprovalTime).toEqual({ hours: null, approvals: 0 });
      expect(data!.charts.pendingByDepartment).toEqual([]);
    });

    it('a Person outside the top-bar view matches nobody', async () => {
      for (const personId of [E1, E2, ND]) {
        const { data } = await insights.dashboard(topBar(ADM), { period: 'month', personId });
        expect(data!.kpis.onLeaveToday).toEqual({ value: 0, headcount: 0 });
        expect(data!.kpis.pendingRequests.value).toBe(0);
        expect(data!.kpis.leaveDays).toBeNull();
        expect(data!.kpis.offNextWeek.value).toBe(0);
        expect(data!.kpis.avgApprovalTime.approvals).toBe(0);
      }
    });

    it('"No department" under a top-bar department: only people with no department inside the view', async () => {
      // ND has no department but is outside the Beta view: nobody.
      const outside = await insights.dashboard(topBar(ADM), { period: 'month', departmentId: NO_DEPARTMENT_FILTER });
      expect(outside.data!.kpis.onLeaveToday).toEqual({ value: 0, headcount: 0 });
      expect(outside.data!.kpis.pendingRequests.value).toBe(0); // R7 (ND) stays out
      expect(outside.data!.kpis.leaveDays).toBeNull();
      expect(outside.data!.filters.departments.map((o) => o.value)).not.toContain(NO_DEPARTMENT_FILTER);

      // The same view read by an admin with no department (ND signed in as an
      // admin): they are inside their own view, so they are the only one.
      const inside = await insights.dashboard(topBar(ND), { period: 'month', departmentId: NO_DEPARTMENT_FILTER });
      expect(inside.data!.kpis.onLeaveToday).toEqual({ value: 1, headcount: 1 }); // R4
      expect([inside.data!.kpis.leaveDays, inside.data!.kpis.unpaidDays]).toEqual([1, 1]); // 3 and 4 Nov
      expect(inside.data!.kpis.pendingRequests.value).toBe(0); // R7 is the reader's own
      expect(inside.data!.filters.departments.map((o) => o.value)).toContain(NO_DEPARTMENT_FILTER);
    });
  });

  it('never writes', async () => {
    const before = [await prisma.leaveRequest.count(), await prisma.dailyAttendance.count(), await prisma.user.count()];
    for (const c of CASES) await insights.dashboard(c.viewer, c.query as any);
    expect([await prisma.leaveRequest.count(), await prisma.dailyAttendance.count(), await prisma.user.count()]).toEqual(before);
  });
});
