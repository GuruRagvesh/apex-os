import { BadRequestException, Injectable } from '@nestjs/common';
import { NotificationType, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { SalesCrmAuditService } from './sales-crm-audit.service';
import { SalesCrmDeliveryEnvelope } from './sales-crm-common.types';
import { SALES_CRM_LIFECYCLE_EVENTS, SalesCrmLifecycleEventCode, SalesCrmNotificationPriority } from './sales-crm-lifecycle-events';
import { copyFor, targetFor } from './sales-crm-notification-copy';
import { SalesCrmNotificationService } from './sales-crm-notification.service';
import { SalesCrmRecipientInput, SalesCrmRecipientResolverService } from './sales-crm-recipient-resolver.service';
import { topicsForEvent } from './sales-crm-realtime-topics';

export interface SalesCrmLifecycleInput extends Omit<SalesCrmRecipientInput, 'eventType'> {
  eventType: SalesCrmLifecycleEventCode;
  aggregateId: string;
  metadata?: Prisma.InputJsonValue;
}

@Injectable()
export class SalesCrmEventsService {
  constructor(
    private readonly audit: SalesCrmAuditService,
    private readonly recipients: SalesCrmRecipientResolverService,
    private readonly notifications: SalesCrmNotificationService,
  ) {}

  async record(tx: Prisma.TransactionClient, input: SalesCrmLifecycleInput): Promise<SalesCrmDeliveryEnvelope[]> {
    const config = SALES_CRM_LIFECYCLE_EVENTS[input.eventType];
    if (!config) throw new BadRequestException(`Unknown Sales CRM lifecycle event: ${input.eventType}`);
    if (!input.actorId) throw new BadRequestException('actorId is required for a new Sales CRM lifecycle event');

    const sourceEventId = randomUUID();
    await this.audit.record({
      actorId: input.actorId,
      action: `crm.${input.eventType}`,
      entityType: `sales_crm.${config.entityType}`,
      entityId: input.aggregateId,
      metadata: { sourceEventId, ...(input.metadata as Record<string, unknown> ?? {}) },
    }, tx);

    // WP-20: audit-only codes notify nobody; they only refresh the actor's own tabs.
    const auditOnly = !config.notifyAdmins && !config.notifyStakeholders && !config.explicitOnly;
    const targetUserIds = auditOnly ? [] : await this.recipients.resolve(tx, input);
    // WP-20 (D3): copy and link come from the catalogue, never from the producer; ids only.
    const copy = copyFor(input.eventType);
    const actionUrl = targetFor(input.eventType, { leadId: input.leadId, requirementId: input.requirementId, clientId: config.entityType === 'client' ? input.aggregateId : null, trainerId: config.entityType === 'trainer' ? input.aggregateId : null });
    const envelopes = await this.notifications.persistNewBatch(tx, targetUserIds.map((targetUserId) => ({
      sourceEventId,
      actorId: input.actorId,
      targetUserId,
      eventType: input.eventType,
      entityType: config.entityType,
      entityId: input.aggregateId,
      leadId: input.leadId,
      requirementId: input.requirementId,
      followupId: input.followupId,
      actionUrl,
      title: copy.title,
      message: copy.message,
      metadata: input.metadata,
      apexType: config.priority === SalesCrmNotificationPriority.HIGH ? NotificationType.WARNING : NotificationType.INFO,
    })));
    // One echo (n: null) so the actor's other tabs refresh. Skipped when the actor
    // already has a recipient envelope for this event, which refreshes them too
    // and must not be dropped by the client's duplicate-id check.
    if (!envelopes.some((envelope) => envelope.userId === input.actorId)) {
      envelopes.push(this.notifications.actorEcho(input.actorId, sourceEventId, input.eventType));
    }
    if (topicsForEvent(input.eventType).includes('dashboard')) {
      for (const userId of await this.recipients.dashboardObservers(tx, input)) {
        if (!envelopes.some((envelope) => envelope.userId === userId)) {
          envelopes.push(this.notifications.actorEcho(userId, sourceEventId, input.eventType));
        }
      }
    }
    return envelopes;
  }

  /** Call only after the transaction resolved. Never throws. */
  deliverAfterCommit(envelopes: SalesCrmDeliveryEnvelope[]) {
    try { this.notifications.deliverAfterCommit(envelopes); }
    catch { /* Delivery is best effort and never fails the committed business call. */ }
  }
}
