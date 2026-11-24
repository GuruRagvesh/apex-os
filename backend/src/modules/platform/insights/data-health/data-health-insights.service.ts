import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { addDays, financialYearPeriod } from '../insights-period';
import { CLOSED_MONTH_STATUSES } from '../attendance/attendance.definitions';
import type { DepartmentRef, InsightsEnvelope } from '../attendance/attendance-insights.types';
import { LONG_RUNNING_TIMER_HOURS, NO_DEPARTMENT_FILTER } from '../insights-shared.definitions';
import {
  OPEN_TICKET_STATUSES,
  PENDING_APPROVAL_STATUS,
  TIMER_OWNER_TYPE,
  hasReportingLine,
  managerTextUnmatched,
  missingDetails,
  normaliseText,
  ticketMissingFields,
} from './data-health.definitions';
import type { DataHealthDashboardData, MissingPerson } from './data-health-insights.types';
import { buildDataHealthDashboard, monthEndPoints } from './data-health-dashboard';
import { probationStatusOn } from '../shared/probation';
import { isSignInOffNoEndDate } from '../shared/sign-in-off';

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
const byDepartmentName = (a: DepartmentRef, b: DepartmentRef) =>
  (a.name ?? '￿').localeCompare(b.name ?? '￿', 'en', { sensitivity: 'base' });

/** Query of GET /insights/data-health/dashboard. Every field only narrows or picks a year. */
export interface DataHealthDashboardQuery {
  fy?: string;
  /** A department id, or NO_DEPARTMENT_FILTER for people with no department. */
  departmentId?: string;
  personId?: string;
}

type UserWhere = Record<string, unknown>;

/**
 * Dashboard 10 (Data health). Read-only: every method here only reads.
 *
 * Company view only (HR flag, admins). Per-person sources follow the scope
 * helper, so an admin's top-bar department narrows them; Months Not Closed
 * is company-wide and always shown whole.
 *
 * Nothing here calls another service's method that could write. Rows are
 * read straight from their tables.
 */
@Injectable()
export class DataHealthInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  // ── Night Blue dashboard ────────────────────────────────────────────────

  /**
   * GET /insights/data-health/dashboard: six KPIs, six charts, flags and the
   * filter choices for one company year. Company view only (HR and admins).
   * The Department and Person filters narrow the scope through
   * InsightsScopeService.narrow and never widen it; "No department" narrows
   * to people with no department.
   */
  async dashboard(viewer: any, query: DataHealthDashboardQuery = {}): Promise<InsightsEnvelope<DataHealthDashboardData>> {
    const base = await this.scopes.resolve(viewer);
    if (base.audience !== 'COMPANY') throw new ForbiddenException('This page is for HR and admins.');
    const noDepartment = query.departmentId === NO_DEPARTMENT_FILTER;
    const scope = this.scopes.narrow(base, { departmentId: noDepartment ? null : query.departmentId, personId: query.personId });
    const people: UserWhere = noDepartment ? { AND: [this.scopes.userFilter(scope), { departmentId: null }] } : this.scopes.userFilter(scope);
    const fy = financialYearPeriod(this.tva, query.fy);
    if (fy.from > fy.today) throw new BadRequestException('fy cannot be in the future');
    const processing = await this.availability.processing();
    const data = await this.buildDashboard(base, people, fy);
    return {
      processing,
      audience: { kind: 'COMPANY', departmentId: base.departmentId, currentReportsOnly: false },
      generatedAt: this.tva.now().toISOString(),
      data: {
        ...data,
        filters: {
          ...data.filters,
          departmentId: noDepartment ? NO_DEPARTMENT_FILTER : query.departmentId || null,
          personId: query.personId || null,
        },
      },
    };
  }

  private async buildDashboard(
    base: InsightsScope,
    people: UserWhere,
    fy: ReturnType<typeof financialYearPeriod>,
  ): Promise<DataHealthDashboardData> {
    const now = this.tva.now();
    const today = fy.today;
    const yearStart = this.tva.companyInstantAt(fy.from, '00:00') as Date;
    const untilEnd = this.tva.companyInstantAt(addDays(fy.soFar, 1), '00:00') as Date;
    // A ticket belongs to its assignee, or to its creator when it has none.
    const tickets = { OR: [{ assignedToId: { not: null }, assignedTo: people }, { assignedToId: null, createdBy: people }] };
    const ownerOf = (t: { assignedToId: string | null; createdById: string }) => t.assignedToId ?? t.createdById;
    // A cycle's date: review end, else review start, else created (as `at` below).
    const inYear = { gte: yearStart, lt: untilEnd };
    const cycleDatedInYear = [
      { reviewEndedAt: inYear },
      { reviewEndedAt: null, reviewStartedAt: inYear },
      { reviewEndedAt: null, reviewStartedAt: null, createdAt: inYear },
    ];

    const [open, withCycles, inReview, trendCycles, timers, missing, closes, options] = await Promise.all([
      this.prisma.ticket.findMany({
        where: { ...tickets, status: { in: [...OPEN_TICKET_STATUSES] as any } },
        select: {
          assignedToId: true, createdById: true, createdAt: true, departmentId: true, taskTypeId: true,
          estimatedMinutes: true, estimatedTime: true, _count: { select: { assignees: true } },
        },
      }),
      // Only tickets with a cycle dated in the year can have their latest one
      // dated there; the latest-cycle check itself stays in code (inYear).
      this.prisma.ticket.findMany({
        where: { ...tickets, reviewCycles: { some: { OR: cycleDatedInYear } } },
        select: {
          assignedToId: true, createdById: true,
          reviewCycles: { orderBy: { cycleNo: 'desc' }, take: 1, select: { assigneeId: true, reviewerId: true, reviewStartedAt: true, reviewEndedAt: true, createdAt: true } },
        },
      }),
      this.prisma.ticket.findMany({
        where: { ...tickets, status: PENDING_APPROVAL_STATUS as any },
        select: {
          assignedToId: true, createdById: true, reviewStartedAt: true, submittedAt: true,
          reviewCycles: { orderBy: { cycleNo: 'desc' }, take: 1, select: { decision: true, reviewStartedAt: true } },
        },
      }),
      this.prisma.reviewCycleLog.findMany({
        where: {
          ticket: tickets as any,
          reviewStartedAt: { not: null, lt: untilEnd },
          OR: [{ reviewEndedAt: null }, { reviewEndedAt: { gt: yearStart } }],
        },
        select: { reviewStartedAt: true, reviewEndedAt: true },
      }),
      // Running timers, plus closed ones this year long enough to have been
      // long-running at some month end (durationSeconds is the closed row's length).
      this.prisma.ticketTimeLog.findMany({
        where: {
          user: people as any,
          ownerType: TIMER_OWNER_TYPE,
          countsAsWork: true,
          startedAt: { lt: untilEnd },
          OR: [{ endedAt: null }, { endedAt: { gt: yearStart }, durationSeconds: { gt: LONG_RUNNING_TIMER_HOURS * 3600 } }],
        },
        select: { userId: true, startedAt: true, endedAt: true },
      }),
      this.missingPeople(people, today),
      this.prisma.attendanceMonthClose.findMany({ where: { month: { in: fy.months } }, select: { month: true, status: true } }),
      this.dashboardFilterOptions(base),
    ]);

    const openTickets = open.map((t) => ({
      personId: ownerOf(t),
      createdAt: t.createdAt,
      missing: ticketMissingFields({ ...t, assigneeCount: t._count.assignees }),
    }));
    const latestCycles = withCycles
      .filter((t) => t.reviewCycles.length > 0)
      .map((t) => {
        const c = t.reviewCycles[0];
        return {
          personId: ownerOf(t),
          ticketAssigneeId: t.assignedToId,
          assigneeId: c.assigneeId,
          reviewerId: c.reviewerId,
          at: (c.reviewEndedAt ?? c.reviewStartedAt ?? c.createdAt) as Date,
        };
      });
    const pendingReviews = inReview
      .filter((t) => t.reviewCycles.length === 0 || t.reviewCycles[0].decision == null)
      .map((t) => ({ personId: ownerOf(t), since: (t.reviewCycles[0]?.reviewStartedAt ?? t.reviewStartedAt ?? t.submittedAt) as Date | null }));

    // Months: only ended months can be "not closed" (H10).
    const thisMonth = today.slice(0, 7);
    const closeByMonth = new Map(closes.map((c) => [c.month, c.status as string]));
    const ended = fy.months.filter((m) => m < thisMonth);
    const notClosed = ended.filter((m) => !(CLOSED_MONTH_STATUSES as readonly string[]).includes(closeByMonth.get(m) ?? '')).length;

    const monthPoints = monthEndPoints(fy.months, fy.soFar, today, (day) => this.tva.companyInstantAt(day, '00:00') as Date);

    const personIds = new Set<string>([
      ...openTickets.map((t) => t.personId),
      ...latestCycles.map((c) => c.personId),
      ...pendingReviews.map((r) => r.personId),
      ...timers.map((t) => t.userId),
      ...missing.map((p) => p.userId),
    ]);
    const departments = await this.departmentsOf([...personIds]);

    const built = buildDataHealthDashboard({
      fy: { label: fy.label, from: fy.from, to: fy.to, until: fy.soFar, months: fy.months },
      now,
      dayOf: (at) => this.tva.companyBusinessDate(at),
      monthPoints,
      openTickets,
      latestCycles,
      pendingReviews,
      timers,
      reviewCycles: trendCycles.map((c) => ({ start: c.reviewStartedAt as Date, end: c.reviewEndedAt })),
      missingPeople: missing,
      monthsNotClosed: { value: notClosed, of: ended.length },
      departmentOf: (userId) => departments.get(userId) ?? { id: null, name: null },
    });
    return {
      ...built,
      filters: { fy: fy.label, years: [financialYearPeriod(this.tva).label, financialYearPeriod(this.tva).previous.label], departmentId: null, personId: null, ...options },
    };
  }

  /** Each person's current department; a person with none maps to { id: null, name: null }. */
  private async departmentsOf(userIds: string[]): Promise<Map<string, DepartmentRef>> {
    if (!userIds.length) return new Map();
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, department: { select: { id: true, name: true } } },
    });
    return new Map(users.map((u) => [u.id, { id: u.department?.id ?? null, name: u.department?.name ?? null }]));
  }

  /** Filter choices: active people in the reader's whole scope and their departments, "No department" (id null) included when someone has none. */
  private async dashboardFilterOptions(base: InsightsScope) {
    const users = (await this.prisma.user.findMany({
      where: { ...this.scopes.userFilter(base), isActive: true },
      select: { id: true, name: true, department: { select: { id: true, name: true } } },
    })) as Array<{ id: string; name: string; department: { id: string; name: string } | null }>;
    const departments = new Map<string, DepartmentRef>();
    for (const u of users) {
      const ref = u.department ? { id: u.department.id, name: u.department.name } : { id: null, name: null };
      departments.set(ref.id ?? '', ref);
    }
    return {
      departments: [...departments.values()].sort(byDepartmentName),
      people: users.map((u) => ({ id: u.id, name: u.name, departmentId: u.department?.id ?? null })).sort(byName),
    };
  }

  // ── People with missing details ─────────────────────────────────────────

  /**
   * People in scope missing at least one detail, A to Z: active people
   * missing a detail, plus people whose sign-in is off and whose employment
   * has no end date today (shared rule, ../shared/sign-in-off.ts), whom
   * People leaves out of its headcount.
   */
  private async missingPeople(people: UserWhere, today: string): Promise<MissingPerson[]> {
    const now = this.tva.now();
    const activeNow = { effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] };
    const [users, assignments, orgLines, everyone, signedOff] = await Promise.all([
      this.prisma.user.findMany({
        where: { ...people, isActive: true },
        select: {
          id: true,
          name: true,
          joiningDate: true,
          departmentId: true,
          teamLeadName: true,
          reportingManager: true,
          department: { select: { id: true, name: true } },
          employmentPeriods: { select: { startDate: true, endDate: true, probationStatus: true } },
          attendanceProfiles: {
            // In effect now, or starting later with no end: either is "set up".
            where: { OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] },
            select: { attendanceRequired: true, assignedShiftId: true, effectiveFrom: true },
          },
        },
      }),
      this.prisma.hierarchyAssignment.findMany({
        where: { ...activeNow, assigneeUser: { isActive: true } },
        select: { scope: true, role: true, subjectUserId: true, departmentId: true },
      }),
      this.prisma.organizationReportingLine.findMany({ where: { supervisor: { isActive: true } }, select: { subjectUserId: true } }),
      // Whom typed manager text may name: anyone non-system, any status. Read here, never sent.
      this.prisma.user.findMany({ where: { isSystemAccount: false }, select: { employeeId: true, email: true, name: true, isActive: true } }),
      // Sign-in off: same scope (top-bar department included), checked against the shared rule below.
      this.prisma.user.findMany({
        where: { ...people, isActive: false },
        select: {
          id: true,
          name: true,
          isActive: true,
          isSystemAccount: true,
          joiningDate: true,
          lastWorkingDate: true,
          department: { select: { id: true, name: true } },
          employmentPeriods: { select: { startDate: true, endDate: true } },
        },
      }),
    ]);

    const known = new Set<string>();
    const activeEmployeeIds = new Set<string>();
    for (const u of everyone) {
      for (const text of [u.employeeId, u.email, u.name]) {
        const n = normaliseText(text);
        if (n) known.add(n);
      }
      if (u.isActive && u.employeeId) activeEmployeeIds.add(u.employeeId.trim());
    }
    const orgSubjects = new Set(orgLines.map((l) => l.subjectUserId));

    const out: MissingPerson[] = [];
    for (const u of users as any[]) {
      const current = (u.attendanceProfiles as Array<{ attendanceRequired: boolean; assignedShiftId: string | null; effectiveFrom: Date }>)
        .filter((p) => p.effectiveFrom <= now)
        .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())[0];
      const missing = missingDetails({
        joiningDate: u.joiningDate,
        departmentId: u.departmentId,
        hasReportingLine: hasReportingLine(u, assignments as any, orgSubjects, activeEmployeeIds),
        managerTextUnmatched: managerTextUnmatched([u.teamLeadName, u.reportingManager], known),
        hasAttendanceSetup: u.attendanceProfiles.length > 0,
        requiredWithoutShift: current?.attendanceRequired === true && !current.assignedShiftId,
        probationRecorded: probationStatusOn(u.employmentPeriods, today) != null,
      });
      if (missing.length) {
        out.push({ userId: u.id, name: u.name, department: { id: u.department?.id ?? null, name: u.department?.name ?? null }, missing });
      }
    }
    for (const u of signedOff as any[]) {
      if (!isSignInOffNoEndDate(u, today)) continue;
      out.push({ userId: u.id, name: u.name, department: { id: u.department?.id ?? null, name: u.department?.name ?? null }, missing: ['SIGN_IN_OFF_NO_END'] });
    }
    return out.sort(byName);
  }
}
