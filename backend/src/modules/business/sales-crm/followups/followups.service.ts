import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { EventLoggerService, OperationalAction } from '../../../../common/services/event-logger.service';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { SalesCrmFileService } from '../common/sales-crm-file.service';
import { lockFollowup, lockLead } from '../common/sales-crm-row-locks';
import { recordActivityMonotonically } from '../leads/lead-activity-clock';
import { LeadAccessPolicy } from '../leads/lead-access.policy';
import { leadAccessInclude } from '../leads/lead-includes';
import { containsSensitiveText, toActivityView, toFollowupView } from '../leads/lead-response.mapper';
import { CompleteFollowupDto } from './dto/complete-followup.dto';
import { CreateFollowupDto } from './dto/create-followup.dto';
import { UpdateFollowupDto } from './dto/update-followup.dto';
import { FollowupLifecycleService } from './followup-lifecycle.service';
import { recalculateNextFollowUpAt } from './followup-recalculate';
import { istDate, istTime, parseIstDateTime } from './followup-time';
import { CRM_PERSON } from '../common/sales-crm-person';
import { resolveOccurredAt } from '../common/occurred-at';

const CREATED_BY = CRM_PERSON;
const FOLLOWUP_INCLUDE = { createdBy: CREATED_BY, voiceNoteFile: { select: { id: true, fileName: true, mimeType: true, sizeBytes: true } } };

/**
 * Follow-up routes (WP-11a). Ported from the standalone CRM's addFollowup,
 * followups, updateFollowup, completeFollowup and deleteFollowup.
 *
 * Every mutation runs in one transaction that first takes the lead row lock
 * (so the lead's nextFollowUpAt recalculation is serialised), then the
 * follow-up row lock, and re-reads state under the lock. Reads that decide the
 * outcome are never taken before the lock. Create and complete reuse the WP-09
 * FollowupLifecycleService; edit and delete are Admin / Super Admin only
 * (D11-7, C-6) and removal is deletion, there is no Cancelled status (D11-8).
 */
@Injectable()
export class FollowupsService {
  private readonly logger = new Logger(FollowupsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalesAccessService,
    private readonly policy: LeadAccessPolicy,
    private readonly lifecycle: FollowupLifecycleService,
    private readonly events: SalesCrmEventsService,
    private readonly eventLogger: EventLoggerService,
    private readonly files: SalesCrmFileService,
  ) {}

  async list(leadId: string, user: any) {
    const lead = await this.access.findDirectoryLead(leadId, user, leadAccessInclude(user));
    const followups = await this.prisma.followUp.findMany({
      where: { leadId },
      orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }],
      include: FOLLOWUP_INCLUDE,
    });
    const now = new Date();
    return followups.map((followup) => toFollowupView(followup, lead, user, this.policy, now));
  }

  async create(leadId: string, dto: CreateFollowupDto, user: any) {
    const now = new Date();
    const { dueAt, omitLegacyTime } = this.resolveDueAt(dto, now);
    // Shared-directory operation: directory visibility plus followups.manage. Ownership is not required and grants nothing else.
    const lead = await this.access.findDirectoryLead(leadId, user, leadAccessInclude(user));
    this.policy.assertOperation(lead, user, 'manageFollowups');

    const type = (dto.type ?? 'General').trim();
    const nextAction = dto.nextAction?.trim();
    const note = dto.note?.trim();

    if (dto.creationRequestId) {
      const replayed = await this.findReplay(dto.creationRequestId, leadId, user.id, dueAt, type);
      if (replayed) return toFollowupView(replayed, lead, user, this.policy);
    }

    let outcome;
    try {
      outcome = await this.prisma.$transaction(async (tx) => {
        const locked = await lockLead(tx, leadId);
        if (!locked || locked.deletedAt) throw new NotFoundException('Lead not found');
        await recordActivityMonotonically(tx, leadId, now);
        const result = await this.lifecycle.processLifecycle(tx, {
          leadId,
          actor: { id: user.id, name: user.name },
          dueAt,
          dueAtValidated: true,
          type,
          nextAction,
          note,
          creationRequestId: dto.creationRequestId,
          omitLegacyTime,
          source: 'MANUAL',
          sourceStage: lead.leadStage,
          activityType: 'Follow-up Added',
          activityComment: nextAction ?? note ?? type,
          activityMessage: `${type} scheduled for ${dueAt.toISOString()}`,
          activityOccurredAt: now,
          containsSensitiveData: containsSensitiveText(`${nextAction ?? ''} ${note ?? ''}`),
        });
        const followup = await tx.followUp.findUniqueOrThrow({ where: { id: result.createdFollowupId }, include: FOLLOWUP_INCLUDE });
        return { followup, envelopes: result.envelopes };
      });
    } catch (error: any) {
      // Two simultaneous requests with the same creationRequestId: the loser re-reads the winner.
      if (error?.code === 'P2002' && dto.creationRequestId) {
        const replayed = await this.findReplay(dto.creationRequestId, leadId, user.id, dueAt, type);
        if (replayed) return toFollowupView(replayed, lead, user, this.policy);
      }
      throw error;
    }

    this.events.deliverAfterCommit(outcome.envelopes);
    this.eventLogger.log({ actorId: user.id, entityType: 'Lead', entityId: leadId, action: OperationalAction.LEAD_FOLLOWUP_ADDED }).catch(() => {});
    return toFollowupView(outcome.followup, lead, user, this.policy);
  }

  /** Edit or reschedule (Admin / Super Admin). */
  async update(leadId: string, followupId: string, dto: UpdateFollowupDto, user: any) {
    this.assertAdmin(user, 'Only an admin can edit follow-ups');
    if (dto.status === undefined && dto.dueAt === undefined && dto.nextAction === undefined && dto.note === undefined) {
      throw new BadRequestException('Provide at least one of status, dueAt, nextAction or note');
    }
    const lead = await this.access.findAccessibleLead(leadId, user, leadAccessInclude(user), 'write');
    const requestedDueAt = dto.dueAt !== undefined ? this.parseInstant(dto.dueAt) : undefined;

    const outcome = await this.prisma.$transaction(async (tx) => {
      const locked = await lockLead(tx, leadId);
      if (!locked || locked.deletedAt) throw new NotFoundException('Lead not found');
      const row = await lockFollowup(tx, followupId);
      if (!row || row.leadId !== leadId) throw new NotFoundException('Follow-up not found on this lead');
      const existing = await tx.followUp.findUniqueOrThrow({ where: { id: followupId } });

      const nextStatus = dto.status ?? existing.status;
      const reopening = existing.status === 'Completed' && nextStatus === 'Pending';
      const effectiveDueAt = requestedDueAt ?? existing.dueAt;
      const now = new Date();
      if (nextStatus === 'Pending' && (requestedDueAt !== undefined || reopening)) {
        if (!effectiveDueAt || effectiveDueAt.getTime() <= now.getTime()) {
          throw new BadRequestException('Pending follow-up date must be in the future');
        }
      }

      const data: Record<string, unknown> = {};
      if (dto.status !== undefined) {
        data.status = dto.status;
        if (dto.status === 'Completed' && existing.status !== 'Completed') data.completedAt = now;
        if (dto.status === 'Pending') data.completedAt = null;
      }
      if (requestedDueAt !== undefined) {
        data.dueAt = requestedDueAt;
        data.followupDate = istDate(requestedDueAt);
        data.followupTime = istTime(requestedDueAt);
      }
      if (dto.nextAction !== undefined) data.nextAction = dto.nextAction.trim();
      if (dto.note !== undefined) data.note = dto.note.trim() || null;

      // Compare-and-set on the status we validated against; the row lock makes a miss impossible, this is defence in depth.
      const updated = await tx.followUp.updateMany({ where: { id: followupId, leadId, status: existing.status }, data });
      if (updated.count !== 1) {
        throw new ConflictException({ code: SALES_CRM_ERROR.FOLLOWUP_CONFLICT, message: 'The follow-up changed while you were saving. Reload and try again.' });
      }
      await recalculateNextFollowUpAt(tx, leadId);
      await recordActivityMonotonically(tx, leadId, now);
      await tx.leadActivity.create({
        data: {
          leadId,
          activityType: 'Follow-up Updated',
          comment: dto.nextAction?.trim() ?? `Follow-up status changed to ${nextStatus}`,
          stage: lead.leadStage,
          createdById: user.id,
          containsSensitiveData: containsSensitiveText(`${dto.nextAction ?? ''} ${dto.note ?? ''}`),
          occurredAt: now,
        },
      });
      const envelopes = await this.events.record(tx, {
        eventType: 'followup.updated',
        aggregateId: followupId,
        actorId: user.id,
        leadId,
        followupId,
        metadata: {
          followupId,
          before: { status: existing.status, dueAt: existing.dueAt?.toISOString() ?? null, nextAction: existing.nextAction },
          after: { status: nextStatus, dueAt: effectiveDueAt?.toISOString() ?? null, nextAction: dto.nextAction?.trim() ?? existing.nextAction },
        },
      });
      const followup = await tx.followUp.findUniqueOrThrow({ where: { id: followupId }, include: FOLLOWUP_INCLUDE });
      return { followup, envelopes };
    });

    this.events.deliverAfterCommit(outcome.envelopes);
    return toFollowupView(outcome.followup, lead, user, this.policy);
  }

  /** PATCH /followups/:id: the same edit, addressed by follow-up id only. */
  async updateById(followupId: string, dto: UpdateFollowupDto, user: any) {
    this.assertAdmin(user, 'Only an admin can edit follow-ups');
    const existing = await this.prisma.followUp.findUnique({ where: { id: followupId }, select: { leadId: true } });
    if (!existing) throw new NotFoundException('Follow-up not found');
    return this.update(existing.leadId, followupId, dto, user);
  }

  async complete(leadId: string, followupId: string, dto: CompleteFollowupDto, user: any) {
    // Same narrow rule as create: directory visibility plus followups.manage. Dashboard and the Lead Follow-up tab both call this.
    const lead = await this.access.findDirectoryLead(leadId, user, leadAccessInclude(user));
    this.policy.assertOperation(lead, user, 'manageFollowups');
    const seen = await this.prisma.followUp.findUnique({ where: { id: followupId }, select: { leadId: true, status: true } });
    if (!seen || seen.leadId !== leadId) throw new NotFoundException('Follow-up not found on this lead');
    if (seen.status !== 'Pending') throw new BadRequestException('Follow-up is already completed');

    // When the follow-up was done (the Date & time picker): now or any later time, never an earlier one; omitted: now.
    // It dates the "Follow-up Done" activity; the follow-up's own completedAt stays the time it was marked.
    const occurredAt = resolveOccurredAt(dto.occurredAt);
    const outcome = await this.prisma.$transaction(async (tx) => {
      const locked = await lockLead(tx, leadId);
      if (!locked || locked.deletedAt) throw new NotFoundException('Lead not found');
      const row = await lockFollowup(tx, followupId);
      if (!row || row.leadId !== leadId) throw new NotFoundException('Follow-up not found on this lead');
      // We saw it Pending; if it is not Pending now somebody else completed it first.
      if (row.status !== 'Pending') {
        throw new ConflictException({ code: SALES_CRM_ERROR.FOLLOWUP_CONFLICT, message: 'Follow-up was already completed by another request' });
      }
      await recordActivityMonotonically(tx, leadId, occurredAt);
      const result = await this.lifecycle.processLifecycle(tx, {
        leadId,
        actor: { id: user.id, name: user.name },
        completedFollowupId: followupId,
        source: 'COMPLETION',
        sourceStage: lead.leadStage,
        activityType: 'Follow-up Done',
        activityComment: dto.completionNote,
        activityStageDetails: { completedFollowupId: followupId },
        activityOccurredAt: occurredAt,
        containsSensitiveData: containsSensitiveText(dto.completionNote),
      });
      const envelopes = await this.events.record(tx, {
        eventType: 'followup.completed',
        aggregateId: followupId,
        actorId: user.id,
        leadId,
        followupId,
        metadata: { activityId: result.activity.id },
      });
      const activity = await tx.leadActivity.findUniqueOrThrow({ where: { id: result.activity.id }, include: { createdBy: CREATED_BY } });
      return { activity, envelopes: [...result.envelopes, ...envelopes] };
    });

    this.events.deliverAfterCommit(outcome.envelopes);
    return toActivityView(outcome.activity, lead, user, this.policy);
  }

  async remove(leadId: string, followupId: string, user: any) {
    this.assertAdmin(user, 'Only an admin can delete follow-ups');
    await this.access.findAccessibleLead(leadId, user, undefined, 'write');
    const outcome = await this.prisma.$transaction(async (tx) => {
      const locked = await lockLead(tx, leadId);
      if (!locked || locked.deletedAt) throw new NotFoundException('Lead not found');
      const row = await lockFollowup(tx, followupId);
      if (!row || row.leadId !== leadId) throw new NotFoundException('Follow-up not found on this lead');
      const existing: any = await tx.followUp.findUniqueOrThrow({ where: { id: followupId }, include: { voiceNoteFile: { select: { id: true, storageKind: true, storageKey: true } } } } as any);
      const removed = await tx.followUp.deleteMany({ where: { id: followupId, leadId } });
      if (removed.count !== 1) {
        throw new ConflictException({ code: SALES_CRM_ERROR.FOLLOWUP_CONFLICT, message: 'The follow-up changed while you were deleting it. Reload and try again.' });
      }
      await recalculateNextFollowUpAt(tx, leadId);
      const envelopes = await this.events.record(tx, {
        eventType: 'followup.deleted',
        aggregateId: followupId,
        actorId: user.id,
        leadId,
        metadata: {
          followupId,
          removed: { type: existing.type, status: existing.status, dueAt: existing.dueAt?.toISOString() ?? null, nextAction: existing.nextAction, note: existing.note },
        },
      });
      return { envelopes, voiceNoteFile: existing.voiceNoteFile };
    });
    this.events.deliverAfterCommit(outcome.envelopes);
    if (outcome.voiceNoteFile) await this.files.removeStored(outcome.voiceNoteFile).catch((error: any) => this.logger.error(`ORPHANED_VOICE_NOTE file=${outcome.voiceNoteFile.id} followup=${followupId}: object removal failed (${error?.message ?? 'unknown error'}); the sales_crm_files row is kept for reconciliation`));
    return { success: true };
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private assertAdmin(user: any, message: string): void {
    if (!this.policy.isAdmin(user)) throw new ForbiddenException(message);
  }

  private parseInstant(value: string): Date {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new BadRequestException('dueAt is not a valid date-time');
    return date;
  }

  /**
   * Exactly one of `dueAt` or the legacy `followupDate` (+ `followupTime`).
   * A legacy body that gives a time must resolve to a future instant; one that
   * gives only a date may be due today (it is stored as 00:00 Asia/Kolkata,
   * the same rule the WP-05 backfill used) but not on an earlier day.
   */
  private resolveDueAt(dto: CreateFollowupDto, now: Date): { dueAt: Date; omitLegacyTime: boolean } {
    const hasInstant = dto.dueAt !== undefined;
    const hasLegacy = dto.followupDate !== undefined || dto.followupTime !== undefined;
    if (hasInstant && hasLegacy) throw new BadRequestException('Provide either dueAt or followupDate/followupTime, not both');
    if (!hasInstant && !hasLegacy) throw new BadRequestException('followupDate is required');

    if (hasInstant) {
      const dueAt = this.parseInstant(dto.dueAt as string);
      if (dueAt.getTime() <= now.getTime()) throw new BadRequestException('Follow-up date and time must be in the future');
      return { dueAt, omitLegacyTime: false };
    }
    if (!dto.followupDate) throw new BadRequestException('followupDate is required');
    const dueAt = parseIstDateTime(dto.followupDate, dto.followupTime);
    if (!dueAt) throw new BadRequestException('followupDate/followupTime is not a valid Asia/Kolkata date and time');
    if (dto.followupTime) {
      if (dueAt.getTime() <= now.getTime()) throw new BadRequestException('Follow-up date and time must be in the future');
    } else if (istDate(dueAt) < istDate(now)) {
      throw new BadRequestException('Follow-up date must not be in the past');
    }
    return { dueAt, omitLegacyTime: !dto.followupTime };
  }

  /** Same token + same request = replay (returns the stored follow-up); same token + different request = 409. */
  private async findReplay(creationRequestId: string, leadId: string, actorId: string, dueAt: Date, type: string) {
    const existing = await this.prisma.followUp.findUnique({ where: { creationRequestId }, include: FOLLOWUP_INCLUDE });
    if (!existing) return null;
    const same = existing.leadId === leadId && existing.createdById === actorId && existing.type === type && existing.dueAt?.getTime() === dueAt.getTime();
    if (!same) {
      throw new ConflictException({ code: SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT, message: 'creationRequestId was already used for a different follow-up' });
    }
    return existing;
  }
}
