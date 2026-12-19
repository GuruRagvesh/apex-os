import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { SalesCrmDeliveryEnvelope } from '../common/sales-crm-common.types';
import { recalculateNextFollowUpAt } from './followup-recalculate';
import { istDate, istTime } from './followup-time';

export interface FollowupLifecycleParams {
  leadId: string;
  actor: { id: string; name?: string | null };
  /** Completes this pending follow-up of the lead (guarded). */
  completedFollowupId?: string;
  /** Creates a follow-up due at this instant (must be in the future). */
  dueAt?: Date;
  type?: string;
  nextAction?: string;
  note?: string;
  /** Client-supplied idempotency token, stored on the follow-up (unique). */
  creationRequestId?: string;
  /** Legacy-body callers that sent a date without a time keep followupTime empty. */
  omitLegacyTime?: boolean;
  /** The caller already validated dueAt (legacy date-only bodies may be due today at 00:00 IST). */
  dueAtValidated?: boolean;
  source: 'MANUAL' | 'STAGE_CHANGE' | 'ACTIVITY' | 'CALL_LOG' | 'COMPLETION' | 'UPDATE';
  sourceStage?: string;
  activityType: string;
  activityComment: string;
  activityMessage?: string;
  activityPreviousStage?: string;
  activityNewStage?: string;
  activityStageDetails?: Prisma.InputJsonValue;
  activityOccurredAt?: Date;
  containsSensitiveData?: boolean;
}

export interface FollowupLifecycleResult {
  activity: { id: string };
  createdFollowupId?: string;
  completedFollowupId?: string;
  envelopes: SalesCrmDeliveryEnvelope[];
}

/**
 * One transaction step shared by stage change (WP-09) and the follow-up routes
 * (WP-11): optionally complete a pending follow-up, optionally create the next
 * one, write the activity, record the lifecycle event and recalculate the
 * lead's next follow-up. Ported from the standalone CRM
 * (backend/src/leads/followup-lifecycle.service.ts); the event service and the
 * Apex model names are the adapters. The caller delivers `envelopes` after the
 * surrounding transaction commits.
 */
@Injectable()
export class FollowupLifecycleService {
  constructor(private readonly events: SalesCrmEventsService) {}

  async processLifecycle(tx: Prisma.TransactionClient, params: FollowupLifecycleParams): Promise<FollowupLifecycleResult> {
    const now = new Date();
    const envelopes: SalesCrmDeliveryEnvelope[] = [];

    // 1. Guarded completion: only a Pending follow-up of this lead can be completed.
    if (params.completedFollowupId) {
      const updated = await tx.followUp.updateMany({
        where: { id: params.completedFollowupId, leadId: params.leadId, status: 'Pending' },
        data: { status: 'Completed', completedAt: now },
      });
      if (updated.count === 0) {
        const target = await tx.followUp.findUnique({ where: { id: params.completedFollowupId }, select: { leadId: true, status: true } });
        if (!target || target.leadId !== params.leadId) throw new BadRequestException('Follow-up not found on this lead');
        if (target.status !== 'Pending') throw new BadRequestException('Follow-up is already completed');
        throw new ConflictException('Unable to complete the specified follow-up');
      }
    }

    // 2. Creation: the due instant is authoritative; the legacy strings are derived.
    let createdFollowupId: string | undefined;
    if (params.dueAt) {
      if (!params.dueAtValidated && params.dueAt.getTime() < now.getTime()) throw new BadRequestException('Follow-up date and time must be in the future');
      if (!params.type) throw new BadRequestException('Follow-up type is required when dueAt is provided');
      const followup = await tx.followUp.create({
        data: {
          leadId: params.leadId,
          type: params.type.trim(),
          nextAction: (params.nextAction || 'Follow up').trim(),
          note: params.note?.trim() || undefined,
          dueAt: params.dueAt,
          followupDate: istDate(params.dueAt),
          followupTime: params.omitLegacyTime ? undefined : istTime(params.dueAt),
          creationRequestId: params.creationRequestId,
          status: 'Pending',
          createdById: params.actor.id,
        },
      });
      createdFollowupId = followup.id;
    }

    // 3. Activity.
    const activity = await tx.leadActivity.create({
      data: {
        leadId: params.leadId,
        activityType: params.activityType,
        comment: params.activityComment,
        message: params.activityMessage,
        stage: params.sourceStage ?? params.activityNewStage ?? '',
        previousStage: params.activityPreviousStage,
        newStage: params.activityNewStage,
        stageDetails: params.activityStageDetails,
        createdById: params.actor.id,
        occurredAt: params.activityOccurredAt || now,
        containsSensitiveData: params.containsSensitiveData ?? false,
      },
    });

    // 4. Event (and audit) for the created follow-up.
    if (createdFollowupId && params.dueAt && params.type) {
      envelopes.push(
        ...(await this.events.record(tx, {
          eventType: 'followup.created',
          aggregateId: createdFollowupId,
          actorId: params.actor.id,
          leadId: params.leadId,
          followupId: createdFollowupId,
          // Where the follow-up came from (FollowUp has no source column; no migration): MANUAL, STAGE_CHANGE, ... and the stage.
          metadata: { source: params.source, sourceStage: params.sourceStage ?? null, type: params.type },
          // A follow-up set while changing stage is named in the stage notification instead of a second one.
          silent: params.source === 'STAGE_CHANGE',
        })),
      );
    }

    // 5. Next follow-up.
    await recalculateNextFollowUpAt(tx, params.leadId);

    return { activity, createdFollowupId, completedFollowupId: params.completedFollowupId, envelopes };
  }
}
