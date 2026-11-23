import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { TicketTimingService } from '../../../../common/services/ticket-timing.service';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { addDays, assertBusinessDate, daysBetween, financialYearPeriod, monthPeriod, reportingWeek } from '../insights-period';
import type { DashboardPeriodKind, DepartmentRef, InsightsEnvelope, SeriesBucket } from '../attendance/attendance-insights.types';
import { EMPTY_GROUP_LABEL, NO_DEPARTMENT_FILTER } from '../insights-shared.definitions';
import type { TicketRow } from '../tickets/tickets.definitions';
import { HOURS_OWNER_TYPE, OPEN_STATUSES, RUNNING_STATUS, isBehind, isOverdueOpen, isRunning, logSeconds, plannedDay } from './projects.definitions';
import type { ProjectsDashboardData } from './projects-insights.types';
import { buildProjectsDashboard, type HoursLog } from './projects-dashboard';

/** Query of GET /insights/projects/dashboard. Every field only narrows or picks a period. */
export interface ProjectsDashboardQuery {
  period?: DashboardPeriodKind;
  date?: string;
  month?: string;
  fy?: string;
  /** A department id, or NO_DEPARTMENT_FILTER for people (and projects) with no department. */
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

const byText = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? '￿').localeCompare(b ?? '￿', 'en', { sensitivity: 'base' });
const byName = (a: { name: string }, b: { name: string }) => byText(a.name, b.name);

/**
 * Dashboard 05 (Projects). Read-only: every method here only reads.
 *
 * Which projects (owner, 23 Nov 2026: "revert to the old rule", the old
 * Business Overview's): projects with a member among the people the reader
 * can see (InsightsScopeService.userFilter, which for team leads and
 * managers is OperationalHierarchyScopeService.visibleUserIds). A company
 * reader (admins, HR) with nothing chosen sees every project; with a
 * department (top bar and/or Department filter) and no person, also that
 * department's projects. See projectsInView.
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
    // No longer read (Active Projects stopped using projectWhereForUser, 23 Nov 2026).
    // Kept so constructor callers (05 and 09 tests) stay unchanged; drop it together with them.
    private readonly access: AccessPolicyService,
  ) {}

  /**
   * Projects in view, as a Project where clause: projects with a member among
   * the people in view (the scope's userFilter, so a team reader's
   * visibleUserIds and the Department/Person filters on them). A company
   * reader with nothing chosen: every project (HR included). A company reader
   * with a department (top bar and/or Department filter) and no person: also
   * the projects of that department.
   */
  private projectsInView(scope: InsightsScope): Record<string, unknown> {
    const filter = scope.filter;
    const departments: Array<{ departmentId: string }> = [];
    if (scope.audience === 'COMPANY') {
      if (scope.departmentId) departments.push({ departmentId: scope.departmentId });
      if (filter?.departmentId) departments.push({ departmentId: filter.departmentId });
      if (!departments.length && !filter?.personId) return {};
    }
    const members = { members: { some: { user: this.scopes.userFilter(scope) } } };
    if (scope.audience !== 'COMPANY' || filter?.personId || !departments.length) return members;
    return { OR: [members, { AND: departments }] };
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
    const noDepartment = query.departmentId === NO_DEPARTMENT_FILTER;
    const scope = this.scopes.narrow(base, { departmentId: noDepartment ? null : query.departmentId, personId: query.personId });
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
      data: await this.buildDashboard(viewer, base, scope, noDepartment, period, now),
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
    noDepartment: boolean,
    period: DashboardPeriod,
    now: Date,
  ): Promise<ProjectsDashboardData> {
    const today = this.tva.companyToday();
    const [logs, projects, options] = await Promise.all([
      this.hoursLogs(scope, noDepartment, period.loadFrom, period.until, now),
      this.activeProjects(viewer, base, scope, noDepartment, today, now),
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
      filters: {
        departmentId: noDepartment ? NO_DEPARTMENT_FILTER : scope.filter?.departmentId ?? null,
        personId: scope.filter?.personId ?? null,
        ...options,
      },
    };
  }

  /**
   * Elapsed Hours timer rows of the people in scope that started between
   * `from` and `until` (company days): ASSIGNEE, countsAsWork = true, a
   * running row counted to now (ticket-ledger.service.ts:478-493).
   * "No department" adds "person has no department" on top of the scope (AND).
   */
  private async hoursLogs(scope: InsightsScope, noDepartment: boolean, from: string, until: string, now: Date): Promise<HoursLog[]> {
    const rows = (await this.prisma.ticketTimeLog.findMany({
      where: {
        AND: [
          this.scopes.rowUserFilter(scope),
          ...(noDepartment ? [{ user: { departmentId: null } }] : []),
          {
            ownerType: HOURS_OWNER_TYPE,
            countsAsWork: true,
            startedAt: { gte: this.tva.companyInstantAt(from, '00:00') as Date, lt: this.tva.companyInstantAt(addDays(until, 1), '00:00') as Date },
          },
        ],
      },
      select: { userId: true, startedAt: true, endedAt: true, durationSeconds: true, ticket: { select: { projectId: true } } },
    })) as Array<{ userId: string; startedAt: Date; endedAt: Date | null; durationSeconds: number | null; ticket: { projectId: string | null } | null }>;
    return rows.map((r) => ({
      userId: r.userId,
      projectId: r.ticket?.projectId ?? null,
      businessDate: this.tva.companyBusinessDate(r.startedAt),
      seconds: logSeconds(r, now),
      startedAt: r.startedAt,
      endedAt: r.endedAt,
    }));
  }

  /**
   * The Active Projects selection: ACTIVE projects in view (projectsInView,
   * on the filtered scope: the Department and Person filters narrow the
   * people in view). "No department" adds "project has no department" on top
   * (AND). Null when the Person filter names someone outside the reader's
   * scope (nothing matches).
   *
   * Active Projects = the projects this selects that are running today
   * (isRunning: no start day, or a start day today or earlier). The one
   * selection for every dashboard that shows Active Projects (05, and
   * Business Overview 09), so both give the same number. `viewer` is kept
   * for the callers' signature; the rule reads only the scopes.
   */
  async activeProjectsWhere(
    viewer: any,
    base: InsightsScope,
    scope: InsightsScope,
    noDepartment = false,
  ): Promise<{ AND: Record<string, unknown>[] } | null> {
    const personId = scope.filter?.personId;
    if (personId) {
      const inScope = await this.prisma.user.count({ where: { AND: [this.scopes.userFilter(base), { id: personId }] } });
      if (!inScope) return null;
    }
    const where: Record<string, unknown>[] = [this.projectsInView(scope), { status: RUNNING_STATUS }];
    if (noDepartment) where.push({ departmentId: null });
    return { AND: where };
  }

  /** The projects activeProjectsWhere selects, with what the dashboard counts about each. */
  private async activeProjects(viewer: any, base: InsightsScope, scope: InsightsScope, noDepartment: boolean, today: string, now: Date) {
    const where = await this.activeProjectsWhere(viewer, base, scope, noDepartment);
    if (!where) return [];
    const projects = (await this.prisma.project.findMany({
      where,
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

  /**
   * Overdue open tickets per project (isOverdueOpen); tickets of system
   * accounts left out. Only open tickets are read (OPEN_STATUSES, the list
   * isOpen checks): finished and cancelled work is never loaded.
   */
  private async overdueByProject(projectIds: string[], now: Date): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (!projectIds.length) return out;
    const tickets = await this.prisma.ticket.findMany({
      where: {
        projectId: { in: projectIds },
        status: { in: [...OPEN_STATUSES] },
        OR: [{ assignedToId: null }, { assignedTo: { isSystemAccount: false } }],
      },
      select: TICKET_SELECT,
    });
    const config = await this.timing.getSlaConfig();
    for (const t of tickets as Array<TicketRow & { projectId: string }>) {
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

  /** Filter choices: active people in the reader's whole (unfiltered) scope, their departments, and "No department" when someone has none. */
  private async filterOptions(base: InsightsScope): Promise<Pick<ProjectsDashboardData['filters'], 'departments' | 'people'>> {
    const users = (await this.prisma.user.findMany({
      where: { ...this.scopes.userFilter(base), isActive: true },
      select: { id: true, name: true, department: { select: { id: true, name: true } } },
    })) as Array<{ id: string; name: string; department: { id: string; name: string } | null }>;
    const departments = new Map<string, DepartmentRef>();
    for (const u of users) if (u.department) departments.set(u.department.id, { id: u.department.id, name: u.department.name });
    const list = [...departments.values()].sort((a, b) => byText(a.name, b.name));
    if (users.some((u) => !u.department)) list.push({ id: NO_DEPARTMENT_FILTER, name: EMPTY_GROUP_LABEL.department });
    return {
      departments: list,
      people: users.map((u) => ({ id: u.id, name: u.name, departmentId: u.department?.id ?? null })).sort(byName),
    };
  }
}
