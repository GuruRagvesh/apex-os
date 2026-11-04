import { BadRequestException, Injectable } from '@nestjs/common';
import { NotificationType, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { SalesCrmAuditService } from './sales-crm-audit.service';
import { SalesCrmDeliveryEnvelope } from './sales-crm-common.types';
import { SALES_CRM_LIFECYCLE_EVENTS, SalesCrmLifecycleEventCode, SalesCrmNotificationPriority } from './sales-crm-lifecycle-events';
import { SalesCrmNotificationService } from './sales-crm-notification.service';
import { SalesCrmRecipientInput, SalesCrmRecipientResolverService } from './sales-crm-recipient-resolver.service';

export interface SalesCrmLifecycleInput extends Omit<SalesCrmRecipientInput, 'eventType'> {
  eventType: SalesCrmLifecycleEventCode;
  aggregateId: string;
  title: string;
  message: string;
  actionUrl?: string | null;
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

    const targetUserIds = await this.recipients.resolve(tx, input);
    return this.notifications.persistNewBatch(tx, targetUserIds.map((targetUserId) => ({
      sourceEventId,
      actorId: input.actorId,
      targetUserId,
      eventType: input.eventType,
      entityType: config.entityType,
      entityId: input.aggregateId,
      leadId: input.leadId,
      requirementId: input.requirementId,
      followupId: input.followupId,
      actionUrl: input.actionUrl,
      title: input.title,
      message: input.message,
      metadata: input.metadata,
      apexType: config.priority === SalesCrmNotificationPriority.HIGH ? NotificationType.WARNING : NotificationType.INFO,
    })));
  }

  deliverAfterCommit(envelopes: SalesCrmDeliveryEnvelope[]) {
    this.notifications.deliverAfterCommit(envelopes);
  }
}
