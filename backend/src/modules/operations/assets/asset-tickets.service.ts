import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { NotificationType } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { NotificationEventService } from '../notifications/notification-event.service';
import { TicketsService } from '../tickets/tickets.service';
import { AssetMailService } from './asset-mail.service';
import { hasLeftCompany } from './asset-states';
import {
  assetTicketStages, AssetTicketItem, AssetTicketKind, DECISION_REASONS, describeItem, extraWaiting, formPurposesFor, HeldAsset, KIND_LABEL, KIND_OF_REQUEST_TYPE,
  planAssetTicket, planDecision, REQUEST_TYPE_OF, RETURN_REASON_LABEL, Stage,
} from './asset-ticket-rules';
import { loadFreeAssets, loadIssueNeeds } from './asset-ticket-picks';
import { AssetsService } from './assets.service';
import { loadStock } from './asset-stock';
import { HR_REMINDER_LIMIT, hrReminderDue } from './asset-ticket-reminders';
import { istDaysBetween } from './asset-form-reminders';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];
const roleOf = (user: any) => user?.role?.name ?? user?.role ?? '';
const dayText = (date: Date | null | undefined) => date ? new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(date) : '';
const STATUS_OF_DECISION: Record<string, string> = { ACCEPTED: 'ACCEPTED', PARTIAL: 'PARTIALLY_ACCEPTED', REJECTED: 'REJECTED' };
const MAX_EXTRA_WAITING = 5;
const cleanText = (value: unknown, max: number) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);
const EXTRA_HINT = 'Extra asset request with HR';

/** The profile's "Requested assets" status: where the ticket is, in the employee's words. */
const PROFILE_STATUS: Record<string, string> = {
  DECISION: 'Waiting for HR approval', FORM_SENT: 'Approved · HR is preparing your assets', NEW_ISSUED: 'Approved · HR is preparing your new asset',
  FORM_FILLED: 'Asset form waiting to be filled', OLD_RETURNED: 'Old asset to be handed over', COMPLETED: 'HR is checking',
};
export function profileStatus(stages: Stage[], completed: boolean) {
  if (stages.some((stage) => stage.state === 'rejected')) return { state: 'REJECTED' as const, label: 'Rejected' };
  if (completed) return { state: 'COMPLETED' as const, label: 'Completed' };
  const current = stages.find((stage) => stage.state === 'current');
  const label = current?.hint === EXTRA_HINT ? EXTRA_HINT : PROFILE_STATUS[current?.key ?? ''] ?? current?.label ?? 'Open';
  return { state: 'OPEN' as const, label };
}

/**
 * Asset tickets: raised under Help, routed to HR (the asset ticket handlers), decided
 * by HR, then fulfilled with asset forms. The ticket itself is an ordinary Apex
 * ticket; the asset details live on the linked asset_requests row.
 */
@Injectable()
export class AssetTicketsService {
  private readonly logger = new Logger(AssetTicketsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tickets: TicketsService,
    private readonly assets: AssetsService,
    private readonly mail: AssetMailService,
    private readonly notifications: NotificationEventService,
  ) {}

  /** What the New ticket form needs: asset types, the person's current assets, who receives the ticket. */
  async options(user: any) {
    const [types, held, handlers] = await Promise.all([this.typeNames(), this.heldAssets(user), this.mail.handlers()]);
    return { types, held, handlerName: handlers[0]?.name ?? null };
  }

  async create(user: any, body: any) {
    const requester = await this.prisma.user.findUnique({ where: { id: user.id }, select: { id: true, name: true, departmentId: true, department: { select: { name: true } }, workLocation: true, reportingManager: true, isActive: true } });
    if (!requester?.isActive) throw new ForbiddenException('Your account is not active.');
    const [typeNames, held] = await Promise.all([this.typeNames(), this.heldAssets(user)]);
    const plan = planAssetTicket(body, typeNames, held, new Date());
    const handler = (await this.mail.handlers())[0];
    if (!handler?.departmentId) throw new BadRequestException('No one in HR is set to receive asset tickets yet. Ask an admin.');

    const lines = plan.items.map((item) => describeItem(plan.kind, item));
    if (plan.returnReason) lines.push(`Reason: ${RETURN_REASON_LABEL[plan.returnReason]}${plan.lastWorkingDay ? `, last working day ${dayText(plan.lastWorkingDay)}` : ''}`);

    // An ordinary Help ticket to HR: no due date, task type, project or estimate.
    const ticket: any = await this.tickets.create({
      type: 'HELP', category: 'HR', title: plan.title, description: plan.description ?? undefined, priority: plan.priority,
      departmentId: requester.departmentId ?? handler.departmentId, targetDepartmentId: handler.departmentId,
      assignedToId: handler.id, assigneeIds: [handler.id],
    }, requester.id, user);

    try {
      await this.prisma.assetRequest.create({ data: {
        requestCode: ticket.ticketId, requestType: REQUEST_TYPE_OF[plan.kind], ticketId: ticket.id,
        employeeId: requester.id, employeeName: requester.name.trim(), department: requester.department?.name ?? null,
        branch: requester.workLocation ?? null, managerName: requester.reportingManager ?? null,
        requestedAssetType: plan.kind === 'NEW' ? plan.items.map((item) => item.assetType).join(', ') : null,
        requestedItems: plan.items as any, linkedAssetId: plan.kind === 'NEW' ? null : plan.items[0]?.assetId ?? null,
        reason: plan.description ?? plan.title, priority: plan.priority, status: 'SUBMITTED',
        returnReason: plan.returnReason, lastWorkingDay: plan.lastWorkingDay, adminOwner: handler.name,
      } });
    } catch (error) {
      // Never leave an asset ticket without its details.
      await this.prisma.ticket.delete({ where: { id: ticket.id } }).catch(() => undefined);
      throw error;
    }

    await this.mail.ticketRaised({
      requesterId: requester.id, requesterName: requester.name.trim(), ticketCode: ticket.ticketId, ticketId: ticket.id,
      kindLabel: KIND_LABEL[plan.kind], title: plan.title, lines,
    }).catch((error) => this.logger.warn(`Asset ticket ${ticket.ticketId} emails failed: ${error?.message}`));
    return { ticketId: ticket.id, ticketCode: ticket.ticketId };
  }

  /** The asset part of a ticket, for whoever may see the ticket. Null when the ticket is not an asset ticket. */
  async forTicket(user: any, ticketId: string) {
    const ticket: any = await this.tickets.findOne(ticketId, user);
    const request = await this.prisma.assetRequest.findUnique({ where: { ticketId: ticket.id } });
    if (!request) return null;
    const kind = KIND_OF_REQUEST_TYPE[request.requestType];
    const forms = await this.prisma.assetForm.findMany({
      where: { assetRequestId: request.id }, orderBy: { sentAt: 'asc' },
      select: { id: true, formCode: true, purpose: true, status: true, sentAt: true, submittedAt: true, verifiedAt: true, recipientId: true },
    });
    const canDecide = await this.canDecide(user);
    // Asset forms are HR's record (owner, 2026-11-29): the people who decide asset tickets (HR Admin, Admin,
    // Super Admin) see every form on the ticket; the person a form was sent to sees their own; anyone else who
    // can see the ticket sees none. (Ticket authority is never keyed off the HR flag — hr-authority.spec.)
    const keepsRecords = canDecide;
    const shownForms = forms
      .filter((form) => keepsRecords || form.recipientId === user?.id)
      .map(({ recipientId, ...form }) => ({ ...form, isRecipient: recipientId === user?.id }));
    const items = (request.requestedItems ?? []) as unknown as AssetTicketItem[];
    const { stages, completed } = assetTicketStages(kind, request, forms, extraWaiting(items, forms));
    const canSendForms = canDecide && ['ACCEPTED', 'PARTIAL'].includes(request.decision ?? '') && !completed;
    // For HR deciding a new asset or a replacement: how many of each requested kind are free now.
    const stock = canDecide && kind !== 'RETURN' ? await loadStock(this.prisma).catch(() => []) : [];
    return {
      id: request.id, kind, kindLabel: KIND_LABEL[kind], status: request.status, createdAt: request.createdAt,
      items,
      returnReason: request.returnReason, lastWorkingDay: request.lastWorkingDay, handlerName: request.adminOwner,
      requester: { id: request.employeeId, name: request.employeeName, department: request.department },
      decision: request.decision, decisionNote: request.decisionNote, decidedByName: request.decidedByName, decidedAt: request.decidedAt,
      stages, completed, forms: shownForms, reasons: DECISION_REASONS,
      canDecide: canDecide && !request.decision,
      canSendForms,
      // What HR still has to pick from stock and send pre-filled on an issuance form.
      needs: canSendForms && kind !== 'RETURN' ? await loadIssueNeeds(this.prisma, request) : [],
      formPurposes: formPurposesFor(kind),
      stock: stock.map(({ key, label, available, total }) => ({ key, label, available, total })),
    };
  }

  /**
   * HR approves, partially approves or rejects. A rejection ends the ticket; an approval
   * keeps it open until the asset forms are done (see syncStage).
   */
  async decide(user: any, requestId: string, body: any) {
    if (!(await this.canDecide(user))) throw new ForbiddenException('Only Admin (HR) can decide asset tickets.');
    const request = await this.prisma.assetRequest.findUnique({ where: { id: requestId } });
    if (!request?.ticketId) throw new NotFoundException('Asset ticket not found.');
    if (request.decision) throw new ConflictException('This asset ticket has already been decided.');
    const kind = KIND_OF_REQUEST_TYPE[request.requestType];
    const items = (request.requestedItems ?? []) as unknown as AssetTicketItem[];
    const { decision, given, note } = planDecision(body, items.length);
    const actor = await this.prisma.user.findUnique({ where: { id: user.id }, select: { id: true, name: true } });

    const claimed = await this.prisma.assetRequest.updateMany({
      where: { id: request.id, decision: null },
      data: {
        decision, decisionNote: note, decidedById: actor!.id, decidedByName: actor!.name, decidedAt: new Date(),
        status: STATUS_OF_DECISION[decision], adminRemark: note ?? request.adminRemark,
        requestedItems: items.map((item, index) => ({ ...item, given: given[index] })) as any,
      },
    });
    if (!claimed.count) throw new ConflictException('Someone else just decided this asset ticket. Refresh to see it.');

    if (decision === 'REJECTED') await this.moveTicket(request.ticketId, 'CLOSED', user);

    const givenLines = items.filter((_, index) => given[index]).map((item) => describeItem(kind, item));
    const message = decision === 'REJECTED'
      ? `Rejected. ${note}`
      : decision === 'PARTIAL'
        ? `Approved: ${givenLines.join('; ')}. Not given: ${note}`
        : `Approved. ${kind === 'NEW' ? 'HR will send you an asset form to fill in.' : kind === 'RETURN' ? 'HR will send you a handover form.' : 'HR will send you the forms for the swap.'}`;
    await this.notifications.sendNotification(request.employeeId!, 'assetForm', {
      title: `Your asset ticket ${request.requestCode} was ${decision === 'REJECTED' ? 'rejected' : decision === 'PARTIAL' ? 'partly approved' : 'approved'}`,
      message, type: decision === 'REJECTED' ? NotificationType.WARNING : NotificationType.SUCCESS,
      link: `/tickets/${request.ticketId}`, entityId: request.ticketId, entityType: 'Ticket', dedupeKey: `asset-ticket-decided:${request.id}`,
    }).catch(() => undefined);
    return this.forTicket(user, request.ticketId);
  }

  /**
   * Called whenever a form linked to an asset ticket changes. When every stage is done the
   * ticket is completed (marked Done) and the employee is told. Safe to call repeatedly.
   */
  async syncStage(requestId: string, actor: any) {
    const request = await this.prisma.assetRequest.findUnique({ where: { id: requestId } });
    if (!request?.ticketId || !['ACCEPTED', 'PARTIAL'].includes(request.decision ?? '') || request.status === 'COMPLETED') return;
    const forms = await this.prisma.assetForm.findMany({ where: { assetRequestId: request.id }, select: { purpose: true, status: true, sentAt: true, submittedAt: true, verifiedAt: true } });
    const items = (request.requestedItems ?? []) as unknown as AssetTicketItem[];
    const { completed } = assetTicketStages(KIND_OF_REQUEST_TYPE[request.requestType], request, forms, extraWaiting(items, forms));
    if (!completed) return;
    const claimed = await this.prisma.assetRequest.updateMany({ where: { id: request.id, status: { not: 'COMPLETED' } }, data: { status: 'COMPLETED' } });
    if (!claimed.count) return;
    await this.moveTicket(request.ticketId, 'DONE', actor);
    await this.notifications.sendNotification(request.employeeId!, 'assetForm', {
      title: `Your asset ticket ${request.requestCode} is complete`, message: 'Every asset on it has been issued or checked in.',
      type: NotificationType.SUCCESS, link: `/tickets/${request.ticketId}`, entityId: request.ticketId, entityType: 'Ticket', dedupeKey: `asset-ticket-completed:${request.id}`,
    }).catch(() => undefined);
  }

  /**
   * HR, after approving: the free assets of each approved type, to pick the exact ones
   * for the issuance form. `remaining` is how many are still to pick per type.
   */
  async freeAssets(user: any, requestId: string) {
    if (!(await this.canDecide(user))) throw new ForbiddenException('Only Admin (HR) can pick assets for an asset ticket.');
    const request = await this.prisma.assetRequest.findUnique({ where: { id: requestId } });
    if (!request?.ticketId) throw new NotFoundException('Asset ticket not found.');
    if (!['ACCEPTED', 'PARTIAL'].includes(request.decision ?? '')) throw new BadRequestException('Approve the asset ticket first.');
    const needs = await loadIssueNeeds(this.prisma, request);
    const free = await loadFreeAssets(this.prisma, needs.map((need) => need.key));
    return needs.map((need) => ({ ...need, assets: free.filter((asset) => asset.typeKey === need.key) }));
  }

  /**
   * The employee, while filling in an issuance form from their ticket: "Ask for one more
   * asset". It is added to the same ticket as its own line and HR is told; HR approves or
   * rejects it on the ticket, then picks it and sends a second pre-filled form.
   */
  async requestExtra(user: any, formId: string, body: any) {
    const form = await this.prisma.assetForm.findUnique({ where: { id: formId }, select: { id: true, recipientId: true, recipientName: true, purpose: true, status: true, assetRequestId: true } });
    if (!form) throw new NotFoundException('Asset form not found.');
    if (form.recipientId !== user?.id) throw new ForbiddenException('Only the employee this form was sent to can ask for more.');
    if (form.purpose !== 'ASSIGN' || form.status !== 'SENT' || !form.assetRequestId) throw new BadRequestException('You can ask for one more asset only while filling in an issuance form from your asset ticket.');
    const request = await this.prisma.assetRequest.findUnique({ where: { id: form.assetRequestId } });
    if (!request?.ticketId || KIND_OF_REQUEST_TYPE[request.requestType] !== 'NEW' || request.status === 'COMPLETED' || !['ACCEPTED', 'PARTIAL'].includes(request.decision ?? '')) {
      throw new BadRequestException('This asset ticket can no longer take more requests. Raise a new asset ticket under Help.');
    }
    const typeName = (await this.typeNames()).find((name) => name.toUpperCase() === String(body?.assetType ?? '').trim().toUpperCase());
    if (!typeName) throw new BadRequestException('Choose the asset type from the list.');
    const quantity = Number(body?.quantity ?? 1);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 5) throw new BadRequestException('Quantity must be a whole number from 1 to 5.');
    const reason = cleanText(body?.reason, 300);
    if (!reason) throw new BadRequestException('Say why you need it.');
    const items = (request.requestedItems ?? []) as unknown as AssetTicketItem[];
    if (items.filter((item) => item.extra && (item.given === undefined || item.given === null)).length >= MAX_EXTRA_WAITING) {
      throw new BadRequestException('HR has not answered your earlier requests yet. Wait for them first.');
    }
    const extra: AssetTicketItem = { assetType: typeName, quantity, note: reason, extra: true, requestedAt: new Date().toISOString() };
    // Written only if nobody changed the ticket meanwhile.
    const saved = await this.prisma.assetRequest.updateMany({ where: { id: request.id, updatedAt: request.updatedAt }, data: { requestedItems: [...items, extra] as any } });
    if (!saved.count) throw new ConflictException('Your asset ticket just changed. Try again.');

    const line = describeItem('NEW', extra);
    const ticket = await this.prisma.ticket.findUnique({ where: { id: request.ticketId }, select: { assignedToId: true } });
    const people = new Set([ticket?.assignedToId, ...(await this.mail.handlers()).map((handler) => handler.id)].filter(Boolean) as string[]);
    for (const personId of people) {
      await this.notifications.sendNotification(personId, 'assetForm', {
        title: `${form.recipientName} asked for one more asset (${request.requestCode})`, message: line,
        type: NotificationType.WARNING, link: `/tickets/${request.ticketId}`, entityId: request.ticketId, entityType: 'Ticket',
        dedupeKey: `asset-ticket-extra:${request.id}:${extra.requestedAt}:${personId}`,
      }).catch(() => undefined);
    }
    return { ok: true, line };
  }

  /** HR approves or rejects one extra asset the employee asked for later. */
  async decideExtra(user: any, requestId: string, body: any) {
    if (!(await this.canDecide(user))) throw new ForbiddenException('Only Admin (HR) can decide asset tickets.');
    const request = await this.prisma.assetRequest.findUnique({ where: { id: requestId } });
    if (!request?.ticketId) throw new NotFoundException('Asset ticket not found.');
    if (request.status === 'COMPLETED') throw new BadRequestException('This asset ticket is already complete.');
    const items = (request.requestedItems ?? []) as unknown as AssetTicketItem[];
    const index = Number(body?.index);
    const item = Number.isInteger(index) ? items[index] : undefined;
    if (!item?.extra) throw new BadRequestException('That is not an extra asset request.');
    if (item.given === true || item.given === false) throw new ConflictException('This request was already decided. Refresh to see it.');
    const give = body?.give === true;
    let note: string | null = null;
    if (!give) {
      const reason = String(body?.reason ?? '').toUpperCase();
      const free = cleanText(body?.note, 500);
      if (!DECISION_REASONS[reason]) throw new BadRequestException('Choose a reason.');
      if (reason === 'OTHER' && !free) throw new BadRequestException('Add a note for "Other".');
      note = reason === 'OTHER' ? free : `${DECISION_REASONS[reason]}${free ? `: ${free}` : ''}`;
    }
    const next = items.map((entry, i) => (i === index ? { ...entry, given: give, decidedAt: new Date().toISOString(), decisionNote: note } : entry));
    const saved = await this.prisma.assetRequest.updateMany({ where: { id: request.id, updatedAt: request.updatedAt }, data: { requestedItems: next as any } });
    if (!saved.count) throw new ConflictException('This asset ticket just changed. Refresh and try again.');
    const line = describeItem('NEW', item);
    await this.notifications.sendNotification(request.employeeId!, 'assetForm', {
      title: give ? `HR approved your extra asset (${request.requestCode})` : `HR did not approve your extra asset (${request.requestCode})`,
      message: give ? `${line}. HR will send you a form for it.` : `${line}. ${note}`,
      type: give ? NotificationType.SUCCESS : NotificationType.WARNING, link: `/tickets/${request.ticketId}`, entityId: request.ticketId, entityType: 'Ticket',
      dedupeKey: `asset-ticket-extra-decided:${request.id}:${index}`,
    }).catch(() => undefined);
    // A rejection can be the last thing holding the ticket open.
    await this.syncStage(request.id, user);
    return this.forTicket(user, request.ticketId);
  }

  /** The profile's "Requested assets": a person's asset tickets and where each one is. Admins, HR, or the person. */
  async forUser(user: any, userId: string) {
    await this.assets.assertCanReadPersonAssets(user, userId, 'You can only view your own asset requests.');
    const requests = await this.prisma.assetRequest.findMany({ where: { employeeId: userId, ticketId: { not: null } }, orderBy: { createdAt: 'desc' }, take: 50 });
    if (!requests.length) return [];
    const forms = await this.prisma.assetForm.findMany({
      where: { assetRequestId: { in: requests.map((request) => request.id) } },
      select: { assetRequestId: true, purpose: true, status: true, sentAt: true, submittedAt: true, verifiedAt: true },
    });
    return requests.map((request) => {
      const kind = KIND_OF_REQUEST_TYPE[request.requestType];
      const items = (request.requestedItems ?? []) as unknown as AssetTicketItem[];
      const own = forms.filter((form) => form.assetRequestId === request.id);
      const { stages, completed } = assetTicketStages(kind, request, own, extraWaiting(items, own));
      return {
        id: request.id, ticketId: request.ticketId, code: request.requestCode, kind, kindLabel: KIND_LABEL[kind], createdAt: request.createdAt,
        items: items.map((item) => ({ text: describeItem(kind, item), given: item.given ?? null, extra: Boolean(item.extra) })),
        status: profileStatus(stages, completed),
      };
    });
  }

  /**
   * Morning reminders to HR for asset tickets still waiting for a decision (see
   * asset-ticket-reminders.ts): one email per HR person, listing every ticket due.
   * Each ticket is claimed first so two runs never remind twice; if the email fails,
   * the claim is undone and the next run tries again.
   */
  async sendHrReminders(now = new Date()) {
    if (!this.mail.canSend) return { emails: 0, tickets: 0, skipped: 'no email provider configured' };
    const waiting = await this.prisma.assetRequest.findMany({
      where: { ticketId: { not: null }, decision: null, status: 'SUBMITTED', hrReminderCount: { lt: HR_REMINDER_LIMIT } },
      orderBy: { createdAt: 'asc' },
    });
    const due = waiting.filter((request: any) => hrReminderDue(request, now));
    if (!due.length) return { emails: 0, tickets: 0 };
    const tickets = await this.prisma.ticket.findMany({
      where: { id: { in: due.map((request: any) => request.ticketId) } },
      select: { id: true, status: true, assignedTo: { select: { id: true, email: true, isActive: true } } },
    });
    const ticketOf = new Map<string, any>(tickets.map((ticket: any) => [ticket.id, ticket]));
    const fallback = (await this.mail.handlers())[0];

    // Group by the HR person each ticket is assigned to: one email each.
    const byPerson = new Map<string, { userId: string; email: string; entries: Array<{ request: any; count: number; line: string }> }>();
    for (const request of due as any[]) {
      const ticket = ticketOf.get(request.ticketId);
      if (!ticket || ['CLOSED', 'DONE'].includes(ticket.status)) continue;
      const person = ticket.assignedTo?.isActive && ticket.assignedTo.email ? ticket.assignedTo : fallback;
      if (!person?.email) continue;
      const claimed = await this.prisma.assetRequest.updateMany({
        where: { id: request.id, decision: null, hrReminderCount: request.hrReminderCount },
        data: { hrReminderCount: { increment: 1 }, hrLastReminderAt: now },
      });
      if (!claimed.count) continue;
      const count = request.hrReminderCount + 1;
      const days = istDaysBetween(request.createdAt, now);
      const kind = KIND_OF_REQUEST_TYPE[request.requestType];
      const items = ((request.requestedItems ?? []) as AssetTicketItem[]).map((item) => describeItem(kind, item)).join('; ');
      const line = `${request.requestCode} · ${request.employeeName} · ${KIND_LABEL[kind]}${items ? `: ${items}` : ''} · waiting ${days} ${days === 1 ? 'day' : 'days'}${count >= HR_REMINDER_LIMIT ? ' (last reminder)' : ''}`;
      const key = String(person.email).toLowerCase();
      const group = byPerson.get(key) ?? { userId: person.id, email: person.email, entries: [] };
      group.entries.push({ request, count, line });
      byPerson.set(key, group);
    }

    let emails = 0;
    let remindedTickets = 0;
    for (const group of byPerson.values()) {
      const sent = await this.mail.hrReminder(group.email, group.entries.map((entry) => ({ ticketCode: entry.request.requestCode, line: entry.line })));
      if (!sent) {
        // Undo the claims, so the next run tries again.
        for (const entry of group.entries) {
          await this.prisma.assetRequest.updateMany({ where: { id: entry.request.id, hrReminderCount: entry.count }, data: { hrReminderCount: entry.count - 1, hrLastReminderAt: entry.request.hrLastReminderAt } }).catch(() => undefined);
        }
        continue;
      }
      emails += 1;
      remindedTickets += group.entries.length;
      await this.notifications.sendNotification(group.userId, 'assetForm', {
        title: `${group.entries.length} asset ${group.entries.length === 1 ? 'ticket is' : 'tickets are'} waiting for your decision`,
        message: group.entries.map((entry) => entry.request.requestCode).join(', '),
        type: NotificationType.WARNING, link: '/assets', entityType: 'AssetRequest',
        dedupeKey: `asset-ticket-hr-reminder:${group.userId}:${now.toISOString().slice(0, 10)}`,
      }).catch(() => undefined);
    }
    return { emails, tickets: remindedTickets };
  }

  /** Moves the underlying ticket to match the asset stages (the only path allowed to). */
  /**
   * An asset ticket has no Start / Review: its stages are the asset ones, so the
   * normal ticket workflow rules (start work first, review) don't apply. Set the
   * status directly with the same timestamps a normal Done / Close sets, and a
   * history line. A closed or deleted ticket is left alone.
   */
  private async moveTicket(ticketId: string, status: 'DONE' | 'CLOSED', user: any) {
    const existing = await this.prisma.ticket.findUnique({ where: { id: ticketId }, select: { status: true, createdById: true, assignedToId: true, actualCompletedAt: true, closedAt: true, cancelledAt: true } });
    if (!existing || existing.status === 'CLOSED' || existing.status === status) return;
    const now = new Date();
    await this.prisma.ticket.update({ where: { id: ticketId }, data: {
      status, resolvedAt: now,
      ...(!existing.actualCompletedAt && { actualCompletedAt: now }),
      ...(!existing.closedAt && { closedAt: now }),
      ...(status === 'CLOSED' && !existing.cancelledAt && { cancelledAt: now }),
    } });
    // Completion can follow the employee filling their form; the change is HR's ticket moving on, not the employee closing it.
    const changedById = user?.id && user.id !== existing.createdById ? user.id : existing.assignedToId ?? user?.id;
    if (changedById) await this.prisma.ticketHistory.create({ data: { ticketId, field: 'status', oldValue: existing.status, newValue: status, changedById } }).catch(() => undefined);
  }

  /**
   * Asset decisions and forms: Admin and Super Admin only (product owner, 2026-11-25, board 12).
   * HR works from the Admin login. The handler emails setting still decides who RECEIVES new
   * asset tickets; it no longer grants decision rights to a non-admin account.
   */
  private async canDecide(user: any) {
    return ADMIN_ROLES.includes(roleOf(user));
  }

  private async typeNames() {
    const types = await this.prisma.assetType.findMany({ select: { name: true }, orderBy: { name: 'asc' } });
    // One entry per type even when the registry holds "Laptop" and "LAPTOP".
    const byKey = new Map<string, string>();
    for (const { name } of types) {
      const key = name.trim().toUpperCase();
      if (key && !byKey.has(key)) byKey.set(key, name.trim());
    }
    return [...byKey.values()];
  }

  /** Assets assigned to this person now, as the ticket form lists them. */
  private async heldAssets(user: any): Promise<HeldAsset[]> {
    const allocations: any[] = await this.assets.listUserAllocations(user, user.id);
    const seen = new Set<string>();
    return allocations
      .filter((allocation) => allocation.asset && !hasLeftCompany(allocation.asset.status) && !seen.has(allocation.asset.id) && seen.add(allocation.asset.id))
      .map((allocation) => ({ id: allocation.asset.id, assetCode: allocation.asset.assetCode, assetType: allocation.asset.assetType?.name ?? null, brandModel: allocation.asset.brandModel ?? null }));
  }
}

export type { AssetTicketKind };
