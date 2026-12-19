import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import { NotificationType, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { SalesCrmAuditService } from './sales-crm-audit.service';
import { SalesCrmDeliveryEnvelope, SalesCrmNotificationInput } from './sales-crm-common.types';
import { SALES_CRM_LIFECYCLE_EVENTS, SalesCrmLifecycleEventCode, SalesCrmNotificationPriority } from './sales-crm-lifecycle-events';
import { SalesCrmCopyContext, SalesCrmCopyRole, contextCopyFor, copyFor, targetFor } from './sales-crm-notification-copy';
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
  /**
   * Audit and the actor's own refresh only, no notification (18 Dec 2026: one notification per action). Used when the
   * same action already tells everyone, e.g. a follow-up set while changing stage is named in the stage notification.
   */
  silent?: boolean;
}

/** Codes whose wording names the lead, actor and details (contextCopyFor). Others keep the fixed catalogue copy. */
const CONTEXT_CODES = new Set<string>(['lead.created', 'lead.stage_changed', 'followup.created', 'followup.completed', 'requirement.received', 'lead.owner_changed', 'lead.updated', 'lead.note_added']);
/** "Information added": edits and notes by one person on one lead group into one unread notification for 30 minutes. */
const GROUPED_CODES: readonly string[] = ['lead.updated', 'lead.note_added'];
export const SALES_CRM_INFO_GROUP_WINDOW_MS = 30 * 60 * 1000;
const text = (value: unknown, max = 120): string | null => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);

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
    const auditOnly = input.silent === true || (!config.notifyAdmins && !config.notifyStakeholders && !config.explicitOnly);
    const targetUserIds = auditOnly ? [] : await this.recipients.resolve(tx, input);
    // WP-20 (D3): the link comes from the catalogue, never from the producer; ids only. The wording is the catalogue's
    // fixed copy, or (18 Dec 2026) contextual copy built from what the server reads here (contextCopyFor).
    const fixed = copyFor(input.eventType);
    const context = targetUserIds.length && CONTEXT_CODES.has(input.eventType) ? await this.copyContext(tx, input) : null;
    // An administrator's copy of their own change says "You" (notifyAdminActor).
    const copyForUser = (userId: string) => (context && contextCopyFor(input.eventType, userId === input.actorId ? { ...context, actorName: 'You' } : context, this.roleOf(userId, context))) || fixed;
    const actionUrl = targetFor(input.eventType, { leadId: input.leadId, requirementId: input.requirementId, clientId: config.entityType === 'client' ? input.aggregateId : null, trainerId: config.entityType === 'trainer' ? input.aggregateId : null });
    const inputs = targetUserIds.map((targetUserId) => {
      const copy = copyForUser(targetUserId);
      return {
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
      };
    });
    const envelopes = GROUPED_CODES.includes(input.eventType)
      ? await this.persistInformationAdded(tx, inputs, context)
      : await this.notifications.persistNewBatch(tx, inputs);
    // Your own change never pops up; it is only in the bell.
    for (const envelope of envelopes) if (envelope.userId === input.actorId) envelope.popup = false;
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

  private async persistInformationAdded(tx: Prisma.TransactionClient, inputs: SalesCrmNotificationInput[], context: SalesCrmCopyContext | null): Promise<SalesCrmDeliveryEnvelope[]> {
    const envelopes: SalesCrmDeliveryEnvelope[] = [];
    for (const item of inputs) {
      envelopes.push(await this.notifications.persistGrouped(tx, item, GROUPED_CODES, SALES_CRM_INFO_GROUP_WINDOW_MS, (previous) => {
        const before = Array.isArray(previous?.fields) ? (previous!.fields as unknown[]).filter((f): f is string => typeof f === 'string') : [];
        const fields = [...new Set([...before, ...(context?.fields ?? [])])].slice(0, 20);
        const noteAdded = previous?.noteAdded === true || item.eventType === 'lead.note_added';
        const own = item.targetUserId === item.actorId ? { actorName: 'You' } : {};
        const copy = (context && contextCopyFor('lead.updated', { ...context, fields, noteAdded, ...own }, this.roleOf(item.targetUserId, context))) || { title: item.title, message: item.message };
        // Field names and a flag only; values and note text never go into the stored metadata.
        return { title: copy.title, message: copy.message, metadata: { fields, noteAdded } };
      }));
    }
    return envelopes;
  }

  private roleOf(userId: string, ctx: SalesCrmCopyContext): SalesCrmCopyRole {
    if (ctx.newOwnerId && userId === ctx.newOwnerId) return 'newOwner';
    if (ctx.previousOwnerId && userId === ctx.previousOwnerId) return 'previousOwner';
    if (ctx.ownerId && userId === ctx.ownerId) return 'owner';
    return 'other';
  }

  /**
   * Reads what the wording needs on the transaction client (so rows written in this transaction are seen). From producer
   * metadata only stage labels, field names, a follow-up type and date, and owner ids (resolved to names here) are used.
   * Any failure returns null and the fixed copy is used: wording never fails a business write.
   */
  private async copyContext(tx: Prisma.TransactionClient, input: SalesCrmLifecycleInput): Promise<SalesCrmCopyContext | null> {
    try {
      const db = tx as any;
      const meta = (input.metadata && typeof input.metadata === 'object' && !Array.isArray(input.metadata) ? input.metadata : {}) as Record<string, any>;
      const ctx: SalesCrmCopyContext = {};
      let leadId = input.leadId ?? null;
      if (input.followupId) {
        const followup = await db.followUp?.findUnique({ where: { id: input.followupId }, select: { leadId: true, type: true, dueAt: true } });
        if (followup) { leadId = leadId ?? followup.leadId; ctx.followupType = text(followup.type, 40); ctx.followupDueAt = followup.dueAt ?? null; }
      }
      if (input.requirementId) {
        const requirement = await db.requirement?.findUnique({ where: { id: input.requirementId }, select: { leadId: true, title: true } });
        if (requirement) { leadId = leadId ?? requirement.leadId; ctx.requirementTitle = text(requirement.title, 80); }
        ctx.requirementStage = text(meta.stage, 40);
      }
      if (!leadId) return null;
      const lead = await db.lead?.findUnique({ where: { id: leadId }, select: { poc: true, company: true, ownerId: true } });
      if (!lead) return null;
      ctx.poc = lead.poc; ctx.company = lead.company; ctx.ownerId = lead.ownerId ?? null;
      if (input.eventType === 'lead.stage_changed') {
        ctx.fromStage = text(meta.fromStage, 40); ctx.toStage = text(meta.toStage, 40);
        const next = meta.nextFollowup && typeof meta.nextFollowup === 'object' ? meta.nextFollowup : null;
        if (next) { ctx.nextFollowupType = text(next.type, 40); ctx.nextFollowupDueAt = text(next.dueAt, 40); }
      }
      if (input.eventType === 'lead.updated') ctx.fields = Array.isArray(meta.fields) ? meta.fields.filter((f: unknown) => typeof f === 'string').slice(0, 20) : [];
      if (input.eventType === 'lead.note_added') ctx.noteAdded = true;
      if (input.eventType === 'lead.owner_changed') {
        ctx.previousOwnerId = text(meta.fromOwnerId, 64) ?? input.previousOwnerId ?? null;
        ctx.newOwnerId = text(meta.toOwnerId, 64) ?? lead.ownerId ?? null;
      }
      const ids = [...new Set([input.actorId, ctx.ownerId, ctx.previousOwnerId, ctx.newOwnerId].filter((id): id is string => Boolean(id)))];
      const users: any[] = ids.length ? (await db.user?.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })) ?? [] : [];
      const name = (id: string | null | undefined) => (id ? text(users.find((u) => u.id === id)?.name, 60) : null);
      ctx.actorName = name(input.actorId);
      ctx.ownerName = name(ctx.ownerId);
      ctx.previousOwnerName = name(ctx.previousOwnerId);
      ctx.newOwnerName = name(ctx.newOwnerId);
      return ctx;
    } catch (error: any) {
      this.logger.warn(`Sales CRM notification wording fell back to fixed copy: ${error?.message ?? error}`);
      return null;
    }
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
