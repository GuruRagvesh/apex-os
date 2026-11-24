/**
 * I1R: the Insights Attendance tab counts a month exactly as the attendance
 * console and the monthly report do (owner decision, 24 Nov 2026: use the
 * console's rules for present, late, absent and leave).
 *
 * One employee's month holds every kind of stored day where the two could
 * disagree. For each person, the tab's month KPIs (Present, Late, Absent, On
 * Leave) must equal the report's register row (Present Days, Late Punch-ins,
 * Absent Days, Leave Days). Synthetic data only; nothing is evaluated; the
 * attendance processing setting is not read or written.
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
    // Employee B: leave of every kind.
    await givenAttendance(h.prisma, B, `${MONTH}-03`, { status: 'LWP', calculationReason: 'APPROVED_UNPAID_LEAVE', lwpDeducted: 1, ...noPunch });
    await givenAttendance(h.prisma, B, `${MONTH}-04`, { status: 'HALF_DAY', calculationReason: 'APPROVED_HALF_DAY_LEAVE', leaveDeducted: 0.5 });
    await givenAttendance(h.prisma, B, `${MONTH}-05`, { status: 'LEAVE', calculationReason: 'APPROVED_PAID_LEAVE', leaveDeducted: 1, evaluationState: 'NEEDS_REVIEW', ...noPunch }); // under review
    await givenAttendance(h.prisma, B, `${MONTH}-06`, { status: 'PRESENT', lateMinutes: 5 });
  });

  afterAll(async () => {
    await h?.close();
  });

  it.each(['A', 'B'])('employee %s: Present, Late, Absent and Leave equal the report', async (letter) => {
    const userId = seed.employees[letter].id;
    const register = await reports.register(seed.actors.hr, { month: MONTH } as any);
    const row = register.employees.find((e: any) => e.userId === userId)!;
    const { data } = await insights.dashboard(seed.actors.admin, { period: 'month', month: MONTH, personId: userId } as any);
    expect({ present: data.kpis.present.value, late: data.kpis.late, absent: data.kpis.absent, leave: data.kpis.onLeave }).toEqual({
      present: row.daysPresent,
      late: row.latePunchIns,
      absent: row.daysAbsent,
      leave: row.leaveDays,
    });
  });

  it('the hand-worked answer for employee A (console rules)', async () => {
    const { data } = await insights.dashboard(seed.actors.admin, { period: 'month', month: MONTH, personId: seed.employees.A.id } as any);
    // Present: 03, 04 (no punch-in needed), 05, 06. Not 07 (under review), not 10 (half day), not 12 (missing punch).
    expect(data.kpis.present.value).toBe(4);
    // Late: 05 and 06 (exempted still arrived late). Not 07 (under review).
    expect(data.kpis.late).toBe(2);
    // Absent: 11, and 14 (LWP that is not approved leave).
    expect(data.kpis.absent).toBe(2);
    // Leave: 13.
    expect(data.kpis.onLeave).toBe(1);
  });
});
