import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotImplementedException, Optional } from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { SalesCrmIdempotencyService } from '../common/sales-crm-idempotency.service';
import { SalesCrmDeliveryEnvelope } from '../common/sales-crm-common.types';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { hasAction } from '../common/sales-crm-record-access';
import { REQUIREMENT_PRIORITIES } from '../requirements/requirement.constants';
import { RequirementCreationService } from '../requirements/requirement-creation.service';
import { SourcingOwnerEligibilityService } from '../requirements/sourcing-owner-eligibility.service';
import { RequirementPostCommitService } from '../sourcing/requirement-post-commit.service';
import { FollowupLifecycleService } from '../followups/followup-lifecycle.service';
import { allowsScheduledAction, requiresScheduledAction, resolveFollowupAction, resolveFollowupType } from '../followups/stage-followup-mapping';
import { StageChangeDto } from './dto/stage-change.dto';
import { REQUIREMENT_CAPTURE_STAGES } from './lead.constants';
import { LeadAccessPolicy } from './lead-access.policy';
import { recordActivityMonotonically } from './lead-activity-clock';
import { leadAccessInclude, leadDetailInclude } from './lead-includes';
import { toLeadDetailView } from './lead-response.mapper';
import { containsSensitiveText } from './lead-response.mapper';
import { resolveOccurredAt } from '../common/occurred-at';

/**
 * Lead stage change (ported from the standalone CRM's changeStage).
 *
 * Order matters:
 *  1. authorise (404 hidden/archived, 403 forbidden);
 *  2. requirement capture (WP-12): the requirement fields are validated and the caller's right to create a
 *     requirement is checked before anything is written; without the creation service wired the old 501 gate
 *     (D09-5) still applies, so capture can never be silently dropped;
 *  3. an idempotent replay returns the current lead without touching it;
 *  4. one transaction: claim the key, compare-and-set the stage (D09-11),
 *     run the follow-up lifecycle, create the requirement (same transaction: stage and requirement stand or fall
 *     together), record the events. Matching runs after commit.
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
    @Optional() private readonly creation?: RequirementCreationService,
    @Optional() private readonly postCommit?: RequirementPostCommitService,
    @Optional() private readonly sourcingOwners?: SourcingOwnerEligibilityService,
  ) {}

  async changeStage(id: string, dto: StageChangeDto, user: any) {
    const lead = await this.access.findAccessibleLead(id, user, leadAccessInclude(user), 'write');
    // Stage change is owner or Admin / Super Admin only. Shared-lead operational access (activity, follow-up, requirement) and a
    // scoped Manager's core-edit / reassign rights deliberately do not reach it.
    if (!this.policy.canChangeStage(lead, user)) {
      throw new ForbiddenException({ code: SALES_CRM_ERROR.STAGE_CHANGE_FORBIDDEN, message: 'Only the lead owner or an admin can change the stage of this lead' });
    }

    // Requirement capture (Level 3(A) / 4(A) with a requirement title). Validated and authorised before any write.
    const capture = this.requirementCapture(dto);
    if (capture) {
      if (!this.creation) {
        throw new NotImplementedException({
          code: SALES_CRM_ERROR.REQUIREMENT_CAPTURE_PENDING,
          message: 'Capturing a requirement during a stage change is not available yet. Change the stage without a requirement title.',
        });
      }
      if (!hasAction(user, 'requirements.manage')) {
        throw new ForbiddenException({ code: 'SALES_CRM_ACTION_REQUIRED', message: 'Your Sales CRM access does not include creating requirements.', actions: ['requirements.manage'] });
      }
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
    // A Fulfillment Owner who stopped being eligible after the form loaded is refused before anything is written.
    if (capture?.sourcingLeadId && this.sourcingOwners) await this.sourcingOwners.assertEligible(capture.sourcingLeadId, 'The fulfilment owner');

    // The scheduled action is classified by the backend from the stage, never by the client (stage-followup-mapping.ts).
    const scheduleRequired = requiresScheduledAction(dto.stage, dto.stageDetails);
    if (scheduleRequired && !dto.followupDueAt) {
      throw new BadRequestException({ code: SALES_CRM_ERROR.STAGE_SCHEDULE_INVALID, message: `Follow-up date and time are required when changing to ${dto.stage}` });
    }
    if (dto.followupDueAt && !allowsScheduledAction(dto.stage, dto.stageDetails)) {
      throw new BadRequestException({ code: SALES_CRM_ERROR.STAGE_SCHEDULE_INVALID, message: `${dto.stage} does not schedule a follow-up; remove the follow-up date` });
    }
    const mappedType = resolveFollowupType(dto.stage);
    if (dto.followupType && dto.followupType !== mappedType) {
      throw new BadRequestException({ code: SALES_CRM_ERROR.STAGE_SCHEDULE_INVALID, message: mappedType ? `Invalid follow-up type "${dto.followupType}" for stage ${dto.stage}; expected "${mappedType}"` : `${dto.stage} does not schedule a follow-up` });
    }
    const dueAt = dto.followupDueAt ? this.requireFuture(dto.followupDueAt) : undefined;
    const followupType = mappedType;
    const followupAction = resolveFollowupAction(dto.stage, dto.followupAction);
    // A retried or repeated submission with the same stageChangeRequestId replays above; the derived creationRequestId is the
    // database-level backstop (unique column), so one stage change can never leave two generated follow-ups.
    const followupCreationRequestId = dueAt && requestId ? `stage-followup-${createHash('sha256').update(requestId).digest('hex').slice(0, 40)}` : undefined;
    // When the stage change is dated: the Date & time picker's value (now or any later time, never an earlier one), else now.
    // Last Activity takes it but never moves back and never past now (lead-activity-clock.ts).
    const occurredAt = resolveOccurredAt(dto.occurredAt);

    const outcome = await this.prisma.$transaction(async (tx) => {
      if (key) {
        // Simultaneous identical submissions queue here, so the losers see the winner's committed key and replay instead of
        // failing on the unique index (a failed insert aborts the whole transaction). Released automatically at commit or rollback.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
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
      await recordActivityMonotonically(tx, id, occurredAt);

      const result = await this.lifecycle.processLifecycle(tx, {
        leadId: id,
        actor: { id: user.id, name: user.name },
        completedFollowupId: dto.completedFollowupId,
        dueAt,
        type: followupType,
        nextAction: followupAction,
        note: dto.followupNote,
        creationRequestId: followupCreationRequestId,
        source: 'STAGE_CHANGE',
        sourceStage: dto.stage,
        activityType: 'Status Changed',
        activityComment: dto.comment.trim(),
        activityPreviousStage: lead.leadStage,
        activityNewStage: dto.stage,
        activityStageDetails: dto.stageDetails,
        activityOccurredAt: occurredAt,
        containsSensitiveData: containsSensitiveText(dto.comment),
      });

      const stageEnvelopes = await this.events.record(tx, {
        eventType: 'lead.stage_changed',
        aggregateId: id,
        actorId: user.id,
        leadId: id,
      });
      // The requirement is created inside the same transaction: if it fails (an inactive sourcing lead, a duplicate request
      // key) the stage change, follow-up and events roll back with it, and a replay finds both or neither.
      let requirementId: string | undefined;
      const requirementEnvelopes: SalesCrmDeliveryEnvelope[] = [];
      if (capture && this.creation) {
        const created = await this.creation.createInTransaction(tx, {
          dto: { ...capture, creationRequestId: requestId ? `stage-${createHash('sha256').update(requestId).digest('hex').slice(0, 40)}` : undefined },
          actor: user,
          origin: 'LEAD',
          lead: { id, company: lead.company, ownerId: lead.ownerId },
        });
        requirementId = created.id;
        requirementEnvelopes.push(...created.envelopes);
      }
      return { replay: false, envelopes: [...result.envelopes, ...stageEnvelopes, ...requirementEnvelopes], requirementId };
    });

    // Delivery only after the transaction committed (WP-07 contract).
    this.events.deliverAfterCommit(outcome.envelopes);
    // Trainer matching follows the commit (idempotent, never throws): a matching failure leaves the requirement in place.
    if ((outcome as any).requirementId && this.postCommit) await this.postCommit.afterCreate((outcome as any).requirementId, user);
    return this.detail(id, user);
  }

  /** The requirement the person typed into a Level 3(A) / 4(A) stage form, validated; null when no requirement was asked for. */
  private requirementCapture(dto: StageChangeDto) {
    if (!(REQUIREMENT_CAPTURE_STAGES as readonly string[]).includes(dto.stage)) return null;
    const details = dto.stageDetails ?? {};
    const title = typeof details.requirementTitle === 'string' ? details.requirementTitle.trim() : '';
    if (!title) return null;
    if (title.length > 250) throw new BadRequestException('The requirement title is limited to 250 characters');
    const priority = typeof details.requirementPriority === 'string' && details.requirementPriority.trim() ? details.requirementPriority.trim() : undefined;
    if (priority && !(REQUIREMENT_PRIORITIES as readonly string[]).includes(priority)) throw new BadRequestException('The requirement priority must be High, Medium or Low');
    const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 10000) : undefined);
    const sourcingLead = text(details.fulfillmentOwner);
    if (sourcingLead && !/^[A-Za-z0-9_-]{1,64}$/.test(sourcingLead)) throw new BadRequestException('The fulfilment owner is not a valid user');
    return { title, details: text(details.requirementDetails), priority, sourcingLeadId: sourcingLead };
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
