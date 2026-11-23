import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { LeaveBalanceService } from '../../../operations/leave/leave-balance.service';
import { PolicyVersionService } from '../../attendance/policy/policy-version.service';
import { GOVERNING_POLICY_STATUSES, resolveContinuousPolicy } from '../../attendance/policy/policy-continuity';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import {
  addDays,
  assertBusinessDate,
  businessDateOf,
  dateOnly,
  financialYearPeriod,
  monthPeriod,
  reportingWeek,
  type FinancialYearPeriod,
} from '../insights-period';
import { classifyDay, type DayFacts } from '../attendance/attendance-day';
import type { Audience, DepartmentRef, InsightsEnvelope } from '../attendance/attendance-insights.types';
import {
  PAID_POOL_TYPES,
  dayCover,
  daysBetweenDates,
  isApproved,
  isApprovedAtReviewStep,
  isPending,
  APPROVED_WHERE,
  NO_DEPARTMENT_FILTER,
  approvalHours,
  leaveKind,
  overlaps,
  owesProof,
  waitingFor,
  type LeaveRow,
  type WaitingFor,
} from './leave.definitions';
import type { BalanceRow, DayLeave, LeaveDashboardData, LeaveData, LeavePeriodKind, WaitingLine } from './leave-insights.types';
import { buildLeaveDashboard, groupByDepartment, type LeaveDashboardInput } from './leave-dashboard';

/** Query of GET /insights/leave/dashboard. Every field only narrows or picks a period. */
export interface LeaveDashboardQuery {
  period?: LeavePeriodKind;
  /** Week: any day of the week. */
  date?: string;
  month?: string;
  fy?: string;
  /** A department id, or NO_DEPARTMENT_FILTER for people with no department. */
  departmentId?: string;
  personId?: string;
}

/** LeaveRequest fields this service reads. Never anything else. */
const LEAVE_SELECT = {
  id: true,
  userId: true,
  type: true,
  status: true,
  approvalStage: true,
  startDate: true,
  endDate: true,
  isHalfDay: true,
  submissionMode: true,
  evidenceDueOn: true,
  evidenceSubmittedAt: true,
  createdAt: true,
  paidDays: true,
  unpaidDays: true,
} as const;

/** Stored day-record fields this service reads (the ones classifyDay needs). */
const DAY_SELECT = {
  userId: true,
  date: true,
  status: true,
  evaluationState: true,
  punchInAt: true,
  punchOutAt: true,
  workedMinutes: true,
  lateMinutes: true,
  leaveDeducted: true,
  lwpDeducted: true,
  calculationReason: true,
  exceptionFlags: true,
} as const;

interface Person {
  id: string;
  name: string;
  department: DepartmentRef;
}

interface StoredLeaveDay {
  userId: string;
  businessDate: string;
  facts: DayFacts;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
const byDepartmentName = (a: DepartmentRef, b: DepartmentRef) =>
  (a.name ?? '￿').localeCompare(b.name ?? '￿', 'en', { sensitivity: 'base' });
const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);
const NO_DEPARTMENT: DepartmentRef = { id: null, name: null };

/**
 * Dashboard 02 (Leave). Read-only: every method here only reads.
 *
 * Request facts (who is off, what is waiting, what kind, proof) come from
 * LeaveRequest rows. Leave and unpaid days already taken come from the stored
 * DailyAttendance rows, read exactly as dashboard 01 reads them (classifyDay).
 *
 * Leave left is worked out here, read-only, the same way
 * LeaveBalanceService.getLeaveBalance works it out. getLeaveBalance itself is
 * not called: its policy lookup goes through PolicyVersionService
 * .resolveWithHealth, which records a policy-health issue (a write) when the
 * leave policy has a gap. Here the same continuity rule (resolveContinuousPolicy,
 * a pure function) runs over versions read with listVersions (a plain read).
 */
@Injectable()
export class LeaveInsightsService {
  private readonly logger = new Logger(LeaveInsightsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly availability: InsightsAvailabilityService,
    private readonly leaveBalance: LeaveBalanceService,
    private readonly policies: PolicyVersionService,
  ) {}

  async overview(viewer: any, date?: string): Promise<InsightsEnvelope<LeaveData>> {
    const scope = this.scopes.assertTeamOrCompany(await this.scopes.resolve(viewer));
    const today = this.tva.companyToday();
    const day = date ? assertBusinessDate(date) : today;
    if (day > today) throw new BadRequestException('date cannot be in the future');
    const processing = await this.availability.processing();
    const audience: Audience = {
      kind: scope.audience,
      departmentId: scope.audience === 'COMPANY' ? scope.departmentId : null,
      currentReportsOnly: scope.audience === 'TEAM',
    };
    return {
      processing,
      audience,
      generatedAt: this.tva.now().toISOString(),
      // Leave requests do not depend on attendance processing, so data is
      // always sent. Only the numbers read from day records are null when
      // those records are not the official record.
      data: await this.build(scope, day, processing.official),
    };
  }

  /**
   * The Night Blue dashboard: six KPIs and six charts for one period.
   * Team leads and above only (F3); employees get 403 as on the overview.
   * The Department and Person filters narrow the reader's scope, never widen it.
   */
  async dashboard(viewer: any, query: LeaveDashboardQuery = {}): Promise<InsightsEnvelope<LeaveDashboardData>> {
    const base = this.scopes.assertTeamOrCompany(await this.scopes.resolve(viewer));
    const noDepartment = query.departmentId === NO_DEPARTMENT_FILTER;
    const scope = this.scopes.narrow(base, { departmentId: noDepartment ? null : query.departmentId, personId: query.personId });
    const period = this.dashboardPeriod(query);
    const processing = await this.availability.processing();
    const audience: Audience = {
      kind: base.audience,
      departmentId: base.audience === 'COMPANY' ? base.departmentId : null,
      currentReportsOnly: base.audience === 'TEAM',
    };
    const data = await this.buildDashboard(base, scope, noDepartment, period, processing.official);
    return {
      processing,
      audience,
      generatedAt: this.tva.now().toISOString(),
      data: {
        ...data,
        filters: {
          ...data.filters,
          departmentId: noDepartment ? NO_DEPARTMENT_FILTER : scope.filter?.departmentId ?? null,
          personId: scope.filter?.personId ?? null,
        },
      },
    };
  }

  // ── Night Blue dashboard ────────────────────────────────────────────────

  private dashboardPeriod(query: LeaveDashboardQuery): LeaveDashboardInput['period'] & { fy: FinancialYearPeriod } {
    const today = this.tva.companyToday();
    const kind: LeavePeriodKind = query.period ?? 'month';
    let from: string;
    let to: string;
    let key: string;
    if (kind === 'week') {
      const date = query.date ? assertBusinessDate(query.date) : today;
      if (date > today) throw new BadRequestException('date cannot be in the future');
      const week = reportingWeek(this.tva, date);
      ({ from, to } = week);
      key = week.from;
    } else if (kind === 'month') {
      const month = monthPeriod(this.tva, query.month);
      if (month.isFuture) throw new BadRequestException('month cannot be in the future');
      ({ from, to } = month);
      key = month.month;
    } else {
      const year = financialYearPeriod(this.tva, query.fy);
      if (year.from > year.today) throw new BadRequestException('fy cannot be in the future');
      ({ from, to } = year);
      key = year.label;
    }
    const yesterday = addDays(today, -1);
    const until = to < yesterday ? to : yesterday;
    const fy = financialYearPeriod(this.tva, this.tva.financialYear(this.instant(from, 12)).label);
    return { kind, key, from, to, until, fy };
  }

  private async buildDashboard(
    base: InsightsScope,
    scope: InsightsScope,
    noDepartment: boolean,
    period: ReturnType<LeaveInsightsService['dashboardPeriod']>,
    official: boolean,
  ): Promise<Omit<LeaveDashboardData, 'filters'> & { filters: Pick<LeaveDashboardData['filters'], 'departments' | 'people'> }> {
    const today = this.tva.companyToday();
    const nextWeek = reportingWeek(this.tva, addDays(today, 7));
    const rows = this.rowWhere(scope, noDepartment);
    const first = period.from < period.fy.from ? period.from : period.fy.from;
    const last = period.to > period.fy.to ? period.to : period.fy.to;
    const yesterday = addDays(today, -1);
    const daysTo = last < yesterday ? last : yesterday;

    const [nearby, pending, periodApproved, approvals, people, days, options] = await Promise.all([
      // Approved leave touching today or next week.
      this.prisma.leaveRequest.findMany({
        where: { ...rows, ...APPROVED_WHERE, startDate: { lt: nextWeek.end }, endDate: { gte: this.instant(today) } },
        select: LEAVE_SELECT,
      }),
      this.prisma.leaveRequest.findMany({ where: { ...rows, ...this.notViewer(scope), status: 'PENDING' }, select: LEAVE_SELECT }),
      // Approved leave starting in the period: chart 2.
      this.prisma.leaveRequest.findMany({
        where: { ...rows, ...APPROVED_WHERE, startDate: { gte: this.instant(period.from), lt: this.instant(addDays(period.to, 1)) } },
        select: LEAVE_SELECT,
      }),
      // Approvals in the period or the year: Avg Approval Time and chart 5.
      this.prisma.leaveRequest.findMany({
        where: { ...rows, ...APPROVED_WHERE, approvedAt: { gte: this.instant(first), lt: this.instant(addDays(last, 1)) } },
        select: { userId: true, status: true, createdAt: true, approvedAt: true },
      }),
      this.prisma.user.findMany({
        where: { ...this.userWhere(scope, noDepartment), isActive: true },
        select: { id: true, name: true, department: { select: { id: true, name: true } } },
      }),
      official ? this.loadDays(rows, first, daysTo) : Promise.resolve(null),
      this.filterOptions(base),
    ]);

    const evidence = await this.evidenceCounts(pending.map((r) => r.id));
    const known: Person[] = (people as any[]).map((u) => ({ id: u.id, name: u.name, department: { id: u.department?.id ?? null, name: u.department?.name ?? null } }));
    const userIds = [...nearby, ...pending, ...approvals].map((r) => r.userId).concat((days ?? []).map((d) => d.userId));
    const departments = await this.peopleById([...new Set(userIds)], known);

    const approvedNearby = (nearby as LeaveRow[]).filter(isApproved);
    const todayStart = this.instant(today);
    const tomorrowStart = this.instant(addDays(today, 1));
    const coverToday = new Map<string, number>();
    for (const row of approvedNearby) {
      const cover = dayCover(row, todayStart, tomorrowStart);
      if (cover > 0) coverToday.set(row.userId, Math.min(1, Math.max(coverToday.get(row.userId) ?? 0, cover)));
    }
    const offNextWeek = [...new Set(approvedNearby.filter((r) => overlaps(r, nextWeek.start, nextWeek.end)).map((r) => r.userId))];

    const durations = await this.durations(periodApproved as LeaveRow[]);
    const built = buildLeaveDashboard({
      period: { kind: period.kind, key: period.key, from: period.from, to: period.to, until: period.until },
      today,
      nextWeek: { from: nextWeek.from, to: nextWeek.to },
      fy: { label: period.fy.label, from: period.fy.from, to: period.fy.to, months: period.fy.months },
      days: days?.map((d) => ({ userId: d.userId, businessDate: d.businessDate, paidLeave: d.facts.paidLeave, unpaidLeave: d.facts.unpaidLeave })) ?? null,
      people: known.map((p) => ({ id: p.id, department: p.department })),
      departmentOf: (userId) => departments.get(userId)?.department ?? NO_DEPARTMENT,
      onLeaveToday: [...coverToday].map(([userId, cover]) => ({ userId, cover })),
      offNextWeek,
      pending: (pending as LeaveRow[]).filter(isPending).map((row) => ({
        userId: row.userId,
        waitingFor: waitingFor(row, evidence.get(row.id) ?? 0),
        waitDays: this.waitDays(row, today),
      })),
      approvals: approvals.flatMap((row: any) => {
        const hours = approvalHours(row);
        return hours == null ? [] : [{ userId: row.userId, approvedOn: this.tva.companyBusinessDate(row.approvedAt), hours }];
      }),
      requests: (periodApproved as LeaveRow[]).map((row) => ({ kind: leaveKind(row), days: durations.get(row.id)?.total ?? null })),
    });
    return { ...built, dayRecordsOfficial: official, filters: options };
  }

  /** Filter choices: active people in the reader's whole (unfiltered) scope, and their departments ("No department" included). */
  private async filterOptions(base: InsightsScope): Promise<Pick<LeaveDashboardData['filters'], 'departments' | 'people'>> {
    const users = (await this.prisma.user.findMany({
      where: { ...this.scopes.userFilter(base), isActive: true },
      select: { id: true, name: true, department: { select: { id: true, name: true } } },
    })) as Array<{ id: string; name: string; department: { id: string; name: string } | null }>;
    const groups = groupByDepartment(users, (u) => ({ id: u.department?.id ?? null, name: u.department?.name ?? null }));
    return {
      departments: groups.map(({ group }) => ({ value: group.id ?? NO_DEPARTMENT_FILTER, label: group.label })),
      people: users.map((u) => ({ id: u.id, name: u.name, departmentId: u.department?.id ?? null })).sort(byName),
    };
  }

  /** rowUserFilter, plus "no department" when that filter is picked (it only narrows). */
  private rowWhere(scope: InsightsScope, noDepartment: boolean): Record<string, unknown> {
    const where = this.scopes.rowUserFilter(scope);
    if (!noDepartment) return where;
    return { ...where, user: { ...((where.user as Record<string, unknown>) ?? {}), departmentId: null } };
  }

  /** userFilter, plus "no department" when that filter is picked (it only narrows). */
  private userWhere(scope: InsightsScope, noDepartment: boolean): Record<string, unknown> {
    const where = this.scopes.userFilter(scope);
    return noDepartment ? { ...where, departmentId: null } : where;
  }

  // ── Build ───────────────────────────────────────────────────────────────

  /**
   * Paid leave left this financial year for one person, by the same read-only
   * rule as the "How much leave does each person have left?" list. Used by
   * My attendance (dashboard 01). Null parts mean it cannot be worked out.
   */
  async leaveLeftFor(userId: string): Promise<{ balance: number | null; allocation: number | null }> {
    const fyBounds = this.tva.financialYearBounds(this.tva.now());
    const yearApproved = await this.prisma.leaveRequest.findMany({
      where: {
        userId,
        ...APPROVED_WHERE,
        startDate: { gte: this.tva.companyDayStart(fyBounds.start), lte: this.tva.companyDayEnd(fyBounds.end) },
      },
      select: LEAVE_SELECT,
    });
    const person = (await this.peopleById([userId], [])).get(userId);
    if (!person) return { balance: null, allocation: null };
    const durations = await this.durations(yearApproved as LeaveRow[]);
    const [row] = await this.balances([person], yearApproved as LeaveRow[], durations, fyBounds, null);
    return { balance: row?.left.value ?? null, allocation: row?.left.of ?? null };
  }

  private async build(scope: InsightsScope, date: string, official: boolean): Promise<LeaveData> {
    const week = reportingWeek(this.tva, date);
    const nextWeek = reportingWeek(this.tva, addDays(date, 7));
    const fyLabel = this.tva.financialYear(this.instant(date, 12)).label;
    const fy = financialYearPeriod(this.tva, fyLabel);
    const fyBounds = this.tva.financialYearBounds(fyLabel);
    const yearStart = this.tva.companyDayStart(fyBounds.start);
    const yearEnd = this.tva.companyDayEnd(fyBounds.end);
    const inScope = this.scopes.rowUserFilter(scope);

    const [nearby, pending, proofOwed, yearApproved, people, days] = await Promise.all([
      // Approved leave touching this week or next week (today is in this week).
      this.prisma.leaveRequest.findMany({
        where: { ...inScope, ...APPROVED_WHERE, startDate: { lt: nextWeek.end }, endDate: { gte: week.start } },
        select: LEAVE_SELECT,
      }),
      this.prisma.leaveRequest.findMany({ where: { ...inScope, ...this.notViewer(scope), status: 'PENDING' }, select: LEAVE_SELECT }),
      this.prisma.leaveRequest.findMany({
        where: { ...inScope, status: { in: ['PENDING', 'APPROVED'] }, evidenceDueOn: { not: null }, evidenceSubmittedAt: null },
        select: LEAVE_SELECT,
      }),
      // Approved leave of this year: the same window as the leave balance.
      this.prisma.leaveRequest.findMany({
        where: { ...inScope, ...APPROVED_WHERE, startDate: { gte: yearStart, lte: yearEnd } },
        select: LEAVE_SELECT,
      }),
      this.peopleInScope(scope),
      official ? this.loadDays(inScope, fy.from, addDays(date, -1)) : Promise.resolve(null),
    ]);

    const evidence = await this.evidenceCounts([...pending, ...proofOwed].map((r) => r.id));
    const files = (row: LeaveRow) => evidence.get(row.id) ?? 0;
    const names = await this.peopleById([...new Set(nearby.map((r) => r.userId))], people);

    // ── Who is off (today, this week, next week) ──────────────────────────
    const weekDates = Array.from({ length: 7 }, (_, i) => addDays(week.from, i));
    const coverOn = (rows: LeaveRow[], userId: string, d: string) =>
      Math.min(1, Math.max(0, ...rows.filter((r) => r.userId === userId).map((r) => dayCover(r, this.instant(d), this.instant(addDays(d, 1))))));
    const approvedNearby = (nearby as LeaveRow[]).filter(isApproved);
    const offThisWeek = [...new Set(approvedNearby.filter((r) => overlaps(r, week.start, week.end)).map((r) => r.userId))];
    const offNextWeek = new Set(approvedNearby.filter((r) => overlaps(r, nextWeek.start, nextWeek.end)).map((r) => r.userId));

    const whoIsOffPeople = offThisWeek
      .map((userId) => {
        const person = names.get(userId);
        const cells: DayLeave[] = weekDates.map((d) => {
          const cover = coverOn(approvedNearby, userId, d);
          return cover >= 1 ? 'FULL' : cover > 0 ? 'HALF' : null;
        });
        return { userId, name: person?.name ?? '', department: person?.department ?? NO_DEPARTMENT, days: cells };
      })
      .filter((p) => p.days.some((c) => c != null))
      .sort(byName);

    const atReviewStep = new Set(
      [...(nearby as LeaveRow[]), ...(yearApproved as LeaveRow[])].filter(isApprovedAtReviewStep).map((r) => r.id),
    );

    const onLeaveToday = sum(offThisWeek.map((userId) => coverOn(approvedNearby, userId, date)));

    // ── What is waiting ───────────────────────────────────────────────────
    const lines: Record<WaitingFor, LeaveRow[]> = { MANAGER: [], HR: [], PROOF: [] };
    for (const row of (pending as LeaveRow[]).filter(isPending)) lines[waitingFor(row, files(row))].push(row);
    const waitLine = (rows: LeaveRow[]): WaitingLine => ({
      count: rows.length,
      oldestWaitDays: rows.length ? Math.max(...rows.map((r) => this.waitDays(r, date))) : null,
    });

    const owing = (proofOwed as LeaveRow[]).filter((r) => owesProof(r, files(r)));
    const dateAsDbDate = dateOnly(date);

    // ── Day records: this month and the year by month ─────────────────────
    const monthFrom = `${date.slice(0, 7)}-01`;
    const monthRows = days?.filter((d) => d.businessDate >= monthFrom) ?? null;
    const anyMonthRows = !!monthRows && monthRows.length > 0;

    // ── Leave left and kinds (durations measured once per request) ─────────
    const durations = await this.durations(yearApproved as LeaveRow[]);
    const balances = await this.balances(people, yearApproved as LeaveRow[], durations, fyBounds, days);
    const kinds = this.kinds(yearApproved as LeaveRow[], durations);

    // ── Departments next week ─────────────────────────────────────────────
    const departments = new Map<string, DepartmentRef & { off: number; people: number }>();
    for (const person of people) {
      const key = person.department.id ?? '';
      const row = departments.get(key) ?? { ...person.department, off: 0, people: 0 };
      row.people += 1;
      if (offNextWeek.has(person.id)) row.off += 1;
      departments.set(key, row);
    }

    return {
      date,
      week: { from: week.from, to: week.to },
      nextWeek: { from: nextWeek.from, to: nextWeek.to },
      month: date.slice(0, 7),
      fy: fy.label,
      dayRecordsOfficial: official,
      approvedAtReviewStep: atReviewStep.size,
      numbers: {
        onLeaveToday,
        needAnswer: waitLine([...lines.MANAGER, ...lines.HR, ...lines.PROOF]),
        leaveDaysThisMonth: anyMonthRows ? sum(monthRows!.map((d) => d.facts.paidLeave)) : null,
        unpaidDaysThisMonth: anyMonthRows ? sum(monthRows!.map((d) => d.facts.unpaidLeave)) : null,
        unsettledDaysThisMonth: anyMonthRows ? sum(monthRows!.map((d) => d.facts.unsettledLeave)) : null,
        offNextWeek: offNextWeek.size,
        owesProof: { count: owing.length, overdue: owing.filter((r) => r.evidenceDueOn! < dateAsDbDate).length },
      },
      whoIsOff: {
        days: weekDates.map((d) => ({ date: d, people: sum(offThisWeek.map((userId) => coverOn(approvedNearby, userId, d))) })),
        people: whoIsOffPeople,
      },
      waiting: { manager: waitLine(lines.MANAGER), hr: waitLine(lines.HR), proof: waitLine(lines.PROOF) },
      byMonth: days
        ? fy.months.map((month) => {
            const rows = days.filter((d) => d.businessDate.startsWith(month));
            if (`${month}-01` >= date || rows.length === 0) return { month, paid: null, unpaid: null };
            return { month, paid: sum(rows.map((d) => d.facts.paidLeave)), unpaid: sum(rows.map((d) => d.facts.unpaidLeave)) };
          })
        : null,
      kinds,
      balances,
      departmentsNextWeek: [...departments.values()].sort((a, b) => b.off - a.off || byDepartmentName(a, b)),
    };
  }

  // ── Reads ───────────────────────────────────────────────────────────────

  /** Active people in scope: whose leave is left, and who makes up a department. */
  private async peopleInScope(scope: InsightsScope): Promise<Person[]> {
    const users = await this.prisma.user.findMany({
      where: { ...this.scopes.userFilter(scope), isActive: true },
      select: { id: true, name: true, department: { select: { id: true, name: true } } },
    });
    return users.map((u: any) => ({ id: u.id, name: u.name, department: { id: u.department?.id ?? null, name: u.department?.name ?? null } }));
  }

  /** Names for people on leave, including anyone in scope who is no longer active. */
  private async peopleById(ids: string[], known: Person[]): Promise<Map<string, Person>> {
    const map = new Map(known.map((p) => [p.id, p]));
    const missing = ids.filter((id) => !map.has(id));
    if (missing.length) {
      const users = await this.prisma.user.findMany({
        where: { id: { in: missing } },
        select: { id: true, name: true, department: { select: { id: true, name: true } } },
      });
      for (const u of users as any[]) map.set(u.id, { id: u.id, name: u.name, department: { id: u.department?.id ?? null, name: u.department?.name ?? null } });
    }
    return map;
  }

  private async evidenceCounts(requestIds: string[]): Promise<Map<string, number>> {
    const ids = [...new Set(requestIds)];
    if (!ids.length) return new Map();
    const rows = await this.prisma.leaveEvidence.findMany({ where: { leaveRequestId: { in: ids } }, select: { leaveRequestId: true } });
    const out = new Map<string, number>();
    for (const r of rows) out.set(r.leaveRequestId, (out.get(r.leaveRequestId) ?? 0) + 1);
    return out;
  }

  /** `where`: the population as a row filter (rowUserFilter, or the dashboard's narrowed one). */
  private async loadDays(where: Record<string, unknown>, from: string, to: string): Promise<StoredLeaveDay[]> {
    if (to < from) return [];
    const rows = await this.prisma.dailyAttendance.findMany({
      where: { ...where, date: { gte: dateOnly(from), lte: dateOnly(to) } },
      select: DAY_SELECT,
    });
    return (rows as any[])
      .map((row) => ({ userId: row.userId, businessDate: businessDateOf(row.date), facts: classifyDay(row) }))
      .filter((d) => d.facts.expected);
  }

  private notViewer(scope: InsightsScope) {
    // A company view's own leave request is not waiting for the viewer.
    return scope.audience === 'COMPANY' ? { NOT: { userId: scope.viewerId } } : {};
  }

  // ── Durations, kinds and leave left ─────────────────────────────────────

  /**
   * Days per approved request, measured as the leave balance measures it:
   * the recorded settlement when there is one, otherwise the length on the
   * person's working calendar (LeaveBalanceService.getDurationForRequest, a
   * read). Null when it cannot be measured yet (calendar setup pending).
   */
  private async durations(rows: LeaveRow[]): Promise<Map<string, { total: number | null; paid: number | null }>> {
    const out = new Map<string, { total: number | null; paid: number | null }>();
    for (const row of rows) {
      if (typeof row.paidDays === 'number') {
        out.set(row.id, { total: row.paidDays + (row.unpaidDays ?? 0), paid: row.paidDays });
        continue;
      }
      try {
        const length = await this.leaveBalance.getDurationForRequest(row.startDate, row.endDate, row.isHalfDay, row.userId);
        out.set(row.id, { total: length, paid: length });
      } catch (error: any) {
        this.logger.warn(`leave length unavailable for one request: ${error?.name ?? error}`);
        out.set(row.id, { total: null, paid: null });
      }
    }
    return out;
  }

  private kinds(rows: LeaveRow[], durations: Map<string, { total: number | null }>): LeaveData['kinds'] {
    const totals: Record<string, number | null> = { PLANNED: 0, EMERGENCY: 0, HALF_DAY: 0, COMP_OFF: 0, UNPAID: 0 };
    let unmeasured = 0;
    for (const row of rows) {
      const kind = leaveKind(row);
      const length = durations.get(row.id)?.total ?? null;
      if (length == null) {
        unmeasured += 1;
        totals[kind] = null;
      } else if (totals[kind] != null) {
        totals[kind] = (totals[kind] as number) + length;
      }
    }
    return {
      planned: totals.PLANNED,
      emergency: totals.EMERGENCY,
      halfDays: totals.HALF_DAY,
      compOff: totals.COMP_OFF,
      unpaid: totals.UNPAID,
      unmeasured,
    };
  }

  private async balances(
    people: Person[],
    yearApproved: LeaveRow[],
    durations: Map<string, { paid: number | null }>,
    fyBounds: { start: Date; end: Date },
    days: StoredLeaveDay[] | null,
  ): Promise<BalanceRow[]> {
    if (!people.length) return [];
    const ids = people.map((p) => p.id);
    const allocations = await this.allocations(ids, fyBounds);
    const today = dateOnly(this.tva.companyToday());
    const credits = await this.prisma.compOffCredit.findMany({
      where: { employeeId: { in: ids }, status: 'AVAILABLE', expiresAt: { gte: today } },
      select: { employeeId: true },
    });
    const creditCount = new Map<string, number>();
    for (const c of credits) creditCount.set(c.employeeId, (creditCount.get(c.employeeId) ?? 0) + 1);

    const paidPool = (PAID_POOL_TYPES as readonly string[]);
    // yearApproved holds every APPROVED request, whatever its approval stage
    // (leave.definitions.ts isApproved), the same set getLeaveBalance counts.
    // Proven against it in i2b-insights-leave-left-parity.int-spec.ts.
    return people
      .map((person) => {
        const rows = yearApproved.filter((r) => r.userId === person.id && paidPool.includes(r.type));
        const lengths = rows.map((r) => durations.get(r.id)?.paid ?? null);
        const taken = lengths.some((l) => l == null) ? null : sum(lengths as number[]);
        const allocation = allocations.get(person.id) ?? null;
        const mine = days?.filter((d) => d.userId === person.id) ?? [];
        return {
          userId: person.id,
          name: person.name,
          department: person.department,
          left: allocation != null && taken != null ? { value: Math.max(0, allocation - taken), of: allocation } : { value: null, of: null },
          taken,
          compOffLeft: creditCount.get(person.id) ?? 0,
          unpaidDays: days && mine.length ? sum(mine.map((d) => d.facts.unpaidLeave)) : null,
        };
      })
      .sort(byName);
  }

  /**
   * This year's paid-leave allocation per person (LeavePolicy.totalPaidLeaves
   * of the policy governing the person on the probe day), or null when no
   * policy applies (leave setup pending). Mirrors LeaveBalanceService
   * .getYearlyAllocation / resolveLeavePolicy without recording anything:
   *  - probe day: today when it falls in the year, else the nearer year end;
   *  - the policy assigned on the person's attendance profile in force that
   *    day, followed along its series; otherwise the company's governing one.
   */
  private async allocations(ids: string[], fyBounds: { start: Date; end: Date }): Promise<Map<string, number | null>> {
    const today = this.tva.companyToday();
    const from = businessDateOf(fyBounds.start);
    const to = businessDateOf(fyBounds.end);
    const probe = today >= from && today <= to ? today : today < from ? from : to;
    const probeDay = dateOnly(probe);

    const [profiles, governing] = await Promise.all([
      this.prisma.employeeAttendanceProfile.findMany({
        where: {
          userId: { in: ids },
          effectiveFrom: { lte: this.tva.companyDayEnd(probeDay) },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: this.tva.companyDayStart(probeDay) } }],
        },
        orderBy: { effectiveFrom: 'desc' },
        select: { userId: true, assignedLeavePolicyId: true },
      }),
      this.policies.listVersions('LEAVE_POLICY', { status: { in: [...GOVERNING_POLICY_STATUSES] } }),
    ]);
    const profileOf = new Map<string, string | null>();
    for (const p of profiles) if (!profileOf.has(p.userId)) profileOf.set(p.userId, p.assignedLeavePolicyId ?? null);

    const assignedIds = [...new Set([...profileOf.values()].filter((v): v is string => !!v))];
    const assignedRows = assignedIds.length ? await this.policies.listVersions('LEAVE_POLICY', { id: { in: assignedIds } }) : [];
    const keyOf = new Map<string, string | null>(assignedRows.map((r: any) => [r.id, r.policyKey ?? null]));

    const candidates = (governing as any[]).map((r) => ({
      id: r.id as string,
      version: (r.version ?? null) as number | null,
      policyKey: (r.policyKey ?? null) as string | null,
      effectiveFrom: this.tva.companyBusinessDate(r.effectiveFrom),
      effectiveTo: r.effectiveTo ? this.tva.companyBusinessDate(r.effectiveTo) : null,
      totalPaidLeaves: r.totalPaidLeaves as number,
    }));
    const covers = (c: (typeof candidates)[number]) => c.effectiveFrom <= probe && (c.effectiveTo === null || c.effectiveTo >= probe);
    const companyPolicy = this.newestGoverning(candidates, probe);

    const out = new Map<string, number | null>();
    for (const id of ids) {
      const assigned = profileOf.get(id) ?? null;
      let policy: (typeof candidates)[number] | null = null;
      if (assigned) {
        const own = candidates.find((c) => c.id === assigned && covers(c));
        if (own) policy = own;
        else {
          const key = keyOf.get(assigned);
          policy = key ? resolveContinuousPolicy(candidates.filter((c) => c.policyKey === key), probe).policy : null;
        }
      }
      policy = policy ?? companyPolicy;
      out.set(id, policy ? policy.totalPaidLeaves : null);
    }
    return out;
  }

  /**
   * The policy for someone with no assignment: the newest version covering
   * the day (the existing resolver's `findFirst` ordered by effectiveFrom and
   * version, newest first), else the continuity answer. Two versions tied on
   * both date and version have no defined order there, so the answer is null
   * rather than an arbitrary pick.
   */
  private newestGoverning<T extends { id: string; version: number | null; effectiveFrom: string; effectiveTo: string | null }>(candidates: T[], probe: string): T | null {
    const covering = candidates
      .filter((c) => c.effectiveFrom <= probe && (c.effectiveTo === null || c.effectiveTo >= probe))
      .sort((a, b) => (a.effectiveFrom === b.effectiveFrom ? (b.version ?? 0) - (a.version ?? 0) : a.effectiveFrom < b.effectiveFrom ? 1 : -1));
    if (covering.length > 1 && covering[0].effectiveFrom === covering[1].effectiveFrom && (covering[0].version ?? 0) === (covering[1].version ?? 0)) return null;
    if (covering.length) return covering[0];
    return resolveContinuousPolicy(candidates, probe).policy;
  }

  // ── Small helpers ───────────────────────────────────────────────────────

  /** Company days a request has waited: from the company day it was sent to the page's day. */
  private waitDays(row: LeaveRow, date: string): number {
    return Math.max(0, daysBetweenDates(this.tva.companyBusinessDate(row.createdAt), date));
  }

  /** The instant a company business date starts (or a given hour of it). */
  private instant(businessDate: string, hour = 0): Date {
    return this.tva.companyInstantAt(businessDate, `${String(hour).padStart(2, '0')}:00`) as Date;
  }
}
