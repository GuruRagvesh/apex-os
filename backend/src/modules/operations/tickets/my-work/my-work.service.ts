import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TicketStatus } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { TicketAccessService } from '../../../../common/services/ticket-access.service';
import { notExcludedDepartmentWhere } from '../../../../common/analytics/excluded-departments';
import { isAdminRole } from '../../../../common/services/view-scope';
import { companyDay, dueState, isDueThisWeek, isLate } from '../../../../common/tickets/ticket-due';
import { assertBusinessDate } from '../../../platform/insights/insights-period';
import { nthWorkingDayAfter, resolveWorkingCalendar } from '../../../core/users/transitions/fnf/working-calendar';
import { TicketsService } from '../tickets.service';
import { Box, boxOf, HIGH_PRIORITIES, PLAN_LIMIT_DAYS, planningSince, URGENT_WORKING_DAYS } from './my-work.rules';

const DAY_MS = 86_400_000;
const MAX_REASON = 1000;
const latest = { take: 1, select: { createdAt: true }, orderBy: { createdAt: 'desc' } } as const;

/** What a box needs to know about a ticket: its facts, and when anyone last did something on it. */
const FACTS = {
  id: true, ticketId: true, title: true, status: true, priority: true, dueDate: true, isBlocked: true,
  reworkCount: true, createdAt: true, assignedToId: true,
  project: { select: { id: true, projectId: true, name: true, clientId: true } },
} satisfies Prisma.TicketSelect;
const WORK_SELECT = {
  ...FACTS, type: true, createdById: true,
  assignees: { select: { userId: true } },
  history: { take: 1, select: { changedAt: true }, orderBy: { changedAt: 'desc' } },
  comments: latest,
  attachments: latest,
  requests: { where: { status: 'PENDING' }, select: { id: true, kind: true, requestedById: true } },
  timeLogs: { take: 1, select: { startedAt: true, endedAt: true }, orderBy: { startedAt: 'desc' } },
} satisfies Prisma.TicketSelect;
type WorkRow = Prisma.TicketGetPayload<{ select: typeof WORK_SELECT }>;

function lastActivityAt(t: WorkRow, now: Date): Date {
  const log = t.timeLogs[0];
  const times = [t.createdAt, t.history[0]?.changedAt, t.comments[0]?.createdAt, t.attachments[0]?.createdAt, log && (log.endedAt ?? now)];
  return new Date(Math.max(...times.map((d) => d?.getTime() ?? 0)));
}

/** Whether the project has a client decides the box; which client it is never leaves the server. */
const publicProject = (p: WorkRow['project']) => p && { id: p.id, projectId: p.projectId, name: p.name };

/** Meeting tickets are records of meetings, not work to sort (as on the Kanban board). */
const NOT_A_MEETING = { meeting: { is: null } } satisfies Prisma.TicketWhereInput;

@Injectable()
export class MyWorkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly ticketAccess: TicketAccessService,
    private readonly tickets: TicketsService,
  ) {}

  /** The caller's own open tickets in four boxes, with the ones that wait on somebody else beside them. */
  async mine(user: any) {
    const now = this.tva.now();
    const [rows, urgentUntil] = await Promise.all([
      this.prisma.ticket.findMany({
        where: { assignedToId: user.id, status: { notIn: [TicketStatus.DONE, TicketStatus.CLOSED] }, ...NOT_A_MEETING },
        select: WORK_SELECT,
      }),
      this.urgentUntil(user.id, now),
    ]);

    const counts = { late: 0, stale: 0, noDueDate: 0, dueThisWeek: 0 };
    // Earliest due date first, then the oldest; no due date last.
    rows.sort((a, b) => (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity) || a.createdAt.getTime() - b.createdAt.getTime());
    const items = await Promise.all(rows.map(async (row) => {
      const facts = { ...row, hasClient: !!row.project?.clientId, lastActivityAt: lastActivityAt(row, now) };
      const box = boxOf(facts, now, urgentUntil);
      const due = dueState(facts, now);
      if (due.state === 'LATE') counts.late += 1;
      if (due.state === 'STALE') counts.stale += 1;
      if (due.state === 'NO_DUE_DATE') counts.noDueDate += 1;
      if (isDueThisWeek(facts, now)) counts.dueThisWeek += 1;
      return {
        box, due,
        id: row.id, ticketId: row.ticketId, title: row.title, status: row.status, priority: row.priority, reworkCount: row.reworkCount, project: publicProject(row.project),
        requests: row.requests.filter((r) => r.requestedById === user.id).map(({ id, kind }) => ({ id, kind })),
        canDrop: box === 'DROP' && (await this.ticketAccess.viewerCanClose(user, row)),
      };
    }));
    const inBox = (box: Box) => items.filter((item) => item.box === box);
    const boxes = { DO_NOW: inBox('DO_NOW'), PLAN: inBox('PLAN'), HAND_OVER: inBox('HAND_OVER'), DROP: inBox('DROP'), WAITING: inBox('WAITING') };
    return { today: companyDay(now), urgentUntil, boxes, counts };
  }

  /** A new due date for the caller's own ticket. A late ticket's date is not theirs to move. */
  async planDate(id: string, rawDate: unknown, user: any) {
    if (typeof rawDate !== 'string') throw new BadRequestException('Choose a date.');
    const date = assertBusinessDate(rawDate, 'The due date');
    const { ticket, now } = await this.ownOpenTicket(id, user);
    if (date < companyDay(now)) throw new BadRequestException('Choose today or a later date.');
    if (isLate(dueState({ ...ticket, lastActivityAt: now }, now).state)) {
      throw new ConflictException('This ticket is late. Ask your team lead to change its date.');
    }
    return this.tickets.update(ticket.id, { dueDate: date }, user.id, user);
  }

  /** Closes the caller's own ticket under today's cancel rules; the reason stays on it as a comment. */
  async drop(id: string, rawReason: unknown, user: any) {
    const reason = typeof rawReason === 'string' ? rawReason.trim() : '';
    if (!reason) throw new BadRequestException('Say why this ticket is not needed.');
    if (reason.length > MAX_REASON) throw new BadRequestException(`Keep the reason under ${MAX_REASON} characters.`);
    const { ticket } = await this.ownOpenTicket(id, user);
    return this.tickets.drop(ticket.id, reason, user);
  }

  /** Important tickets that have sat in "Plan it" for more than 14 days, across the company. A list of tickets, never of people. */
  async companyStale(user: any) {
    if (!isAdminRole(user)) throw new ForbiddenException('Only the owner and admins can see this figure.');
    const now = this.tva.now();
    const rows = await this.prisma.ticket.findMany({
      where: {
        AND: [
          await this.ticketAccess.buildTicketWhereForUser({}, user),
          { OR: [{ priority: { in: HIGH_PRIORITIES as any } }, { reworkCount: { gt: 0 } }, { project: { is: { clientId: { not: null } } } }] },
          { status: { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] }, createdAt: { lt: new Date(now.getTime() - PLAN_LIMIT_DAYS * DAY_MS) }, ...NOT_A_MEETING },
          { assignedTo: { is: notExcludedDepartmentWhere() } },
        ],
      },
      select: {
        ...FACTS,
        assignedTo: { select: { id: true, name: true } },
        history: { where: { field: { in: ['priority', 'dueDate'] } }, select: { field: true, oldValue: true, newValue: true, changedAt: true } },
        reviewCycles: { select: { decision: true, reviewEndedAt: true } },
      },
    });

    const urgentUntil = await this.urgentUntilByPerson([...new Set(rows.map((r) => r.assignedToId as string))], now);
    const tickets = rows
      .map((r) => ({ r, since: planningSince(r) }))
      // Late is urgent whether or not it is stale, so the last activity does not matter here.
      .filter(({ r, since }) => now.getTime() - since.getTime() > PLAN_LIMIT_DAYS * DAY_MS
        && boxOf({ ...r, hasClient: !!r.project?.clientId, lastActivityAt: now }, now, urgentUntil.get(r.assignedToId as string) as string) === 'PLAN')
      .sort((a, b) => a.since.getTime() - b.since.getTime())
      .map(({ r, since }) => ({
        id: r.id, ticketId: r.ticketId, title: r.title, priority: r.priority, project: publicProject(r.project), assignee: r.assignedTo,
        due: dueState({ ...r, lastActivityAt: now }, now), waitingDays: Math.floor((now.getTime() - since.getTime()) / DAY_MS),
      }));
    return { count: tickets.length, limitDays: PLAN_LIMIT_DAYS, tickets };
  }

  private async ownOpenTicket(id: string, user: any) {
    const ticket = await this.prisma.ticket.findUnique({ where: { id }, select: { id: true, status: true, dueDate: true, isBlocked: true, assignedToId: true } });
    if (!ticket) throw new NotFoundException('Ticket not found');
    if (ticket.assignedToId !== user.id) throw new ForbiddenException('You can only do this on your own tickets.');
    if (ticket.status !== TicketStatus.OPEN && ticket.status !== TicketStatus.IN_PROGRESS) {
      throw new ConflictException('This ticket is no longer open work.');
    }
    return { ticket, now: this.tva.now() };
  }

  /** The last day that counts as urgent, on the person's own working calendar. */
  private async urgentUntil(userId: string, now: Date): Promise<string> {
    const today = companyDay(now);
    return nthWorkingDayAfter(await resolveWorkingCalendar(this.prisma, userId, today, now), today, URGENT_WORKING_DAYS);
  }

  /** The same for many people: each distinct holiday calendar and weekly-off policy is read once. */
  private async urgentUntilByPerson(userIds: string[], now: Date): Promise<Map<string, string>> {
    const at = new Date(`${companyDay(now)}T00:00:00.000Z`);
    const profiles = await this.prisma.employeeAttendanceProfile.findMany({
      where: { userId: { in: userIds }, effectiveFrom: { lte: at }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: at } }] },
      orderBy: { effectiveFrom: 'asc' },
      select: { userId: true, assignedHolidayCalendarId: true, assignedWeeklyOffPolicyId: true },
    });
    const calendarOf = new Map(profiles.map((p) => [p.userId, `${p.assignedHolidayCalendarId}|${p.assignedWeeklyOffPolicyId}`]));
    const byCalendar = new Map<string, Promise<string>>();
    const out = new Map<string, string>();
    for (const userId of userIds) {
      // Someone without a current profile falls back to an older one: looked up on their own.
      const key = calendarOf.get(userId) ?? userId;
      if (!byCalendar.has(key)) byCalendar.set(key, this.urgentUntil(userId, now));
      out.set(userId, await (byCalendar.get(key) as Promise<string>));
    }
    return out;
  }
}
