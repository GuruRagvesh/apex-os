import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { CRM_ACTIVE_MEMBER_WHERE } from '../access/sales-crm-access.constants';
import { SalesCrmDeliveryEnvelope } from '../common/sales-crm-common.types';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { SalesCrmIdempotencyService } from '../common/sales-crm-idempotency.service';
import { runIdempotently } from '../common/sales-crm-idempotent-run';
import { CreateLeadRequirementDto, CreatePipelineRequirementDto, RequirementFieldsDto } from './dto/requirement.dto';
import { newRequirementCode } from './requirement-code';
import { SOURCING_STATES } from './requirement.constants';
import { SourcingOwnerEligibilityService } from './sourcing-owner-eligibility.service';

export type RequirementOrigin = 'LEAD' | 'DIRECT_PIPELINE';

export interface CreateRequirementInput {
  dto: RequirementFieldsDto & { clientId?: string; pocId?: string; creationRequestId?: string };
  actor: any;
  origin: RequirementOrigin;
  /** The lead the requirement comes from (lead origin only). */
  lead?: { id: string; company?: string | null; ownerId?: string | null; clientId?: string | null } | null;
  /** The stage that captured it (Level 3(A) / 4(A) / 6), named in the notification. */
  stage?: string | null;
}

const CODE_ATTEMPTS = 3;

/**
 * The one place a requirement is created (WP-12). Used by the direct pipeline route today and by the lead stage
 * capture in slice 3, so the code, the checks, the activity and the events cannot differ between entry points.
 * Creation is idempotent on `creationRequestId`: the key is claimed inside the write transaction, an exact replay
 * returns the first requirement, a different body under the same key is 409, and the unique column is the backstop.
 */
@Injectable()
export class RequirementCreationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SalesCrmEventsService,
    private readonly idempotency: SalesCrmIdempotencyService,
    private readonly sourcingOwners: SourcingOwnerEligibilityService,
  ) {}

  /** Creates a requirement for a lead, as its own transaction (idempotent). Returns the requirement id. */
  createForLead(lead: NonNullable<CreateRequirementInput['lead']>, dto: CreateLeadRequirementDto, actor: any): Promise<{ id: string }> {
    return this.createIdempotent({ dto, actor, origin: 'LEAD', lead });
  }

  /** Creates a direct pipeline requirement (client and contact required), as its own transaction (idempotent). */
  createDirect(dto: CreatePipelineRequirementDto, actor: any): Promise<{ id: string }> {
    return this.createIdempotent({ dto, actor, origin: 'DIRECT_PIPELINE' });
  }

  /**
   * Creates a requirement inside the caller's transaction (stage capture). No idempotency claim here: the caller owns
   * the transaction and its key. Returns the notification envelopes to deliver after commit.
   */
  async createInTransaction(tx: Prisma.TransactionClient, input: CreateRequirementInput): Promise<{ id: string; envelopes: SalesCrmDeliveryEnvelope[] }> {
    const { dto, actor, origin, lead } = input;
    this.assertDates(dto);
    if (origin === 'DIRECT_PIPELINE' && (!dto.clientId || !dto.pocId)) throw new BadRequestException('A direct requirement needs a client and a contact');
    const clientId = dto.clientId ?? lead?.clientId ?? undefined;
    if (clientId || dto.pocId) await this.assertClientAndContact(tx, clientId, dto.pocId);
    if (dto.sourcingLeadId) await this.sourcingOwners.assertEligible(dto.sourcingLeadId, 'The sourcing lead');

    const code = await this.freeCode(tx);
    const created = await tx.requirement.create({
      data: {
        code,
        leadId: lead?.id,
        title: dto.title.trim(),
        details: dto.details,
        priority: dto.priority ?? 'Medium',
        status: dto.status ?? 'Requirement Received',
        timeline: dto.timeline,
        // A lead-derived requirement belongs to the lead's sales owner; direct entry belongs to its creator.
        // createdById below always records the actual actor separately.
        ownerId: origin === 'LEAD' ? (lead?.ownerId ?? actor.id) : actor.id,
        createdById: actor.id,
        clientId,
        pocId: dto.pocId,
        origin: origin === 'LEAD' ? 'LEAD' : 'DIRECT_PIPELINE',
        creationRequestId: dto.creationRequestId,
        sourcingState: origin === 'LEAD' ? SOURCING_STATES.SOURCING : SOURCING_STATES.FULFILLED,
        sourcingLeadId: dto.sourcingLeadId,
        category: dto.category,
        technologyOrTopic: dto.technologies?.length ? dto.technologies.join(', ') : undefined,
        deliveryMode: dto.deliveryMode,
        location: dto.location,
        batchSize: dto.batchSize,
        requirementBudget: dto.requirementBudget,
        trainerBudget: dto.trainerBudget,
        commercialValue: dto.commercialValue,
        trainingStartDate: dto.trainingStartDate ? new Date(dto.trainingStartDate) : undefined,
        trainingEndDate: dto.trainingEndDate ? new Date(dto.trainingEndDate) : undefined,
        numberOfBatches: dto.numberOfBatches,
        costMode: dto.costMode,
        costPerUnit: dto.costPerUnit,
        trainingDuration: dto.trainingDuration,
        customTrainingCategory: dto.customTrainingCategory,
      },
      select: { id: true, title: true },
    });
    await tx.salesCrmRequirementActivity.create({ data: { requirementId: created.id, activityType: 'CREATED', comment: `Requirement created: ${created.title}`, createdById: actor.id } });
    const envelopes = await this.events.record(tx, {
      eventType: 'requirement.received', aggregateId: created.id, actorId: actor.id, requirementId: created.id, leadId: lead?.id,
      metadata: { requirementId: created.id, origin, ...(input.stage ? { stage: input.stage } : {}) },
    });
    return { id: created.id, envelopes };
  }

  // ── helpers ────────────────────────────────────────────────────────────────

  private async createIdempotent(input: CreateRequirementInput): Promise<{ id: string }> {
    const key = input.dto.creationRequestId;
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await runIdempotently<{ id: string }>({ prisma: this.prisma, idempotency: this.idempotency, events: this.events }, {
          scope: 'requirement-create',
          actorId: input.actor.id,
          rawKey: key,
          payload: { actorId: input.actor.id, origin: input.origin, leadId: input.lead?.id ?? null, dto: input.dto },
          replay: async () => {
            const found = await this.prisma.requirement.findUnique({ where: { creationRequestId: key as string }, select: { id: true } });
            return found ? { id: found.id } : null;
          },
          run: async (tx) => {
            const { id, envelopes } = await this.createInTransaction(tx, input);
            return { result: { id }, envelopes };
          },
        });
      } catch (error) {
        // A lost race on the code is retried with a new code; anything else (including the idempotency conflict) is final.
        if (attempt < CODE_ATTEMPTS && this.isCodeCollision(error)) continue;
        throw this.mapUnique(error);
      }
    }
  }

  private async freeCode(tx: Prisma.TransactionClient): Promise<string> {
    for (let i = 0; i < 5; i += 1) {
      const code = newRequirementCode();
      if (!(await tx.requirement.findUnique({ where: { code }, select: { id: true } }))) return code;
    }
    throw new ConflictException('Could not allocate a requirement code, please retry');
  }

  private isCodeCollision(error: unknown): boolean {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' && String((error.meta as any)?.target ?? '').includes('code');
  }

  private mapUnique(error: unknown): unknown {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' && String((error.meta as any)?.target ?? '').includes('creationRequestId')) {
      return new ConflictException({ code: SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT, message: 'This creation request was already used.' });
    }
    return error;
  }

  assertDates(dto: { trainingStartDate?: string; trainingEndDate?: string }): void {
    if (dto.trainingStartDate && dto.trainingEndDate && new Date(dto.trainingEndDate) < new Date(dto.trainingStartDate)) {
      throw new BadRequestException('The training end date cannot be before the start date');
    }
  }

  /** The client must exist and be active; a contact must belong to that client and be active. */
  async assertClientAndContact(tx: Prisma.TransactionClient, clientId?: string, pocId?: string): Promise<void> {
    if (pocId && !clientId) throw new BadRequestException('A contact needs its client');
    if (clientId) {
      const client = await tx.salesCrmClient.findFirst({ where: { id: clientId, archivedAt: null }, select: { id: true } });
      if (!client) throw new NotFoundException('Client not found');
    }
    if (pocId) {
      const contact = await tx.salesCrmContact.findFirst({ where: { id: pocId, clientId, archivedAt: null }, select: { id: true } });
      if (!contact) throw new BadRequestException('The contact does not belong to this client');
    }
  }

  /** The sourcing lead must be eligible right now (the entitlement service decides). Controlled 400 otherwise. */
  assertSourcingOwnerEligible(userId: string): Promise<void> {
    return this.sourcingOwners.assertEligible(userId, 'The sourcing lead');
  }

  /** An internal assignee must be an active, non-system Apex account that is also an ACTIVE Sales CRM member (never the wider Apex directory). */
  async assertActiveUser(tx: Prisma.TransactionClient, userId: string, field: string): Promise<void> {
    const user = await tx.user.findFirst({ where: { id: userId, isActive: true, isSystemAccount: false, ...CRM_ACTIVE_MEMBER_WHERE }, select: { id: true } });
    if (!user) throw new BadRequestException(`${field} must be an active Sales CRM member`);
  }
}
