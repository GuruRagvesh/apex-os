import { BadRequestException, ConflictException, ForbiddenException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { SalesAccessService } from '../../../common/services/sales-access.service';
import { AccessPolicyService } from '../../../common/services/access-policy.service';
import { EventLoggerService, OperationalAction } from '../../../common/services/event-logger.service';
import { SalesCrmEventsService } from './common/sales-crm-events.service';
import { SalesCrmDeliveryEnvelope } from './common/sales-crm-common.types';
import { SalesCrmIdempotencyService } from './common/sales-crm-idempotency.service';
import { SALES_CRM_ERROR } from './common/sales-crm-errors';
import { CheckLeadIdentityDto } from './leads/dto/check-lead-identity.dto';
import { CreateLeadDto } from './leads/dto/create-lead.dto';
import { LeadListQueryDto } from './leads/dto/lead-list-query.dto';
import { UpdateLeadDto } from './leads/dto/update-lead.dto';
import { LeadAccessPolicy } from './leads/lead-access.policy';
import { leadAccessInclude, leadDetailInclude, leadListInclude, leadListSelect } from './leads/lead-includes';
import { LeadOwnerEligibilityService } from './leads/lead-owner-eligibility.service';
import { LeadOwnershipRecorder } from './leads/lead-ownership.recorder';
import { CreateLeadRequirementDto } from './requirements/dto/requirement.dto';
import { DealsService } from './deals/deals.service';
import { CreateDealDto } from './deals/dto/deal.dto';
import { RequirementCreationService } from './requirements/requirement-creation.service';
import { RequirementPostCommitService } from './sourcing/requirement-post-commit.service';
import { leadEntryType, linkedinKey, normalizeIdentityText, normalizePhone, phoneIdentity, phoneRows, samePhoneForms, validateLeadIdentity } from './leads/lead-identity';
import { toLeadDetailView, toLeadView } from './leads/lead-response.mapper';
import { CRM_PERSON, crmDisplayName } from './common/sales-crm-person';
import { ArchivedLeadsQueryDto } from './leads/dto/archived-leads-query.dto';
import { LEAD_KPI_CONDITIONS, LEAD_KPI_FILTERS, LeadKpiCounts } from './leads/lead-kpis';

/** Scalar columns copied from a create or update body (trimmed; blank optional values become null). */
const OPTIONAL_TEXT_FIELDS = [
  'designation', 'location', 'linkedin', 'website', 'leadSource', 'headquarters', 'department', 'companySize', 'industry',
  'serviceInterest', 'groupOwner', 'initialNotes', 'gender', 'customerSegment', 'partnerName', 'qualificationResult', 'branch', 'incomeRange',
] as const;
const REQUIRED_TEXT_FIELDS = ['company', 'poc', 'email'] as const;
const DUPLICATE_MESSAGE = 'This lead already exists. Please add a distinct lead.';

/** Owner 2026-12-19: a lead is unique by phone and e-mail, and by its LinkedIn URL. */
const CONTACT_DUPLICATE_MESSAGE = {
  email: 'A lead with this email already exists.',
  linkedin: 'A lead with this LinkedIn URL already exists.',
} as const;
type ContactField = keyof typeof CONTACT_DUPLICATE_MESSAGE;
class DuplicateContactException extends ConflictException {
  constructor(field: ContactField) { super(CONTACT_DUPLICATE_MESSAGE[field]); }
}

export interface DuplicateWarning { type: 'EMAIL' | 'COMPANY_CONTACT'; count: number }

@Injectable()
export class LeadsService {
  constructor(
    private prisma: PrismaService,
    private access: SalesAccessService,
    private accessPolicy: AccessPolicyService,
    private eventLogger: EventLoggerService,
    private policy: LeadAccessPolicy,
    private events: SalesCrmEventsService,
    private recorder: LeadOwnershipRecorder,
    private ownerEligibility: LeadOwnerEligibilityService,
    private idempotency: SalesCrmIdempotencyService,
    // Optional so the positional constructor used by older unit tests still builds; the module always provides both.
    private creation?: RequirementCreationService,
    private requirementPostCommit?: RequirementPostCommitService,
    private deals?: DealsService,
  ) {}

  // ── Reads ──────────────────────────────────────────────────────────────────

  /**
   * Without `page` / `pageSize` the legacy array is returned (D09-1) so the
   * existing client keeps working; with either, the paged envelope.
   */
  async findAll(query: LeadListQueryDto, user: any) {
    // Shared directory: every active lead for a leads.view holder. Rows outside the viewer's operational scope are redacted and read-only.
    const baseWhere = await this.access.buildLeadReadWhereForUser(query ?? {}, user);
    const where = query?.kpi ? { AND: [baseWhere, LEAD_KPI_FILTERS[query.kpi] as any] } : baseWhere;
    const include = leadListInclude(user);
    const paged = query?.page !== undefined || query?.pageSize !== undefined;
    if (!paged) {
      const rows = await this.prisma.lead.findMany({ where, include, orderBy: { createdAt: 'desc' } });
      return this.viewRows(rows, user);
    }
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const direction = query.sortDirection ?? 'desc';
    const sortBy = query.sortBy ?? 'lastActivityDate';
    const column = sortBy === 'createdAt' || sortBy === 'createdDate' ? 'createdAt' : sortBy === 'leadScore' || sortBy === 'score' ? 'score' : 'lastActivityDate';
    const orderBy: any[] = [column === 'createdAt' ? { createdAt: direction } : { [column]: { sort: direction, nulls: 'last' } }];
    if (column !== 'createdAt') orderBy.push({ createdAt: 'desc' });
    orderBy.push({ id: 'desc' });
    const [rows, total, stats] = await Promise.all([
      this.prisma.lead.findMany({ where, select: leadListSelect(user), orderBy, skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.lead.count({ where }),
      this.kpiCounts(where),
    ]);
    // `stats` totals the whole filtered result (every page), never only the rows of this page.
    return { items: await this.viewRows(rows, user), total, page, pageSize, stats };
  }

  /**
   * The Leads-page KPI cards for the same filters and the same authorization scope as the table (`findAll`): one `where`,
   * built once by `buildLeadReadWhereForUser`, so a filter can never reach rows or counts outside the caller's scope.
   */
  async summary(query: LeadListQueryDto, user: any): Promise<LeadKpiCounts> {
    const where = await this.access.buildLeadReadWhereForUser(query ?? {}, user);
    return this.kpiCounts(where);
  }

  private async kpiCounts(where: any): Promise<LeadKpiCounts> {
    const and = (extra: any) => ({ AND: [where, extra] });
    const [totalLeads, activeLeads, pendingFollowups, qualifiedLeads] = await Promise.all([
      this.prisma.lead.count({ where }),
      this.prisma.lead.count({ where: and(LEAD_KPI_CONDITIONS.activeLeads) }),
      this.prisma.lead.count({ where: and(LEAD_KPI_CONDITIONS.pendingFollowups) }),
      this.prisma.lead.count({ where: and(LEAD_KPI_CONDITIONS.qualifiedLeads) }),
    ]);
    return { totalLeads, activeLeads, pendingFollowups, qualifiedLeads };
  }

  private async viewRows(rows: any[], user: any) {
    const flags = await this.access.leadScopeFlags(rows.map((r) => r.id), user);
    return rows.map((lead: any) => toLeadView(lead, user, this.policy, {}, { inRecordScope: flags.record.has(lead.id), inWriteScope: flags.write.has(lead.id) }));
  }

  /**
   * The read-only Archived Leads list. Administrators only (the same rule that allows archiving: leads.delete); the caller's
   * record scope still applies. Only the fields the table shows leave the server: no internal lifecycle, idempotency or audit
   * ids, no contact details and no children. There is deliberately no restore and no way to open an archived lead for editing.
   */
  async listArchived(query: ArchivedLeadsQueryDto, user: any) {
    await this.access.assertCanDeleteLead(user);
    const where = await this.access.buildLeadWhereForUser({ search: query?.search?.trim() || undefined }, user, { includeGrants: false, archived: true });
    const page = query?.page ?? 1;
    const pageSize = query?.pageSize ?? 25;
    const [rows, total] = await Promise.all([
      this.prisma.lead.findMany({
        where,
        select: { id: true, company: true, poc: true, leadStage: true, deletedAt: true, owner: { select: CRM_PERSON.select } },
        orderBy: [{ deletedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.lead.count({ where }),
    ]);
    const items = rows.map((lead: any) => ({
      id: lead.id,
      company: lead.company,
      poc: lead.poc,
      formerOwner: crmDisplayName(lead.owner),
      leadStage: lead.leadStage,
      archivedAt: lead.deletedAt,
      status: 'Archived' as const,
    }));
    return { items, total, page, pageSize };
  }

  async findOne(id: string, user: any) {
    // Shared directory detail (read only); child resources and every write keep their own scoped checks.
    const lead = await this.access.findDirectoryLead(id, user, leadDetailInclude(user));
    const flags = await this.access.leadScopeFlags([id], user);
    return toLeadDetailView(lead, user, this.policy, new Date(), { inRecordScope: flags.record.has(id), inWriteScope: flags.write.has(id) });
  }

  async checkIdentity(dto: CheckLeadIdentityDto, user?: any) {
    if (!dto.phone && !dto.email && !dto.linkedin) throw new BadRequestException('A phone number, e-mail or LinkedIn URL is required');
    const ids = dto.phone ? await this.matchingPhoneLeadIds(phoneRows(dto.phone).map(r => r.normalizedPhone)) : [];
    if (dto.email || dto.linkedin) ids.push(...(await this.contactMatches(this.prisma, dto)).map((match) => match.id));
    const matches: Array<{ leadId: string; leadName: string; ownerName: string; stage: string }> = [];
    if (ids.length && user?.salesCrmEntitlement?.actions?.includes('leads.view')) {
      const scope = await this.access.buildLeadWhereForUser({}, user);
      // Archived phones remain reserved under the existing submission policy, but archived/restricted details stay hidden.
      const visible = await this.prisma.lead.findMany({
        where: { AND: [scope, { id: { in: ids }, deletedAt: null }] },
        select: { id: true, company: true, leadStage: true, owner: CRM_PERSON },
        orderBy: { id: 'asc' },
      });
      for (const row of visible) matches.push({ leadId: row.id, leadName: row.company?.trim() || 'Name not recorded',
        ownerName: crmDisplayName(row.owner) || 'Owner not recorded', stage: row.leadStage?.trim() || 'Stage not recorded' });
    }
    return { duplicate: ids.length > 0, matches };
  }

  // ── Create / update / archive ──────────────────────────────────────────────

  /**
   * `idempotencyKey` (the X-Idempotency-Key header) makes a retried create return the first result
   * instead of a second lead. The key is claimed inside the create transaction, so a transaction that
   * fails or rolls back leaves it unclaimed and the client may retry with the same key.
   */
  async create(dto: CreateLeadDto, user: any, idempotencyKey?: string, options: { suppressEvents?: boolean } = {}) {
    const rawKey = this.parseCreateKey(idempotencyKey);
    const key = rawKey ? `lead-create:${user.id}:${rawKey}` : undefined;
    const payload = { actorId: user.id, dto };
    if (key) {
      const replayed = await this.replayCreate(key, rawKey as string, payload, user);
      if (replayed) return replayed;
    }
    validateLeadIdentity(dto);
    if (dto.companyId) await this.assertActiveClient(dto.companyId);

    let ownerId = user.id;
    if (dto.ownerId && dto.ownerId !== user.id) {
      if (!this.accessPolicy.isAdmin(user)) throw new BadRequestException('Only admins can assign a lead to another owner at creation');
      ownerId = dto.ownerId;
    }
    const owner = await this.resolveActiveUser(ownerId, 'Owner', ownerId !== user.id);

    const rows = phoneRows(dto.phone, dto.alternatePhone);
    if (await this.phoneExists(rows.map((r) => r.normalizedPhone), [dto.phone, dto.alternatePhone])) {
      // A retry that lost a race with its own first request finds that lead's phone: that is a replay, not a duplicate.
      const replayed = key ? await this.replayCreate(key, rawKey as string, payload, user) : null;
      if (replayed) return replayed;
      await this.recordRejectedDuplicate(user);
      throw new ConflictException(DUPLICATE_MESSAGE);
    }

    const now = new Date();
    const leadStage = dto.leadStage || 'Created';
    let created: any;
    let warnings: DuplicateWarning[] = [];
    let envelopes: SalesCrmDeliveryEnvelope[] = [];
    try {
      const outcome = await this.prisma.$transaction(async (tx) => {
        if (key && (await this.idempotency.claim('lead-create', key, payload, tx)).replay) return null;
        await this.assertContactUnique(tx, dto);
        const lead = await tx.lead.create({
          data: {
            ...this.scalarData(dto),
            company: dto.company?.trim() ?? '',
            poc: dto.poc?.trim() ?? '',
            email: dto.email?.trim().toLowerCase() ?? '',
            phone: dto.phone?.trim() || null,
            alternatePhone: dto.alternatePhone?.trim() || null,
            leadStage,
            priority: dto.priority || 'Medium',
            entryType: leadEntryType(dto),
            leadSource: dto.leadSource?.trim() || (leadEntryType(dto) === 'LINKEDIN' ? 'LinkedIn Lead' : null),
            technologies: dto.technologies ?? [],
            tags: dto.tags ?? Prisma.DbNull,
            tagsNext: dto.tags ?? [],
            ownerId: owner.id,
            createdById: user.id,
            departmentId: owner.departmentId,
            lastActivityDate: now,
            activities: { create: { activityType: 'Created', comment: dto.initialNotes?.trim() || 'Lead created', stage: leadStage, newStage: leadStage, createdById: user.id, occurredAt: now, ...(rawKey ? { stageDetails: { idempotencyKey: rawKey } } : {}) } },
          },
        });
        if (rows.length) await tx.salesCrmLeadPhone.createMany({ data: rows.map((row) => ({ ...row, leadId: lead.id })) });
        if (dto.initialNotes?.trim()) await tx.salesCrmLeadNote.create({ data: { leadId: lead.id, body: dto.initialNotes.trim(), createdById: user.id } });
        const duplicateWarnings = await this.recordDuplicateCandidates(tx, lead);
        if (rawKey && duplicateWarnings.length) {
          await tx.leadActivity.updateMany({ where: { leadId: lead.id, activityType: 'Created' }, data: { stageDetails: { idempotencyKey: rawKey, duplicateWarnings } as any } });
        }
        const evt = options.suppressEvents ? [] : await this.events.record(tx, {
          eventType: 'lead.created', aggregateId: lead.id, actorId: user.id, leadId: lead.id,
        });
        return { created: lead, warnings: duplicateWarnings, envelopes: evt };
      });
      if (!outcome) {
        // Another request holding the same key committed first (its claim was visible to this transaction).
        const replayed = await this.replayCreate(key as string, rawKey as string, payload, user);
        if (replayed) return replayed;
        throw new ConflictException('Idempotent lead creation result is unavailable');
      }
      ({ created, warnings, envelopes } = outcome);
    } catch (error: any) {
      if (key && !(error instanceof ConflictException && (error.getResponse() as any)?.code === SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT)) {
        // Two identical requests raced: the loser's claim failed on the winner's key. Re-read the winner's result.
        const replayed = await this.replayCreate(key, rawKey as string, payload, user).catch(() => null);
        if (replayed) return replayed;
      }
      if (error instanceof DuplicateContactException) {
        await this.recordRejectedDuplicate(user);
        throw error;
      }
      if (this.isPhoneConflict(error)) {
        await this.recordRejectedDuplicate(user);
        throw new ConflictException(DUPLICATE_MESSAGE);
      }
      throw error;
    }
    if (!options.suppressEvents) this.events.deliverAfterCommit(envelopes);

    if (!options.suppressEvents) this.eventLogger.log({
      actorId: user.id, entityType: 'Lead', entityId: created.id, action: OperationalAction.LEAD_CREATED,
      metadata: { company: created.company, email: created.email, ownerId: created.ownerId },
    }).catch(() => {});

    // The creator may have assigned the lead outside their own scope (admin only), so reload by id.
    const detail = await this.prisma.lead.findUniqueOrThrow({ where: { id: created.id }, include: leadDetailInclude(user) });
    const view = toLeadDetailView(detail, user, this.policy);
    return warnings.length ? { ...view, duplicateWarnings: warnings } : view;
  }

  /** Import preview uses the canonical identity, owner, client and duplicate rules without writing. */
  async validateImport(dto: CreateLeadDto, user: any, seen?: Set<string>) {
    validateLeadIdentity(dto);
    if (dto.companyId) await this.assertActiveClient(dto.companyId);
    let ownerId = user.id;
    if (dto.ownerId && dto.ownerId !== user.id) {
      if (!this.accessPolicy.isAdmin(user)) throw new BadRequestException('Only admins can assign a lead to another owner at creation');
      ownerId = dto.ownerId;
    }
    await this.resolveActiveUser(ownerId, 'Owner', ownerId !== user.id);
    const rows = phoneRows(dto.phone, dto.alternatePhone);
    const normalized = samePhoneForms(rows.map((row) => row.normalizedPhone));
    // An earlier valid row of the same file would already exist when an apply reaches this one.
    if (seen && normalized.some((phone) => seen.has(phone))) throw new ConflictException(DUPLICATE_MESSAGE);
    if (await this.phoneExists(normalized, [dto.phone, dto.alternatePhone])) throw new ConflictException(DUPLICATE_MESSAGE);
    const contact = this.contactKeys(dto);
    for (const field of ['email', 'linkedin'] as const) if (contact[field] && seen?.has(`${field}:${contact[field]}`)) throw new DuplicateContactException(field);
    const [match] = await this.contactMatches(this.prisma, dto);
    if (match) throw new DuplicateContactException(match.field);
    normalized.forEach((phone) => seen?.add(phone));
    for (const field of ['email', 'linkedin'] as const) if (contact[field]) seen?.add(`${field}:${contact[field]}`);
    return true;
  }

  private parseCreateKey(value?: string): string | undefined {
    if (value === undefined || value === null) return undefined;
    const trimmed = String(value).trim();
    if (!trimmed) return undefined;
    if (trimmed.length < 8 || trimmed.length > 200 || !/^[A-Za-z0-9._:-]+$/.test(trimmed)) {
      throw new BadRequestException('X-Idempotency-Key must be 8-200 characters of letters, digits, dot, dash, underscore or colon');
    }
    return trimmed;
  }

  /** The first request's result for this key, `null` when the key was never claimed, 409 when it was claimed for other work. */
  private async replayCreate(key: string, rawKey: string, payload: unknown, user: any) {
    const claimed = await this.prisma.salesCrmIdempotencyKey.findUnique({ where: { key } });
    if (!claimed) return null;
    if (claimed.scope !== 'lead-create' || claimed.responseHash !== this.idempotency.fingerprint(payload)) {
      throw new ConflictException({ code: SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT, message: 'This idempotency key was already used for a different lead.' });
    }
    const activity = await this.prisma.leadActivity.findFirst({
      where: { activityType: 'Created', createdById: user.id, stageDetails: { path: ['idempotencyKey'], equals: rawKey } },
      select: { leadId: true, stageDetails: true },
    });
    if (!activity) return null;
    const detail = await this.prisma.lead.findUnique({ where: { id: activity.leadId }, include: leadDetailInclude(user) });
    if (!detail) return null;
    const view = toLeadDetailView(detail, user, this.policy);
    const warnings = ((activity.stageDetails as any)?.duplicateWarnings ?? []) as DuplicateWarning[];
    return warnings.length ? { ...view, duplicateWarnings: warnings } : view;
  }

  async update(id: string, dto: UpdateLeadDto, user: any) {
    const lead = await this.access.findAccessibleLead(id, user, leadAccessInclude(user), 'write');
    if (!this.policy.canMutate(lead, user)) throw new ForbiddenException('You do not have permission to edit this lead');

    const data: Record<string, any> = this.scalarData(dto);
    if (dto.priority !== undefined) data.priority = dto.priority;
    for (const field of REQUIRED_TEXT_FIELDS) {
      if (field in dto) {
        const value = (dto as any)[field];
        if (value === null || (typeof value === 'string' && !value.trim())) throw new BadRequestException(`${field} cannot be empty`);
        data[field] = field === 'email' ? String(value).trim().toLowerCase() : String(value).trim();
      }
    }
    if (dto.companyId !== undefined && dto.companyId !== null) await this.assertActiveClient(dto.companyId);
    if (dto.technologies !== undefined) data.technologies = dto.technologies ?? [];
    if (dto.tags !== undefined) {
      data.tags = dto.tags ?? Prisma.DbNull;
      data.tagsNext = dto.tags ?? [];
    }

    const phonesChanged = 'phone' in dto || 'alternatePhone' in dto;
    let rows: ReturnType<typeof phoneRows> = [];
    if (phonesChanged) {
      const primary = 'phone' in dto ? dto.phone : lead.phone;
      const alternate = 'alternatePhone' in dto ? dto.alternatePhone : lead.alternatePhone;
      if (lead.entryType !== 'LINKEDIN' && !primary?.trim()) throw new BadRequestException('Standard leads require: phone');
      rows = phoneRows(primary, alternate);
      // Only a number the lead does not already hold is checked, so an old pair saved with and without +91 can still be edited.
      const held = new Set([lead.phone, lead.alternatePhone].map(phoneIdentity));
      const added = [primary, alternate].filter((value): value is string => Boolean(value?.trim()) && !held.has(phoneIdentity(value)));
      if (await this.phoneExists(added.map(normalizePhone), added, id)) throw new ConflictException(DUPLICATE_MESSAGE);
      data.phone = primary?.trim() || null;
      data.alternatePhone = alternate?.trim() || null;
    }
    if (Object.keys(data).length === 0) throw new BadRequestException('No updatable fields provided');

    let envelopes: SalesCrmDeliveryEnvelope[] = [];
    try {
      await this.prisma.$transaction(async (tx) => {
        // Only a value that really changes is checked, so a lead that already shares one can still be edited.
        const before = this.contactKeys(lead);
        const after = this.contactKeys(data);
        await this.assertContactUnique(tx, {
          email: after.email !== before.email ? data.email : undefined,
          linkedin: after.linkedin !== before.linkedin ? data.linkedin : undefined,
        }, id);
        await tx.lead.update({ where: { id }, data });
        if (phonesChanged) {
          await tx.salesCrmLeadPhone.deleteMany({ where: { leadId: id } });
          if (rows.length) await tx.salesCrmLeadPhone.createMany({ data: rows.map((row) => ({ ...row, leadId: id })) });
        }
        if ('email' in data || 'company' in data || 'poc' in data) {
          const refreshed = await tx.lead.findUniqueOrThrow({ where: { id } });
          await this.recordDuplicateCandidates(tx, refreshed);
        }
        // Field names only: contact values never go into the audit trail.
        envelopes = await this.events.record(tx, {
          eventType: 'lead.updated', aggregateId: id, actorId: user.id, leadId: id,
          metadata: { fields: Object.keys(data) },
        });
      });
    } catch (error) {
      if (this.isPhoneConflict(error)) throw new ConflictException(DUPLICATE_MESSAGE);
      throw error;
    }
    this.events.deliverAfterCommit(envelopes);

    this.eventLogger.log({
      actorId: user.id, entityType: 'Lead', entityId: id, action: OperationalAction.LEAD_UPDATED,
      metadata: { before: this.pick(lead, Object.keys(data)), after: data },
    }).catch(() => {});

    const detail = await this.access.findAccessibleLead(id, user, leadDetailInclude(user), 'read');
    return toLeadDetailView(detail, user, this.policy);
  }

  /** Archives the lead (D09-8): admins only, children kept, no restore (the history stays reviewable in Archived Leads). */
  async remove(id: string, user: any) {
    const lead = await this.access.findAccessibleLead(id, user, undefined, 'write');
    await this.access.assertCanDeleteLead(user);

    const envelopes = await this.prisma.$transaction(async (tx) => {
      const archived = await tx.lead.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date(), nextFollowUpAt: null } });
      if (archived.count !== 1) return null;
      return this.events.record(tx, {
        eventType: 'lead.archived', aggregateId: id, actorId: user.id, leadId: id,
      });
    });
    if (!envelopes) throw new NotFoundException('Lead not found');
    this.events.deliverAfterCommit(envelopes);

    this.eventLogger.log({
      actorId: user.id, entityType: 'Lead', entityId: id, action: OperationalAction.LEAD_DELETED,
      metadata: { company: lead.company, email: lead.email, phone: lead.phone, ownerId: lead.ownerId },
    }).catch(() => {});

    return { success: true };
  }

  // ── Owner changes (history and former-owner grants, D09-9) ─────────────────

  async reassignOwner(id: string, body: any, user: any) {
    const lead = await this.access.findAccessibleLead(id, user, undefined, 'write');
    await this.access.assertCanChangeLeadOwner(user, lead);

    if (!body?.ownerId) throw new BadRequestException('ownerId is required');
    const newOwner = await this.resolveActiveUser(body.ownerId, 'New owner', true);
    const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : 'Owner reassigned';

    let envelopes: SalesCrmDeliveryEnvelope[] = [];
    if (newOwner.id !== lead.ownerId) {
      envelopes = await this.prisma.$transaction(async (tx) => {
        const moved = await tx.lead.updateMany({
          where: { id, ownerId: lead.ownerId, deletedAt: null },
          data: { ownerId: newOwner.id, departmentId: newOwner.departmentId },
        });
        if (moved.count !== 1) throw new ConflictException('The lead owner changed while you were saving. Reload the lead and try again.');
        await this.recorder.record(tx, { leadId: id, fromOwnerId: lead.ownerId, toOwnerId: newOwner.id, actorId: user.id, reason, stage: lead.leadStage });
        return this.events.record(tx, {
          eventType: 'lead.owner_changed', aggregateId: id, actorId: user.id, leadId: id,
          explicitTargetUserIds: [newOwner.id], // D7: the new owner only
          previousOwnerId: lead.ownerId, // 18 Dec 2026: and a "Lead moved" note for the person who had it
          metadata: { fromOwnerId: lead.ownerId, toOwnerId: newOwner.id },
        });
      });
      this.events.deliverAfterCommit(envelopes);
      this.eventLogger.log({
        actorId: user.id, entityType: 'Lead', entityId: id, action: OperationalAction.LEAD_OWNER_CHANGED, fromState: lead.ownerId, toState: newOwner.id,
      }).catch(() => {});
    }

    // The same list row GET /sales-crm/leads returns (owner, the caller's own grant, scope flags, redaction), so the client
    // can patch its cached lists in place instead of downloading them again. The caller may have just handed the lead out of
    // their own scope: the flags and the contact redaction then reflect that, never the access they had before.
    const updated = await this.prisma.lead.findUniqueOrThrow({ where: { id }, include: leadListInclude(user) });
    const [view] = await this.viewRows([updated], user);
    return view;
  }

  async bulkUpdate(body: any, user: any) {
    await this.access.assertCanBulkManageLeads(user);

    const ids: string[] = Array.isArray(body?.leadIds) ? body.leadIds : [];
    if (ids.length === 0) throw new BadRequestException('leadIds is required');

    // Writes never use former-owner grants (read-only access).
    const scopeWhere = await this.access.buildLeadWhereForUser({}, user, { includeGrants: false });
    const scopedWhere = Object.keys(scopeWhere).length > 0 ? { AND: [{ id: { in: ids } }, scopeWhere] } : { id: { in: ids } };
    const inScope = await this.prisma.lead.findMany({ where: scopedWhere, select: { id: true, ownerId: true, leadStage: true } });
    if (inScope.length === 0) throw new BadRequestException('None of the selected leads are in your scope');

    let newOwner: { id: string; departmentId: string | null } | null = null;
    if (body.ownerId) newOwner = await this.resolveActiveUser(body.ownerId, 'ownerId', true);
    if (!newOwner && !body.leadStage) throw new BadRequestException('Nothing to update — provide ownerId and/or leadStage');
    // Stage changes are owner or Admin / Super Admin only (the same rule as POST :id/stage-change): a bulk stage change that
    // touches a lead someone else owns is refused as a whole, before anything is written.
    if (body.leadStage && inScope.some((lead) => !this.policy.canChangeStage(lead, user))) {
      throw new ForbiddenException({ code: SALES_CRM_ERROR.STAGE_CHANGE_FORBIDDEN, message: 'Only the lead owner or an admin can change the stage of these leads.' });
    }

    const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : 'Bulk reassignment';
    const inScopeIds = inScope.map((l) => l.id);
    const envelopes: SalesCrmDeliveryEnvelope[] = [];
    await this.prisma.$transaction(async (tx) => {
      if (newOwner) {
        for (const original of inScope) {
          if (original.ownerId === newOwner.id) continue;
          const moved = await tx.lead.updateMany({
            where: { id: original.id, ownerId: original.ownerId, deletedAt: null },
            data: { ownerId: newOwner.id, departmentId: newOwner.departmentId },
          });
          if (moved.count !== 1) continue; // changed by someone else meanwhile: leave it alone
          await this.recorder.record(tx, { leadId: original.id, fromOwnerId: original.ownerId, toOwnerId: newOwner.id, actorId: user.id, reason, stage: original.leadStage });
          envelopes.push(...(await this.events.record(tx, {
            eventType: 'lead.owner_changed', aggregateId: original.id, actorId: user.id, leadId: original.id,
            explicitTargetUserIds: [newOwner.id],
            previousOwnerId: original.ownerId,
            metadata: { fromOwnerId: original.ownerId, toOwnerId: newOwner.id },
          })));
        }
      }
      if (body.leadStage) await tx.lead.updateMany({ where: { id: { in: inScopeIds }, deletedAt: null }, data: { leadStage: body.leadStage } });
    });
    this.events.deliverAfterCommit(envelopes);

    for (const original of inScope) {
      if (newOwner && original.ownerId !== newOwner.id) {
        this.eventLogger.log({ actorId: user.id, entityType: 'Lead', entityId: original.id, action: OperationalAction.LEAD_OWNER_CHANGED, fromState: original.ownerId, toState: newOwner.id }).catch(() => {});
      }
      if (body.leadStage) {
        this.eventLogger.log({ actorId: user.id, entityType: 'Lead', entityId: original.id, action: OperationalAction.LEAD_STAGE_CHANGED, fromState: original.leadStage, toState: body.leadStage }).catch(() => {});
      }
    }

    // The changed rows, built exactly like GET /sales-crm/leads rows, so the client reconciles them without a list download.
    const items = await this.viewRows(await this.prisma.lead.findMany({ where: { id: { in: inScopeIds }, deletedAt: null }, include: leadListInclude(user) }), user);
    return { updated: inScopeIds.length, skipped: ids.length - inScopeIds.length, items };
  }

  // ── Existing routes kept as they were (WP-12 / WP-14 own their upgrades; follow-ups moved to FollowupsService in WP-11) ──

  /**
   * `POST /leads/:id/requirements`. The lead is resolved first (archived and out-of-scope leads never reach creation), then
   * the canonical creation service does the work: code, owner, origin, sourcing state, activity, audit and events are its.
   * The legacy minimal body (title, details, priority, status, timeline, ownerId) is still accepted; `ownerId` is ignored
   * (the creator owns the requirement). A `creationRequestId`, when sent, makes a retry exactly one requirement.
   */
  async addRequirement(id: string, dto: CreateLeadRequirementDto, user: any) {
    if (!this.creation) throw new InternalServerErrorException('Requirement creation is not available');
    // Shared-directory operation: directory visibility plus requirements.manage. It grants no lead edit or stage rights.
    const lead = await this.access.findDirectoryLead(id, user);
    this.policy.assertOperation(lead, user, 'addRequirement');
    const { id: requirementId } = await this.creation.createForLead({ id: lead.id, company: lead.company, ownerId: lead.ownerId, clientId: lead.companyId }, dto, user);
    // Matching follows the commit, as for a stage capture; it never throws and is safe to repeat.
    await this.requirementPostCommit?.afterCreate(requirementId, user);
    return this.prisma.requirement.findUnique({ where: { id: requirementId }, include: { owner: CRM_PERSON } });
  }

  /** Deals live in DealsService (WP-14); the route stays on the lead because the deal belongs to it. */
  async addDeal(id: string, dto: CreateDealDto, user: any) {
    if (!this.deals) throw new InternalServerErrorException('Deal creation is not available');
    return this.deals.create(id, dto, user);
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private pick(source: Record<string, any>, keys: string[]): Record<string, any> {
    const result: Record<string, any> = {};
    for (const key of keys) result[key] = source[key];
    return result;
  }

  /** Optional scalar columns from a body; trimmed, blank becomes null, absent stays absent. */
  private scalarData(dto: Record<string, any>): Record<string, any> {
    const data: Record<string, any> = {};
    for (const field of OPTIONAL_TEXT_FIELDS) {
      if (dto[field] === undefined) continue;
      const value = dto[field];
      data[field] = typeof value === 'string' ? value.trim() || null : value;
    }
    if (dto.score !== undefined) data.score = dto.score;
    if (dto.age !== undefined) data.age = dto.age;
    if (dto.customFields !== undefined) data.customFields = dto.customFields ?? Prisma.DbNull;
    if (dto.companyId !== undefined) data.companyId = dto.companyId;
    return data;
  }

  /**
   * The user must exist and be active. When `requireLeadAccess` is set (any route that hands a lead to
   * somebody else) the target must also be eligible to own leads right now (D10-4), checked here on every
   * call so the owner picker is never the security boundary.
   */
  private async resolveActiveUser(userId: string, label: string, requireLeadAccess = false): Promise<{ id: string; departmentId: string | null }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, isActive: true, departmentId: true } });
    if (!user || !user.isActive) throw new BadRequestException(`${label} must be a real, active user`);
    if (requireLeadAccess) await this.ownerEligibility.assertEligible(user.id, label);
    return user;
  }

  private async assertActiveClient(companyId: string): Promise<void> {
    const client = await this.prisma.salesCrmClient.findFirst({ where: { id: companyId, archivedAt: null }, select: { id: true } });
    if (!client) throw new BadRequestException('Active client not found');
  }

  /**
   * Phone identity (D09-3): the normalised phone is the duplicate key. Leads
   * created before WP-05 have no phone rows, so the legacy raw columns are
   * compared as well until a backfill exists.
   */
  private async phoneExists(normalized: string[], raw: Array<string | null | undefined>, excludeLeadId?: string): Promise<boolean> {
    if (normalized.length === 0) return false;
    normalized = samePhoneForms(normalized);
    const notSelf = excludeLeadId ? { leadId: { not: excludeLeadId } } : {};
    const row = await this.prisma.salesCrmLeadPhone.findFirst({ where: { normalizedPhone: { in: normalized }, ...notSelf }, select: { id: true } });
    if (row) return true;
    const variants = [...new Set([...normalized, ...raw.map((value) => value?.trim()).filter((value): value is string => Boolean(value))])];
    const legacy = await this.prisma.lead.findFirst({
      where: { ...(excludeLeadId ? { id: { not: excludeLeadId } } : {}), OR: [{ phone: { in: variants } }, { alternatePhone: { in: variants } }] },
      select: { id: true },
    });
    if (legacy) return true;
    return (await this.matchingPhoneLeadIds(normalized)).some(id => id !== excludeLeadId);
  }

  /** The same number (with or without +91 or a leading 0), including pre-index legacy columns. Read-only. */
  private async matchingPhoneLeadIds(normalized: string[]): Promise<string[]> {
    if (!normalized.length) return [];
    normalized = samePhoneForms(normalized);
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "leadId" AS id FROM sales_crm_lead_phones WHERE "normalizedPhone" IN (${Prisma.join(normalized)})
      UNION
      SELECT id FROM sales_leads
      WHERE ('+' || regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g')) IN (${Prisma.join(normalized)})
         OR ('+' || regexp_replace(COALESCE("alternatePhone", ''), '[^0-9]', '', 'g')) IN (${Prisma.join(normalized)})
    `);
    return [...new Set(rows.map(row => row.id))];
  }

  private contactKeys(input: { email?: string | null; linkedin?: string | null }): Record<ContactField, string> {
    return { email: input.email?.trim().toLowerCase() ?? '', linkedin: linkedinKey(input.linkedin) };
  }

  /** Active leads with the same e-mail or the same LinkedIn profile, however the URL was written. */
  private async contactMatches(db: Pick<Prisma.TransactionClient, 'lead'>, input: { email?: string | null; linkedin?: string | null }, excludeLeadId?: string): Promise<Array<{ id: string; field: ContactField }>> {
    const keys = this.contactKeys(input);
    const or: Prisma.LeadWhereInput[] = [];
    if (keys.email) or.push({ email: { equals: keys.email, mode: 'insensitive' } });
    if (keys.linkedin) {
      const profile = keys.linkedin.split('/').pop() as string;
      for (const contains of new Set([profile, encodeURIComponent(profile)])) or.push({ linkedin: { contains, mode: 'insensitive' } });
    }
    if (!or.length) return [];
    const rows = await db.lead.findMany({
      where: { deletedAt: null, ...(excludeLeadId ? { id: { not: excludeLeadId } } : {}), OR: or },
      select: { id: true, email: true, linkedin: true },
    });
    return rows.flatMap((row): Array<{ id: string; field: ContactField }> => {
      const own = this.contactKeys(row);
      if (keys.email && own.email === keys.email) return [{ id: row.id, field: 'email' }];
      return keys.linkedin && own.linkedin === keys.linkedin ? [{ id: row.id, field: 'linkedin' }] : [];
    });
  }

  /** Inside the write's transaction, under a lock per value, so two people adding the same lead at once still make one. */
  private async assertContactUnique(tx: Prisma.TransactionClient, input: { email?: string | null; linkedin?: string | null }, excludeLeadId?: string): Promise<void> {
    const keys = this.contactKeys(input);
    for (const field of ['email', 'linkedin'] as const) {
      if (keys[field]) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lead-unique:${field}:${keys[field]}`}))`;
    }
    const [match] = await this.contactMatches(tx, input, excludeLeadId);
    if (match) throw new DuplicateContactException(match.field);
  }

  private isPhoneConflict(error: unknown): boolean {
    const err: any = error;
    if (err?.code !== 'P2002') return false;
    const target = Array.isArray(err.meta?.target) ? err.meta.target.map(String) : [String(err.meta?.target ?? '')];
    return target.some((value: string) => value.includes('normalizedPhone'));
  }

  /** The duplicate attempt is audited in its own transaction (the create transaction has rolled back). */
  private async recordRejectedDuplicate(user: any): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.events.record(tx, {
        eventType: 'lead.creation_rejected_duplicate', aggregateId: user.id, actorId: user.id,
      });
    }).catch(() => undefined);
  }

  /**
   * Company+contact matches are warnings, never blockers (D09-3). A new repeated e-mail is refused before this (owner 2026-12-19);
   * the e-mail warning remains for leads that already shared one.
   * Idempotent: the candidate row for a match key is found-or-created under an
   * advisory lock, and only ever gains record ids.
   */
  private async recordDuplicateCandidates(tx: Prisma.TransactionClient, lead: any): Promise<DuplicateWarning[]> {
    const warnings: DuplicateWarning[] = [];
    const email = lead.email?.trim().toLowerCase();
    if (email) {
      const others = await tx.lead.findMany({ where: { id: { not: lead.id }, deletedAt: null, email: { equals: email, mode: 'insensitive' } }, select: { id: true } });
      if (others.length) {
        await this.upsertCandidate(tx, `lead:email:${email}`, [lead.id, ...others.map((o: any) => o.id)]);
        warnings.push({ type: 'EMAIL', count: others.length });
      }
    }
    const company = normalizeIdentityText(lead.company ?? '');
    const poc = normalizeIdentityText(lead.poc ?? '');
    if (company && poc) {
      const others = await tx.lead.findMany({
        where: { id: { not: lead.id }, deletedAt: null, company: { equals: lead.company, mode: 'insensitive' }, poc: { equals: lead.poc, mode: 'insensitive' } },
        select: { id: true },
      });
      if (others.length) {
        await this.upsertCandidate(tx, `lead:company-contact:${company}|${poc}`, [lead.id, ...others.map((o: any) => o.id)]);
        warnings.push({ type: 'COMPANY_CONTACT', count: others.length });
      }
    }
    return warnings;
  }

  private async upsertCandidate(tx: Prisma.TransactionClient, matchKey: string, recordIds: string[]): Promise<void> {
    const key = matchKey.slice(0, 500);
    // pg_advisory_xact_lock returns void, which $queryRaw cannot read; the lock is released at commit.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dup:LEAD:${key}`}))`;
    const existing = await tx.salesCrmDuplicateCandidate.findFirst({ where: { entityType: 'LEAD', matchKey: key, status: 'OPEN' } });
    if (existing) {
      const merged = [...new Set([...existing.recordIds, ...recordIds])];
      if (merged.length !== existing.recordIds.length) await tx.salesCrmDuplicateCandidate.update({ where: { id: existing.id }, data: { recordIds: merged } });
      return;
    }
    await tx.salesCrmDuplicateCandidate.create({ data: { entityType: 'LEAD', matchKey: key, recordIds: [...new Set(recordIds)], status: 'OPEN' } });
  }
}
