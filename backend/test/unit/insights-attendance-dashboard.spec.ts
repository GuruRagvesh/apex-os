import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService, type InsightsScope } from '../../src/modules/platform/insights/insights-scope.service';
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
    clock: (d) => d.toISOString().slice(11, 16),
    ...over,
  };
}

describe('attendance dashboard (Night Blue) payload', () => {
  it('Today: the six KPIs count people on that day; avg hours is yesterday', () => {
    const out = buildAttendanceDashboard(input());
    expect(out.kpis).toEqual({
      present: { value: 2, of: 3 },
      late: 1,
      onLeave: 1,
      absent: 0,
      pendingApprovals: { value: 3, fixRequests: 1, forgotPunchOut: 2 },
      avgHours: { minutes: 450, days: 2, span: { from: '2026-11-18', to: '2026-11-18' } },
    });
    expect(out.asOf).toBe('05:45');
    expect(out.period).toEqual({ kind: 'today', from: '2026-11-19', to: '2026-11-19', until: '2026-11-19', key: '2026-11-19' });
  });

  it('chart 1 and 5 have one bucket per key; days after "until" are null, never 0', () => {
    const out = buildAttendanceDashboard(input());
    expect(out.charts.byDay.rows[2]).toEqual({ key: '2026-11-18', present: 2, leave: 0, absent: 1 });
    expect(out.charts.byDay.rows[3]).toEqual({ key: '2026-11-19', present: 2, leave: 1, absent: 0 });
    expect(out.charts.byDay.rows[0]).toEqual({ key: '2026-11-16', present: null, leave: null, absent: null });
    expect(out.charts.byDay.rows[4]).toEqual({ key: '2026-11-20', present: null, leave: null, absent: null });
    expect(out.charts.lateTrend.rows.map((r) => r.late)).toEqual([null, null, 1, 1, null, null, null]);
  });

  it('charts 2, 3, 4 and 6 come from the same rows', () => {
    const out = buildAttendanceDashboard(input());
    expect(out.charts.todayByStatus).toEqual({ date: '2026-11-19', status: { in: 1, inLate: 1, leave: 1, notIn: 0, toCheck: 0, expected: 3 } });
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
    expect(out.kpis.present).toEqual({ value: 4, of: 6 });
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
      { key: '2026-10', present: null, leave: null, absent: null },
      { key: '2026-11', present: 4, leave: 1, absent: 1 },
      { key: '2026-12', present: null, leave: null, absent: null },
    ]);
  });

  it('no rows: every number is null, nothing is flagged', () => {
    const out = buildAttendanceDashboard(input({ days: [], fixRequests: [], forgotPunchOut: [] }));
    expect(out.kpis.present).toEqual({ value: null, of: null });
    expect(out.kpis.late).toBeNull();
    expect(out.kpis.absent).toBeNull();
    expect(out.kpis.avgHours.minutes).toBeNull();
    expect(out.charts.todayByStatus.status).toBeNull();
    expect(Object.values(out.flags).every((f) => f === false)).toBe(true);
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

  it('an employee filtering for someone else sees nobody', () => {
    const self: InsightsScope = { audience: 'SELF', viewerId: 'e1', userIds: ['e1'] };
    expect(scopes.rowUserFilter(scopes.narrow(self, { personId: 'e2' }))).toEqual({ userId: { in: [] } });
  });
});
