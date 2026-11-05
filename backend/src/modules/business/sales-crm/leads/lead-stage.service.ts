import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotImplementedException } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { SalesCrmIdempotencyService } from '../common/sales-crm-idempotency.service';
import { SalesCrmDeliveryEnvelope } from '../common/sales-crm-common.types';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { FollowupLifecycleService } from '../followups/followup-lifecycle.service';
import { hasAutoFollowup, resolveFollowupAction, resolveFollowupType } from '../followups/stage-followup-mapping';
import { StageChangeDto } from './dto/stage-change.dto';
import { REQUIREMENT_CAPTURE_STAGES } from './lead.constants';
import { LeadAccessPolicy } from './lead-access.policy';
import { recordActivityMonotonically } from './lead-activity-clock';
import { leadAccessInclude, leadDetailInclude } from './lead-includes';
import { toLeadDetailView } from './lead-response.mapper';
import { containsSensitiveText } from './lead-response.mapper';

/**
 * Lead stage change (ported from the standalone CRM's changeStage).
 *
 * Order matters:
 *  1. authorise (404 hidden/archived, 403 forbidden);
 *  2. the requirement-capture gate (D09-5) runs before anything is written;
 *  3. an idempotent replay returns the current lead without touching it;
 *  4. one transaction: claim the key, compare-and-set the stage (D09-11),
 *     run the follow-up lifecycle, record the event.
 */
@Injectable()
export class LeadStageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalesAccessService,
    private readonly policy: LeadAccessPolicy,
    private readonly lifecycle: FollowupLifecycleService,
    private readonly events: SalesCrmEventsService,
    private readonly idempotency: SalesCrmIdempotencyService,
  ) {}

  async changeStage(id: string, dto: StageChangeDto, user: any) {
    const lead = await this.access.findAccessibleLead(id, user, leadAccessInclude(user), 'write');
    if (!this.policy.canMutate(lead, user)) {
      throw new ForbiddenException('Only the lead owner or an admin can change this lead');
    }

    // D09-5: requirement capture needs WP-12. Refuse before any lead or follow-up write.
    if ((REQUIREMENT_CAPTURE_STAGES as readonly string[]).includes(dto.stage) && dto.stageDetails?.requirementTitle?.trim()) {
      throw new NotImplementedException({
        code: SALES_CRM_ERROR.REQUIREMENT_CAPTURE_PENDING,
        message: 'Capturing a requirement during a stage change is not available yet. Change the stage without a requirement title.',
      });
    }

    const requestId = dto.stageChangeRequestId;
    const key = requestId ? `stage-change:${requestId}` : undefined;
    // Fingerprint every piece of requested work, not only the target stage. Otherwise the
    // same key could be replayed with a different comment, follow-up or stage details and
    // incorrectly return the first result instead of reporting an idempotency conflict.
    const requestedChange = { ...dto };
    delete requestedChange.stageChangeRequestId;
    const payload = { leadId: id, actorId: user.id, requestedChange };
    if (key) {
      const claimed = await this.prisma.salesCrmIdempotencyKey.findUnique({ where: { key } });
      if (claimed) {
        if (claimed.scope !== 'stage-change' || claimed.responseHash !== this.idempotency.fingerprint(payload)) {
          throw new ConflictException({ code: SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT, message: 'stageChangeRequestId was already used for a different stage change' });
        }
        return this.detail(id, user); // replay: the first request already did the work
      }
    }

    // The person decided while looking at `expectedStage`; if the lead has moved since, they must look again.
    if (dto.expectedStage && dto.expectedStage !== lead.leadStage) {
      throw new ConflictException({
        code: SALES_CRM_ERROR.STAGE_CONFLICT,
        message: `The lead is now in ${lead.leadStage} (you were looking at ${dto.expectedStage}). Reload the lead and try again.`,
      });
    }
    if (lead.leadStage === dto.stage) throw new BadRequestException('Lead is already in the selected stage');

    const isAutoFollowupStage = hasAutoFollowup(dto.stage);
    if (isAutoFollowupStage && !dto.followupDueAt) {
      throw new BadRequestException(`Follow-up date and time are required when changing to ${dto.stage}`);
    }
    const dueAt = dto.followupDueAt ? this.requireFuture(dto.followupDueAt) : undefined;
    const mappedType = resolveFollowupType(dto.stage);
    if (isAutoFollowupStage && dto.followupType && dto.followupType !== mappedType) {
      throw new BadRequestException(`Invalid follow-up type "${dto.followupType}" for stage ${dto.stage}; expected "${mappedType}"`);
    }
    const followupType = mappedType ?? dto.followupType ?? 'Follow-up';
    const followupAction = resolveFollowupAction(dto.stage, dto.followupAction);
    const now = new Date();

    const outcome = await this.prisma.$transaction(async (tx) => {
      if (key) {
        const claim = await this.idempotency.claim('stage-change', key, payload, tx);
        if (claim.replay) return { replay: true, envelopes: [] as SalesCrmDeliveryEnvelope[] };
      }

      // Compare-and-set: a concurrent change to the same lead makes this a 409, never a silent overwrite.
      const moved = await tx.lead.updateMany({
        where: { id, leadStage: lead.leadStage, deletedAt: null },
        data: { leadStage: dto.stage },
      });
      if (moved.count !== 1) {
        throw new ConflictException({ code: SALES_CRM_ERROR.STAGE_CONFLICT, message: 'The lead stage changed while you were saving. Reload the lead and try again.' });
      }
      await recordActivityMonotonically(tx, id, now);

      const result = await this.lifecycle.processLifecycle(tx, {
        leadId: id,
        actor: { id: user.id, name: user.name },
        leadCompany: lead.company,
        completedFollowupId: dto.completedFollowupId,
        dueAt,
        type: followupType,
        nextAction: followupAction,
        note: dto.followupNote,
        source: 'STAGE_CHANGE',
        sourceStage: dto.stage,
        activityType: 'Status Changed',
        activityComment: dto.comment.trim(),
        activityPreviousStage: lead.leadStage,
        activityNewStage: dto.stage,
        activityStageDetails: dto.stageDetails,
        activityOccurredAt: now,
        containsSensitiveData: containsSensitiveText(dto.comment),
      });

      const stageEnvelopes = await this.events.record(tx, {
        eventType: 'lead.stage_changed',
        aggregateId: id,
        actorId: user.id,
        leadId: id,
        title: 'Lead Stage Changed',
        message: `Lead ${lead.company} moved from ${lead.leadStage} to ${dto.stage}`,
        actionUrl: `/sales-crm/leads/${id}`,
      });
      return { replay: false, envelopes: [...result.envelopes, ...stageEnvelopes] };
    });

    // Delivery only after the transaction committed (WP-07 contract).
    this.events.deliverAfterCommit(outcome.envelopes);
    return this.detail(id, user);
  }

  private async detail(id: string, user: any) {
    const lead = await this.access.findAccessibleLead(id, user, leadDetailInclude(user), 'read');
    return toLeadDetailView(lead, user, this.policy);
  }

  private requireFuture(value: string): Date {
    const date = new Date(value);
    if (Number.isNaN(date.getTime()) || date <= new Date()) throw new BadRequestException('Follow-up date must be in the future');
    return date;
  }
}
