import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { cleanStringList, normalizeCompanyName, normalizeEmail, normalizeOptionalPhone, splitFullName } from '../common/sales-crm-normalization';
import { assertNotStale, parseExpectedUpdatedAt, redactFields } from '../common/sales-crm-record-access';
import { CLIENT_REQUIREMENTS_READER, ClientRequirementsReader } from '../common/sales-crm-requirement-read.port';
import { isFollowupOverdue } from '../followups/followup-logic';
import { ClientAccessPolicy } from './client-access.policy';
import { CLIENT_COMMERCIAL_FIELDS } from './clients.constants';
import { ClientListQueryDto } from './dto/client-list-query.dto';
import { ClientOptionsQueryDto } from './dto/client-options-query.dto';
import { ClientRequirementsQueryDto } from './dto/client-requirements-query.dto';
import { CreateClientDto } from './dto/create-client.dto';
import { UpdateClientDto } from './dto/update-client.dto';

const OWNER_SELECT = { select: { id: true, name: true } } as const;
const CONTACT_ORDER = [{ isPrimary: 'desc' }, { createdAt: 'asc' }] as const;

type DuplicateField = 'companyName' | 'pocEmail' | 'pocPhone' | 'gst';
const DUPLICATE_MESSAGE: Record<DuplicateField, string> = {
  companyName: 'A client with this company name already exists (it may be archived: ask an administrator to restore it).',
  pocEmail: 'A contact with this e-mail address already exists.',
  pocPhone: 'A contact with this phone number already exists.',
  gst: 'A client with this GST number already exists.',
};

/**
 * Clients (WP-13), ported from the standalone CRM's ClientsService with the approved changes: real paging and
 * filters, server-side commercial-field redaction (D13-3), the stale-edit guard (D13-16), duplicates that name the
 * field (D13-1), scope from the entitlement and the WP-08 mutation rule, and requirement visibility through the
 * read port. Archive and delete are not here: archive and restore stay in the Database page.
 */
@Injectable()
export class ClientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: ClientAccessPolicy,
    private readonly events: SalesCrmEventsService,
    @Inject(CLIENT_REQUIREMENTS_READER) private readonly requirements: ClientRequirementsReader,
  ) {}

  // ── reads ──────────────────────────────────────────────────────────────────

  async list(query: ClientListQueryDto, actor: any) {
    const term = query.search?.trim();
    const where: Prisma.SalesCrmClientWhereInput = {
      archivedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.classification ? { classification: query.classification } : {}),
      ...(query.ownerId ? { ownerId: query.ownerId } : {}),
      ...(term
        ? {
            OR: [
              { companyName: { contains: term, mode: 'insensitive' } },
              { industry: { contains: term, mode: 'insensitive' } },
              { contacts: { some: { archivedAt: null, OR: [{ firstName: { contains: term, mode: 'insensitive' } }, { lastName: { contains: term, mode: 'insensitive' } }, { email: { contains: term, mode: 'insensitive' } }] } } },
            ],
          }
        : {}),
    };
    const orderBy: Prisma.SalesCrmClientOrderByWithRelationInput[] =
      query.sortBy === 'companyName'
        ? [{ companyName: query.sortDirection }, { id: 'asc' }]
        : [{ [query.sortBy]: { sort: query.sortDirection, nulls: 'last' } } as any, { companyName: 'asc' }, { id: 'asc' }];
    const [rows, total, totalClients, empanelledClients, summary] = await Promise.all([
      this.prisma.salesCrmClient.findMany({
        where,
        orderBy,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true, companyName: true, industry: true, classification: true, status: true, operatingLocations: true, city: true,
          empanelledAt: true, ownerId: true, createdAt: true, updatedAt: true,
          owner: OWNER_SELECT,
          contacts: { where: { archivedAt: null }, orderBy: [...CONTACT_ORDER], take: 1, select: { id: true, firstName: true, lastName: true, email: true, phone: true, designation: true } },
          _count: { select: { trainers: true } },
        },
      }),
      this.prisma.salesCrmClient.count({ where }),
      this.prisma.salesCrmClient.count({ where: { archivedAt: null } }),
      this.prisma.salesCrmClient.count({ where: { archivedAt: null, empanelledAt: { not: null } } }),
      this.requirements.summary(actor),
    ]);
    const counts = await this.requirements.countsForClients(actor, rows.map((row) => row.id));
    return {
      items: rows.map((row) => ({
        id: row.id,
        companyName: row.companyName,
        industry: row.industry,
        classification: row.classification,
        status: row.status,
        operatingLocations: row.operatingLocations,
        city: row.city,
        empanelledAt: row.empanelledAt,
        owner: row.owner,
        primaryContact: row.contacts[0] ?? null,
        requirementCount: counts[row.id] ?? 0,
        trainerCount: row._count.trainers,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
      stats: { totalClients, empanelledClients, repeatClients: summary.repeatClients, totalRequirements: summary.totalRequirements },
    };
  }

  /** Light list for pickers: active clients and their primary contact, no commercial or owner data. */
  async options(query: ClientOptionsQueryDto) {
    const term = query.search?.trim();
    const rows = await this.prisma.salesCrmClient.findMany({
      where: { archivedAt: null, ...(term ? { companyName: { contains: term, mode: 'insensitive' } } : {}) },
      orderBy: [{ companyName: 'asc' }, { id: 'asc' }],
      take: query.limit,
      select: { id: true, companyName: true, status: true, contacts: { where: { archivedAt: null }, orderBy: [...CONTACT_ORDER], take: 1, select: { id: true, firstName: true, lastName: true } } },
    });
    return rows.map((row) => {
      const contact = row.contacts[0];
      return { id: row.id, companyName: row.companyName, status: row.status, primaryContact: contact ? { id: contact.id, name: `${contact.firstName} ${contact.lastName}`.trim() } : null };
    });
  }

  async detail(id: string, actor: any) {
    const client = await this.prisma.salesCrmClient.findFirst({
      where: { id, archivedAt: null },
      include: {
        owner: OWNER_SELECT,
        contacts: { where: { archivedAt: null }, orderBy: [...CONTACT_ORDER] },
        trainers: {
          where: { trainer: { archivedAt: null } },
          orderBy: { empanelledAt: 'desc' },
          include: { trainer: { select: { id: true, firstName: true, lastName: true, technologies: true, availability: true, dailyRate: true, ownerId: true } } },
        },
        activities: { orderBy: { occurredAt: 'desc' }, include: { createdBy: OWNER_SELECT } },
        followups: { orderBy: { dueAt: 'desc' }, include: { createdBy: OWNER_SELECT } },
        notes: {
          where: this.policy.isAdmin(actor) ? undefined : { OR: [{ visibility: 'ALL_AUTHORIZED_USERS' }, { createdById: actor?.id ?? '__none__' }] },
          orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
          include: { createdBy: OWNER_SELECT },
        },
      },
    });
    if (!client) throw new NotFoundException('Client not found');
    return this.toDetailView(client, actor);
  }

  async contacts(id: string) {
    await this.requireClient(id);
    const rows = await this.prisma.salesCrmContact.findMany({
      where: { clientId: id, archivedAt: null },
      orderBy: [...CONTACT_ORDER],
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, designation: true, department: true, contactType: true, isPrimary: true, isDecisionMaker: true },
    });
    return rows;
  }

  async listRequirements(id: string, query: ClientRequirementsQueryDto, actor: any) {
    await this.requireClient(id);
    return this.requirements.listForClient(id, actor, { page: query.page, pageSize: query.pageSize, search: query.search });
  }

  // ── writes ─────────────────────────────────────────────────────────────────

  async create(dto: CreateClientDto, actor: any) {
    const key = normalizeCompanyName(dto.companyName);
    if (!key) throw new BadRequestException('Company name is invalid');
    const { firstName, lastName } = splitFullName(dto.pocFullName);
    const email = normalizeEmail(dto.pocEmail);
    const phone = normalizeOptionalPhone(dto.pocPhone);
    // The creator becomes the owner (D13-17); the mutation scope is checked against that owner.
    await this.policy.assertCanMutate(actor, actor.id);

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        await this.assertNoDuplicate(tx, { companyKey: key, email, phone });
        const locations = cleanStringList(dto.operatingLocations);
        const client = await tx.salesCrmClient.create({
          data: {
            companyName: dto.companyName.trim(),
            normalizedCompanyName: key,
            industry: dto.industry,
            classification: dto.classification,
            status: dto.status,
            paymentTerms: dto.paymentTerms,
            website: dto.website,
            operatingLocations: locations,
            city: locations[0],
            empanelledAt: dto.empanelledAt ? new Date(dto.empanelledAt) : undefined,
            logisticsValue: dto.logisticsValue,
            ownerId: actor.id,
            contacts: { create: { firstName, lastName, email, phone: dto.pocPhone, normalizedPhone: phone, designation: dto.pocDesignation, isPrimary: true, isDecisionMaker: true } },
          },
          include: { owner: OWNER_SELECT, contacts: { where: { archivedAt: null }, orderBy: [...CONTACT_ORDER] } },
        });
        const envelopes = await this.events.record(tx, {
          eventType: 'client.created', aggregateId: client.id, actorId: actor.id,
          title: 'Client created', message: `Client ${client.companyName} was created`,
          metadata: { clientId: client.id },
        });
        return { client, envelopes };
      });
      this.events.deliverAfterCommit(created.envelopes);
      return this.toBaseView(created.client, actor, await this.policy.accessFor(actor, created.client.ownerId));
    } catch (error) {
      throw this.mapUniqueViolation(error);
    }
  }

  async update(id: string, dto: UpdateClientDto, actor: any) {
    const expected = parseExpectedUpdatedAt(dto.expectedUpdatedAt);
    const existing = await this.requireClient(id);
    await this.policy.assertCanMutate(actor, existing.ownerId);

    const changed = (Object.keys(dto) as (keyof UpdateClientDto)[]).filter((field) => field !== 'expectedUpdatedAt' && dto[field] !== undefined);
    if (changed.length === 0) throw new BadRequestException('Provide at least one field to change');
    const companyKey = dto.companyName !== undefined ? normalizeCompanyName(dto.companyName) : undefined;
    if (dto.companyName !== undefined && !companyKey) throw new BadRequestException('Company name is invalid');
    const contactTouched = ['pocFullName', 'pocDesignation', 'pocEmail', 'pocPhone'].some((field) => (dto as any)[field] !== undefined);
    const email = dto.pocEmail !== undefined ? normalizeEmail(dto.pocEmail) : undefined;
    const phone = dto.pocPhone !== undefined ? normalizeOptionalPhone(dto.pocPhone) : undefined;

    try {
      const outcome = await this.prisma.$transaction(async (tx) => {
        // 1. lock, 2. stale check, 3. checks that read, 4. writes. A stale request writes nothing at all.
        const locked = await this.lockClient(tx, id);
        if (!locked || locked.archivedAt) throw new NotFoundException('Client not found');
        assertNotStale(expected, locked.updatedAt);

        const primary = contactTouched
          ? await tx.salesCrmContact.findFirst({ where: { clientId: id, archivedAt: null }, orderBy: [...CONTACT_ORDER], select: { id: true, firstName: true, lastName: true } })
          : null;
        if (contactTouched && !primary && (dto.pocFullName === undefined || dto.pocEmail === undefined)) {
          throw new BadRequestException('A primary contact needs a name and an e-mail address');
        }
        await this.assertNoDuplicate(tx, { companyKey, email, phone, clientId: id, contactId: primary?.id });

        const locations = dto.operatingLocations !== undefined ? cleanStringList(dto.operatingLocations) : undefined;
        await tx.salesCrmClient.update({
          where: { id },
          data: {
            ...(dto.companyName !== undefined ? { companyName: dto.companyName.trim(), normalizedCompanyName: companyKey } : {}),
            ...(dto.industry !== undefined ? { industry: dto.industry } : {}),
            ...(dto.classification !== undefined ? { classification: dto.classification } : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {}),
            ...(dto.paymentTerms !== undefined ? { paymentTerms: dto.paymentTerms } : {}),
            ...(dto.website !== undefined ? { website: dto.website } : {}),
            ...(locations !== undefined ? { operatingLocations: locations, city: locations[0] ?? null } : {}),
            ...(dto.empanelledAt !== undefined ? { empanelledAt: new Date(dto.empanelledAt) } : {}),
            ...(dto.logisticsValue !== undefined ? { logisticsValue: dto.logisticsValue } : {}),
            // Always touched, also when only the primary contact (another table) changed, so other editors become stale.
            updatedAt: new Date(),
          },
        });
        if (contactTouched) {
          const name = dto.pocFullName !== undefined ? splitFullName(dto.pocFullName) : { firstName: primary?.firstName ?? '', lastName: primary?.lastName ?? '' };
          const contactData = {
            firstName: name.firstName,
            lastName: name.lastName,
            ...(dto.pocDesignation !== undefined ? { designation: dto.pocDesignation } : {}),
            ...(email !== undefined ? { email } : {}),
            ...(dto.pocPhone !== undefined ? { phone: dto.pocPhone, normalizedPhone: phone ?? null } : {}),
          };
          if (primary) await tx.salesCrmContact.update({ where: { id: primary.id }, data: contactData });
          else await tx.salesCrmContact.create({ data: { ...contactData, clientId: id, isPrimary: true, isDecisionMaker: true } });
        }
        const envelopes = await this.events.record(tx, {
          eventType: 'client.updated', aggregateId: id, actorId: actor.id,
          title: 'Client updated', message: 'A client was updated',
          metadata: { clientId: id, changedFields: changed as string[] },
        });
        const client = await tx.salesCrmClient.findUniqueOrThrow({ where: { id }, include: { owner: OWNER_SELECT, contacts: { where: { archivedAt: null }, orderBy: [...CONTACT_ORDER] } } });
        return { client, envelopes };
      });
      this.events.deliverAfterCommit(outcome.envelopes);
      return this.toBaseView(outcome.client, actor, await this.policy.accessFor(actor, outcome.client.ownerId));
    } catch (error) {
      throw this.mapUniqueViolation(error);
    }
  }

  // ── helpers ────────────────────────────────────────────────────────────────

  private async requireClient(id: string) {
    const client = await this.prisma.salesCrmClient.findFirst({ where: { id, archivedAt: null }, select: { id: true, ownerId: true } });
    if (!client) throw new NotFoundException('Client not found');
    return client;
  }

  private async lockClient(tx: Prisma.TransactionClient, id: string) {
    const rows = await tx.$queryRaw<{ id: string; updatedAt: Date; archivedAt: Date | null }[]>`SELECT id, "updatedAt", "archivedAt" FROM "sales_crm_clients" WHERE id = ${id} FOR UPDATE`;
    return rows[0] ?? null;
  }

  /** Exact duplicates only (D13-1): archived records count too, because the unique keys do. Names the field, never the record. */
  private async assertNoDuplicate(tx: Prisma.TransactionClient, input: { companyKey?: string; email?: string; phone?: string; clientId?: string; contactId?: string }) {
    if (input.companyKey) {
      const clash = await tx.salesCrmClient.findFirst({ where: { normalizedCompanyName: input.companyKey, ...(input.clientId ? { NOT: { id: input.clientId } } : {}) }, select: { id: true } });
      if (clash) throw this.duplicate('companyName');
    }
    if (input.email) {
      const clash = await tx.salesCrmContact.findFirst({ where: { email: { equals: input.email, mode: 'insensitive' }, ...(input.contactId ? { NOT: { id: input.contactId } } : {}) }, select: { id: true } });
      if (clash) throw this.duplicate('pocEmail');
    }
    if (input.phone) {
      const clash = await tx.salesCrmContact.findFirst({ where: { normalizedPhone: input.phone, ...(input.contactId ? { NOT: { id: input.contactId } } : {}) }, select: { id: true } });
      if (clash) throw this.duplicate('pocPhone');
    }
  }

  private duplicate(field: DuplicateField): ConflictException {
    return new ConflictException({ code: SALES_CRM_ERROR.DUPLICATE_RECORD, field, message: DUPLICATE_MESSAGE[field] });
  }

  /** The database uniques are the race backstop: a lost race surfaces as P2002, mapped to the same named-field 409. */
  private mapUniqueViolation(error: unknown): unknown {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') return error;
    const target = String((error.meta as any)?.target ?? '').toLowerCase();
    if (target.includes('normalizedcompanyname')) return this.duplicate('companyName');
    if (target.includes('email')) return this.duplicate('pocEmail');
    if (target.includes('normalizedphone')) return this.duplicate('pocPhone');
    if (target.includes('gst')) return this.duplicate('gst');
    return new ConflictException({ code: SALES_CRM_ERROR.DUPLICATE_RECORD, field: null, message: 'A client or contact with these identifying details already exists.' });
  }

  private decimal(value: Prisma.Decimal | null | undefined): string | null {
    return value === null || value === undefined ? null : value.toString();
  }

  /** The record fields every payload that carries a client shares; commercial values redacted by one rule. */
  private toBaseView(client: any, actor: any, access?: { canEdit: boolean }) {
    const view = redactFields(
      {
        id: client.id,
        companyName: client.companyName,
        industry: client.industry,
        classification: client.classification,
        status: client.status,
        paymentTerms: client.paymentTerms ?? null,
        website: client.website,
        operatingLocations: client.operatingLocations,
        city: client.city,
        country: client.country,
        gst: client.gst,
        clientCode: client.clientCode,
        empanelledAt: client.empanelledAt,
        logisticsValue: this.decimal(client.logisticsValue),
        owner: client.owner ?? null,
        ownerId: client.ownerId ?? null,
        contacts: client.contacts ?? [],
        createdAt: client.createdAt,
        updatedAt: client.updatedAt,
      },
      CLIENT_COMMERCIAL_FIELDS,
      this.policy.canSeeCommercial(actor, client.ownerId),
    );
    return access ? { ...view, access } : view;
  }

  private async toDetailView(client: any, actor: any) {
    const now = new Date();
    const base = this.toBaseView(client, actor, await this.policy.accessFor(actor, client.ownerId));
    return {
      ...base,
      trainers: client.trainers.map((mapping: any) => ({
        id: mapping.id,
        status: mapping.status,
        empanelledAt: mapping.empanelledAt,
        trainer: {
          id: mapping.trainer.id,
          firstName: mapping.trainer.firstName,
          lastName: mapping.trainer.lastName,
          technologies: mapping.trainer.technologies,
          availability: mapping.trainer.availability,
          // A trainer's rate follows the trainer rule even inside a client payload (D13-3).
          dailyRate: this.policy.canSeeTrainerRate(actor, mapping.trainer.ownerId) ? this.decimal(mapping.trainer.dailyRate) : null,
        },
      })),
      activities: client.activities.map((activity: any) => ({ id: activity.id, activityType: activity.activityType, comment: activity.comment, occurredAt: activity.occurredAt, createdBy: activity.createdBy ?? null })),
      followups: client.followups.map((followup: any) => ({
        id: followup.id, type: followup.type, nextAction: followup.nextAction, comment: followup.comment, dueAt: followup.dueAt,
        status: followup.status, completedAt: followup.completedAt, createdBy: followup.createdBy ?? null,
        isOverdue: isFollowupOverdue({ status: followup.status, dueAt: followup.dueAt }, now),
      })),
      notes: client.notes
        .filter((note: any) => this.policy.canSeeNote(actor, note))
        .map((note: any) => ({ id: note.id, body: note.body, category: note.category, isPinned: note.isPinned, visibility: note.visibility, createdAt: note.createdAt, createdBy: note.createdBy ?? null })),
    };
  }
}
