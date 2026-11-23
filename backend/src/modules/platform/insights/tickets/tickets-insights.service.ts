import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { TicketTimingService } from '../../../../common/services/ticket-timing.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { addDays, assertBusinessDate, financialYearPeriod, monthPeriod, reportingWeek } from '../insights-period';
import { EMPTY_GROUP_LABEL, isLongRunningTimer } from '../insights-shared.definitions';
import { buildWorkDashboard, type WorkDashboardInput } from './tickets-dashboard';
import type { Audience, DepartmentRef, InsightsEnvelope } from '../attendance/attendance-insights.types';
import {
  FLOW_DAYS,
  OPEN_STATUSES,
  PLAN_WEEKS,
  SENT_BACK_DECISION,
  SENT_BACK_WEEKS,
  WORKER_OWNER_TYPE,
  finishedAt,
  NO_DEPARTMENT_FILTER,
  isDueToday,
  isOpen,
  isPendingApproval,
  stepOf,
  workSeconds,
  type TicketRow,
} from './tickets.definitions';
import type { DepartmentLoad, OverdueTicket, PlanRow, StepCounts, TicketsData, WorkDashboardData, WorkPeriodKind } from './tickets-insights.types';

/** Query of GET /insights/tickets/dashboard. Every field only narrows or picks a period. */
export interface WorkDashboardQuery {
  period?: WorkPeriodKind;
  date?: string;
  month?: string;
  fy?: string;
  /** A department id, or NO_DEPARTMENT_FILTER for people with no department. */
  departmentId?: string;
  personId?: string;
}

/**
 * Open-ticket fields: what the server timing rule reads
 * (the same list as dashboard.service.ts countOverdueTickets) plus what the
 * page shows.
 */
const OPEN_SELECT = {
  id: true,
  ticketId: true,
  title: true,
  status: true,
  priority: true,
  dueDate: true,
  createdAt: true,
  updatedAt: true,
  scheduledStartAt: true,
  actualStartAt: true,
  estimatedMinutes: true,
  executionDueAt: true,
  submittedAt: true,
  reviewStartedAt: true,
  reviewDueAt: true,
  actualCompletedAt: true,
  resolvedAt: true,
  closedAt: true,
  cancelledAt: true,
  isBlocked: true,
  blockedAt: true,
  blockedReason: true,
  assignedToId: true,
  assignedTo: { select: { id: true, name: true, department: { select: { id: true, name: true } } } },
  department: { select: { id: true, name: true } },
} as const;

const FINISHED_SELECT = {
  id: true,
  status: true,
  isBlocked: true,
  scheduledStartAt: true,
  actualCompletedAt: true,
  resolvedAt: true,
  closedAt: true,
  cancelledAt: true,
  estimatedMinutes: true,
  taskTypeId: true,
} as const;

const byName = (a: { name: string | null }, b: { name: string | null }) =>
  (a.name ?? '￿').localeCompare(b.name ?? '￿', 'en', { sensitivity: 'base' });

/**
 * Dashboard 04 (Work and Output; was Tickets). Read-only: every method here only reads.
 *
 * Whose tickets: a ticket belongs to the person it is assigned to (its main
 * owner, Ticket.assignedToId). Team leads and managers see tickets owned by
 * the people below them today. HR and admins see every ticket owned by a
 * non-system person, plus tickets nobody owns yet; with the admin's top-bar
 * department, only that department's people and its unowned tickets.
 */
@Injectable()
export class TicketsInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly availability: InsightsAvailabilityService,
    private readonly timing: TicketTimingService,
  ) {}

  async overview(viewer: any, date?: string): Promise<InsightsEnvelope<TicketsData>> {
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
      // Tickets do not depend on attendance processing: data is always sent.
      data: await this.build(scope, day, today),
    };
  }

  /**
   * Tickets in scope, as a Ticket where clause. Owned tickets follow the
   * shared scope helper's people (userFilter on the owner). Tickets nobody
   * owns are in the company view only: in the whole company, all of them; with
   * a top-bar department, those whose department is that department. A team
   * view counts only tickets its people own.
   */
  ticketWhere(scope: InsightsScope): Record<string, unknown> {
    const owned = { assignedTo: this.scopes.userFilter(scope) };
    if (scope.audience !== 'COMPANY') return owned;
    const unowned = scope.departmentId ? { assignedToId: null, departmentId: scope.departmentId } : { assignedToId: null };
    return { OR: [owned, unowned] };
  }

  private instant(date: string): Date {
    return this.tva.companyInstantAt(date, '00:00') as Date;
  }

  // ── Night Blue: 04 Work and Output ──────────────────────────────────────

  /**
   * GET /insights/tickets/dashboard: six KPIs, six charts, flags and filter
   * choices for one period. Whose numbers: the shared scope helper's people
   * (resolve, then narrow by the Department and Person filters, never wider).
   * Hours belong to the person on the timer row; ticket numbers (Pending
   * Approval, Rework Rate) to the ticket's owner, as ticketWhere() above, plus
   * nobody-owned tickets in the company view when no person is picked.
   * The controller refuses employees (DASHBOARDS.tickets has no SELF reader);
   * if one ever reaches here, their scope is themself only.
   */
  async dashboard(viewer: any, query: WorkDashboardQuery = {}): Promise<InsightsEnvelope<WorkDashboardData>> {
    if (!viewer?.id) throw new BadRequestException();
    const base = await this.scopes.resolve(viewer);
    const noDepartment = query.departmentId === NO_DEPARTMENT_FILTER;
    const scope = this.scopes.narrow(base, { departmentId: noDepartment ? null : query.departmentId, personId: query.personId });
    const period = this.workPeriod(query);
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
      data: await this.buildWork(base, scope, noDepartment, period),
    };
  }

  /** The period picked on the page: Today, a Monday-to-Sunday week, a month, or a financial year (April to March). */
  private workPeriod(query: WorkDashboardQuery): WorkDashboardInput['period'] {
    const today = this.tva.companyToday();
    const kind = query.period ?? 'month';
    const pickDate = () => {
      const date = query.date ? assertBusinessDate(query.date) : today;
      if (date > today) throw new BadRequestException('date cannot be in the future');
      return date;
    };
    if (kind === 'today') {
      const date = pickDate();
      return { kind, key: date, from: date, to: date, until: date };
    }
    if (kind === 'week') {
      const week = reportingWeek(this.tva, pickDate());
      return { kind, key: week.from, from: week.from, to: week.to, until: week.to < today ? week.to : today };
    }
    if (kind === 'month') {
      const month = monthPeriod(this.tva, query.month);
      if (month.isFuture) throw new BadRequestException('month cannot be in the future');
      return { kind, key: month.month, from: month.from, to: month.to, until: month.isCurrent ? month.today : month.to };
    }
    const fy = financialYearPeriod(this.tva, query.fy);
    if (fy.from > fy.today) throw new BadRequestException('fy cannot be in the future');
    return { kind: 'year', key: fy.label, from: fy.from, to: fy.to, until: fy.soFar };
  }

  /**
   * Tickets in scope for the ticket numbers: owned tickets by the owner's
   * scope (and "No department": owners with no department); in the company
   * view with no person picked, nobody-owned tickets too, narrowed by the
   * top-bar and filter departments.
   */
  workTicketWhere(scope: InsightsScope, noDepartment: boolean): Record<string, unknown> {
    const people = this.scopes.userFilter(scope);
    const owned = { assignedTo: noDepartment ? { AND: [people, { departmentId: null }] } : people };
    if (scope.audience !== 'COMPANY' || scope.filter?.personId) return owned;
    const unowned: Array<Record<string, unknown>> = [{ assignedToId: null }];
    if (scope.departmentId) unowned.push({ departmentId: scope.departmentId });
    if (scope.filter?.departmentId) unowned.push({ departmentId: scope.filter.departmentId });
    if (noDepartment) unowned.push({ departmentId: null });
    return { OR: [owned, { AND: unowned }] };
  }

  private async buildWork(
    base: InsightsScope,
    scope: InsightsScope,
    noDepartment: boolean,
    period: WorkDashboardInput['period'],
  ): Promise<WorkDashboardData> {
    const now = this.tva.now();
    const fyPeriod = financialYearPeriod(this.tva, this.tva.financialYear(this.instant(period.until)).label);
    const fy = { label: fyPeriod.label, from: fyPeriod.from, to: fyPeriod.to, months: fyPeriod.months, until: fyPeriod.soFar };
    const loadFrom = fy.from < period.from ? fy.from : period.from;
    const loadTo = fy.until > period.until ? fy.until : period.until;
    const periodStart = this.instant(period.from);
    const periodEnd = this.instant(addDays(period.until, 1));
    const ticketScope = this.workTicketWhere(scope, noDepartment);
    const logScope = noDepartment
      ? { AND: [this.scopes.rowUserFilter(scope), { user: { departmentId: null } }] }
      : this.scopes.rowUserFilter(scope);

    const [logs, review, finished, options] = await Promise.all([
      this.prisma.ticketTimeLog.findMany({
        where: {
          AND: [
            logScope,
            { ownerType: WORKER_OWNER_TYPE, countsAsWork: true },
            { startedAt: { gte: this.instant(loadFrom), lt: this.instant(addDays(loadTo, 1)) } },
          ],
        },
        select: {
          userId: true,
          ticketId: true,
          startedAt: true,
          endedAt: true,
          durationSeconds: true,
          ticket: { select: { taskType: { select: { id: true, name: true, department: { select: { name: true } } } } } },
        },
      }),
      this.prisma.ticket.findMany({
        where: { AND: [ticketScope, { status: 'REVIEW' }] },
        select: { status: true, reviewCycles: { orderBy: { cycleNo: 'desc' }, take: 1, select: { reviewEndedAt: true } } },
      }),
      // Superset: any of the three finish times inside the period; finishedAt() decides.
      this.prisma.ticket.findMany({
        where: {
          AND: [
            ticketScope,
            { status: { in: ['DONE', 'CLOSED'] } },
            {
              OR: [
                { actualCompletedAt: { gte: periodStart, lt: periodEnd } },
                { resolvedAt: { gte: periodStart, lt: periodEnd } },
                { closedAt: { gte: periodStart, lt: periodEnd } },
              ],
            },
          ],
        },
        select: { ...FINISHED_SELECT, reworkCount: true },
      }),
      this.workFilterOptions(base),
    ]);

    // Kinds of work share a name across departments; add the department only when names clash.
    const types = new Map<string, { id: string; name: string; department: string | null }>();
    for (const l of logs as any[]) {
      const t = l.ticket?.taskType;
      if (t) types.set(t.id, { id: t.id, name: t.name, department: t.department?.name ?? null });
    }
    const nameCount = new Map<string, number>();
    for (const t of types.values()) nameCount.set(t.name, (nameCount.get(t.name) ?? 0) + 1);
    const typeOfTicket = new Map<string, { id: string; name: string } | null>();
    for (const l of logs as any[]) {
      const t = l.ticket?.taskType ? types.get(l.ticket.taskType.id)! : null;
      typeOfTicket.set(
        l.ticketId,
        t ? { id: t.id, name: (nameCount.get(t.name) ?? 0) > 1 && t.department ? `${t.name} (${t.department})` : t.name } : null,
      );
    }

    const userIds = [...new Set((logs as any[]).map((l) => l.userId as string))];
    const users = userIds.length
      ? ((await this.prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, department: { select: { id: true, name: true } } },
        })) as Array<{ id: string; department: { id: string; name: string } | null }>)
      : [];
    const departmentOfUser = new Map(users.map((u) => [u.id, u.department ? { id: u.department.id, name: u.department.name } : null]));

    const completed = (finished as Array<TicketRow & { reworkCount: number }>).filter((row) => {
      const at = finishedAt(row);
      return at != null && at.getTime() >= periodStart.getTime() && at.getTime() < periodEnd.getTime();
    });

    return buildWorkDashboard({
      period,
      fy,
      logs: (logs as any[]).map((l) => ({
        userId: l.userId,
        ticketId: l.ticketId,
        startDate: this.tva.companyBusinessDate(l.startedAt),
        seconds: workSeconds(l, now),
        longRunning: !l.endedAt && isLongRunningTimer(l.startedAt, now),
      })),
      workTypeOf: (ticketId) => typeOfTicket.get(ticketId) ?? null,
      departmentOf: (userId) => departmentOfUser.get(userId) ?? null,
      pendingApproval: (review as any[]).filter((t) => isPendingApproval({ status: t.status, latestReviewEndedAt: t.reviewCycles[0]?.reviewEndedAt })).length,
      completed,
      filters: {
        departmentId: noDepartment ? NO_DEPARTMENT_FILTER : scope.filter?.departmentId ?? null,
        personId: scope.filter?.personId ?? null,
        ...options,
      },
    });
  }

  /** Filter choices: active people in the reader's whole (unfiltered) scope, their departments, and "No department" when someone has none. */
  private async workFilterOptions(base: InsightsScope): Promise<Pick<WorkDashboardData['filters'], 'departments' | 'people'>> {
    const users = (await this.prisma.user.findMany({
      where: { ...this.scopes.userFilter(base), isActive: true },
      select: { id: true, name: true, department: { select: { id: true, name: true } } },
    })) as Array<{ id: string; name: string; department: { id: string; name: string } | null }>;
    const departments = new Map<string, { id: string; name: string }>();
    for (const u of users) if (u.department) departments.set(u.department.id, { id: u.department.id, name: u.department.name });
    const list = [...departments.values()].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
    if (users.some((u) => !u.department)) list.push({ id: NO_DEPARTMENT_FILTER, name: EMPTY_GROUP_LABEL.department });
    return {
      departments: list,
      people: users
        .map((u) => ({ id: u.id, name: u.name, departmentId: u.department?.id ?? null }))
        .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })),
    };
  }

  private async build(scope: InsightsScope, date: string, today: string): Promise<TicketsData> {
    const isToday = date === today;
    const inScope = this.ticketWhere(scope);
    const week = reportingWeek(this.tva, date);
    const weeks = Array.from({ length: SENT_BACK_WEEKS }, (_, i) => reportingWeek(this.tva, addDays(week.from, -7 * (SENT_BACK_WEEKS - 1 - i))));
    const planWeeks = weeks.slice(SENT_BACK_WEEKS - PLAN_WEEKS);
    const flowDays = Array.from({ length: FLOW_DAYS }, (_, i) => addDays(date, i - (FLOW_DAYS - 1)));
    const flowStart = this.instant(flowDays[0]);
    const flowEnd = this.instant(addDays(date, 1));
    const finishedFrom = new Date(Math.min(flowStart.getTime(), planWeeks[0].start.getTime(), week.start.getTime()));
    const finishedTo = new Date(Math.max(flowEnd.getTime(), week.end.getTime()));

    const [open, finished, created, sentBack] = await Promise.all([
      isToday
        ? this.prisma.ticket.findMany({ where: { AND: [inScope, { status: { in: [...OPEN_STATUSES] } }] }, select: OPEN_SELECT })
        : Promise.resolve(null),
      // Superset: any of the three finish times inside the window; finishedAt() decides.
      this.prisma.ticket.findMany({
        where: {
          AND: [
            inScope,
            { status: { in: ['DONE', 'CLOSED'] } },
            {
              OR: [
                { actualCompletedAt: { gte: finishedFrom, lt: finishedTo } },
                { resolvedAt: { gte: finishedFrom, lt: finishedTo } },
                { closedAt: { gte: finishedFrom, lt: finishedTo } },
              ],
            },
          ],
        },
        select: FINISHED_SELECT,
      }),
      // New tickets: created in the 14 days, and real work (not waiting for or refused creation approval).
      this.prisma.ticket.findMany({
        where: {
          AND: [
            inScope,
            { createdAt: { gte: flowStart, lt: flowEnd } },
            { status: { not: 'PENDING_APPROVAL' } },
            { approvalState: { not: 'REJECTED' } },
          ],
        },
        select: { createdAt: true },
      }),
      this.prisma.reviewCycleLog.findMany({
        where: {
          decision: SENT_BACK_DECISION,
          reviewEndedAt: { gte: weeks[0].start, lt: weeks[weeks.length - 1].end },
          ticket: inScope,
        },
        select: { reviewEndedAt: true },
      }),
    ]);

    // ── Finished ──────────────────────────────────────────────────────────
    const finishedRows = (finished as Array<TicketRow & { id: string; estimatedMinutes: number | null; taskTypeId: string | null }>)
      .map((row) => ({ row, at: finishedAt(row) }))
      .filter((f): f is { row: (typeof f)['row']; at: Date } => f.at != null);
    const within = (at: Date, start: Date, end: Date) => at.getTime() >= start.getTime() && at.getTime() < end.getTime();
    const finishedThisWeek = finishedRows.filter((f) => within(f.at, week.start, week.end)).length;

    // ── Flow: new and finished per day ────────────────────────────────────
    const flow = flowDays.map((d) => {
      const start = this.instant(d);
      const end = this.instant(addDays(d, 1));
      return {
        date: d,
        created: created.filter((c) => within(c.createdAt, start, end)).length,
        finished: finishedRows.filter((f) => within(f.at, start, end)).length,
      };
    });

    // ── Sent back ─────────────────────────────────────────────────────────
    const sentBackByWeek = weeks.map((w) => ({
      from: w.from,
      to: w.to,
      count: sentBack.filter((c) => c.reviewEndedAt && within(c.reviewEndedAt, w.start, w.end)).length,
    }));
    const sentBackThisWeek = sentBackByWeek[sentBackByWeek.length - 1].count;

    // ── Planned against real ──────────────────────────────────────────────
    const plan = await this.plannedAgainstReal(
      finishedRows.filter((f) => within(f.at, planWeeks[0].start, planWeeks[planWeeks.length - 1].end)).map((f) => f.row),
    );

    // ── What is open now (today only) ─────────────────────────────────────
    let numbers: TicketsData['numbers'] = {
      open: null,
      dueToday: null,
      overdue: null,
      finishedThisWeek,
      waitingForReview: null,
      sentBackThisWeek,
    };
    let steps: StepCounts | null = null;
    let overdue: OverdueTicket[] | null = null;
    let departments: DepartmentLoad[] | null = null;
    let unassignedOpen: number | null = null;

    if (open) {
      const now = this.tva.now();
      const endOfToday = this.instant(addDays(today, 1));
      const config = await this.timing.getSlaConfig();
      const reworkOpen = await this.openReworkTicketIds(open.filter((t) => t.status === 'IN_PROGRESS').map((t) => t.id));
      const counted = open.filter((t) => isOpen(t));
      const answers = counted.map((t) => ({ t, timing: this.timing.getTimingState(t, config, now) }));

      steps = { notStarted: 0, inProgress: 0, waitingForReview: 0, sentBack: 0, blocked: 0 };
      const stepKey = {
        NOT_STARTED: 'notStarted',
        IN_PROGRESS: 'inProgress',
        WAITING_FOR_REVIEW: 'waitingForReview',
        SENT_BACK: 'sentBack',
        BLOCKED: 'blocked',
      } as const;
      for (const t of counted) {
        const step = stepOf(t, reworkOpen.has(t.id));
        if (step) steps[stepKey[step]] += 1;
      }

      overdue = answers
        .filter((a) => a.timing.isOverdue && a.timing.dueAt)
        .map((a) => ({
          id: a.t.id,
          code: a.t.ticketId,
          title: a.t.title,
          owner: a.t.assignedTo ? { id: a.t.assignedTo.id, name: a.t.assignedTo.name } : null,
          department: { id: a.t.department?.id ?? null, name: a.t.department?.name ?? null },
          dueAt: (a.timing.dueAt as Date).toISOString(),
          overdueMinutes: Math.floor(a.timing.overdueMs / 60_000),
        }))
        .sort((a, b) => b.overdueMinutes - a.overdueMinutes || a.code.localeCompare(b.code));

      numbers = {
        ...numbers,
        open: counted.length,
        dueToday: answers.filter((a) => isDueToday(a.t, a.timing, now, endOfToday)).length,
        overdue: overdue.length,
        waitingForReview: counted.filter((t) => t.status === 'REVIEW').length,
      };

      departments = await this.departmentLoad(scope, counted);
      unassignedOpen = scope.audience === 'COMPANY' ? counted.filter((t) => !t.assignedToId).length : null;
    }

    return {
      date,
      today,
      isToday,
      week: { from: week.from, to: week.to },
      numbers,
      flow,
      steps,
      overdue,
      departments,
      unassignedOpen,
      plan: { from: planWeeks[0].from, to: planWeeks[planWeeks.length - 1].to, ...plan },
      sentBackByWeek,
    };
  }

  /** Tickets with a rework cycle still open: a REWORK decision whose rework has not been handed back. */
  private async openReworkTicketIds(ticketIds: string[]): Promise<Set<string>> {
    if (!ticketIds.length) return new Set();
    const rows = await this.prisma.reviewCycleLog.findMany({
      where: { ticketId: { in: ticketIds }, decision: SENT_BACK_DECISION, reworkStartedAt: { not: null }, reworkEndedAt: null },
      select: { ticketId: true },
    });
    return new Set(rows.map((r) => r.ticketId));
  }

  /**
   * Open tickets per department of their owner, next to the people counted
   * in that department: active people of the view (the team's people, or
   * active non-system people in the company view). Unowned tickets are a
   * separate line on the page.
   */
  private async departmentLoad(
    scope: InsightsScope,
    open: Array<{ assignedToId: string | null; assignedTo: { department: { id: string; name: string } | null } | null }>,
  ): Promise<DepartmentLoad[]> {
    const people = await this.prisma.user.findMany({
      where: { ...this.scopes.userFilter(scope), isActive: true },
      select: { id: true, department: { select: { id: true, name: true } } },
    });
    const rows = new Map<string, DepartmentLoad>();
    const rowOf = (dept: DepartmentRef) => {
      const key = dept.id ?? 'none';
      let row = rows.get(key);
      if (!row) {
        row = { id: dept.id, name: dept.name, open: 0, people: 0 };
        rows.set(key, row);
      }
      return row;
    };
    for (const p of people as any[]) rowOf({ id: p.department?.id ?? null, name: p.department?.name ?? null }).people += 1;
    for (const t of open) {
      if (!t.assignedToId) continue;
      const dept = t.assignedTo?.department;
      rowOf({ id: dept?.id ?? null, name: dept?.name ?? null }).open += 1;
    }
    return [...rows.values()].sort(byName);
  }

  /**
   * Planned against real hours by kind of work, for finished tickets.
   * Planned = Ticket.estimatedMinutes (the estimate set when the ticket is
   * made, tickets.service.ts:1265; estimatedTime and actualTime are never
   * written). Real = the owner's productive timer rows on the ticket, whole
   * life, rework included (ownerType ASSIGNEE, countsAsWork true). Tickets
   * without a plan are counted aside; a ticket with a timer row still
   * running, or with no worker time recorded at all, cannot be measured and
   * is left out of both sides (counted aside as unmeasured).
   */
  private async plannedAgainstReal(rows: Array<{ id: string; estimatedMinutes: number | null; taskTypeId: string | null }>) {
    const planned = rows.filter((r) => r.estimatedMinutes != null && r.estimatedMinutes > 0);
    const withoutPlan = rows.length - planned.length;
    if (!planned.length) return { rows: [] as PlanRow[], withoutPlan, unmeasured: 0 };

    const ids = planned.map((r) => r.id);
    const typeIds = [...new Set(planned.map((r) => r.taskTypeId).filter((id): id is string => !!id))];
    const [logs, types] = await Promise.all([
      this.prisma.ticketTimeLog.findMany({
        where: { ticketId: { in: ids }, ownerType: WORKER_OWNER_TYPE, countsAsWork: true },
        select: { ticketId: true, endedAt: true, durationSeconds: true },
      }),
      typeIds.length
        ? this.prisma.taskType.findMany({ where: { id: { in: typeIds } }, select: { id: true, name: true, department: { select: { name: true } } } })
        : Promise.resolve([]),
    ]);

    const seconds = new Map<string, number>();
    const running = new Set<string>();
    for (const log of logs) {
      if (!log.endedAt || log.durationSeconds == null) running.add(log.ticketId);
      else seconds.set(log.ticketId, (seconds.get(log.ticketId) ?? 0) + log.durationSeconds);
    }

    // Kinds of work share a name across departments; add the department only when names clash.
    const nameCount = new Map<string, number>();
    for (const t of types as any[]) nameCount.set(t.name, (nameCount.get(t.name) ?? 0) + 1);
    const typeName = new Map<string, string>(
      (types as any[]).map((t) => [t.id, (nameCount.get(t.name) ?? 0) > 1 && t.department?.name ? `${t.name} (${t.department.name})` : t.name]),
    );

    const groups = new Map<string, PlanRow>();
    let unmeasured = 0;
    for (const r of planned) {
      // No worker time at all is not "took no time": the time was never recorded.
      if (running.has(r.id) || !seconds.has(r.id)) {
        unmeasured += 1;
        continue;
      }
      const key = r.taskTypeId ?? 'none';
      let g = groups.get(key);
      if (!g) {
        g = { taskTypeId: r.taskTypeId, name: r.taskTypeId ? typeName.get(r.taskTypeId) ?? null : null, tickets: 0, plannedMinutes: 0, realMinutes: 0 };
        groups.set(key, g);
      }
      g.tickets += 1;
      g.plannedMinutes += r.estimatedMinutes as number;
      // Seconds for now; turned into whole minutes once per kind below.
      g.realMinutes += seconds.get(r.id) ?? 0;
    }
    const out = [...groups.values()].map((g) => ({ ...g, realMinutes: Math.round(g.realMinutes / 60) }));
    return { rows: out.sort(byName), withoutPlan, unmeasured };
  }
}
