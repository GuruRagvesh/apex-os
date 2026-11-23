import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { addDays, assertBusinessDate, financialYearPeriod, monthPeriod, reportingWeek } from '../insights-period';
import { EMPTY_GROUP_LABEL, NO_DEPARTMENT_FILTER, countLongRunningTimers } from '../insights-shared.definitions';
import { buildWorkDashboard, type WorkDashboardInput } from './tickets-dashboard';
import type { Audience, InsightsEnvelope } from '../attendance/attendance-insights.types';
import { WORKER_OWNER_TYPE, finishedAt, isPendingApproval, workSeconds, type TicketRow } from './tickets.definitions';
import type { WorkDashboardData, WorkPeriodKind } from './tickets-insights.types';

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

const FINISHED_SELECT = {
  id: true,
  status: true,
  isBlocked: true,
  scheduledStartAt: true,
  actualCompletedAt: true,
  resolvedAt: true,
  closedAt: true,
  cancelledAt: true,
  reworkCount: true,
} as const;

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
  ) {}

  private instant(date: string): Date {
    return this.tva.companyInstantAt(date, '00:00') as Date;
  }

  /**
   * GET /insights/tickets/dashboard: six KPIs, six charts, flags and filter
   * choices for one period. Whose numbers: the shared scope helper's people
   * (resolve, then narrow by the Department and Person filters, never wider).
   * Hours belong to the person on the timer row; ticket numbers (Pending
   * Approval, Rework Rate) to the ticket's owner, plus nobody-owned tickets
   * in the company view when no person is picked (workTicketWhere).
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
    const periodStart = this.instant(period.from);
    const periodEnd = this.instant(addDays(period.until, 1));
    const ticketScope = this.workTicketWhere(scope, noDepartment);
    const logScope = noDepartment
      ? { AND: [this.scopes.rowUserFilter(scope), { user: { departmentId: null } }] }
      : this.scopes.rowUserFilter(scope);
    const work = { ownerType: WORKER_OWNER_TYPE, countsAsWork: true };

    const [logs, monthSeconds, review, finished, options] = await Promise.all([
      // The period's rows only, with what the charts group by.
      this.prisma.ticketTimeLog.findMany({
        where: { AND: [logScope, work, { startedAt: { gte: periodStart, lt: periodEnd } }] },
        select: {
          userId: true,
          ticketId: true,
          startedAt: true,
          endedAt: true,
          durationSeconds: true,
          ticket: { select: { taskType: { select: { id: true, name: true, department: { select: { name: true } } } } } },
        },
      }),
      this.monthSeconds(logScope, work, fy, now),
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
        select: FINISHED_SELECT,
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
      })),
      longRunningTimers: countLongRunningTimers(logs as Array<{ startedAt: Date; endedAt: Date | null }>, now),
      monthSeconds,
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

  /**
   * Hours by Month without loading a year of rows: per month of the financial
   * year reached so far, the database sums the closed rows' durationSeconds
   * (rows placed by startedAt, company time), and only the running rows
   * (endedAt null, counted to now) are read. Same numbers as summing
   * workSeconds() over every row.
   */
  private async monthSeconds(
    logScope: Record<string, unknown>,
    work: Record<string, unknown>,
    fy: WorkDashboardInput['fy'],
    now: Date,
  ): Promise<Record<string, number>> {
    const months = fy.months.filter((key) => `${key}-01` <= fy.until);
    if (!months.length) return {};
    const yearStart = this.instant(`${months[0]}-01`);
    const yearEnd = this.instant(addDays(fy.until, 1));
    const bounds = months.map((key, i) => ({
      key,
      from: this.instant(`${key}-01`),
      to: i + 1 < months.length ? this.instant(`${months[i + 1]}-01`) : yearEnd,
    }));
    const [closed, running] = await Promise.all([
      Promise.all(
        bounds.map((b) =>
          this.prisma.ticketTimeLog.aggregate({
            where: { AND: [logScope, work, { endedAt: { not: null } }, { startedAt: { gte: b.from, lt: b.to } }] },
            _sum: { durationSeconds: true },
          }),
        ),
      ),
      this.prisma.ticketTimeLog.findMany({
        where: { AND: [logScope, work, { endedAt: null }, { startedAt: { gte: yearStart, lt: yearEnd } }] },
        select: { startedAt: true, endedAt: true, durationSeconds: true },
      }),
    ]);
    const out: Record<string, number> = {};
    bounds.forEach((b, i) => {
      out[b.key] = closed[i]._sum.durationSeconds ?? 0;
    });
    for (const row of running) {
      const key = this.tva.companyBusinessDate(row.startedAt).slice(0, 7);
      if (key in out) out[key] += workSeconds(row, now);
    }
    return out;
  }

  /** Filter choices: active people in the reader's whole (unfiltered) scope, their departments, and "No department" when someone has none. */
  private async workFilterOptions(base: InsightsScope): Promise<Pick<WorkDashboardData['filters'], 'departments' | 'people'>> {
    const users = (await this.prisma.user.findMany({
      where: { AND: [this.scopes.userFilter(base), { isActive: true }] },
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
}
