import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SalesCrmFileStorageKind } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { SalesCrmIdempotencyService } from '../common/sales-crm-idempotency.service';
import { parseIdempotencyKey } from '../common/sales-crm-idempotency-key';
import { IdempotentRun, runIdempotently } from '../common/sales-crm-idempotent-run';
import { TRAINER_REQUIREMENTS_READER, TrainerRequirementsReader } from '../common/sales-crm-requirement-read.port';
import { CreateTrainerActivityDto } from './dto/create-trainer-activity.dto';
import { CreateTrainerFeedbackDto } from './dto/create-trainer-feedback.dto';
import { RegisterTrainerDocumentDto } from './dto/register-trainer-document.dto';
import { TrainerAccessPolicy } from './trainer-access.policy';

const CREATED_BY = { select: { id: true, name: true } } as const;

/**
 * Trainer activities, feedback and document links (WP-13 slice 5), ported from the standalone CRM's TrainersService
 * with the approved rules: adding needs the child action plus `trainers.view` (any trainer viewer), activities replay by
 * request key, feedback tied to a requirement needs that requirement to be visible to the caller (read port), and
 * documents are external links only (no upload route), versioned per category under a trainer row lock. Events are
 * audit-only.
 */
@Injectable()
export class TrainerChildrenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: TrainerAccessPolicy,
    private readonly events: SalesCrmEventsService,
    private readonly idempotency: SalesCrmIdempotencyService,
    @Inject(TRAINER_REQUIREMENTS_READER) private readonly requirements: TrainerRequirementsReader,
  ) {}

  // ── activities ─────────────────────────────────────────────────────────────

  async addActivity(trainerId: string, dto: CreateTrainerActivityDto, actor: any, idempotencyKey?: string) {
    const rawKey = parseIdempotencyKey(idempotencyKey);
    await this.requireTrainer(trainerId);
    return this.idempotently({
      scope: 'trainer-activity',
      actorId: actor.id,
      rawKey,
      payload: { trainerId, actorId: actor.id, dto },
      replay: async () => {
        const found = await this.prisma.salesCrmTrainerActivity.findFirst({
          where: { trainerId, createdById: actor.id, metadata: { path: ['idempotencyKey'], equals: rawKey } },
          include: { createdBy: CREATED_BY },
        });
        return found ? this.activityView(found) : null;
      },
      run: async (tx) => {
        const activity = await tx.salesCrmTrainerActivity.create({
          data: {
            trainerId,
            activityType: dto.activityType,
            comment: dto.comment,
            occurredAt: dto.occurredAt ? new Date(dto.occurredAt) : undefined,
            createdById: actor.id,
            metadata: rawKey ? { idempotencyKey: rawKey } : {},
          },
          include: { createdBy: CREATED_BY },
        });
        const envelopes = await this.events.record(tx, {
          eventType: 'trainer.activity.created', aggregateId: trainerId, actorId: actor.id,
          title: 'Trainer activity added', message: 'An activity was added to a trainer',
          metadata: { trainerId, activityId: activity.id },
        });
        return { result: this.activityView(activity), envelopes };
      },
    });
  }

  // ── feedback ───────────────────────────────────────────────────────────────

  async addFeedback(trainerId: string, dto: CreateTrainerFeedbackDto, actor: any) {
    await this.requireTrainer(trainerId);
    // A requirement the caller cannot view is reported as not found, so feedback can never confirm it exists.
    if (dto.requirementId && !(await this.requirements.canView(dto.requirementId, actor))) throw new NotFoundException('Requirement not found');

    const outcome = await this.prisma.$transaction(async (tx) => {
      const feedback = await tx.salesCrmTrainerFeedback.create({
        data: { trainerId, rating: dto.rating, comment: dto.comment, requirementId: dto.requirementId, createdById: actor.id },
        include: { createdBy: CREATED_BY },
      });
      const envelopes = await this.events.record(tx, {
        eventType: 'trainer.feedback.created', aggregateId: trainerId, actorId: actor.id,
        title: 'Trainer feedback added', message: 'Feedback was added to a trainer',
        metadata: { trainerId, feedbackId: feedback.id, rating: feedback.rating, requirementId: dto.requirementId ?? null },
      });
      return { feedback, envelopes };
    });
    this.events.deliverAfterCommit(outcome.envelopes);
    const { feedback } = outcome;
    return { id: feedback.id, rating: feedback.rating, comment: feedback.comment, requirementId: feedback.requirementId, createdAt: feedback.createdAt, createdBy: feedback.createdBy ?? null };
  }

  // ── document links ─────────────────────────────────────────────────────────

  /**
   * Registers an external link as the next version of a category. The trainer row is locked first, so two
   * simultaneous registrations take consecutive versions instead of colliding on (trainer, category, version).
   */
  async registerDocumentLink(trainerId: string, dto: RegisterTrainerDocumentDto, actor: any) {
    this.assertSafeUrl(dto.url);
    const existing = await this.requireTrainer(trainerId);
    await this.policy.assertCanMutate(actor, existing.ownerId);

    try {
      const outcome = await this.prisma.$transaction(async (tx) => {
        const locked = await this.lockTrainer(tx, trainerId);
        if (!locked || locked.archivedAt) throw new NotFoundException('Trainer not found');
        const last = await tx.salesCrmTrainerDocument.aggregate({ where: { trainerId, category: dto.category }, _max: { version: true } });
        const file = await tx.salesCrmFile.create({
          data: {
            storageKind: SalesCrmFileStorageKind.EXTERNAL_LINK,
            storageKey: `external:trainer:${trainerId}:${createHash('sha256').update(dto.url).digest('hex')}`,
            fileName: dto.fileName,
            mimeType: dto.mimeType ?? 'text/uri-list',
            sizeBytes: BigInt(dto.sizeBytes ?? 0),
            url: dto.url,
            uploadedById: actor.id,
          },
        });
        const document = await tx.salesCrmTrainerDocument.create({ data: { trainerId, fileId: file.id, category: dto.category, status: 'UPLOADED', version: (last._max.version ?? 0) + 1 }, include: { file: true } });
        // The link itself is not copied into the audit trail.
        const envelopes = await this.events.record(tx, {
          eventType: 'trainer.document.registered', aggregateId: trainerId, actorId: actor.id,
          title: 'Trainer document link registered', message: 'A document link was registered for a trainer',
          metadata: { trainerId, documentId: document.id, category: document.category, version: document.version },
        });
        return { document, envelopes };
      });
      this.events.deliverAfterCommit(outcome.envelopes);
      const { document } = outcome;
      return { id: document.id, category: document.category, status: document.status, version: document.version, createdAt: document.createdAt, fileName: document.file.fileName, mimeType: document.file.mimeType, sizeBytes: Number(document.file.sizeBytes), url: document.file.url };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({ code: SALES_CRM_ERROR.DUPLICATE_RECORD, field: 'url', message: 'This link is already registered for this trainer.' });
      }
      throw error;
    }
  }

  // ── helpers ────────────────────────────────────────────────────────────────

  private async requireTrainer(id: string) {
    const trainer = await this.prisma.salesCrmTrainer.findFirst({ where: { id, archivedAt: null }, select: { id: true, ownerId: true } });
    if (!trainer) throw new NotFoundException('Trainer not found');
    return trainer;
  }

  private async lockTrainer(tx: Prisma.TransactionClient, id: string) {
    const rows = await tx.$queryRaw<{ id: string; archivedAt: Date | null }[]>`SELECT id, "archivedAt" FROM "sales_crm_trainers" WHERE id = ${id} FOR UPDATE`;
    return rows[0] ?? null;
  }

  /** http(s) only and no embedded credentials: a stored link must never carry a password. */
  private assertSafeUrl(url: string): void {
    let parsed: URL;
    try { parsed = new URL(url); } catch { throw this.invalidLink(); }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw this.invalidLink();
  }

  private invalidLink(): BadRequestException {
    return new BadRequestException({ code: SALES_CRM_ERROR.EXTERNAL_LINK_INVALID, message: 'A valid HTTP or HTTPS link without a user name or password is required.' });
  }

  private idempotently<T>(options: IdempotentRun<T>): Promise<T> {
    return runIdempotently({ prisma: this.prisma, idempotency: this.idempotency, events: this.events }, options);
  }

  private activityView(activity: any) {
    return { id: activity.id, activityType: activity.activityType, comment: activity.comment, occurredAt: activity.occurredAt, createdBy: activity.createdBy ?? null };
  }
}
