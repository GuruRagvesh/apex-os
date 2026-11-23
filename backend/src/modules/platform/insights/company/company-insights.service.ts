import { BadRequestException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { readerKinds } from '../insights-dashboards';
import { addDays, assertBusinessDate, financialYearPeriod, monthPeriod, reportingWeek } from '../insights-period';
import { AttendanceInsightsService } from '../attendance/attendance-insights.service';
import { LeaveInsightsService } from '../leave/leave-insights.service';
import { TicketsInsightsService } from '../tickets/tickets-insights.service';
import { ProjectsInsightsService } from '../projects/projects-insights.service';
import { PeopleInsightsService } from '../people/people-insights.service';
import { DataHealthInsightsService } from '../data-health/data-health-insights.service';
import type { Audience, DashboardPeriodKind, DepartmentRef, InsightsEnvelope } from '../attendance/attendance-insights.types';
import { WORKER_OWNER_TYPE } from '../tickets/tickets.definitions';
import { RUNNING_STATUS } from '../projects/projects.definitions';
import type { CompanyDashboardData, CompanyData } from './company-insights.types';
import { buildCompanyDashboard } from './company-dashboard';
import {
  NO_DEPARTMENT_ID,
  NOT_OFFICIAL_NOTE,
  latestCycles,
  SOURCE_SWITCH,
  departmentRows,
  leaveShare,
  sourceNote,
  ticketWeeks,
  type SourceKey,
  type SourceState,
} from './company.definitions';

type Settled<T> = { state: SourceState; envelope: InsightsEnvelope<T> | null };

/** Query of GET /insights/company/dashboard. Every field only narrows or picks a period. */
export interface CompanyDashboardQuery {
  period?: DashboardPeriodKind;
  date?: string;
  month?: string;
  fy?: string;
  /** A department id, or NO_DEPARTMENT_ID for "No department". */
  departmentId?: string;
  personId?: string;
}

const byDepartmentName = (a: DepartmentRef, b: DepartmentRef) =>
  (a.name ?? '￿').localeCompare(b.name ?? '￿', 'en', { sensitivity: 'base' });
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

/**
 * The shared scope helper narrows by a department id. "No department" travels
 * through it as NO_DEPARTMENT_ID and is turned into "department is empty"
 * (departmentId: null) here, in every clause it produced. Never widens: the
 * clause keeps every other condition the helper wrote.
 */
export function withEmptyDepartment<T>(where: T): T {
  if (Array.isArray(where)) return where.map((w) => withEmptyDepartment(w)) as T;
  if (!where || typeof where !== 'object' || where instanceof Date) return where;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(where as Record<string, unknown>)) {
    out[key] = key === 'departmentId' && value === NO_DEPARTMENT_ID ? null : withEmptyDepartment(value);
  }
  return out as T;
}

/**
 * Dashboard 09 (Company today). Read-only, and counts nothing itself.
 *
 * Every number is the answer another insights dashboard's own service gives
 * for the same viewer (an admin: the whole company, or the top-bar
 * department). Those services are called directly, never through their
 * controllers. Each one is already read-only (insights-no-writes.spec.ts).
 *
 * Each source still respects its own dashboard's switch (SOURCE_SWITCH): when
 * that switch is off the source's service is not called at all, so none of
 * its data enters the response; its numbers and visual parts are null and
 * `sourceNotes` says "Not switched on yet". The page itself needs the
 * `company` switch (checked in the controller).
 *
 * One failed source never blanks the page: it is caught, logged, and only its
 * numbers become null. Person rows that sources return (names, ids) are added
 * up by department here and never leave this service.
 */
@Injectable()
export class CompanyInsightsService {
  private readonly logger = new Logger(CompanyInsightsService.name);

  constructor(
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly availability: InsightsAvailabilityService,
    private readonly attendance: AttendanceInsightsService,
    private readonly leave: LeaveInsightsService,
    private readonly tickets: TicketsInsightsService,
    private readonly projects: ProjectsInsightsService,
    private readonly people: PeopleInsightsService,
    private readonly dataHealth: DataHealthInsightsService,
    private readonly prisma: PrismaService,
  ) {}

  // ── Night Blue: 09 Business Overview ───────────────────────────────────

  /**
   * GET /insights/company/dashboard. Counts its own numbers from stored rows,
   * all through the shared scope helper: Total Hours from ticket_time_logs of
   * the people in view, Pending Approval from tickets they own (plus, for a
   * company reader, tickets nobody owns), Active Projects from projects they
   * are members of (the whole company: every project). Read-only.
   */
  async dashboard(viewer: any, query: CompanyDashboardQuery = {}): Promise<InsightsEnvelope<CompanyDashboardData>> {
    const base = await this.scopes.resolve(viewer);
    const scope = this.scopes.narrow(base, { departmentId: query.departmentId, personId: query.personId });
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
    const people = withEmptyDepartment(this.scopes.userFilter(scope));

    const [logs, projects, reviewTickets, options] = await Promise.all([
      this.prisma.ticketTimeLog.findMany({
        where: {
          ...withEmptyDepartment(this.scopes.rowUserFilter(scope)),
          ownerType: WORKER_OWNER_TYPE,
          countsAsWork: true,
          startedAt: { gte: start, lt: end },
        },
        select: { startedAt: true, endedAt: true, durationSeconds: true, ticket: { select: { project: { select: { id: true, name: true } } } } },
      }),
      this.prisma.project.findMany({
        where: { status: RUNNING_STATUS as any, ...this.projectWhere(scope, people) },
        select: { status: true, startDate: true, endDate: true },
      }),
      this.prisma.ticket.findMany({
        where: { status: 'REVIEW' as any, ...this.reviewTicketWhere(scope, people) },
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
        filters: { departmentId: scope.filter?.departmentId ?? null, personId: scope.filter?.personId ?? null, ...options },
      },
    };
  }

  /** The department a company reader narrowed to (top bar and/or Department filter), as Ticket/Project clauses. */
  private departmentClauses(scope: InsightsScope): Array<{ departmentId: string | null }> {
    if (scope.audience !== 'COMPANY') return [];
    const out: Array<{ departmentId: string | null }> = [];
    if (scope.departmentId) out.push({ departmentId: scope.departmentId });
    const chosen = scope.filter?.departmentId;
    if (chosen) out.push({ departmentId: chosen === NO_DEPARTMENT_ID ? null : chosen });
    return out;
  }

  /**
   * Tickets in view for Pending Approval: owned by a person in view (dashboard
   * 04's rule, Ticket.assignedToId). A company reader with no person chosen
   * also sees tickets nobody owns, narrowed to the chosen department by the
   * ticket's own department.
   */
  private reviewTicketWhere(scope: InsightsScope, people: Record<string, unknown>): Record<string, unknown> {
    const owned = { assignedTo: people };
    if (scope.audience !== 'COMPANY' || scope.filter?.personId) return owned;
    const departments = this.departmentClauses(scope);
    const unowned = departments.length ? { assignedToId: null, AND: departments } : { assignedToId: null };
    return { OR: [owned, unowned] };
  }

  /**
   * Projects in view for Active Projects. The whole company with nothing
   * chosen: every project. Otherwise projects with a member among the people
   * in view, plus, for a company reader with a department and no person
   * chosen, that department's projects.
   */
  private projectWhere(scope: InsightsScope, people: Record<string, unknown>): Record<string, unknown> {
    if (scope.audience === 'COMPANY' && !scope.departmentId && !scope.filter?.departmentId && !scope.filter?.personId) return {};
    const members = { members: { some: { user: people } } };
    const departments = this.departmentClauses(scope);
    if (scope.audience !== 'COMPANY' || scope.filter?.personId || !departments.length) return members;
    return { OR: [members, { AND: departments }] };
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

  // ── Company today (the older page, GET /insights/company) ───────────────

  async overview(viewer: any): Promise<InsightsEnvelope<CompanyData>> {
    const scope = await this.scopes.resolve(viewer);
    // Admins only (readers: ADMIN). HR is a company reader but not an admin.
    if (scope.audience !== 'COMPANY' || !readerKinds(viewer).includes('ADMIN')) {
      throw new ForbiddenException('This page is for admins.');
    }
    const [processing, switches] = await Promise.all([this.availability.processing(), this.availability.switches()]);
    const settle = <T>(key: SourceKey, call: () => Promise<InsightsEnvelope<T>>): Promise<Settled<T>> =>
      switches[SOURCE_SWITCH[key]] ? this.settle(key, call) : Promise.resolve<Settled<T>>({ state: 'SWITCHED_OFF', envelope: null });

    const [today, month, leave, tickets, projects, people, health] = await Promise.all([
      settle('attendance', () => this.attendance.today(viewer)),
      settle('attendanceMonth', () => this.attendance.month(viewer)),
      settle('leave', () => this.leave.overview(viewer)),
      settle('tickets', () => this.tickets.overview(viewer)),
      settle('projects', () => this.projects.overview(viewer)),
      settle('people', () => this.people.overview(viewer)),
      settle('dataHealth', () => this.dataHealth.overview(viewer)),
    ]);

    const t = today.envelope?.data ?? null;
    const m = month.envelope?.data ?? null;
    const l = leave.envelope?.data ?? null;
    const k = tickets.envelope?.data ?? null;
    const p = projects.envelope?.data ?? null;
    const h = health.envelope?.data ?? null;
    const pe = people.envelope?.data ?? null;

    const sources: Record<SourceKey, SourceState> = {
      attendance: today.state,
      attendanceMonth: month.state,
      leave: leave.state,
      tickets: tickets.state,
      projects: projects.state,
      people: people.state,
      dataHealth: health.state,
    };

    const generated = [today, month, leave, tickets, projects, people, health]
      .map((s) => s.envelope?.generatedAt)
      .filter((v): v is string => typeof v === 'string')
      .sort();

    // Leave: today's column in "who is off this week" (Monday to Sunday).
    const leaveIndex = l ? this.dayIndex(l.week.from, l.date) : -1;
    const leaveRows = l && leaveIndex >= 0
      ? l.whoIsOff.people.map((row) => ({ department: row.department, today: leaveShare(row.days[leaveIndex]) }))
      : null;

    const anyDepartmentSource = !!(t || leaveRows || k?.overdue || h);

    const data: CompanyData = {
      today: this.tva.companyToday(),
      asOf: generated.length ? generated[generated.length - 1] : null,
      sources,
      sourceNotes: Object.fromEntries(Object.entries(sources).map(([key, state]) => [key, sourceNote(state)])) as Record<SourceKey, string | null>,
      numbers: {
        inToday: t ? { value: t.numbers.in.value, of: t.numbers.in.of } : { value: null, of: null },
        onLeaveToday: l ? l.numbers.onLeaveToday : null,
        ticketsOverdue: k ? k.numbers.overdue : null,
        projectsBehind: p ? p.numbers.behind : null,
        joinedThisMonth: pe ? pe.numbers.joinedThisMonth : null,
        leftThisMonth: pe ? pe.numbers.leftThisMonth : null,
        waitingForDecision: h ? h.numbers.requestsWaiting : null,
      },
      attendanceNote: today.state === 'PROCESSING_OFF' ? NOT_OFFICIAL_NOTE : null,
      todayStates: t?.whereNow ? { ...t.whereNow } : null,
      usualDay: m && m.numbers.usualDay.value != null && m.numbers.usualDay.of != null
        ? { value: m.numbers.usualDay.value, of: m.numbers.usualDay.of }
        : null,
      departments: anyDepartmentSource
        ? departmentRows({
            attendance: t ? t.departments.map((d) => ({ id: d.id, name: d.name, in: d.in, expected: d.expected })) : null,
            leave: leaveRows,
            overdue: k?.overdue ? k.overdue.map((row) => ({ department: row.department })) : null,
            missing: h ? h.people.map((row) => ({ department: row.department })) : null,
          })
        : null,
      waiting: h ? { buckets: { ...h.waiting.buckets }, undated: h.waiting.undated } : null,
      ticketWeeks: k ? ticketWeeks(k.flow, k.date) : null,
      projects: p
        ? {
            running: p.numbers.running,
            onTrack: p.numbers.onTrack,
            behind: p.numbers.behind,
            onHold: p.notRunning.onHold,
            notStartedYet: p.notRunning.notStartedYet,
          }
        : null,
      trust: h ? { peopleMissing: h.numbers.peopleMissing, daysToCheck: h.numbers.daysToCheck, daysToCheckNote: h.daysToCheckNote } : null,
    };

    return {
      processing,
      audience: { kind: 'COMPANY', departmentId: scope.departmentId, currentReportsOnly: false },
      generatedAt: this.tva.now().toISOString(),
      data,
    };
  }

  /** Calls one source; a failure is logged and becomes FAILED, never an error for the page. */
  private async settle<T>(key: SourceKey, call: () => Promise<InsightsEnvelope<T>>): Promise<Settled<T>> {
    try {
      const envelope = await call();
      if (envelope.data == null) return { state: envelope.processing?.official === false ? 'PROCESSING_OFF' : 'FAILED', envelope };
      return { state: 'OK', envelope };
    } catch (error) {
      this.logger.warn(`Company today: source "${key}" could not be read: ${(error as Error)?.message ?? error}`);
      return { state: 'FAILED', envelope: null };
    }
  }

  /** Days from `from` to `date` (0 to 6), or -1 when `date` is not in that week. */
  private dayIndex(from: string, date: string): number {
    for (let i = 0; i < 7; i += 1) if (addDays(from, i) === date) return i;
    return -1;
  }
}
