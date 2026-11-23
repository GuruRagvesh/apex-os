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
import { APPROVED_LEAVE_REASONS, OFF_STATUSES } from '../attendance/attendance.definitions';
import type { Audience, DepartmentRef, InsightsEnvelope } from '../attendance/attendance-insights.types';
import { NO_DEPARTMENT_FILTER } from '../insights-shared.definitions';
import {
  PAID_POOL_TYPES,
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
 * LeaveBalanceService.getLeaveBalance works it out (leaveLeftFor, used by
 * My attendance). getLeaveBalance itself is not called: its policy lookup goes through PolicyVersionService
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

  // ── Leave left (My attendance) ──────────────────────────────────────────

  /**
   * Paid leave left this financial year for one person, read-only, by the
   * same rule as LeaveBalanceService.getLeaveBalance (proven against it in
   * i2b-insights-leave-left-parity.int-spec.ts). Used by My attendance
   * (dashboard 01). Null parts mean it cannot be worked out.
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
    // Every APPROVED request, whatever its approval stage (leave.definitions.ts
    // isApproved): the same set getLeaveBalance counts.
    const paidPool = PAID_POOL_TYPES as readonly string[];
    const lengths = (yearApproved as LeaveRow[]).filter((r) => paidPool.includes(r.type)).map((r) => durations.get(r.id)?.paid ?? null);
    const taken = lengths.some((l) => l == null) ? null : sum(lengths as number[]);
    const allocation = (await this.allocations([userId], fyBounds)).get(userId) ?? null;
    if (allocation == null || taken == null) return { balance: null, allocation: null };
    return { balance: Math.max(0, allocation - taken), allocation };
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

  // ── Durations and allocations ───────────────────────────────────────────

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
  private async durations(rows: LeaveRow[]): Promise<Map<string, { total: number | null; paid: number | null }>> {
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

    const out = new Map<string, { total: number | null; paid: number | null }>();
    for (const row of rows) {
      if (typeof row.paidDays === 'number') out.set(row.id, { total: row.paidDays + (row.unpaidDays ?? 0), paid: row.paidDays });
      else {
        const length = lengths.get(keyOf(row)) ?? null;
        out.set(row.id, { total: length, paid: length });
      }
    }
    return out;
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
