/**
 * Analytics -> Team -> Today against real PostgreSQL. Synthetic people only,
 * ids prefixed wp4, made-up names, @integration.invalid addresses.
 *
 * Team counts nothing itself, so the checks are:
 *  - who may open it (all seven roles) and whom they see;
 *  - the Testing department and system accounts are never shown or counted;
 *  - switched off, it is 404;
 *  - it writes nothing;
 *  - reconciliation: every attendance number equals HR Management ->
 *    Attendance's daily register for the same viewer, every workday number
 *    equals Workday's, every ticket number equals Tickets'; and the expected
 *    values are also written out by hand from the seed below.
 *
 * Today is Fri 20 Nov 2026, 11:30 IST.
 *
 *   COMPANY    = SUP ADM HR MGR TL E1 E2 E3 INT   (Testing TST and system SYS left out)
 *   TEAM (MGR) = E1 E2       TEAM (TL) = E3
 *
 *   attendance today: E1 in 09:30 · E2 late 09:50 · E3 on leave · HR in · TST in (left out)
 *   workday now:      E1 working · TST working (left out)
 *   tickets:          T1 E1 open, due 18 Nov (overdue) · T2 E1 in progress, due 31 Dec · T3 E2 waiting for review since 16 Nov, due 31 Dec
 *                     (T3 is also overdue: Tickets' review-stage time limit has passed)
 *                     T4 TST open, due 18 Nov (left out)
 *   leave:            E3 approved 20-21 Nov · E1 approved 25-26 Nov · E2 pending 27 Nov (not shown)
 */
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { FeatureFlagsService } from '../../src/modules/platform/feature-flags/feature-flags.service';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import type { HrAttendanceService } from '../../src/modules/platform/hr-analytics/attendance/hr-attendance.service';
import { WorkAccessService } from '../../src/modules/platform/work-analytics/work-access.service';
import { WorkAnalyticsService } from '../../src/modules/platform/work-analytics/work-analytics.service';
import { TicketsAnalyticsService } from '../../src/modules/platform/work-analytics/tickets/tickets-analytics.service';
import { WorkdayAnalyticsService } from '../../src/modules/platform/work-analytics/workday/workday-analytics.service';
import { ProductivityAnalyticsService } from '../../src/modules/platform/work-analytics/productivity/productivity-analytics.service';
import type { TicketsAttentionData } from '../../src/modules/platform/work-analytics/tickets/tickets-analytics.types';
import type { WorkdayPeopleData } from '../../src/modules/platform/work-analytics/workday/workday-analytics.types';
import type { TeamTodayData } from '../../src/modules/platform/work-analytics/team/team-today.types';
import { hrAttendanceOf, teamTodayOf } from './team-today-of';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-20T06:00:00.000Z');
const TODAY = '2026-11-20';
const DA = 'd-wp4-alpha';
const DB = 'd-wp4-beta';
const DT = 'd-wp4-testing';
const P = (k: string) => `u-wp4-${k}`;
const [SUP, ADM, HR, MGR, TL, E1, E2, E3, INT, TST, SYS] = ['sup', 'adm', 'hr', 'mgr', 'tl', 'e1', 'e2', 'e3', 'int', 'tst', 'sys'].map(P);
const PEOPLE: Record<string, { name: string; role: string; dept: string | null; isHR?: boolean }> = {
  [SUP]: { name: 'Avery Sample', role: 'SUPER_ADMIN', dept: null },
  [ADM]: { name: 'Blake Sample', role: 'ADMIN', dept: null },
  [HR]: { name: 'Casey Sample', role: 'EMPLOYEE', dept: null, isHR: true },
  [MGR]: { name: 'Drew Sample', role: 'MANAGER', dept: DA },
  [TL]: { name: 'Emery Sample', role: 'TEAM_LEAD', dept: DB },
  [E1]: { name: 'Finley Sample', role: 'EMPLOYEE', dept: DA },
  [E2]: { name: 'Gray Sample', role: 'EMPLOYEE', dept: DA },
  [E3]: { name: 'Harper Sample', role: 'EMPLOYEE', dept: DB },
  [INT]: { name: 'Indy Sample', role: 'INTERN', dept: null },
  [TST]: { name: 'Jules Sample', role: 'EMPLOYEE', dept: DT },
  [SYS]: { name: 'Kit Sample', role: 'EMPLOYEE', dept: DA },
};
const viewer = (id: string) => ({ id, role: { name: PEOPLE[id].role }, isHR: PEOPLE[id].isHR === true, departmentId: PEOPLE[id].dept });
const ist = (date: string, hhmm = '10:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const day = (date: string) => new Date(`${date}T00:00:00.000Z`);
const ALL_ON = {
  'analytics.team': true,
  'analytics.workProductivity': true,
  'analytics.workProductivity.tickets': true,
  'analytics.workProductivity.workday': true,
  'analytics.hrManagement': true,
  'analytics.hrManagement.attendance': true,
};
const MONTH = { from: '2026-11', to: '2026-11' };

describe('WP4 Team -> Today (real PostgreSQL)', () => {
  let prisma: PrismaService;
  let views: WorkAnalyticsService;
  let hrAttendance: HrAttendanceService;
  const today = async (id: string) => (await views.teamView(viewer(id), 'today')).data as TeamTodayData;
  const setFlags = (value: Record<string, boolean>) => prisma.appSetting.update({ where: { key: 'feature_flags' }, data: { value } as any });
  const rowCounts = async () => ({
    users: await prisma.user.count(),
    days: await prisma.dailyAttendance.count(),
    sessions: await prisma.workSession.count(),
    tickets: await prisma.ticket.count(),
    rounds: await prisma.reviewCycleLog.count(),
    leaves: await prisma.leaveRequest.count(),
    settings: await prisma.appSetting.count(),
    events: await prisma.operationalEvent.count(),
  });

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const hierarchy = new OperationalHierarchyScopeService(prisma);
    const flags = new FeatureFlagsService(prisma);
    const access = new WorkAccessService(flags, hierarchy, new HrScopeService(hierarchy));
    const tickets = new TicketsAnalyticsService(prisma, tva, new TicketTimingService(prisma, tva), access);
    const workday = new WorkdayAnalyticsService(prisma, tva, access);
    views = new WorkAnalyticsService(access, prisma, tickets, workday, teamTodayOf(prisma, tva, access, hierarchy, tickets, workday), new ProductivityAnalyticsService(prisma, tva, access, tickets), null as any);
    hrAttendance = hrAttendanceOf(prisma, tva, hierarchy);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        daily_attendance, attendance_regularizations, leave_requests, meetings, review_cycle_logs, ticket_time_logs,
        ticket_history, tickets, task_types, break_logs, work_sessions, exit_cases, employee_attendance_profiles,
        hierarchy_assignments, organization_reporting_lines, manager_dept_access, app_settings, operational_events,
        users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'WP4 Alpha' }, { id: DB, name: 'WP4 Beta' }, { id: DT, name: 'Testing' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-wp4-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const [id, p] of Object.entries(PEOPLE)) {
      await prisma.user.create({
        data: { id, roleId: roleIds[p.role], name: p.name, departmentId: p.dept, email: `${id}@integration.invalid`, password: 'x', isHR: p.isHR === true, isSystemAccount: id === SYS } as any,
      });
    }
    const since = ist('2026-01-01', '00:00');
    await prisma.hierarchyAssignment.createMany({
      data: [
        { id: 'ha-wp4-e1', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: E1, assigneeUserId: MGR, effectiveFrom: since },
        { id: 'ha-wp4-e2', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: E2, assigneeUserId: MGR, effectiveFrom: since },
        { id: 'ha-wp4-e3', scope: 'EMPLOYEE', role: 'TEAM_LEAD', subjectUserId: E3, assigneeUserId: TL, effectiveFrom: since },
      ] as any,
    });
    await prisma.appSetting.create({ data: { key: 'feature_flags', value: ALL_ON } as any });

    await prisma.dailyAttendance.createMany({
      data: [
        { userId: E1, date: day(TODAY), status: 'PRESENT', punchInAt: ist(TODAY, '09:30') },
        { userId: E2, date: day(TODAY), status: 'LATE', punchInAt: ist(TODAY, '09:50'), lateMinutes: 20 },
        { userId: E3, date: day(TODAY), status: 'LEAVE', leaveDeducted: 1 },
        { userId: HR, date: day(TODAY), status: 'PRESENT', punchInAt: ist(TODAY, '09:25') },
        { userId: TST, date: day(TODAY), status: 'PRESENT', punchInAt: ist(TODAY, '09:20') },
      ] as any,
    });
    await prisma.workSession.createMany({
      data: [
        { id: 'ws-wp4-e1', userId: E1, date: day(TODAY), loginAt: ist(TODAY, '09:31'), startWorkAt: ist(TODAY, '09:31'), status: 'WORKING' },
        { id: 'ws-wp4-tst', userId: TST, date: day(TODAY), loginAt: ist(TODAY, '09:21'), startWorkAt: ist(TODAY, '09:21'), status: 'WORKING' },
      ] as any,
    });
    await prisma.taskType.create({ data: { id: 'tt-wp4', name: 'WP4 Work', departmentId: DA } as any });
    const ticket = (id: string, owner: string, data: Record<string, unknown>) => ({
      id,
      ticketId: `WP4-${id}`,
      title: `Synthetic ticket ${id}`,
      category: 'OPERATIONS',
      createdById: ADM,
      assignedToId: owner,
      departmentId: PEOPLE[owner].dept,
      createdAt: ist('2026-11-02'),
      taskTypeId: 'tt-wp4',
      ...data,
    });
    await prisma.ticket.createMany({
      data: [
        ticket('T1', E1, { status: 'OPEN', dueDate: ist('2026-11-18', '19:00') }),
        ticket('T2', E1, { status: 'IN_PROGRESS', actualStartAt: ist('2026-11-03'), dueDate: ist('2026-12-31', '19:00') }),
        ticket('T3', E2, { status: 'REVIEW', reviewStartedAt: ist('2026-11-16'), dueDate: ist('2026-12-31', '19:00') }),
        ticket('T4', TST, { status: 'OPEN', dueDate: ist('2026-11-18', '19:00') }),
      ] as any,
    });
    await prisma.reviewCycleLog.create({ data: { id: 'c-wp4-t3', ticketId: 'T3', cycleNo: 1, assigneeId: E2, reviewStartedAt: ist('2026-11-16') } as any });
    await prisma.leaveRequest.createMany({
      data: [
        { id: 'lv-wp4-e3', userId: E3, type: 'CASUAL', startDate: day('2026-11-20'), endDate: day('2026-11-21'), reason: 'Private', status: 'APPROVED' },
        { id: 'lv-wp4-e1', userId: E1, type: 'CASUAL', startDate: day('2026-11-25'), endDate: day('2026-11-26'), reason: 'Private', status: 'APPROVED' },
        { id: 'lv-wp4-e2', userId: E2, type: 'CASUAL', startDate: day('2026-11-27'), endDate: day('2026-11-27'), reason: 'Private', status: 'PENDING' },
        { id: 'lv-wp4-tst', userId: TST, type: 'CASUAL', startDate: day('2026-11-23'), endDate: day('2026-11-23'), reason: 'Private', status: 'APPROVED' },
      ] as any,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('the seven roles: admins and the HR flag see the company, leaders their team, employees and interns are refused', async () => {
    for (const id of [SUP, ADM, HR]) expect((await today(id)).kpis.members.total).toBe(9);
    expect((await today(MGR)).rows.map((r) => r.userId)).toEqual([E1, E2]);
    expect((await today(TL)).rows.map((r) => r.userId)).toEqual([E3]);
    for (const id of [E1, INT]) await expect(views.teamView(viewer(id), 'today')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('never shows or counts the Testing department or system accounts', async () => {
    const data = await today(ADM);
    const ids = data.rows.map((r) => r.userId);
    expect(ids).not.toContain(TST);
    expect(ids).not.toContain(SYS);
    expect(data.kpis.inToday).toEqual({ present: 3, late: 1, expected: 3 });
    expect(data.kpis.activeWorkdays.total).toBe(1);
    expect(data.kpis.overdue).toEqual({ total: 2, people: 2 });
    expect(data.attention.map((a) => `${a.kind} ${a.number}`)).toEqual(['review WP4-T3', 'overdue WP4-T3', 'overdue WP4-T1']);
  });

  it('lines up each person from the owning services (hand-written expectations)', async () => {
    const data = await today(ADM);
    expect(data.date).toBe(TODAY);
    expect(data.attendanceOn).toBe(true);
    const row = (id: string) => data.rows.find((r) => r.userId === id)!;
    expect(row(E1)).toMatchObject({ attendance: 'in', firstIn: '09:30', workdayNow: 'WORKING', open: 2, overdue: 1, waitingForReview: 0, reviewOverTwoDays: 0, nextLeave: { from: '2026-11-25', to: '2026-11-26' }, reasons: [] });
    expect(row(E2)).toMatchObject({ attendance: 'lt', firstIn: '09:50', open: 1, overdue: 1, waitingForReview: 1, reviewOverTwoDays: 1, nextLeave: null, reasons: ['noWorkday', 'reviewOverTwoDays'] });
    expect(row(E3)).toMatchObject({ attendance: 'lv', nextLeave: { from: '2026-11-20', to: '2026-11-21' }, reasons: [] });
    // No attendance record is "Attendance not recorded" (grey), never Not in yet (owner, 15 Dec).
    expect(row(MGR)).toMatchObject({ attendance: null, reasons: [] });
    expect(data.kpis.onLeave).toEqual({ total: 1, names: ['Harper Sample'] });
    expect(data.kpis.reviewOverTwoDays).toEqual({ total: 1, oldestDays: 4 });
    expect(data.kpis.myTicketDecisions).toBeNull();
    expect(data.kpis.myOtherApprovals).toBeNull();
    expect(data.attention[0]).toMatchObject({ kind: 'review', person: 'Gray Sample', days: 4, reviewer: null });
    expect(data.attention[1]).toMatchObject({ kind: 'overdue', person: 'Gray Sample', days: 3 });
    expect(data.attention[2]).toMatchObject({ kind: 'overdue', person: 'Finley Sample', days: 1 });
    expect(data.rows.map((r) => r.name)).toEqual([...data.rows.map((r) => r.name)].sort((a, b) => a.localeCompare(b)));
  });

  it('reconciles with HR Management -> Attendance, Workday and Tickets for the same viewer', async () => {
    for (const id of [ADM, HR, MGR, TL]) {
      const team = await today(id);
      const hr = await hrAttendance.daily(viewer(id), {});
      const tile = (k: string) => hr.tiles.find((t) => t.key === k)!.count;
      expect(team.kpis.inToday).toEqual({ present: tile('in'), late: tile('lt'), expected: tile('all') - tile('lv') });
      expect(team.kpis.onLeave?.total).toBe(tile('lv'));
      // Every person on the register is on Team with the same status; the rest are "Not recorded".
      expect(hr.rows.length + hr.notRecorded).toBe(team.kpis.members.total);
      for (const r of hr.rows) expect(team.rows.find((x) => x.userId === r.personId)?.attendance).toBe(r.status);

      if (id === HR) continue; // the HR flag alone does not open Work and Productivity
      const wd = (await views.wpView(viewer(id), 'workday', 'people', MONTH)).data as WorkdayPeopleData;
      const { state: _state, ...active } = wd.kpis.activeNow;
      expect(team.kpis.activeWorkdays).toEqual(active);
      for (const r of wd.rows.filter((x) => team.rows.some((t) => t.userId === x.userId))) expect(team.rows.find((t) => t.userId === r.userId)!.workdayNow).toBe(r.now);

      const tk = (await views.wpView(viewer(id), 'tickets', 'attention', MONTH)).data as TicketsAttentionData;
      expect(team.kpis.overdue).toEqual(tk.kpis.overdueNow);
      expect(team.kpis.reviewOverTwoDays.total).toBe(tk.kpis.waitingForReview.overTwoDays);
      expect(team.attention.length).toBe(tk.rows.filter((r) => r.kind === 'overdue' || r.kind === 'review').length);
    }
  });

  it("Test A: HR Attendance's public daily() gives exactly what its private dailyFor gives (same people, today)", async () => {
    // Test-only access to the private method; app code reads only daily().
    const internal = hrAttendance as unknown as {
      access: { assertTab(viewer: unknown, tab: string): Promise<unknown> };
      dailyFor(scope: unknown, query: object): Promise<Awaited<ReturnType<HrAttendanceService['daily']>>>;
    };
    for (const id of [SUP, ADM, HR, MGR, TL]) {
      const pub = await hrAttendance.daily(viewer(id), {});
      const priv = await internal.dailyFor(await internal.access.assertTab(viewer(id), 'attendance'), {});
      expect(pub.date).toBe(TODAY);
      expect(pub.rows.length).toBeGreaterThan(0);
      for (const key of Object.keys(priv) as Array<keyof typeof priv>) expect([id, key, pub[key]]).toEqual([id, key, priv[key]]);
      expect(Object.keys(pub).sort()).toEqual(Object.keys(priv).sort());
    }
  });

  it("Test B: Team's attendance numbers equal HR Attendance's for the same people and day", async () => {
    for (const id of [SUP, ADM, HR, MGR, TL]) {
      const team = await today(id);
      const hr = await hrAttendance.daily(viewer(id), {});
      const tile = (k: string) => hr.tiles.find((t) => t.key === k)!.count;
      expect(team.date).toBe(hr.date);
      // Same people: everyone on HR's register is on Team, and Team's rest are HR's "not recorded".
      const teamIds = team.rows.map((r) => r.userId);
      for (const r of hr.rows) expect(teamIds).toContain(r.personId);
      expect(team.rows.length).toBe(hr.rows.length + hr.notRecorded);
      // Every attendance KPI.
      expect(hr.processed).toBe(true);
      expect(team.kpis.inToday).toEqual({ present: tile('in'), late: tile('lt'), expected: tile('all') - tile('lv') });
      const leaveNames = hr.rows.filter((r) => r.status === 'lv').map((r) => r.name).sort((a, b) => a.localeCompare(b));
      expect(team.kpis.onLeave).toEqual({ total: tile('lv'), names: leaveNames.slice(0, 2) });
      // Every person's status and first-in time; people with no record stay empty, never a status of their own.
      for (const t of team.rows) {
        const r = hr.rows.find((x) => x.personId === t.userId);
        expect([id, t.userId, t.attendance, t.firstIn]).toEqual([id, t.userId, r?.status ?? null, r?.firstIn ?? null]);
      }
      // The per-person statuses add up to HR's tiles.
      const count = (s: string) => team.rows.filter((r) => r.attendance === s).length;
      expect(count('lv')).toBe(tile('lv'));
      expect(count('lt')).toBe(tile('lt'));
      expect(count('ab')).toBe(tile('ab'));
      expect(count('mp')).toBe(tile('mp'));
    }
  });

  it('a manager sees only their team, in numbers too', async () => {
    const data = await today(MGR);
    expect(data.kpis.members).toEqual({ total: 2, departments: 1, department: 'WP4 Alpha' });
    expect(data.kpis.onLeave).toEqual({ total: 0, names: [] });
    expect(data.attention.map((a) => `${a.kind} ${a.number}`)).toEqual(['review WP4-T3', 'overdue WP4-T3', 'overdue WP4-T1']);
    const tl = await today(TL);
    expect(tl.attention).toEqual([]);
    expect(tl.kpis.overdue.total).toBe(0);
  });

  it('writes nothing', async () => {
    const before = await rowCounts();
    for (const id of [SUP, ADM, HR, MGR, TL]) await today(id);
    expect(await rowCounts()).toEqual(before);
  });

  it('HR Attendance switched off: Team still opens; attendance is off, never "Not recorded" or 0', async () => {
    await setFlags({ ...ALL_ON, 'analytics.hrManagement.attendance': false });
    try {
      const data = await today(ADM);
      expect(data.attendanceOn).toBe(false);
      expect(data.kpis.inToday).toBeNull();
      expect(data.kpis.onLeave).toBeNull();
      expect(data.rows.every((r) => r.attendance === null && !r.reasons.includes('notInYet') && !r.reasons.includes('noWorkday'))).toBe(true);
      expect(data.kpis.overdue.total).toBe(2);
    } finally {
      await setFlags(ALL_ON);
    }
  });

  it('switched off: 404 for every role, Today included', async () => {
    await setFlags({ ...ALL_ON, 'analytics.team': false });
    try {
      for (const id of [SUP, ADM, HR, MGR, TL, E1, INT]) await expect(views.teamView(viewer(id), 'today')).rejects.toBeInstanceOf(NotFoundException);
    } finally {
      await setFlags(ALL_ON);
    }
  });
});
