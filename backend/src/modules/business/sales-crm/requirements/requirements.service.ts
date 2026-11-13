import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { assertNotStale, parseExpectedUpdatedAt } from '../common/sales-crm-record-access';
import { isoDate } from './requirement-dates';
import { RequirementAccessPolicy } from './requirement-access.policy';
import { RequirementCreationService } from './requirement-creation.service';
import { ChangeRequirementOwnerDto, CreatePipelineRequirementDto, CreateRequirementActivityDto, CreateRequirementNoteDto, RequirementListQueryDto, UpdateFulfilledStatusDto, UpdateRequirementDto } from './dto/requirement.dto';
import { DEFAULT_REQUIREMENT_NOTE_VISIBILITY, FULFILLED_REQUIREMENT_STATUSES, FULFILMENT_READY_STATUSES } from './requirement.constants';
import { accessFlags, REQUIREMENT_INCLUDE, toRequirementBase } from './requirement-view';

const PERSON = { select: { id: true, name: true } } as const;

/**
 * Requirements core (WP-12 slice 1): list of fulfilled requirements, detail, direct creation, the canonical edit route
 * (Route B, with the stale-edit guard), activities, notes, owner change and fulfilment status. Authority is the
 * entitlement actions, relationships and scope in `RequirementAccessPolicy`; reads outside scope are 404, forbidden
 * writes are 403; every write is one transaction with its audit row.
 */
@Injectable()
export class RequirementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: RequirementAccessPolicy,
    private readonly events: SalesCrmEventsService,
    private readonly creation: RequirementCreationService,
  ) {}

  // ── reads ──────────────────────────────────────────────────────────────────

  async listFulfilled(query: RequirementListQueryDto, actor: any) {
    this.policy.assertAnyAction(actor, ['delivery.work', 'requirements.manage']);
    const scope = await this.policy.viewWhere(actor);
    const term = query.search?.trim();
    const filters: Prisma.RequirementWhereInput[] = [
      { OR: [{ sourcingState: 'FULFILLED' }, { origin: { in: ['DIRECT_PIPELINE', 'SOURCING_TRANSFER'] } }, { status: { in: [...FULFILLED_REQUIREMENT_STATUSES] } }] },
    ];
    if (query.status) filters.push({ status: query.status });
    if (query.clientId) filters.push({ clientId: query.clientId });
    if (term) filters.push({ OR: [{ title: { contains: term, mode: 'insensitive' } }, { code: { contains: term, mode: 'insensitive' } }, { client: { companyName: { contains: term, mode: 'insensitive' } } }] });
    const where: Prisma.RequirementWhereInput = { AND: [scope, ...filters] };
    const [rows, total] = await Promise.all([
      this.prisma.requirement.findMany({ where, include: REQUIREMENT_INCLUDE, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      this.prisma.requirement.count({ where }),
    ]);
    return {
      items: rows.map((row) => toRequirementBase(row, actor, this.policy)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async detail(id: string, actor: any): Promise<any> {
    this.policy.assertAnyAction(actor, ['requirements.manage', 'sourcing.work', 'delivery.work']);
    const requirement = await this.findVisible(id, actor, {
      ...REQUIREMENT_INCLUDE,
      activities: { orderBy: { occurredAt: 'desc' as const }, include: { createdBy: PERSON } },
      notes: { orderBy: [{ isPinned: 'desc' as const }, { createdAt: 'desc' as const }], include: { createdBy: PERSON } },
      trainerMappings: { orderBy: { createdAt: 'asc' as const }, include: { trainer: { select: { id: true, firstName: true, lastName: true, technologies: true, availability: true, ownerId: true } } } },
      documents: { orderBy: [{ category: 'asc' as const }, { version: 'desc' as const }], include: { file: { select: { fileName: true, mimeType: true, sizeBytes: true, url: true, storageKind: true, uploadedById: true } } } },
    });
    const flags = await accessFlags(this.policy, actor, requirement);
    const ownUploadEligible = await this.policy.isActiveSourcerInScope(actor, id);
    return {
      ...toRequirementBase(requirement, actor, this.policy, flags),
      activities: requirement.activities.map((activity: any) => ({ id: activity.id, activityType: activity.activityType, comment: activity.comment, occurredAt: activity.occurredAt, createdBy: activity.createdBy ?? null })),
      notes: requirement.notes
        .filter((note: any) => this.policy.canSeeNote(actor, note))
        .map((note: any) => ({ id: note.id, body: note.body, category: note.category, isPinned: note.isPinned, visibility: note.visibility, createdAt: note.createdAt, createdBy: note.createdBy ?? null })),
      trainers: requirement.trainerMappings.map((mapping: any) => {
        const rates = this.policy.canSeeTrainerRates(actor, requirement, mapping.trainer.ownerId);
        return {
          id: mapping.id, status: mapping.status, rejectionReason: mapping.rejectionReason, reviewedAt: mapping.reviewedAt,
          proposedRate: rates && mapping.proposedRate !== null ? mapping.proposedRate.toString() : null,
          approvedRate: rates && mapping.approvedRate !== null ? mapping.approvedRate.toString() : null,
          trainer: { id: mapping.trainer.id, firstName: mapping.trainer.firstName, lastName: mapping.trainer.lastName, technologies: mapping.trainer.technologies, availability: mapping.trainer.availability },
        };
      }),
      documents: requirement.documents.map((document: any) => {
        const stored = document.file.storageKind === 'CLOUDINARY_AUTHENTICATED';
        return {
          id: document.id, category: document.category, status: document.status, version: document.version, createdAt: document.createdAt, fileName: document.file.fileName, mimeType: document.file.mimeType, sizeBytes: Number(document.file.sizeBytes),
          storageKind: stored ? 'STORED_FILE' : 'EXTERNAL_LINK', url: stored ? null : document.file.url ?? null, canDownload: stored && this.policy.canViewDocumentCategory(actor, requirement, document.category, { uploadedById: document.file.uploadedById, eligible: ownUploadEligible }),
        };
      }),
    };
  }

  // ── writes ─────────────────────────────────────────────────────────────────

  /** `POST /requirements/fulfilled`: direct entry; `requirements.manage`, the creator becomes the owner. */
  async createDirect(dto: CreatePipelineRequirementDto, actor: any) {
    this.policy.assertAnyAction(actor, ['requirements.manage']);
    const created = await this.creation.createDirect(dto, actor);
    return this.detail(created.id, actor);
  }

  /** `PATCH /requirements/:id` (Route B). Lock, compare the version, then write; a stale request writes nothing. */
  async update(id: string, dto: UpdateRequirementDto, actor: any) {
    const expected = parseExpectedUpdatedAt(dto.expectedUpdatedAt);
    const existing = await this.findVisible(id, actor);
    await this.policy.assertCanEdit(actor, existing);

    const changed = (Object.keys(dto) as (keyof UpdateRequirementDto)[]).filter((field) => field !== 'expectedUpdatedAt' && dto[field] !== undefined);
    if (changed.length === 0) throw new BadRequestException('Provide at least one field to change');
    const budgetFields = ['requirementBudget', 'trainerBudget', 'commercialValue', 'costPerUnit'] as const;
    if (budgetFields.some((field) => dto[field] !== undefined) && !(await this.policy.canMutateBudget(actor, existing))) {
      throw new ForbiddenException({ code: SALES_CRM_ERROR.BUDGET_FORBIDDEN, message: 'You are not allowed to change budget values on this requirement.' });
    }
    this.creation.assertDates({ trainingStartDate: dto.trainingStartDate ?? isoDate(existing.trainingStartDate), trainingEndDate: dto.trainingEndDate ?? isoDate(existing.trainingEndDate) });

    const outcome = await this.prisma.$transaction(async (tx) => {
      // 1. lock, 2. stale check, 3. checks that read, 4. writes. A stale request writes nothing at all.
      const locked = await this.lock(tx, id);
      if (!locked) throw new NotFoundException('Requirement not found');
      assertNotStale(expected, locked.updatedAt);

      const clientId = dto.clientId ?? existing.clientId ?? undefined;
      const pocId = dto.pocId ?? (dto.clientId && dto.clientId !== existing.clientId ? undefined : existing.pocId ?? undefined);
      if (dto.clientId !== undefined || dto.pocId !== undefined) await this.creation.assertClientAndContact(tx, clientId, pocId);
      if (dto.sourcingLeadId) await this.creation.assertActiveUser(tx, dto.sourcingLeadId, 'sourcingLeadId');

      await tx.requirement.update({
        where: { id },
        data: {
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.details !== undefined ? { details: dto.details } : {}),
          ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.timeline !== undefined ? { timeline: dto.timeline } : {}),
          ...(dto.clientId !== undefined ? { clientId: dto.clientId, ...(dto.pocId === undefined && dto.clientId !== existing.clientId ? { pocId: null } : {}) } : {}),
          ...(dto.pocId !== undefined ? { pocId: dto.pocId } : {}),
          ...(dto.category !== undefined ? { category: dto.category } : {}),
          ...(dto.technologies !== undefined ? { technologyOrTopic: dto.technologies.length ? dto.technologies.join(', ') : null } : {}),
          ...(dto.deliveryMode !== undefined ? { deliveryMode: dto.deliveryMode } : {}),
          ...(dto.location !== undefined ? { location: dto.location } : {}),
          ...(dto.batchSize !== undefined ? { batchSize: dto.batchSize } : {}),
          ...(dto.requirementBudget !== undefined ? { requirementBudget: dto.requirementBudget } : {}),
          ...(dto.trainerBudget !== undefined ? { trainerBudget: dto.trainerBudget } : {}),
          ...(dto.commercialValue !== undefined ? { commercialValue: dto.commercialValue } : {}),
          ...(dto.trainingStartDate !== undefined ? { trainingStartDate: new Date(dto.trainingStartDate) } : {}),
          ...(dto.trainingEndDate !== undefined ? { trainingEndDate: new Date(dto.trainingEndDate) } : {}),
          ...(dto.numberOfBatches !== undefined ? { numberOfBatches: dto.numberOfBatches } : {}),
          ...(dto.costMode !== undefined ? { costMode: dto.costMode } : {}),
          ...(dto.costPerUnit !== undefined ? { costPerUnit: dto.costPerUnit } : {}),
          ...(dto.trainingDuration !== undefined ? { trainingDuration: dto.trainingDuration } : {}),
          ...(dto.customTrainingCategory !== undefined ? { customTrainingCategory: dto.customTrainingCategory } : {}),
          ...(dto.sourcingLeadId !== undefined ? { sourcingLeadId: dto.sourcingLeadId } : {}),
          // Always touched, so a concurrent editor holding the previous version becomes stale.
          updatedAt: new Date(),
        },
      });
      await tx.salesCrmRequirementActivity.create({ data: { requirementId: id, activityType: 'UPDATED', comment: `Requirement updated: ${changed.join(', ')}`, createdById: actor.id } });
      const envelopes = await this.events.record(tx, {
        eventType: 'requirement.updated', aggregateId: id, actorId: actor.id, requirementId: id, title: 'Requirement updated', message: 'A requirement was updated',
        metadata: { requirementId: id, changedFields: changed as string[] },
      });
      if (dto.sourcingLeadId !== undefined && dto.sourcingLeadId !== existing.sourcingLeadId) {
        envelopes.push(...(await this.events.record(tx, {
          eventType: 'requirement.sourcing_lead_changed', aggregateId: id, actorId: actor.id, requirementId: id, title: 'Sourcing lead changed', message: 'The sourcing lead of a requirement changed',
          previousSourcingLeadId: existing.sourcingLeadId, newSourcingLeadId: dto.sourcingLeadId, metadata: { requirementId: id },
        } as any)));
      }
      return { envelopes };
    });
    this.events.deliverAfterCommit(outcome.envelopes);
    return this.detail(id, actor);
  }

  async addActivity(id: string, dto: CreateRequirementActivityDto, actor: any) {
    const requirement = await this.findVisible(id, actor);
    await this.policy.assertCanContribute(actor, requirement);
    const outcome = await this.prisma.$transaction(async (tx) => {
      const activity = await tx.salesCrmRequirementActivity.create({
        data: { requirementId: id, activityType: dto.activityType, comment: dto.comment.trim(), occurredAt: dto.occurredAt ? new Date(dto.occurredAt) : undefined, createdById: actor.id },
        include: { createdBy: PERSON },
      });
      const envelopes = await this.events.record(tx, {
        eventType: 'requirement.activity_added', aggregateId: id, actorId: actor.id, requirementId: id, title: 'Requirement activity added', message: 'An activity was added to a requirement',
        metadata: { requirementId: id, activityId: activity.id, activityType: activity.activityType },
      });
      return { activity, envelopes };
    });
    this.events.deliverAfterCommit(outcome.envelopes);
    const { activity } = outcome;
    return { id: activity.id, activityType: activity.activityType, comment: activity.comment, occurredAt: activity.occurredAt, createdBy: activity.createdBy ?? null };
  }

  async addNote(id: string, dto: CreateRequirementNoteDto, actor: any) {
    const requirement = await this.findVisible(id, actor);
    await this.policy.assertCanContribute(actor, requirement);
    const outcome = await this.prisma.$transaction(async (tx) => {
      const note = await tx.salesCrmRequirementNote.create({
        data: { requirementId: id, body: dto.body.trim(), category: dto.category, visibility: dto.visibility ?? DEFAULT_REQUIREMENT_NOTE_VISIBILITY, createdById: actor.id },
        include: { createdBy: PERSON },
      });
      const envelopes = await this.events.record(tx, {
        eventType: 'requirement.note_added', aggregateId: id, actorId: actor.id, requirementId: id, title: 'Requirement note added', message: 'A note was added to a requirement',
        metadata: { requirementId: id, noteId: note.id, visibility: note.visibility },
      });
      return { note, envelopes };
    });
    this.events.deliverAfterCommit(outcome.envelopes);
    const { note } = outcome;
    return { id: note.id, body: note.body, category: note.category, isPinned: note.isPinned, visibility: note.visibility, createdAt: note.createdAt, createdBy: note.createdBy ?? null };
  }

  /** `PATCH /requirements/:id/owner`: `requirements.manage` and scope; the new owner must be an active user; one history row. */
  async changeOwner(id: string, dto: ChangeRequirementOwnerDto, actor: any) {
    const existing = await this.findVisible(id, actor);
    await this.policy.assertCanEdit(actor, existing);
    if (dto.ownerId === existing.ownerId) throw new BadRequestException('The requirement already has this owner');
    const outcome = await this.prisma.$transaction(async (tx) => {
      const locked = await this.lock(tx, id);
      if (!locked) throw new NotFoundException('Requirement not found');
      await this.creation.assertActiveUser(tx, dto.ownerId, 'ownerId');
      const current = await tx.requirement.findUniqueOrThrow({ where: { id }, select: { ownerId: true } });
      await tx.requirement.update({ where: { id }, data: { ownerId: dto.ownerId, updatedAt: new Date() } });
      await tx.salesCrmRequirementOwnershipHistory.create({ data: { requirementId: id, previousOwnerId: current.ownerId, newOwnerId: dto.ownerId, changedById: actor.id, reason: dto.reason } });
      const envelopes = await this.events.record(tx, {
        eventType: 'requirement.owner_changed', aggregateId: id, actorId: actor.id, requirementId: id, title: 'Requirement owner changed', message: 'The owner of a requirement changed',
        metadata: { requirementId: id, previousOwnerId: current.ownerId, newOwnerId: dto.ownerId },
      });
      return { envelopes };
    });
    this.events.deliverAfterCommit(outcome.envelopes);
    return this.detail(id, actor);
  }

  /** `PATCH /requirements/fulfilled/:id/status`: `delivery.work` and scope; a guarded update from the status that was read. */
  async updateFulfilledStatus(id: string, dto: UpdateFulfilledStatusDto, actor: any) {
    const existing = await this.findVisible(id, actor);
    if (!(await this.policy.canDeliver(actor, existing))) throw new ForbiddenException('You cannot change the delivery status of this requirement');
    if (existing.status === dto.status) throw new BadRequestException('The requirement already has this status');
    if ((FULFILMENT_READY_STATUSES as readonly string[]).includes(dto.status) && existing.origin === 'SOURCING_TRANSFER' && !existing.transferredAt) {
      throw new ConflictException({ code: SALES_CRM_ERROR.TRANSFER_NOT_READY, message: 'The requirement must be transferred to fulfilment first.' });
    }
    const outcome = await this.prisma.$transaction(async (tx) => {
      const moved = await tx.requirement.updateMany({ where: { id, status: existing.status }, data: { status: dto.status, updatedAt: new Date() } });
      if (moved.count !== 1) throw new ConflictException({ code: SALES_CRM_ERROR.REQUIREMENT_STATUS_CONFLICT, message: 'The status changed while you were saving. Reload the requirement and try again.' });
      await tx.salesCrmRequirementActivity.create({ data: { requirementId: id, activityType: 'STATUS_CHANGED', comment: `Status changed from ${existing.status} to ${dto.status}`, createdById: actor.id } });
      const envelopes = await this.events.record(tx, {
        eventType: 'requirement.status_changed', aggregateId: id, actorId: actor.id, requirementId: id, title: 'Requirement status changed', message: `Requirement status changed to ${dto.status}`,
        metadata: { requirementId: id, from: existing.status, to: dto.status },
      });
      return { envelopes };
    });
    this.events.deliverAfterCommit(outcome.envelopes);
    return this.detail(id, actor);
  }

  // ── helpers ────────────────────────────────────────────────────────────────

  /** The requirement if the caller may see it; otherwise 404 (a hidden requirement is indistinguishable from a missing one). */
  async findVisible(id: string, actor: any, include: Record<string, unknown> = REQUIREMENT_INCLUDE as any): Promise<any> {
    const scope = await this.policy.viewWhere(actor);
    const found = await this.prisma.requirement.findFirst({ where: { AND: [{ id }, scope] }, include: include as any });
    if (!found) throw new NotFoundException('Requirement not found');
    return found;
  }

  private async lock(tx: Prisma.TransactionClient, id: string) {
    const rows = await tx.$queryRaw<{ id: string; updatedAt: Date }[]>`SELECT id, "updatedAt" FROM "sales_requirements" WHERE id = ${id} FOR UPDATE`;
    return rows[0] ?? null;
  }
}
