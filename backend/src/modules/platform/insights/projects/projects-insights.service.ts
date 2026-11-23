import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { TicketTimingService } from '../../../../common/services/ticket-timing.service';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { addDays, assertBusinessDate, daysBetween, financialYearPeriod, monthPeriod, reportingWeek } from '../insights-period';
import type { Audience, DashboardPeriodKind, DepartmentRef, InsightsEnvelope, SeriesBucket } from '../attendance/attendance-insights.types';
import { isOpen, type TicketRow } from '../tickets/tickets.definitions';
import {
  DUE_SOON_DAYS,
  FINISHED_LATE_REASON,
  FINISHED_STATUS,
  FINISHED_THIS_YEAR_REASON,
  HOURS_OWNER_TYPE,
  ON_HOLD_STATUS,
  RUNNING_STATUS,
  countsForProgress,
  currentStage,
  daysFrom,
  endPassed,
  isBehind,
  isOverdueOpen,
  isRunning,
  isTicketDone,
  logSeconds,
  plannedDay,
  stagesDone,
} from './projects.definitions';
import type { ProjectsDashboardData, ProjectsData } from './projects-insights.types';
import { buildProjectsDashboard, type HoursLog } from './projects-dashboard';

/** Query of GET /insights/projects/dashboard. Every field only narrows or picks a period. */
export interface ProjectsDashboardQuery {
  period?: DashboardPeriodKind;
  date?: string;
  month?: string;
  fy?: string;
  departmentId?: string;
  personId?: string;
}

interface DashboardPeriod {
  kind: DashboardPeriodKind;
  key: string;
  /** KPI span: from .. until. */
  from: string;
  to: string;
  until: string;
  series: { bucket: SeriesBucket; keys: string[] };
  /** First day of timer rows to read (chart 1 on Today covers the week so far). */
  loadFrom: string;
}

/**
 * Ticket fields: what the server timing rule reads (the same list dashboard
 * 04 selects, tickets-insights.service.ts OPEN_SELECT, and
 * dashboard.service.ts countOverdueTickets) plus what "finished" reads.
 */
const TICKET_SELECT = {
  id: true,
  projectId: true,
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
} as const;

const PROJECT_SELECT = {
  id: true,
  projectId: true,
  name: true,
  status: true,
  startDate: true,
  endDate: true,
  department: { select: { id: true, name: true } },
  stages: {
    select: { id: true, name: true, order: true, status: true, endDate: true },
    orderBy: [{ order: 'asc' as const }, { createdAt: 'asc' as const }],
  },
  members: { select: { role: true, user: { select: { id: true, name: true, isActive: true, isSystemAccount: true } } } },
} satisfies Prisma.ProjectSelect;

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

const byText = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? '￿').localeCompare(b ?? '￿', 'en', { sensitivity: 'base' });
const byName = (a: { name: string }, b: { name: string }) => byText(a.name, b.name);

/**
 * Dashboard 05 (Projects). Read-only: every method here only reads.
 *
 * Which projects: the same rule as the Projects screens
 * (AccessPolicyService.projectWhereForUser, which only reads
 * managerDeptAccess). Team leads and managers: projects of the departments
 * they look after, plus projects they are a member of. Admins: every project,
 * or with the top-bar department, that department's projects plus the ones
 * they are a member of. HR (a flag, not an admin): every project; the Projects
 * screen would show HR only their own projects, but the insights company view
 * is the whole company.
 *
 * A project's tickets are all tickets linked to it (Ticket.projectId),
 * whoever owns them, except tickets owned by system accounts (dashboard 04
 * never counts those either).
 */
@Injectable()
export class ProjectsInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly availability: InsightsAvailabilityService,
    private readonly timing: TicketTimingService,
    private readonly access: AccessPolicyService,
  ) {}

  async overview(viewer: any): Promise<InsightsEnvelope<ProjectsData>> {
    const scope = this.scopes.assertTeamOrCompany(await this.scopes.resolve(viewer));
    const processing = await this.availability.processing();
    const audience: Audience = {
      kind: scope.audience,
      departmentId: scope.audience === 'COMPANY' ? scope.departmentId : null,
      currentReportsOnly: false,
    };
    const now = this.tva.now();
    return {
      processing,
      audience,
      generatedAt: now.toISOString(),
      // Projects do not depend on attendance processing: data is always sent.
      data: await this.build(viewer, scope, now),
    };
  }

  /** Projects in view, as a Project where clause. */
  async projectWhere(viewer: any, scope: InsightsScope): Promise<Record<string, unknown>> {
    const role = typeof viewer?.role === 'string' ? viewer.role : viewer?.role?.name ?? '';
    // HR without an admin role: the whole company (the Projects rule would give only their own).
    if (scope.audience === 'COMPANY' && !ADMIN_ROLES.includes(role)) return {};
    return this.access.projectWhereForUser(viewer);
  }

  /**
   * The Night Blue dashboard (GET /insights/projects/dashboard): six KPIs and
   * six charts. Employees see only their own hours and the projects they are
   * a member of (the Projects screens' rule). The Department and Person
   * filters narrow the reader's scope, never widen it.
   */
  async dashboard(viewer: any, query: ProjectsDashboardQuery = {}): Promise<InsightsEnvelope<ProjectsDashboardData>> {
    if (!viewer?.id) throw new BadRequestException();
    const base = await this.scopes.resolve(viewer);
    const scope = this.scopes.narrow(base, { departmentId: query.departmentId, personId: query.personId });
    const period = this.dashboardPeriod(query);
    const processing = await this.availability.processing();
    const now = this.tva.now();
    return {
      processing,
      audience: {
        kind: scope.audience,
        departmentId: scope.audience === 'COMPANY' ? scope.departmentId : null,
        currentReportsOnly: scope.audience === 'TEAM',
      },
      generatedAt: now.toISOString(),
      // Ticket timers and projects do not depend on attendance processing: data is always sent.
      data: await this.buildDashboard(viewer, base, scope, period, now),
    };
  }

  /** Today, This week, This month or This year (April to March); weeks Monday to Sunday, company time. */
  private dashboardPeriod(query: ProjectsDashboardQuery): DashboardPeriod {
    const today = this.tva.companyToday();
    const kind = query.period ?? 'year';
    const pickDate = () => {
      const date = query.date ? assertBusinessDate(query.date) : today;
      if (date > today) throw new BadRequestException('date cannot be in the future');
      return date;
    };
    if (kind === 'today' || kind === 'week') {
      const date = pickDate();
      const week = reportingWeek(this.tva, date);
      const series = { bucket: 'day' as const, keys: daysBetween(week.from, week.to) };
      if (kind === 'today') return { kind, key: date, from: date, to: date, until: date, series, loadFrom: week.from };
      const until = week.to < today ? week.to : today;
      return { kind, key: week.from, from: week.from, to: week.to, until, series, loadFrom: week.from };
    }
    if (kind === 'month') {
      const period = monthPeriod(this.tva, query.month);
      if (period.isFuture) throw new BadRequestException('month cannot be in the future');
      const until = period.isCurrent ? period.today : period.to;
      return { kind, key: period.month, from: period.from, to: period.to, until, series: { bucket: 'day', keys: period.days }, loadFrom: period.from };
    }
    const period = financialYearPeriod(this.tva, query.fy);
    if (period.from > period.today) throw new BadRequestException('fy cannot be in the future');
    return {
      kind: 'year',
      key: period.label,
      from: period.from,
      to: period.to,
      until: period.soFar,
      series: { bucket: 'month', keys: period.months },
      loadFrom: period.from,
    };
  }

  private async buildDashboard(
    viewer: any,
    base: InsightsScope,
    scope: InsightsScope,
    period: DashboardPeriod,
    now: Date,
  ): Promise<ProjectsDashboardData> {
    const today = this.tva.companyToday();
    const [logs, projects, options] = await Promise.all([
      this.hoursLogs(scope, period.loadFrom, period.until, now),
      this.activeProjects(viewer, base, scope, today, now),
      this.filterOptions(base),
    ]);
    const departments = await this.departmentsOf([...new Set(logs.map((l) => l.userId))]);
    const built = buildProjectsDashboard({
      ...period,
      today,
      now,
      logs,
      departmentOf: (userId) => departments.get(userId) ?? { id: null, name: null },
      projects,
    });
    return {
      ...built,
      filters: { departmentId: scope.filter?.departmentId ?? null, personId: scope.filter?.personId ?? null, ...options },
    };
  }

  /**
   * Elapsed Hours timer rows of the people in scope that started between
   * `from` and `until` (company days): ASSIGNEE, countsAsWork = true, a
   * running row counted to now (ticket-ledger.service.ts:478-493).
   */
  private async hoursLogs(scope: InsightsScope, from: string, until: string, now: Date): Promise<HoursLog[]> {
    const rows = (await this.prisma.ticketTimeLog.findMany({
      where: {
        ...this.scopes.rowUserFilter(scope),
        ownerType: HOURS_OWNER_TYPE,
        countsAsWork: true,
        startedAt: { gte: this.tva.companyInstantAt(from, '00:00') as Date, lt: this.tva.companyInstantAt(addDays(until, 1), '00:00') as Date },
      },
      select: { userId: true, startedAt: true, endedAt: true, durationSeconds: true, ticket: { select: { projectId: true } } },
    })) as Array<{ userId: string; startedAt: Date; endedAt: Date | null; durationSeconds: number | null; ticket: { projectId: string | null } | null }>;
    return rows.map((r) => ({
      userId: r.userId,
      projectId: r.ticket?.projectId ?? null,
      businessDate: this.tva.companyBusinessDate(r.startedAt),
      seconds: logSeconds(r, now),
      running: r.endedAt == null,
      startedAt: r.startedAt,
    }));
  }

  /**
   * ACTIVE projects in view (the Projects screens' rule, projectWhere),
   * narrowed by the Department filter (the project's department) and the
   * Person filter (projects the person is a member of; a person outside the
   * reader's scope matches nothing).
   */
  private async activeProjects(viewer: any, base: InsightsScope, scope: InsightsScope, today: string, now: Date) {
    const where: Record<string, unknown>[] = [await this.projectWhere(viewer, base), { status: RUNNING_STATUS }];
    const filter = scope.filter;
    if (filter?.departmentId) where.push({ departmentId: filter.departmentId });
    if (filter?.personId) {
      const inScope = await this.prisma.user.count({ where: { AND: [this.scopes.userFilter(base), { id: filter.personId }] } });
      if (!inScope) return [];
      where.push({ members: { some: { userId: filter.personId } } });
    }
    const projects = (await this.prisma.project.findMany({
      where: { AND: where },
      select: { id: true, status: true, startDate: true, endDate: true, createdAt: true, department: { select: { id: true, name: true } } },
    })) as Array<{
      id: string;
      status: string;
      startDate: Date | null;
      endDate: Date | null;
      createdAt: Date;
      department: { id: string; name: string } | null;
    }>;
    const running = projects.filter((p) => isRunning(p, today));
    const overdue = await this.overdueByProject(running.map((p) => p.id), now);
    return projects.map((p) => ({
      id: p.id,
      department: { id: p.department?.id ?? null, name: p.department?.name ?? null },
      running: isRunning(p, today),
      behind: isBehind(p, overdue.get(p.id) ?? 0, today),
      activeFrom: plannedDay(p.startDate) ?? this.tva.companyBusinessDate(p.createdAt),
    }));
  }

  /** Overdue open tickets per project: the overview's test (isOverdueOpen); tickets of system accounts left out. */
  private async overdueByProject(projectIds: string[], now: Date): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (!projectIds.length) return out;
    const tickets = await this.prisma.ticket.findMany({
      where: { projectId: { in: projectIds }, OR: [{ assignedToId: null }, { assignedTo: { isSystemAccount: false } }] },
      select: TICKET_SELECT,
    });
    const config = await this.timing.getSlaConfig();
    for (const t of tickets as Array<TicketRow & { projectId: string }>) {
      if (!countsForProgress(t) || !isOpen(t)) continue;
      if (isOverdueOpen(t, this.timing.getTimingState(t, config, now))) out.set(t.projectId, (out.get(t.projectId) ?? 0) + 1);
    }
    return out;
  }

  /** Department of each person on a timer row. */
  private async departmentsOf(userIds: string[]): Promise<Map<string, DepartmentRef>> {
    if (!userIds.length) return new Map();
    const users = (await this.prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, department: { select: { id: true, name: true } } },
    })) as Array<{ id: string; department: { id: string; name: string } | null }>;
    return new Map(users.map((u) => [u.id, { id: u.department?.id ?? null, name: u.department?.name ?? null }]));
  }

  /** Filter choices: active people in the reader's whole (unfiltered) scope, and their departments. */
  private async filterOptions(base: InsightsScope): Promise<Pick<ProjectsDashboardData['filters'], 'departments' | 'people'>> {
    const users = (await this.prisma.user.findMany({
      where: { ...this.scopes.userFilter(base), isActive: true },
      select: { id: true, name: true, department: { select: { id: true, name: true } } },
    })) as Array<{ id: string; name: string; department: { id: string; name: string } | null }>;
    const departments = new Map<string, DepartmentRef>();
    for (const u of users) if (u.department) departments.set(u.department.id, { id: u.department.id, name: u.department.name });
    return {
      departments: [...departments.values()].sort((a, b) => byText(a.name, b.name)),
      people: users.map((u) => ({ id: u.id, name: u.name, departmentId: u.department?.id ?? null })).sort(byName),
    };
  }

  private async build(viewer: any, scope: Exclude<InsightsScope, { audience: 'SELF' }>, now: Date): Promise<ProjectsData> {
    const today = this.tva.companyToday();
    const month = monthPeriod(this.tva);
    const fy = financialYearPeriod(this.tva);
    const week = reportingWeek(this.tva, today);
    const inView = await this.projectWhere(viewer, scope);

    const [projects, finishedCount] = await Promise.all([
      this.prisma.project.findMany({
        where: { AND: [inView, { status: { in: [RUNNING_STATUS, ON_HOLD_STATUS] } }] },
        select: PROJECT_SELECT,
      }),
      this.prisma.project.count({ where: { AND: [inView, { status: FINISHED_STATUS }] } }),
    ]);

    const running = (projects as any[]).filter((p) => isRunning(p, today)).sort(byName);
    const onHold = (projects as any[]).filter((p) => p.status === ON_HOLD_STATUS).length;
    const notStartedYet = (projects as any[]).filter((p) => p.status === RUNNING_STATUS && !isRunning(p, today)).length;

    const tickets = running.length
      ? await this.prisma.ticket.findMany({
          where: {
            projectId: { in: running.map((p) => p.id) },
            OR: [{ assignedToId: null }, { assignedTo: { isSystemAccount: false } }],
          },
          select: TICKET_SELECT,
        })
      : [];

    // ── Per project: done, counted, open, overdue ─────────────────────────
    const config = await this.timing.getSlaConfig();
    const per = new Map<string, { done: number; of: number; open: number; overdue: number }>();
    for (const p of running) per.set(p.id, { done: 0, of: 0, open: 0, overdue: 0 });
    let ticketsLeftOut = 0;
    for (const t of tickets as Array<TicketRow & { projectId: string }>) {
      const row = per.get(t.projectId);
      if (!row) continue;
      if (!countsForProgress(t)) {
        ticketsLeftOut += 1;
        continue;
      }
      row.of += 1;
      if (isTicketDone(t)) row.done += 1;
      if (isOpen(t)) {
        row.open += 1;
        if (isOverdueOpen(t, this.timing.getTimingState(t, config, now))) row.overdue += 1;
      }
    }

    const ref = (p: any) => ({ id: p.id, code: p.projectId, name: p.name });
    const behind = (p: any) => isBehind(p, per.get(p.id)?.overdue ?? 0, today);
    const behindCount = running.filter(behind).length;

    // ── Due soon ──────────────────────────────────────────────────────────
    const until = addDays(today, DUE_SOON_DAYS - 1);
    const dueSoon = running
      .map((p) => ({ p, end: plannedDay(p.endDate) }))
      .filter((x): x is { p: any; end: string } => x.end != null && x.end >= today && x.end <= until)
      .sort((a, b) => a.end.localeCompare(b.end) || byName(a.p, b.p))
      .map(({ p, end }) => ({ ...ref(p), endDate: end, behind: behind(p) }));

    // ── Taking longer than planned ────────────────────────────────────────
    const pastEnd = running
      .filter((p) => endPassed(p, today))
      .map((p) => {
        const end = plannedDay(p.endDate) as string;
        return { ...ref(p), endDate: end, daysPast: daysFrom(end, today) };
      })
      .sort((a, b) => b.daysPast - a.daysPast || byName(a, b));
    const withEnd = running.filter((p) => plannedDay(p.endDate) != null).length;

    // ── People ────────────────────────────────────────────────────────────
    let membersLeftOut = 0;
    const members = running.map((p) => {
      const people: Array<{ id: string; name: string; role: string }> = [];
      for (const m of p.members as any[]) {
        if (!m.user || !m.user.isActive || m.user.isSystemAccount) {
          membersLeftOut += 1;
          continue;
        }
        people.push({ id: m.user.id, name: m.user.name, role: m.role });
      }
      return { ...ref(p), people: people.sort(byName) };
    });

    const endThisMonth = running.filter((p) => {
      const end = plannedDay(p.endDate);
      return end != null && end >= month.from && end <= month.to;
    }).length;

    return {
      today,
      month: { from: month.from, to: month.to },
      year: { label: fy.label, from: fy.from, to: fy.to },
      numbers: {
        running: running.length,
        onTrack: running.length - behindCount,
        behind: behindCount,
        endThisMonth,
        openTickets: [...per.values()].reduce((sum, r) => sum + r.open, 0),
        finishedThisYear: null,
      },
      finishedThisYearReason: FINISHED_THIS_YEAR_REASON,
      notRunning: { onHold, notStartedYet },
      progress: running.map((p) => ({ ...ref(p), done: per.get(p.id)!.done, of: per.get(p.id)!.of })),
      ticketsLeftOut,
      dueSoon: { until, weekTo: week.to, nextWeekTo: addDays(week.to, 7), rows: dueSoon },
      stages: running.map((p) => {
        const step = currentStage(p.stages as any[]);
        return {
          ...ref(p),
          department: { id: p.department?.id ?? null, name: p.department?.name ?? null },
          stage: step ? { name: step.name, endDate: plannedDay(step.endDate) } : null,
          stepsDone: stagesDone(p.stages),
          steps: p.stages.length,
          endDate: plannedDay(p.endDate),
          behind: behind(p),
        };
      }),
      overdueWork: running
        .filter((p) => per.get(p.id)!.overdue > 0)
        .map((p) => ({ ...ref(p), overdue: per.get(p.id)!.overdue, open: per.get(p.id)!.open }))
        .sort((a, b) => b.overdue - a.overdue || byName(a, b)),
      late: {
        pastEnd,
        notPast: withEnd - pastEnd.length,
        noEndDate: running.length - withEnd,
        finished: finishedCount,
        finishedReason: FINISHED_LATE_REASON,
      },
      members,
      membersLeftOut,
    };
  }
}
