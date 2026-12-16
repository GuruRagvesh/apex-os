import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { TicketTimingService } from '../../../../common/services/ticket-timing.service';
import { EXCLUDED_DEPARTMENT_NAMES } from '../../../../common/analytics/excluded-departments';
import { TICKET_TIMING_SELECT } from '../../../operations/tickets/tickets.service';
import { TRACKED_WORK_LOGS, finishedOn, isGeneralWorkType, type WorkTicketRow } from '../work-analytics.definitions';
import type { WorkScope } from '../work-access.service';
import { WorkAccessService } from '../work-access.service';
import { TicketsNumbers, type BuildLog, type BuildRound, type BuildTicket } from './tickets-analytics.build';
import type { MonthKey, TicketsFilters, TicketsOptions, TicketsQuery, TicketsViewData } from './tickets-analytics.types';

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
/** Longest range the date picker may ask for. */
export const MAX_MONTHS = 36;
const TEAM_LEAD_ROLE = 'TEAM_LEAD';
/** TRACKED_WORK_LOGS as a Prisma filter. */
const TRACKED: Prisma.TicketTimeLogWhereInput = {
  ownerType: TRACKED_WORK_LOGS.ownerType,
  stage: { in: [...TRACKED_WORK_LOGS.stage.in] },
  countsAsWork: TRACKED_WORK_LOGS.countsAsWork,
};

export function addMonths(month: MonthKey, n: number): MonthKey {
  const [y, m] = month.split('-').map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}

export function monthsBetween(from: MonthKey, to: MonthKey): MonthKey[] {
  const out: MonthKey[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}

/**
 * Work and Productivity -> Tickets. Reads only.
 *
 * Whose numbers: the people of the viewer's scope (WorkAccessService: whole
 * company or the admin's top-bar department; a manager's or team lead's
 * visibleUserIds), never the Testing department, then the Department and
 * Search filters. Ticket numbers belong to the ticket's owner
 * (Ticket.assignedToId); hours to the person on the timer row. In the company
 * view with no search, tickets nobody owns yet count too (so Open now matches
 * the Kanban board), narrowed by the ticket's department.
 */
@Injectable()
export class TicketsAnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly timing: TicketTimingService,
    private readonly access: WorkAccessService,
  ) {}

  monthOf = (instant: Date): MonthKey => this.tva.companyBusinessDate(instant).slice(0, 7);

  /**
   * monthOf for one request, remembered per 15-minute UTC slot (#356): every
   * time-zone offset is a whole number of quarter hours, so a company day (and
   * month) never starts inside a slot and all instants in one slot share their
   * month. Same answers as monthOf, without formatting each timer row's date.
   */
  private monthOfCached(): (instant: Date) => MonthKey {
    const slots = new Map<number, MonthKey>();
    return (instant: Date) => {
      const slot = Math.floor(instant.getTime() / 900_000);
      let m = slots.get(slot);
      if (m === undefined) slots.set(slot, (m = this.monthOf(instant)));
      return m;
    };
  }

  private monthStart(month: MonthKey): Date {
    return this.tva.companyInstantAt(`${month}-01`, '00:00') as Date;
  }

  private financialYearStart(current: MonthKey): MonthKey {
    const start = this.tva.financialYearStartMonth();
    const [y, m] = current.split('-').map(Number);
    return `${m >= start ? y : y - 1}-${String(start).padStart(2, '0')}`;
  }

  /** Validates the query. Never widens the scope: a department outside it is refused. */
  filters(query: TicketsQuery, options: TicketsOptions): TicketsFilters {
    const pick = (v: string | undefined, label: string, fallback: MonthKey) => {
      if (v === undefined || v === '') return fallback;
      if (!MONTH.test(v)) throw new BadRequestException(`${label} must be YYYY-MM`);
      return v;
    };
    const to = pick(query.to, 'to', options.currentMonth);
    const from = pick(query.from, 'from', options.financialYearStart);
    if (from > to) throw new BadRequestException('from must not be after to');
    if (to > options.currentMonth) throw new BadRequestException('to cannot be in the future');
    if (monthsBetween(from, to).length > MAX_MONTHS) throw new BadRequestException(`at most ${MAX_MONTHS} months`);
    const departmentId = query.departmentId?.trim() || null;
    if (departmentId && !options.departments.some((d) => d.id === departmentId)) throw new BadRequestException('department is not in your scope');
    const workType = query.workType?.trim() || null;
    const q = query.q?.trim() ? query.q.trim().slice(0, 80) : null;
    const personId = query.personId?.trim() || null;
    if (personId && !/^[A-Za-z0-9_-]{1,64}$/.test(personId)) throw new BadRequestException('personId must be a user id');
    return { from, to, departmentId, workType, q, personId };
  }

  private excludedTicketDepartment(): Prisma.TicketWhereInput {
    return { OR: [{ departmentId: null }, { department: { is: { name: { notIn: [...EXCLUDED_DEPARTMENT_NAMES] } } } }] };
  }

  private counted(): Prisma.TicketWhereInput {
    return { status: { not: 'PENDING_APPROVAL' }, meeting: { is: null } };
  }

  async options(scope: WorkScope): Promise<TicketsOptions> {
    const people = await this.prisma.user.findMany({
      where: this.access.userWhere(scope),
      select: { id: true, department: { select: { id: true, name: true } } },
    });
    const departments = new Map<string, string>();
    for (const p of people) if (p.department) departments.set(p.department.id, p.department.name);
    const ids = people.map((p) => p.id);
    const owned: Prisma.TicketWhereInput = { AND: [this.counted(), { assignedToId: { in: ids } }] };
    const [types, first] = await Promise.all([
      this.prisma.ticket.findMany({ where: { AND: [owned, { taskTypeId: { not: null } }] }, distinct: ['taskTypeId'], select: { taskType: { select: { name: true } } } }),
      this.prisma.ticket.findFirst({ where: owned, orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
    ]);
    const currentMonth = this.monthOf(this.tva.now());
    return {
      departments: [...departments.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
      workTypes: [...new Set(types.map((t) => t.taskType?.name).filter((n): n is string => !!n))].sort((a, b) => a.localeCompare(b)),
      firstMonth: first ? this.monthOf(first.createdAt) : null,
      currentMonth,
      financialYearStart: this.financialYearStart(currentMonth),
    };
  }

  async view(scope: WorkScope, view: string, query: TicketsQuery): Promise<{ filters: TicketsFilters; options: TicketsOptions; data: TicketsViewData }> {
    const options = await this.options(scope);
    const f = this.filters(query, options);
    const now = this.tva.now();
    const months = monthsBetween(f.from, f.to);
    const lastSix = monthsBetween(addMonths(f.to, -5), f.to);
    const windowStart = this.monthStart(months[0] < lastSix[0] ? months[0] : lastSix[0]);
    const windowEnd = this.monthStart(addMonths(f.to, 1));
    const periodStart = this.monthStart(f.from);
    const reviewSince = new Date(Math.min(periodStart.getTime(), now.getTime() - 30 * 86_400_000));

    // People: scope, then Department, then a name search.
    const peopleWhere: Prisma.UserWhereInput = {
      AND: [
        this.access.userWhere(scope),
        ...(f.departmentId ? [{ departmentId: f.departmentId }] : []),
        // One person (Team "Open work"): inside the scope only, never wider.
        ...(f.personId ? [{ id: f.personId }] : []),
      ],
    };
    const scopePeople = await this.prisma.user.findMany({
      where: peopleWhere,
      select: { id: true, name: true, department: { select: { name: true } }, role: { select: { name: true } } },
    });
    const needle = f.q?.toLowerCase() ?? null;
    const named = needle ? scopePeople.filter((p) => p.name.toLowerCase().includes(needle)) : scopePeople;
    const people = named.map((p) => ({ id: p.id, name: p.name, department: p.department?.name ?? null, isTeamLead: p.role?.name === TEAM_LEAD_ROLE }));
    const scopeIds = scopePeople.map((p) => p.id);
    const namedIds = named.map((p) => p.id);

    const ticketNumber: Prisma.TicketWhereInput | null = f.q ? { ticketId: { contains: f.q, mode: 'insensitive' } } : null;
    const owners: Prisma.TicketWhereInput[] = [{ assignedToId: { in: namedIds } }];
    if (ticketNumber) owners.push({ AND: [{ assignedToId: { in: scopeIds } }, ticketNumber] });
    if (scope.kind === 'COMPANY' && !f.q && !f.personId) {
      const unowned: Prisma.TicketWhereInput[] = [{ assignedToId: null }, this.excludedTicketDepartment()];
      if (scope.departmentId) unowned.push({ departmentId: scope.departmentId });
      if (f.departmentId) unowned.push({ departmentId: f.departmentId });
      owners.push({ AND: unowned });
    }
    const workType: Prisma.TicketWhereInput[] = f.workType ? [{ taskType: { is: { name: f.workType } } }] : [];
    const ticketScope: Prisma.TicketWhereInput = { AND: [this.counted(), { OR: owners }, ...workType] };

    // Tickets: open now, raised in the window, or finished (any finish stamp or a DONE history row) in it.
    const inWindow = { gte: windowStart, lt: windowEnd };
    const doneRows = await this.prisma.ticketHistory.findMany({
      where: { field: 'status', newValue: 'DONE', changedAt: inWindow, ticket: ticketScope },
      select: { ticketId: true },
    });
    const ticketRows = await this.prisma.ticket.findMany({
      where: {
        AND: [
          ticketScope,
          {
            OR: [
              { status: { in: ['OPEN', 'IN_PROGRESS', 'REVIEW'] } },
              { createdAt: inWindow },
              { actualCompletedAt: inWindow },
              { resolvedAt: inWindow },
              { closedAt: inWindow },
              { id: { in: [...new Set(doneRows.map((r) => r.ticketId))] } },
            ],
          },
        ],
      },
      select: {
        ...TICKET_TIMING_SELECT,
        ticketId: true,
        title: true,
        assignedToId: true,
        actualCompletedAt: true,
        resolvedAt: true,
        closedAt: true,
        taskType: { select: { name: true, isGlobal: true } },
      },
    });
    const finishedIds = ticketRows.filter((t) => t.status === 'DONE' || t.status === 'CLOSED').map((t) => t.id);
    const [firstDone, sla] = await Promise.all([
      finishedIds.length
        ? this.prisma.ticketHistory.groupBy({ by: ['ticketId'], where: { field: 'status', newValue: 'DONE', ticketId: { in: finishedIds } }, _min: { changedAt: true } })
        : Promise.resolve([] as Array<{ ticketId: string; _min: { changedAt: Date | null } }>),
      this.timing.getSlaConfig(),
    ]);
    const firstDoneOf = new Map(firstDone.map((r) => [r.ticketId, r._min.changedAt]));
    const tickets: BuildTicket[] = ticketRows.map((t) => {
      const row = { ...t, isMeeting: false } as unknown as WorkTicketRow;
      const open = t.status === 'OPEN' || t.status === 'IN_PROGRESS' || t.status === 'REVIEW';
      const timing = open ? this.timing.getTimingState(t, sla, now) : null;
      return {
        id: t.id,
        number: t.ticketId,
        title: t.title,
        status: t.status,
        ownerId: t.assignedToId,
        workType: t.taskType?.name ?? null,
        isGeneral: isGeneralWorkType(t.taskType),
        createdAt: t.createdAt,
        finishedOn: finishedOn(row, firstDoneOf.get(t.id)),
        overdue: !!timing?.isOverdue,
        dueAt: timing?.dueAt ?? null,
        reviewSince: t.reviewStartedAt ?? t.submittedAt ?? t.updatedAt,
      };
    });
    const ticketIds = new Set(tickets.map((t) => t.id));

    // Timer rows: the person on the row; Search matches the person or the ticket number.
    const logUsers: Prisma.TicketTimeLogWhereInput[] = [{ userId: { in: namedIds } }];
    if (ticketNumber) logUsers.push({ AND: [{ userId: { in: scopeIds } }, { ticket: ticketNumber }] });
    const logRows = await this.prisma.ticketTimeLog.findMany({
      where: {
        AND: [
          TRACKED,
          { OR: logUsers },
          { ticket: { AND: [this.counted(), ...workType] } },
          { OR: [{ startedAt: inWindow }, { endedAt: null }] },
        ],
      },
      select: { userId: true, ticketId: true, startedAt: true, endedAt: true, durationSeconds: true, ticket: { select: { taskType: { select: { name: true, isGlobal: true } } } } },
    });
    const logs: BuildLog[] = logRows.map((l) => ({
      userId: l.userId,
      ticketId: l.ticketId,
      startedAt: l.startedAt,
      endedAt: l.endedAt,
      durationSeconds: l.durationSeconds,
      workType: l.ticket?.taskType?.name ?? null,
      isGeneral: isGeneralWorkType(l.ticket?.taskType),
    }));

    // Review rounds of the tickets in scope.
    const inReview = tickets.filter((t) => t.status === 'REVIEW').map((t) => t.id);
    const [pending, decided, reviewSeconds] = await Promise.all([
      inReview.length
        ? this.prisma.reviewCycleLog.findMany({ where: { ticketId: { in: inReview }, decision: null }, orderBy: { cycleNo: 'desc' }, select: ROUND_SELECT })
        : Promise.resolve([]),
      this.prisma.reviewCycleLog.findMany({ where: { decision: 'APPROVED', reviewEndedAt: { gte: reviewSince, lt: windowEnd }, ticket: ticketScope }, select: ROUND_SELECT }),
      inReview.length
        ? this.prisma.ticketTimeLog.groupBy({ by: ['ticketId'], where: { AND: [TRACKED, { ticketId: { in: inReview } }, { endedAt: { not: null } }] }, _sum: { durationSeconds: true } })
        : Promise.resolve([] as Array<{ ticketId: string; _sum: { durationSeconds: number | null } }>),
    ]);
    const latestPending = new Map<string, BuildRound>();
    for (const r of pending as any[]) if (r.reviewStartedAt && !latestPending.has(r.ticketId)) latestPending.set(r.ticketId, r);
    const decidedRounds = (decided as any[]).filter((r) => r.reviewStartedAt && ticketIds.has(r.ticketId)) as BuildRound[];

    // Names for reviewers and owners outside the people list.
    const ids = new Set<string>();
    for (const r of [...latestPending.values(), ...decidedRounds]) {
      if (r.reviewerId) ids.add(r.reviewerId);
      if (r.assigneeId) ids.add(r.assigneeId);
    }
    for (const t of tickets) if (t.ownerId) ids.add(t.ownerId);
    for (const l of logs) ids.add(l.userId);
    const nameRows = await this.prisma.user.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true, department: { select: { name: true } } } });
    const names = new Map(nameRows.map((u) => [u.id, u.name]));
    const deptOf = new Map(nameRows.map((u) => [u.id, u.department?.name ?? null]));
    for (const p of scopePeople) {
      names.set(p.id, p.name);
      deptOf.set(p.id, p.department?.name ?? null);
    }

    const firstMonth = options.firstMonth;
    const numbers = new TicketsNumbers({
      now,
      months,
      lastSix,
      monthsWithData: firstMonth ? months.filter((m) => m >= firstMonth && m <= options.currentMonth).length : 0,
      currentMonth: options.currentMonth,
      monthOf: this.monthOfCached(),
      people,
      names,
      tickets,
      logs,
      ticketSeconds: new Map(reviewSeconds.map((r) => [r.ticketId, r._sum.durationSeconds ?? 0])),
      pendingRounds: [...latestPending.values()],
      decidedRounds,
      noTicketWorkToday: view === 'attention' && !f.workType ? await this.noTicketWorkToday(namedIds, now) : null,
    });
    const departmentOf = (id: string | null) => (id ? (deptOf.get(id) ?? null) : null);
    const kpis = numbers.kpis();

    let data: TicketsViewData;
    if (view === 'analytics') {
      const sizes = new Map<string, number>();
      for (const p of people) {
        const d = p.department ?? 'No department';
        sizes.set(d, (sizes.get(d) ?? 0) + 1);
      }
      data = { view, kpis, charts: numbers.charts(sizes) };
    } else if (view === 'attention') data = { view, kpis, rows: numbers.attention(departmentOf) };
    else if (view === 'people') data = { view, kpis, rows: numbers.people(), notListed: numbers.notListed() };
    else data = { view: 'reviews', kpis, ...numbers.reviews(departmentOf) };
    return { filters: f, options, data };
  }

  /**
   * Approvals in the dates and how many were self-approved: the same rows and
   * rule as kpis.selfApproved of view() (scope, Department and Search filters,
   * counted tickets open, raised or finished in the window, decided rounds,
   * TicketsNumbers), without the rest of the page. Read-only. Productivity's
   * "Approved by another person" reads it (approvals - selfApproved).
   */
  async approvalCounts(scope: WorkScope, query: TicketsQuery): Promise<{ approvals: number; selfApproved: number }> {
    const options = await this.options(scope);
    const f = this.filters(query, options);
    const now = this.tva.now();
    const months = monthsBetween(f.from, f.to);
    const lastSix = monthsBetween(addMonths(f.to, -5), f.to);
    const windowStart = this.monthStart(months[0] < lastSix[0] ? months[0] : lastSix[0]);
    const windowEnd = this.monthStart(addMonths(f.to, 1));
    const reviewSince = new Date(Math.min(this.monthStart(f.from).getTime(), now.getTime() - 30 * 86_400_000));

    const scopePeople = await this.prisma.user.findMany({
      where: { AND: [this.access.userWhere(scope), ...(f.departmentId ? [{ departmentId: f.departmentId }] : []), ...(f.personId ? [{ id: f.personId }] : [])] },
      select: { id: true, name: true },
    });
    const needle = f.q?.toLowerCase() ?? null;
    const named = needle ? scopePeople.filter((p) => p.name.toLowerCase().includes(needle)) : scopePeople;
    const scopeIds = scopePeople.map((p) => p.id);
    const namedIds = named.map((p) => p.id);
    const ticketNumber: Prisma.TicketWhereInput | null = f.q ? { ticketId: { contains: f.q, mode: 'insensitive' } } : null;
    const owners: Prisma.TicketWhereInput[] = [{ assignedToId: { in: namedIds } }];
    if (ticketNumber) owners.push({ AND: [{ assignedToId: { in: scopeIds } }, ticketNumber] });
    if (scope.kind === 'COMPANY' && !f.q && !f.personId) {
      const unowned: Prisma.TicketWhereInput[] = [{ assignedToId: null }, this.excludedTicketDepartment()];
      if (scope.departmentId) unowned.push({ departmentId: scope.departmentId });
      if (f.departmentId) unowned.push({ departmentId: f.departmentId });
      owners.push({ AND: unowned });
    }
    const workType: Prisma.TicketWhereInput[] = f.workType ? [{ taskType: { is: { name: f.workType } } }] : [];
    const ticketScope: Prisma.TicketWhereInput = { AND: [this.counted(), { OR: owners }, ...workType] };
    const inWindow = { gte: windowStart, lt: windowEnd };
    const doneRows = await this.prisma.ticketHistory.findMany({
      where: { field: 'status', newValue: 'DONE', changedAt: inWindow, ticket: ticketScope },
      select: { ticketId: true },
    });
    const [ticketRows, decided] = await Promise.all([
      this.prisma.ticket.findMany({
        where: {
          AND: [
            ticketScope,
            {
              OR: [
                { status: { in: ['OPEN', 'IN_PROGRESS', 'REVIEW'] } },
                { createdAt: inWindow },
                { actualCompletedAt: inWindow },
                { resolvedAt: inWindow },
                { closedAt: inWindow },
                { id: { in: [...new Set(doneRows.map((r) => r.ticketId))] } },
              ],
            },
          ],
        },
        select: { id: true, status: true, assignedToId: true },
      }),
      this.prisma.reviewCycleLog.findMany({ where: { decision: 'APPROVED', reviewEndedAt: { gte: reviewSince, lt: windowEnd }, ticket: ticketScope }, select: ROUND_SELECT }),
    ]);
    // Only what the approval rule reads: id, status and owner of each ticket.
    const tickets = ticketRows.map((t) => ({ id: t.id, status: t.status, ownerId: t.assignedToId, createdAt: null, finishedOn: null, overdue: false })) as unknown as BuildTicket[];
    const ticketIds = new Set(ticketRows.map((t) => t.id));
    const numbers = new TicketsNumbers({
      now,
      months,
      lastSix,
      monthsWithData: 0,
      currentMonth: options.currentMonth,
      monthOf: this.monthOf,
      people: [],
      names: new Map(),
      tickets,
      logs: [],
      ticketSeconds: new Map(),
      pendingRounds: [],
      decidedRounds: (decided as any[]).filter((r) => r.reviewStartedAt && ticketIds.has(r.ticketId)) as BuildRound[],
      noTicketWorkToday: null,
    });
    const self = numbers.kpis().selfApproved;
    return { approvals: self.denominator, selfApproved: self.numerator };
  }

  /** People who started a workday today (company day) and have no tracked ticket timer started today. */
  private async noTicketWorkToday(userIds: string[], now: Date): Promise<string[]> {
    if (!userIds.length) return [];
    const today = this.tva.companyToday();
    const dayStart = this.tva.companyInstantAt(today, '00:00') as Date;
    const [sessions, timers] = await Promise.all([
      this.prisma.workSession.findMany({ where: { userId: { in: userIds }, startWorkAt: { gte: dayStart, lte: now } }, select: { userId: true } }),
      this.prisma.ticketTimeLog.findMany({ where: { AND: [TRACKED, { userId: { in: userIds } }, { startedAt: { gte: dayStart } }] }, select: { userId: true }, distinct: ['userId'] }),
    ]);
    const worked = new Set(timers.map((t) => t.userId));
    return [...new Set(sessions.map((s) => s.userId))].filter((id) => !worked.has(id));
  }
}

const ROUND_SELECT = {
  ticketId: true,
  reviewerId: true,
  assigneeId: true,
  reviewStartedAt: true,
  reviewEndedAt: true,
  decision: true,
} as const;
