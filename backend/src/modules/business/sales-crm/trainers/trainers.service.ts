import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { cleanStringList, normalizeEmail, normalizeOptionalPhone, splitFullName } from '../common/sales-crm-normalization';
import { assertNotStale, parseExpectedUpdatedAt, redactFields } from '../common/sales-crm-record-access';
import { TRAINER_REQUIREMENTS_READER, TrainerRequirementsReader } from '../common/sales-crm-requirement-read.port';
import { CreateTrainerDto } from './dto/create-trainer.dto';
import { TrainerListQueryDto } from './dto/trainer-list-query.dto';
import { TrainerOptionsQueryDto } from './dto/trainer-options-query.dto';
import { TrainerRequirementsQueryDto } from './dto/trainer-requirements-query.dto';
import { UpdateTrainerDto } from './dto/update-trainer.dto';
import { TrainerAccessPolicy } from './trainer-access.policy';
import { RESTRICTED_TRAINER_DOCUMENT_TYPES, TRAINER_COMMERCIAL_FIELDS } from './trainers.constants';
import { CRM_PERSON } from '../common/sales-crm-person';

const OWNER_SELECT = CRM_PERSON;

type DuplicateField = 'email' | 'phone';
const DUPLICATE_MESSAGE: Record<DuplicateField, string> = {
  email: 'A trainer with this e-mail address already exists (it may be archived: ask an administrator to restore it).',
  phone: 'A trainer with this phone number already exists (it may be archived: ask an administrator to restore it).',
};

/**
 * Trainers (WP-13), ported from the standalone CRM's TrainersService with the approved changes: real filters and
 * paging, `dailyRate` redacted on the server in every payload (D13-3), the stale-edit guard (D13-16), duplicates that
 * name the field (D13-2), scope from the entitlement and the WP-08 mutation rule, and requirement visibility through
 * the read port. Archive, restore and delete are not here: they stay in the Database page.
 */
@Injectable()
export class TrainersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: TrainerAccessPolicy,
    private readonly events: SalesCrmEventsService,
    @Inject(TRAINER_REQUIREMENTS_READER) private readonly requirements: TrainerRequirementsReader,
  ) {}

  // ── reads ──────────────────────────────────────────────────────────────────

  async list(query: TrainerListQueryDto, actor: any) {
    const where = this.searchWhere(query);
    const direction = query.sortDirection;
    const orderBy: Prisma.SalesCrmTrainerOrderByWithRelationInput[] =
      query.sortBy === 'name'
        ? [{ firstName: direction }, { lastName: direction }, { id: 'asc' }]
        : [{ [query.sortBy]: { sort: direction, nulls: 'last' } } as any, { firstName: 'asc' }, { id: 'asc' }];
    const [rows, total, stats] = await Promise.all([
      this.prisma.salesCrmTrainer.findMany({
        where,
        orderBy,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true, firstName: true, lastName: true, email: true, phone: true, status: true, availability: true, location: true,
          technologies: true, experienceYears: true, dailyRate: true, ownerId: true, createdAt: true, updatedAt: true,
          owner: OWNER_SELECT,
        },
      }),
      this.prisma.salesCrmTrainer.count({ where }),
      this.poolStats(),
    ]);
    const ratings = await this.ratingsFor(rows.map((row) => row.id));
    return {
      items: rows.map((row) => ({
        id: row.id,
        firstName: row.firstName,
        lastName: row.lastName,
        email: row.email,
        phone: row.phone,
        status: row.status,
        availability: row.availability,
        location: row.location,
        technologies: row.technologies,
        experienceYears: row.experienceYears,
        dailyRate: this.policy.canSeeRate(actor, row.ownerId) ? this.decimal(row.dailyRate) : null,
        // Whether THIS person may see the rate. `dailyRate: null` with `canViewRate: true` means "not recorded"; with false it means "withheld".
        canViewRate: this.policy.canSeeRate(actor, row.ownerId),
        owner: row.owner,
        averageRating: ratings[row.id]?.average ?? null,
        reviewCount: ratings[row.id]?.count ?? 0,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
      stats,
    };
  }

  /**
   * The trainer pool figures the Trainers page header shows (unarchived trainers; company-wide, as every `trainers.view` read is).
   * Shared with the Sales Analytics Dashboard's Trainers section so the two can never disagree.
   */
  async poolStats(): Promise<{ empanelledTrainers: number; readyAvailable: number; assignedOnRole: number; averageRating: number | null }> {
    const [empanelled, available, assigned, averageRating] = await Promise.all([
      this.prisma.salesCrmTrainer.count({ where: { archivedAt: null, status: 'Active' } }),
      this.prisma.salesCrmTrainer.count({ where: { archivedAt: null, availability: 'AVAILABLE' } }),
      this.prisma.salesCrmTrainer.count({ where: { archivedAt: null, availability: 'ASSIGNED_BUSY' } }),
      this.prisma.salesCrmTrainerFeedback.aggregate({ where: { trainer: { archivedAt: null } }, _avg: { rating: true } }),
    ]);
    return { empanelledTrainers: empanelled, readyAvailable: available, assignedOnRole: assigned, averageRating: averageRating._avg.rating ?? null };
  }

  /** Light list for pickers (the sourcing selection modal): never a rate. */
  async options(query: TrainerOptionsQueryDto) {
    const rows = await this.prisma.salesCrmTrainer.findMany({
      where: this.searchWhere(query),
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
      take: query.limit,
      select: { id: true, firstName: true, lastName: true, technologies: true, availability: true, location: true },
    });
    return rows.map((row) => ({ id: row.id, name: `${row.firstName} ${row.lastName}`.trim(), technologies: row.technologies, availability: row.availability, location: row.location }));
  }

  async detail(id: string, actor: any) {
    const trainer = await this.prisma.salesCrmTrainer.findFirst({
      where: { id, archivedAt: null },
      include: {
        owner: OWNER_SELECT,
        clients: { where: { client: { archivedAt: null } }, orderBy: { empanelledAt: 'desc' }, include: { client: { select: { id: true, companyName: true } } } },
        activities: { orderBy: { occurredAt: 'desc' }, include: { createdBy: OWNER_SELECT } },
        feedback: { orderBy: { createdAt: 'desc' }, include: { createdBy: OWNER_SELECT } },
        documents: { orderBy: [{ category: 'asc' }, { version: 'desc' }], include: { file: { select: { fileName: true, mimeType: true, sizeBytes: true, url: true, storageKind: true } } } },
      },
    });
    if (!trainer) throw new NotFoundException('Trainer not found');
    return this.toDetailView(trainer, actor);
  }

  async listRequirements(id: string, query: TrainerRequirementsQueryDto, actor: any) {
    await this.requireTrainer(id);
    return this.requirements.listForTrainer(id, actor, { page: query.page, pageSize: query.pageSize, search: query.search });
  }

  // ── writes ─────────────────────────────────────────────────────────────────

  async create(dto: CreateTrainerDto, actor: any) {
    const { firstName, lastName } = splitFullName(dto.fullName);
    const email = normalizeEmail(dto.email);
    const phone = normalizeOptionalPhone(dto.phone);
    // The creator becomes the owner (D13-17); the mutation scope is checked against that owner.
    await this.policy.assertCanMutate(actor, actor.id);

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        await this.assertNoDuplicate(tx, { email, phone });
        const trainer = await tx.salesCrmTrainer.create({
          data: {
            firstName,
            lastName,
            email,
            phone: dto.phone,
            normalizedPhone: phone,
            location: dto.location,
            technologies: cleanStringList(dto.technologies),
            trainingTopics: cleanStringList(dto.trainingTopics),
            certifications: cleanStringList(dto.certifications),
            education: dto.education,
            experienceYears: dto.experienceYears,
            trainingExperienceYears: dto.trainingExperienceYears,
            dailyRate: dto.dailyRate,
            availability: (dto.availability ?? 'AVAILABLE') as any,
            deliveryModes: cleanStringList(dto.deliveryModes),
            preferredLocations: cleanStringList(dto.preferredLocations),
            previousClients: cleanStringList(dto.previousClients),
            availableFrom: dto.availableFrom ? new Date(dto.availableFrom) : undefined,
            ownerId: actor.id,
          },
          include: { owner: OWNER_SELECT },
        });
        const envelopes = await this.events.record(tx, {
          eventType: 'trainer.created', aggregateId: trainer.id, actorId: actor.id,
          metadata: { trainerId: trainer.id },
        });
        return { trainer, envelopes };
      });
      this.events.deliverAfterCommit(created.envelopes);
      return this.toBaseView(created.trainer, actor, await this.policy.accessFor(actor, created.trainer.ownerId));
    } catch (error) {
      throw this.mapUniqueViolation(error);
    }
  }

  async update(id: string, dto: UpdateTrainerDto, actor: any) {
    const expected = parseExpectedUpdatedAt(dto.expectedUpdatedAt);
    const existing = await this.requireTrainer(id);
    await this.policy.assertCanMutate(actor, existing.ownerId);

    const changed = (Object.keys(dto) as (keyof UpdateTrainerDto)[]).filter((field) => field !== 'expectedUpdatedAt' && dto[field] !== undefined);
    if (changed.length === 0) throw new BadRequestException('Provide at least one field to change');
    const names = dto.fullName !== undefined ? splitFullName(dto.fullName) : undefined;
    const email = dto.email !== undefined ? normalizeEmail(dto.email) : undefined;
    const phone = dto.phone !== undefined ? normalizeOptionalPhone(dto.phone) : undefined;

    try {
      const outcome = await this.prisma.$transaction(async (tx) => {
        // 1. lock, 2. stale check, 3. checks that read, 4. writes. A stale request writes nothing at all.
        const locked = await this.lockTrainer(tx, id);
        if (!locked || locked.archivedAt) throw new NotFoundException('Trainer not found');
        assertNotStale(expected, locked.updatedAt);
        await this.assertNoDuplicate(tx, { email, phone, trainerId: id });

        await tx.salesCrmTrainer.update({
          where: { id },
          data: {
            ...(names ? { firstName: names.firstName, lastName: names.lastName } : {}),
            ...(email !== undefined ? { email } : {}),
            ...(dto.phone !== undefined ? { phone: dto.phone, normalizedPhone: phone ?? null } : {}),
            ...(dto.location !== undefined ? { location: dto.location } : {}),
            ...(dto.technologies !== undefined ? { technologies: cleanStringList(dto.technologies) } : {}),
            ...(dto.trainingTopics !== undefined ? { trainingTopics: cleanStringList(dto.trainingTopics) } : {}),
            ...(dto.certifications !== undefined ? { certifications: cleanStringList(dto.certifications) } : {}),
            ...(dto.education !== undefined ? { education: dto.education } : {}),
            ...(dto.experienceYears !== undefined ? { experienceYears: dto.experienceYears } : {}),
            ...(dto.trainingExperienceYears !== undefined ? { trainingExperienceYears: dto.trainingExperienceYears } : {}),
            ...(dto.dailyRate !== undefined ? { dailyRate: dto.dailyRate } : {}),
            ...(dto.availability !== undefined ? { availability: dto.availability as any } : {}),
            ...(dto.deliveryModes !== undefined ? { deliveryModes: cleanStringList(dto.deliveryModes) } : {}),
            ...(dto.preferredLocations !== undefined ? { preferredLocations: cleanStringList(dto.preferredLocations) } : {}),
            ...(dto.previousClients !== undefined ? { previousClients: cleanStringList(dto.previousClients) } : {}),
            ...(dto.availableFrom !== undefined ? { availableFrom: new Date(dto.availableFrom) } : {}),
            updatedAt: new Date(),
          },
        });
        const envelopes = await this.events.record(tx, {
          eventType: 'trainer.updated', aggregateId: id, actorId: actor.id,
          metadata: { trainerId: id, changedFields: changed as string[] },
        });
        const trainer = await tx.salesCrmTrainer.findUniqueOrThrow({ where: { id }, include: { owner: OWNER_SELECT } });
        return { trainer, envelopes };
      });
      this.events.deliverAfterCommit(outcome.envelopes);
      return this.toBaseView(outcome.trainer, actor, await this.policy.accessFor(actor, outcome.trainer.ownerId));
    } catch (error) {
      throw this.mapUniqueViolation(error);
    }
  }

  // ── helpers ────────────────────────────────────────────────────────────────

  /** Active trainers matching the search, technology and availability filters (shared by the list and the picker). */
  private searchWhere(query: { search?: string; technology?: string; availability?: string }): Prisma.SalesCrmTrainerWhereInput {
    const words = (query.search ?? '').trim().split(/\s+/).filter(Boolean);
    const technology = query.technology?.trim();
    return {
      archivedAt: null,
      ...(query.availability ? { availability: query.availability as any } : {}),
      ...(technology ? { technologies: { has: technology } } : {}),
      ...(words.length
        ? { AND: words.map((word) => ({ OR: [{ firstName: { contains: word, mode: 'insensitive' as const } }, { lastName: { contains: word, mode: 'insensitive' as const } }, { email: { contains: word, mode: 'insensitive' as const } }, { phone: { contains: word } }] })) }
        : {}),
    };
  }

  private async ratingsFor(trainerIds: string[]): Promise<Record<string, { average: number; count: number }>> {
    if (trainerIds.length === 0) return {};
    const grouped = await this.prisma.salesCrmTrainerFeedback.groupBy({ by: ['trainerId'], where: { trainerId: { in: trainerIds } }, _avg: { rating: true }, _count: { _all: true } });
    return Object.fromEntries(grouped.map((row) => [row.trainerId, { average: Number(row._avg.rating ?? 0), count: row._count._all }]));
  }

  private async requireTrainer(id: string) {
    const trainer = await this.prisma.salesCrmTrainer.findFirst({ where: { id, archivedAt: null }, select: { id: true, ownerId: true } });
    if (!trainer) throw new NotFoundException('Trainer not found');
    return trainer;
  }

  private async lockTrainer(tx: Prisma.TransactionClient, id: string) {
    const rows = await tx.$queryRaw<{ id: string; updatedAt: Date; archivedAt: Date | null }[]>`SELECT id, "updatedAt", "archivedAt" FROM "sales_crm_trainers" WHERE id = ${id} FOR UPDATE`;
    return rows[0] ?? null;
  }

  /** Exact duplicates only (D13-2): archived trainers count too, because the unique keys do. Names the field, never the record. */
  private async assertNoDuplicate(tx: Prisma.TransactionClient, input: { email?: string; phone?: string; trainerId?: string }) {
    const notSelf = input.trainerId ? { NOT: { id: input.trainerId } } : {};
    if (input.email) {
      const clash = await tx.salesCrmTrainer.findFirst({ where: { email: { equals: input.email, mode: 'insensitive' }, ...notSelf }, select: { id: true } });
      if (clash) throw this.duplicate('email');
    }
    if (input.phone) {
      const clash = await tx.salesCrmTrainer.findFirst({ where: { normalizedPhone: input.phone, ...notSelf }, select: { id: true } });
      if (clash) throw this.duplicate('phone');
    }
  }

  private duplicate(field: DuplicateField): ConflictException {
    return new ConflictException({ code: SALES_CRM_ERROR.DUPLICATE_RECORD, field, message: DUPLICATE_MESSAGE[field] });
  }

  /** The database uniques are the race backstop: a lost race surfaces as P2002, mapped to the same named-field 409. */
  private mapUniqueViolation(error: unknown): unknown {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') return error;
    const target = String((error.meta as any)?.target ?? '').toLowerCase();
    if (target.includes('email')) return this.duplicate('email');
    if (target.includes('normalizedphone')) return this.duplicate('phone');
    return new ConflictException({ code: SALES_CRM_ERROR.DUPLICATE_RECORD, field: null, message: 'A trainer with these identifying details already exists.' });
  }

  private decimal(value: Prisma.Decimal | null | undefined): string | null {
    return value === null || value === undefined ? null : value.toString();
  }

  /** The record fields every payload that carries a trainer shares; the rate is redacted by one rule. */
  private toBaseView(trainer: any, actor: any, access?: { canEdit: boolean }) {
    const view = redactFields(
      {
        id: trainer.id,
        firstName: trainer.firstName,
        lastName: trainer.lastName,
        email: trainer.email,
        phone: trainer.phone,
        status: trainer.status,
        trainerCode: trainer.trainerCode,
        availability: trainer.availability,
        location: trainer.location,
        technologies: trainer.technologies,
        trainingTopics: trainer.trainingTopics,
        certifications: trainer.certifications,
        education: trainer.education,
        experienceYears: trainer.experienceYears,
        trainingExperienceYears: trainer.trainingExperienceYears,
        dailyRate: this.decimal(trainer.dailyRate),
        canViewRate: this.policy.canSeeRate(actor, trainer.ownerId),
        deliveryModes: trainer.deliveryModes,
        preferredLocations: trainer.preferredLocations,
        availableFrom: trainer.availableFrom,
        previousClients: trainer.previousClients,
        owner: trainer.owner ?? null,
        ownerId: trainer.ownerId ?? null,
        createdAt: trainer.createdAt,
        updatedAt: trainer.updatedAt,
      },
      TRAINER_COMMERCIAL_FIELDS,
      this.policy.canSeeRate(actor, trainer.ownerId),
    );
    return access ? { ...view, access } : view;
  }

  private async toDetailView(trainer: any, actor: any) {
    const restricted = this.policy.canSeeRestrictedDocuments(actor, trainer.ownerId);
    const documents = trainer.documents.filter((document: any) => restricted || !(RESTRICTED_TRAINER_DOCUMENT_TYPES as readonly string[]).includes(document.category));
    const ratings = trainer.feedback.map((row: any) => row.rating as number);
    return {
      ...this.toBaseView(trainer, actor, await this.policy.accessFor(actor, trainer.ownerId)),
      averageRating: ratings.length ? ratings.reduce((sum: number, rating: number) => sum + rating, 0) / ratings.length : null,
      clients: trainer.clients.map((mapping: any) => ({ id: mapping.id, status: mapping.status, empanelledAt: mapping.empanelledAt, client: mapping.client })),
      activities: trainer.activities.map((activity: any) => ({ id: activity.id, activityType: activity.activityType, comment: activity.comment, occurredAt: activity.occurredAt, createdBy: activity.createdBy ?? null })),
      // The requirement is named by id only: whether this caller may see it is the requirement policy's call (WP-12).
      feedback: trainer.feedback.map((row: any) => ({ id: row.id, rating: row.rating, comment: row.comment, requirementId: row.requirementId, createdAt: row.createdAt, createdBy: row.createdBy ?? null })),
      documents: documents.map((document: any) => ({
        id: document.id,
        category: document.category,
        status: document.status,
        version: document.version,
        createdAt: document.createdAt,
        fileName: document.file.fileName,
        mimeType: document.file.mimeType,
        sizeBytes: Number(document.file.sizeBytes),
        url: document.file.url ?? null,
      })),
      stats: { feedbackCount: ratings.length, clientCount: trainer.clients.length, activityCount: trainer.activities.length, documentCount: documents.length },
    };
  }
}
