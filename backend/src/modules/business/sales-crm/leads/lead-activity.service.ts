import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { EventLoggerService, OperationalAction } from '../../../../common/services/event-logger.service';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { SalesCrmDeliveryEnvelope } from '../common/sales-crm-common.types';
import { recalculateNextFollowUpAt } from '../followups/followup-recalculate';
import { istDate, istTime, parseIstDateTime } from '../followups/followup-time';
import { CreateActivityDto } from './dto/create-activity.dto';
import { UpdateActivityDto } from './dto/update-activity.dto';
import { LEAD_STAGES } from './lead.constants';
import { LeadAccessPolicy } from './lead-access.policy';
import { recalculateLastActivityDate, recordActivityMonotonically } from './lead-activity-clock';
import { leadAccessInclude } from './lead-includes';
import { containsSensitiveText, toActivityView } from './lead-response.mapper';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { claimsCommunicationRecord, isCommunicationRecord, isReservedCommunicationActivityType } from '../communications/communication.constants';
import { CRM_PERSON } from '../common/sales-crm-person';
import { resolveOccurredAt } from '../common/occurred-at';

/** D-19.7: the generic route cannot create (or rename into) a communication type, nor fake a communication record. */
function assertNotCommunicationForgery(activityType: string | undefined, stageDetails: unknown) {
  if ((activityType !== undefined && isReservedCommunicationActivityType(activityType)) || claimsCommunicationRecord(stageDetails)) {
    throw new BadRequestException({ code: SALES_CRM_ERROR.ACTIVITY_TYPE_RESERVED, message: 'Communication records can only be created through the communications composer.' });
  }
}

/** D-19.8: communication records cannot be edited or deleted through the generic routes, whatever the action held. */
function assertNotCommunicationRecord(activity: { activityType?: string | null; stageDetails?: unknown }) {
  if (isCommunicationRecord(activity)) {
    throw new ConflictException({ code: SALES_CRM_ERROR.COMMUNICATION_IMMUTABLE, message: 'Communication records cannot be changed or removed.' });
  }
}

/**
 * Lead activities (ported from the standalone CRM's addActivity, activities,
 * updateActivity and deleteActivity). The route keeps the legacy Apex body
 * (`stage`, `followupDate`, `followupTime`) so the existing client is unchanged.
 */
@Injectable()
export class LeadActivityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalesAccessService,
    private readonly policy: LeadAccessPolicy,
    private readonly events: SalesCrmEventsService,
    private readonly eventLogger: EventLoggerService,
  ) {}

  async list(id: string, user: any) {
    const lead = await this.access.findAccessibleLead(id, user, leadAccessInclude(user), 'read');
    const activities = await this.prisma.leadActivity.findMany({
      where: { leadId: id },
      orderBy: { occurredAt: 'desc' },
      include: { createdBy: CRM_PERSON },
    });
    return activities.map((activity) => toActivityView(activity, lead, user, this.policy));
  }

  async add(id: string, dto: CreateActivityDto, user: any) {
    const activityType = dto.activityType.trim();
    assertNotCommunicationForgery(activityType, dto.stageDetails);
    const isFollowupDone = activityType === 'Follow-up Done';
    if (isFollowupDone && !dto.completedFollowupId) {
      throw new BadRequestException('completedFollowupId is required when activityType is "Follow-up Done"');
    }
    if (!isFollowupDone && dto.completedFollowupId) {
      throw new BadRequestException(`completedFollowupId must not be provided for activity type "${activityType}"`);
    }

    // Directory visibility first (missing, archived or no leads.view: 404), then the narrow operation action.
    const lead = await this.access.findDirectoryLead(id, user, leadAccessInclude(user));
    this.policy.assertOperation(lead, user, 'addActivity');

    // Legacy client path: an activity that carries a different `stage` changes the stage. Only the owner or Admin / Super Admin
    // may do that (the same rule as POST :id/stage-change); for anyone else an activity is an ordinary activity and the request
    // is refused before anything is written, so a shared-lead activity can never move `leadStage`.
    const legacyStage = dto.stage && dto.stage !== lead.leadStage ? dto.stage : undefined;
    if (legacyStage) {
      if (!(LEAD_STAGES as readonly string[]).includes(legacyStage)) throw new BadRequestException('Unknown lead stage');
      if (!this.policy.canChangeStage(lead, user)) {
        throw new ForbiddenException({ code: SALES_CRM_ERROR.STAGE_CHANGE_FORBIDDEN, message: 'Only the lead owner or an admin can change the stage of this lead. Add the activity without a stage change.' });
      }
    }

    const dueAt = dto.followupDueAt ? this.requireFuture(dto.followupDueAt) : undefined;
    const legacyFollowup = !dueAt && dto.followupDate ? { date: dto.followupDate, time: dto.followupTime || undefined } : undefined;
    // Scheduling or completing a follow-up through an activity is follow-up work: it needs followups.manage as well.
    if (isFollowupDone || dueAt || legacyFollowup) this.policy.assertOperation(lead, user, 'manageFollowups');
    const now = new Date();
    // The Date & time picker: now or any later time, never an earlier one. Last Activity only moves forward and never past now.
    const occurredAt = resolveOccurredAt(dto.occurredAt, now);

    const outcome = await this.prisma.$transaction(async (tx) => {
      const envelopes: SalesCrmDeliveryEnvelope[] = [];

      if (isFollowupDone && dto.completedFollowupId) {
        const done = await tx.followUp.updateMany({
          where: { id: dto.completedFollowupId, leadId: id, status: 'Pending' },
          data: { status: 'Completed', completedAt: now },
        });
        if (done.count === 0) {
          const target = await tx.followUp.findUnique({ where: { id: dto.completedFollowupId }, select: { leadId: true, status: true } });
          if (!target || target.leadId !== id) throw new BadRequestException('Follow-up not found on this lead');
          if (target.status !== 'Pending') throw new BadRequestException('Follow-up is already completed');
          throw new ConflictException('Follow-up was already completed by another request');
        }
      }

      if (legacyStage) {
        const moved = await tx.lead.updateMany({ where: { id, leadStage: lead.leadStage, deletedAt: null }, data: { leadStage: legacyStage } });
        if (moved.count !== 1) throw new ConflictException('The lead stage changed while you were saving. Reload the lead and try again.');
      }

      const stageDetails: Record<string, string> = {
        ...(dto.stageDetails ?? {}),
        ...(isFollowupDone && dto.completedFollowupId ? { completedFollowupId: dto.completedFollowupId } : {}),
      };
      const activity = await tx.leadActivity.create({
        data: {
          leadId: id,
          activityType: activityType || (legacyStage ? 'Stage Change' : 'Note'),
          comment: dto.comment?.trim() || undefined,
          stage: lead.leadStage,
          previousStage: legacyStage ? lead.leadStage : undefined,
          newStage: legacyStage,
          message: dto.message,
          stageDetails: Object.keys(stageDetails).length > 0 ? stageDetails : undefined,
          createdById: user.id,
          occurredAt,
          containsSensitiveData: containsSensitiveText([dto.comment, dto.message, dto.followupNote, dto.stageDetails ? JSON.stringify(dto.stageDetails) : undefined].filter(Boolean).join(' ')),
        },
        include: { createdBy: CRM_PERSON },
      });

      let followupId: string | undefined;
      if (dueAt || legacyFollowup) {
        const legacyDue = legacyFollowup ? parseIstDateTime(legacyFollowup.date, legacyFollowup.time) : null;
        const due = dueAt ?? legacyDue ?? undefined;
        const created = await tx.followUp.create({
          data: {
            leadId: id,
            type: dto.followupType || activity.activityType,
            nextAction: (dto.followupAction || 'Follow up').slice(0, 500),
            note: dto.followupNote || undefined,
            dueAt: due,
            followupDate: due ? istDate(due) : legacyFollowup!.date,
            followupTime: due ? istTime(due) : legacyFollowup?.time,
            status: 'Pending',
            createdById: user.id,
          },
        });
        followupId = created.id;
        envelopes.push(
          ...(await this.events.record(tx, {
            eventType: 'followup.created',
            aggregateId: created.id,
            actorId: user.id,
            leadId: id,
            followupId: created.id,
          })),
        );
      }
      if (isFollowupDone || followupId) await recalculateNextFollowUpAt(tx, id);
      await recordActivityMonotonically(tx, id, occurredAt);

      envelopes.push(
        ...(await this.events.record(tx, legacyStage
          ? { eventType: 'lead.stage_changed', aggregateId: id, actorId: user.id, leadId: id,  }
          : { eventType: 'lead.activity_added', aggregateId: id, actorId: user.id, leadId: id, metadata: { activityId: activity.id, followupCreated: Boolean(followupId) } })),
      );
      return { activity, followupId, envelopes };
    });

    this.events.deliverAfterCommit(outcome.envelopes);
    // Existing operational event stream (unchanged behaviour for the existing client).
    this.eventLogger.log({ actorId: user.id, entityType: 'Lead', entityId: id, action: legacyStage ? OperationalAction.LEAD_STAGE_CHANGED : OperationalAction.LEAD_ACTIVITY_ADDED, ...(legacyStage ? { fromState: lead.leadStage, toState: legacyStage } : { metadata: { activityType: outcome.activity.activityType } }) }).catch(() => {});
    if (outcome.followupId) this.eventLogger.log({ actorId: user.id, entityType: 'Lead', entityId: id, action: OperationalAction.LEAD_FOLLOWUP_ADDED }).catch(() => {});

    return toActivityView(outcome.activity, lead, user, this.policy);
  }

  /** Correct an activity (admin-only action; the route enforces leads.sensitive.edit). */
  async update(id: string, activityId: string, dto: UpdateActivityDto, user: any) {
    const lead = await this.access.findAccessibleLead(id, user, leadAccessInclude(user), 'write');
    const existing = await this.prisma.leadActivity.findUnique({ where: { id: activityId } });
    if (!existing || existing.leadId !== id) throw new NotFoundException('Activity not found on this lead');
    assertNotCommunicationRecord(existing);
    assertNotCommunicationForgery(dto.activityType, dto.stageDetails);

    const comment = dto.comment !== undefined ? dto.comment.trim() : existing.comment;
    const message = dto.message !== undefined ? dto.message : existing.message;
    const stageDetails = dto.stageDetails !== undefined ? dto.stageDetails : (existing.stageDetails as Prisma.InputJsonValue | null);
    // A corrected time follows the same rule as a new one: now or later, never an earlier time.
    const occurredAt = dto.occurredAt ? resolveOccurredAt(dto.occurredAt) : existing.occurredAt;
    const outcome = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.leadActivity.update({
        where: { id: activityId },
        data: {
          activityType: dto.activityType?.trim() || existing.activityType,
          comment,
          message,
          stageDetails: stageDetails === null ? Prisma.DbNull : stageDetails,
          occurredAt,
          containsSensitiveData: containsSensitiveText([comment, message, stageDetails ? JSON.stringify(stageDetails) : undefined].filter(Boolean).join(' ')),
        },
        include: { createdBy: CRM_PERSON },
      });
      await recalculateLastActivityDate(tx, id);
      const envelopes = await this.events.record(tx, {
        eventType: 'lead.activity_updated', aggregateId: id, actorId: user.id, leadId: id,
        metadata: { activityId, before: { comment: existing.comment, message: existing.message } },
      });
      return { updated, envelopes };
    });
    this.events.deliverAfterCommit(outcome.envelopes);
    return toActivityView(outcome.updated, lead, user, this.policy);
  }

  async remove(id: string, activityId: string, user: any): Promise<void> {
    await this.access.findAccessibleLead(id, user, undefined, 'write');
    const existing = await this.prisma.leadActivity.findUnique({ where: { id: activityId } });
    if (!existing || existing.leadId !== id) throw new NotFoundException('Activity not found on this lead');
    assertNotCommunicationRecord(existing);
    const envelopes = await this.prisma.$transaction(async (tx) => {
      await tx.leadActivity.delete({ where: { id: activityId } });
      await recalculateLastActivityDate(tx, id);
      return this.events.record(tx, {
        eventType: 'lead.activity_deleted', aggregateId: id, actorId: user.id, leadId: id,
        metadata: { activityId, removed: { activityType: existing.activityType, comment: existing.comment } },
      });
    });
    this.events.deliverAfterCommit(envelopes);
  }

  private requireFuture(value: string): Date {
    const date = new Date(value);
    if (Number.isNaN(date.getTime()) || date <= new Date()) throw new BadRequestException('Follow-up date must be in the future');
    return date;
  }
}
