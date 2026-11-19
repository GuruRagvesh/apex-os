import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { TicketTimingService } from '../../../../common/services/ticket-timing.service';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { addDays, financialYearPeriod, monthPeriod, reportingWeek } from '../insights-period';
import type { Audience, InsightsEnvelope } from '../attendance/attendance-insights.types';
import { isOpen, type TicketRow } from '../tickets/tickets.definitions';
import {
  DUE_SOON_DAYS,
  FINISHED_LATE_REASON,
  FINISHED_STATUS,
  FINISHED_THIS_YEAR_REASON,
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
  plannedDay,
  stagesDone,
} from './projects.definitions';
import type { ProjectsData } from './projects-insights.types';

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
  async projectWhere(viewer: any, scope: Exclude<InsightsScope, { audience: 'SELF' }>): Promise<Record<string, unknown>> {
    const role = typeof viewer?.role === 'string' ? viewer.role : viewer?.role?.name ?? '';
    // HR without an admin role: the whole company (the Projects rule would give only their own).
    if (scope.audience === 'COMPANY' && !ADMIN_ROLES.includes(role)) return {};
    return this.access.projectWhereForUser(viewer);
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
