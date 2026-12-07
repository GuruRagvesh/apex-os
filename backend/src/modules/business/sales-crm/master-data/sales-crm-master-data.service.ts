import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { CRM_ACTIVE_MEMBER_WHERE } from '../access/sales-crm-access.constants';
import { SalesCrmAuditService } from '../common/sales-crm-audit.service';
import { normalizeCompanyName } from '../common/sales-crm-normalization';
import { SALES_CRM_MASTER_ALLOWED_FIELDS, SalesCrmMasterCollection } from './sales-crm-master-data.constants';
import { SalesCrmMasterListQueryDto } from './dto/sales-crm-master-data.dto';

type Row = Record<string, unknown>;

@Injectable()
export class SalesCrmMasterDataService {
  private readonly prisma: PrismaService;
  private readonly access: SalesAccessService;
  private readonly audit: SalesCrmAuditService;

  constructor(
    prisma: PrismaService,
    access: SalesAccessService,
    audit: SalesCrmAuditService,
  ) {
    this.prisma = prisma;
    this.access = access;
    this.audit = audit;
  }

  async list(collection: SalesCrmMasterCollection, query: SalesCrmMasterListQueryDto, actor?: any) {
    const where = {
      ...(query.includeArchived ? {} : { archivedAt: null }),
      ...this.searchWhere(collection, query.search?.trim()),
    };
    const delegate = this.delegate(collection);
    const [items, total] = await Promise.all([
      delegate.findMany({ where, skip: (query.page - 1) * query.pageSize, take: query.pageSize, orderBy: { updatedAt: 'desc' } }),
      delegate.count({ where }),
    ]);
    return {
      items: items.map((item: Row) => this.forActor(collection, this.toApiRow(collection, item), item, actor)),
      pagination: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) },
    };
  }

  async create(collection: SalesCrmMasterCollection, input: Row, actor: any) {
    const clean = this.cleanInput(collection, input);
    if (this.hasOwner(collection) && !clean.owner_id) clean.owner_id = actor.id;
    await this.assertOwnerExists(clean.owner_id);
    if (collection === 'contacts') await this.assertContactParentScope(clean.client_id, actor);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await this.createRecord(tx, collection, clean);
        await this.audit.record({ actorId: actor.id, action: 'crm.master_data.created', entityType: `sales_crm.${collection}`, entityId: created.id, after: this.toApiRow(collection, created) }, tx);
        return this.forActor(collection, this.toApiRow(collection, created), created, actor);
      });
    } catch (error) {
      this.rethrow(error);
    }
  }

  /** Server-authoritative import preview: run the same normalization, owner and scope checks without writing. */
  async validateCreate(collection: SalesCrmMasterCollection, input: Row, actor: any, seen?: Set<string>) {
    const clean = this.cleanInput(collection, input);
    if (this.hasOwner(collection) && !clean.owner_id) clean.owner_id = actor.id;
    await this.assertOwnerExists(clean.owner_id);
    if (collection === 'contacts') await this.assertContactParentScope(clean.client_id, actor);
    const canonical = this.canonical(collection, clean);
    // Every unique rule an apply would hit (archived rows included), plus earlier valid rows of the same file.
    const rules = this.uniqueRules(collection, canonical);
    const tokens = rules.map((rule) => `${collection}:${rule.token}`);
    const duplicate = () => new ConflictException('A master-data record with these unique details already exists');
    if (seen && tokens.some((token) => seen.has(token))) throw duplicate();
    for (const rule of rules) {
      if (await this.ruleExists(collection, rule)) throw duplicate();
    }
    tokens.forEach((token) => seen?.add(token));
    return clean;
  }

  /**
   * The unique rules of each collection: the Prisma @unique columns, the composite key, and the case-insensitive
   * expression indexes that only exist in SQL (gst, email, service-line name). Only rules the row populates apply.
   */
  private uniqueRules(collection: SalesCrmMasterCollection, canonical: Row): Array<{ token: string; where?: Row; lower?: { column: string; value: string } }> {
    const has = (key: string) => typeof canonical[key] === 'string' && (canonical[key] as string) !== '';
    const equal = (...keys: string[]) => ({ token: `eq:${keys.map((key) => `${key}=${String(canonical[key])}`).join('|')}`, where: Object.fromEntries(keys.map((key) => [key, canonical[key]])) });
    const lower = (column: string) => ({ token: `lower:${column}=${String(canonical[column]).toLowerCase()}`, lower: { column, value: String(canonical[column]) } });
    switch (collection) {
      case 'clients': return [equal('normalizedCompanyName'), ...(has('gst') ? [lower('gst')] : [])];
      case 'contacts': return [...(has('normalizedPhone') ? [equal('normalizedPhone')] : []), ...(has('email') ? [lower('email')] : [])];
      case 'trainers': return [...(has('normalizedPhone') ? [equal('normalizedPhone')] : []), lower('email')];
      case 'vendors': return [equal('normalizedCompanyName'), ...(has('normalizedPhone') ? [equal('normalizedPhone')] : []), lower('email'), ...(has('gst') ? [lower('gst')] : [])];
      case 'service-lines': return [lower('name')];
      case 'leads-master': return [equal('normalizedCompanyName', 'serviceInterest')];
      default: return [];
    }
  }

  private async ruleExists(collection: SalesCrmMasterCollection, rule: { where?: Row; lower?: { column: string; value: string } }): Promise<boolean> {
    if (rule.where) return Boolean(await this.delegate(collection).findFirst({ where: rule.where, select: { id: true } }));
    const TABLES: Record<SalesCrmMasterCollection, string> = { clients: 'sales_crm_clients', contacts: 'sales_crm_contacts', trainers: 'sales_crm_trainers', vendors: 'sales_crm_vendors', 'service-lines': 'sales_crm_service_lines', 'leads-master': 'sales_crm_lead_master_records' };
    const COLUMNS = new Set(['gst', 'email', 'name']);
    if (!rule.lower || !COLUMNS.has(rule.lower.column)) return false;
    const found = await this.prisma.$queryRaw<Array<{ one: number }>>(Prisma.sql`SELECT 1 AS one FROM ${Prisma.raw(`"${TABLES[collection]}"`)} WHERE lower(${Prisma.raw(`"${rule.lower.column}"`)}) = lower(${rule.lower.value}) LIMIT 1`);
    return found.length > 0;
  }

  async update(collection: SalesCrmMasterCollection, id: string, input: Row, actor: any) {
    const before = await this.findRaw(collection, id);
    await this.assertMutationScope(collection, before, actor);
    const clean = this.cleanInput(collection, input);
    await this.assertOwnerExists(clean.owner_id);
    if (collection === 'contacts') await this.assertContactParentScope(clean.client_id, actor);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await this.updateRecord(tx, collection, id, clean);
        await this.audit.record({ actorId: actor.id, action: 'crm.master_data.updated', entityType: `sales_crm.${collection}`, entityId: id, before: this.toApiRow(collection, before), after: this.toApiRow(collection, updated) }, tx);
        return this.forActor(collection, this.toApiRow(collection, updated), updated, actor);
      });
    } catch (error) {
      this.rethrow(error);
    }
  }

  async archive(collection: SalesCrmMasterCollection, id: string, archived: boolean, actor: any) {
    const before = await this.findRaw(collection, id);
    await this.assertMutationScope(collection, before, actor);
    return this.prisma.$transaction(async (tx) => {
      const updated = await this.delegate(collection, tx).update({ where: { id }, data: { archivedAt: archived ? new Date() : null } });
      await this.audit.record({ actorId: actor.id, action: archived ? 'crm.master_data.archived' : 'crm.master_data.restored', entityType: `sales_crm.${collection}`, entityId: id, before: this.toApiRow(collection, before), after: this.toApiRow(collection, updated) }, tx);
      return this.forActor(collection, this.toApiRow(collection, updated), updated, actor);
    });
  }

  async searchCompanies(search: string, limit: number) {
    const term = search.trim();
    const [clients, leads] = await Promise.all([
      (this.prisma as any).salesCrmClient.findMany({ where: { archivedAt: null, companyName: { contains: term, mode: 'insensitive' } }, take: 50 }),
      this.prisma.lead.findMany({ where: { deletedAt: null, company: { contains: term, mode: 'insensitive' } }, select: { company: true, companyId: true }, take: 100 }),
    ]);
    const found = new Map<string, any>();
    for (const client of clients) found.set(this.normalize(client.companyName), { id: client.id, company_name: client.companyName, website: client.website ?? null, city: client.city ?? null, country: client.country ?? null, source: 'client_master', requires_resolution: false });
    for (const lead of leads) if (lead.company && !found.has(this.normalize(lead.company))) found.set(this.normalize(lead.company), { id: lead.companyId ?? null, company_name: lead.company, website: null, city: null, country: null, source: 'lead_history', requires_resolution: !lead.companyId });
    return { items: [...found.values()].sort((a, b) => this.normalize(a.company_name).localeCompare(this.normalize(b.company_name))).slice(0, limit) };
  }

  async cacheCompany(name: string, domain: string | undefined, actor: any) {
    const normalized = this.normalize(name);
    const existing = await (this.prisma as any).salesCrmClient.findUnique({ where: { normalizedCompanyName: normalized } });
    if (existing?.archivedAt) throw new ConflictException('An archived company record already exists and requires authorized restoration.');
    if (existing) return this.toApiRow('clients', existing);
    return this.create('clients', { company_name: name.trim(), website: domain?.trim(), owner_id: actor.id }, actor);
  }

  private delegate(collection: SalesCrmMasterCollection, db: any = this.prisma): any {
    const name: Record<SalesCrmMasterCollection, string> = { clients: 'salesCrmClient', contacts: 'salesCrmContact', trainers: 'salesCrmTrainer', vendors: 'salesCrmVendor', 'service-lines': 'salesCrmServiceLine', 'leads-master': 'salesCrmLeadMasterRecord' };
    return db[name[collection]];
  }

  private searchWhere(collection: SalesCrmMasterCollection, search?: string): Row {
    if (!search) return {};
    if (['clients', 'vendors', 'leads-master'].includes(collection)) return { companyName: { contains: search, mode: 'insensitive' } };
    if (collection === 'service-lines') return { name: { contains: search, mode: 'insensitive' } };
    return { OR: [{ firstName: { contains: search, mode: 'insensitive' } }, { lastName: { contains: search, mode: 'insensitive' } }, { email: { contains: search, mode: 'insensitive' } }] };
  }

  private cleanInput(collection: SalesCrmMasterCollection, input: Row): Row {
    const allowed = new Set(SALES_CRM_MASTER_ALLOWED_FIELDS[collection]);
    const unknown = Object.keys(input).filter((key) => !allowed.has(key));
    if (unknown.length) throw new BadRequestException(`Unsupported fields: ${unknown.join(', ')}`);
    return Object.fromEntries(Object.entries(input).map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value]));
  }

  private canonical(collection: SalesCrmMasterCollection, data: Row): Row {
    const ownerId = this.optional(data.owner_id);
    const common = { data: data as Prisma.InputJsonObject, ...(this.hasOwner(collection) ? { ownerId } : {}) };
    switch (collection) {
      case 'clients': return { ...common, companyName: this.required(data, 'company_name'), normalizedCompanyName: this.normalize(this.required(data, 'company_name')), industry: this.optional(data.industry), website: this.optional(data.website), city: this.optional(data.city), country: this.optional(data.country), gst: this.optional(data.gst), status: this.optional(data.status) ?? 'Active' };
      case 'contacts': return { data: data as Prisma.InputJsonObject, firstName: this.required(data, 'first_name'), lastName: this.required(data, 'last_name'), email: this.email(data.email, false), phone: this.optional(data.phone), normalizedPhone: this.phone(data.phone), clientId: this.optional(data.client_id), contactType: this.optional(data.contact_type) ?? 'Normal', designation: this.optional(data.designation), department: this.optional(data.department), isPrimary: Boolean(data.is_primary), isDecisionMaker: Boolean(data.is_decision_maker) };
      case 'trainers': return { ...common, firstName: this.required(data, 'first_name'), lastName: this.required(data, 'last_name'), email: this.email(data.email, true), phone: this.optional(data.phone), normalizedPhone: this.phone(data.phone), status: this.optional(data.status) ?? 'Active', dailyRate: this.number(data.daily_rate), availability: this.availability(data.availability), location: this.optional(data.city), technologies: this.stringList(data.skills ?? data.expertise), certifications: this.stringList(data.certifications), experienceYears: this.integer(data.experience) };
      case 'vendors': return { ...common, companyName: this.required(data, 'company_name'), normalizedCompanyName: this.normalize(this.required(data, 'company_name')), email: this.email(data.email, true), phone: this.optional(data.phone), normalizedPhone: this.phone(data.phone), gst: this.optional(data.gst), status: this.optional(data.status) ?? 'Active' };
      case 'service-lines': return { ...common, name: this.required(data, 'name'), category: this.optional(data.category), serviceType: this.optional(data.service_type), status: this.optional(data.status) ?? 'Active' };
      case 'leads-master': return { ...common, companyName: this.required(data, 'company_name'), normalizedCompanyName: this.normalize(this.required(data, 'company_name')), serviceInterest: this.optional(data.service_interest) ?? '', pipelineStage: this.optional(data.pipeline_stage), convertedRequirementId: this.optional(data.converted_requirement_id), status: this.optional(data.status) ?? 'Active' };
    }
  }

  private createRecord(tx: any, collection: SalesCrmMasterCollection, data: Row) { return this.delegate(collection, tx).create({ data: this.canonical(collection, data) }); }
  private updateRecord(tx: any, collection: SalesCrmMasterCollection, id: string, data: Row) { return this.delegate(collection, tx).update({ where: { id }, data: this.canonical(collection, data) }); }

  private async findRaw(collection: SalesCrmMasterCollection, id: string) {
    const row = await this.delegate(collection).findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Master-data record not found');
    return row;
  }

  private async assertMutationScope(collection: SalesCrmMasterCollection, row: any, actor: any) {
    if (collection === 'contacts') {
      const client = row.clientId ? await (this.prisma as any).salesCrmClient.findUnique({ where: { id: row.clientId }, select: { ownerId: true } }) : null;
      return this.access.buildMasterMutationCheck(actor, { ownerId: client?.ownerId ?? null });
    }
    return this.access.buildMasterMutationCheck(actor, { ownerId: row.ownerId ?? null });
  }

  private async assertContactParentScope(clientId: unknown, actor: any) {
    const id = this.optional(clientId);
    const client = id ? await (this.prisma as any).salesCrmClient.findUnique({ where: { id }, select: { ownerId: true } }) : null;
    if (id && !client) throw new BadRequestException('Client does not exist');
    await this.access.buildMasterMutationCheck(actor, { ownerId: client?.ownerId ?? null });
  }

  private async assertOwnerExists(value: unknown) {
    const ownerId = this.optional(value);
    if (!ownerId) return;
    const owner = await this.prisma.user.findUnique({ where: { id: ownerId }, select: { id: true, isActive: true, isSystemAccount: true, salesCrmMember: { select: { state: true } } } });
    if (!owner?.isActive || owner.isSystemAccount) throw new BadRequestException('Owner must be an active Apex user');
    if (owner.salesCrmMember?.state !== 'ACTIVE') throw new BadRequestException('Owner must be an active Sales CRM member');
  }

  /**
   * What the caller may see of a record. A trainer's `daily_rate` follows the one trainer-rate rule used by Trainers, Clients and
   * Sourcing (`sourcing.trainer_budget.view`, the trainer's owner, Admin / Super Admin): otherwise it is withheld
   * and `can_view_rate` is false. Audit payloads are built from the unredacted row and are redacted by the audit reader.
   */
  private forActor(collection: SalesCrmMasterCollection, canonical: Row, raw: Row, actor: any): Row {
    if (collection !== 'trainers') return canonical;
    const actions: string[] = actor?.salesCrmEntitlement?.actions ?? [];
    const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(actor?.role?.name);
    const canViewRate = isAdmin || actions.includes('sourcing.trainer_budget.view') || (Boolean(actor?.id) && Boolean(raw.ownerId) && actor.id === raw.ownerId);
    return { ...canonical, daily_rate: canViewRate ? canonical.daily_rate : null, can_view_rate: canViewRate };
  }

  private toApiRow(collection: SalesCrmMasterCollection, row: Row): Row {
    const data = row.data && typeof row.data === 'object' && !Array.isArray(row.data) ? row.data as Row : {};
    const canonical: Row = { id: row.id, owner_id: row.ownerId ?? undefined, archived: row.archivedAt ? 'Yes' : 'No', archived_at: row.archivedAt ?? null, created_at: row.createdAt, updated_at: row.updatedAt };
    if (collection === 'clients') Object.assign(canonical, { company_name: row.companyName, industry: row.industry, website: row.website, city: row.city, country: row.country, gst: row.gst, status: row.status });
    if (collection === 'contacts') Object.assign(canonical, { first_name: row.firstName, last_name: row.lastName, email: row.email, phone: row.phone, client_id: row.clientId, contact_type: row.contactType, designation: row.designation, department: row.department, is_primary: row.isPrimary, is_decision_maker: row.isDecisionMaker });
    if (collection === 'trainers') Object.assign(canonical, { first_name: row.firstName, last_name: row.lastName, email: row.email, phone: row.phone, status: row.status, daily_rate: row.dailyRate === null || row.dailyRate === undefined ? row.dailyRate : String(row.dailyRate), availability: row.availability, city: row.location, skills: row.technologies, certifications: row.certifications, experience: row.experienceYears });
    if (collection === 'vendors') Object.assign(canonical, { company_name: row.companyName, email: row.email, phone: row.phone, gst: row.gst, status: row.status });
    if (collection === 'service-lines') Object.assign(canonical, { name: row.name, category: row.category, service_type: row.serviceType, status: row.status });
    if (collection === 'leads-master') Object.assign(canonical, { company_name: row.companyName, service_interest: row.serviceInterest, pipeline_stage: row.pipelineStage, converted_requirement_id: row.convertedRequirementId, status: row.status });
    return { ...data, ...canonical };
  }

  private hasOwner(collection: SalesCrmMasterCollection) { return collection !== 'contacts'; }
  private required(data: Row, key: string) { const value = this.optional(data[key]); if (!value) throw new BadRequestException(`${key} is required`); return value; }
  private optional(value: unknown): string | null { return typeof value === 'string' && value.trim() ? value.trim() : null; }
  /** The shared company-name key (owned by WP-13): the same value the unique `normalizedCompanyName` index is built from. */
  private normalize(value: string) { return normalizeCompanyName(value); }
  private phone(value: unknown) { const v = this.optional(value); return v ? v.replace(/\D/g, '') || null : null; }
  private email(value: unknown, required: boolean) { const v = this.optional(value); if (!v && required) throw new BadRequestException('email is required'); if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new BadRequestException('email is invalid'); return v?.toLowerCase() ?? null; }
  private number(value: unknown) { if (value === '' || value == null) return null; const n = Number(value); if (!Number.isFinite(n) || n < 0) throw new BadRequestException('Numeric value is invalid'); return new Prisma.Decimal(n); }
  private integer(value: unknown) { if (value === '' || value == null) return null; const n = Number(value); if (!Number.isInteger(n) || n < 0) throw new BadRequestException('Integer value is invalid'); return n; }
  private stringList(value: unknown) { if (Array.isArray(value)) return value.map(String).filter(Boolean); if (typeof value === 'string') return value.split(',').map((v) => v.trim()).filter(Boolean); return []; }
  /** The values of the SalesCrmTrainerAvailability enum; anything else is a 400, never a raw database error. */
  private availability(value: unknown): any {
    const v = this.optional(value)?.toUpperCase().replace(/[ -]+/g, '_');
    if (!v) return 'AVAILABLE';
    if (!['AVAILABLE', 'ASSIGNED_BUSY', 'ON_LEAVE'].includes(v)) throw new BadRequestException('availability must be one of AVAILABLE, ASSIGNED_BUSY, ON_LEAVE');
    return v;
  }
  private rethrow(error: unknown): never { if (error instanceof BadRequestException || error instanceof NotFoundException || error instanceof ConflictException) throw error; if ((error as any)?.code === 'P2002') throw new ConflictException('A master-data record with these unique details already exists'); if ((error as any)?.code === 'P2025') throw new NotFoundException('Master-data record not found'); throw error; }
}
