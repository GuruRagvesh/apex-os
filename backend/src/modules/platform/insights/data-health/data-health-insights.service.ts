import { BadRequestException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { BusinessCalendarService } from '../../attendance/calendar/business-calendar.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { addDays, businessDateOf, dateOnly, financialYearPeriod } from '../insights-period';
import {
  CLOSED_MONTH_STATUSES,
  FORGOT_PUNCH_OUT_FLAG,
  NEEDS_REVIEW_STATE,
  OPEN_FIX_REQUEST_STATUSES,
} from '../attendance/attendance.definitions';
import type { DepartmentRef, InsightsEnvelope, MonthState } from '../attendance/attendance-insights.types';
import { LONG_RUNNING_TIMER_HOURS } from '../insights-shared.definitions';
import {
  LAST_UPLOADS,
  NO_DEPARTMENT_FILTER,
  OPEN_SETUP_ISSUE_STATUSES,
  OPEN_TICKET_STATUSES,
  PENDING_APPROVAL_STATUS,
  TIMER_OWNER_TYPE,
  PENDING_LEAVE_STATUS,
  LEAVE_REVIEW_NOT_FINISHED_WHERE,
  PENDING_LEGAL_HOLD_STATUS,
  PENDING_PROPOSAL_STATUS,
  PENDING_PUNCH_ALERT_STATUS,
  PENDING_TRANSFER_STATUS,
  UPLOAD_WINDOW_DAYS,
  ageBucket,
  assetBatchRows,
  attendanceBatchHadErrors,
  attendanceBatchRows,
  attendanceBatchState,
  fixFirst,
  hasReportingLine,
  managerTextUnmatched,
  missingDetails,
  normaliseText,
  ticketMissingFields,
  type AgeBucket,
  type MissingKey,
  type ProblemKey,
} from './data-health.definitions';
import type { DataHealthDashboardData, DataHealthData, MissingPerson, UploadRow } from './data-health-insights.types';
import { buildDataHealthDashboard } from './data-health-dashboard';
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

type RequiredPerson = {
  id: string;
  joiningDate: Date | null;
  lastWorkingDate: Date | null;
  attendanceProfiles: Array<{ attendanceRequired: boolean; effectiveFrom: Date; effectiveTo: Date | null }>;
};

const NOT_OFFICIAL_NOTE = 'Attendance processing is not switched on, so attendance days are not counted yet.';
const NO_CALENDAR_NOTE = 'The company calendar could not be worked out for every month this year, so days with no result cannot be counted.';
const TREND_NOTE =
  'Not tracked yet. When a fixed problem comes back, the system clears its old fix date, so how many were open in past weeks cannot be worked out.';

/**
 * Dashboard 10 (Data health). Read-only: every method here only reads.
 *
 * Company view only (HR flag, admins). Per-person sources follow the scope
 * helper, so an admin's top-bar department narrows them; company-level
 * sources (policy problems, uploads, month close, record keeping rule
 * changes, setup problems tied to no person) are always shown whole.
 *
 * Nothing here calls another service's method that could write. Rows are
 * read straight from their tables; the company calendar comes from
 * BusinessCalendarService.classifyMonth (a plain read, the same call
 * dashboard 01 makes).
 */
@Injectable()
export class DataHealthInsightsService {
  private readonly logger = new Logger(DataHealthInsightsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly availability: InsightsAvailabilityService,
    private readonly calendar: BusinessCalendarService,
  ) {}

  async overview(viewer: any): Promise<InsightsEnvelope<DataHealthData>> {
    const scope = await this.scopes.resolve(viewer);
    if (scope.audience !== 'COMPANY') throw new ForbiddenException('This page is for HR and admins.');
    const processing = await this.availability.processing();
    return {
      processing,
      audience: { kind: 'COMPANY', departmentId: scope.departmentId, currentReportsOnly: false },
      generatedAt: this.tva.now().toISOString(),
      // Not gated on processing: most sources here are not attendance. Only
      // "attendance days to check" needs official day records and is null otherwise.
      data: await this.build(scope, processing.official),
    };
  }

  private async build(scope: Extract<InsightsScope, { audience: 'COMPANY' }>, official: boolean): Promise<DataHealthData> {
    const today = this.tva.companyToday();
    const fy = financialYearPeriod(this.tva);
    const windowStart = this.tva.companyInstantAt(addDays(today, -(UPLOAD_WINDOW_DAYS - 1)), '00:00') as Date;

    const [people, requests, setup, uploads, closes, days] = await Promise.all([
      this.missingPeople(this.scopes.userFilter(scope), today),
      this.openRequests(scope),
      this.openSetupIssues(scope),
      this.uploads(windowStart),
      this.prisma.attendanceMonthClose.findMany({ where: { month: { in: fy.months } }, select: { month: true, status: true } }),
      official ? this.attendanceDays(scope, fy.from, today, fy.months) : Promise.resolve(null),
    ]);

    // Months: the current month cannot be closed yet, so only ended months count.
    const thisMonth = today.slice(0, 7);
    const closeByMonth = new Map(closes.map((c) => [c.month, c.status as string]));
    const isClosed = (m: string) => (CLOSED_MONTH_STATUSES as readonly string[]).includes(closeByMonth.get(m) ?? '');
    const ended = fy.months.filter((m) => m < thisMonth);
    const monthsOpen = ended.filter((m) => !isClosed(m)).length;

    const missingCount = (key: MissingKey) => people.filter((p) => p.missing.includes(key)).length;
    const counts: Partial<Record<ProblemKey, number | null>> = {
      JOINING_DATE: missingCount('JOINING_DATE'),
      DEPARTMENT: missingCount('DEPARTMENT'),
      REPORTING_LINE: missingCount('REPORTING_LINE'),
      MANAGER_NOT_FOUND: missingCount('MANAGER_NOT_FOUND'),
      SHIFT: missingCount('SHIFT'),
      ATTENDANCE_SETUP: missingCount('ATTENDANCE_SETUP'),
      SIGN_IN_OFF_NO_END: missingCount('SIGN_IN_OFF_NO_END'),
      FIX_REQUESTS: requests.fix.length,
      LEAVE_REQUESTS: requests.leave.length,
      LEAVE_REVIEW_NOT_FINISHED: requests.leaveReviewNotFinished.length,
      TRANSFERS: requests.transfers.length,
      LEGAL_HOLDS: requests.legalHolds.length,
      SETTLEMENT_CHANGES: requests.settlements.length,
      RECORD_RULES: requests.recordRules.length,
      PUNCH_ALERTS: requests.punchAlerts.length,
      UPLOAD_ERRORS: uploads.withErrors,
      MONTHS_OPEN: monthsOpen,
      PEOPLE_SETUP: setup.people.length,
      POLICY_SETUP: setup.policies.length,
    };
    if (official) {
      counts.FORGOT_PUNCH_OUT = days?.forgotPunchOut ?? null;
      counts.OTHER_DAYS_TO_CHECK = days?.otherToCheck ?? null;
      counts.DAYS_NO_RESULT = days?.noResult ?? null;
    }

    const requestDates = [
      ...requests.fix, ...requests.leave, ...requests.leaveReviewNotFinished, ...requests.transfers, ...requests.legalHolds, ...requests.settlements, ...requests.recordRules,
    ];
    const waitingDates = [...requestDates, ...requests.punchAlerts, ...setup.people, ...setup.policies];
    const buckets: Record<AgeBucket, number> = { today: 0, oneToThree: 0, fourToSeven: 0, overAWeek: 0 };
    let undated = 0;
    for (const at of waitingDates) {
      if (!at) { undated += 1; continue; }
      buckets[ageBucket(this.tva.companyBusinessDate(at), today)] += 1;
    }

    let daysToCheck: number | null = null;
    let daysToCheckNote: string | null = NOT_OFFICIAL_NOTE;
    if (official && days) {
      daysToCheck = days.noResult == null ? null : days.needsReview + days.noResult;
      daysToCheckNote = days.noResult == null ? NO_CALENDAR_NOTE : null;
    }

    return {
      today,
      fy: fy.label,
      fyFrom: fy.from,
      fyTo: fy.to,
      numbers: {
        peopleMissing: people.length,
        daysToCheck,
        requestsWaiting: requestDates.length,
        uploadErrors: uploads.withErrors,
        monthsOpen: { value: monthsOpen, of: ended.length },
        setupProblems: setup.people.length + setup.policies.length,
      },
      daysToCheckNote,
      fixFirst: fixFirst(counts),
      waiting: { buckets, undated },
      people,
      trend: null,
      trendNote: TREND_NOTE,
      months: fy.months.map((month) => ({
        month,
        state: (`${month}-01` <= today ? closeByMonth.get(month) ?? 'OPEN' : 'NOT_REACHED') as MonthState,
      })),
      uploads: uploads.last,
    };
  }

  // ── Night Blue dashboard ────────────────────────────────────────────────

  /**
   * GET /insights/data-health/dashboard: six KPIs, six charts, flags and the
   * filter choices for one company year. Company view only, like overview().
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

    const [open, withCycles, inReview, trendCycles, timers, missing, closes, options] = await Promise.all([
      this.prisma.ticket.findMany({
        where: { ...tickets, status: { in: [...OPEN_TICKET_STATUSES] as any } },
        select: {
          assignedToId: true, createdById: true, createdAt: true, departmentId: true, taskTypeId: true,
          estimatedMinutes: true, estimatedTime: true, _count: { select: { assignees: true } },
        },
      }),
      this.prisma.ticket.findMany({
        where: { ...tickets, reviewCycles: { some: {} } },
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

    const monthPoints = fy.months.map((month, i) => {
      if (`${month}-01` > fy.soFar) return { month, at: null };
      if (month === thisMonth) return { month, at: 'current' as const };
      const next = fy.months[i + 1] ?? `${Number(month.slice(0, 4)) + 1}-01`;
      return { month, at: this.tva.companyInstantAt(`${next}-01`, '00:00') as Date };
    });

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

  // ── Requests waiting for a decision (the review queue's sources) ────────

  /** Each open request's raised-on instant, per source. */
  private async openRequests(scope: InsightsScope) {
    const rowWhere = this.scopes.rowUserFilter(scope);
    const [inScope, fix, leave, leaveReviewNotFinished, transfers, punchAlerts, legalHolds, settlements, recordRules] = await Promise.all([
      this.prisma.user.findMany({ where: this.scopes.userFilter(scope), select: { id: true } }),
      this.prisma.attendanceRegularization.findMany({
        where: { ...rowWhere, status: { in: [...OPEN_FIX_REQUEST_STATUSES] as any } },
        select: { createdAt: true },
      }),
      this.prisma.leaveRequest.findMany({ where: { ...rowWhere, status: PENDING_LEAVE_STATUS as any }, select: { createdAt: true } }),
      // Approved, but the review step was never finished: waiting since it was approved.
      this.prisma.leaveRequest.findMany({
        where: { ...rowWhere, ...(LEAVE_REVIEW_NOT_FINISHED_WHERE as any) },
        select: { createdAt: true, approvedAt: true },
      }),
      this.prisma.departmentTransfer.findMany({ where: { ...rowWhere, status: PENDING_TRANSFER_STATUS as any }, select: { createdAt: true } }),
      this.prisma.punchEvidenceReview.findMany({
        where: { status: PENDING_PUNCH_ALERT_STATUS as any, evidence: rowWhere as any },
        select: { createdAt: true },
      }),
      this.prisma.userLegalHold.findMany({ where: { status: PENDING_LEGAL_HOLD_STATUS as any }, select: { userId: true, requestedAt: true } }),
      this.prisma.fnfAdjustmentRequest.findMany({ where: { status: PENDING_PROPOSAL_STATUS as any }, select: { subjectUserId: true, requestedAt: true } }),
      // A record keeping rule is company-wide, about nobody: never narrowed by department.
      this.prisma.retentionRuleProposal.findMany({ where: { status: PENDING_PROPOSAL_STATUS as any }, select: { proposedAt: true } }),
    ]);
    const ids = new Set(inScope.map((u) => u.id));
    return {
      fix: fix.map((r) => r.createdAt as Date | null),
      leave: leave.map((r) => r.createdAt as Date | null),
      leaveReviewNotFinished: leaveReviewNotFinished.map((r) => (r.approvedAt ?? r.createdAt) as Date | null),
      transfers: transfers.map((r) => r.createdAt as Date | null),
      punchAlerts: punchAlerts.map((r) => r.createdAt as Date | null),
      legalHolds: legalHolds.filter((r) => ids.has(r.userId)).map((r) => r.requestedAt as Date | null),
      settlements: settlements.filter((r) => ids.has(r.subjectUserId)).map((r) => r.requestedAt as Date | null),
      recordRules: recordRules.map((r) => r.proposedAt as Date | null),
    };
  }

  // ── Setup problems ──────────────────────────────────────────────────────

  private async openSetupIssues(scope: InsightsScope) {
    const open = { status: { in: [...OPEN_SETUP_ISSUE_STATUSES] as any } };
    const [people, policies] = await Promise.all([
      this.prisma.userSetupIssue.findMany({
        // Issues tied to no person are company-wide and always shown.
        where: { ...open, OR: [{ userId: null }, { user: this.scopes.userFilter(scope) as any }] },
        select: { firstDetectedAt: true },
      }),
      this.prisma.policyHealthIssue.findMany({ where: open, select: { detectedAt: true } }),
    ]);
    return {
      people: people.map((r) => r.firstDetectedAt as Date | null),
      policies: policies.map((r) => r.detectedAt as Date | null),
    };
  }

  // ── Uploads ─────────────────────────────────────────────────────────────

  private async uploads(windowStart: Date) {
    const batchSelect = { id: true, status: true, uploadedAt: true, totalRows: true, invalidRows: true, conflictRows: true, failedRows: true } as const;
    const [recentAttendance, assetErrors, lastAttendance, lastAssets] = await Promise.all([
      this.prisma.attendanceImportBatch.findMany({ where: { uploadedAt: { gte: windowStart } }, select: batchSelect }),
      this.prisma.assetImportBatch.count({ where: { createdAt: { gte: windowStart }, errorCount: { gt: 0 } } }),
      this.prisma.attendanceImportBatch.findMany({ orderBy: { uploadedAt: 'desc' }, take: LAST_UPLOADS, select: batchSelect }),
      this.prisma.assetImportBatch.findMany({ orderBy: { createdAt: 'desc' }, take: LAST_UPLOADS, select: { id: true, createdAt: true, sheets: true, errorCount: true } }),
    ]);
    const rows: UploadRow[] = [
      ...lastAttendance.map((b) => {
        const r = attendanceBatchRows(b as any);
        return { id: b.id, kind: 'ATTENDANCE' as const, at: b.uploadedAt.toISOString(), rowsOk: r.ok, rowsWithErrors: r.errors, state: attendanceBatchState(b as any) };
      }),
      ...lastAssets.map((b) => {
        const read = assetBatchRows(b.sheets);
        return {
          id: b.id,
          kind: 'ASSET' as const,
          at: b.createdAt.toISOString(),
          rowsOk: read == null ? null : Math.max(0, read - b.errorCount),
          rowsWithErrors: b.errorCount,
          state: b.errorCount > 0 ? ('ERRORS' as const) : ('WORKED' as const),
        };
      }),
    ];
    return {
      withErrors: recentAttendance.filter((b) => attendanceBatchHadErrors(b as any)).length + assetErrors,
      last: rows.sort((a, b) => b.at.localeCompare(a.at)).slice(0, LAST_UPLOADS),
    };
  }

  // ── Attendance days to check ────────────────────────────────────────────

  /**
   * Days this year waiting for review (split into forgot-to-punch-out and the
   * rest), and past working days with no stored result for someone whose
   * attendance applied. Same "no result" rule as dashboard 01
   * (attendance-insights.service.ts noResultDays / requiredPeople / applies),
   * repeated here so 01 stays untouched.
   */
  private async attendanceDays(scope: InsightsScope, from: string, today: string, months: string[]) {
    const rows = await this.prisma.dailyAttendance.findMany({
      where: { ...this.scopes.rowUserFilter(scope), date: { gte: dateOnly(from), lte: dateOnly(today) } },
      select: { userId: true, date: true, evaluationState: true, exceptionFlags: true },
    });
    const review = rows.filter((r) => r.evaluationState === NEEDS_REVIEW_STATE);
    const forgotPunchOut = review.filter((r) => (r.exceptionFlags ?? []).includes(FORGOT_PUNCH_OUT_FLAG)).length;

    let noResult: number | null = 0;
    const working: string[] = [];
    for (const month of months.filter((m) => `${m}-01` <= today)) {
      const days = await this.workingDays(month);
      if (!days) { noResult = null; break; }
      working.push(...days);
    }
    if (noResult != null) {
      const dates = working.filter((d) => d >= from && d < today);
      if (dates.length) {
        const seen = new Set(rows.map((r) => `${r.userId}|${businessDateOf(r.date)}`));
        const people = await this.requiredPeople(scope, dates[0], dates[dates.length - 1]);
        for (const person of people) {
          noResult += dates.filter((date) => this.applies(person, date) && !seen.has(`${person.id}|${date}`)).length;
        }
      }
    }
    return { needsReview: review.length, forgotPunchOut, otherToCheck: review.length - forgotPunchOut, noResult };
  }

  private async workingDays(month: string): Promise<string[] | null> {
    try {
      const [year, m] = month.split('-').map(Number);
      const result = await this.calendar.classifyMonth(year, m);
      const ok = (s: string) => s === 'ASSIGNED' || s === 'COMPANY_DEFAULT';
      if (!ok(result.sources.holidayCalendar) || !ok(result.sources.weeklyOffPolicy)) return null;
      return result.days.filter((d) => d.isWorkingDay).map((d) => d.businessDate);
    } catch (error: any) {
      this.logger.warn(`calendar unavailable for ${month}: ${error?.message ?? error}`);
      return null;
    }
  }

  private async requiredPeople(scope: InsightsScope, from: string, to: string): Promise<RequiredPerson[]> {
    const start = this.tva.companyInstantAt(from, '00:00') as Date;
    const end = this.tva.companyInstantAt(addDays(to, 1), '00:00') as Date;
    const overlaps = { effectiveFrom: { lt: end }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: start } }] };
    return (await this.prisma.user.findMany({
      where: { ...this.scopes.userFilter(scope), attendanceProfiles: { some: { attendanceRequired: true, ...overlaps } } },
      select: {
        id: true,
        joiningDate: true,
        lastWorkingDate: true,
        attendanceProfiles: { where: overlaps, select: { attendanceRequired: true, effectiveFrom: true, effectiveTo: true } },
      },
    })) as RequiredPerson[];
  }

  private applies(person: RequiredPerson, date: string): boolean {
    if (person.joiningDate && this.tva.companyBusinessDate(person.joiningDate) > date) return false;
    if (person.lastWorkingDate && this.tva.companyBusinessDate(person.lastWorkingDate) < date) return false;
    const noon = this.tva.companyInstantAt(date, '12:00') as Date;
    const profile = person.attendanceProfiles
      .filter((p) => p.effectiveFrom <= noon && (p.effectiveTo == null || p.effectiveTo > noon))
      .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())[0];
    return profile?.attendanceRequired === true;
  }
}
