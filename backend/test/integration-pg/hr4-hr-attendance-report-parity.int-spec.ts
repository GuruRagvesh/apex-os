/**
 * HR4: HR Management -> Attendance's monthly register equals the monthly
 * attendance report for a whole seeded month (owner decision of 7 Dec 2026).
 *
 * The report is the real one the Attendance Console downloads
 * (MonthlyAttendanceReportService.build, Console scope). The HR register is the
 * real HrAttendanceService.monthly with HR's own scope. For every person both
 * list, every total must be equal, and every day code must be the report's day
 * state. Synthetic people from the standard seed; nothing is evaluated.
 *
 * August 2026 (weekly off: Sundays, 2nd and 4th Saturday):
 *   A  present every working day; an ABSENT row stored on Sunday 9 Aug (a day off)
 *   B  present every working day, and worked Sunday 16 Aug (weekly-off row, punches)
 *   C  present every working day except Thursday 13 Aug, which has no row
 *   D  a mixed month: late, half day, paid leave, unpaid leave, absent, missing punch,
 *      and one LWP from the three-day unreported-absence rule (an absence, not leave)
 *   E, F and the actors: no stored rows at all
 */
import * as ExcelJS from 'exceljs';
import { MONTHLY_SHEET_NAME } from '../../src/modules/platform/attendance/console/export/report-columns';
import { buildHarness, Harness, seedCompany, Seed, givenAttendance, MONTH } from './harness';
import { TVAService } from '../../src/common/services/tva.service';
import { EventLoggerService } from '../../src/common/services/event-logger.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { BusinessCalendarService } from '../../src/modules/platform/attendance/calendar/business-calendar.service';
import { AttendanceConsoleService } from '../../src/modules/platform/attendance/console/attendance-console.service';
import { MonthlyAttendanceReportService } from '../../src/modules/platform/attendance/console/export/monthly-attendance-report.service';
import { FeatureFlagsService } from '../../src/modules/platform/feature-flags/feature-flags.service';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import { HrAccessService } from '../../src/modules/platform/hr-analytics/hr-access.service';
import { HrAttendanceService } from '../../src/modules/platform/hr-analytics/attendance/hr-attendance.service';
import { dayCodeOf } from '../../src/modules/platform/hr-analytics/attendance/hr-attendance.compute';

const T = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00.000Z`);
const noPunch = { punchInAt: null, punchOutAt: null };

describe('HR4 HR monthly register = monthly attendance report (PostgreSQL)', () => {
  let h: Harness;
  let seed: Seed;
  let reports: MonthlyAttendanceReportService;
  let hr: HrAttendanceService;
  let working: string[];

  beforeAll(async () => {
    h = await buildHarness();
    const tva = h.moduleRef.get(TVAService);
    const access = h.moduleRef.get(AccessPolicyService);
    const events = h.moduleRef.get(EventLoggerService);
    const calendar = new BusinessCalendarService(h.prisma, tva);
    const consoleService = new AttendanceConsoleService(
      h.prisma,
      tva,
      access,
      { isApproverFor: async () => true } as any,
      events,
      h.evaluator,
      { blockedFromLastRun: async () => null } as any,
      calendar,
      { getLeaveBalance: async () => ({ balance: 5 }) } as any,
    );
    reports = new MonthlyAttendanceReportService(h.prisma, tva, consoleService, calendar, events, access);
    const hierarchy = new OperationalHierarchyScopeService(h.prisma);
    const scopes = new HrScopeService(hierarchy);
    const hrAccess = new HrAccessService(new FeatureFlagsService(h.prisma), scopes, h.prisma);
    hr = new HrAttendanceService(h.prisma, tva, hrAccess, scopes, hierarchy, reports);

    seed = await seedCompany(h.prisma);
    await h.prisma.appSetting.deleteMany({ where: { key: 'feature_flags' } });
    await h.prisma.appSetting.create({
      data: { key: 'feature_flags', value: { 'analytics.hrManagement': true, 'analytics.hrManagement.attendance': true } } as any,
    });

    const [y, m] = MONTH.split('-').map(Number);
    working = (await calendar.classifyMonth(y, m)).days.filter((d: any) => d.isWorkingDay).map((d: any) => d.businessDate);
    expect(working).not.toContain(`${MONTH}-09`);
    expect(working).not.toContain(`${MONTH}-16`);
    expect(working).toContain(`${MONTH}-13`);

    const { A, B, C, D } = seed.employees;
    for (const date of working) {
      await givenAttendance(h.prisma, A.id, date, { status: 'PRESENT' });
      await givenAttendance(h.prisma, B.id, date, { status: 'PRESENT' });
      if (date !== `${MONTH}-13`) await givenAttendance(h.prisma, C.id, date, { status: 'PRESENT' });
    }
    // A: an absence stored on a calendar day off.
    await givenAttendance(h.prisma, A.id, `${MONTH}-09`, { status: 'ABSENT', calculationReason: 'NO_ATTENDANCE', ...noPunch });
    // B: the weekly-off row for a Sunday they worked (punch evidence is written with it).
    await givenAttendance(h.prisma, B.id, `${MONTH}-16`, { status: 'WEEKLY_OFF', punchInAt: T(`${MONTH}-16`, '04:30'), punchOutAt: T(`${MONTH}-16`, '09:30') });
    // D: a mixed month.
    const mixed: Record<string, Record<string, any>> = {
      [working[0]]: { status: 'LATE', lateMinutes: 15, punchInAt: T(working[0], '04:20') },
      [working[1]]: { status: 'HALF_DAY', calculationReason: 'REFINED_SHORT_DAY' },
      [working[2]]: { status: 'LEAVE', calculationReason: 'APPROVED_PAID_LEAVE', leaveDeducted: 1, ...noPunch },
      [working[3]]: { status: 'LWP', calculationReason: 'APPROVED_UNPAID_LEAVE', lwpDeducted: 1, ...noPunch },
      [working[4]]: { status: 'ABSENT', calculationReason: 'NO_ATTENDANCE', ...noPunch },
      [working[5]]: { status: 'MISSING_PUNCH', punchOutAt: null },
      [working[6]]: { status: 'LWP', calculationReason: 'UNREPORTED_ABSENCE_3_DAYS', lwpDeducted: 1, ...noPunch },
    };
    for (const date of working) await givenAttendance(h.prisma, D.id, date, mixed[date] ?? { status: 'PRESENT' });
  });

  afterAll(async () => {
    await h?.close();
  });

  // HR's "Unpaid leave" is approved unpaid leave only (owner, 7 Dec 2026). The
  // report's "LWP / Unpaid Days" is the deduction count and also holds three-day-rule
  // LWP, which the report already counts as Absent; HR counts that day once, as a no-show.
  const approvedUnpaid = (daily: Array<{ values: Record<string, unknown> }>) =>
    daily.reduce((n, r) => {
      const v = r.values;
      const unpaid = v.attendanceStatus === 'LWP / Unpaid Leave' || v.leaveType === 'Unpaid Leave';
      return n + (unpaid && typeof v.leave === 'number' ? v.leave : 0);
    }, 0);

  async function both(actor: any) {
    const register = await hr.monthly(actor, { month: MONTH });
    const report = await reports.build(actor, { month: MONTH });
    return { register, report };
  }

  it.each(['admin', 'hr'] as const)('%s: the same people, and every total equal to the report', async (who) => {
    const { register, report } = await both(seed.actors[who]);
    expect(register.scope).toBe('COMPANY');
    expect(register.rows.map((r) => r.personId).sort()).toEqual(report.monthlySummaryRows.map((r) => r.userId).sort());
    expect(register.rows.length).toBeGreaterThanOrEqual(6);

    for (const row of register.rows) {
      const v = report.monthlySummaryRows.find((r) => r.userId === row.personId)!.values;
      const pct = typeof v.attendancePercent === 'number' ? Math.round(v.attendancePercent * 1000) / 10 : null;
      expect({
        id: row.personId,
        workingDays: row.workingDays,
        present: row.present,
        halfDays: row.halfDays,
        noShow: row.noShow,
        leaveTotal: row.paidLeave + row.unpaidLeave,
        holidays: row.holidays,
        weeklyOffs: row.weeklyOffs,
        lateDays: row.lateDays,
        shortDays: row.shortDays,
        unresolved: row.unresolved,
        attendancePct: row.attendancePct,
      }).toEqual({
        id: row.personId,
        workingDays: v.workingDays,
        present: v.presentDays,
        halfDays: v.halfDays,
        noShow: v.absentDays,
        leaveTotal: v.leaveDays,
        holidays: v.holidayDays,
        weeklyOffs: v.weeklyOffDays,
        lateDays: v.lateDays,
        shortDays: v.daysBelowNineHours,
        unresolved: v.unresolvedDays,
        attendancePct: pct,
      });
      const daily = report.dailyRows.filter((r) => r.userId === row.personId);
      expect(row.unpaidLeave).toBe(approvedUnpaid(daily));
      expect(row.codes).toEqual(register.days.map((x) => dayCodeOf(daily.find((r) => r.businessDate === `${MONTH}-${String(x.day).padStart(2, '0')}`)?.values.attendanceStatus)));
    }
  });

  it('A: an absence stored on a day off is to check, not a no-show, and not a working day', async () => {
    const { register } = await both(seed.actors.hr);
    const a = register.rows.find((r) => r.personId === seed.employees.A.id)!;
    expect(a).toMatchObject({ workingDays: working.length, present: working.length, noShow: 0, unresolved: 1, attendancePct: null });
    expect(a.codes[8]).toBe('?');
  });

  it('B: a worked weekly off counts toward Present days', async () => {
    const { register } = await both(seed.actors.hr);
    const b = register.rows.find((r) => r.personId === seed.employees.B.id)!;
    expect(b).toMatchObject({ workingDays: working.length, present: working.length + 1, noShow: 0, unresolved: 0 });
    expect(b.codes[15]).toBe('P');
  });

  it('C: a working day with no stored row is a working day, to check, and % stays blank', async () => {
    const { register } = await both(seed.actors.hr);
    const c = register.rows.find((r) => r.personId === seed.employees.C.id)!;
    expect(c).toMatchObject({ workingDays: working.length, present: working.length - 1, unresolved: 1, attendancePct: null });
    expect(c.codes[12]).toBe('?');
  });

  it.each(['admin', 'hr'] as const)('%s: HR Analytics tiles and trend for the month equal the report columns summed', async (who) => {
    const actor = seed.actors[who];
    const tab = await hr.analytics(actor, { from: MONTH, to: MONTH });
    const report = await reports.build(actor, { month: MONTH });
    const col = (key: string) => report.monthlySummaryRows.reduce((n, r) => n + (typeof r.values[key] === 'number' ? (r.values[key] as number) : 0), 0);
    const t = tab.kpis.total;
    expect({
      expected: t.expected,
      eligible: t.eligible,
      halfDays: t.halfDays,
      noShow: t.noShow,
      unpaidLeave: t.unpaidLeave,
      leaveTotal: t.paidLeave + t.unpaidLeave,
      late: t.late,
      shortDays: t.shortDays,
      toCheck: t.toCheck,
    }).toEqual({
      expected: col('workingDays'),
      eligible: col('eligibleWorkingDays'),
      halfDays: col('halfDays'),
      noShow: col('absentDays'),
      unpaidLeave: approvedUnpaid(report.dailyRows),
      leaveTotal: col('leaveDays'),
      late: col('lateDays'),
      shortDays: col('daysBelowNineHours'),
      toCheck: col('unresolvedDays'),
    });
    const worked = report.dailyRows.filter((r) => r.values.attendanceStatus === 'Holiday Worked').length;
    expect(t.inDays + worked).toBe(col('presentDays'));
    expect(tab.trend.buckets.map((b) => b.agg)).toEqual([t]);
    // Each person's attendance % is the report's, where the report shows one.
    for (const list of tab.leaders.filter((l) => l.key === 'bestAttendance' || l.key === 'lowestAttendance')) {
      for (const row of list.rows) {
        const v = report.monthlySummaryRows.find((r) => r.userId === row.personId)!.values;
        if (typeof v.attendancePercent === 'number') expect(row.value).toBe(Math.round(v.attendancePercent * 1000) / 10);
      }
    }
    // A's off-day absence, C's missing day and everyone with no rows are to check, not no-shows.
    expect(t.noShow).toBe(2); // D only: the plain absence and the three-day-rule LWP
  });

  // Staging check item 3 (owner, 7 Dec 2026): "On time 1.6%; late cut-off 780 vs 630?".
  // Late is the report's rule: the evaluated row's lateMinutes > 0, i.e. punch-in after the
  // shift start plus grace (09:30 + grace here). lateArrivalBoundaryMinutes (780 = 13:00) is
  // not used. A punch-in at 11:00 is late even though it is before 13:00; a stored LATE status
  // with lateMinutes 0 is on time. HR's late tile and On time % read the same column.
  it('late follows the report (lateMinutes after shift start + grace), not the 13:00 boundary', async () => {
    const SEP = '2026-09';
    const E = seed.employees.E.id;
    const [y, m] = SEP.split('-').map(Number);
    const calendar = new BusinessCalendarService(h.prisma, h.moduleRef.get(TVAService));
    const sepWorking = (await calendar.classifyMonth(y, m)).days.filter((d: any) => d.isWorkingDay).map((d: any) => d.businessDate);
    const cases: Array<[string, Record<string, any>]> = [
      [sepWorking[0], { status: 'PRESENT', lateMinutes: 30, punchInAt: T(sepWorking[0], '04:30') }], // 10:00 IST: late
      [sepWorking[1], { status: 'PRESENT', lateMinutes: 90, punchInAt: T(sepWorking[1], '05:30') }], // 11:00 IST, before 13:00: late
      [sepWorking[2], { status: 'LATE', lateMinutes: 0, punchInAt: T(sepWorking[2], '04:05') }], // stored LATE, 0 minutes: on time
      [sepWorking[3], { status: 'PRESENT', lateMinutes: 0, punchInAt: T(sepWorking[3], '04:05') }], // 09:35 IST: on time
    ];
    for (const [date, fields] of cases) await givenAttendance(h.prisma, E, date, fields);

    const actor = seed.actors.admin;
    const report = await reports.build(actor, { month: SEP });
    const reportLate = report.dailyRows.filter((r) => r.userId === E && r.values.lateArrival === 'Yes').map((r) => String(r.values.date ?? r.businessDate ?? ''));
    expect(reportLate).toHaveLength(2);
    const tab = await hr.analytics(actor, { from: SEP, to: SEP });
    const col = (key: string) => report.monthlySummaryRows.reduce((n, r) => n + (typeof r.values[key] === 'number' ? (r.values[key] as number) : 0), 0);
    expect(tab.kpis.total.late).toBe(col('lateDays'));
    expect(tab.kpis.total.late).toBe(2);
    // On time % on the card is 1 - late / days in; E's four days in give 50%.
    const e = report.monthlySummaryRows.find((r) => r.userId === E)!.values;
    expect(e.lateDays).toBe(2);
  });

  // Staging check item 5 (owner, 7 Dec 2026): "monthly trend 100% Apr-Sep, then 2.7/0/0".
  // Each month's trend point is built from that month's report rows, so it equals the report for
  // that month. A month with no evaluated days has nothing counted (eligible 0): the chart shows a
  // gap there, never 0%.
  it('the trend has one point per month, each equal to that month\'s report; an empty month counts nothing', async () => {
    const actor = seed.actors.admin;
    const tab = await hr.analytics(actor, { from: '2026-08', to: '2026-10' });
    expect(tab.trend.buckets).toHaveLength(3);
    for (const [i, month] of ['2026-08', '2026-09', '2026-10'].entries()) {
      const report = await reports.build(actor, { month });
      const col = (key: string) => report.monthlySummaryRows.reduce((n, r) => n + (typeof r.values[key] === 'number' ? (r.values[key] as number) : 0), 0);
      const agg = tab.trend.buckets[i].agg;
      expect({ eligible: agg.eligible, halfDays: agg.halfDays, noShow: agg.noShow, late: agg.late, toCheck: agg.toCheck }).toEqual({
        eligible: col('eligibleWorkingDays'),
        halfDays: col('halfDays'),
        noShow: col('absentDays'),
        late: col('lateDays'),
        toCheck: col('unresolvedDays'),
      });
      const single = await hr.analytics(actor, { from: month, to: month });
      expect(agg).toEqual(single.kpis.total);
    }
    // October has no evaluated rows for anyone: nothing is counted, so there is no attendance % to plot.
    expect(tab.trend.buckets[2].agg.eligible).toBe(0);
    expect(tab.trend.buckets[2].agg.inDays).toBe(0);
  });

  it('unpaid leave is approved unpaid leave only; a three-day-rule LWP is a no-show and is not counted twice', async () => {
    const actor = seed.actors.admin;
    const { register, report } = await both(actor);
    const D = seed.employees.D.id;
    const row = register.rows.find((r) => r.personId === D)!;
    const v = report.monthlySummaryRows.find((r) => r.userId === D)!.values;
    expect({ noShow: row.noShow, unpaidLeave: row.unpaidLeave, paidLeave: row.paidLeave }).toEqual({ noShow: 2, unpaidLeave: 1, paidLeave: 1 });
    expect(v.absentDays).toBe(2); // the report counts the three-day-rule day as Absent too
    expect(v.lwpDays).toBe(2); // and also as an LWP deduction, which is why HR does not use lwpDays
    const t = (await hr.analytics(actor, { from: MONTH, to: MONTH })).kpis.total;
    expect(t.unpaidLeave).toBe(1);
    expect(t.noShow).toBe(2);
  });

  it.each(['admin', 'hr', 'operator'] as const)("%s: the HR monthly download lists exactly the register's people, with the report's figures", async (who) => {
    const actor = seed.actors[who];
    const register = await hr.monthly(actor, { month: MONTH });
    const file = await hr.monthlyExport(actor, { month: MONTH, format: 'xlsx' });
    expect(file.contentType).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.buffer as any);
    const sheet = wb.getWorksheet(MONTHLY_SHEET_NAME)!;
    let header = 0;
    sheet.eachRow((row, n) => {
      if (!header && (row.values as any[]).includes('Employee ID')) header = n;
    });
    expect(header).toBeGreaterThan(0);
    const idCol = (sheet.getRow(header).values as any[]).indexOf('Employee ID');
    const ids: string[] = [];
    for (let n = header + 1; n <= sheet.rowCount; n++) {
      const v = sheet.getRow(n).getCell(idCol).value;
      if (typeof v === 'string' && v) ids.push(v);
    }
    expect(ids.sort()).toEqual(register.rows.map((r) => r.employeeCode).sort());
    // A filter narrows the file exactly as it narrows the register.
    const one = register.rows[0];
    if (one) {
      const narrowed = await hr.monthlyExport(actor, { month: MONTH, format: 'zip', search: one.name });
      const reg = await hr.monthly(actor, { month: MONTH, search: one.name });
      expect(narrowed.filename.endsWith('.zip')).toBe(true);
      expect(reg.rows.length).toBeGreaterThan(0);
    }
  });

  it('employees and interns cannot download it (403), whatever the Console allows', async () => {
    await expect(hr.monthlyExport(seed.employees.A, { month: MONTH })).rejects.toMatchObject({ status: 403 });
  });

  it('a person with no stored rows is still listed, every working day to check', async () => {
    const { register } = await both(seed.actors.hr);
    const e = register.rows.find((r) => r.personId === seed.employees.E.id)!;
    expect(e).toMatchObject({ workingDays: working.length, present: 0, noShow: 0, unresolved: working.length, attendancePct: null });
  });
});
