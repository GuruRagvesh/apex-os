import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { NotificationType, Prisma, TicketRequestKind, TicketRequestStatus, TicketStatus } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { TicketAccessService } from '../../../../common/services/ticket-access.service';
import { companyDay, dueState, isLate } from '../../../../common/tickets/ticket-due';
import { NotificationEventService } from '../../notifications/notification-event.service';
import { assertBusinessDate } from '../../../platform/insights/insights-period';
import { TicketsService } from '../tickets.service';

const MAX_TEXT = 1000;
const OPEN_WORK: TicketStatus[] = [TicketStatus.OPEN, TicketStatus.IN_PROGRESS];
const ASKS: Record<TicketRequestKind, string> = { REASSIGN: 'to hand over', CANCEL: 'to cancel', DUE_DATE: 'for a new date for' };
const TICKET = { id: true, ticketId: true, title: true, status: true, priority: true, dueDate: true, isBlocked: true, assignedToId: true } satisfies Prisma.TicketSelect;

function text(raw: unknown, missing: string): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) throw new BadRequestException(missing);
  if (value.length > MAX_TEXT) throw new BadRequestException(`Keep it under ${MAX_TEXT} characters.`);
  return value;
}

/** What an assignee asks and a team lead decides: hand a ticket over, cancel it, or move a late ticket's date. */
@Injectable()
export class TicketRequestsService {
  private readonly logger = new Logger(TicketRequestsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly access: TicketAccessService,
    private readonly tickets: TicketsService,
    private readonly notifications: NotificationEventService,
  ) {}

  async ask(ticketId: string, body: { kind?: unknown; reason?: unknown; dueDate?: unknown }, user: any) {
    const kind = Object.values(TicketRequestKind).find((k) => k === body.kind);
    if (!kind) throw new BadRequestException('Choose what to ask for.');
    const reason = text(body.reason, 'Say why.');
    const ticket = await this.prisma.ticket.findUnique({ where: { id: ticketId }, select: TICKET });
    if (!ticket) throw new NotFoundException('Ticket not found');
    if (ticket.assignedToId !== user.id) throw new ForbiddenException('You can only do this on your own tickets.');
    if (!OPEN_WORK.includes(ticket.status)) throw new ConflictException('This ticket is no longer open work.');

    let proposedDueDate: Date | null = null;
    if (kind === 'DUE_DATE') {
      const now = this.tva.now();
      if (!isLate(dueState({ ...ticket, lastActivityAt: now }, now).state)) throw new ConflictException('This ticket is not late. You can change its date yourself.');
      if (typeof body.dueDate !== 'string') throw new BadRequestException('Choose a date.');
      const day = assertBusinessDate(body.dueDate, 'The new date');
      if (day < companyDay(now)) throw new BadRequestException('Choose today or a later date.');
      proposedDueDate = new Date(`${day}T13:00:00.000Z`); // 18:30 IST, as every date-only due date is stored
    }

    // A request left by a former assignee must not stand in the way.
    await this.prisma.ticketRequest.updateMany({ where: { ticketId, status: 'PENDING', requestedById: { not: user.id } }, data: { status: 'WITHDRAWN', decidedAt: this.tva.now() } });
    let request: { id: string };
    try {
      request = await this.prisma.ticketRequest.create({ data: { ticketId, kind, reason, proposedDueDate, requestedById: user.id }, select: { id: true } });
    } catch (e) {
      // One open request of each kind per ticket: the database holds the line.
      if ((e as { code?: string }).code === 'P2002') throw new ConflictException('You have already asked. It is waiting for a decision.');
      throw e;
    }
    const who = await this.prisma.user.findUnique({ where: { id: user.id }, select: { name: true } });
    await this.tell(await this.deciders(ticket), 'ticketRequest', ticket.id, `Request on ${ticket.ticketId}`, `${who?.name ?? 'Someone'} asks ${ASKS[kind]} "${ticket.title}"`, '/my-work');
    return request;
  }

  /** The pending requests this person may decide, oldest first. */
  async toDecide(user: any) {
    if (!this.mayDecideAny(user)) return { requests: [] };
    // The rule of canDecideRequest as a filter; an admin also follows the top-bar department.
    const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(user?.role?.name ?? user?.role);
    const ownPeople = isAdmin ? {} : { assignedTo: { is: { departmentId: { in: await this.access.assignableDepartmentIds(user) } } } };
    const requests = await this.prisma.ticketRequest.findMany({
      where: {
        status: 'PENDING', requestedById: { not: user.id },
        ticket: { is: { AND: [await this.access.buildTicketWhereForUser({}, user), { status: { in: OPEN_WORK } }, ownPeople] } },
      },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, kind: true, reason: true, proposedDueDate: true, createdAt: true, requestedBy: { select: { id: true, name: true } },
        ticket: { select: { id: true, ticketId: true, title: true, priority: true, dueDate: true } },
      },
    });
    const day = (d: Date | null) => (d ? companyDay(d) : null);
    return {
      requests: requests.map(({ proposedDueDate, ticket: { dueDate, ...ticket }, ...r }) => ({ ...r, proposedDay: day(proposedDueDate), ticket: { ...ticket, dueDay: day(dueDate) } })),
    };
  }

  async decide(id: string, body: { approve?: unknown; note?: unknown; assigneeId?: unknown }, user: any) {
    if (typeof body.approve !== 'boolean') throw new BadRequestException('Approve or decline the request.');
    const request = await this.prisma.ticketRequest.findUnique({ where: { id }, include: { ticket: { select: TICKET } } });
    if (!request) throw new NotFoundException('Request not found');
    const { ticket } = request;
    if (request.requestedById === user.id || !(await this.access.canDecideRequest(user, ticket))) {
      throw new ForbiddenException('Only the team lead, a manager or an admin decides this request.');
    }
    const note = body.approve ? (body.note ? text(body.note, '') : null) : text(body.note, 'Say why you decline.');
    let assigneeId: string | null = null;
    if (body.approve) {
      if (!OPEN_WORK.includes(ticket.status) || ticket.assignedToId !== request.requestedById) throw new ConflictException('This ticket has changed since. Decline the request instead.');
      if (request.kind === 'DUE_DATE' && companyDay(request.proposedDueDate as Date) < companyDay(this.tva.now())) throw new ConflictException('The date asked for has passed. Decline it, so a new one can be asked for.');
      if (request.kind === 'REASSIGN') {
        if (typeof body.assigneeId !== 'string' || !body.assigneeId) throw new BadRequestException('Choose who takes the ticket.');
        if (body.assigneeId === request.requestedById) throw new BadRequestException('Choose someone else.');
        assigneeId = body.assigneeId;
      }
    }

    // Claimed first, so two people deciding at once cannot both act on the ticket.
    const claimed = await this.prisma.ticketRequest.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: body.approve ? 'APPROVED' : 'REJECTED', decidedById: user.id, decidedAt: this.tva.now(), decisionNote: note, proposedAssigneeId: assigneeId },
    });
    if (!claimed.count) throw new ConflictException('This request has already been decided.');
    if (body.approve) {
      try {
        if (request.kind === 'REASSIGN') await this.tickets.assign(ticket.id, assigneeId as string, user.id, user);
        else if (request.kind === 'CANCEL') await this.tickets.drop(ticket.id, request.reason, user, request.requestedById);
        else await this.tickets.update(ticket.id, { dueDate: (request.proposedDueDate as Date).toISOString() }, user.id, user);
      } catch (e) {
        // The ticket refused the change: the request is still waiting.
        await this.prisma.ticketRequest.update({ where: { id }, data: { status: 'PENDING', decidedById: null, decidedAt: null, decisionNote: null, proposedAssigneeId: null } });
        throw e;
      }
    }
    await this.tell([request.requestedById], 'ticketRequestDecided', ticket.id, `Request ${body.approve ? 'approved' : 'declined'}: ${ticket.ticketId}`,
      note ? `${ticket.title}. ${note}` : ticket.title, `/tickets/${ticket.id}`);
    return { status: body.approve ? TicketRequestStatus.APPROVED : TicketRequestStatus.REJECTED };
  }

  async withdraw(id: string, user: any) {
    const done = await this.prisma.ticketRequest.updateMany({ where: { id, requestedById: user.id, status: 'PENDING' }, data: { status: 'WITHDRAWN', decidedAt: this.tva.now() } });
    if (!done.count) throw new ConflictException('This request is no longer waiting.');
    return { status: TicketRequestStatus.WITHDRAWN };
  }

  private mayDecideAny(user: any) {
    return ['TEAM_LEAD', 'MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(user?.role?.name ?? user?.role);
  }

  /** Team leads who may decide on this ticket; without one, the managers; without either, the admins. */
  private async deciders(ticket: { id: string; assignedToId: string | null }): Promise<string[]> {
    const people = await this.prisma.user.findMany({
      where: { isActive: true, id: { not: ticket.assignedToId ?? '' }, role: { name: { in: ['TEAM_LEAD', 'MANAGER', 'ADMIN', 'SUPER_ADMIN'] } } },
      select: { id: true, departmentId: true, role: { select: { name: true } } },
    });
    for (const roles of [['TEAM_LEAD'], ['MANAGER'], ['ADMIN', 'SUPER_ADMIN']]) {
      const able: string[] = [];
      for (const p of people.filter((x) => roles.includes(x.role.name))) if (await this.access.canDecideRequest(p, ticket)) able.push(p.id);
      if (able.length) return able;
    }
    return [];
  }

  /** The request is already saved: a failed notice must not turn it into an error. */
  private async tell(userIds: string[], event: string, ticketId: string, title: string, message: string, link: string) {
    for (const userId of userIds) {
      try {
        await this.notifications.sendNotification(userId, event, { title, message, link, type: NotificationType.INFO, entityId: ticketId, entityType: 'TICKET' });
      } catch (e) {
        this.logger.warn(`Notice of a ticket request failed: ${e}`);
      }
    }
  }
}
