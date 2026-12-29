/**
 * HR Management -> Attendance against real PostgreSQL: the figures equal the
 * stored daily rows counted with plain SQL, each role sees its own scope, the
 * Excel download is HR/admin only and formula-safe, and nothing is written.
 *
 * "Today" is 2026-12-04. People (synthetic):
 *   ADM admin, HR employee with the HR flag, MGR manager (all Alpha)
 *   E1 employee (Alpha, managed by MGR), E2 employee (Beta, named "=Evil" to test formula safety)
 * Stored days, Mon 2 to Fri 6 Nov 2026:
 *   E1: present, late 20 min, absent (no leave), paid leave, approved unpaid leave
 *   E2: present, present, half day, weekly off, missing punch (to check)
 *   ADM, HR, MGR: present every day
 * Requests: a pending correction from E1 and one from HR; a pending leave from E2.
 */
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { formatInTimeZone } from 'date-fns-tz';
import { PrismaService } from '../../src/prisma/prisma.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import { HrAccessService } from '../../src/modules/platform/hr-analytics/hr-access.service';
import { HrAttendanceService } from '../../src/modules/platform/hr-analytics/attendance/hr-attendance.service';
import { FeatureFlagsService } from '../../src/modules/platform/feature-flags/feature-flags.service';
import { HrExportService } from '../../src/modules/platform/hr-analytics/export/hr-export.service';
import { LeaveBalancesService } from '../../src/modules/operations/leave/balances/leave-balances.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';
import { TVAService } from '../../src/common/services/tva.service';
import { BusinessCalendarService } from '../../src/modules/platform/attendance/calendar/business-calendar.service';
import { AttendanceConsoleService } from '../../src/modules/platform/attendance/console/attendance-console.service';
import { MonthlyAttendanceReportService } from '../../src/modules/platform/attendance/console/export/monthly-attendance-report.service';

const TODAY = '2026-12-04';
const DA = 'd-hr3-alpha';
const DB = 'd-hr3-beta';
const P = (s: string) => `u-hr3-${s}`;
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const ist = (day: string, hm: string) => new Date(`${day}T${hm}:00.000+05:30`);
const WEEK = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'];
const PEOPLE: Record<string, { name: string; role: string; dept: string; isHR?: boolean }> = {
  [P('adm')]: { name: 'Person Adm', role: 'ADMIN', dept: DA },
  [P('hr')]: { name: 'Person Hr', role: 'EMPLOYEE', dept: DA, isHR: true },
  [P('mgr')]: { name: 'Person Mgr', role: 'MANAGER', dept: DA },
  [P('e1')]: { name: 'Person One', role: 'EMPLOYEE', dept: DA },
  [P('e2')]: { name: '=Evil', role: 'EMPLOYEE', dept: DB },
};
type Day = { status: string; in?: string; out?: string; late?: number; leave?: number; lwp?: number; reason?: string; review?: boolean };
const PRESENT: Day = { status: 'PRESENT', in: '09:30', out: '18:40' };
const DAYS: Record<string, Day[]> = {
  [P('e1')]: [PRESENT, { status: 'LATE', in: '09:50', out: '18:50', late: 20 }, { status: 'ABSENT' }, { status: 'LEAVE', leave: 1 }, { status: 'LWP', lwp: 1, reason: 'APPROVED_UNPAID_LEAVE' }],
  [P('e2')]: [PRESENT, PRESENT, { status: 'HALF_DAY', in: '09:30', out: '14:00' }, { status: 'WEEKLY_OFF' }, { status: 'MISSING_PUNCH', in: '09:30' }],
  [P('adm')]: WEEK.map(() => PRESENT),
  [P('hr')]: WEEK.map(() => PRESENT),
  [P('mgr')]: WEEK.map(() => PRESENT),
};

describe('HR Management Attendance tab (real PostgreSQL)', () => {
  let prisma: PrismaService;
  let att: HrAttendanceService;
  let files: HrExportService;
  const viewer = (id: string) => ({ id, role: { name: PEOPLE[id].role }, isHR: PEOPLE[id].isHR === true, departmentId: PEOPLE[id].dept });
  const rowCounts = async () => ({
    days: await prisma.dailyAttendance.count(),
    corrections: await prisma.attendanceRegularization.count(),
    leaves: await prisma.leaveRequest.count(),
    settings: await prisma.appSetting.count(),
    events: await prisma.operationalEvent.count(),
  });
  const sqlCount = async (where: string) => {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT count(*)::int AS n FROM daily_attendance WHERE date BETWEEN DATE '2026-11-01' AND DATE '2026-11-30' AND ${where}`,
    );
    return rows[0].n as number;
  };

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE daily_attendance, attendance_regularizations, leave_requests, work_sessions, attendance_month_closes,
        exit_cases, employment_periods, hierarchy_assignments, organization_reporting_lines, manager_dept_access,
        app_settings, operational_events, employee_attendance_profiles, shift_policies, attendance_policies, users, roles, departments RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'HR3 Alpha' }, { id: DB, name: 'HR3 Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-hr3-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const [id, p] of Object.entries(PEOPLE)) {
      await prisma.user.create({
        data: {
          id, roleId: roleIds[p.role], name: p.name, departmentId: p.dept, email: `${id}@integration.invalid`, password: 'x',
          isHR: p.isHR === true, isActive: true, joiningDate: d('2024-01-01'), employmentType: 'Full-time',
        } as any,
      });
    }
    // E1 works the general shift through their attendance profile; E2 has no profile, so no shift.
    const policy = await prisma.attendancePolicy.create({
      data: { policyKey: 'ATT-HR3', version: 1, status: 'ACTIVE', effectiveFrom: d('2026-04-01'), financialYear: '2026-27', name: 'HR3 policy', isActive: true, minimumWorkingMinutes: 480 } as any,
    });
    const shift = await prisma.shiftPolicy.create({
      data: { policyKey: 'SHIFT-HR3', version: 1, status: 'ACTIVE', effectiveFrom: d('2026-04-01'), attendancePolicyId: policy.id, name: 'HR3 general', category: 'REGULAR_EMPLOYEE', startTime: '09:30', endTime: '18:30' } as any,
    });
    await prisma.employeeAttendanceProfile.create({
      data: { userId: P('e1'), category: 'REGULAR_EMPLOYEE', attendanceRequired: true, effectiveFrom: d('2026-04-01'), assignedShiftId: shift.id } as any,
    });
    await prisma.hierarchyAssignment.create({
      data: { id: 'ha-hr3-e1', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: P('e1'), assigneeUserId: P('mgr'), effectiveFrom: d('2026-01-01') } as any,
    });
    for (const [userId, days] of Object.entries(DAYS)) {
      for (const [i, x] of days.entries()) {
        await prisma.dailyAttendance.create({
          data: {
            userId, date: d(WEEK[i]), status: x.status,
            punchInAt: x.in ? ist(WEEK[i], x.in) : null, punchOutAt: x.out ? ist(WEEK[i], x.out) : null,
            lateMinutes: x.late ?? 0, leaveDeducted: x.leave ?? 0, lwpDeducted: x.lwp ?? 0, calculationReason: x.reason ?? null,
          } as any,
        });
      }
    }
    for (const [id, userId] of [['rg-hr3-e1', P('e1')], ['rg-hr3-hr', P('hr')]]) {
      await prisma.attendanceRegularization.create({
        data: { id, userId, date: d('2026-11-04'), requestType: 'MISSING_PUNCH', reason: 'Forgot to punch', status: 'PENDING', createdAt: ist('2026-11-28', '10:00') } as any,
      });
    }
    await prisma.leaveRequest.create({
      data: { id: 'lv-hr3-e2', userId: P('e2'), type: 'CASUAL', startDate: d('2026-12-10'), endDate: d('2026-12-10'), reason: 'Family event', status: 'PENDING', createdAt: ist('2026-12-01', '10:00') } as any,
    });
    await prisma.appSetting.create({ data: { key: 'feature_flags', value: { 'analytics.hrManagement': true, 'analytics.hrManagement.attendance': true } } as any });

    const hierarchy = new OperationalHierarchyScopeService(prisma);
    const scope = new HrScopeService(hierarchy);
    const access = new HrAccessService(new FeatureFlagsService(prisma), scope, prisma);
    const tva = {
      companyToday: () => TODAY,
      companyTimezone: () => 'Asia/Kolkata',
      financialYearBounds: () => ({ start: d('2026-04-01') }),
      financialYearStartMonth: () => 4,
      companyDayStart: (at: Date) => new Date(`${formatInTimeZone(at, 'Asia/Kolkata', 'yyyy-MM-dd')}T00:00:00+05:30`),
      companyDayEnd: (at: Date) => new Date(`${formatInTimeZone(at, 'Asia/Kolkata', 'yyyy-MM-dd')}T23:59:59.999+05:30`),
      companyBusinessDate: (at: Date) => formatInTimeZone(at, 'Asia/Kolkata', 'yyyy-MM-dd'),
      now: () => new Date(`${TODAY}T06:00:00Z`),
    };
    // The monthly register reads the monthly attendance report (the real one, on the real clock;
    // November is a past month either way). Its viewer checks are HR's own, so the console is not needed.
    const realTva = new TVAService({ get: () => undefined } as any);
    const reports = new MonthlyAttendanceReportService(prisma, realTva, {} as any, new BusinessCalendarService(prisma, realTva), {} as any, {} as any);
    // Reads one day only; the scope is HR's own, so none of the console's other services are needed.
    const none0 = {} as any;
    const consoleService = new AttendanceConsoleService(prisma, Object.assign(Object.create(realTva), tva) as any, none0, none0, none0, none0, none0, none0, none0);
    const storage = { signedUrl: (key: string) => `https://signed.example/${key}` };
    att = new HrAttendanceService(prisma, tva as any, access, scope, hierarchy, reports, undefined, consoleService, storage as any);
    // Leave figures themselves have their own tests; here: who is in the file.
    const none = { getLeaveBalance: async () => null, policyAllocation: async () => null };
    const leave = new LeaveBalancesService(prisma, realTva, new AccessPolicyService(prisma), none as any);
    files = new HrExportService(Object.assign(Object.create(realTva), tva, { financialYear: (at: Date) => realTva.financialYear(at) }) as any, att, leave, { log: async () => undefined } as any);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('HR and admin: November no-shows, paid and unpaid leave equal the stored rows counted with SQL, to check equals the report; nothing is written', async () => {
    const before = await rowCounts();
    for (const id of [P('hr'), P('adm')]) {
      const data = await att.analytics(viewer(id), { from: '2026-11', to: '2026-11' });
      expect(data.scope).toBe('COMPANY');
      const t = data.kpis.total;
      // A no-show is a working day recorded absent with no approved leave.
      expect(t.noShow).toBe(await sqlCount(`status = 'ABSENT'`));
      expect(t.paidLeave).toBe(await sqlCount(`status = 'LEAVE' AND "leaveDeducted" > 0`));
      expect(t.unpaidLeave).toBe(await sqlCount(`status = 'LWP' AND "calculationReason" = 'APPROVED_UNPAID_LEAVE'`));
      expect(t.late).toBe(await sqlCount(`"lateMinutes" > 0 AND "punchInAt" IS NOT NULL`));
      // To check follows the monthly report (7 Dec 2026): a stored MISSING_PUNCH, and
      // every working day with no stored row, is unresolved. The register reads the same report.
      const register = await att.monthly(viewer(id), { month: '2026-11' });
      expect(t.toCheck).toBe(register.rows.reduce((n, r) => n + r.unresolved, 0));
      expect(t.toCheck).toBeGreaterThanOrEqual(await sqlCount(`status = 'MISSING_PUNCH'`));
      expect([t.noShow, t.paidLeave, t.unpaidLeave, t.late]).toEqual([1, 1, 1, 1]);
    }
    expect(await rowCounts()).toEqual(before);
  });

  it('daily register for Wed 4 Nov: one row per stored record, with the day rule', async () => {
    const data = await att.daily(viewer(P('hr')), { date: '2026-11-04' });
    expect(data.rows.length).toBe(await sqlCount(`date = DATE '2026-11-04'`));
    expect(data.rows.find((r) => r.personId === P('e1'))?.status).toBe('ab');
    expect(data.rows.find((r) => r.personId === P('e2'))?.note).toBe('Half day');
    // The shift is read through each person's attendance profile (E2 has none).
    expect(data.rows.find((r) => r.personId === P('e1'))?.shift).toBe('09:30–18:30');
    expect(data.rows.find((r) => r.personId === P('e2'))?.shift).toBeNull();
    expect(data.canExport).toBe(true);
    // Needs attention: the Console card's lines, in HR scope.
    expect(data.attention.title).toBe('Needs attention');
    expect(data.attention.lines.find((l) => l.key === 'corrections')!.count).toBe(
      Number((await prisma.$queryRawUnsafe<any[]>(`SELECT count(*)::int AS n FROM attendance_regularizations WHERE status IN ('PENDING','STALE_REVIEW_REQUIRED','MANAGER_APPROVED')`))[0].n),
    );
    expect(data.attention.lines.find((l) => l.key === 'setup')!.count).toBeNull(); // no processing run in this suite
    // The panel's counts match the table on screen.
    const rowIds = new Set(data.rows.map((r) => r.personId));
    expect(data.attention.lines.find((l) => l.key === 'notRecorded')!.count).toBe(data.notRecorded);
    for (const l of data.attention.lines.filter((x) => x.personIds.length && x.key !== 'notRecorded')) {
      expect(l.personIds.every((id) => rowIds.has(id))).toBe(true);
      expect(l.count).toBe(l.personIds.length);
    }
  });

  it('a day opened from the daily register has both punch photos, for exactly the people the register lists', async () => {
    for (const [type, at, key] of [['PUNCH_IN', '09:30', 'in1'], ['PUNCH_OUT', '13:00', 'out1'], ['PUNCH_IN', '14:00', 'in2'], ['PUNCH_OUT', '18:40', 'out2']] as const) {
      await prisma.attendancePunchEvidence.create({
        data: {
          userId: P('e1'), type, businessDate: d(WEEK[0]), serverOccurredAt: ist(WEEK[0], at), photoVerification: 'CAPTURED', photoObjectKey: `local-private:${key}`,
          locationVerification: 'NOT_ENFORCED', source: 'WEB', idempotencyKey: `idem-hr3-${key}`,
        } as any,
      });
    }
    const before = await rowCounts();
    for (const id of [P('hr'), P('adm'), P('mgr')]) {
      const day: any = await att.personDay(viewer(id), P('e1'), WEEK[0]);
      expect(day.photos.punchIn).toMatchObject({ at: ist(WEEK[0], '09:30'), photo: 'AVAILABLE', url: 'https://signed.example/local-private:in1' });
      expect(day.photos.punchOut).toMatchObject({ at: ist(WEEK[0], '18:40'), photo: 'AVAILABLE', url: 'https://signed.example/local-private:out2' });
      expect(day.official.status).toBe('PRESENT');
      expect(day.punchEvidence).toHaveLength(4);
      // The device label stays with HR and admins.
      expect('device' in day.punchEvidence[0]).toBe(id !== P('mgr'));
    }
    // The manager's register does not list E2, so E2's evidence is refused; employees have no register at all.
    expect((await att.daily(viewer(P('mgr')), { date: WEEK[0] })).rows.map((r) => r.personId)).not.toContain(P('e2'));
    await expect(att.personDay(viewer(P('mgr')), P('e2'), WEEK[0])).rejects.toBeInstanceOf(ForbiddenException);
    await expect(att.personDay(viewer(P('e2')), P('e1'), WEEK[0])).rejects.toBeInstanceOf(ForbiddenException);
    await expect(att.personDay(viewer(P('e2')), P('e2'), WEEK[0])).rejects.toBeInstanceOf(ForbiddenException);
    // A day with times but no punch in Apex: no photos, and no error.
    expect((await att.personDay(viewer(P('hr')), P('e2'), WEEK[0]) as any).photos).toEqual({ punchIn: null, punchOut: null });
    expect(await rowCounts()).toEqual(before);
  });

  it('monthly register: E1 reads P P A L LWP for 2–6 Nov', async () => {
    const data = await att.monthly(viewer(P('hr')), { month: '2026-11' });
    const e1 = data.rows.find((r) => r.personId === P('e1'))!;
    expect(e1.codes.slice(1, 6)).toEqual(['P', 'P', 'A', 'L', 'LWP']);
    expect(e1.noShow).toBe(1);
    expect(e1.shift).toBe('09:30–18:30');
    expect(data.rows.find((r) => r.personId === P('e2'))!.codes.slice(1, 6)).toEqual(['P', 'P', 'HD', 'WO', '?']);
  });

  it('requests: everything waiting, and the viewer cannot decide their own request', async () => {
    const data = await att.requests(viewer(P('hr')), { state: 'p' });
    expect(data.rows.map((r) => r.id).sort()).toEqual(['lv-hr3-e2', 'rg-hr3-e1', 'rg-hr3-hr']);
    expect(data.rows.find((r) => r.id === 'rg-hr3-hr')?.canDecide).toBe(false);
    expect(data.rows.find((r) => r.id === 'rg-hr3-e1')?.canDecide).toBe(true);
    expect(data.summary.waiting).toBe(3);
  });

  it('Excel download (HR): one row per record and every text cell is formula-safe', async () => {
    const { buffer } = await att.dailyXlsx(viewer(P('hr')), { date: '2026-11-04' });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as any);
    const ws = wb.worksheets[0];
    const texts: string[] = [];
    ws.eachRow((row) => row.eachCell((c) => { if (typeof c.value === 'string') texts.push(c.value); }));
    expect(texts).toContain("'=Evil");
    expect(texts.some((v) => /^[=+\-@]/.test(v))).toBe(false);
    // Layout: title, blank, header, one row per record, blank, count line.
    expect(ws.getRow(3).getCell(1).value).toBe('Employee');
    expect(ws.actualRowCount - 3).toBe(await sqlCount(`date = DATE '2026-11-04'`));
  });

  it('a manager sees only their team, and cannot download the Excel file', async () => {
    const data = await att.analytics(viewer(P('mgr')), { from: '2026-11', to: '2026-11' });
    expect(data.scope).toBe('TEAM');
    expect(data.kpis.total.people).toBe(1);
    const daily = await att.daily(viewer(P('mgr')), { date: '2026-11-04' });
    expect(daily.rows.map((r) => r.personId)).toEqual([P('e1')]);
    expect(daily.canExport).toBe(false);
    await expect(att.dailyXlsx(viewer(P('mgr')), { date: '2026-11-04' })).rejects.toBeInstanceOf(ForbiddenException);
    const rq = await att.requests(viewer(P('mgr')), { state: 'p' });
    expect(rq.rows.map((r) => r.id)).toEqual(['rg-hr3-e1']);
  });

  it('Export sheet: every session of the day is in the file', async () => {
    const at = (from: string, to: string | null) => ({ userId: P('e1'), date: d('2026-11-02'), loginAt: ist('2026-11-02', from), startWorkAt: ist('2026-11-02', from), logoutAt: to ? ist('2026-11-02', to) : null });
    await prisma.workSession.createMany({ data: [at('14:00', '18:40'), at('09:30', '13:00')] as any });
    try {
      const out = await files.export(viewer(P('hr')), { dateRanges: '2026-11-02', data: 'attendance', format: 'json', people: P('e1') } as any);
      expect(JSON.parse(out.buffer.toString('utf8')).rows).toEqual([expect.objectContaining({ Sessions: 2, 'Session times': '09:30 AM–01:00 PM, 02:00 PM–06:40 PM' })]);
    } finally {
      await prisma.workSession.deleteMany({ where: { userId: P('e1') } });
    }
  });

  it('Export sheet: the days and people asked for, equal to the stored rows; a manager gets their team and no leave balances; nothing is written', async () => {
    const before = await rowCounts();
    const week = { dateRanges: '2026-11-02..2026-11-06', format: 'json' };
    const read = async (id: string, q: object) => JSON.parse((await files.export(viewer(P(id)), { ...week, ...q } as any)).buffer.toString('utf8')).rows as Array<Record<string, any>>;

    const all = await read('hr', { data: 'attendance' });
    expect(all).toHaveLength(await sqlCount(`date BETWEEN DATE '2026-11-02' AND DATE '2026-11-06'`));
    const one = await read('hr', { data: 'attendance', people: P('e1') });
    expect(one.map((r) => r.Shift)).toEqual(WEEK.map(() => '09:30–18:30'));
    expect(one.map((r) => [r.Date, r.Status, r['Punch In'], r['Punch Out']])).toEqual([
      ['2026-11-02', 'Present', '09:30 AM', '06:40 PM'],
      ['2026-11-03', 'Late', '09:50 AM', '06:50 PM'],
      ['2026-11-04', 'Absent', null, null],
      ['2026-11-05', 'Approved Leave', null, null],
      ['2026-11-06', 'LWP / Unpaid Leave', null, null],
    ]);
    expect(new Set((await read('hr', { data: 'attendance', departmentId: DB })).map((r) => r.Department))).toEqual(new Set(['HR3 Beta']));
    expect(await read('hr', { data: 'attendance', dateRanges: '2026-11-02;2026-11-05..2026-11-06', people: P('e1') })).toHaveLength(3);

    expect(await read('hr', { data: 'leave' })).toHaveLength(Object.keys(PEOPLE).length);
    expect(await read('hr', { data: 'leave', departmentId: DB })).toHaveLength(1);

    // Asking for someone outside the team never widens it.
    const team = await read('mgr', { data: 'attendance', people: `${P('e1')},${P('e2')}` });
    expect(new Set(team.map((r) => r['Employee Name']))).toEqual(new Set(['Person One']));
    expect((await files.people(viewer(P('mgr')))).people.map((x) => x.id)).toEqual([P('e1')]);
    await expect(read('mgr', { data: 'leave' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(read('e2', { data: 'attendance' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(await rowCounts()).toEqual(before);
  });

  it('analytics refuses a range longer than 12 months (owner cap, 7 Dec 2026); 12 months is fine', async () => {
    await expect(att.analytics(viewer(P('hr')), { from: '2025-11', to: '2026-11' })).rejects.toMatchObject({ status: 400 });
    const ok = await att.analytics(viewer(P('hr')), { from: '2025-12', to: '2026-11' });
    expect(ok.trend.buckets).toHaveLength(12);
  });

  it('an employee is refused, and the tab is not found when its switch is off', async () => {
    await expect(att.analytics(viewer(P('e2')))).rejects.toBeInstanceOf(ForbiddenException);
    await prisma.appSetting.update({ where: { key: 'feature_flags' }, data: { value: { 'analytics.hrManagement': true } } as any });
    await expect(att.analytics(viewer(P('hr')))).rejects.toBeInstanceOf(NotFoundException);
  });
});
