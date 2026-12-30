import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { NotificationType, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { NotificationEventService } from '../notifications/notification-event.service';
import { TicketsService } from '../tickets/tickets.service';
import { AssetMailService } from './asset-mail.service';
import { hasLeftCompany } from './asset-states';
import { cancelTransferForms, moveItem, Transfer } from './asset-transfer';
import { assertNotOnHold, endRest, Hold, holdText, hrCancelScope, loadHolds, releaseForms } from './asset-ticket-cancel';
import {
  ASSET_TICKET_TEXT_MAX, assetChangeBlocked, heldAssetBusy, PICKS_HELD, planAssetChange, assetTicketStages, AssetTicketItem, AssetTicketKind, closeBlockedBy, closeLeft, CUSTOM_ITEM_MAX, DECISION_REASONS, describeItem, stillWaiting, owedItems, settleOldItems, formPurposesFor, handsOver, hasManagerStep, HeldAsset, KIND_LABEL, requestNoun, KIND_OF_REQUEST_TYPE, transferFormsMissing,
  MANAGER_STEP, managerWaiting, NO_MANAGER_REMARK, onBehalfNote, planAssetTicket, planDecision, planManagerDecision, planOnBehalfReason, REQUEST_TYPE_OF, RETURN_REASON_LABEL, Stage, ticketResult,
} from './asset-ticket-rules';
import { dateColumn } from './asset-status-actions';
import { loadFreeAssets, loadIssueNeeds } from './asset-ticket-picks';
import { assetTicketHistory } from './asset-ticket-history';
import { AssetsService } from './assets.service';
import { loadStock } from './asset-stock';
import { RECEIPT_WORKING_DAYS, receiptOverdue } from './asset-supply-receipt';
import { HR_REMINDER_LIMIT, hrReminderDue } from './asset-ticket-reminders';
import { istDaysBetween } from './asset-form-reminders';
import { isOpenForm } from './asset-form-statuses';
import { canReportDamage, photoRights } from './asset-request-photo-rules';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];
const roleOf = (user: any) => user?.role?.name ?? user?.role ?? '';
const dayText = (date: Date | null | undefined) => date ? new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(date) : '';
const STATUS_OF_DECISION: Record<string, string> = { ACCEPTED: 'ACCEPTED', PARTIAL: 'PARTIALLY_ACCEPTED', REJECTED: 'REJECTED' };
const MAX_EXTRA_WAITING = 5;
const cleanText = (value: unknown, max: number) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);
const EXTRA_HINT = 'Extra asset request with HR';
const APPROVED = ['ACCEPTED', 'PARTIAL'];
const dayKey = (date: Date | null | undefined) => (date ? date.toISOString().slice(0, 10) : null);
/** Who may be given an item: the same people HR can send asset forms to. */
const COLLEAGUE_WHERE = { isActive: true, isSystemAccount: false, organizationParticipation: 'WORKFORCE' } as const;
/** Still live for the employee: the manager has not said no. */
const MANAGER_NOT_REJECTED: Prisma.AssetRequestWhereInput[] = [{ managerDecision: null }, { managerDecision: 'APPROVED' }];
/** HR may decide at once. With the manager step on, only a request with no manager stored, or one the manager approved. */
const hrMayDecide = (): Prisma.AssetRequestWhereInput[] => (MANAGER_STEP.on ? [{ managerId: null }, { managerDecision: 'APPROVED' }] : MANAGER_NOT_REJECTED);

/** The profile's "Requested assets" status: where the ticket is, in the employee's words. */
const PROFILE_STATUS: Record<string, string> = {
  MANAGER: 'Waiting for manager approval', DECISION: 'Waiting for HR approval', FORM_SENT: 'Approved · HR is preparing your assets', NEW_ISSUED: 'Approved · HR is preparing your new asset',
  FORM_FILLED: 'Asset form waiting to be filled', OLD_RETURNED: 'Old asset to be handed over', COMPLETED: 'HR is checking',
  READY: 'Approved · HR is getting it ready', HANDED_OVER: 'Ready to collect',
  TRANSFER_FORMS: 'Approved · HR is preparing the forms', TRANSFER_GIVEN: 'Handover form waiting to be filled', TRANSFER_TAKEN: 'Waiting for your colleague to sign',
};
export function profileStatus(stages: Stage[], completed: boolean) {
  if (stages.some((stage) => stage.key === 'CANCELLED')) return { state: 'CANCELLED' as const, label: 'Cancelled' };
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
    const plan = planAssetTicket(body, typeNames, held, new Date(), this.assets.companyToday());
    // Already being returned, repaired or given away: say so now, not when HR sends the form.
    for (const item of plan.items) {
      const asset = item.assetId ? held.find((entry) => entry.id === item.assetId) : null;
      const busy = asset && heldAssetBusy(plan.kind, asset);
      if (busy) throw new ConflictException(busy);
    }
    // Give to a colleague: an active colleague, never yourself (checked here, not trusted from the client).
    let colleague: { id: string; name: string } | null = null;
    if (plan.kind === 'TRANSFER') {
      if (plan.transferToUserId === requester.id) throw new BadRequestException('Choose a colleague, not yourself.');
      colleague = await this.prisma.user.findFirst({ where: { id: plan.transferToUserId!, ...COLLEAGUE_WHERE }, select: { id: true, name: true } });
      if (!colleague) throw new BadRequestException('Choose an active colleague from the list.');
    }
    const handler = (await this.mail.handlers())[0];
    if (!handler?.departmentId) throw new BadRequestException('No one in HR is set to receive asset tickets yet. Ask an admin.');
    // Manager step (New item, Replacement, Give to a colleague): the requester's manager approves first.
    // No usable manager (none, the requester, inactive): straight to HR, and the request says so.
    const managerStep = hasManagerStep(plan.kind);
    let manager = managerStep ? await this.mail.managerFor(requester.id).catch(() => null) : null;
    if (manager && (manager.id === requester.id || !manager.id)) manager = null;

    const lines = plan.items.map((item) => describeItem(plan.kind, item));
    if (plan.returnReason) lines.push(`Reason: ${RETURN_REASON_LABEL[plan.returnReason]}${plan.lastWorkingDay ? `, last working day ${dayText(plan.lastWorkingDay)}` : ''}`);
    if (colleague) lines.push(`Give to: ${colleague.name.trim()}`);
    if (plan.lostOn) lines.push(`Last seen ${dayText(plan.lostOn)}${plan.lostPlace ? `, ${plan.lostPlace}` : ''}`);
    if (plan.neededBy) lines.push(`Needed by ${dayText(plan.neededBy)}`);

    // An ordinary Help ticket to HR: no due date, task type, project or estimate.
    const ticket: any = await this.tickets.create({
      type: 'HELP', category: 'HR', title: plan.title, description: plan.description ?? undefined, priority: plan.priority,
      departmentId: requester.departmentId ?? handler.departmentId, targetDepartmentId: handler.departmentId,
      assignedToId: handler.id, assigneeIds: [handler.id],
    }, requester.id, user);

    let requestId: string;
    try {
      ({ id: requestId } = await this.prisma.assetRequest.create({ data: {
        requestCode: ticket.ticketId, requestType: REQUEST_TYPE_OF[plan.kind], ticketId: ticket.id,
        employeeId: requester.id, employeeName: requester.name.trim(), department: requester.department?.name ?? null,
        branch: requester.workLocation ?? null, managerName: manager?.name || requester.reportingManager || null,
        managerId: manager?.id ?? null, managerRemark: managerStep && !manager ? NO_MANAGER_REMARK : null,
        requestedAssetType: plan.kind === 'NEW' || plan.kind === 'SUPPLY' ? plan.items.map((item) => item.assetType).join(', ') : null,
        requestedItems: plan.items as any, linkedAssetId: plan.kind === 'NEW' ? null : plan.items[0]?.assetId ?? null,
        reason: plan.description ?? plan.title, priority: plan.priority, status: 'SUBMITTED',
        returnReason: plan.returnReason, lastWorkingDay: plan.lastWorkingDay, adminOwner: handler.name,
        transferToUserId: colleague?.id ?? null, lostOn: plan.lostOn, lostPlace: plan.lostPlace,
        requiredByDate: plan.neededBy,
      }, select: { id: true } }));
    } catch (error) {
      // Never leave an asset ticket without its details.
      await this.prisma.ticket.delete({ where: { id: ticket.id } }).catch(() => undefined);
      throw error;
    }

    // The team lead and manager are only told (in Apex and by email): HR decides. Not about office supplies.
    if (plan.kind !== 'SUPPLY') await this.tellLeads({ id: requestId, ticketId: ticket.id, employeeId: requester.id }, user, {
      key: 'raised', title: `${requester.name.trim()} raised a request to HR: ${KIND_LABEL[plan.kind]} (${ticket.ticketId})`, message: lines.join('; '), skip: manager?.id,
    });
    if (plan.kind !== 'SUPPLY') await this.mail.ticketRaised({
      requesterId: requester.id, requesterName: requester.name.trim(), ticketCode: ticket.ticketId, ticketId: ticket.id,
      kindLabel: KIND_LABEL[plan.kind], title: plan.title, lines,
    }).catch((error) => this.logger.warn(`Asset ticket ${ticket.ticketId} emails failed: ${error?.message}`));
    if (manager) {
      await this.notifications.sendNotification(manager.id, 'assetForm', {
        title: `${requester.name.trim()} needs your approval: asset ticket ${ticket.ticketId}`,
        message: `${KIND_LABEL[plan.kind]}: ${lines.join('; ')}`,
        // My assets → Waiting for you: where the manager decides (they may not see the ticket itself).
        type: NotificationType.WARNING, link: '/my-assets?tab=waiting', entityId: ticket.id, entityType: 'Ticket', dedupeKey: `asset-ticket-manager:${requestId}`,
      }).catch(() => undefined);
    }
    // requestId: so the form can add photos to the new request (POST /asset-tickets/:requestId/attachments).
    // nextStep: who has it first (the manager, or HR), for the employee's confirmation.
    return { ticketId: ticket.id, ticketCode: ticket.ticketId, requestId, nextStep: manager ? 'MANAGER' as const : 'HR' as const };
  }

  /** The asset part of a ticket, for whoever may see the ticket. Null when the ticket is not an asset ticket. */
  async forTicket(user: any, ticketId: string) {
    const ticket: any = await this.tickets.findOne(ticketId, user);
    const request = await this.prisma.assetRequest.findUnique({ where: { ticketId: ticket.id } });
    if (!request) return null;
    const kind = KIND_OF_REQUEST_TYPE[request.requestType];
    const forms = await this.prisma.assetForm.findMany({
      where: { assetRequestId: request.id }, orderBy: { sentAt: 'asc' },
      select: { id: true, formCode: true, purpose: true, status: true, sentAt: true, submittedAt: true, verifiedAt: true, recipientId: true, recipientName: true, items: { select: { outcome: true, assetId: true } } },
    });
    const canDecide = await this.canDecide(user);
    // Asset forms are HR's record (owner, 2026-11-29): the people who decide asset tickets (Admin, Super Admin
    // and the listed handlers) see every form on the ticket; the person a form was sent to sees their own; anyone else who
    // can see the ticket sees none. (Ticket authority is never keyed off the HR flag — hr-authority.spec.)
    const keepsRecords = canDecide;
    const shownForms = forms
      .filter((form) => keepsRecords || form.recipientId === user?.id)
      .map(({ recipientId, items: _items, ...form }) => ({ ...form, isRecipient: recipientId === user?.id }));
    const items = (request.requestedItems ?? []) as unknown as AssetTicketItem[];
    const { stages, completed } = assetTicketStages(kind, request, forms, stillWaiting(items, forms), items);
    const waitingForManager = managerWaiting(kind, request);
    const managerRejected = request.managerDecision === 'REJECTED';
    const approved = APPROVED.includes(request.decision ?? '');
    const issues = kind === 'NEW' || kind === 'REPLACE';
    const canSendForms = canDecide && approved && !completed && formPurposesFor(kind).length > 0;
    // For HR deciding a new asset or a replacement: how many of each requested kind are free now.
    const stock = canDecide && issues ? await loadStock(this.prisma).catch(() => []) : [];
    const needs = canSendForms && issues ? await loadIssueNeeds(this.prisma, request) : [];
    const handover = canDecide && approved && handsOver(kind) && !request.cancelledAt && request.status !== 'COMPLETED';
    const photos = photoRights(user?.id, request, canDecide);
    const holds = completed ? undefined : (await loadHolds(this.prisma, [request]).catch(() => null))?.get(request.id);
    const transferTo = request.transferToUserId
      ? await this.prisma.user.findUnique({ where: { id: request.transferToUserId }, select: { id: true, name: true } })
      : null;
    return {
      id: request.id, kind, kindLabel: KIND_LABEL[kind], status: request.status, createdAt: request.createdAt,
      items,
      returnReason: request.returnReason, lastWorkingDay: request.lastWorkingDay, handlerName: request.adminOwner,
      requester: { id: request.employeeId, name: request.employeeName, department: request.department },
      decision: request.decision, decisionNote: request.decisionNote, decidedByName: request.decidedByName, decidedAt: request.decidedAt,
      transferTo: transferTo ? { id: transferTo.id, name: transferTo.name.trim() } : null,
      lostOn: request.lostOn, lostPlace: request.lostPlace, neededBy: request.requiredByDate ?? null,
      readyAt: request.readyAt, handedOverAt: request.handedOverAt,
      cancelledAt: request.cancelledAt, cancelReason: request.cancelReason,
      stages, completed, forms: shownForms, reasons: DECISION_REASONS,
      // HR: what stops this ticket, and whether they may end it (ALL) or what is left of it (REST).
      problems: canDecide && !completed && !managerRejected ? await this.problems(request, items, forms, holds?.clashes ?? [], holds?.hold ?? null) : [],
      // On hold: its asset is on an earlier ticket. Everyone sees why; only HR gets the link.
      hold: holds?.hold ? { text: holdText(holds.hold), ticketCode: holds.hold.ticketCode, ticketId: canDecide ? holds.hold.ticketId : null } : null,
      hrCancel: canDecide && !completed ? hrCancelScope(kind, request, forms).scope : null,
      // Manager step: who, what and when (null for HR-only kinds and requests from before it).
      manager: (hasManagerStep(kind) || request.managerDecision) && (request.managerId || request.managerRemark === NO_MANAGER_REMARK)
        ? { name: request.managerName ?? null, decision: request.managerDecision ?? null, decidedAt: request.managerDecidedAt ?? null, note: request.managerNote ?? null, skipped: !request.managerId }
        : null,
      // Only the stored manager, while it waits for them (checked again on the server).
      canManagerDecide: Boolean(user?.id) && user.id === request.managerId && waitingForManager && request.status === 'SUBMITTED' && !request.decision,
      canDecide: canDecide && !request.decision && !request.cancelledAt && !waitingForManager && !managerRejected,
      canReady: handover && !request.readyAt && kind !== 'TRANSFER',
      // Give to a colleague: the forms HR still has to send ([] when both are out); null for everyone else.
      transferForms: canDecide && kind === 'TRANSFER' && approved && !completed && !request.readyAt ? transferFormsMissing(kind, request, forms) : null,
      canHandOver: handover && Boolean(request.readyAt) && !request.handedOverAt,
      // Office supplies: the employee confirms they have them, once ready or after HR handed over.
      canCollect: kind === 'SUPPLY' && user?.id === request.employeeId && approved && Boolean(request.readyAt) && !completed,
      canNotReceived: kind === 'SUPPLY' && user?.id === request.employeeId && approved && Boolean(request.handedOverAt) && !completed,
      canReportDamage: canReportDamage(user?.id, request),
      // Once per ticket, until HR sends the forms.
      canChangeAsset: Boolean(user?.id) && user.id === request.employeeId && !assetChangeBlocked(kind, request, items, forms),
      canCancel: user?.id === request.employeeId && !request.decision && !request.cancelledAt && !managerRejected,
      canSendForms,
      // Photos: the requester and HR (deciders, admins) see them; they add while the request is open.
      canSeePhotos: photos.canView, canAddPhotos: photos.canAdd,
      // What HR still has to pick from stock and send pre-filled on an issuance form.
      needs,
      // Left off the last form because none was spare: HR gives it later, or closes the request without it.
      leftToGive: canSendForms && issues && !closeBlockedBy(kind, forms, items) ? [...new Set(owedItems(items, forms).map((item) => item.assetType))] : [],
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
    if (request.cancelledAt) throw new ConflictException('This request was cancelled.');
    if (request.decision) throw new ConflictException('This asset ticket has already been decided.');
    const kind = KIND_OF_REQUEST_TYPE[request.requestType];
    if (request.managerDecision === 'REJECTED') throw new ConflictException('The manager did not approve this request, so it is closed.');
    if (managerWaiting(kind, request)) throw new ConflictException(`This request is waiting for the manager${request.managerName ? ` (${request.managerName})` : ''} first.`);
    const items = (request.requestedItems ?? []) as unknown as AssetTicketItem[];
    const { decision, given, note } = planDecision(body, items.length);
    if (decision !== 'REJECTED') await assertNotOnHold(this.prisma, request);
    const actor = await this.prisma.user.findUnique({ where: { id: user.id }, select: { id: true, name: true } });

    const claim = (db: any) => db.assetRequest.updateMany({
      where: { id: request.id, decision: null, cancelledAt: null, OR: hrMayDecide() },
      data: {
        decision, decisionNote: note, decidedById: actor!.id, decidedByName: actor!.name, decidedAt: new Date(),
        status: STATUS_OF_DECISION[decision], adminRemark: note ?? request.adminRemark,
        requestedItems: items.map((item, index) => ({ ...item, given: given[index] })) as any,
      },
    });
    const lostApproved = kind === 'LOST' && decision !== 'REJECTED';
    if (lostApproved) {
      // Lost or stolen, approved: the decision and the item's Missing mark are written together.
      await this.markLostItemMissing(actor!, request, items, claim);
    } else {
      const claimed = await claim(this.prisma);
      if (!claimed.count) throw new ConflictException('Someone else just decided this asset ticket. Refresh to see it.');
    }

    if (decision === 'REJECTED') await this.moveTicket(request.ticketId, 'CLOSED', user);

    const givenLines = items.filter((_, index) => given[index]).map((item) => describeItem(kind, item));
    const approvedText: Record<AssetTicketKind, string> = {
      NEW: 'HR will send you an asset form to fill in.', RETURN: 'HR will send you a handover form.', REPLACE: 'HR will send you the forms for the swap.',
      TRANSFER: 'HR will send you a handover form, and your colleague a form to receive the item.', LOST: 'HR has marked the item as missing.',
      REPAIR: 'HR will send you a return form, so the item can go for repair.', SUPPLY: 'HR will tell you when it is ready to collect.',
    };
    const message = decision === 'REJECTED'
      ? `Rejected. ${note}`
      : decision === 'PARTIAL'
        ? `Approved: ${givenLines.join('; ')}. Not given: ${note}`
        : `Approved. ${approvedText[kind] ?? approvedText.REPLACE}`;
    await this.notifications.sendNotification(request.employeeId!, 'assetForm', {
      title: `Your ${requestNoun(kind)} ${request.requestCode} was ${decision === 'REJECTED' ? 'rejected' : decision === 'PARTIAL' ? 'partly approved' : 'approved'}`,
      message, type: decision === 'REJECTED' ? NotificationType.WARNING : NotificationType.SUCCESS,
      link: `/tickets/${request.ticketId}`, entityId: request.ticketId, entityType: 'Ticket', dedupeKey: `asset-ticket-decided:${request.id}${items.some((item) => item.changedAt) ? ':changed' : ''}`,
    }).catch(() => undefined);
    if (decision === 'REJECTED') await this.tellLeadsResult({ ...request, decision, decisionNote: note }, user);
    // Lost or stolen completes at approval.
    if (lostApproved) await this.syncStage(request.id, user);
    return this.forTicket(user, request.ticketId);
  }

  /**
   * Lost or stolen, approved (owner's decision 4): in one transaction, the decision is claimed and
   * the item is marked Missing from the day it was last seen, with where as the last-seen note,
   * logged MARKED_MISSING with who (the same audit shape as Mark missing). Nothing is retired.
   */
  private async markLostItemMissing(actor: { id: string; name: string }, request: any, items: AssetTicketItem[], claim: (db: any) => Promise<{ count: number }>) {
    const assetId = items[0]?.assetId ?? request.linkedAssetId;
    const asset = assetId ? await this.prisma.companyAsset.findUnique({ where: { id: assetId } }) : null;
    if (!asset) throw new ConflictException('The item on this request is no longer in the register.');
    if (hasLeftCompany(asset.status)) throw new ConflictException(`${asset.assetCode} has already left the company. Reject this request or check with an admin.`);
    const missingSince: Date = request.lostOn ?? dateColumn(this.assets.companyToday());
    const lastSeenNote: string | null = request.lostPlace ?? null;
    await this.prisma.$transaction(async (tx: any) => {
      const claimed = await claim(tx);
      if (!claimed.count) throw new ConflictException('Someone else just decided this asset ticket. Refresh to see it.');
      await tx.companyAsset.update({ where: { id: asset.id }, data: { missingSince, lastSeenNote } });
      await tx.assetAuditEvent.create({ data: {
        actorId: actor.id, actorName: actor.name, entityType: 'ASSET', entityId: asset.id, action: 'MARKED_MISSING',
        before: { missingSince: dayKey(asset.missingSince), lastSeenNote: asset.lastSeenNote ?? null },
        after: { missingSince: dayKey(missingSince), lastSeenNote },
        metadata: { requestId: request.id, requestCode: request.requestCode },
      } });
    });
  }

  /**
   * The manager approves or does not approve a New item, Replacement or Give to a colleague
   * request before HR (owner's rule, Block 7 item 8). The manager stored on the request
   * (managerId, set at submit from the reporting hierarchy) decides. An admin (ADMIN or
   * SUPER_ADMIN) may decide ON BEHALF of that manager with a required reason (owner's default
   * rule, 8 Dec 2026, to be confirmed): managerName stays the manager's, managerNote records
   * "Approved by X on behalf of manager Y. Reason: ...", and the audit event carries
   * onBehalfOfManagerId / onBehalfOfManagerName / reason. HR without an admin role cannot skip
   * the step: 403 for anyone else. Only while it waits: 409 once decided, cancelled or closed.
   * Not approved ends the request (status REJECTED) and closes the ticket the way HR's
   * rejection does; approved hands it to HR. Logged in the ticket history and the asset audit.
   */
  async managerDecision(user: any, requestId: string, body: any) {
    const request = await this.prisma.assetRequest.findUnique({ where: { id: requestId } });
    if (!request?.ticketId) throw new NotFoundException('Asset ticket not found.');
    const isManager = Boolean(user?.id) && Boolean(request.managerId) && request.managerId === user.id;
    const onBehalf = !isManager && Boolean(user?.id) && ADMIN_ROLES.includes(roleOf(user));
    if (!isManager && !onBehalf) {
      throw new ForbiddenException('Only the manager this request is waiting for can decide it. Admins may decide on their behalf with a reason; HR cannot skip the manager step.');
    }
    const kind = KIND_OF_REQUEST_TYPE[request.requestType];
    if (!hasManagerStep(kind)) throw new ConflictException('This kind of request goes to HR only.');
    if (!request.managerId) throw new ConflictException('This request does not wait for a manager.');
    if (request.cancelledAt) throw new ConflictException('This request was cancelled by the employee.');
    if (request.managerDecision) throw new ConflictException(onBehalf ? 'The manager step is already decided.' : 'You have already decided this request.');
    if (request.decision || request.status !== 'SUBMITTED') throw new ConflictException(onBehalf ? 'This request is no longer waiting for the manager.' : 'This request is no longer waiting for you.');
    const { decision, note } = planManagerDecision(body);
    const managerName = String(request.managerName ?? '').trim() || 'the manager';
    const reason = onBehalf ? planOnBehalfReason(body, managerName) : null;
    const actor = await this.prisma.user.findUnique({ where: { id: user.id }, select: { id: true, name: true } });
    const actorName = String(actor?.name ?? (onBehalf ? user?.name : request.managerName) ?? '').trim() || null;
    const storedNote = reason ? onBehalfNote(decision, actorName ?? 'an admin', managerName, reason, note) : note;
    const decidedAt = new Date();

    await this.prisma.$transaction(async (tx: any) => {
      const claimed = await tx.assetRequest.updateMany({
        where: { id: request.id, managerId: request.managerId, managerDecision: null, decision: null, cancelledAt: null, status: 'SUBMITTED' },
        data: {
          managerDecision: decision, managerDecidedAt: decidedAt, managerNote: storedNote,
          // On behalf: the manager stays the manager on the request; the note and the audit name the admin.
          managerName: onBehalf ? request.managerName : actorName ?? request.managerName,
          ...(decision === 'REJECTED' && { status: 'REJECTED' }),
        },
      });
      if (!claimed.count) throw new ConflictException('This request just changed (decided or cancelled). Refresh to see it.');
      await tx.assetAuditEvent.create({ data: {
        actorId: user.id, actorName, entityType: 'REQUEST', entityId: request.id, action: decision === 'APPROVED' ? 'MANAGER_APPROVED' : 'MANAGER_REJECTED',
        before: { managerDecision: null, status: request.status }, after: { managerDecision: decision, managerNote: storedNote },
        metadata: reason
          ? { requestCode: request.requestCode, onBehalfOfManagerId: request.managerId, onBehalfOfManagerName: request.managerName ?? null, reason }
          : { requestCode: request.requestCode },
      } });
    });

    // A history line on the ticket, best effort like moveTicket's (the ticket may have been removed).
    await this.prisma.ticketHistory.create({ data: { ticketId: request.ticketId, field: 'managerDecision', oldValue: null, newValue: decision, changedById: user.id } }).catch(() => undefined);
    if (decision === 'REJECTED') await this.moveTicket(request.ticketId, 'CLOSED', user);
    const who = onBehalf ? `${actorName ?? 'An admin'} (on behalf of ${managerName})` : actorName ?? 'Your manager';
    await this.notifications.sendNotification(request.employeeId!, 'assetForm', {
      title: decision === 'APPROVED' ? `${who} approved your asset ticket ${request.requestCode}` : `${who} did not approve your asset ticket ${request.requestCode}`,
      message: decision === 'APPROVED' ? `It is with HR now.${note ? ` Note: ${note}` : ''}` : `Not approved.${note ? ` ${note}` : ''}`,
      type: decision === 'APPROVED' ? NotificationType.SUCCESS : NotificationType.WARNING,
      link: `/tickets/${request.ticketId}`, entityId: request.ticketId, entityType: 'Ticket', dedupeKey: `asset-ticket-manager-decided:${request.id}`,
    }).catch(() => undefined);
    // The manager learns that someone decided for them, and why.
    if (onBehalf && request.managerId) {
      await this.notifications.sendNotification(request.managerId, 'assetForm', {
        title: `${actorName ?? 'An admin'} ${decision === 'APPROVED' ? 'approved' : 'did not approve'} ${request.requestCode} on your behalf`,
        message: `Reason: ${reason}`, type: NotificationType.INFO,
        link: `/tickets/${request.ticketId}`, entityId: request.ticketId, entityType: 'Ticket', dedupeKey: `asset-ticket-manager-on-behalf:${request.id}`,
      }).catch(() => undefined);
    }
    if (decision === 'APPROVED') await this.notifyHrOfManagerApproval(request, user, who);
    return this.forTicket(user, request.ticketId).catch(() => ({ id: request.id, managerDecision: decision, managerDecidedAt: decidedAt, managerNote: storedNote }));
  }

  /** In-app notice to HR (the ticket's assignee and every handler, once each) that a request is theirs now. */
  private async notifyHrOfManagerApproval(request: { id: string; ticketId: string | null; requestCode: string; employeeName?: string | null }, user: any, who: string) {
    const ticket = await this.prisma.ticket.findUnique({ where: { id: request.ticketId! }, select: { assignedToId: true } }).catch(() => null);
    const handlers = await this.mail.handlers().catch(() => [] as Array<{ id: string }>);
    const people = new Set([ticket?.assignedToId, ...handlers.map((handler) => handler.id)].filter((id): id is string => Boolean(id) && id !== user.id));
    const employee = String(request.employeeName ?? '').trim() || 'The employee';
    for (const personId of people) {
      await this.notifications.sendNotification(personId, 'assetForm', {
        title: `Asset ticket ${request.requestCode} is ready for your decision`, message: `${who} approved ${employee}'s request.`,
        type: NotificationType.INFO, link: `/tickets/${request.ticketId}`, entityId: request.ticketId!, entityType: 'Ticket',
        dedupeKey: `asset-ticket-manager-approved:${request.id}:${personId}`,
      }).catch(() => undefined);
    }
  }

  /** "Waiting for you": the requests waiting for my decision as the manager. Only managerId = me (from the token). */
  async managerPending(user: any) {
    if (!user?.id) return [];
    const requests = await this.prisma.assetRequest.findMany({
      where: { managerId: user.id, managerDecision: null, decision: null, cancelledAt: null, status: 'SUBMITTED', ticketId: { not: null } },
      orderBy: { createdAt: 'asc' }, take: 100,
    });
    if (!requests.length) return [];
    const transferIds = [...new Set(requests.map((request: any) => request.transferToUserId).filter((id: unknown): id is string => typeof id === 'string' && id.length > 0))];
    const colleagues = transferIds.length ? await this.prisma.user.findMany({ where: { id: { in: transferIds } }, select: { id: true, name: true } }) : [];
    const nameOf = new Map((colleagues as Array<{ id: string; name: string }>).map((person) => [person.id, String(person.name ?? '').trim()]));
    return requests
      .filter((request: any) => hasManagerStep(KIND_OF_REQUEST_TYPE[request.requestType]))
      .map((request: any) => {
        const kind = KIND_OF_REQUEST_TYPE[request.requestType];
        const items = (request.requestedItems ?? []) as AssetTicketItem[];
        return {
          id: request.id, ticketId: request.ticketId, code: request.requestCode, kind, kindLabel: KIND_LABEL[kind],
          requester: String(request.employeeName ?? '').trim() || null, department: request.department ?? null,
          items: items.map((item) => describeItem(kind, item)), reason: request.reason ?? null, priority: request.priority ?? null,
          createdAt: request.createdAt, neededBy: request.requiredByDate ?? null,
          transferToName: request.transferToUserId ? nameOf.get(request.transferToUserId) ?? null : null,
        };
      });
  }

  /** Who may be given an item (Give to a colleague): active colleagues, not me. Id, name and department only. */
  async colleagues(user: any) {
    const people = await this.prisma.user.findMany({
      where: { ...COLLEAGUE_WHERE, id: { not: user.id } },
      select: { id: true, name: true, department: { select: { name: true } } },
      orderBy: { name: 'asc' },
    });
    return people.map((person: any) => ({ id: person.id, name: String(person.name ?? '').trim(), department: person.department?.name ?? null }));
  }

  /**
   * The employee who raised it cancels it while HR has not decided yet (owner's decision 5).
   * Others get 403; once decided (or already cancelled) 409. The Help ticket closes the way a
   * rejection closes it.
   */
  async cancel(user: any, requestId: string, body: any) {
    const request = await this.prisma.assetRequest.findUnique({ where: { id: requestId } });
    if (!request?.ticketId) throw new NotFoundException('Asset ticket not found.');
    if (!user?.id || request.employeeId !== user.id) throw new ForbiddenException('Only the person who raised this request can cancel it.');
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    if (!reason) throw new BadRequestException('Say why you are cancelling.');
    if (reason.length > ASSET_TICKET_TEXT_MAX) throw new BadRequestException(`The reason can be at most ${ASSET_TICKET_TEXT_MAX} characters.`);
    if (request.cancelledAt) throw new ConflictException('This request is already cancelled.');
    if (request.decision) throw new ConflictException('HR has already decided this request, so it can no longer be cancelled.');
    if (request.managerDecision === 'REJECTED') throw new ConflictException('Your manager did not approve this request, so it is already closed.');
    const cancelledAt = new Date();
    const claimed = await this.prisma.assetRequest.updateMany({
      where: { id: request.id, decision: null, cancelledAt: null, OR: MANAGER_NOT_REJECTED },
      data: { cancelledAt, cancelledById: user.id, cancelReason: reason, status: 'CANCELLED' },
    });
    if (!claimed.count) throw new ConflictException('HR has just decided this request. Refresh to see it.');
    await this.moveTicket(request.ticketId, 'CLOSED', user, true);
    await this.notifyHrOfCancel(request, user, reason);
    await this.tellLeadsResult(request, user, `Cancelled by the employee: ${reason}`);
    return { id: request.id, status: 'CANCELLED', cancelledAt, cancelReason: reason };
  }

  /**
   * The employee picks another asset on their own ticket, once (owner, 30 Dec 2026), so a wrong pick does
   * not need a second ticket. Until HR sends the forms. HR said yes to the earlier asset only, so an
   * approved request goes back to HR; the earlier answer stays in the History.
   */
  async changeAsset(user: any, requestId: string, body: any) {
    const request = await this.prisma.assetRequest.findUnique({ where: { id: requestId } });
    if (!request?.ticketId) throw new NotFoundException('Asset ticket not found.');
    if (!user?.id || request.employeeId !== user.id) throw new ForbiddenException('Only the person who raised this request can change the asset.');
    const kind = KIND_OF_REQUEST_TYPE[request.requestType];
    const items = (request.requestedItems ?? []) as unknown as AssetTicketItem[];
    const formsOf = (db: any): Promise<Array<{ status: string }>> => db.assetForm.findMany({ where: { assetRequestId: request.id }, select: { status: true } });
    const blocked = assetChangeBlocked(kind, request, items, await formsOf(this.prisma));
    if (blocked) throw new ConflictException(blocked);
    const now = new Date();
    const next = planAssetChange(kind, body, items, await this.heldAssets(user), now);
    const swaps = next.filter((item) => item.changedAt).map((item) => ({ from: item.changedFrom!, to: { assetCode: item.assetCode ?? null, assetType: item.assetType } }));
    const name = (item: { assetCode: string | null; assetType: string | null }) => [item.assetCode, item.assetType].filter(Boolean).join(' ');
    await this.prisma.$transaction(async (tx: any) => {
      // The same row as it was read: two changes at once, or HR deciding meanwhile, cannot both go through.
      const claimed = await tx.assetRequest.updateMany({
        where: { id: request.id, updatedAt: request.updatedAt, cancelledAt: null, handedOverAt: null },
        data: {
          requestedItems: next as any, linkedAssetId: next[0]?.assetId ?? null,
          status: 'SUBMITTED', decision: null, decisionNote: null, decidedById: null, decidedByName: null, decidedAt: null, adminRemark: null,
        },
      });
      if (!claimed.count) throw new ConflictException('This request just changed. Refresh to see it.');
      const late = assetChangeBlocked(kind, request, items, await formsOf(tx));
      if (late) throw new ConflictException(late);
      await tx.assetAuditEvent.create({ data: {
        actorId: user.id, actorName: request.employeeName, entityType: 'REQUEST', entityId: request.id, action: 'ASSET_CHANGED',
        before: { items, decision: request.decision, decisionNote: request.decisionNote, decidedByName: request.decidedByName, decidedAt: request.decidedAt } as any,
        after: { swaps } as any, metadata: { requestCode: request.requestCode },
      } });
    });
    await this.tellHr(request, user, {
      title: 'changed the asset on', message: `${swaps.map((swap) => `${name(swap.from)} to ${name(swap.to)}`).join('; ')}. ${request.decision ? 'Please approve it again.' : 'Waiting for your approval.'}`,
      key: `asset-ticket-changed:${request.id}`, warning: true,
    });
    return this.forTicket(user, request.ticketId);
  }

  /**
   * In-app notice to HR that the employee cancelled (owner, 8 Dec: HR may already be preparing
   * the item). Goes to the ticket's assignee and every asset-ticket handler, once each, never to
   * the employee who cancelled. A failed notice never undoes the cancel.
   */
  private async notifyHrOfCancel(request: { id: string; ticketId: string | null; requestCode: string; requestType: string; employeeName?: string | null; managerId?: string | null; managerDecision?: string | null }, user: any, reason: string) {
    const ticket = await this.prisma.ticket.findUnique({ where: { id: request.ticketId! }, select: { assignedToId: true } }).catch(() => null);
    const handlers = await this.mail.handlers().catch(() => [] as Array<{ id: string }>);
    // The manager too, while it was still waiting for them (with the step off they are told the result instead).
    const waitingManager = MANAGER_STEP.on && request.managerId && !request.managerDecision ? request.managerId : null;
    const people = this.others(user, [ticket?.assignedToId, ...handlers.map((handler) => handler.id), waitingManager]);
    const who = String(request.employeeName ?? user?.name ?? '').trim() || 'The employee';
    for (const personId of people) {
      await this.notifications.sendNotification(personId, 'assetForm', {
        title: `${who} cancelled ${requestNoun(KIND_OF_REQUEST_TYPE[request.requestType])} ${request.requestCode}`, message: `Reason: ${reason}`,
        type: NotificationType.WARNING, link: `/tickets/${request.ticketId}`, entityId: request.ticketId!, entityType: 'Ticket',
        dedupeKey: `asset-ticket-cancelled:${request.id}:${personId}`,
      }).catch(() => undefined);
    }
  }

  /** Everyone to tell, once each, never the person who acted. */
  private others(user: any, ids: Array<string | null | undefined>) {
    return new Set(ids.filter((id): id is string => Boolean(id) && id !== user.id));
  }

  /**
   * Tells the employee's team lead and manager, once each. For information only: the link is there
   * only when that person may open the ticket. Never stops the action it reports.
   */
  private async tellLeads(request: { id: string; ticketId: string; employeeId: string | null }, actor: any, notice: { key: 'raised' | 'result'; title: string; message: string; skip?: string | null }) {
    if (!request.employeeId) return;
    try {
      const [leads, handlers] = await Promise.all([this.mail.teamLeadAndManager(request.employeeId), this.mail.handlers()]);
      const skip = new Set([actor?.id, notice.skip, ...handlers.map((handler) => handler.id)]);
      for (const lead of leads.filter((person) => !skip.has(person.id))) {
        const link = (await this.tickets.canOpen(lead.id, request.ticketId).catch(() => false)) ? `/tickets/${request.ticketId}` : undefined;
        await this.notifications.sendNotification(lead.id, 'assetForm', {
          title: notice.title, message: notice.message, type: NotificationType.INFO, link, entityId: request.ticketId, entityType: 'Ticket',
          dedupeKey: `asset-ticket-lead-${notice.key}:${request.id}:${lead.id}`,
        }).catch((error) => this.logger.warn(`Notice to ${lead.id} for ${request.id} failed: ${error?.message}`));
      }
    } catch (error: any) {
      this.logger.warn(`Team lead and manager notice for ${request.id} failed: ${error?.message}`);
    }
  }

  /** The request is finished: the team lead and manager are told how it ended, in Apex and by email. */
  private async tellLeadsResult(request: any, actor: any, ended?: string) {
    const kind = KIND_OF_REQUEST_TYPE[request.requestType];
    if (!kind || kind === 'SUPPLY' || !request.employeeId) return;
    try {
      const items = (request.requestedItems ?? []) as AssetTicketItem[];
      const formItems: any[] = ended || request.decision === 'REJECTED' ? [] : await this.prisma.assetFormItem.findMany({
        where: { form: { assetRequestId: request.id, status: 'COMPLETED' }, outcome: { in: ['ASSIGNED', 'RETURNED', 'SENT_TO_REPAIR'] } },
        orderBy: { position: 'asc' }, select: { outcome: true, assetCode: true, assetTypeName: true, brandModel: true },
      });
      const text = (item: any) => `${item.assetCode ?? 'Asset'}${item.assetTypeName ? ` ${item.assetTypeName}` : ''}${item.brandModel ? `, ${item.brandModel}` : ''}`;
      const colleague = kind === 'TRANSFER' && request.transferToUserId ? await this.prisma.user.findUnique({ where: { id: request.transferToUserId }, select: { name: true } }) : null;
      const { result, lines } = ended
        ? { result: ended, lines: items.map((item) => describeItem(kind, item)) }
        : ticketResult(kind, {
          decision: request.decision, note: request.decisionNote, items, colleagueName: colleague?.name,
          issued: formItems.filter((item) => item.outcome === 'ASSIGNED').map(text), returned: formItems.filter((item) => item.outcome !== 'ASSIGNED').map(text),
        });
      const who = String(request.employeeName ?? '').trim() || 'The employee';
      await this.tellLeads(request, actor, { key: 'result', title: `${who}'s request ${request.requestCode}: ${result}`, message: lines.join('; ') || KIND_LABEL[kind] });
      await this.mail.ticketFinished({ requesterId: request.employeeId, requesterName: who, ticketCode: request.requestCode, kindLabel: KIND_LABEL[kind], result, lines });
    } catch (error: any) {
      this.logger.warn(`Result notice for ${request.requestCode} failed: ${error?.message}`);
    }
  }

  /** In-app notice to HR about what the employee did: the ticket's assignee, whoever got it ready and every handler. */
  async tellHr(request: { ticketId: string | null; requestCode: string; employeeName?: string | null; readyById?: string | null }, user: any, notice: { title: string; message: string; key: string; warning?: boolean }) {
    const [ticket, handlers] = await Promise.all([
      this.prisma.ticket.findUnique({ where: { id: request.ticketId! }, select: { assignedToId: true } }).catch(() => null),
      this.mail.handlers().catch(() => [] as Array<{ id: string }>),
    ]);
    const who = String(request.employeeName ?? user?.name ?? '').trim() || 'The employee';
    for (const personId of this.others(user, [ticket?.assignedToId, request.readyById, ...handlers.map((handler) => handler.id)])) {
      await this.notifications.sendNotification(personId, 'assetForm', {
        title: `${who} ${notice.title} ${request.requestCode}`, message: notice.message, type: notice.warning ? NotificationType.WARNING : NotificationType.SUCCESS,
        link: `/tickets/${request.ticketId}`, entityId: request.ticketId!, entityType: 'Ticket', dedupeKey: `${notice.key}:${personId}`,
      }).catch(() => undefined);
    }
  }

  /**
   * Office supplies, once ready: the employee says they have the items (owner, 30 Dec 2026).
   * This is what finishes the request, whether or not HR pressed Handed over first. HR is told.
   * Assets are left out: those are signed for on the form.
   */
  async collected(user: any, requestId: string) {
    const request = await this.receiptRequest(user, requestId);
    if (!request.readyAt) throw new ConflictException('HR has not marked it ready to collect yet.');
    const now = new Date();
    await this.finishSupply(request, now, { id: user.id, name: (await this.nameOf(user)) ?? request.employeeName }, 'SUPPLY_RECEIVED');
    await this.moveTicket(request.ticketId!, 'DONE', user, true);
    await this.tellHr(request, user, { title: 'received the supplies on', message: 'The request is complete.', key: `asset-ticket-collected:${request.id}` });
    return this.forTicket(user, request.ticketId!);
  }

  /** Office supplies, after Handed over: the employee does not have them. It goes back to Ready to collect and HR is told. */
  async notReceived(user: any, requestId: string) {
    const request = await this.receiptRequest(user, requestId);
    if (!request.handedOverAt) throw new ConflictException('HR has not recorded the handover yet.');
    const [actorName, handedOverBy] = await Promise.all([this.nameOf(user), request.handedOverById ? this.nameOf({ id: request.handedOverById }) : null]);
    await this.prisma.$transaction(async (tx: any) => {
      const saved = await tx.assetRequest.updateMany({
        where: { id: request.id, handedOverAt: request.handedOverAt, status: { not: 'COMPLETED' }, cancelledAt: null },
        data: { handedOverAt: null, handedOverById: null },
      });
      if (!saved.count) throw new ConflictException('This request just changed. Refresh to see it.');
      await tx.assetAuditEvent.create({ data: { actorId: user.id, actorName: actorName ?? request.employeeName, entityType: 'REQUEST', entityId: request.id, action: 'SUPPLY_NOT_RECEIVED', metadata: { handedOverAt: request.handedOverAt!.toISOString(), handedOverBy } } });
    });
    await this.tellHr(request, user, { title: 'did not receive the supplies on', message: 'It is back to Ready to collect.', key: `asset-ticket-not-received:${request.id}:${request.handedOverAt.getTime()}`, warning: true });
    return this.forTicket(user, request.ticketId!);
  }

  /** Morning job: supplies handed over that the employee never answered finish by themselves (see asset-supply-receipt.ts). */
  async closeUnconfirmedSupplies(isWorkingDay: (day: string) => Promise<boolean>, now = new Date()) {
    const waiting = await this.prisma.assetRequest.findMany({
      where: { ticketId: { not: null }, requestType: REQUEST_TYPE_OF.SUPPLY, decision: { in: APPROVED }, handedOverAt: { not: null }, cancelledAt: null, status: { not: 'COMPLETED' } },
      orderBy: { handedOverAt: 'asc' },
    });
    let closed = 0;
    for (const request of waiting) {
      try {
        if (!(await receiptOverdue(request.handedOverAt!, now, isWorkingDay))) continue;
        await this.finishSupply(request, now, { id: 'system', name: null }, 'SUPPLY_AUTO_CLOSED');
        await this.moveTicket(request.ticketId!, 'DONE', null);
        closed += 1;
        if (request.employeeId) await this.notifications.sendNotification(request.employeeId, 'assetForm', {
          title: `Your request ${request.requestCode} is complete`, message: 'You did not confirm the supplies, so it closed automatically.',
          type: NotificationType.INFO, link: `/tickets/${request.ticketId}`, entityId: request.ticketId!, entityType: 'Ticket', dedupeKey: `asset-ticket-auto-closed:${request.id}`,
        }).catch(() => undefined);
      } catch (error: any) {
        // Answered in the same moment, or one bad row: the others still finish.
        this.logger.warn(`Closing ${request.requestCode} failed: ${error?.message}`);
      }
    }
    return { waiting: waiting.length, closed };
  }

  /** Office supplies are done: the time goes on the items (the tracker shows it), and the history says how it ended. */
  private async finishSupply(request: any, now: Date, actor: { id: string; name: string | null }, action: 'SUPPLY_RECEIVED' | 'SUPPLY_AUTO_CLOSED') {
    const items = ((request.requestedItems ?? []) as AssetTicketItem[]).map((item) => ({ ...item, receivedAt: now.toISOString(), ...(action === 'SUPPLY_AUTO_CLOSED' && { autoClosed: true }) }));
    await this.prisma.$transaction(async (tx: any) => {
      const saved = await tx.assetRequest.updateMany({
        where: { id: request.id, handedOverAt: request.handedOverAt, readyAt: { not: null }, status: { not: 'COMPLETED' }, cancelledAt: null },
        data: { status: 'COMPLETED', requestedItems: items as any, ...(!request.handedOverAt && { handedOverAt: now, handedOverById: actor.id }) },
      });
      if (!saved.count) throw new ConflictException('This request just changed. Refresh to see it.');
      await tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'REQUEST', entityId: request.id, action } });
    });
  }

  /** The checks Received and Not received share: the person who asked, live and approved office supplies. */
  private async receiptRequest(user: any, requestId: string) {
    const request = await this.prisma.assetRequest.findUnique({ where: { id: requestId } });
    if (!request?.ticketId) throw new NotFoundException('Request not found.');
    if (!user?.id || request.employeeId !== user.id) throw new ForbiddenException('Only the person who raised this request can confirm it.');
    if (KIND_OF_REQUEST_TYPE[request.requestType] !== 'SUPPLY') throw new BadRequestException('Only office supplies are confirmed here.');
    if (request.cancelledAt) throw new ConflictException('This request was cancelled.');
    if (request.status === 'COMPLETED') throw new ConflictException('This request is already complete.');
    if (!APPROVED.includes(request.decision ?? '')) throw new ConflictException('HR has not approved it yet.');
    return request;
  }

  /** HR, after approving a kind that hands something over: the item is ready to collect. */
  async ready(user: any, requestId: string) {
    const request = await this.handoverRequest(user, requestId);
    if (request.readyAt) throw new ConflictException('This request is already marked ready.');
    if (KIND_OF_REQUEST_TYPE[request.requestType] === 'TRANSFER') throw new BadRequestException('Send the two forms instead: the item moves when both people have signed.');
    const claimed = await this.prisma.assetRequest.updateMany({
      where: { id: request.id, readyAt: null, cancelledAt: null, decision: { in: APPROVED } },
      data: { readyAt: new Date(), readyById: user.id },
    });
    if (!claimed.count) throw new ConflictException('Someone else just changed this request. Refresh to see it.');
    const supplies = KIND_OF_REQUEST_TYPE[request.requestType] === 'SUPPLY';
    const names = ((request.requestedItems ?? []) as unknown as AssetTicketItem[]).filter((item) => item.given !== false).map((item) => describeItem('SUPPLY', item)).join(', ');
    await this.notifications.sendNotification(request.employeeId!, 'assetForm', {
      title: supplies ? `The office supplies you requested are ready to collect (${request.requestCode})` : `Your ${requestNoun(KIND_OF_REQUEST_TYPE[request.requestType])} ${request.requestCode} is ready to collect`,
      message: supplies ? `${names ? `${names}. ` : ''}Collect from HR, then confirm you received them.` : 'HR has it ready for you.',
      type: NotificationType.SUCCESS, link: `/tickets/${request.ticketId}`, entityId: request.ticketId, entityType: 'Ticket', dedupeKey: `asset-ticket-ready:${request.id}`,
    }).catch(() => undefined);
    return this.forTicket(user, request.ticketId!);
  }

  /**
   * HR, after Mark ready: handed over. For a transfer this moves the item to the colleague
   * (one transaction) and completes the request. For new and replacement it only records the
   * step; the asset forms still do the issue. Office supplies then wait for the employee to confirm.
   */
  async handedOver(user: any, requestId: string) {
    const request = await this.handoverRequest(user, requestId);
    if (!request.readyAt) throw new ConflictException('Mark it ready first.');
    if (request.handedOverAt) throw new ConflictException('This request is already handed over.');
    const kind = KIND_OF_REQUEST_TYPE[request.requestType];
    const now = new Date();
    const claim = (db: any) => db.assetRequest.updateMany({
      where: { id: request.id, handedOverAt: null, readyAt: { not: null }, cancelledAt: null },
      data: { handedOverAt: now, handedOverById: user.id },
    });
    let colleagueName: string | null = null;
    if (kind === 'TRANSFER') colleagueName = await this.moveTransferredItem(user, request, claim, now);
    else {
      const claimed = await claim(this.prisma);
      if (!claimed.count) throw new ConflictException('Someone else just recorded this handover. Refresh to see it.');
    }
    await this.syncStage(request.id, user);
    const supplies = kind === 'SUPPLY';
    await this.notifications.sendNotification(request.employeeId!, 'assetForm', {
      title: supplies ? `Did you receive your office supplies? (${request.requestCode})` : `Your ${requestNoun(kind)} ${request.requestCode} is handed over`,
      message: supplies ? `HR has marked them as handed over. Please confirm within ${RECEIPT_WORKING_DAYS} working days.` : colleagueName ? `The item is now with ${colleagueName}.` : 'HR has recorded the handover.',
      // Supplies can be handed over again after "Not received", so each handover has its own notice.
      type: NotificationType.SUCCESS, link: `/tickets/${request.ticketId}`, entityId: request.ticketId, entityType: 'Ticket', dedupeKey: `asset-ticket-handed-over:${request.id}${supplies ? `:${now.getTime()}` : ''}`,
    }).catch(() => undefined);
    return this.forTicket(user, request.ticketId!);
  }

  /** The checks Mark ready and Handed over share: HR, an approved, live request of a kind that hands something over. */
  private async handoverRequest(user: any, requestId: string) {
    if (!(await this.canDecide(user))) throw new ForbiddenException('Only HR can record handovers on asset tickets.');
    const request = await this.prisma.assetRequest.findUnique({ where: { id: requestId } });
    if (!request?.ticketId) throw new NotFoundException('Asset ticket not found.');
    if (!handsOver(KIND_OF_REQUEST_TYPE[request.requestType])) throw new BadRequestException('Nothing is handed over on this kind of request.');
    if (request.cancelledAt) throw new ConflictException('This request was cancelled.');
    if (!APPROVED.includes(request.decision ?? '')) throw new ConflictException('Approve the request first.');
    if (request.status === 'COMPLETED') throw new ConflictException('This request is already complete.');
    return request;
  }

  /**
   * Give to a colleague, handed over (owner's decision 3): in ONE transaction the request is
   * claimed, the giver's open assignment is closed (returned) and a new one opened for the
   * colleague, and the move is logged in the item's story. 409 if the giver no longer holds it.
   */
  private async moveTransferredItem(actorUser: any, request: any, claim: (db: any) => Promise<{ count: number }>, now: Date): Promise<string> {
    const [actor, { transfer, open, colleague }] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: actorUser.id }, select: { id: true, name: true } }),
      this.transferSource(request),
    ]);
    await this.prisma.$transaction(async (tx: any) => {
      const claimed = await claim(tx);
      if (!claimed.count) throw new ConflictException('Someone else just recorded this handover. Refresh to see it.');
      await moveItem(tx, { transfer, open, actor: actor!, now, day: dateColumn(this.assets.companyToday()), colleague: { branch: colleague.department?.name ?? null, hodManagerName: colleague.reportingManager ?? null } });
    });
    return transfer.colleagueName;
  }

  /** Give to a colleague: the item, who has it now and who gets it, checked. Refuses when it cannot be given. */
  async transferSource(request: any) {
    const items = (request.requestedItems ?? []) as unknown as AssetTicketItem[];
    const assetId = items[0]?.assetId ?? request.linkedAssetId;
    if (!assetId || !request.transferToUserId || !request.employeeId) throw new ConflictException('This request has no item or colleague recorded.');
    const colleague = await this.prisma.user.findFirst({ where: { id: request.transferToUserId, ...COLLEAGUE_WHERE }, select: { id: true, name: true, reportingManager: true, department: { select: { name: true } } } });
    if (!colleague) throw new ConflictException('The colleague is no longer active. Reject or cancel this request instead.');
    const colleagueName = colleague.name.trim();
    const giverName = String(request.employeeName ?? '').trim();
    // The giver's open assignment of this item, matched the same way their own list is.
    const held: any[] = await this.assets.listUserAllocations({ id: request.employeeId }, request.employeeId);
    const open = held.find((allocation) => allocation.asset?.id === assetId && !allocation.returned);
    const code = items[0]?.assetCode ?? open?.asset?.assetCode ?? 'The item';
    if (!open) throw new ConflictException(`${code} is no longer with ${giverName || 'the employee'}, so it cannot be handed over.`);
    if (hasLeftCompany(open.asset?.status)) throw new ConflictException(`${code} has already left the company.`);
    const onForm = await this.prisma.assetFormItem.findFirst({ where: { assetId, active: true }, select: { form: { select: { formCode: true, assetRequestId: true } } } });
    // The colleague's own form for this request holds it too.
    if (onForm && onForm.form.assetRequestId !== request.id) throw new ConflictException(`${code} is on open asset form ${onForm.form.formCode}. Finish or cancel that form first.`);
    return {
      open, colleague,
      transfer: { requestId: request.id, requestCode: request.requestCode, giverId: request.employeeId, giverName, colleagueId: colleague.id, colleagueName, assetId, assetCode: code, moved: false } as Transfer,
    };
  }

  /**
   * Called whenever a form linked to an asset ticket changes. When every stage is done the
   * ticket is completed (marked Done) and the employee is told. Safe to call repeatedly.
   */
  /** Replacement: a new item was issued for one the employee kept, so the old one is due back (HR is told), or it has come back. */
  private async settleOld(request: any, actor: any): Promise<AssetTicketItem[]> {
    const items = (request.requestedItems ?? []) as unknown as AssetTicketItem[];
    const ids = items.filter((item) => item.old && item.old !== 'SETTLED' && item.assetId).map((item) => item.assetId!);
    if (!ids.length) return items;
    const held = await this.prisma.assetAllocation.findMany({ where: { assetId: { in: ids }, returned: false, OR: [{ employeeId: request.employeeId }, { userId: request.employeeId }] }, select: { assetId: true } });
    const next = settleOldItems(items, await loadIssueNeeds(this.prisma, request), new Set(held.map((row) => row.assetId)));
    if (next.items === items) return items;
    const saved = await this.prisma.assetRequest.updateMany({ where: { id: request.id, updatedAt: request.updatedAt }, data: { requestedItems: next.items as any } });
    // Something else changed the request just now; its own update settles the items.
    if (!saved.count) return items;
    if (next.due.length) {
      const codes = next.due.map((item) => item.assetCode).join(', ');
      await this.tellHr(request, actor, { title: 'has the new item on request', message: `Send the return form for the old one: ${codes}.`, key: `asset-ticket-old-due:${request.id}:${codes}` });
    }
    return next.items;
  }

  /** An item was checked in: replacements waiting for that old item can move on. */
  async syncKeptItems(employeeId: string, actor: any) {
    const requests = await this.prisma.assetRequest.findMany({ where: { employeeId, requestType: 'ASSET_REPLACEMENT', ticketId: { not: null }, status: { in: ['ACCEPTED', 'PARTIAL'] } }, select: { id: true, requestedItems: true } });
    for (const request of requests) {
      if (((request.requestedItems ?? []) as unknown as AssetTicketItem[]).some((item) => item.old && item.old !== 'SETTLED')) await this.syncStage(request.id, actor);
    }
  }

  async syncStage(requestId: string, actor: any, /** The person has just been told how it ended. */ told = false) {
    const request = await this.prisma.assetRequest.findUnique({ where: { id: requestId } });
    if (!request?.ticketId || !['ACCEPTED', 'PARTIAL'].includes(request.decision ?? '') || request.status === 'COMPLETED' || request.cancelledAt) return;
    const forms = await this.prisma.assetForm.findMany({ where: { assetRequestId: request.id }, select: { purpose: true, status: true, sentAt: true, submittedAt: true, verifiedAt: true } });
    const kind = KIND_OF_REQUEST_TYPE[request.requestType];
    const items = await this.settleOld(request, actor);
    const { completed } = assetTicketStages(kind, request, forms, stillWaiting(items, forms), items);
    if (!completed) return;
    const claimed = await this.prisma.assetRequest.updateMany({ where: { id: request.id, status: { not: 'COMPLETED' } }, data: { status: 'COMPLETED' } });
    if (!claimed.count) return;
    await this.moveTicket(request.ticketId, 'DONE', actor);
    // Closed without giving it: the person has been told already.
    if (told || (kind === 'TRANSFER' && items.every((item) => item.given === false))) { await this.tellLeadsResult(request, actor); return; }
    const doneText = kind === 'TRANSFER' ? 'The item has been handed over to your colleague.' : kind === 'LOST' ? 'HR has recorded the item as missing.' : kind === 'REPAIR' ? 'HR has the item and will arrange the repair.' : items.some((item) => item.given === false) ? 'Everything HR approved has been issued or checked in.' : 'Every asset on it has been issued or checked in.';
    await this.notifications.sendNotification(request.employeeId!, 'assetForm', {
      title: `Your ${requestNoun(kind)} ${request.requestCode} is complete`, message: doneText,
      type: NotificationType.SUCCESS, link: `/tickets/${request.ticketId}`, entityId: request.ticketId, entityType: 'Ticket', dedupeKey: `asset-ticket-completed:${request.id}`,
    }).catch(() => undefined);
    await this.tellLeadsResult(request, actor);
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
    if (form.purpose !== 'ASSIGN' || !isOpenForm(form.status) || !form.assetRequestId) throw new BadRequestException('You can ask for one more asset only while filling in an issuance form from your asset ticket.');
    const request = await this.prisma.assetRequest.findUnique({ where: { id: form.assetRequestId } });
    if (!request?.ticketId || KIND_OF_REQUEST_TYPE[request.requestType] !== 'NEW' || request.status === 'COMPLETED' || !['ACCEPTED', 'PARTIAL'].includes(request.decision ?? '')) {
      throw new BadRequestException('This asset ticket can no longer take more requests. Raise a new asset ticket under Help.');
    }
    const typed = String(body?.assetType ?? '').trim().replace(/\s+/g, ' ');
    const listed = (await this.typeNames()).find((name) => name.toUpperCase() === typed.toUpperCase());
    // "Other": the person's own words, as when raising the ticket.
    const custom = !listed && body?.custom === true;
    if (custom && !typed) throw new BadRequestException('Say what item you need.');
    if (custom && typed.length > CUSTOM_ITEM_MAX) throw new BadRequestException(`The item name can be at most ${CUSTOM_ITEM_MAX} characters.`);
    const typeName = listed ?? (custom ? typed : null);
    if (!typeName) throw new BadRequestException('Choose the asset type from the list.');
    const quantity = Number(body?.quantity ?? 1);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 5) throw new BadRequestException('Quantity must be a whole number from 1 to 5.');
    const reason = cleanText(body?.reason, 300);
    if (!reason) throw new BadRequestException('Say why you need it.');
    const items = (request.requestedItems ?? []) as unknown as AssetTicketItem[];
    if (items.filter((item) => item.extra && (item.given === undefined || item.given === null)).length >= MAX_EXTRA_WAITING) {
      throw new BadRequestException('HR has not answered your earlier requests yet. Wait for them first.');
    }
    const extra: AssetTicketItem = { assetType: typeName, quantity, note: reason, ...(custom && { custom: true }), extra: true, requestedAt: new Date().toISOString() };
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
    if (request.status === 'COMPLETED' || request.cancelledAt) throw new BadRequestException('This asset ticket is already closed.');
    const items = (request.requestedItems ?? []) as unknown as AssetTicketItem[];
    const index = Number(body?.index);
    const item = Number.isInteger(index) ? items[index] : undefined;
    if (!item?.extra) throw new BadRequestException('That is not an extra asset request.');
    if (item.given === true || item.given === false) throw new ConflictException('This request was already decided. Refresh to see it.');
    const give = body?.give === true;
    let note: string | null = null;
    if (!give) {
      note = this.reasonNote(body);
    }
    const byName = await this.nameOf(user);
    const next = items.map((entry, i) => (i === index ? { ...entry, given: give, decidedAt: new Date().toISOString(), decidedByName: byName, decisionNote: note } : entry));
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

  private async nameOf(user: any): Promise<string | null> {
    const row = await this.prisma.user.findUnique({ where: { id: user.id }, select: { name: true } }).catch(() => null);
    return row?.name?.trim() || null;
  }

  /** The ticket's History tab: everything that happened on the request, newest first. For whoever may see the ticket; form numbers only for HR and the person a form was sent to. */
  async history(user: any, ticketId: string) {
    const ticket: any = await this.tickets.findOne(ticketId, user);
    const request = await this.prisma.assetRequest.findUnique({ where: { ticketId: ticket.id } });
    if (!request) return [];
    const forms = await this.prisma.assetForm.findMany({ where: { assetRequestId: request.id }, select: { id: true, formCode: true, purpose: true, recipientId: true, recipientName: true } });
    const people = [request.readyById, request.handedOverById, request.transferToUserId, request.cancelledById].filter((id): id is string => Boolean(id));
    const [keepsRecords, audit, users, done] = await Promise.all([
      this.canDecide(user),
      this.prisma.assetAuditEvent.findMany({
        where: { OR: [{ entityType: 'REQUEST', entityId: request.id }, { entityType: 'ASSET_FORM', entityId: { in: forms.map((form) => form.id) } }] },
        orderBy: { createdAt: 'asc' }, select: { id: true, entityId: true, action: true, actorName: true, createdAt: true, before: true, after: true, metadata: true },
      }),
      people.length ? this.prisma.user.findMany({ where: { id: { in: people } }, select: { id: true, name: true } }) : Promise.resolve([]),
      this.prisma.ticketHistory.findFirst({ where: { ticketId: ticket.id, field: 'status', newValue: 'DONE' }, orderBy: { changedAt: 'desc' }, select: { changedAt: true } }),
    ]);
    const names = new Map((users as Array<{ id: string; name: string }>).map((person) => [person.id, person.name.trim()]));
    return assetTicketHistory({
      kind: KIND_OF_REQUEST_TYPE[request.requestType], request, items: (request.requestedItems ?? []) as unknown as AssetTicketItem[],
      forms: forms.map((form) => ({ ...form, shown: keepsRecords || form.recipientId === user?.id })), audit,
      completedAt: done?.changedAt ?? null, colleagueName: names.get(request.transferToUserId ?? '') ?? null, names,
    });
  }

  /** The reason HR chose, with its note, as everyone reads it. */
  private reasonNote(body: any): string {
    const reason = String(body?.reason ?? '').toUpperCase();
    const free = cleanText(body?.note, 500);
    if (!DECISION_REASONS[reason]) throw new BadRequestException('Choose a reason.');
    if (reason === 'OTHER' && !free) throw new BadRequestException('Add a note for "Other".');
    return reason === 'OTHER' ? free! : `${DECISION_REASONS[reason]}${free ? `: ${free}` : ''}`;
  }

  /** HR will not give what the last form went out without (none spare): it no longer holds the request open. */
  async closeLeft(user: any, requestId: string, body: any) {
    if (!(await this.canDecide(user))) throw new ForbiddenException('Only Admin (HR) can decide asset tickets.');
    const request = await this.prisma.assetRequest.findUnique({ where: { id: requestId } });
    if (!request?.ticketId) throw new NotFoundException('Asset ticket not found.');
    if (request.status === 'COMPLETED' || request.cancelledAt) throw new BadRequestException('This asset ticket is already closed.');
    if (KIND_OF_REQUEST_TYPE[request.requestType] === 'TRANSFER') return this.closeTransfer(user, request, body);
    const items = (request.requestedItems ?? []) as unknown as AssetTicketItem[];
    const forms = await this.prisma.assetForm.findMany({ where: { assetRequestId: request.id }, select: { purpose: true, status: true, sentAt: true } });
    const left = owedItems(items, forms);
    if (!left.length) throw new ConflictException('Nothing is left to give on this request. Refresh to see it.');
    const blocked = closeBlockedBy(KIND_OF_REQUEST_TYPE[request.requestType], forms, items);
    if (blocked) throw new ConflictException(blocked);
    const note = this.reasonNote(body);
    const next = closeLeft(items, left, await loadIssueNeeds(this.prisma, request), note, new Date(), await this.nameOf(user));
    const saved = await this.prisma.assetRequest.updateMany({ where: { id: request.id, updatedAt: request.updatedAt }, data: { requestedItems: next.items as any } });
    if (!saved.count) throw new ConflictException('This asset ticket just changed. Refresh and try again.');
    if (next.closed.length) {
      await this.notifications.sendNotification(request.employeeId!, 'assetForm', {
        title: `HR will not give an item on your request (${request.requestCode})`,
        message: `${next.closed.map((item) => `${item.assetType}${(item.quantity ?? 1) > 1 ? ` x${item.quantity}` : ''}`).join(', ')}. ${note}`,
        type: NotificationType.WARNING, link: `/tickets/${request.ticketId}`, entityId: request.ticketId, entityType: 'Ticket',
        dedupeKey: `asset-ticket-left-closed:${request.id}:${next.closed[0].closedAt}`,
      }).catch(() => undefined);
    }
    // It can be the last thing holding the ticket open.
    await this.syncStage(request.id, user);
    return this.forTicket(user, request.ticketId);
  }

  /** HR only: what is wrong with the assets on the ticket, in words, with the other ticket to open. */
  private async problems(request: any, items: AssetTicketItem[], forms: Array<{ purpose: string; status: string }>, clashes: Hold[], hold: Hold | null): Promise<Array<{ text: string; ticketId: string | null; ticketCode: string | null }>> {
    const kind = KIND_OF_REQUEST_TYPE[request.requestType];
    if (!PICKS_HELD.includes(kind) || !request.employeeId) return [];
    const others = clashes.filter((clash) => clash !== hold).map((clash) => ({ text: `${clash.assetCode} is also on ${clash.ticketCode ? 'another open ticket' : `open form ${clash.formCode}`}`, ticketId: clash.ticketId, ticketCode: clash.ticketCode }));
    // A finished return form took the old item back: it is meant to be gone.
    if (forms.some((form) => form.purpose === 'HANDOVER' && form.status === 'COMPLETED')) return others;
    // Matched the same way the employee's own list is.
    const held: any[] | null = await this.assets.listUserAllocations({ id: request.employeeId }, request.employeeId).catch(() => null);
    const has = held && new Set(held.map((allocation) => allocation.asset?.id));
    const gone = has ? items.filter((item) => item.assetId && item.given !== false && !item.old && !has.has(item.assetId)) : [];
    return [...gone.map((item) => ({ text: `${item.assetCode ?? 'This asset'} is not with ${String(request.employeeName ?? '').trim() || 'the employee'} now`, ticketId: null, ticketCode: null })), ...others];
  }

  /** HR ends a request that cannot go on. See asset-ticket-cancel.ts for what is released and what stays. */
  async hrCancel(user: any, requestId: string, body: any) {
    if (!(await this.canDecide(user))) throw new ForbiddenException('Only Admin (HR) can cancel an asset ticket.');
    const note = this.reasonNote(body);
    const now = new Date();
    const actor = { id: user.id as string, name: (await this.nameOf(user)) ?? 'HR' };
    const { request, scope } = await this.prisma.$transaction(async (tx: any) => {
      const request = await tx.assetRequest.findUnique({ where: { id: requestId } });
      if (!request?.ticketId) throw new NotFoundException('Asset ticket not found.');
      const forms = await tx.assetForm.findMany({ where: { assetRequestId: request.id }, select: { id: true, formCode: true, purpose: true, status: true, items: { select: { outcome: true } } } });
      const { scope, why } = hrCancelScope(KIND_OF_REQUEST_TYPE[request.requestType], request, forms);
      if (!scope) throw new ConflictException(why);
      await releaseForms(tx, request.id, actor, now, note);
      const rest = scope === 'REST' ? await endRest(tx, request, note, now, actor.name) : null;
      const saved = await tx.assetRequest.updateMany({
        where: { id: request.id, updatedAt: request.updatedAt, cancelledAt: null },
        data: rest ? { requestedItems: rest.items as any } : { cancelledAt: now, cancelledById: actor.id, cancelReason: note, status: 'CANCELLED' },
      });
      if (!saved.count) throw new ConflictException('This asset ticket just changed. Refresh and try again.');
      await tx.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'REQUEST', entityId: request.id, action: rest ? 'REST_ENDED' : 'HR_CANCELLED', metadata: { reason: note, ...(rest && { kept: rest.kept }) } } });
      return { request, scope };
    });
    if (request.employeeId) {
      await this.notifications.sendNotification(request.employeeId, 'assetForm', {
        title: scope === 'ALL' ? `HR cancelled your ${requestNoun(KIND_OF_REQUEST_TYPE[request.requestType])} ${request.requestCode}` : `HR closed the rest of your request ${request.requestCode}`,
        message: note, type: NotificationType.WARNING, link: `/tickets/${request.ticketId}`, entityId: request.ticketId, entityType: 'Ticket', dedupeKey: `asset-ticket-hr-cancelled:${request.id}`,
      }).catch(() => undefined);
    }
    if (scope === 'ALL') {
      await this.moveTicket(request.ticketId, 'CLOSED', user);
      await this.tellLeadsResult(request, user, `Cancelled by HR: ${note}`);
    } else await this.syncStage(request.id, user, true);
    return this.forTicket(user, request.ticketId);
  }

  /** Give to a colleague, approved, but it will not happen after all: the forms end and the item stays with the giver. */
  private async closeTransfer(user: any, request: any, body: any) {
    if (!APPROVED.includes(request.decision ?? '') || request.readyAt || request.handedOverAt || request.cancelledAt) throw new ConflictException('This request cannot be closed this way. Refresh to see it.');
    const note = this.reasonNote(body);
    const now = new Date();
    const byName = await this.nameOf(user);
    const items = ((request.requestedItems ?? []) as unknown as AssetTicketItem[]).map((item) => ({ ...item, given: false, decisionNote: note, closedAt: now.toISOString(), closedByName: byName }));
    const forms = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.assetRequest.updateMany({ where: { id: request.id, updatedAt: request.updatedAt, handedOverAt: null }, data: { requestedItems: items as any } });
      if (!saved.count) throw new ConflictException('This asset ticket just changed. Refresh and try again.');
      return cancelTransferForms(tx, request.id, { id: user.id, name: byName ?? 'HR' }, now, note);
    });
    const own = { link: `/tickets/${request.ticketId}`, entityId: request.ticketId, entityType: 'Ticket' };
    for (const id of new Set<string>([request.employeeId, ...forms.map((form) => form.recipientId)])) {
      const form = forms.find((entry) => entry.recipientId === id);
      await this.notifications.sendNotification(id, 'assetForm', {
        title: `${items.map((item) => item.assetCode).join(', ')} will not be given (${request.requestCode})`, message: `HR closed the request. ${note}`, type: NotificationType.WARNING,
        // The colleague cannot open the giver's ticket.
        ...(id === request.employeeId || !form ? own : { link: `/asset-forms/${form.id}`, entityId: form.id, entityType: 'AssetForm' }), dedupeKey: `asset-ticket-transfer-closed:${request.id}:${id}`,
      }).catch(() => undefined);
    }
    await this.syncStage(request.id, user);
    return this.forTicket(user, request.ticketId);
  }

  /** The profile's "Requested assets": a person's asset tickets and where each one is. Admins, HR, or the person. */
  async forUser(user: any, userId: string) {
    await this.assets.assertCanReadPersonAssets(user, userId, 'You can only view your own asset requests.');
    const requests = await this.prisma.assetRequest.findMany({ where: { employeeId: userId, ticketId: { not: null } }, orderBy: { createdAt: 'desc' }, take: 50 });
    if (!requests.length) return [];
    const transferIds = [...new Set(requests.map((request) => request.transferToUserId).filter((id): id is string => Boolean(id)))];
    const [forms, colleagues] = await Promise.all([
      this.prisma.assetForm.findMany({
        where: { assetRequestId: { in: requests.map((request) => request.id) } },
        select: { assetRequestId: true, purpose: true, status: true, sentAt: true, submittedAt: true, verifiedAt: true },
      }),
      transferIds.length ? this.prisma.user.findMany({ where: { id: { in: transferIds } }, select: { id: true, name: true } }) : Promise.resolve([]),
    ]);
    const nameOf = new Map((colleagues as Array<{ id: string; name: string }>).map((person) => [person.id, person.name.trim()]));
    return requests.map((request) => {
      const kind = KIND_OF_REQUEST_TYPE[request.requestType];
      const items = (request.requestedItems ?? []) as unknown as AssetTicketItem[];
      const own = forms.filter((form) => form.assetRequestId === request.id);
      const { stages, completed } = assetTicketStages(kind, request, own, stillWaiting(items, own), items);
      return {
        id: request.id, ticketId: request.ticketId, code: request.requestCode, kind, kindLabel: KIND_LABEL[kind], createdAt: request.createdAt,
        items: items.map((item) => ({ text: describeItem(kind, item), given: item.given ?? null, extra: Boolean(item.extra) })),
        status: profileStatus(stages, completed),
        stages,
        transferToName: request.transferToUserId ? nameOf.get(request.transferToUserId) ?? null : null,
        lostOn: request.lostOn, lostPlace: request.lostPlace, neededBy: request.requiredByDate ?? null,
        readyAt: request.readyAt, handedOverAt: request.handedOverAt,
        cancelledAt: request.cancelledAt, cancelReason: request.cancelReason,
        canCancel: user?.id === request.employeeId && !request.decision && !request.cancelledAt && request.managerDecision !== 'REJECTED',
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
      // Not while a manager-step request still waits for its manager: it is not HR's yet.
      where: { ticketId: { not: null }, decision: null, status: 'SUBMITTED', hrReminderCount: { lt: HR_REMINDER_LIMIT }, OR: hrMayDecide() },
      orderBy: { createdAt: 'asc' },
    });
    // Nothing for HR to do on a ticket that is on hold.
    const holds = await loadHolds(this.prisma, waiting);
    const due = waiting.filter((request: any) => !holds.get(request.id)?.hold).filter((request: any) => !managerWaiting(KIND_OF_REQUEST_TYPE[request.requestType], request) && hrReminderDue(request, now));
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
        type: NotificationType.WARNING, link: '/hrms?section=hr-approvals&view=assets', entityType: 'AssetRequest',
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
  private async moveTicket(ticketId: string, status: 'DONE' | 'CLOSED', user: any, byRequester = false) {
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
    // A cancel is the employee closing it, so the history names them.
    const changedById = byRequester ? user?.id : user?.id && user.id !== existing.createdById ? user.id : existing.assignedToId ?? user?.id;
    if (changedById) await this.prisma.ticketHistory.create({ data: { ticketId, field: 'status', oldValue: existing.status, newValue: status, changedById } }).catch(() => undefined);
    // Open Tickets pages refresh their list and counts at once; the change itself is already saved.
    await this.tickets.announceStatusChange(ticketId, status, changedById ?? '').catch(() => undefined);
  }

  /** The asset-ticket decision right: admins and the HR asset-ticket handlers. Also used for request photos. */
  async canDecide(user: any) {
    if (ADMIN_ROLES.includes(roleOf(user))) return true;
    const handlers = await this.mail.handlers();
    return handlers.some((handler) => handler.id === user?.id);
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
  /** What a request can be raised for: an item marked missing is left out until HR marks it found. */
  private async heldAssets(user: any): Promise<HeldAsset[]> {
    const allocations: any[] = await this.assets.listUserAllocations(user, user.id);
    const seen = new Set<string>();
    const lines = await this.prisma.assetFormItem.findMany({
      where: { active: true, assetId: { in: allocations.map((allocation) => allocation.asset?.id).filter(Boolean) } }, select: { assetId: true, form: { select: { formCode: true } } },
    });
    const formOf = new Map(lines.map((line) => [line.assetId, line.form.formCode]));
    return allocations
      .filter((allocation) => allocation.asset && !allocation.asset.missingSince && !hasLeftCompany(allocation.asset.status) && !seen.has(allocation.asset.id) && seen.add(allocation.asset.id))
      .map((allocation) => ({ id: allocation.asset.id, assetCode: allocation.asset.assetCode, assetType: allocation.asset.assetType?.name ?? null, brandModel: allocation.asset.brandModel ?? null, onForm: formOf.get(allocation.asset.id) ?? null, inRepair: allocation.asset.status === 'IN_REPAIR' }));
  }
}

export type { AssetTicketKind };
