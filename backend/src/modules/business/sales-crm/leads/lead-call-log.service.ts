import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { SalesCrmIdempotencyService } from '../common/sales-crm-idempotency.service';
import { SalesCrmDeliveryEnvelope } from '../common/sales-crm-common.types';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { recalculateNextFollowUpAt } from '../followups/followup-recalculate';
import { istDate, istTime } from '../followups/followup-time';
import { CreateCallLogDto } from './dto/create-call-log.dto';
import { LeadAccessPolicy } from './lead-access.policy';
import { recordActivityMonotonically } from './lead-activity-clock';
import { leadAccessInclude } from './lead-includes';
import { normalizePhone } from './lead-identity';
import { toActivityView } from './lead-response.mapper';

/**
 * Call log (ported from the standalone CRM's addCallLog). An optional
 * `x-idempotency-key` header makes a retry return the first result.
 */
@Injectable()
export class LeadCallLogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalesAccessService,
    private readonly policy: LeadAccessPolicy,
    private readonly events: SalesCrmEventsService,
    private readonly idempotency: SalesCrmIdempotencyService,
  ) {}

  async add(id: string, dto: CreateCallLogDto, user: any, idempotencyKey?: string) {
    const lead = await this.access.findAccessibleLead(id, user, { ...leadAccessInclude(user), phones: { select: { normalizedPhone: true } } }, 'write');
    if (!this.policy.canMutate(lead, user)) throw new ForbiddenException('Only the lead owner or an admin can log a call on this lead');

    const phoneUsed = normalizePhone(dto.phoneUsed);
    const allowed = this.leadPhones(lead);
    if (!allowed.includes(phoneUsed)) throw new BadRequestException('The selected phone number does not belong to this lead');

    const rawKey = idempotencyKey?.trim() || randomUUID();
    if (rawKey.length > 200) throw new BadRequestException('X-Idempotency-Key must not exceed 200 characters');
    const key = `call-log:${user.id}:${rawKey}`;
    const payload = { leadId: id, actorId: user.id, dto };

    const claimed = await this.prisma.salesCrmIdempotencyKey.findUnique({ where: { key } });
    if (claimed) return this.replay(id, rawKey, claimed, payload, lead, user);

    const dueAt = dto.followupDueAt ? this.requireFuture(dto.followupDueAt) : undefined;
    const location = this.locationDetails(dto, user.id);
    const occurredAt = new Date();

    let outcome: { activity: any; envelopes: SalesCrmDeliveryEnvelope[]; replay: boolean };
    try {
      outcome = await this.prisma.$transaction(async (tx) => {
        const claim = await this.idempotency.claim('call-log', key, payload, tx);
        if (claim.replay) return { activity: null, envelopes: [], replay: true };
        const envelopes: SalesCrmDeliveryEnvelope[] = [];
        const activity = await tx.leadActivity.create({
          data: {
            leadId: id,
            activityType: 'Call',
            comment: `Call outcome: ${dto.callOutcome}`,
            message: dto.notes.trim(),
            stage: lead.leadStage,
            stageDetails: {
              phoneUsed,
              callOutcome: dto.callOutcome,
              durationMinutes: String(dto.durationMinutes),
              idempotencyKey: rawKey,
              ...(dto.nextAction?.trim() ? { nextAction: dto.nextAction.trim() } : {}),
              ...location,
            },
            createdById: user.id,
            occurredAt,
            containsSensitiveData: true,
          },
          include: { createdBy: { select: { id: true, name: true } } },
        });
        let followupId: string | undefined;
        if (dueAt) {
          const followup = await tx.followUp.create({
            data: {
              leadId: id,
              type: 'Call',
              nextAction: dto.nextAction?.trim() || 'Follow up after call',
              note: dto.notes.trim(),
              dueAt,
              followupDate: istDate(dueAt),
              followupTime: istTime(dueAt),
              status: 'Pending',
              createdById: user.id,
            },
          });
          followupId = followup.id;
          await recalculateNextFollowUpAt(tx, id);
          envelopes.push(
            ...(await this.events.record(tx, {
              eventType: 'followup.created', aggregateId: followup.id, actorId: user.id, leadId: id, followupId: followup.id,
              title: 'Follow-up Scheduled', message: `Call follow-up scheduled for ${lead.company}`, actionUrl: `/sales-crm/leads/${id}`,
            })),
          );
        }
        await recordActivityMonotonically(tx, id, occurredAt);
        envelopes.push(
          ...(await this.events.record(tx, {
            eventType: 'lead.call_logged', aggregateId: id, actorId: user.id, leadId: id,
            title: 'Call logged', message: `Call logged on ${lead.company}`,
            metadata: { activityId: activity.id, callOutcome: dto.callOutcome, durationMinutes: dto.durationMinutes, followupCreated: Boolean(followupId) },
          })),
        );
        return { activity, envelopes, replay: false };
      });
    } catch (error: any) {
      // Two identical requests raced: the loser re-reads the winner's result.
      if (error?.code === 'P2002' || error?.status === 409) {
        const raced = await this.prisma.salesCrmIdempotencyKey.findUnique({ where: { key } });
        if (raced) return this.replay(id, rawKey, raced, payload, lead, user);
      }
      throw error;
    }

    if (outcome.replay) return this.replay(id, rawKey, await this.prisma.salesCrmIdempotencyKey.findUnique({ where: { key } }), payload, lead, user);
    this.events.deliverAfterCommit(outcome.envelopes);
    return toActivityView(outcome.activity, lead, user, this.policy);
  }

  private leadPhones(lead: any): string[] {
    const values = [lead.phone, lead.alternatePhone].filter((value: unknown): value is string => typeof value === 'string' && value.trim().length > 0);
    const normalized = values.flatMap((value) => {
      try { return [normalizePhone(value)]; } catch { return []; }
    });
    return [...new Set([...normalized, ...(lead.phones ?? []).map((row: any) => row.normalizedPhone)])];
  }

  private async replay(id: string, rawKey: string, claimed: any, payload: unknown, lead: any, user: any) {
    if (!claimed || claimed.scope !== 'call-log' || claimed.responseHash !== this.idempotency.fingerprint(payload)) {
      throw new ConflictException({ code: SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT, message: 'This idempotency key was already used for a different call log.' });
    }
    const activity = await this.prisma.leadActivity.findFirst({
      where: { leadId: id, activityType: 'Call', createdById: user.id, stageDetails: { path: ['idempotencyKey'], equals: rawKey } },
      include: { createdBy: { select: { id: true, name: true } } },
    });
    if (!activity) throw new ConflictException('Idempotent call log result is unavailable');
    return toActivityView(activity, lead, user, this.policy);
  }

  private locationDetails(dto: CreateCallLogDto, actorId: string): Record<string, string> {
    const hasLatitude = dto.latitude !== undefined;
    const hasLongitude = dto.longitude !== undefined;
    if (hasLatitude !== hasLongitude) throw new BadRequestException('Call location requires both latitude and longitude');
    if (dto.locationUserId && dto.locationUserId !== actorId) throw new BadRequestException('Call location user must match the authenticated user');
    return Object.fromEntries(
      [
        ['latitude', dto.latitude], ['longitude', dto.longitude], ['accuracy', dto.accuracy], ['locationTimestamp', dto.locationTimestamp],
        ['locationSource', dto.locationSource], ['locationUserId', hasLatitude ? actorId : undefined], ['locationNotes', dto.locationNotes],
      ].filter((entry): entry is [string, string] => Boolean(entry[1])),
    );
  }

  private requireFuture(value: string): Date {
    const date = new Date(value);
    if (Number.isNaN(date.getTime()) || date <= new Date()) throw new BadRequestException('Follow-up date must be in the future');
    return date;
  }
}
