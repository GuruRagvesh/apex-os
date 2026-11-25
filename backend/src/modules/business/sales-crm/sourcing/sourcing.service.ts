import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SalesCrmFileStorageKind } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { SalesCrmIdempotencyService } from '../common/sales-crm-idempotency.service';
import { runIdempotently } from '../common/sales-crm-idempotent-run';
import { RequirementAccessPolicy } from '../requirements/requirement-access.policy';
import { RequirementsService } from '../requirements/requirements.service';
import { REQUIRED_TRANSFER_DOCUMENT_TYPES, SOURCING_STATES } from '../requirements/requirement.constants';
import { REQUIREMENT_INCLUDE, toRequirementBase } from '../requirements/requirement-view';
import { BulkSelectRequirementTrainersDto, RegisterRequirementDocumentDto, ReviewRequirementTrainerDto, SelectRequirementTrainerDto, SourcingQueueQueryDto, TransferRequirementDto } from './dto/sourcing.dto';
import { TrainerMatchingService } from './trainer-matching.service';

const TRAINER_SELECT = { select: { id: true, firstName: true, lastName: true, technologies: true, availability: true, ownerId: true } } as const;
const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

const activeSourcingWhere = (): Prisma.RequirementWhereInput => ({
  transferredAt: null,
  origin: { not: 'DIRECT_PIPELINE' },
  OR: [{ sourcingState: 'SOURCING_MANAGED' }, { leadId: null }],
});

/** One formula for the Delayed figure, filter and row badge: no recorded progress during the last three full days. */
export const delayedSourcingWhere = (cutoff: Date): Prisma.RequirementWhereInput => ({
  createdAt: { lt: cutoff },
  activities: { none: { occurredAt: { gte: cutoff } } },
  trainerMappings: { none: { status: 'APPROVED' } },
});

/**
 * Sourcing (WP-12 slice 2): the queue, the trainer ranking, selecting trainers for a requirement and reviewing them.
 * Every action needs `sourcing.work` plus the sourcing-lead relationship or scope (`RequirementAccessPolicy`); trainer
 * rates follow the trainer-rate rule (hidden values are `null`); every write is one transaction under the requirement
 * row lock with its audit row. No file storage is touched here.
 */
@Injectable()
export class SourcingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: RequirementAccessPolicy,
    private readonly events: SalesCrmEventsService,
    private readonly matching: TrainerMatchingService,
    private readonly requirements: RequirementsService,
    private readonly idempotency: SalesCrmIdempotencyService,
  ) {}

  // ── queue ──────────────────────────────────────────────────────────────────

  async queue(query: SourcingQueueQueryDto, actor: any) {
    const scope = await this.policy.viewWhere(actor);
    const term = query.search?.trim();
    const cutoff = new Date(Date.now() - THREE_DAYS_MS);
    const notApproved: Prisma.RequirementWhereInput = { trainerMappings: { none: { status: 'APPROVED' } } };
    const base: Prisma.RequirementWhereInput = query.view === 'legacy'
      ? { origin: 'LEGACY' }
      : activeSourcingWhere();
    const view: Prisma.RequirementWhereInput[] = [];
    if (query.view === 'unsourced') view.push({ trainerMappings: { none: {} } });
    if (query.view === 'review') view.push({ trainerMappings: { some: { status: { in: ['SELECTED', 'REVIEWING'] } } } }, notApproved);
    if (query.view === 'approved') view.push({ trainerMappings: { some: { status: 'APPROVED' } } });
    if (query.view === 'delayed') view.push(delayedSourcingWhere(cutoff));
    const filters: Prisma.RequirementWhereInput[] = [];
    if (query.status) filters.push({ status: query.status });
    if (query.clientId) filters.push({ clientId: query.clientId });
    if (term) filters.push({ OR: [{ title: { contains: term, mode: 'insensitive' } }, { code: { contains: term, mode: 'insensitive' } }, { client: { companyName: { contains: term, mode: 'insensitive' } } }] });
    const where: Prisma.RequirementWhereInput = { AND: [scope, base, ...view, ...filters] };
    const summaryBase: Prisma.RequirementWhereInput = { AND: [scope, activeSourcingWhere()] };
    const [rows, total, unsourcedRequirements, profilesUnderReview, approvedProfiles, delayedRequirements] = await Promise.all([
      this.prisma.requirement.findMany({
        where,
        include: {
          ...REQUIREMENT_INCLUDE,
          trainerMappings: { select: { status: true } },
          activities: { select: { occurredAt: true }, orderBy: { occurredAt: 'desc' }, take: 1 },
          documents: { where: { category: 'CLIENT_PO' }, select: { id: true }, take: 1 },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.requirement.count({ where }),
      this.prisma.requirement.count({ where: { AND: [summaryBase, { trainerMappings: { none: {} } }] } }),
      this.prisma.salesCrmRequirementTrainer.count({ where: { status: { in: ['SELECTED', 'REVIEWING'] }, requirement: { is: summaryBase } } }),
      this.prisma.salesCrmRequirementTrainer.count({ where: { status: 'APPROVED', requirement: { is: summaryBase } } }),
      this.prisma.requirement.count({ where: { AND: [summaryBase, delayedSourcingWhere(cutoff)] } }),
    ]);
    return {
      items: rows.map((row: any) => {
        const trainerCounts = { selected: row.trainerMappings.filter((m: any) => m.status === 'SELECTED').length, reviewing: row.trainerMappings.filter((m: any) => m.status === 'REVIEWING').length, approved: row.trainerMappings.filter((m: any) => m.status === 'APPROVED').length, rejected: row.trainerMappings.filter((m: any) => m.status === 'REJECTED').length };
        const lastProgressAt = row.activities[0]?.occurredAt ?? row.createdAt;
        const isDelayed = trainerCounts.approved === 0 && row.createdAt < cutoff && lastProgressAt < cutoff;
        const sourcingStatus = trainerCounts.approved > 0 ? 'Approved' : trainerCounts.selected + trainerCounts.reviewing > 0 ? 'Under review' : 'Unsourced';
        return { ...toRequirementBase(row, actor, this.policy), trainerCounts, sourcingStatus, isDelayed, hasClientPo: row.documents.length > 0 };
      }),
      total,
      page: query.page,
      pageSize: query.pageSize,
      view: query.view,
      summary: { unsourcedRequirements, profilesUnderReview, approvedProfiles, delayedRequirements },
    };
  }

  // ── matches ────────────────────────────────────────────────────────────────

  async matches(id: string, actor: any) {
    const requirement = await this.requirements.findVisible(id, actor);
    await this.policy.assertCanSource(actor, requirement);
    return this.readMatches(requirement, actor);
  }

  /** Replaces the stored top 10 with a fresh ranking. Idempotent: a repeat gives the same rows. */
  async recalculate(id: string, actor: any) {
    const requirement = await this.requirements.findVisible(id, actor);
    await this.policy.assertCanSource(actor, requirement);
    const outcome = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const top10 = await this.matching.calculateAndStoreMatches(tx, id);
      const envelopes = await this.events.record(tx, {
        eventType: 'requirement.matches_recalculated', aggregateId: id, actorId: actor.id, requirementId: id,
        metadata: { requirementId: id, matches: top10.length },
      });
      return { envelopes };
    });
    this.events.deliverAfterCommit(outcome.envelopes);
    return this.readMatches(requirement, actor);
  }

  // ── trainer mappings ───────────────────────────────────────────────────────

  async select(id: string, dto: SelectRequirementTrainerDto, actor: any) {
    const requirement = await this.requirements.findVisible(id, actor);
    await this.policy.assertCanSource(actor, requirement);
    const trainer = await this.prisma.salesCrmTrainer.findFirst({ where: { id: dto.trainerId, status: 'Active', archivedAt: null }, select: { id: true, firstName: true, lastName: true, ownerId: true } });
    if (!trainer) throw new NotFoundException('Trainer not found');
    if (dto.proposedRate !== undefined && !this.policy.canSeeTrainerRates(actor, requirement, trainer.ownerId)) {
      throw new ForbiddenException({ code: SALES_CRM_ERROR.BUDGET_FORBIDDEN, message: 'You are not allowed to set trainer rates on this requirement.' });
    }
    try {
      const outcome = await this.prisma.$transaction(async (tx) => {
        await this.lock(tx, id);
        const mapping = await tx.salesCrmRequirementTrainer.create({
          data: { requirementId: id, trainerId: trainer.id, status: 'SELECTED', proposedRate: dto.proposedRate, rateSubmittedAt: dto.proposedRate !== undefined ? new Date() : undefined, rateSource: dto.proposedRate !== undefined ? 'SOURCING' : undefined },
          include: { trainer: TRAINER_SELECT },
        });
        await tx.salesCrmRequirementActivity.create({ data: { requirementId: id, activityType: 'TRAINER_SELECTED', comment: `Trainer selected: ${trainer.firstName} ${trainer.lastName}`, metadata: { trainerId: trainer.id }, createdById: actor.id } });
        const envelopes = await this.events.record(tx, {
          eventType: 'requirement.trainer_selected', aggregateId: id, actorId: actor.id, requirementId: id,
          metadata: { requirementId: id, trainerId: trainer.id },
        });
        return { mapping, envelopes };
      });
      this.events.deliverAfterCommit(outcome.envelopes);
      return this.mappingView(outcome.mapping, requirement, actor);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({ code: SALES_CRM_ERROR.DUPLICATE_RECORD, field: 'trainerId', message: 'This trainer is already selected for the requirement.' });
      }
      throw error;
    }
  }

  async bulkSelect(id: string, dto: BulkSelectRequirementTrainersDto, actor: any) {
    const requirement = await this.requirements.findVisible(id, actor);
    await this.policy.assertCanSource(actor, requirement);
    const trainers = await this.prisma.salesCrmTrainer.findMany({ where: { id: { in: dto.trainerIds }, status: 'Active', archivedAt: null }, select: { id: true, firstName: true, lastName: true } });
    const outcome = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const existing = new Set((await tx.salesCrmRequirementTrainer.findMany({ where: { requirementId: id, trainerId: { in: dto.trainerIds } }, select: { trainerId: true } })).map((row) => row.trainerId));
      const fresh = trainers.filter((trainer) => !existing.has(trainer.id));
      if (fresh.length === 0) return { count: 0, envelopes: [] as any[] };
      await tx.salesCrmRequirementTrainer.createMany({ data: fresh.map((trainer) => ({ requirementId: id, trainerId: trainer.id, status: 'SELECTED' as const })), skipDuplicates: true });
      await tx.salesCrmRequirementActivity.create({ data: { requirementId: id, activityType: 'TRAINER_SELECTED', comment: `${fresh.length} trainer(s) selected: ${fresh.map((t) => `${t.firstName} ${t.lastName}`).join(', ')}`, metadata: { trainerIds: fresh.map((t) => t.id) }, createdById: actor.id } });
      const envelopes = await this.events.record(tx, {
        eventType: 'requirement.trainer_selected', aggregateId: id, actorId: actor.id, requirementId: id,
        metadata: { requirementId: id, trainerIds: fresh.map((t) => t.id) },
      });
      return { count: fresh.length, envelopes };
    });
    this.events.deliverAfterCommit(outcome.envelopes);
    return { count: outcome.count, skipped: dto.trainerIds.length - outcome.count };
  }

  /** Approve, reject or move a mapping back to review. Approving needs the version of the approval the reviewer saw. */
  async review(id: string, mappingId: string, dto: ReviewRequirementTrainerDto, actor: any) {
    const requirement = await this.requirements.findVisible(id, actor);
    await this.policy.assertCanSource(actor, requirement);
    const existing = await this.prisma.salesCrmRequirementTrainer.findFirst({ where: { id: mappingId, requirementId: id }, include: { trainer: TRAINER_SELECT } });
    if (!existing) throw new NotFoundException('Trainer selection not found');
    if (dto.status === 'REJECTED' && !dto.rejectionReason?.trim()) throw new BadRequestException('A rejection reason is required');
    if (dto.status === 'APPROVED' && dto.expectedApprovedMappingId === undefined) throw new BadRequestException('expectedApprovedMappingId is required to approve (use null when no trainer is approved yet)');
    if (dto.approvedRate !== undefined && !this.policy.canSeeTrainerRates(actor, requirement, existing.trainer.ownerId)) {
      throw new ForbiddenException({ code: SALES_CRM_ERROR.BUDGET_FORBIDDEN, message: 'You are not allowed to set trainer rates on this requirement.' });
    }
    const outcome = await this.prisma.$transaction(async (tx) => {
      // Serialise every review of this requirement, then check the approval the reviewer saw is still the current one.
      await this.lock(tx, id);
      const current = await tx.salesCrmRequirementTrainer.findFirst({ where: { requirementId: id, status: 'APPROVED' }, select: { id: true } });
      if (dto.status === 'APPROVED') {
        if ((current?.id ?? null) !== (dto.expectedApprovedMappingId ?? null)) {
          throw new ConflictException({ code: SALES_CRM_ERROR.APPROVAL_CONFLICT, message: 'Another trainer was approved for this requirement while you were reviewing. Reload and review again.', approvedMappingId: current?.id ?? null });
        }
        await tx.salesCrmRequirementTrainer.updateMany({ where: { requirementId: id, status: 'APPROVED', id: { not: mappingId } }, data: { status: 'REVIEWING' } });
      }
      const mapping = await tx.salesCrmRequirementTrainer.update({
        where: { id: mappingId },
        data: {
          status: dto.status,
          ...(dto.approvedRate !== undefined ? { approvedRate: dto.approvedRate } : {}),
          rejectionReason: dto.status === 'REJECTED' ? dto.rejectionReason!.trim() : null,
          reviewedById: actor.id,
          reviewedAt: new Date(),
        },
        include: { trainer: TRAINER_SELECT },
      });
      const type = dto.status === 'APPROVED' ? 'TRAINER_APPROVED' : dto.status === 'REJECTED' ? 'TRAINER_REJECTED' : 'TRAINER_SELECTED';
      await tx.salesCrmRequirementActivity.create({ data: { requirementId: id, activityType: type, comment: `${mapping.trainer.firstName} ${mapping.trainer.lastName}: ${dto.status}`, metadata: { trainerId: mapping.trainerId, mappingId }, createdById: actor.id } });
      const envelopes = await this.events.record(tx, {
        eventType: 'requirement.trainer_reviewed', aggregateId: id, actorId: actor.id, requirementId: id,
        metadata: { requirementId: id, mappingId, trainerId: mapping.trainerId, status: dto.status },
      });
      return { mapping, envelopes };
    });
    this.events.deliverAfterCommit(outcome.envelopes);
    return this.mappingView(outcome.mapping, requirement, actor);
  }

  // ── transfer to fulfilment ─────────────────────────────────────────────────

  /**
   * Moves a sourced requirement into fulfilment, exactly once. Needs `sourcing.work` and the sourcing-lead relationship
   * or scope. The requirement row is locked and readiness is re-checked inside the lock: a client and contact, one approved
   * trainer, and a client and a trainer purchase order. The key is claimed in the same transaction: an exact replay returns
   * the first result, the same key for another requirement or person is 409, and two simultaneous transfers produce one.
   * Not ready is 409 `SALES_CRM_TRANSFER_NOT_READY` with the missing items; nothing is written and the key is not consumed.
   */
  async transfer(id: string, dto: TransferRequirementDto, actor: any) {
    const requirement = await this.requirements.findVisible(id, actor);
    await this.policy.assertCanSource(actor, requirement);
    try {
      await runIdempotently<{ id: string }>({ prisma: this.prisma, idempotency: this.idempotency, events: this.events }, {
        scope: 'requirement-transfer',
        actorId: actor.id,
        rawKey: dto.transferIdempotencyKey,
        payload: { requirementId: id, actorId: actor.id },
        replay: async () => {
          const found = await this.prisma.requirement.findFirst({ where: { id, transferIdempotencyKey: dto.transferIdempotencyKey }, select: { id: true } });
          return found ? { id: found.id } : null;
        },
        run: async (tx) => {
          await this.lock(tx, id);
          const locked = await tx.requirement.findUnique({ where: { id }, select: { id: true, title: true, origin: true, clientId: true, pocId: true, transferredAt: true } });
          if (!locked) throw new NotFoundException('Requirement not found');
          if (locked.transferredAt || locked.origin === 'DIRECT_PIPELINE') {
            throw new ConflictException({ code: SALES_CRM_ERROR.REQUIREMENT_STATUS_CONFLICT, message: locked.transferredAt ? 'This requirement has already been transferred to fulfilment.' : 'A direct requirement is already in fulfilment.' });
          }
          const approved = await tx.salesCrmRequirementTrainer.count({ where: { requirementId: id, status: 'APPROVED' } });
          const documents = await tx.salesCrmRequirementDocument.findMany({ where: { requirementId: id, category: { in: [...REQUIRED_TRANSFER_DOCUMENT_TYPES] }, status: { in: ['UPLOADED', 'VERIFIED'] } }, select: { category: true } });
          const have = new Set(documents.map((document) => document.category));
          const missing: string[] = [];
          if (!locked.clientId) missing.push('CLIENT');
          if (!locked.pocId) missing.push('CLIENT_CONTACT');
          if (approved < 1) missing.push('APPROVED_TRAINER');
          for (const category of REQUIRED_TRANSFER_DOCUMENT_TYPES) if (!have.has(category)) missing.push(category);
          if (missing.length) throw new ConflictException({ code: SALES_CRM_ERROR.TRANSFER_NOT_READY, message: 'The requirement is not ready to transfer.', missing });
          await tx.requirement.update({ where: { id }, data: { origin: 'SOURCING_TRANSFER', status: 'Fulfillment', sourcingState: SOURCING_STATES.FULFILLED, transferredAt: new Date(), transferredById: actor.id, transferIdempotencyKey: dto.transferIdempotencyKey, updatedAt: new Date() } });
          await tx.salesCrmRequirementActivity.create({ data: { requirementId: id, activityType: 'TRANSFERRED_TO_PIPELINE', comment: 'Requirement transferred from sourcing to fulfilled requirements', createdById: actor.id } });
          // Audit-only: one record, no notification, so a retry can never notify twice.
          const envelopes = await this.events.record(tx, {
            eventType: 'requirement.transferred_to_pipeline', aggregateId: id, actorId: actor.id, requirementId: id,
            metadata: { requirementId: id },
          });
          return { result: { id }, envelopes };
        },
      });
    } catch (error) {
      // The unique key column is the backstop: the same key used by another person or on another requirement.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({ code: SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT, message: 'This idempotency key was already used for a different request.' });
      }
      throw error;
    }
    return this.requirements.detail(id, actor);
  }

  // ── document links ─────────────────────────────────────────────────────────

  /**
   * Registers a link as the next version of its category (purchase orders and invoices). Links only: there is no upload
   * here. The requirement row is locked first, so simultaneous registrations take consecutive versions.
   */
  async registerDocumentLink(id: string, dto: RegisterRequirementDocumentDto, actor: any) {
    const requirement = await this.requirements.findVisible(id, actor);
    await this.policy.assertCanSource(actor, requirement);
    const parsed = this.parseLink(dto.url);
    try {
      const outcome = await this.prisma.$transaction(async (tx) => {
        await this.lock(tx, id);
        const last = await tx.salesCrmRequirementDocument.aggregate({ where: { requirementId: id, category: dto.category }, _max: { version: true } });
        const file = await tx.salesCrmFile.create({
          data: { storageKind: SalesCrmFileStorageKind.EXTERNAL_LINK, storageKey: `external:requirement:${id}:${createHash('sha256').update(dto.url).digest('hex')}`, fileName: dto.fileName, mimeType: 'text/uri-list', sizeBytes: BigInt(0), url: parsed, uploadedById: actor.id },
        });
        const document = await tx.salesCrmRequirementDocument.create({ data: { requirementId: id, fileId: file.id, category: dto.category, status: 'UPLOADED', version: (last._max.version ?? 0) + 1 }, include: { file: true } });
        await tx.salesCrmRequirementActivity.create({ data: { requirementId: id, activityType: 'UPDATED', comment: `Document link added: ${dto.category} version ${document.version}`, metadata: { documentId: document.id }, createdById: actor.id } });
        // The link itself is not copied into the audit trail or the notification.
        const envelopes = await this.events.record(tx, {
          eventType: 'requirement.document_added', aggregateId: id, actorId: actor.id, requirementId: id,
          metadata: { requirementId: id, documentId: document.id, category: dto.category, version: document.version },
        });
        return { document, envelopes };
      });
      this.events.deliverAfterCommit(outcome.envelopes);
      const { document } = outcome;
      return { id: document.id, category: document.category, status: document.status, version: document.version, createdAt: document.createdAt, fileName: document.file.fileName, url: document.file.url };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({ code: SALES_CRM_ERROR.DUPLICATE_RECORD, field: 'url', message: 'This link is already registered for the requirement.' });
      }
      throw error;
    }
  }

  async deleteDocument(id: string, documentId: string, actor: any) {
    const requirement = await this.requirements.findVisible(id, actor);
    await this.policy.assertCanSource(actor, requirement);
    const document = await this.prisma.salesCrmRequirementDocument.findFirst({ where: { id: documentId, requirementId: id }, include: { file: { select: { id: true, storageKind: true } } } });
    if (!document) throw new NotFoundException('Document not found');
    // Only link documents can be removed here; a stored file's removal belongs to the file slice.
    if (document.file.storageKind !== SalesCrmFileStorageKind.EXTERNAL_LINK) throw new BadRequestException('Only document links can be removed here');
    const outcome = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      await tx.salesCrmRequirementDocument.delete({ where: { id: documentId } });
      await tx.salesCrmFile.delete({ where: { id: document.file.id } });
      await tx.salesCrmRequirementActivity.create({ data: { requirementId: id, activityType: 'UPDATED', comment: `Document link removed: ${document.category} version ${document.version}`, createdById: actor.id } });
      const envelopes = await this.events.record(tx, {
        eventType: 'requirement.updated', aggregateId: id, actorId: actor.id, requirementId: id,
        metadata: { requirementId: id, documentId, category: document.category },
      });
      return { envelopes };
    });
    this.events.deliverAfterCommit(outcome.envelopes);
    return { id: documentId, removed: true };
  }

  // ── helpers ────────────────────────────────────────────────────────────────

  /** http(s) only and no embedded credentials: a stored link must never carry a password. */
  private parseLink(value: string): string {
    let parsed: URL;
    try { parsed = new URL(value); } catch { throw this.invalidLink(); }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw this.invalidLink();
    return value;
  }

  private invalidLink(): BadRequestException {
    return new BadRequestException({ code: SALES_CRM_ERROR.EXTERNAL_LINK_INVALID, message: 'A valid HTTP or HTTPS link without a user name or password is required.' });
  }

  private async readMatches(requirement: any, actor: any) {
    const [rows, mappings] = await Promise.all([
      this.prisma.salesCrmRequirementTrainerMatch.findMany({ where: { requirementId: requirement.id }, orderBy: { rank: 'asc' }, include: { trainer: { select: { id: true, firstName: true, lastName: true, technologies: true, availability: true, location: true, dailyRate: true, ownerId: true } } } }),
      this.prisma.salesCrmRequirementTrainer.findMany({ where: { requirementId: requirement.id }, select: { trainerId: true, status: true } }),
    ]);
    const mapped = new Map(mappings.map((mapping) => [mapping.trainerId, mapping.status]));
    return rows.map((row: any) => ({
      rank: row.rank, matchScore: row.matchScore, matchPercent: row.matchPercent, matchedTechnologies: row.matchedTechnologies, missingTechnologies: row.missingTechnologies,
      rating: row.rating, experienceYears: row.experienceYears, previouslyEmpaneledForClient: row.previouslyEmpaneledForClient,
      mappingStatus: mapped.get(row.trainerId) ?? null,
      trainer: {
        id: row.trainer.id, firstName: row.trainer.firstName, lastName: row.trainer.lastName, technologies: row.trainer.technologies, availability: row.trainer.availability, location: row.trainer.location,
        dailyRate: this.policy.canSeeTrainerRates(actor, requirement, row.trainer.ownerId) && row.trainer.dailyRate !== null ? row.trainer.dailyRate.toString() : null,
        canViewRate: this.policy.canSeeTrainerRates(actor, requirement, row.trainer.ownerId),
      },
    }));
  }

  private mappingView(mapping: any, requirement: any, actor: any) {
    const rates = this.policy.canSeeTrainerRates(actor, requirement, mapping.trainer.ownerId);
    return {
      id: mapping.id, trainerId: mapping.trainerId, status: mapping.status, rejectionReason: mapping.rejectionReason, reviewedAt: mapping.reviewedAt,
      proposedRate: rates && mapping.proposedRate !== null ? mapping.proposedRate.toString() : null,
      approvedRate: rates && mapping.approvedRate !== null ? mapping.approvedRate.toString() : null,
      trainer: { id: mapping.trainer.id, firstName: mapping.trainer.firstName, lastName: mapping.trainer.lastName, technologies: mapping.trainer.technologies, availability: mapping.trainer.availability },
    };
  }

  private async lock(tx: Prisma.TransactionClient, id: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "sales_requirements" WHERE id = ${id} FOR UPDATE`;
    if (!rows[0]) throw new NotFoundException('Requirement not found');
  }
}
