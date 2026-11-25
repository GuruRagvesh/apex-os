import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { viewDepartmentPeopleWhere } from '../../src/common/services/view-scope';
import { InsightsScopeService, type InsightsScope } from '../../src/modules/platform/insights/insights-scope.service';
import { TVAService } from '../../src/common/services/tva.service';
import { AttendanceInsightsService, dashboardWhere } from '../../src/modules/platform/insights/attendance/attendance-insights.service';
import { classifyDay, type StoredDay } from '../../src/modules/platform/insights/attendance/attendance-day';
import { buildAttendanceDashboard, todayHoursSpan, type DashboardDay, type DashboardInput } from '../../src/modules/platform/insights/attendance/attendance-dashboard';
import {
  ATTENDANCE_CHART_KEYS,
  ATTENDANCE_FLAG_RULES,
  ATTENDANCE_KPI_KEYS,
  DASHBOARD_NUMBERS,
  attendanceFlags,
} from '../../src/modules/platform/insights/attendance/attendance.definitions';

const stored = (data: Partial<StoredDay>): StoredDay => ({
  status: 'PRESENT',
  evaluationState: 'CALCULATED',
  punchInAt: null,
  punchOutAt: null,
  workedMinutes: 0,
  lateMinutes: 0,
  leaveDeducted: 0,
  lwpDeducted: 0,
  calculationReason: null,
  exceptionFlags: [],
  ...data,
});
const at = (iso: string) => new Date(iso);
const row = (userId: string, businessDate: string, data: Partial<StoredDay>, evaluatedAt: Date | null = null): DashboardDay => ({
  userId,
  businessDate,
  evaluatedAt,
  facts: classifyDay(stored(data)),
});
const inDay = (worked: number | null, late = 0): Partial<StoredDay> => ({
  punchInAt: at('2026-11-18T03:30:00Z'),
  punchOutAt: worked == null ? null : at('2026-11-18T12:30:00Z'),
  workedMinutes: worked ?? 60,
  lateMinutes: late,
});

const DEPT: Record<string, { id: string | null; name: string | null }> = {
  a1: { id: 'da', name: 'Alpha' },
  a2: { id: 'da', name: 'Alpha' },
  b1: { id: 'db', name: 'Beta' },
  b2: { id: 'db', name: 'Beta' },
};

// Week Mon 16 - Sun 22 Nov 2026; "today" is Thu 19.
const DAYS: DashboardDay[] = [
  row('a1', '2026-11-18', inDay(480)),
  row('a2', '2026-11-18', inDay(420, 10)),
  row('b1', '2026-11-18', { status: 'ABSENT', calculationReason: 'NO_EVIDENCE_ON_WORKING_DAY' }),
  row('a1', '2026-11-19', inDay(null), at('2026-11-19T05:40:00Z')),
  row('a2', '2026-11-19', inDay(null, 20), at('2026-11-19T05:45:00Z')),
  row('b1', '2026-11-19', { status: 'LEAVE', leaveDeducted: 1, calculationReason: 'APPROVED_PAID_LEAVE' }),
  row('b1', '2026-11-15', { status: 'WEEKLY_OFF', calculationReason: 'WEEKLY_OFF' }),
];

const WEEK = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22'];

function input(over: Partial<DashboardInput> = {}): DashboardInput {
  return {
    kind: 'today',
    key: '2026-11-19',
    from: '2026-11-19',
    to: '2026-11-19',
    until: '2026-11-19',
    series: { bucket: 'day', keys: WEEK },
    hoursSpan: todayHoursSpan('2026-11-19'),
    scatterSpan: { from: '2026-11-16', to: '2026-11-19' },
    days: DAYS,
    departmentOf: (id) => DEPT[id] ?? { id: null, name: null },
    fixRequests: [{ userId: 'a1' }],
    forgotPunchOut: [{ userId: 'b1' }, { userId: 'b1' }],
    noResultDays: [],
    workedOffDays: [],
    clock: (d) => d.toISOString().slice(11, 16),
    ...over,
  };
}

describe('attendance dashboard (Night Blue) payload', () => {
  it('Today: the six KPIs count people on that day; avg hours is yesterday', () => {
    const out = buildAttendanceDashboard(input());
    expect(out.kpis).toEqual({
      present: { value: 2, of: 3, percent: 66.7, noResultDays: 0, workedOff: 0 },
      late: 1,
      latePercent: 50,
      onLeave: 1,
      absent: 0,
      halfDays: 0,
      toReview: 0,
      pendingApprovals: { value: 3, fixRequests: 1, forgotPunchOut: 2 },
      avgHours: { minutes: 450, days: 2, span: { from: '2026-11-18', to: '2026-11-18' } },
    });
    expect(out.asOf).toBe('05:45');
    expect(out.period).toEqual({ kind: 'today', from: '2026-11-19', to: '2026-11-19', until: '2026-11-19', key: '2026-11-19' });
  });

  it('chart 1 and 5 have one bucket per key; days after "until" are null, never 0', () => {
    const out = buildAttendanceDashboard(input());
    expect(out.charts.byDay.rows[2]).toEqual({ key: '2026-11-18', present: 2, leave: 0, absent: 1, notEvaluated: 0 });
    expect(out.charts.byDay.rows[3]).toEqual({ key: '2026-11-19', present: 2, leave: 1, absent: 0, notEvaluated: 0 });
    expect(out.charts.byDay.rows[0]).toEqual({ key: '2026-11-16', present: null, leave: null, absent: null, notEvaluated: null });
    expect(out.charts.byDay.rows[4]).toEqual({ key: '2026-11-20', present: null, leave: null, absent: null, notEvaluated: null });
    expect(out.charts.lateTrend.rows.map((r) => r.late)).toEqual([null, null, 1, 1, null, null, null]);
  });

  it('charts 2, 3, 4 and 6 come from the same rows', () => {
    const out = buildAttendanceDashboard(input());
    expect(out.charts.todayByStatus).toEqual({ date: '2026-11-19', status: { in: 1, inLate: 1, leave: 1, halfDay: 0, notIn: 0, toCheck: 0, notEvaluated: 0, expected: 3 } });
    expect(out.charts.presentVsExpected).toEqual([
      { id: 'da', name: 'Alpha', present: 2, expected: 2 },
      { id: 'db', name: 'Beta', present: 0, expected: 1 },
    ]);
    expect(out.charts.hoursVsLate.rows).toEqual([
      { id: 'da', name: 'Alpha', avgMinutes: 450, late: 2, people: 2 },
      { id: 'db', name: 'Beta', avgMinutes: null, late: 0, people: 1 },
    ]);
    expect(out.charts.pendingByDepartment).toEqual([
      { id: 'db', name: 'Beta', fixRequests: 0, forgotPunchOut: 2 },
      { id: 'da', name: 'Alpha', fixRequests: 1, forgotPunchOut: 0 },
    ]);
  });

  it('people with no department form their own group, never dropped; groups add up to the KPI', () => {
    const days = [...DAYS, row('n1', '2026-11-19', inDay(null)), row('n1', '2026-11-18', inDay(300, 5))];
    const out = buildAttendanceDashboard(input({ days, forgotPunchOut: [{ userId: 'n1' }] }));
    expect(out.charts.presentVsExpected).toEqual([
      { id: 'da', name: 'Alpha', present: 2, expected: 2 },
      { id: 'db', name: 'Beta', present: 0, expected: 1 },
      { id: null, name: null, present: 1, expected: 1 },
    ]);
    const kpi = out.kpis.present as { value: number; of: number };
    expect(out.charts.presentVsExpected.reduce((n, g) => n + g.present, 0)).toBe(kpi.value);
    expect(out.charts.presentVsExpected.reduce((n, g) => n + g.expected, 0)).toBe(kpi.of);
    expect(out.charts.hoursVsLate.rows).toContainEqual(expect.objectContaining({ id: null, name: null, people: 1 }));
    expect(out.charts.pendingByDepartment).toContainEqual({ id: null, name: null, fixRequests: 0, forgotPunchOut: 1 });
  });

  it('a longer period counts person-days, and Absent is settled past days only', () => {
    const out = buildAttendanceDashboard(
      input({ kind: 'week', key: '2026-11-16', from: '2026-11-16', to: '2026-11-22', hoursSpan: { from: '2026-11-16', to: '2026-11-19' } }),
    );
    expect(out.kpis.present).toEqual({ value: 4, of: 6, percent: 66.7, noResultDays: 0, workedOff: 0 });
    expect(out.kpis.late).toBe(2);
    expect(out.kpis.onLeave).toBe(1);
    expect(out.kpis.absent).toBe(1); // b1 on the 18th (settled ABSENT)
    expect(out.kpis.avgHours).toEqual({ minutes: 450, days: 2, span: { from: '2026-11-16', to: '2026-11-19' } });
  });

  it('a month bucket counts settled missed days, like the old year page', () => {
    const out = buildAttendanceDashboard(
      input({ kind: 'year', key: '2026-2027', from: '2026-04-01', to: '2027-03-31', series: { bucket: 'month', keys: ['2026-10', '2026-11', '2026-12'] } }),
    );
    expect(out.charts.byDay.rows).toEqual([
      { key: '2026-10', present: null, leave: null, absent: null, notEvaluated: null },
      { key: '2026-11', present: 4, leave: 1, absent: 1, notEvaluated: 0 },
      { key: '2026-12', present: null, leave: null, absent: null, notEvaluated: null },
    ]);
  });

  it('no rows: every number is null, nothing is flagged', () => {
    const out = buildAttendanceDashboard(input({ days: [], fixRequests: [], forgotPunchOut: [] }));
    expect(out.kpis.present).toEqual({ value: null, of: null, percent: null, noResultDays: 0, workedOff: 0 });
    expect(out.kpis.late).toBeNull();
    expect(out.kpis.latePercent).toBeNull();
    expect(out.kpis.absent).toBeNull();
    expect(out.kpis.avgHours.minutes).toBeNull();
    expect(out.charts.todayByStatus.status).toBeNull();
    expect(Object.values(out.flags).every((f) => f === false)).toBe(true);
  });

  it('working days with no stored record count as expected: Present "of", the department totals and the donut of the day', () => {
    // b2 (Beta) and n1 (no department) have no record on the 19th; a2 none on the 17th.
    const noResultDays = [
      { userId: 'b2', businessDate: '2026-11-19' },
      { userId: 'n1', businessDate: '2026-11-19' },
      { userId: 'a2', businessDate: '2026-11-17' },
    ];
    const today = buildAttendanceDashboard(input({ noResultDays }));
    expect(today.kpis.present).toEqual({ value: 2, of: 5, percent: 40, noResultDays: 2, workedOff: 0 });
    expect(today.charts.presentVsExpected).toEqual([
      { id: 'da', name: 'Alpha', present: 2, expected: 2 },
      { id: 'db', name: 'Beta', present: 0, expected: 2 },
      { id: null, name: null, present: 0, expected: 1 },
    ]);
    // The two days with no record are "Not evaluated" (as on the attendance console), not "To review".
    expect(today.charts.todayByStatus.status).toEqual({ in: 1, inLate: 1, leave: 1, halfDay: 0, notIn: 0, toCheck: 0, notEvaluated: 2, expected: 5 });
    // Coverage next to every rate: 3 of the 5 expected people have a record today.
    expect(today.coverage.kpis).toEqual({ recorded: 3, expected: 5 });
    expect(today.coverage.lastDay).toEqual({ recorded: 3, expected: 5 });
    // 2 of 5 is under 80%: the flag that stored rows alone (2 of 3) also raise, now on the honest total.
    expect(today.flags.present).toBe(true);
    // Not absent: a day with no record has not been checked (words table, "Absent").
    expect(today.kpis.absent).toBe(0);

    const week = buildAttendanceDashboard(
      input({ kind: 'week', key: '2026-11-16', from: '2026-11-16', to: '2026-11-22', hoursSpan: { from: '2026-11-16', to: '2026-11-19' }, noResultDays }),
    );
    expect(week.kpis.present).toEqual({ value: 4, of: 9, percent: 44.4, noResultDays: 3, workedOff: 0 });
    const groups = week.charts.presentVsExpected;
    expect(groups.reduce((n, g) => n + g.expected, 0)).toBe(9);
    expect(groups.reduce((n, g) => n + g.present, 0)).toBe(4);
  });

  it('days with no record alone still give a known Present of 0', () => {
    const out = buildAttendanceDashboard(input({ days: [], noResultDays: [{ userId: 'a1', businessDate: '2026-11-19' }] }));
    expect(out.kpis.present).toEqual({ value: 0, of: 1, percent: 0, noResultDays: 1, workedOff: 0 });
    expect(out.flags.present).toBe(true);
  });

  it('when the company calendar cannot be read, Present counts stored days only and says the no-record count is unknown', () => {
    const out = buildAttendanceDashboard(input({ noResultDays: null, workedOffDays: null }));
    expect(out.kpis.present).toEqual({ value: 2, of: 3, percent: 66.7, noResultDays: null, workedOff: null });
  });

  it('days off worked add to Present (as the monthly report\'s Present Days) but not to expected, the percentage or the flags', () => {
    const workedOffDays = [
      { userId: 'a1', businessDate: '2026-11-15' }, // Sunday before the week: outside the span
      { userId: 'a1', businessDate: '2026-11-21' },
      { userId: 'b1', businessDate: '2026-11-22' },
    ];
    const week = buildAttendanceDashboard(
      input({ kind: 'week', key: '2026-11-16', from: '2026-11-16', to: '2026-11-22', until: '2026-11-22', hoursSpan: { from: '2026-11-16', to: '2026-11-22' }, workedOffDays }),
    );
    const without = buildAttendanceDashboard(
      input({ kind: 'week', key: '2026-11-16', from: '2026-11-16', to: '2026-11-22', until: '2026-11-22', hoursSpan: { from: '2026-11-16', to: '2026-11-22' } }),
    );
    expect(week.kpis.present).toEqual({ ...without.kpis.present, value: without.kpis.present.value! + 2, workedOff: 2 });
    expect(week.kpis.latePercent).toBe(without.kpis.latePercent);
    expect(week.flags).toEqual(without.flags);
    expect(week.charts).toEqual(without.charts);
  });

  it('half days and days to review are counted on their own (the report\'s Half Days and Unresolved Days)', () => {
    const days = [
      row('a1', '2026-11-18', { status: 'HALF_DAY', calculationReason: 'REFINED_SHORT_DAY', ...inDay(240) }),
      row('a2', '2026-11-18', { status: 'MISSING_PUNCH', evaluationState: 'NEEDS_REVIEW', ...inDay(null) }),
      row('b1', '2026-11-18', { status: 'LWP', evaluationState: 'NEEDS_REVIEW', calculationReason: 'UNREPORTED_ABSENCE_LWP' }),
    ];
    const week = buildAttendanceDashboard(
      input({ kind: 'week', key: '2026-11-16', from: '2026-11-16', to: '2026-11-22', hoursSpan: { from: '2026-11-16', to: '2026-11-19' }, days }),
    );
    expect(week.kpis).toMatchObject({ halfDays: 1, toReview: 2, absent: 0 });
    // The day chart follows the report too: an unreported absence still under review is not an absence.
    expect(week.charts.byDay.rows.find((r) => r.key === '2026-11-18')).toMatchObject({ present: 0, absent: 0 });
  });

  it('Today on a day off: someone who worked gives Present 1 of 0 expected, with no percentage', () => {
    const out = buildAttendanceDashboard(input({ days: [], workedOffDays: [{ userId: 'a1', businessDate: '2026-11-19' }] }));
    expect(out.kpis.present).toEqual({ value: 1, of: 0, percent: null, noResultDays: 0, workedOff: 1 });
    expect(out.flags.present).toBe(false);
  });

  it('percentages come from the server with one decimal, matching the flag rule (201 of 2,000 late is 10.1%, flagged)', () => {
    const many = Array.from({ length: 2000 }, (_, i) => row(`p${i}`, '2026-11-19', inDay(null, i < 201 ? 5 : 0)));
    const out = buildAttendanceDashboard(input({ days: many, noResultDays: [] }));
    expect(out.kpis.late).toBe(201);
    expect(out.kpis.latePercent).toBe(10.1);
    expect(out.flags.late).toBe(true);
    expect(out.kpis.present.percent).toBe(100);
  });
});

describe('attendance "Needs attention" rules', () => {
  const base = {
    present: { value: 9, of: 10 },
    late: 0,
    absent: 0,
    pendingApprovals: 0,
    departments: [{ present: 9, expected: 10 }],
    pendingByDepartment: [{ fixRequests: 1, forgotPunchOut: 0 }],
  };

  it('has one flag per KPI and per chart', () => {
    expect(Object.keys(attendanceFlags(base)).sort()).toEqual([...ATTENDANCE_KPI_KEYS, ...ATTENDANCE_CHART_KEYS].sort());
    expect(DASHBOARD_NUMBERS.map((n) => n.id)).toEqual([...ATTENDANCE_KPI_KEYS]);
  });

  it('flags Present under 80% of expected, not at 80%', () => {
    expect(ATTENDANCE_FLAG_RULES.presentBelowShare).toBe(0.8);
    expect(attendanceFlags({ ...base, present: { value: 8, of: 10 } }).present).toBe(false);
    expect(attendanceFlags({ ...base, present: { value: 7, of: 10 } }).present).toBe(true);
  });

  it('flags Late over 10% of present', () => {
    expect(attendanceFlags({ ...base, late: 0 }).late).toBe(false);
    expect(attendanceFlags({ ...base, present: { value: 10, of: 10 }, late: 1 }).late).toBe(false);
    expect(attendanceFlags({ ...base, present: { value: 10, of: 10 }, late: 2 }).late).toBe(true);
  });

  it('flags Absent over 5% of expected', () => {
    expect(attendanceFlags({ ...base, present: { value: 19, of: 20 }, absent: 1 }).absent).toBe(false);
    expect(attendanceFlags({ ...base, present: { value: 18, of: 20 }, absent: 2 }).absent).toBe(true);
  });

  it('flags Pending Approvals over 10', () => {
    expect(attendanceFlags({ ...base, pendingApprovals: 10 }).pendingApprovals).toBe(false);
    expect(attendanceFlags({ ...base, pendingApprovals: 11 }).pendingApprovals).toBe(true);
  });

  it('flags the department charts from any one department', () => {
    expect(attendanceFlags({ ...base, departments: [{ present: 9, expected: 10 }, { present: 3, expected: 5 }] }).presentVsExpected).toBe(true);
    expect(attendanceFlags({ ...base, pendingByDepartment: [{ fixRequests: 3, forgotPunchOut: 3 }] }).pendingByDepartment).toBe(true);
    expect(attendanceFlags({ ...base, pendingByDepartment: [{ fixRequests: 3, forgotPunchOut: 2 }] }).pendingByDepartment).toBe(false);
  });

  it('never flags a number that is not known', () => {
    const flags = attendanceFlags({ ...base, present: { value: null, of: null }, late: null, absent: null, pendingApprovals: null });
    expect(flags.present || flags.late || flags.absent || flags.pendingApprovals).toBe(false);
  });
});

describe('InsightsScopeService.narrow (Department and Person filters)', () => {
  const scopes = new InsightsScopeService(new OperationalHierarchyScopeService({} as any));
  const team: InsightsScope = { audience: 'TEAM', viewerId: 'tl', userIds: ['e1', 'e2'], currentReportsOnly: true };
  const company: InsightsScope = { audience: 'COMPANY', viewerId: 'adm', departmentId: null };

  it('no filter leaves the scope as it is', () => {
    expect(scopes.narrow(team, {})).toBe(team);
    expect(scopes.narrow(company, { departmentId: '', personId: undefined })).toBe(company);
  });

  it('a person outside a team scope leaves nobody (never widens)', () => {
    const s = scopes.narrow(team, { personId: 'stranger' });
    expect(scopes.rowUserFilter(s)).toEqual({ userId: { in: [] } });
    expect(scopes.userFilter(s)).toEqual({ id: { in: [] } });
  });

  it('a person inside a team scope keeps only that person; a department adds a condition', () => {
    const s = scopes.narrow(team, { personId: 'e2', departmentId: 'da' });
    expect(scopes.rowUserFilter(s)).toEqual({ userId: { in: ['e2'] }, user: { departmentId: 'da' } });
    expect(scopes.userFilter(s)).toEqual({ id: { in: ['e2'] }, departmentId: 'da' });
  });

  it('the company view keeps its system-account and top-bar rules and adds the filters', () => {
    const s = scopes.narrow({ ...company, departmentId: 'top' }, { departmentId: 'da', personId: 'p1' });
    const rows = scopes.rowUserFilter(s) as any;
    expect(rows.userId).toBe('p1');
    expect(rows.user.isSystemAccount).toBe(false);
    expect(rows.user.departmentId).toBe('da');
    expect(rows.user.OR).toBeDefined();
    const users = scopes.userFilter(s) as any;
    expect(users).toMatchObject({ isSystemAccount: false, departmentId: 'da', id: 'p1' });
  });

  it('the top-bar department survives every page filter: the same OR in rowUserFilter and userFilter', () => {
    const topBar = viewDepartmentPeopleWhere('top', 'adm').OR;
    for (const filter of [{ departmentId: 'da' }, { personId: 'p1' }, { departmentId: 'da', personId: 'p1' }]) {
      const s = scopes.narrow({ ...company, departmentId: 'top' }, filter);
      expect((scopes.rowUserFilter(s) as any).user.OR).toEqual(topBar);
      expect((scopes.userFilter(s) as any).OR).toEqual(topBar);
    }
  });

  it('"No department" adds "department is empty" with AND, on top of the scope, the top-bar OR and the Person filter', () => {
    const s = scopes.narrow({ ...company, departmentId: 'top' }, { personId: 'p1' });
    const where = dashboardWhere(scopes, s, true);
    expect(where.rows).toEqual({ AND: [scopes.rowUserFilter(s), { user: { departmentId: null } }] });
    expect(where.users).toEqual({ AND: [scopes.userFilter(s), { departmentId: null }] });
    expect((where.rows.AND[0] as any).user.OR).toEqual(viewDepartmentPeopleWhere('top', 'adm').OR);
    // A team scope keeps its user list: the empty-department condition can only remove people.
    const t = dashboardWhere(scopes, team, true);
    expect(t.rows).toEqual({ AND: [{ userId: { in: ['e1', 'e2'] } }, { user: { departmentId: null } }] });
    // Without it, the scope's own clause is used unchanged.
    expect(dashboardWhere(scopes, team, false)).toEqual({ rows: { AND: [{ userId: { in: ['e1', 'e2'] } }] }, users: { AND: [{ id: { in: ['e1', 'e2'] } }] } });
  });

  it('an employee filtering for someone else sees nobody', () => {
    const self: InsightsScope = { audience: 'SELF', viewerId: 'e1', userIds: ['e1'] };
    expect(scopes.rowUserFilter(scopes.narrow(self, { personId: 'e2' }))).toEqual({ userId: { in: [] } });
  });
});

describe('AttendanceInsightsService day reads (bounded, results unchanged)', () => {
  function build() {
    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date('2026-11-19T06:00:00.000Z'));
    const dayReads: any[] = [];
    const prisma = {
      dailyAttendance: {
        findMany: jest.fn(async ({ where }: any) => {
          dayReads.push(where);
          // A stored weekly off on Tue 17 Nov, a company working day, for u1.
          if (where.status?.in) return [{ userId: 'u1', date: new Date('2026-11-17T00:00:00.000Z') }];
          return [];
        }),
      },
      attendanceRegularization: { findMany: jest.fn(async () => []) },
      attendancePunchEvidence: { findMany: jest.fn(async () => []) },
      workSession: { findMany: jest.fn(async () => []) },
      user: {
        findMany: jest.fn(async ({ where }: any) => {
          // The people the report lists (listedPeople).
          if (where.AND) {
            return [{
              id: 'u1', isActive: true, joiningDate: null, lastWorkingDate: null, employmentPeriods: [],
              attendanceProfiles: [{ attendanceRequired: true, category: 'REGULAR_EMPLOYEE', effectiveFrom: new Date('2026-01-01T00:00:00.000Z'), effectiveTo: null }],
            }];
          }
          if (where.isActive) return [];
          return [{ id: 'u1', name: 'Person one', department: null }];
        }),
      },
    };
    const calendar = {
      classifyMonth: async () => ({
        sources: { holidayCalendar: 'COMPANY_DEFAULT', weeklyOffPolicy: 'COMPANY_DEFAULT' },
        days: ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'].map((businessDate) => ({ businessDate, isWorkingDay: true })),
      }),
    };
    const availability = { processing: async () => ({ mode: 'OFFICIAL', official: true }) };
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService({} as any));
    const service = new AttendanceInsightsService(prisma as any, tva, scopes, availability as any, calendar as any, {} as any, {} as any);
    return { service, dayReads };
  }

  it('never reads holiday or weekly-off rows as days, and still does not count a stored weekly off as a day with no record', async () => {
    const { service, dayReads } = build();
    const { data } = await service.dashboard({ id: 'adm', role: { name: 'ADMIN' } }, { period: 'week' });
    const dayLoad = dayReads.find((w) => w.status?.notIn);
    expect(dayLoad.status).toEqual({ notIn: ['HOLIDAY', 'WEEKLY_OFF'] });
    expect(dayLoad.date).toEqual({ gte: new Date('2026-11-16T00:00:00.000Z'), lte: new Date('2026-11-19T00:00:00.000Z') });
    // The no-record lookup of holidays and offs is the narrow one: the people with attendance, on working days.
    const offLookup = dayReads.find((w) => w.status?.in && w.userId);
    expect(offLookup.userId).toEqual({ in: ['u1'] });
    // Working days 16, 17, 18 and today (19); 17 is a stored weekly off: 3 days with no record.
    // Today counts too: an expected person with no record yet is "not evaluated", as on the console.
    expect(data!.kpis.present).toEqual({ value: 0, of: 3, percent: 0, noResultDays: 3, workedOff: 0 });
  });
});

describe('attendance dashboard: coverage (owner decision, 24 Nov 2026)', () => {
  it('every part says how many expected days have a record; a calendar that cannot be read gives null, never a guess', () => {
    const noResultDays = [
      { userId: 'b2', businessDate: '2026-11-19' },
      { userId: 'a2', businessDate: '2026-11-17' },
    ];
    const week = buildAttendanceDashboard(
      input({ kind: 'week', key: '2026-11-16', from: '2026-11-16', to: '2026-11-22', hoursSpan: { from: '2026-11-16', to: '2026-11-19' }, noResultDays }),
    );
    const recorded = (span: { from: string; to: string }) =>
      input().days.filter((d: any) => d.facts.expected && d.businessDate >= span.from && d.businessDate <= span.to).length;
    const weekRecorded = recorded({ from: '2026-11-16', to: '2026-11-19' });
    expect(week.coverage.kpis).toEqual({ recorded: weekRecorded, expected: weekRecorded + 2 });
    expect(week.coverage.series).toEqual({ recorded: weekRecorded, expected: weekRecorded + 2 });
    // A bucket with only days that have no record still shows them as "Not evaluated".
    expect(week.charts.byDay.rows.find((r) => r.key === '2026-11-17')!.notEvaluated).toBe(1);

    // Today with no records yet (the staging case that read "0 of 0"): everyone expected is
    // "not evaluated", with numbers, not "—".
    const empty = buildAttendanceDashboard(
      input({ days: [], noResultDays: [{ userId: 'a1', businessDate: '2026-11-19' }, { userId: 'b1', businessDate: '2026-11-19' }] }),
    );
    expect(empty.kpis.present).toEqual({ value: 0, of: 2, percent: 0, noResultDays: 2, workedOff: 0 });
    expect(empty.coverage.kpis).toEqual({ recorded: 0, expected: 2 });
    expect(empty.charts.todayByStatus.status).toMatchObject({ notEvaluated: 2, expected: 2 });

    const unknown = buildAttendanceDashboard(input({ noResultDays: null }));
    expect(unknown.coverage).toEqual({ kpis: null, avgHours: null, series: null, scatter: null, lastDay: null });
  });
});

describe('attendance dashboard: days off worked (owner decision, 25 Nov 2026: count them as the monthly report does)', () => {
  const d = (day: string) => new Date(`2026-11-${day}T00:00:00.000Z`);
  /** Company calendar: Mon-Fri working, weekends off. Today is Thu 19 Nov. */
  function build() {
    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date('2026-11-19T06:00:00.000Z'));
    const prisma = {
      dailyAttendance: {
        findMany: jest.fn(async ({ where }: any) => {
          // Stored days off in scope: u1 Sun 8 (weekly off); u4 Wed 11 (holiday on a working day); u5 today, under review.
          if (where.status?.in && !where.userId) {
            return [
              { userId: 'u1', date: d('08'), evaluationState: 'CALCULATED', calculationReason: 'WEEKLY_OFF' },
              { userId: 'u4', date: d('11'), evaluationState: 'NEEDS_REVIEW', calculationReason: 'HOLIDAY' },
              { userId: 'u5', date: d('19'), evaluationState: 'NEEDS_REVIEW', calculationReason: 'HOLIDAY' },
            ];
          }
          // Any record on a calendar day off: u3 has a working-day record on Sat 14.
          if (!where.status) return where.userId ? [{ userId: 'u3', date: d('14') }] : [];
          return [];
        }),
      },
      attendanceRegularization: { findMany: jest.fn(async () => []) },
      attendancePunchEvidence: {
        findMany: jest.fn(async () => [
          { userId: 'u1', businessDate: d('08') },
          { userId: 'u1', businessDate: d('08') }, // a second punch-in the same day counts once
          { userId: 'u3', businessDate: d('14') },
          { userId: 'u4', businessDate: d('11') },
          { userId: 'u5', businessDate: d('19') },
          { userId: 'u6', businessDate: d('01') }, // Sunday before joining
        ]),
      },
      // u2 started work on Sat 7 with no record of any kind.
      workSession: { findMany: jest.fn(async () => [{ userId: 'u2', date: d('07') }]) },
      user: {
        findMany: jest.fn(async ({ where }: any) => {
          if (where.isActive) return [];
          if (where.AND) {
            return ['u1', 'u2', 'u3', 'u4', 'u5', 'u6'].map((id) => ({
              id, isActive: true, joiningDate: id === 'u6' ? d('02') : null, lastWorkingDate: null, employmentPeriods: [],
              // Attendance not required: no working day without a record is expected, so only days off worked show.
              attendanceProfiles: [{ attendanceRequired: false, category: 'REGULAR_EMPLOYEE', effectiveFrom: new Date('2026-01-01T00:00:00.000Z'), effectiveTo: null }],
            }));
          }
          if (where.id?.in) return where.id.in.map((id: string) => ({ id, name: id, department: null }));
          return [];
        }),
      },
    };
    const calendar = {
      classifyMonth: async () => ({
        sources: { holidayCalendar: 'COMPANY_DEFAULT', weeklyOffPolicy: 'COMPANY_DEFAULT' },
        days: Array.from({ length: 30 }, (_, i) => {
          const businessDate = `2026-11-${String(i + 1).padStart(2, '0')}`;
          const weekday = new Date(`${businessDate}T00:00:00.000Z`).getUTCDay();
          return { businessDate, isWorkingDay: weekday !== 0 && weekday !== 6 };
        }),
      }),
    };
    const availability = { processing: async () => ({ mode: 'OFFICIAL', official: true }) };
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService({} as any));
    const service = new AttendanceInsightsService(prisma as any, tva, scopes, availability as any, calendar as any, {} as any, {} as any);
    return { service, prisma };
  }

  it('counts a punch-in on a stored day off (reviewed or not) and a started session on a calendar day off with no record; nothing else', async () => {
    const { service } = build();
    const { data } = await service.dashboard({ id: 'adm', role: { name: 'ADMIN' } }, { period: 'month', month: '2026-11' });
    // u1 Sun 8 (stored weekly off), u2 Sat 7 (no record, calendar off), u4 Wed 11 (stored holiday under review: the report counts it too).
    // Not u3 (a working-day record on that day), not u5 (today, still under review), not u6 (before joining).
    expect(data!.kpis.present.workedOff).toBe(3);
    expect(data!.kpis.present.value).toBe(3);
    expect(data!.kpis.present.percent).toBeNull();
  });

  it('reads punches and sessions only on days off, in scope', async () => {
    const { service, prisma } = build();
    await service.dashboard({ id: 'adm', role: { name: 'ADMIN' } }, { period: 'month', month: '2026-11' });
    const punchWhere = (prisma.attendancePunchEvidence.findMany.mock.calls[0] as any)[0].where;
    expect(punchWhere.type).toBe('PUNCH_IN');
    const dates = punchWhere.businessDate.in.map((x: Date) => x.toISOString().slice(0, 10));
    // Weekends before today plus the stored days off (11 and today 19).
    expect(dates).toEqual(['2026-11-01', '2026-11-07', '2026-11-08', '2026-11-11', '2026-11-14', '2026-11-15', '2026-11-19']);
    expect(punchWhere.AND).toBeDefined();
    const sessionWhere = (prisma.workSession.findMany.mock.calls[0] as any)[0].where;
    expect(sessionWhere.startWorkAt).toEqual({ not: null });
  });
});
