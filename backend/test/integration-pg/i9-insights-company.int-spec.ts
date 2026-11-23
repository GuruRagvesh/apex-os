/**
 * Insights dashboard 09 (Company today) against real PostgreSQL.
 *
 * Company today counts nothing itself: it reads the answers of dashboards
 * 01, 02, 04, 05, 06 and 10 through their real services. Every expected
 * number below is still worked out by hand from the rows seeded here, and each
 * is also checked to be the very number the source dashboard gives. Names and
 * ids are synthetic.
 *
 * "Now" is Thursday 2026-11-19 11:30 IST (06:00Z). Reporting week: Mon 16 to
 * Sun 22 Nov. Tickets' 14 days: 6 to 19 Nov. Financial year 2026-2027.
 *
 * Stand-ins (the same ones the source dashboards' own tests use): processing
 * mode = OFFICIAL (and SHADOW in one test), the `insights` switches (every
 * dashboard on, unless a test says otherwise; the real availability service
 * reads them), the company
 * calendar = Monday to Friday, leave length = Monday-to-Friday days, comp off
 * none, shift and leave policy versions read plainly. Everything else is real.
 *
 * People (department; employment):
 *   ADM  admin, A          since 2025-04-01. No reporting line.
 *   HR   HR flag, A        since 2025-04-01. Line -> ADM.
 *   E1   employee, A       since 2025-04-01. Line -> ADM.
 *   E2   employee, A       since 2025-04-01. Line -> ADM.
 *   EB   employee, B       since 2025-04-01. No reporting line.
 *   NEW  employee, B       joined 5 Nov 2026. Line -> ADM.
 *   GONE employee, A       2025-04-01 to 10 Nov 2026, sign-in off.
 *   SYS  system account    <- never counted anywhere
 * Every active person has an attendance setup (attendance not required, so no
 * shift is needed and no "no result" days arise).
 *
 * Day records:
 *   17 Nov  E1 PRESENT 09:00-18:00; E2 ABSENT waiting for review
 *   18 Nov  E1, E2, ADM PRESENT; EB ABSENT (settled)
 *   19 Nov  E1 in 09:00; E2 in 10:05 late 25; ADM in 09:00; EB LEAVE (approved paid);
 *           NEW ABSENT (settled); SYS ABSENT
 * Leave requests:
 *   LA EB  19 Nov full day APPROVED       -> on leave today 1
 *   LB E2  19 Nov half day APPROVED       -> on leave today 0.5
 *   LP E1  26 Nov PENDING, raised 10 Nov  -> waiting 9 days
 * Fix request: E2 for 17 Nov, PENDING, raised 18 Nov -> waiting 1 day
 * Tickets:
 *   T1 E1 (A) IN_PROGRESS due 18 Nov 09:00, created 10 Nov   -> overdue
 *   T2 nobody, dept B, OPEN due 18 Nov 12:00, created 18 Nov -> overdue
 *   T3 EB (B) IN_PROGRESS due 20 Nov, created 16 Nov         -> not overdue
 *   T4 E2 (A) blocked, due 17 Nov, created 3 Nov             -> paused, not overdue
 *   F1 E2 (A) DONE 17 Nov, created 12 Nov
 *   TS SYS overdue                                            <- never counted
 * Projects:
 *   P1 A ACTIVE end 10 Nov (passed) -> behind; member E1
 *   P2 B ACTIVE end 15 Dec          -> on track
 *   P3 A ON_HOLD; P4 B ACTIVE starts 1 Dec (not started yet)
 *
 * Whole company (admin):
 *   1. in today      = E1, E2, ADM = 3 of 5 (expected E1 E2 ADM EB NEW)
 *   2. on leave      = EB 1 + E2 half 0.5 = 1.5 (dashboard 02; approved leave covering today)
 *   3. overdue       = T1, T2 = 2
 *   4. behind        = P1 = 1 (running P1 P2 = 2, on track P2 = 1; on hold 1, not started 1)
 *   5. joined / left = NEW (5 Nov) = 1 / GONE (10 Nov) = 1
 *   6. waiting       = LP + fix = 2
 *   today states: in 2 (E1 ADM), in late 1 (E2), leave 1 (EB), not in 1 (NEW), to check 0, expected 5
 *   usual day (01 month): past days 17 and 18; in (1 + 3) / 2 = 2, expected (2 + 4) / 2 = 3 -> 2 of 3
 *   departments (A to Z):
 *     I9 Alpha: in 3 of 3; leave 0.5 (E2); overdue 1 (T1); missing details 1 (ADM: no line)
 *     I9 Beta:  in 0 of 2; leave 1 (EB);   overdue 1 (T2); missing details 1 (EB: no line)
 *   waiting buckets: today 0, 1-3 days 1 (fix), 4-7 days 0, over a week 1 (LP); no date 0
 *   ticket weeks: week of 2 Nov only partly in the 14 days -> left out;
 *     9-15 Nov: new T1 F1 = 2, finished 0; 16-22 Nov so far: new T3 T2 = 2, finished F1 = 1
 *   trust: people with missing details 2 (ADM, EB); attendance days to check 1 (E2 17 Nov)
 */
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { AttendanceInsightsService } from '../../src/modules/platform/insights/attendance/attendance-insights.service';
import { LeaveInsightsService } from '../../src/modules/platform/insights/leave/leave-insights.service';
import { TicketsInsightsService } from '../../src/modules/platform/insights/tickets/tickets-insights.service';
import { ProjectsInsightsService } from '../../src/modules/platform/insights/projects/projects-insights.service';
import { PeopleInsightsService } from '../../src/modules/platform/insights/people/people-insights.service';
import { DataHealthInsightsService } from '../../src/modules/platform/insights/data-health/data-health-insights.service';
import { CompanyInsightsService } from '../../src/modules/platform/insights/company/company-insights.service';
import { NOT_OFFICIAL_NOTE, SWITCHED_OFF_NOTE } from '../../src/modules/platform/insights/company/company.definitions';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const DA = 'd-i9-a';
const DB = 'd-i9-b';
const ADM = 'u-i9-adm';
const HR = 'u-i9-hr';
const E1 = 'u-i9-e1';
const E2 = 'u-i9-e2';
const EB = 'u-i9-eb';
const NEW = 'u-i9-new';
const GONE = 'u-i9-gone';
const SYS = 'u-i9-sys';

const ROLE_OF: Record<string, string> = {
  [ADM]: 'ADMIN', [HR]: 'EMPLOYEE', [E1]: 'EMPLOYEE', [E2]: 'EMPLOYEE', [EB]: 'EMPLOYEE', [NEW]: 'EMPLOYEE', [GONE]: 'EMPLOYEE', [SYS]: 'EMPLOYEE',
};
const DEPT_OF: Record<string, string> = { [ADM]: DA, [HR]: DA, [E1]: DA, [E2]: DA, [EB]: DB, [NEW]: DB, [GONE]: DA, [SYS]: DA };
/** Distinctive synthetic names: none may appear anywhere in the response. */
const NAME_OF: Record<string, string> = {
  [ADM]: 'Zebedee Quillfeather', [HR]: 'Ottoline Brackenbury', [E1]: 'Asha Kowalczyk', [E2]: 'Bina Okonkwo',
  [EB]: 'Chetan Lindqvist', [NEW]: 'Dev Halvorsen', [GONE]: 'Esha Marchetti', [SYS]: 'Sysbot Ninefold',
};
const viewer = (id: string, extra: Record<string, unknown> = {}) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], isHR: id === HR, ...extra });

const ist = (date: string, hhmm = '00:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const d = (date: string) => new Date(`${date}T00:00:00.000Z`);

function weekdaysOf(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out: string[] = [];
  for (let i = 1; i <= last; i += 1) {
    const date = `${month}-${String(i).padStart(2, '0')}`;
    const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(date);
  }
  return out;
}

const calendar = {
  classifyMonth: async (year: number, month: number) => {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    const working = new Set(weekdaysOf(key));
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return {
      month: key,
      workingDays: working.size,
      sources: { holidayCalendar: 'COMPANY_DEFAULT', weeklyOffPolicy: 'COMPANY_DEFAULT' },
      days: Array.from({ length: last }, (_, i) => {
        const businessDate = `${key}-${String(i + 1).padStart(2, '0')}`;
        return { businessDate, isWorkingDay: working.has(businessDate), reason: 'WORKING', holidayName: null };
      }),
    };
  },
};

function day(userId: string, date: string, data: Record<string, unknown>) {
  return {
    userId,
    date: d(date),
    status: 'PRESENT',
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

function leave(id: string, userId: string, date: string, data: Record<string, unknown> = {}) {
  return {
    id, userId, type: 'ANNUAL', startDate: ist(date), endDate: ist(date), reason: 'synthetic',
    status: 'APPROVED', approvalStage: 'COMPLETE', submissionMode: 'STANDARD', createdAt: ist('2026-11-01', '09:00'), ...data,
  };
}

let seq = 0;
function ticket(id: string, owner: string | null, data: Record<string, unknown>) {
  seq += 1;
  return {
    id, ticketId: `I9-${String(seq).padStart(3, '0')}-${id}`, title: `Synthetic ticket ${id}`, category: 'OPERATIONS',
    createdById: ADM, assignedToId: owner, departmentId: owner ? DEPT_OF[owner] : DB, ...data,
  };
}

const ALL_ON = { company: true, attendance: true, leave: true, tickets: true, projects: true, people: true, dataHealth: true };

function build(prisma: PrismaService, mode: 'OFFICIAL' | 'SHADOW', switches: Record<string, boolean> = ALL_ON) {
  const tva = new TVAService({ get: () => undefined } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
  const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
  // The real availability service, reading an `insights` setting the test controls.
  const settings = { get: async (key: string) => (key === 'insights' ? switches : undefined) };
  const availability = new InsightsAvailabilityService(settings as any, { mode: async () => ({ mode }) } as any);
  const leaveBalance = {
    getLeaveBalance: async () => { throw new Error('must not be called'); },
    getDurationForRequest: async (start: Date, end: Date, isHalfDay: boolean) => {
      if (isHalfDay) return 0.5;
      let n = 0;
      for (let x = tva.companyBusinessDate(start); x <= tva.companyBusinessDate(end); ) {
        const wd = new Date(`${x}T12:00:00Z`).getUTCDay();
        if (wd !== 0 && wd !== 6) n += 1;
        const next = new Date(`${x}T12:00:00Z`);
        next.setUTCDate(next.getUTCDate() + 1);
        x = next.toISOString().slice(0, 10);
      }
      return n;
    },
  };
  const leavePolicies = { listVersions: (_kind: string, where: any) => prisma.leavePolicy.findMany({ where }) };
  const shiftPolicies = { listVersions: (_kind: string, where: any) => prisma.shiftPolicy.findMany({ where }) };
  const leave = new LeaveInsightsService(prisma, tva, scopes, availability, leaveBalance as any, leavePolicies as any);
  const attendance = new AttendanceInsightsService(
    prisma, tva, scopes, availability, calendar as any, { listAvailable: async () => [] } as any, shiftPolicies as any, leave,
  );
  const tickets = new TicketsInsightsService(prisma, tva, scopes, availability, new TicketTimingService(prisma, tva));
  const projects = new ProjectsInsightsService(prisma, tva, scopes, availability, new TicketTimingService(prisma, tva), new AccessPolicyService(prisma));
  const people = new PeopleInsightsService(prisma, tva, scopes, availability);
  const dataHealth = new DataHealthInsightsService(prisma, tva, scopes, availability, calendar as any);
  const company = new CompanyInsightsService(tva, scopes, availability, attendance, leave, tickets, projects, people, dataHealth, prisma);
  return { company, attendance, leave, tickets, projects, people, dataHealth };
}

describe('I9 insights company today (PostgreSQL)', () => {
  let prisma: PrismaService;
  let s: ReturnType<typeof build>;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    s = build(prisma, 'OFFICIAL');

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        punch_evidence_reviews, attendance_punch_evidence, attendance_regularizations, daily_attendance,
        attendance_month_closes, leave_evidence, comp_off_credits, leave_requests, department_transfers,
        user_legal_holds, retention_rule_proposals, user_setup_issues, policy_health_issues,
        attendance_import_batches, asset_import_batches,
        review_cycle_logs, ticket_time_logs, ticket_history, tickets, task_types,
        project_stages, project_members, project_team_assignments, projects, manager_dept_access,
        fnf_adjustment_requests, fnf_settlements, exit_clearance_items, exit_cases, employment_periods,
        hierarchy_assignments, employee_attendance_profiles, shift_policies, attendance_policies, leave_policies,
        organization_reporting_lines, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I9 Alpha' }, { id: DB, name: 'I9 Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i9-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({
        data: {
          id,
          roleId: roleIds[ROLE_OF[id]],
          name: NAME_OF[id],
          departmentId: DEPT_OF[id],
          email: `${id}@integration.invalid`,
          password: 'x',
          isHR: id === HR,
          isActive: id !== GONE,
          isSystemAccount: id === SYS,
          joiningDate: id === NEW ? ist('2026-11-05') : ist('2025-04-01'),
          lastWorkingDate: id === GONE ? ist('2026-11-10') : null,
        } as any,
      });
      await prisma.employmentPeriod.create({
        data: {
          id: `ep-${id}`,
          userId: id,
          startDate: d(id === NEW ? '2026-11-05' : '2025-04-01'),
          endDate: id === GONE ? d('2026-11-10') : null,
          startReason: 'NEW_HIRE',
          endReason: id === GONE ? 'RESIGNATION' : null,
          probationStatus: 'CONFIRMED',
        } as any,
      });
    }
    await prisma.organizationReportingLine.createMany({
      data: [HR, E1, E2, NEW].map((subjectUserId) => ({ id: `orl-${subjectUserId}`, subjectUserId, supervisorId: ADM, departmentId: DEPT_OF[subjectUserId] })) as any,
    });
    await prisma.employeeAttendanceProfile.createMany({
      data: [ADM, HR, E1, E2, EB, NEW].map((userId) => ({ userId, category: 'REGULAR_EMPLOYEE', attendanceRequired: false, effectiveFrom: ist('2026-01-01') })) as any,
    });

    await prisma.dailyAttendance.createMany({
      data: [
        day(E1, '2026-11-17', { punchInAt: ist('2026-11-17', '09:00'), punchOutAt: ist('2026-11-17', '18:00'), workedMinutes: 480, calculationReason: 'REFINED_FULL_DAY' }),
        day(E2, '2026-11-17', { status: 'ABSENT', evaluationState: 'NEEDS_REVIEW', calculationReason: 'NO_EVIDENCE_ON_WORKING_DAY' }),
        day(E1, '2026-11-18', { punchInAt: ist('2026-11-18', '09:00'), punchOutAt: ist('2026-11-18', '18:00'), workedMinutes: 480, calculationReason: 'REFINED_FULL_DAY' }),
        day(E2, '2026-11-18', { punchInAt: ist('2026-11-18', '09:00'), punchOutAt: ist('2026-11-18', '18:00'), workedMinutes: 480, calculationReason: 'REFINED_FULL_DAY' }),
        day(ADM, '2026-11-18', { punchInAt: ist('2026-11-18', '09:00'), punchOutAt: ist('2026-11-18', '18:00'), workedMinutes: 480, calculationReason: 'REFINED_FULL_DAY' }),
        day(EB, '2026-11-18', { status: 'ABSENT', calculationReason: 'NO_EVIDENCE_ON_WORKING_DAY' }),
        day(E1, '2026-11-19', { punchInAt: ist('2026-11-19', '09:00'), workedMinutes: 120, calculationReason: 'WORKDAY_IN_PROGRESS' }),
        day(E2, '2026-11-19', { punchInAt: ist('2026-11-19', '10:05'), lateMinutes: 25, workedMinutes: 60, calculationReason: 'WORKDAY_IN_PROGRESS' }),
        day(ADM, '2026-11-19', { punchInAt: ist('2026-11-19', '09:00'), workedMinutes: 140, calculationReason: 'WORKDAY_IN_PROGRESS', evaluatedAt: ist('2026-11-19', '11:21') }),
        day(EB, '2026-11-19', { status: 'LEAVE', leaveDeducted: 1, calculationReason: 'APPROVED_PAID_LEAVE' }),
        day(NEW, '2026-11-19', { status: 'ABSENT', calculationReason: 'NO_EVIDENCE_ON_WORKING_DAY' }),
        day(SYS, '2026-11-19', { status: 'ABSENT', calculationReason: 'NO_EVIDENCE_ON_WORKING_DAY' }),
      ] as any,
    });
    await prisma.leaveRequest.createMany({
      data: [
        leave('LA', EB, '2026-11-19'),
        leave('LB', E2, '2026-11-19', { isHalfDay: true }),
        leave('LP', E1, '2026-11-26', { status: 'PENDING', approvalStage: 'MANAGER_REVIEW', createdAt: ist('2026-11-10', '09:00') }),
      ] as any,
    });
    await prisma.attendanceRegularization.create({
      data: { userId: E2, date: d('2026-11-17'), requestType: 'LATE_CORRECTION', reason: 'synthetic', status: 'PENDING', createdAt: ist('2026-11-18', '09:00') } as any,
    });

    const done = (at: Date) => ({ status: 'DONE', actualCompletedAt: at, closedAt: at, resolvedAt: at });
    await prisma.ticket.createMany({
      data: [
        ticket('T1', E1, { status: 'IN_PROGRESS', actualStartAt: ist('2026-11-16'), executionDueAt: ist('2026-11-18', '09:00'), createdAt: ist('2026-11-10', '10:00') }),
        ticket('T2', null, { status: 'OPEN', dueDate: ist('2026-11-18', '12:00'), createdAt: ist('2026-11-18', '10:00') }),
        ticket('T3', EB, { status: 'IN_PROGRESS', actualStartAt: ist('2026-11-16'), executionDueAt: ist('2026-11-20', '12:00'), createdAt: ist('2026-11-16', '10:00') }),
        ticket('T4', E2, { status: 'IN_PROGRESS', isBlocked: true, blockedAt: ist('2026-11-16'), actualStartAt: ist('2026-11-03'), executionDueAt: ist('2026-11-17'), createdAt: ist('2026-11-03', '10:00') }),
        ticket('F1', E2, { ...done(ist('2026-11-17', '10:00')), createdAt: ist('2026-11-12', '10:00') }),
        ticket('TS', SYS, { status: 'IN_PROGRESS', actualStartAt: ist('2026-11-16'), executionDueAt: ist('2026-11-17'), createdAt: ist('2026-11-01', '10:00') }),
      ] as any,
    });
    await prisma.project.createMany({
      data: [
        { id: 'P1', projectId: 'I9-P1', name: 'Synthetic One', departmentId: DA, status: 'ACTIVE', endDate: d('2026-11-10') },
        { id: 'P2', projectId: 'I9-P2', name: 'Synthetic Two', departmentId: DB, status: 'ACTIVE', endDate: d('2026-12-15') },
        { id: 'P3', projectId: 'I9-P3', name: 'Synthetic Three', departmentId: DA, status: 'ON_HOLD', endDate: d('2026-11-01') },
        { id: 'P4', projectId: 'I9-P4', name: 'Synthetic Four', departmentId: DB, status: 'ACTIVE', startDate: d('2026-12-01'), endDate: d('2026-12-20') },
      ] as any,
    });
    await prisma.projectMember.createMany({ data: [{ projectId: 'P1', userId: E1, role: 'MEMBER' }, { projectId: 'P2', userId: EB, role: 'OWNER' }] as any });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('the six numbers, each the same as its source dashboard', async () => {
    const { data } = await s.company.overview(viewer(ADM));
    expect(data!.numbers).toEqual({
      inToday: { value: 3, of: 5 },
      onLeaveToday: 1.5,
      ticketsOverdue: 2,
      projectsBehind: 1,
      joinedThisMonth: 1,
      leftThisMonth: 1,
      waitingForDecision: 2,
    });
    expect(Object.values(data!.sources).every((v) => v === 'OK')).toBe(true);

    // The very numbers the source dashboards give the same admin.
    const v = viewer(ADM);
    expect(data!.numbers.inToday).toEqual((await s.attendance.today(v)).data!.numbers.in);
    expect(data!.numbers.onLeaveToday).toBe((await s.leave.overview(v)).data!.numbers.onLeaveToday);
    expect(data!.numbers.ticketsOverdue).toBe((await s.tickets.overview(v)).data!.numbers.overdue);
    expect(data!.numbers.projectsBehind).toBe((await s.projects.overview(v)).data!.numbers.behind);
    const people = (await s.people.overview(v)).data!.numbers;
    expect([data!.numbers.joinedThisMonth, data!.numbers.leftThisMonth]).toEqual([people.joinedThisMonth, people.leftThisMonth]);
    expect(data!.numbers.waitingForDecision).toBe((await s.dataHealth.overview(v)).data!.numbers.requestsWaiting);
  });

  it('the visuals', async () => {
    const { data } = await s.company.overview(viewer(ADM));
    expect(data!.todayStates).toEqual({ in: 2, inLate: 1, leave: 1, notIn: 1, toCheck: 0, expected: 5 });
    expect(data!.usualDay).toEqual({ value: 2, of: 3 });
    expect(data!.departments).toEqual([
      { id: DA, name: 'I9 Alpha', inToday: 3, expectedToday: 3, onLeave: 0.5, overdueTickets: 1, missingDetails: 1 },
      { id: DB, name: 'I9 Beta', inToday: 0, expectedToday: 2, onLeave: 1, overdueTickets: 1, missingDetails: 1 },
    ]);
    expect(data!.waiting).toEqual({ buckets: { today: 0, oneToThree: 1, fourToSeven: 0, overAWeek: 1 }, undated: 0 });
    expect(data!.ticketWeeks).toEqual([
      { from: '2026-11-09', to: '2026-11-15', created: 2, finished: 0, soFar: false },
      { from: '2026-11-16', to: '2026-11-22', created: 2, finished: 1, soFar: true },
    ]);
    expect(data!.projects).toEqual({ running: 2, onTrack: 1, behind: 1, onHold: 1, notStartedYet: 1 });
    expect(data!.trust).toEqual({ peopleMissing: 2, daysToCheck: 1, daysToCheckNote: null });
    expect(data!.attendanceNote).toBeNull();
    expect(data!.today).toBe('2026-11-19');
    expect(data!.asOf).toBe(NOW.toISOString());
  });

  it('never sends a person name or id, though every source holds them', async () => {
    const text = JSON.stringify(await s.company.overview(viewer(ADM)));
    for (const name of Object.values(NAME_OF)) expect(text).not.toContain(name);
    for (const id of Object.keys(NAME_OF).filter((x) => x !== ADM)) expect(text).not.toContain(id);
  });

  it('top-bar department: each number is what its source gives for the same narrowed view', async () => {
    const v = viewer(ADM, { viewDepartmentId: DB });
    const res = await s.company.overview(v);
    expect(res.audience).toEqual({ kind: 'COMPANY', departmentId: DB, currentReportsOnly: false });
    // Department B's people plus the admin: EB on leave, NEW not in, ADM in -> 1 of 3.
    expect(res.data!.numbers.inToday).toEqual({ value: 1, of: 3 });
    expect(res.data!.numbers.inToday).toEqual((await s.attendance.today(v)).data!.numbers.in);
    expect(res.data!.numbers.onLeaveToday).toBe((await s.leave.overview(v)).data!.numbers.onLeaveToday);
    expect(res.data!.numbers.ticketsOverdue).toBe((await s.tickets.overview(v)).data!.numbers.overdue);
    expect(res.data!.numbers.projectsBehind).toBe((await s.projects.overview(v)).data!.numbers.behind);
    expect(res.data!.numbers.waitingForDecision).toBe((await s.dataHealth.overview(v)).data!.numbers.requestsWaiting);
  });

  it('attendance not official: attendance numbers are null with one sentence; the rest still shown', async () => {
    const shadow = build(prisma, 'SHADOW');
    const { data } = await shadow.company.overview(viewer(ADM));
    expect(data!.sources.attendance).toBe('PROCESSING_OFF');
    expect(data!.attendanceNote).toBe(NOT_OFFICIAL_NOTE);
    expect(data!.numbers.inToday).toEqual({ value: null, of: null });
    expect(data!.todayStates).toBeNull();
    expect(data!.usualDay).toBeNull();
    expect(data!.trust!.daysToCheck).toBeNull();
    expect(data!.numbers.onLeaveToday).toBe(1.5);
    expect(data!.numbers.ticketsOverdue).toBe(2);
    expect(data!.numbers.projectsBehind).toBe(1);
    expect(data!.numbers.waitingForDecision).toBe(2);
    expect(data!.departments!.map((r) => [r.inToday, r.expectedToday])).toEqual([[null, null], [null, null]]);
  });

  const spyAll = (x: ReturnType<typeof build>) => ({
    attendance: [jest.spyOn(x.attendance, 'today'), jest.spyOn(x.attendance, 'month')],
    leave: [jest.spyOn(x.leave, 'overview')],
    tickets: [jest.spyOn(x.tickets, 'overview')],
    projects: [jest.spyOn(x.projects, 'overview')],
    people: [jest.spyOn(x.people, 'overview')],
    dataHealth: [jest.spyOn(x.dataHealth, 'overview')],
  });

  it('only the company switch on: all six numbers null, "Not switched on yet", no source read', async () => {
    const off = build(prisma, 'OFFICIAL', { company: true });
    const spies = spyAll(off);
    const res = await off.company.overview(viewer(ADM));
    const data = res.data!;
    expect(data.numbers).toEqual({
      inToday: { value: null, of: null },
      onLeaveToday: null,
      ticketsOverdue: null,
      projectsBehind: null,
      joinedThisMonth: null,
      leftThisMonth: null,
      waitingForDecision: null,
    });
    expect(Object.values(data.sources).every((v) => v === 'SWITCHED_OFF')).toBe(true);
    expect(Object.values(data.sourceNotes).every((v) => v === SWITCHED_OFF_NOTE)).toBe(true);
    for (const spy of Object.values(spies).flat()) expect(spy).not.toHaveBeenCalled();
    expect([data.todayStates, data.usualDay, data.departments, data.waiting, data.ticketWeeks, data.projects, data.trust, data.asOf]).toEqual(
      [null, null, null, null, null, null, null, null],
    );
    // None of the seeded data is in the response: no department name either.
    expect(JSON.stringify(res)).not.toContain('I9 ');
  });

  it('company + attendance on: only "3 of 5 people are in today" and the attendance parts', async () => {
    const on = build(prisma, 'OFFICIAL', { company: true, attendance: true });
    const spies = spyAll(on);
    const { data } = await on.company.overview(viewer(ADM));
    expect(data!.numbers).toEqual({
      inToday: { value: 3, of: 5 },
      onLeaveToday: null,
      ticketsOverdue: null,
      projectsBehind: null,
      joinedThisMonth: null,
      leftThisMonth: null,
      waitingForDecision: null,
    });
    expect(data!.todayStates).toEqual({ in: 2, inLate: 1, leave: 1, notIn: 1, toCheck: 0, expected: 5 });
    expect(data!.usualDay).toEqual({ value: 2, of: 3 });
    // Attendance column only (Alpha 3 of 3, Beta 0 of 2); every other column null.
    expect(data!.departments).toEqual([
      { id: DA, name: 'I9 Alpha', inToday: 3, expectedToday: 3, onLeave: null, overdueTickets: null, missingDetails: null },
      { id: DB, name: 'I9 Beta', inToday: 0, expectedToday: 2, onLeave: null, overdueTickets: null, missingDetails: null },
    ]);
    expect([data!.waiting, data!.ticketWeeks, data!.projects, data!.trust]).toEqual([null, null, null, null]);
    expect(data!.sourceNotes.leave).toBe(SWITCHED_OFF_NOTE);
    expect(data!.sourceNotes.attendance).toBeNull();
    for (const spy of spies.attendance) expect(spy).toHaveBeenCalledTimes(1);
    for (const spy of [...spies.leave, ...spies.tickets, ...spies.projects, ...spies.people, ...spies.dataHealth]) expect(spy).not.toHaveBeenCalled();
  });

  it('company + tickets on: only the overdue number (2), the ticket weeks and the overdue column', async () => {
    const on = build(prisma, 'OFFICIAL', { company: true, tickets: true });
    const spies = spyAll(on);
    const { data } = await on.company.overview(viewer(ADM));
    expect(data!.numbers).toEqual({
      inToday: { value: null, of: null },
      onLeaveToday: null,
      ticketsOverdue: 2,
      projectsBehind: null,
      joinedThisMonth: null,
      leftThisMonth: null,
      waitingForDecision: null,
    });
    expect(data!.ticketWeeks).toEqual([
      { from: '2026-11-09', to: '2026-11-15', created: 2, finished: 0, soFar: false },
      { from: '2026-11-16', to: '2026-11-22', created: 2, finished: 1, soFar: true },
    ]);
    // T1 in Alpha, T2 in Beta; only departments with an overdue ticket appear.
    expect(data!.departments).toEqual([
      { id: DA, name: 'I9 Alpha', inToday: null, expectedToday: null, onLeave: null, overdueTickets: 1, missingDetails: null },
      { id: DB, name: 'I9 Beta', inToday: null, expectedToday: null, onLeave: null, overdueTickets: 1, missingDetails: null },
    ]);
    expect([data!.todayStates, data!.usualDay, data!.waiting, data!.projects, data!.trust]).toEqual([null, null, null, null, null]);
    expect(spies.tickets[0]).toHaveBeenCalledTimes(1);
    for (const spy of [...spies.attendance, ...spies.leave, ...spies.projects, ...spies.people, ...spies.dataHealth]) expect(spy).not.toHaveBeenCalled();
  });

  it('admins only: HR and employees are refused', async () => {
    await expect(s.company.overview(viewer(HR))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(s.company.overview(viewer(E1))).rejects.toBeInstanceOf(ForbiddenException);
  });
});
