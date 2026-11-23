import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { NO_DEPARTMENT_FILTER } from '../insights-shared.definitions';
import { addDays, assertBusinessDate, financialYearPeriod, monthPeriod, reportingWeek } from '../insights-period';
import { ProjectsInsightsService } from '../projects/projects-insights.service';
import type { Audience, DashboardPeriodKind, DepartmentRef, InsightsEnvelope } from '../attendance/attendance-insights.types';
import { WORKER_OWNER_TYPE } from '../tickets/tickets.definitions';
import { RUNNING_STATUS } from '../projects/projects.definitions';
import type { CompanyDashboardData } from './company-insights.types';
import { buildCompanyDashboard } from './company-dashboard';
import { latestCycles } from './company.definitions';

/** Query of GET /insights/company/dashboard. Every field only narrows or picks a period. */
export interface CompanyDashboardQuery {
  period?: DashboardPeriodKind;
  date?: string;
  month?: string;
  fy?: string;
  /** A department id, or NO_DEPARTMENT_FILTER for "No department". */
  departmentId?: string;
  personId?: string;
}

const byDepartmentName = (a: DepartmentRef, b: DepartmentRef) =>
  (a.name ?? '￿').localeCompare(b.name ?? '￿', 'en', { sensitivity: 'base' });
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

/**
 * Dashboard 09 (Business Overview), GET /insights/company/dashboard.
 * Read-only. Counts its numbers from stored rows, all through the shared
 * scope helper, with the same selections as the dashboards that own them:
 * Total Hours as 04 and 05, Pending Approval as 04, Active Projects as 05.
 */
@Injectable()
export class CompanyInsightsService {
  constructor(
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly availability: InsightsAvailabilityService,
    private readonly projects: ProjectsInsightsService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Total Hours from ticket_time_logs of the people in view, Pending Approval
   * from tickets they own (plus, for a company reader, tickets nobody owns),
   * Active Projects by dashboard 05's selection. "No department"
   * (NO_DEPARTMENT_FILTER) only narrows: "department is empty" is added with
   * AND on top of the reader's scope.
   */
  async dashboard(viewer: any, query: CompanyDashboardQuery = {}): Promise<InsightsEnvelope<CompanyDashboardData>> {
    const base = await this.scopes.resolve(viewer);
    const noDepartment = query.departmentId === NO_DEPARTMENT_FILTER;
    const scope = this.scopes.narrow(base, { departmentId: noDepartment ? null : query.departmentId, personId: query.personId });
    const period = this.dashboardPeriod(query);
    const processing = await this.availability.processing();
    const audience: Audience = {
      kind: scope.audience,
      departmentId: scope.audience === 'COMPANY' ? scope.departmentId : null,
      currentReportsOnly: scope.audience === 'TEAM',
    };
    const now = this.tva.now();
    const start = this.tva.companyInstantAt(period.from, '00:00') as Date;
    const end = this.tva.companyInstantAt(addDays(period.until, 1), '00:00') as Date;
    const logScope = noDepartment
      ? { AND: [this.scopes.rowUserFilter(scope), { user: { departmentId: null } }] }
      : this.scopes.rowUserFilter(scope);

    const [logs, projects, reviewTickets, options] = await Promise.all([
      this.prisma.ticketTimeLog.findMany({
        where: { AND: [logScope, { ownerType: WORKER_OWNER_TYPE, countsAsWork: true }, { startedAt: { gte: start, lt: end } }] },
        select: { startedAt: true, endedAt: true, durationSeconds: true, ticket: { select: { project: { select: { id: true, name: true } } } } },
      }),
      this.activeProjects(viewer, base, scope, noDepartment),
      this.prisma.ticket.findMany({
        where: { AND: [this.reviewTicketWhere(scope, noDepartment), { status: 'REVIEW' as any }] },
        select: {
          id: true,
          status: true,
          reviewStartedAt: true,
          submittedAt: true,
          assignedToId: true,
          department: { select: { id: true, name: true } },
          assignedTo: { select: { department: { select: { id: true, name: true } } } },
        },
      }),
      this.filterOptions(base),
    ]);
    const cycles = reviewTickets.length
      ? await this.prisma.reviewCycleLog.findMany({
          where: { ticketId: { in: reviewTickets.map((t) => t.id) } },
          select: { ticketId: true, cycleNo: true, decision: true, reviewStartedAt: true },
        })
      : [];
    const latest = latestCycles(cycles);

    const built = buildCompanyDashboard({
      period,
      now,
      today: this.tva.companyToday(),
      elapsedSeconds: (from) => this.tva.elapsedSeconds(from, now),
      projects: projects.map((p) => ({ status: String(p.status), startDate: p.startDate, endDate: p.endDate })),
      logs: logs.map((l) => ({ startedAt: l.startedAt, endedAt: l.endedAt, durationSeconds: l.durationSeconds, project: l.ticket?.project ?? null })),
      reviewTickets: reviewTickets.map((t) => {
        // The owner's department; a ticket nobody owns falls back to its own department.
        const department = t.assignedToId ? t.assignedTo?.department ?? null : t.department;
        return {
          status: String(t.status),
          reviewStartedAt: t.reviewStartedAt,
          submittedAt: t.submittedAt,
          latestCycle: latest.get(t.id) ?? null,
          department: { id: department?.id ?? null, name: department?.name ?? null },
        };
      }),
    });

    return {
      processing,
      audience,
      generatedAt: now.toISOString(),
      // Tickets and projects do not depend on attendance processing: data is always sent.
      data: {
        ...built,
        filters: {
          departmentId: noDepartment ? NO_DEPARTMENT_FILTER : scope.filter?.departmentId ?? null,
          personId: scope.filter?.personId ?? null,
          ...options,
        },
      },
    };
  }

  /**
   * Tickets in view for Pending Approval: dashboard 04's rule
   * (TicketsInsightsService.workTicketWhere). Owned by a person in view
   * (Ticket.assignedToId); a company reader with no person chosen also sees
   * tickets nobody owns, narrowed by the top-bar and chosen department of
   * the ticket itself.
   */
  private reviewTicketWhere(scope: InsightsScope, noDepartment: boolean): Record<string, unknown> {
    const people = this.scopes.userFilter(scope);
    const owned = { assignedTo: noDepartment ? { AND: [people, { departmentId: null }] } : people };
    if (scope.audience !== 'COMPANY' || scope.filter?.personId) return owned;
    const unowned: Array<Record<string, unknown>> = [{ assignedToId: null }];
    if (scope.departmentId) unowned.push({ departmentId: scope.departmentId });
    if (scope.filter?.departmentId) unowned.push({ departmentId: scope.filter.departmentId });
    if (noDepartment) unowned.push({ departmentId: null });
    return { OR: [owned, { AND: unowned }] };
  }

  /**
   * ACTIVE projects for Active Projects: dashboard 05's selection
   * (ProjectsInsightsService.activeProjects). Projects in view come from 05's
   * own projectWhere (the Projects screens' access rule, on the reader's
   * unfiltered scope); the Department filter narrows by the project's
   * department ("No department": projects with none), the Person filter to
   * projects that person is a member of (a person outside the reader's scope
   * matches nothing). Replace with 05's shared function once it exists.
   */
  private async activeProjects(viewer: any, base: InsightsScope, scope: InsightsScope, noDepartment: boolean) {
    const where: Array<Record<string, unknown>> = [await this.projects.projectWhere(viewer, base), { status: RUNNING_STATUS }];
    if (noDepartment) where.push({ departmentId: null });
    else if (scope.filter?.departmentId) where.push({ departmentId: scope.filter.departmentId });
    const personId = scope.filter?.personId;
    if (personId) {
      const inScope = await this.prisma.user.count({ where: { AND: [this.scopes.userFilter(base), { id: personId }] } });
      if (!inScope) return [];
      where.push({ members: { some: { userId: personId } } });
    }
    return this.prisma.project.findMany({ where: { AND: where } as any, select: { status: true, startDate: true, endDate: true } });
  }

  /** Filter choices: active people in the reader's whole (unfiltered) scope, and their departments ("No department" included). */
  private async filterOptions(base: InsightsScope): Promise<Pick<CompanyDashboardData['filters'], 'departments' | 'people'>> {
    const users = (await this.prisma.user.findMany({
      where: { ...this.scopes.userFilter(base), isActive: true },
      select: { id: true, name: true, department: { select: { id: true, name: true } } },
    })) as Array<{ id: string; name: string; department: { id: string; name: string } | null }>;
    const departments = new Map<string, DepartmentRef>();
    for (const u of users) departments.set(u.department?.id ?? '', { id: u.department?.id ?? null, name: u.department?.name ?? null });
    return {
      departments: [...departments.values()].sort(byDepartmentName),
      people: users.map((u) => ({ id: u.id, name: u.name, departmentId: u.department?.id ?? null })).sort(byName),
    };
  }

  /** The period picked on the page (default This month). Weeks Monday to Sunday, years April to March (insights-period.ts). */
  private dashboardPeriod(query: CompanyDashboardQuery): CompanyDashboardData['period'] {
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
}
