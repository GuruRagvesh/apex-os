import { BadRequestException, Inject, Injectable, Logger, Optional, forwardRef } from '@nestjs/common';
import { NotificationType, Prisma } from '@prisma/client';
import { NotificationEventService } from '../../../operations/notifications/notification-event.service';
import { SalesCrmDeliveryEnvelope, SalesCrmNotificationInput } from './sales-crm-common.types';
import { SalesCrmRealtimeService } from './sales-crm-realtime.service';
import { topicsForEvent } from './sales-crm-realtime-topics';

/** Preference key for Sales CRM popups, e.g. `salesCrm.lead.created`. */
export const salesCrmPopupKey = (eventType: string) => `salesCrm.${eventType}`;

@Injectable()
export class SalesCrmNotificationService {
  private readonly logger = new Logger(SalesCrmNotificationService.name);

  constructor(
    private readonly realtime: SalesCrmRealtimeService,
    @Optional() @Inject(forwardRef(() => NotificationEventService)) private readonly notificationEvents?: NotificationEventService,
  ) {}

  /** Historical/import path: CRM history only, with no Apex bell, no emit and no push. */
  async persistHistorical(tx: Prisma.TransactionClient, input: SalesCrmNotificationInput & { legacyId: string; migrationBatchId: string }) {
    return (tx as any).salesCrmNotification.create({ data: { ...this.crmData(input), sourceEventId: null, legacyId: input.legacyId, migrationBatchId: input.migrationBatchId } });
  }

  /** New-event path. The caller delivers the returned envelope only after commit. */
  async persistNew(tx: Prisma.TransactionClient, input: SalesCrmNotificationInput): Promise<SalesCrmDeliveryEnvelope> {
    if (!input.sourceEventId) throw new BadRequestException('sourceEventId is required for a new Sales CRM notification');
    await (tx as any).salesCrmNotification.upsert({ where: { sourceEventId_targetUserId: { sourceEventId: input.sourceEventId, targetUserId: input.targetUserId } }, create: this.crmData(input), update: {} });
    const dedupeKey = input.sourceEventId;
    const apex = await (tx as any).notification.upsert({
      where: { userId_dedupeKey: { userId: input.targetUserId, dedupeKey } },
      create: { userId: input.targetUserId, title: input.title, message: input.message, type: input.apexType ?? NotificationType.INFO, link: input.actionUrl ?? null, entityId: input.entityId, entityType: 'sales_crm', dedupeKey },
      update: {},
    });
    // Only ids, topics and the popup flag leave this method; title/message stay in the durable rows.
    return {
      userId: input.targetUserId,
      eventId: input.sourceEventId,
      notificationId: apex.id,
      topics: topicsForEvent(input.eventType),
      popup: await this.popupAllowed(input.targetUserId, input.eventType),
    };
  }

  async persistNewBatch(tx: Prisma.TransactionClient, inputs: SalesCrmNotificationInput[]) {
    const envelopes: SalesCrmDeliveryEnvelope[] = [];
    for (const input of inputs) envelopes.push(await this.persistNew(tx, input));
    return envelopes;
  }

  /**
   * "Information added" grouping (18 Dec 2026): repeated edits or notes by the same person on the same lead within
   * `windowMs` update the recipient's still-unread notification instead of adding another. `build` gets the open
   * group's stored metadata (or null for a new group) and returns the wording and metadata to store. An updated group
   * refreshes the bell silently (no second popup).
   */
  async persistGrouped(
    tx: Prisma.TransactionClient,
    input: SalesCrmNotificationInput,
    groupEventTypes: readonly string[],
    windowMs: number,
    build: (previous: Record<string, unknown> | null) => { title: string; message: string; metadata: Prisma.InputJsonValue },
  ): Promise<SalesCrmDeliveryEnvelope> {
    const db = tx as any;
    if (input.leadId && input.actorId) {
      const open = await db.salesCrmNotification.findFirst({
        where: { targetUserId: input.targetUserId, actorId: input.actorId, leadId: input.leadId, eventType: { in: [...groupEventTypes] }, sourceEventId: { not: null }, createdAt: { gte: new Date(Date.now() - windowMs) } },
        orderBy: { createdAt: 'desc' },
        select: { id: true, sourceEventId: true, metadata: true },
      });
      const apex = open ? await db.notification.findFirst({ where: { userId: input.targetUserId, dedupeKey: open.sourceEventId, isRead: false }, select: { id: true } }) : null;
      if (open && apex) {
        const previous = open.metadata && typeof open.metadata === 'object' && !Array.isArray(open.metadata) ? open.metadata as Record<string, unknown> : {};
        const next = build(previous);
        await db.salesCrmNotification.update({ where: { id: open.id }, data: { title: next.title, message: next.message, metadata: next.metadata } });
        await db.notification.update({ where: { id: apex.id }, data: { title: next.title, message: next.message } });
        return { userId: input.targetUserId, eventId: input.sourceEventId!, notificationId: apex.id, topics: topicsForEvent(input.eventType), popup: false };
      }
    }
    const fresh = build(null);
    return this.persistNew(tx, { ...input, title: fresh.title, message: fresh.message, metadata: fresh.metadata });
  }

  /** Echo for the actor's other tabs: no notification, no popup. */
  actorEcho(actorId: string, eventId: string, eventType: string): SalesCrmDeliveryEnvelope {
    return { userId: actorId, eventId, notificationId: null, topics: topicsForEvent(eventType), popup: false };
  }

  /** Best effort, after commit: a failing emit is logged and never reaches the caller. */
  deliverAfterCommit(envelopes: SalesCrmDeliveryEnvelope | SalesCrmDeliveryEnvelope[] | null | undefined) {
    const list = Array.isArray(envelopes) ? envelopes : envelopes ? [envelopes] : [];
    for (const envelope of list) {
      try { this.realtime.deliver(envelope); }
      catch (error: any) { this.logger.warn(`Sales CRM delivery failed: ${error?.message ?? error}`); }
    }
  }

  /** Preferences + quiet hours; any failure means no popup (the bell row still exists). */
  private async popupAllowed(userId: string, eventType: string): Promise<boolean> {
    if (!this.notificationEvents) return false;
    try { return (await this.notificationEvents.popupAllowed(userId, salesCrmPopupKey(eventType))) === true; }
    catch (error: any) {
      this.logger.warn(`Sales CRM popup check failed: ${error?.message ?? error}`);
      return false;
    }
  }

  private crmData(input: SalesCrmNotificationInput): Prisma.SalesCrmNotificationUncheckedCreateInput {
    return { sourceEventId: input.sourceEventId ?? null, actorId: input.actorId ?? null, targetUserId: input.targetUserId, eventType: input.eventType, entityType: input.entityType, entityId: input.entityId, leadId: input.leadId ?? null, requirementId: input.requirementId ?? null, followupId: input.followupId ?? null, actionUrl: input.actionUrl ?? null, title: input.title, message: input.message, metadata: input.metadata ?? {} };
  }
}
