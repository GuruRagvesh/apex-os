/**
 * I1R: the Insights Attendance tab counts a month exactly as the attendance
 * console and the monthly report do (owner decision, 24 Nov 2026: use the
 * console's rules for present, late, absent and leave).
 *
 * Each employee's month holds one kind of day where the two could disagree.
 * For each person, the tab's month figures must equal the report's register
 * row: Present (Present Days), Late (Late Punch-ins), Absent, On Leave, Half
 * days, To review + Not evaluated (Unresolved Days) and expected days (Working
 * Days). The same totals must hold for the whole company. Synthetic data only;
 * nothing is evaluated; the attendance processing setting is not read or written.
 */
import { buildHarness, Harness, seedCompany, Seed, givenAttendance, MONTH } from './harness';
import { TVAService } from '../../src/common/services/tva.service';
import { EventLoggerService } from '../../src/common/services/event-logger.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { BusinessCalendarService } from '../../src/modules/platform/attendance/calendar/business-calendar.service';
import { AttendanceConsoleService } from '../../src/modules/platform/attendance/console/attendance-console.service';
import { MonthlyAttendanceReportService } from '../../src/modules/platform/attendance/console/export/monthly-attendance-report.service';
import { InsightsAccessService } from '../../src/modules/platform/insights/insights-access.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { AttendanceInsightsService } from '../../src/modules/platform/insights/attendance/attendance-insights.service';

/** August 2026 working days (Mon–Fri, before the 15 Aug holiday). */
const T = (day: string, hhmm: string) => new Date(`${MONTH}-${day}T${hhmm}:00.000Z`);

describe('I1R insights Attendance tab = monthly report (PostgreSQL)', () => {
  let h: Harness;
  let seed: Seed;
  let reports: MonthlyAttendanceReportService;
  let insights: AttendanceInsightsService;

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
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(h.prisma));
    const processingOff = new InsightsAccessService({ mode: async () => ({ mode: 'DISABLED' }) } as any);
    const policies = { listVersions: (_kind: string, where: any) => h.prisma.shiftPolicy.findMany({ where }) };
    insights = new AttendanceInsightsService(h.prisma, tva, scopes, processingOff, calendar, { listAvailable: async () => [] } as any, policies as any);

    seed = await seedCompany(h.prisma);
    const A = seed.employees.A.id;
    const B = seed.employees.B.id;
    const noPunch = { punchInAt: null, punchOutAt: null };
    // Employee A: one of each kind of day.
    await givenAttendance(h.prisma, A, `${MONTH}-03`, { status: 'PRESENT', lateMinutes: 0 });
    await givenAttendance(h.prisma, A, `${MONTH}-04`, { status: 'PRESENT', lateMinutes: 0, ...noPunch }); // present with no punch-in time
    await givenAttendance(h.prisma, A, `${MONTH}-05`, { status: 'LATE', lateMinutes: 15, punchInAt: T('05', '04:20') });
    await givenAttendance(h.prisma, A, `${MONTH}-06`, { status: 'LATE_EXEMPTED', lateMinutes: 10, punchInAt: T('06', '04:15') });
    await givenAttendance(h.prisma, A, `${MONTH}-07`, { status: 'PRESENT', lateMinutes: 20, evaluationState: 'NEEDS_REVIEW', punchInAt: T('07', '04:25') }); // late, but under review
    await givenAttendance(h.prisma, A, `${MONTH}-10`, { status: 'HALF_DAY', lateMinutes: 0, calculationReason: 'REFINED_SHORT_DAY' });
    await givenAttendance(h.prisma, A, `${MONTH}-11`, { status: 'ABSENT', calculationReason: 'NO_ATTENDANCE', ...noPunch });
    await givenAttendance(h.prisma, A, `${MONTH}-12`, { status: 'MISSING_PUNCH', punchOutAt: null });
    await givenAttendance(h.prisma, A, `${MONTH}-13`, { status: 'LEAVE', calculationReason: 'APPROVED_PAID_LEAVE', leaveDeducted: 1, ...noPunch });
    await givenAttendance(h.prisma, A, `${MONTH}-14`, { status: 'LWP', calculationReason: 'UNREPORTED_ABSENCE', lwpDeducted: 1, ...noPunch }); // LWP that is an absence
    // Employee A, days off worked (the report counts them in Present Days, "holiday worked"):
    // Sunday 2 Aug with no stored record, only a work session that started; Sunday 9 Aug stored as WEEKLY_OFF with a punch-in.
    await h.prisma.workSession.create({ data: { userId: A, date: new Date(`${MONTH}-02T00:00:00.000Z`), loginAt: T('02', '03:55'), startWorkAt: T('02', '04:00'), logoutAt: T('02', '08:00'), status: 'LOGGED_OUT', totalWorkMinutes: 240 } as any });
    await givenAttendance(h.prisma, A, `${MONTH}-09`, { status: 'WEEKLY_OFF', calculationReason: 'WEEKLY_OFF' });
    // Employee B: leave of every kind.
    await givenAttendance(h.prisma, B, `${MONTH}-03`, { status: 'LWP', calculationReason: 'APPROVED_UNPAID_LEAVE', lwpDeducted: 1, ...noPunch });
    await givenAttendance(h.prisma, B, `${MONTH}-04`, { status: 'HALF_DAY', calculationReason: 'APPROVED_HALF_DAY_LEAVE', leaveDeducted: 0.5 });
    await givenAttendance(h.prisma, B, `${MONTH}-05`, { status: 'LEAVE', calculationReason: 'APPROVED_PAID_LEAVE', leaveDeducted: 1, evaluationState: 'NEEDS_REVIEW', ...noPunch }); // under review
    await givenAttendance(h.prisma, B, `${MONTH}-06`, { status: 'PRESENT', lateMinutes: 5 });
    // Employee B: a session on a day off (2nd Saturday, 8 Aug) that never started work: not a day worked.
    await h.prisma.workSession.create({ data: { userId: B, date: new Date(`${MONTH}-08T00:00:00.000Z`), loginAt: T('08', '04:00'), status: 'LOGGED_OUT' } as any });

    const C = seed.employees.C.id;
    const D = seed.employees.D.id;
    const E = seed.employees.E.id;
    const F = seed.employees.F.id;
    // Employee C: no attendance profile before 12 Aug. The report still expects those working days ("unresolved");
    // only a profile that says attendance is not required (or management exempt) removes a day.
    await h.prisma.employeeAttendanceProfile.updateMany({ where: { userId: C }, data: { effectiveFrom: new Date(`${MONTH}-12T00:00:00.000Z`) } });
    await givenAttendance(h.prisma, C, `${MONTH}-12`, { status: 'PRESENT', lateMinutes: 0 });
    // Employee D: management exempt. Days with no record are not expected; a stored day still counts.
    await h.prisma.employeeAttendanceProfile.updateMany({ where: { userId: D }, data: { category: 'MANAGEMENT_EXEMPT' as any } });
    await givenAttendance(h.prisma, D, `${MONTH}-03`, { status: 'PRESENT', lateMinutes: 0 });
    // Employee E: inactive, no record and no employment period in August: the report does not list them at all.
    await h.prisma.user.update({ where: { id: E }, data: { isActive: false } });
    // Employee F: joined 5 Aug. A record before joining is not counted; an absence stored on a
    // calendar day off (2nd Saturday, 8 Aug) is held for review, never charged.
    await h.prisma.user.update({ where: { id: F }, data: { joiningDate: new Date(`${MONTH}-05T00:00:00.000Z`) } });
    await givenAttendance(h.prisma, F, `${MONTH}-03`, { status: 'PRESENT', lateMinutes: 0 });
    await givenAttendance(h.prisma, F, `${MONTH}-08`, { status: 'ABSENT', calculationReason: 'NO_ATTENDANCE', ...noPunch });
  });

  afterAll(async () => {
    await h?.close();
  });

  /** The tab's month figures in the register's terms. */
  const tabFigures = (data: any) => ({
    present: data.kpis.present.value,
    late: data.kpis.late,
    absent: data.kpis.absent,
    leave: data.kpis.onLeave,
    halfDays: data.kpis.halfDays,
    unresolved: data.kpis.toReview + data.kpis.present.noResultDays,
  });
  const reportFigures = (row: any) => ({
    present: row.daysPresent,
    late: row.latePunchIns,
    absent: row.daysAbsent,
    leave: row.leaveDays,
    halfDays: row.halfDays,
    unresolved: row.unresolvedDays,
  });

  it.each(['A', 'B', 'C', 'D', 'F'])('employee %s: every month figure equals the report', async (letter) => {
    const userId = seed.employees[letter].id;
    const register = await reports.register(seed.actors.hr, { month: MONTH } as any);
    const row = register.employees.find((e: any) => e.userId === userId)!;
    const { data } = await insights.dashboard(seed.actors.admin, { period: 'month', month: MONTH, personId: userId } as any);
    expect(tabFigures(data)).toEqual(reportFigures(row));
    // Expected days are the report's working days, except: D's exempt days are working days the report does
    // not expect; F's absence stored on a day off is unresolved in the report but not one of its working days,
    // while the tab keeps every stored record it shows as "to review" among the expected days (documented).
    if (letter !== 'D') expect(data.kpis.present.of).toBe(row.workingDays + (letter === 'F' ? 1 : 0));
  });

  it('employee E (inactive, nothing recorded in the month) is on neither', async () => {
    const register = await reports.register(seed.actors.hr, { month: MONTH } as any);
    expect(register.employees.find((e: any) => e.userId === seed.employees.E.id)).toBeUndefined();
    const { data } = await insights.dashboard(seed.actors.admin, { period: 'month', month: MONTH, personId: seed.employees.E.id } as any);
    expect(data.kpis.present.of).toBeNull();
  });

  it('the whole company: every month figure equals the register\'s totals', async () => {
    const register = await reports.register(seed.actors.hr, { month: MONTH } as any);
    const total = (key: string) => register.employees.reduce((n: number, e: any) => n + Number(e[key] ?? 0), 0);
    const { data } = await insights.dashboard(seed.actors.admin, { period: 'month', month: MONTH } as any);
    expect(tabFigures(data)).toEqual({
      present: total('daysPresent'),
      late: total('latePunchIns'),
      absent: total('daysAbsent'),
      leave: total('leaveDays'),
      halfDays: total('halfDays'),
      unresolved: total('unresolvedDays'),
    });
  });

  it('the hand-worked answers for C, D and F', async () => {
    const month = (personId: string) => insights.dashboard(seed.actors.admin, { period: 'month', month: MONTH, personId } as any);
    const c = (await month(seed.employees.C.id)).data;
    // C: present on 12 Aug; every other working day is unresolved, those before the profile included.
    expect(c.kpis.present.value).toBe(1);
    expect(c.kpis.present.noResultDays).toBe(c.kpis.present.of! - 1);
    const d = (await month(seed.employees.D.id)).data;
    // D: exempt, so only the stored day is expected.
    expect(d.kpis.present).toMatchObject({ value: 1, of: 1, noResultDays: 0 });
    const f = (await month(seed.employees.F.id)).data;
    // F: 3 Aug (before joining) is not counted; 8 Aug's stored absence on a day off is to review, not absent.
    expect(f.kpis.present.value).toBe(0);
    expect(f.kpis.absent).toBe(0);
    expect(f.kpis.toReview).toBe(1);
  });

  it('the hand-worked answer for employee A (console rules)', async () => {
    const { data } = await insights.dashboard(seed.actors.admin, { period: 'month', month: MONTH, personId: seed.employees.A.id } as any);
    // Present: 03, 04 (no punch-in needed), 05, 06, plus the days off worked on 02 and 09.
    // Not 07 (under review), not 10 (half day), not 12 (missing punch).
    expect(data.kpis.present.value).toBe(6);
    expect(data.kpis.present.workedOff).toBe(2);
    // The attendance percentage stays measured against working days only (as in the report): 4 of the expected days.
    expect(data.kpis.present.percent).toBe(Math.round((4 * 1000) / data.kpis.present.of!) / 10);
    // Late: 05 and 06 (exempted still arrived late). Not 07 (under review).
    expect(data.kpis.late).toBe(2);
    // Absent: 11, and 14 (LWP that is not approved leave).
    expect(data.kpis.absent).toBe(2);
    // Leave: 13.
    expect(data.kpis.onLeave).toBe(1);
  });
});
