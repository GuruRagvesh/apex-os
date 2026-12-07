import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { LeaveBalanceService } from '../../../operations/leave/leave-balance.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAccessService } from '../insights-access.service';
import { AttendanceInsightsService } from '../attendance/attendance-insights.service';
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
import { APPROVED_LEAVE_REASONS, OFF_STATUSES } from '../attendance/attendance.definitions';
import type { Audience, DepartmentRef, InsightsEnvelope } from '../attendance/attendance-insights.types';
import { NO_DEPARTMENT_FILTER } from '../insights-shared.definitions';
import {
  dayCover,
  daysBetweenDates,
  isApproved,
  isPending,
  APPROVED_WHERE,
  approvalHours,
  leaveKind,
  overlaps,
  waitingFor,
  type LeaveRow,
} from './leave.definitions';
import type { LeaveDashboardData, LeavePeriodKind } from './leave-insights.types';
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

/**
 * Unsettled requests measured on the working calendar at the same time, at
 * most. Each measurement reads the calendar day by day, so this keeps one
 * dashboard load from flooding the database.
 */
const MEASURE_AT_ONCE = 4;

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
const NO_DEPARTMENT: DepartmentRef = { id: null, name: null };

/**
 * Dashboard 02 (Leave). Read-only: every method here only reads.
 *
 * Request facts (who is off, what is waiting, what kind, proof) come from
 * LeaveRequest rows. Leave and unpaid days already taken come from the stored
 * DailyAttendance rows, read exactly as dashboard 01 reads them (classifyDay).
 */
@Injectable()
export class LeaveInsightsService {
  private readonly logger = new Logger(LeaveInsightsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly access: InsightsAccessService,
    private readonly leaveBalance: LeaveBalanceService,
    // Coverage of stored day records ("N of M days have a record"), the same read the Attendance dashboard uses.
    private readonly attendance: AttendanceInsightsService,
  ) {}

  /**
   * The Night Blue dashboard: six KPIs and six charts for one period.
   * Team leads and above only (F3); employees get 403.
   * The Department and Person filters narrow the reader's scope, never widen it.
   */
  async dashboard(viewer: any, query: LeaveDashboardQuery = {}): Promise<InsightsEnvelope<LeaveDashboardData>> {
    const base = this.scopes.assertTeamOrCompany(await this.scopes.resolve(viewer));
    const noDepartment = query.departmentId === NO_DEPARTMENT_FILTER;
    const scope = this.scopes.narrow(base, { departmentId: noDepartment ? null : query.departmentId, personId: query.personId });
    const period = this.dashboardPeriod(query);
    const processing = await this.access.processing();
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
      // Read in every processing mode (owner decision, 24 Nov 2026), with coverage below.
      this.loadDays(rows, first, daysTo),
      this.filterOptions(base),
    ]);

    const evidence = await this.evidenceCounts(pending.map((r) => r.id));
    const known: Person[] = (people as any[]).map((u) => ({ id: u.id, name: u.name, department: { id: u.department?.id ?? null, name: u.department?.name ?? null } }));
    const userIds = [...nearby, ...pending, ...approvals].map((r) => r.userId).concat((days?.leave ?? []).map((d) => d.userId));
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
      days: days?.leave.map((d) => ({ userId: d.userId, businessDate: d.businessDate, paidLeave: d.facts.paidLeave, unpaidLeave: d.facts.unpaidLeave })) ?? null,
      recordedDays: days?.recordedDays ?? [],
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
      requests: (periodApproved as LeaveRow[]).map((row) => ({ kind: leaveKind(row), days: durations.get(row.id) ?? null })),
    });
    // Coverage for the day-record parts: the period's KPIs and department chart, and the year's month chart.
    const periodTo = period.until < yesterday ? period.until : yesterday;
    const yearTo = period.fy.to < yesterday ? period.fy.to : yesterday;
    const [periodCoverage, yearCoverage] = await Promise.all([
      this.attendance.coverage(scope, noDepartment, period.from, periodTo),
      this.attendance.coverage(scope, noDepartment, period.fy.from, yearTo),
    ]);
    return { ...built, dayRecordsOfficial: official, dayRecordCoverage: { period: periodCoverage, year: yearCoverage }, filters: options };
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

  /** rowUserFilter, plus "no department" when that filter is picked: added with AND, so it only narrows. */
  private rowWhere(scope: InsightsScope, noDepartment: boolean): Record<string, unknown> {
    const where = this.scopes.rowUserFilter(scope);
    return noDepartment ? { AND: [where, { user: { departmentId: null } }] } : where;
  }

  /** userFilter, plus "no department" when that filter is picked: added with AND, so it only narrows. */
  private userWhere(scope: InsightsScope, noDepartment: boolean): Record<string, unknown> {
    const where = this.scopes.userFilter(scope);
    return noDepartment ? { AND: [where, { departmentId: null }] } : where;
  }

  // ── Reads ───────────────────────────────────────────────────────────────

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

  /**
   * Stored day records from `from` to `to`. `where`: the population as a row
   * filter (the dashboard's narrowed rowUserFilter).
   *
   * Only the rows that carry leave are loaded (an approved-leave reason on an
   * expected day: the only rows where classifyDay gives paid or unpaid leave).
   * Every other expected day only matters as "this date has a record", which
   * decides 0 versus "—"; those are counted per date in the database.
   */
  private async loadDays(where: Record<string, unknown>, from: string, to: string): Promise<{ leave: StoredLeaveDay[]; recordedDays: string[] }> {
    if (to < from) return { leave: [], recordedDays: [] };
    const expected = { ...where, date: { gte: dateOnly(from), lte: dateOnly(to) }, status: { notIn: [...OFF_STATUSES] } } as any;
    const [rows, dates] = await Promise.all([
      this.prisma.dailyAttendance.findMany({ where: { ...expected, calculationReason: { in: [...APPROVED_LEAVE_REASONS] } }, select: DAY_SELECT }),
      (this.prisma.dailyAttendance.groupBy as any)({ by: ['date'], where: expected }) as Promise<Array<{ date: Date }>>,
    ]);
    return {
      leave: (rows as any[])
        .map((row) => ({ userId: row.userId, businessDate: businessDateOf(row.date), facts: classifyDay(row) }))
        .filter((d) => d.facts.expected),
      recordedDays: dates.map((d) => businessDateOf(d.date)),
    };
  }

  private notViewer(scope: InsightsScope) {
    // A company view's own leave request is not waiting for the viewer.
    return scope.audience === 'COMPANY' ? { NOT: { userId: scope.viewerId } } : {};
  }

  // ── Durations ───────────────────────────────────────────────────────────

  /**
   * Days per approved request, measured as the leave balance measures it:
   * the recorded settlement when there is one, otherwise the length on the
   * person's working calendar (LeaveBalanceService.getDurationForRequest, a
   * read). Null when it cannot be measured yet (calendar setup pending).
   *
   * The leave services offer no batched measure, so: the same person, dates
   * and half-day flag are measured once, and at most MEASURE_AT_ONCE
   * measurements run at the same time.
   */
  private async durations(rows: LeaveRow[]): Promise<Map<string, number | null>> {
    const keyOf = (row: LeaveRow) => `${row.userId}|${row.startDate.toISOString()}|${row.endDate.toISOString()}|${row.isHalfDay}`;
    const unsettled = new Map<string, LeaveRow>();
    for (const row of rows) if (typeof row.paidDays !== 'number' && !unsettled.has(keyOf(row))) unsettled.set(keyOf(row), row);

    const lengths = new Map<string, number | null>();
    const queue = [...unsettled];
    const worker = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const [key, row] = next;
        try {
          lengths.set(key, await this.leaveBalance.getDurationForRequest(row.startDate, row.endDate, row.isHalfDay, row.userId));
        } catch (error: any) {
          this.logger.warn(`leave length unavailable for one request: ${error?.name ?? error}`);
          lengths.set(key, null);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(MEASURE_AT_ONCE, queue.length) }, worker));

    const out = new Map<string, number | null>();
    for (const row of rows) {
      if (typeof row.paidDays === 'number') out.set(row.id, row.paidDays + (row.unpaidDays ?? 0));
      else out.set(row.id, lengths.get(keyOf(row)) ?? null);
    }
    return out;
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
