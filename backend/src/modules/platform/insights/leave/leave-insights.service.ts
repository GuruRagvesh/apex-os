import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { LeaveBalanceService } from '../../../operations/leave/leave-balance.service';
import { PolicyVersionService } from '../../attendance/policy/policy-version.service';
import { GOVERNING_POLICY_STATUSES, resolveContinuousPolicy } from '../../attendance/policy/policy-continuity';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { addDays, assertBusinessDate, businessDateOf, dateOnly, financialYearPeriod, reportingWeek } from '../insights-period';
import { classifyDay, type DayFacts } from '../attendance/attendance-day';
import type { Audience, DepartmentRef, InsightsEnvelope } from '../attendance/attendance-insights.types';
import {
  PAID_POOL_TYPES,
  dayCover,
  daysBetweenDates,
  isApproved,
  isPending,
  leaveKind,
  overlaps,
  owesProof,
  waitingFor,
  type LeaveRow,
  type WaitingFor,
} from './leave.definitions';
import type { BalanceRow, DayLeave, LeaveData, WaitingLine } from './leave-insights.types';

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
        status: 'APPROVED',
        approvalStage: 'COMPLETE',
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
        where: { ...inScope, status: 'APPROVED', approvalStage: 'COMPLETE', startDate: { lt: nextWeek.end }, endDate: { gte: week.start } },
        select: LEAVE_SELECT,
      }),
      this.prisma.leaveRequest.findMany({ where: { ...inScope, ...this.notViewer(scope), status: 'PENDING' }, select: LEAVE_SELECT }),
      this.prisma.leaveRequest.findMany({
        where: { ...inScope, status: { in: ['PENDING', 'APPROVED'] }, evidenceDueOn: { not: null }, evidenceSubmittedAt: null },
        select: LEAVE_SELECT,
      }),
      // Approved leave of this year: the same window as the leave balance.
      this.prisma.leaveRequest.findMany({
        where: { ...inScope, status: 'APPROVED', approvalStage: 'COMPLETE', startDate: { gte: yearStart, lte: yearEnd } },
        select: LEAVE_SELECT,
      }),
      this.peopleInScope(scope),
      official ? this.loadDays(scope, fy.from, addDays(date, -1)) : Promise.resolve(null),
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

  private async loadDays(scope: InsightsScope, from: string, to: string): Promise<StoredLeaveDay[]> {
    if (to < from) return [];
    const rows = await this.prisma.dailyAttendance.findMany({
      where: { ...this.scopes.rowUserFilter(scope), date: { gte: dateOnly(from), lte: dateOnly(to) } },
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
    // Paid leave marked APPROVED whose approval chain never reached COMPLETE
    // (the approve path used while the two-stage chain is switched off leaves
    // the stage at MANAGER_REVIEW). LeaveBalanceService.getLeaveBalance counts
    // these as taken; this layer does not treat them as approved. Rather than
    // show a leave-left figure that disagrees with the leave screens, that
    // person's leave left is unknown ("—"). Proven against getLeaveBalance in
    // test/integration-pg/i2b-insights-leave-left-parity.int-spec.ts.
    const stageIncomplete = await this.prisma.leaveRequest.findMany({
      where: {
        userId: { in: ids },
        status: 'APPROVED',
        approvalStage: { not: 'COMPLETE' },
        type: { in: [...PAID_POOL_TYPES] },
        startDate: { gte: this.tva.companyDayStart(fyBounds.start), lte: this.tva.companyDayEnd(fyBounds.end) },
      },
      select: { userId: true },
    });
    const unclear = new Set(stageIncomplete.map((r) => r.userId));
    return people
      .map((person) => {
        const rows = yearApproved.filter((r) => r.userId === person.id && paidPool.includes(r.type));
        const lengths = rows.map((r) => durations.get(r.id)?.paid ?? null);
        const taken = unclear.has(person.id) || lengths.some((l) => l == null) ? null : sum(lengths as number[]);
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
