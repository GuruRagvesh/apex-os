import { BadRequestException, Injectable } from '@nestjs/common';
import { NotificationType, Prisma } from '@prisma/client';
import { SalesCrmDeliveryEnvelope, SalesCrmNotificationInput } from './sales-crm-common.types';
import { SalesCrmRealtimeService } from './sales-crm-realtime.service';

@Injectable()
export class SalesCrmNotificationService {
  constructor(private readonly realtime: SalesCrmRealtimeService) {}

  /** Historical/import path: CRM history only, with no Apex bell or delivery. */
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
    return { userId: input.targetUserId, eventKey: input.eventType, notification: { id: apex.id, title: apex.title, message: apex.message, type: apex.type, link: apex.link, entityId: apex.entityId, entityType: apex.entityType, dedupeKey: apex.dedupeKey } };
  }

  async persistNewBatch(tx: Prisma.TransactionClient, inputs: SalesCrmNotificationInput[]) {
    const envelopes: SalesCrmDeliveryEnvelope[] = [];
    for (const input of inputs) envelopes.push(await this.persistNew(tx, input));
    return envelopes;
  }

  deliverAfterCommit(envelopes: SalesCrmDeliveryEnvelope | SalesCrmDeliveryEnvelope[]) {
    for (const envelope of Array.isArray(envelopes) ? envelopes : [envelopes]) this.realtime.deliver(envelope);
  }

  private crmData(input: SalesCrmNotificationInput): Prisma.SalesCrmNotificationUncheckedCreateInput {
    return { sourceEventId: input.sourceEventId ?? null, actorId: input.actorId ?? null, targetUserId: input.targetUserId, eventType: input.eventType, entityType: input.entityType, entityId: input.entityId, leadId: input.leadId ?? null, requirementId: input.requirementId ?? null, followupId: input.followupId ?? null, actionUrl: input.actionUrl ?? null, title: input.title, message: input.message, metadata: input.metadata ?? {} };
  }
}
