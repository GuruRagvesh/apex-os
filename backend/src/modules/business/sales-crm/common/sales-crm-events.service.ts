import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import { NotificationType, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { SalesCrmAuditService } from './sales-crm-audit.service';
import { SalesCrmDeliveryEnvelope } from './sales-crm-common.types';
import { SALES_CRM_LIFECYCLE_EVENTS, SalesCrmLifecycleEventCode, SalesCrmNotificationPriority } from './sales-crm-lifecycle-events';
import { copyFor, targetFor } from './sales-crm-notification-copy';
import { SalesCrmNotificationService } from './sales-crm-notification.service';
import { SalesCrmRecipientInput, SalesCrmRecipientResolverService } from './sales-crm-recipient-resolver.service';
import { topicsForEvent } from './sales-crm-realtime-topics';
import { PrismaService } from '../../../../prisma/prisma.service';

/**
 * Dashboard observers are found after commit, not inside the write transaction. Finding them reads every
 * active member's entitlement; inside the transaction that held the connection while each lookup waited for
 * another one from the pool, so concurrent writes ran past Prisma's 5 s transaction limit (s19, 8 Dec 2026).
 * The pending lookup rides on the returned array, hidden, so every caller's record → deliverAfterCommit stays as it is.
 */
const DASHBOARD_OBSERVERS = Symbol('salesCrmDashboardObservers');
interface PendingObservers { input: SalesCrmRecipientInput; sourceEventId: string }
type EnvelopesWithObservers = SalesCrmDeliveryEnvelope[] & { [DASHBOARD_OBSERVERS]?: PendingObservers };

export interface SalesCrmLifecycleInput extends Omit<SalesCrmRecipientInput, 'eventType'> {
  eventType: SalesCrmLifecycleEventCode;
  aggregateId: string;
  metadata?: Prisma.InputJsonValue;
}

@Injectable()
export class SalesCrmEventsService {
  private readonly logger = new Logger(SalesCrmEventsService.name);

  constructor(
    private readonly audit: SalesCrmAuditService,
    private readonly recipients: SalesCrmRecipientResolverService,
    private readonly notifications: SalesCrmNotificationService,
    @Optional() private readonly prisma?: PrismaService,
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
      Object.defineProperty(envelopes, DASHBOARD_OBSERVERS, { value: { input, sourceEventId } satisfies PendingObservers, enumerable: false });
    }
    return envelopes;
  }

  /**
   * Call only after the transaction resolved. Never throws, and the returned promise never rejects: callers
   * need not await it. Delivers the envelopes, then sends a silent refresh hint to dashboard observers.
   */
  deliverAfterCommit(envelopes: SalesCrmDeliveryEnvelope[]): Promise<void> {
    try { this.notifications.deliverAfterCommit(envelopes); }
    catch { /* Delivery is best effort and never fails the committed business call. */ }
    const pending = (envelopes as EnvelopesWithObservers | null | undefined)?.[DASHBOARD_OBSERVERS];
    if (!pending || !this.prisma) return Promise.resolve();
    return this.refreshObservers(envelopes, pending).catch((error: any) => {
      this.logger.warn(`Sales CRM dashboard refresh failed: ${error?.message ?? error}`);
    });
  }

  /** One silent refresh per observer who has no envelope for this event yet (no notification row, no popup). */
  private async refreshObservers(envelopes: SalesCrmDeliveryEnvelope[], { input, sourceEventId }: PendingObservers) {
    const told = new Set(envelopes.map((envelope) => envelope.userId));
    for (const userId of await this.recipients.dashboardObservers(this.prisma!, input)) {
      if (told.has(userId)) continue;
      told.add(userId);
      this.notifications.deliverAfterCommit(this.notifications.actorEcho(userId, sourceEventId, input.eventType));
    }
  }
}
