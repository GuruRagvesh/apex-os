import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { cleanPrefix, nextAssetCode, prefixOf, typePrefix } from './asset-codes';
import { consecutiveCodes, readBulkCount, readSerialNumbers } from './asset-bulk-add';
import { currentAllocationsWhere, historyAllocationsWhere, historyReason } from './asset-history';
import { CHECK_WITH_HR, checkStatusChange, hasLeftCompany, leftCompanyMessage, statusWords } from './asset-states';
import { dateColumn, MarkFoundDto, MarkMissingDto, readStatusBody, RetireAssetDto } from './asset-status-actions';
import { assetIssuers, saveAssetIssuers } from './asset-issuers';
import { PrismaService } from '../../../prisma/prisma.service';
import { TVAService } from '../../../common/services/tva.service';
import { resolveHolder, employeeSeesAsHolder } from './asset-holder-state';
import { loadStock } from './asset-stock';
import { joinBrandModel, readRegisterFields, specsColumn, specsText, type RegisterFieldValues } from './asset-register-fields';
import { viewDepartmentOf } from '../../../common/services/view-scope';

/** Off: Inventory shows the whole company whatever top-bar department is chosen (as on staging). */
const INVENTORY_FOLLOWS_DEPARTMENT_FILTER = false;

const clean = (value: unknown) => typeof value === 'string' ? value.trim() || null : value ?? null;
const date = (value: unknown) => {
  if (!value) return null;
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.getTime())) throw new BadRequestException(`"${String(value)}" is not a valid date.`);
  return parsed;
};
const dayOf = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const bool = (value: unknown) => value === true || ['yes', 'true', '1', 'returned', 'paid'].includes(String(value).toLowerCase());
/** The status rules (allowed values and changes) live in asset-states.ts: checkStatusChange. */
export { MANUAL_ASSET_STATUSES } from './asset-states';
const REPAIR_STATUSES = ['REPORTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];
/** A unique value (Asset ID, phone number, rental month) already used by another record. */
const rethrowTaken = (error: unknown, message: string): never => {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException(message);
  throw error;
};
/** Only the fields a request sends: undefined is "not sent", empty text clears it. */
const pick = <T extends Record<string, unknown>>(body: any, fields: { [K in keyof T]: (value: unknown) => T[K] }) =>
  Object.fromEntries(Object.entries(fields).filter(([key]) => body[key] !== undefined).map(([key, read]) => [key, (read as (v: unknown) => unknown)(body[key])])) as Partial<T>;
const text = (value: unknown) => clean(value) as string | null;
const money = (value: unknown) => {
  const v = clean(value);
  if (v === null) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new BadRequestException('Amounts must be a number of 0 or more.');
  return n as any;
};
const required = (label: string) => (value: unknown) => {
  const v = String(value ?? '').trim();
  if (!v) throw new BadRequestException(`${label} can’t be empty.`);
  return v;
};

@Injectable()
export class AssetsService {
  constructor(private readonly prisma: PrismaService, private readonly tva: TVAService) {}

  /** The company's business date (yyyy-MM-dd, TVAService), for "not in the future" checks and assignment dates. */
  companyToday(): string {
    return this.tva.companyToday();
  }

  /**
   * Inventory as the requester may see it. With an admin's top-bar department
   * (view-scope.ts), only items assigned to that department's people are shown;
   * unassigned stock stays visible. Assets carry no department of their own, so
   * the link is the assigned employee (`employeeId` → User.departmentId).
   */
  async overview(section = 'registry', user?: any) {
    const result: Record<string, any> = {
      assets: [], allocations: [], requests: [], rentals: [], mobile: [], repairs: [], types: [], imports: [], audit: [], needsCheck: [],
    };
    const scope = await this.departmentScope(user);
    // Reminder on every Inventory tab: assignments whose record is unclear until HR confirms them.
    result.needsCheck = await this.prisma.assetAllocation.findMany({
      where: { returned: false, workflowStatus: CHECK_WITH_HR, ...(scope && { employeeId: { in: scope.employeeIds } }) },
      select: {
        id: true, employeeName: true, employeeId: true, fromDate: true, toDate: true, branch: true, hodManagerName: true, remarks: true,
        asset: { select: { id: true, assetCode: true, brandModel: true, assetType: { select: { name: true } },
          // Earlier holders, for the Resolve window.
          allocations: { where: { returned: true }, select: { id: true, employeeName: true, fromDate: true, toDate: true, conditionAtReturn: true }, orderBy: { fromDate: 'desc' }, take: 5 } } },
      },
      orderBy: { fromDate: 'asc' },
    }) ?? [];
    // Badge on the Requests tab: asset tickets still waiting for HR's decision.
    result.pendingAssetTickets = await this.prisma.assetRequest.count({ where: { ticketId: { not: null }, decision: null, status: 'SUBMITTED' } }).catch(() => 0);

    switch (section) {
      case 'allocations':
      case 'allocation-history': {
        // Main list vs History: see asset-history.ts. Both are narrowed by the top-bar department.
        const history = section === 'allocation-history';
        const rule = history ? historyAllocationsWhere() : currentAllocationsWhere();
        const rows = await this.prisma.assetAllocation.findMany({
          where: scope ? { AND: [rule, { employeeId: { in: scope.employeeIds } }] } : rule,
          include: { asset: true }, orderBy: history ? [{ toDate: { sort: 'desc', nulls: 'last' } }, { fromDate: 'desc' }] : { fromDate: 'desc' },
        });
        result.allocations = history ? rows.map((row) => ({ ...row, historyReason: historyReason(row) })) : rows;
        break;
      }
      case 'requests':
        result.requests = await this.prisma.assetRequest.findMany({
          where: scope ? { employeeId: { in: scope.employeeIds } } : undefined,
          orderBy: { createdAt: 'desc' },
        });
        break;
      case 'rentals':
        result.rentals = await this.prisma.assetRentalPayment.findMany({
          where: scope ? { asset: scope.assetWhere } : undefined,
          include: { asset: true }, orderBy: { periodMonth: 'desc' },
        });
        break;
      case 'mobile':
        result.mobile = await this.prisma.assetMobileSubscription.findMany({
          where: scope ? { OR: [{ employeeId: null }, { employeeId: { in: scope.employeeIds } }] } : undefined,
          include: { recharges: { orderBy: { billingMonth: 'desc' } } }, orderBy: { employeeName: 'asc' },
        });
        break;
      case 'repairs':
        result.repairs = await this.prisma.assetRepair.findMany({
          where: scope ? { asset: scope.assetWhere } : undefined,
          include: { asset: true }, orderBy: { reportedDate: 'desc' },
        });
        break;
      case 'activity':
        [result.imports, result.audit] = await Promise.all([
          // Workbook imports cover the whole company, so they are hidden while narrowed.
          scope ? Promise.resolve([]) : this.prisma.assetImportBatch.findMany({ orderBy: { createdAt: 'desc' }, take: 25 }),
          this.listAudit(user),
        ]);
        break;
      case 'registry':
      default: {
        const [assets, types] = await Promise.all([
          this.prisma.companyAsset.findMany({
            where: scope ? scope.assetWhere : undefined,
            include: { assetType: true, allocations: { where: { returned: false }, take: 1 } }, orderBy: { assetCode: 'asc' },
          }),
          this.prisma.assetType.findMany({ orderBy: { name: 'asc' } }),
        ]);
        result.assets = assets;
        result.types = types;
        // What the company holds of each kind, for the summary above the Registry (company-wide).
        result.stock = await loadStock(this.prisma, types).catch(() => []);
      }
    }
    return result;
  }

  /** Null for the whole company; otherwise the department's people and the matching asset filter. */
  private async departmentScope(user?: any): Promise<{ employeeIds: string[]; assetWhere: any } | null> {
    // Staging's top-bar department filter does not narrow Inventory: it always
    // shows the whole company. Narrowing (below) stays off until that is decided.
    if (!INVENTORY_FOLLOWS_DEPARTMENT_FILTER) return null;
    const departmentId = viewDepartmentOf(user);
    if (!departmentId) return null;
    const people = await this.prisma.user.findMany({ where: { departmentId }, select: { id: true } });
    const employeeIds = people.map((person) => person.id);
    return {
      employeeIds,
      assetWhere: {
        OR: [
          // Unassigned stock: no open allocation.
          { allocations: { none: { returned: false } } },
          { allocations: { some: { returned: false, employeeId: { in: employeeIds } } } },
        ],
      },
    };
  }

  /** An asset on an open asset form is handled by that form; the manual assign / return paths stay off it. */
  private async assertNotOnOpenForm(assetId: string) {
    const open = await this.prisma.assetFormItem.findFirst({ where: { assetId, active: true }, select: { form: { select: { formCode: true } } } });
    if (open) throw new BadRequestException(`This asset is on open asset form ${open.form.formCode}. Finish or cancel that form first.`);
  }

  private async audit(user: any, entityType: string, entityId: string, action: string, before?: any, after?: any, client: Prisma.TransactionClient | PrismaService = this.prisma) {
    await client.assetAuditEvent.create({ data: { actorId: user.id, actorName: user.name, entityType, entityId, action, before: before ?? undefined, after: after ?? undefined } });
  }

  /**
   * Company Employee IDs (e.g. OWN0012) for the people on allocation rows. An allocation keeps
   * the person's account id, not their Employee ID, so the export looks it up here.
   */
  async employeeCodes(userIds: Array<string | null | undefined>): Promise<Map<string, string>> {
    const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
    if (!ids.length) return new Map();
    const people = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, employeeId: true } });
    return new Map(people.filter((person) => person.employeeId).map((person) => [person.id, person.employeeId as string]));
  }

  /** Inventory audit trail; narrowed to the department's items and people under a top-bar department. */
  async listAudit(user?: any) {
    const scope = await this.departmentScope(user);
    if (!scope) return this.prisma.assetAuditEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
    const [assets, allocations, requests, mobile] = await Promise.all([
      this.prisma.companyAsset.findMany({ where: scope.assetWhere, select: { id: true } }),
      this.prisma.assetAllocation.findMany({ where: { employeeId: { in: scope.employeeIds } }, select: { id: true } }),
      this.prisma.assetRequest.findMany({ where: { employeeId: { in: scope.employeeIds } }, select: { id: true } }),
      this.prisma.assetMobileSubscription.findMany({ where: { employeeId: { in: scope.employeeIds } }, select: { id: true } }),
    ]);
    const entityIds = [...assets, ...allocations, ...requests, ...mobile].map((row) => row.id);
    return this.prisma.assetAuditEvent.findMany({
      where: { OR: [{ entityId: { in: entityIds } }, { actorId: { in: scope.employeeIds } }] },
      orderBy: { createdAt: 'desc' }, take: 200,
    });
  }

  async createType(user: any, body: any) {
    const name = String(body.name ?? '').trim().toUpperCase();
    if (!name) throw new BadRequestException('Asset type name is required.');
    const existing = await this.prisma.assetType.findUnique({ where: { name } });
    const codePrefix = cleanPrefix(body.codePrefix);
    const row = await this.prisma.assetType.upsert({
      where: { name },
      update: { isActive: body.isActive !== false, ...(codePrefix && { codePrefix }) },
      create: { name, isActive: body.isActive !== false, codePrefix },
    });
    await this.audit(user, 'ASSET_TYPE', row.id, existing ? 'REACTIVATED' : 'CREATED', existing ?? undefined, row);
    return row;
  }

  /**
   * HR records new stock (Register asset) as well as admins. isHR is a flag,
   * not a role, so it is read from the database rather than checked by @Roles.
   */
  /** HR (the isHR flag), admins and super admin; read from the database, not the token. */
  async assertCanRegister(user: any, doing = 'register assets') {
    const row = await this.prisma.user.findUnique({ where: { id: user?.id }, select: { id: true, name: true, isActive: true, isHR: true, role: { select: { name: true } } } });
    if (!row?.isActive || !(row.isHR || ['ADMIN', 'SUPER_ADMIN'].includes(row.role?.name ?? ''))) throw new ForbiddenException(`Only HR and admins can ${doing}.`);
    return { ...user, id: row.id, name: row.name.trim() };
  }

  /** Who may be named as "Issued by" on asset forms, and everyone who could be added. */
  async issuerSettings() {
    const [issuers, people] = await Promise.all([
      assetIssuers(this.prisma),
      this.prisma.user.findMany({ where: { isActive: true, isSystemAccount: false }, select: { id: true, name: true, email: true, role: { select: { name: true } }, department: { select: { name: true } } }, orderBy: { name: 'asc' } }),
    ]);
    return { issuers, people: people.map((p) => ({ id: p.id, name: p.name.trim(), email: p.email, role: p.role?.name ?? null, department: p.department?.name ?? null })) };
  }

  /** Admins and super admin choose the issuers. */
  async setIssuers(user: any, body: any) {
    const actor = await this.prisma.user.findUnique({ where: { id: user?.id }, select: { id: true, isActive: true, role: { select: { name: true } } } });
    if (!actor?.isActive || !['ADMIN', 'SUPER_ADMIN'].includes(actor.role?.name ?? '')) throw new ForbiddenException('Only admins can choose who issues assets.');
    const ids = Array.isArray(body?.userIds) ? body.userIds.map(String).slice(0, 20) : [];
    if (!ids.length) throw new BadRequestException('Choose at least one person.');
    const issuers = await saveAssetIssuers(this.prisma, ids, actor);
    await this.audit({ id: actor.id, name: user.name }, 'SETTING', 'assets.issuers', 'ISSUERS_CHANGED', undefined, { issuers: issuers.map((i) => i.name) });
    return { issuers };
  }

  /** The Asset ID a new asset of this type would get, for the Register asset form. */
  async nextCode(typeId: string | undefined) {
    const prefix = typeId ? await typePrefix(this.prisma, { id: typeId }) : null;
    return { prefix, assetCode: prefix ? await nextAssetCode(this.prisma, prefix) : null };
  }

  /**
   * Register an asset. Leave the Asset ID empty to get the next one for its
   * type (L-58, S-37 …); a typed ID is kept, and teaches a type with no prefix yet.
   */
  async createAsset(user: any, body: any) {
    const typedCode = String(body.assetCode ?? '').trim().toUpperCase();
    const { fields, brandModel, ownership } = this.readRegisterBasics(body);
    const assetTypeId = await this.resolveAssetType(this.prisma, user, body, typedCode);
    if (fields.specs) await this.assertTypeHasSpecs(assetTypeId);
    const prefix = assetTypeId ? await typePrefix(this.prisma, { id: assetTypeId }) : null;
    if (!typedCode && !prefix) throw new BadRequestException('This asset type has no Asset ID prefix yet. Type the Asset ID, like L-58; Apex will use its letters for the next ones.');
    if (typedCode && !prefix && assetTypeId) {
      const learned = prefixOf(typedCode);
      if (learned) await this.prisma.assetType.update({ where: { id: assetTypeId }, data: { codePrefix: learned } });
    }
    // Two people registering at once can be handed the same next number: try the following one.
    for (let attempt = 0; ; attempt += 1) {
      const assetCode = typedCode || await nextAssetCode(this.prisma, prefix as string);
      try {
        return await this.registerAsset(user, body, { assetCode, brandModel, ownership, assetTypeId, fields });
      } catch (error) {
        const taken = error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
        if (taken && typedCode) throw new ConflictException(`${typedCode} is already in Apex. Leave the Asset ID empty to get the next free one.`);
        if (!taken || attempt >= 4) throw error;
      }
    }
  }

  private async registerAsset(user: any, body: any, { assetCode, brandModel, ownership, assetTypeId, fields }: { assetCode: string; brandModel: string; ownership: string; assetTypeId: string | null; fields: RegisterFieldValues }) {
    const status = checkStatusChange(null, body.status ?? 'AVAILABLE', 'create');
    const row = await this.prisma.companyAsset.create({ data: this.newAssetData(body, { assetCode, brandModel, ownership, assetTypeId, fields, status }), include: { assetType: true } });
    await this.audit(user, 'ASSET', row.id, 'CREATED', undefined, row);
    return row;
  }

  /** The columns of a new asset, the same for single and bulk add. */
  private newAssetData(body: any, { assetCode, brandModel, ownership, assetTypeId, fields, status }: { assetCode: string; brandModel: string; ownership: string; assetTypeId: string | null; fields: RegisterFieldValues; status: string }) {
    return {
      assetCode, brandModel, ownership, assetTypeId,
      // The older columns keep being filled: a typed value wins, else the new field's.
      specification: (clean(body.specification) as string | null) ?? specsText(fields.specs),
      modelNumber: (clean(body.modelNumber) as string | null) ?? fields.serialNumber ?? null,
      brand: fields.brand ?? null, model: fields.model ?? null, serialNumber: fields.serialNumber ?? null,
      specs: specsColumn(fields.specs ?? null), warrantyEndsOn: fields.warrantyEndsOn ?? null,
      condition: fields.condition ?? null, entityName: fields.entityName ?? null,
      vendorName: clean(body.vendorName) as string | null, acquisitionDate: date(body.acquisitionDate),
      vendorReturnDate: date(body.vendorReturnDate), purchaseCost: clean(body.purchaseCost) as any,
      monthlyRent: clean(body.monthlyRent) as any, status,
      chargerIncluded: bool(body.chargerIncluded), notes: clean(body.notes) as string | null,
    };
  }

  /**
   * Bulk add (Block 7 item 7): 1 to 50 identical items, each with its own
   * automatic Asset ID. Same fields and rules as createAsset, plus count and an
   * optional serialNumbers list (one per item). count 1 is exactly createAsset.
   * Several items are written in one transaction (all or nothing) with
   * consecutive codes; a clash with someone adding at the same moment (P2002 on
   * assetCode) rolls it back and retries with fresh numbers, as createAsset does.
   * One CREATED audit event per item, sharing a batch marker in metadata.
   */
  async createAssets(user: any, body: any): Promise<{ batchId: string | null; count: number; assets: Array<{ id: string; assetCode: string }> }> {
    const count = readBulkCount(body?.count);
    const rawSerials = body?.serialNumbers;
    const single = { ...(body ?? {}) };
    delete single.count;
    delete single.serialNumbers;
    if (count === 1) {
      if (rawSerials !== undefined && rawSerials !== null) single.serialNumber = readSerialNumbers(rawSerials, 1)[0];
      const row = await this.createAsset(user, single);
      return { batchId: null, count: 1, assets: [{ id: row.id, assetCode: row.assetCode }] };
    }
    if (single.giveTo !== undefined || single.employeeId !== undefined) throw new BadRequestException('“Give to” works for one item at a time. Add the items, then give each one from its row.');
    if (String(single.assetCode ?? '').trim()) throw new BadRequestException('Apex gives each item its own Asset ID when adding more than one. Leave Asset ID empty.');
    if (String(single.serialNumber ?? '').trim() || String(single.modelNumber ?? '').trim()) throw new BadRequestException('With more than one item, give each its own serial number (one per line), or leave them empty.');
    delete single.serialNumber;
    delete single.modelNumber;
    const serials = readSerialNumbers(rawSerials, count);
    const { fields, brandModel, ownership } = this.readRegisterBasics(single);
    const status = checkStatusChange(null, single.status ?? 'AVAILABLE', 'create');
    const batchId = randomUUID();
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const assetTypeId = await this.resolveAssetType(tx, user, single, '');
          if (fields.specs) await this.assertTypeHasSpecs(assetTypeId, tx);
          const prefix = assetTypeId ? await typePrefix(tx, { id: assetTypeId }) : null;
          if (!prefix) throw new BadRequestException('This asset type has no Asset ID prefix yet. Add one item with a typed Asset ID, like L-58, then add the rest together.');
          await this.assertSerialsFree(tx, serials);
          const codes = consecutiveCodes(await nextAssetCode(tx, prefix), count);
          const assets: Array<{ id: string; assetCode: string }> = [];
          for (const [i, assetCode] of codes.entries()) {
            const data = this.newAssetData(single, { assetCode, brandModel, ownership, assetTypeId, fields: { ...fields, serialNumber: serials[i] }, status });
            const row = await tx.companyAsset.create({ data, include: { assetType: true } });
            await tx.assetAuditEvent.create({ data: { actorId: user.id, actorName: user.name, entityType: 'ASSET', entityId: row.id, action: 'CREATED', after: row as any, metadata: { batchId, batchSize: count, position: i + 1 } } });
            assets.push({ id: row.id, assetCode: row.assetCode });
          }
          return { batchId, count, assets };
        }, { timeout: 30_000 });
      } catch (error) {
        const taken = error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
        if (!taken || attempt >= 4) throw error;
      }
    }
  }

  /** The fields every register path needs: register fields, brand/model and owned/rented. */
  private readRegisterBasics(body: any) {
    const fields = readRegisterFields(body);
    // Brand and model, when given, also fill the older brandModel column ("Brand Model").
    const brandModel = joinBrandModel(fields.brand, fields.model) ?? String(body.brandModel ?? '').trim();
    const ownership = String(body.ownership ?? '').toUpperCase();
    if (!brandModel || !['OWNED', 'RENTED'].includes(ownership)) throw new BadRequestException('Brand/model and owned/rented are required.');
    return { fields, brandModel, ownership };
  }

  /** The asset type: the chosen one, or a new type by name (created or reactivated) with its ID prefix. */
  private async resolveAssetType(client: Prisma.TransactionClient | PrismaService, user: any, body: any, typedCode: string): Promise<string | null> {
    const customTypeName = String(body.assetTypeName ?? '').trim().toUpperCase();
    if (!customTypeName) return clean(body.assetTypeId) as string | null;
    const codePrefix = cleanPrefix(body.codePrefix) ?? (typedCode ? prefixOf(typedCode) : null);
    const existingType = await client.assetType.findUnique({ where: { name: customTypeName } });
    const assetType = await client.assetType.upsert({
      where: { name: customTypeName },
      update: { isActive: true, ...(codePrefix && !existingType?.codePrefix && { codePrefix }) },
      create: { name: customTypeName, isActive: true, codePrefix },
    });
    if (!existingType) await this.audit(user, 'ASSET_TYPE', assetType.id, 'CREATED', undefined, assetType, client);
    return assetType.id;
  }

  /** A batch's serial numbers must not already be on another asset (serial number, or the older modelNumber column). */
  private async assertSerialsFree(client: Prisma.TransactionClient, serials: Array<string | null>) {
    const given = serials.filter((s): s is string => !!s);
    if (!given.length) return;
    const taken = await client.companyAsset.findFirst({
      where: { OR: given.flatMap((s) => [{ serialNumber: { equals: s, mode: 'insensitive' as const } }, { modelNumber: { equals: s, mode: 'insensitive' as const } }]) },
      select: { assetCode: true, serialNumber: true, modelNumber: true },
    });
    if (taken) {
      const serial = given.find((s) => [taken.serialNumber, taken.modelNumber].some((v) => v?.toUpperCase() === s.toUpperCase())) ?? 'A serial number';
      throw new ConflictException(`${serial} is already on ${taken.assetCode}. Check the serial numbers.`);
    }
  }

  async updateAsset(user: any, id: string, body: any) {
    const before = await this.prisma.companyAsset.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Asset not found.');
    if (body.assetCode !== undefined && !String(body.assetCode).trim()) throw new BadRequestException('Asset ID can’t be empty.');
    if (body.brandModel !== undefined && !String(body.brandModel).trim()) throw new BadRequestException('Brand / model can’t be empty.');
    if (body.ownership !== undefined && !['OWNED', 'RENTED'].includes(String(body.ownership).toUpperCase())) throw new BadRequestException('Choose Owned or Rented.');
    // Who holds an asset is set by Assign, Return and asset forms; sold and lost only by Retire (asset-states.ts).
    const statusChanged = body.status !== undefined && String(body.status).trim().toUpperCase() !== before.status;
    if (statusChanged) checkStatusChange(before.status, body.status, 'edit', before.assetCode);
    // Back from scrapped / returned to the vendor: the retirement no longer applies (the audit trail keeps it).
    const unretire = statusChanged && hasLeftCompany(before.status) && before.retiredAt ? { retiredAt: null, retiredById: null, retiredReason: null } : {};
    const fields = readRegisterFields(body);
    if (fields.specs) await this.assertTypeHasSpecs(body.assetTypeId !== undefined ? clean(body.assetTypeId) as string | null : before.assetTypeId);
    // "+ New type": the typed name is added as a type (or found, if Apex has it).
    const newTypeId = String(body.assetTypeName ?? '').trim() ? await this.resolveAssetType(this.prisma, user, body, '') : undefined;
    const row = await this.prisma.companyAsset.update({ where: { id }, data: {
      ...this.registerFieldData(before, body, fields),
      ...(body.assetCode !== undefined && { assetCode: String(body.assetCode).trim().toUpperCase() }),
      ...(body.brandModel !== undefined && { brandModel: String(body.brandModel).trim() }),
      ...(newTypeId ? { assetTypeId: newTypeId } : body.assetTypeId !== undefined && { assetTypeId: clean(body.assetTypeId) as string | null }),
      ...(body.specification !== undefined && { specification: clean(body.specification) as string | null }),
      ...(body.modelNumber !== undefined && { modelNumber: clean(body.modelNumber) as string | null }),
      ...(body.ownership !== undefined && { ownership: String(body.ownership).toUpperCase() }),
      ...(body.vendorName !== undefined && { vendorName: clean(body.vendorName) as string | null }),
      ...(body.acquisitionDate !== undefined && { acquisitionDate: date(body.acquisitionDate) }),
      ...(body.vendorReturnDate !== undefined && { vendorReturnDate: date(body.vendorReturnDate) }),
      ...(body.purchaseCost !== undefined && { purchaseCost: money(body.purchaseCost) }),
      ...(body.monthlyRent !== undefined && { monthlyRent: money(body.monthlyRent) }),
      ...(body.status !== undefined && { status: String(body.status).trim().toUpperCase() }),
      ...unretire,
      ...(body.chargerIncluded !== undefined && { chargerIncluded: bool(body.chargerIncluded) }),
      ...(body.notes !== undefined && { notes: clean(body.notes) as string | null }),
    }, include: { assetType: true } }).catch(error => rethrowTaken(error, 'That Asset ID is already used by another asset.'));
    await this.audit(user, 'ASSET', id, 'UPDATED', before, row);
    return row;
  }

  /** Structured specs are kept only for types marked hasSpecs (laptops, desktops). */
  private async assertTypeHasSpecs(assetTypeId: string | null, client: Prisma.TransactionClient | PrismaService = this.prisma) {
    const type = assetTypeId ? await client.assetType.findUnique({ where: { id: assetTypeId }, select: { hasSpecs: true } }) : null;
    if (!type?.hasSpecs) throw new BadRequestException('This asset type has no specs. Use Specification instead.');
  }

  /**
   * Mark an item missing (Block 7 item 2): the date it went missing (required,
   * not in the future) and an optional last-seen note. Its status is kept: a
   * missing item may still be on someone's name. HR or admins (the controller checks).
   */
  async markMissing(actor: { id: string; name: string }, id: string, body: unknown) {
    const dto = readStatusBody(MarkMissingDto, body);
    // "Today" is the company's business date (TVAService), not the UTC date: at 00:30 IST it is already the new day.
    if (dto.missingSince > this.tva.companyToday()) throw new BadRequestException('The date it went missing can’t be in the future.');
    const before = await this.prisma.companyAsset.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Asset not found.');
    if (hasLeftCompany(before.status)) throw new ConflictException(`${before.assetCode} has already left the company (${statusWords(before.status)}).`);
    const lastSeenNote = dto.lastSeenNote ?? null;
    const row = await this.prisma.companyAsset.update({ where: { id }, data: { missingSince: dateColumn(dto.missingSince), lastSeenNote }, include: { assetType: true } });
    await this.audit(actor, 'ASSET', id, 'MARKED_MISSING', { missingSince: dayOf(before.missingSince), lastSeenNote: before.lastSeenNote }, { missingSince: dto.missingSince, lastSeenNote });
    return row;
  }

  /**
   * Found again: clears the missing date and the last-seen note (the audit trail
   * keeps them). An optional note (where it turned up) goes into the item's story.
   */
  async markFound(actor: { id: string; name: string }, id: string, body?: unknown) {
    const dto = readStatusBody(MarkFoundDto, body);
    const note = dto.note ?? null;
    const before = await this.prisma.companyAsset.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Asset not found.');
    if (!before.missingSince) throw new ConflictException(`${before.assetCode} is not marked missing.`);
    const row = await this.prisma.companyAsset.update({ where: { id }, data: { missingSince: null, lastSeenNote: null }, include: { assetType: true } });
    await this.audit(actor, 'ASSET', id, 'FOUND', { missingSince: dayOf(before.missingSince), lastSeenNote: before.lastSeenNote }, { missingSince: null, lastSeenNote: null, note });
    return row;
  }

  /**
   * Retire an item with a reason: scrapped, sold, lost or returned to the vendor.
   * It leaves the active register but stays in History with who retired it,
   * when and why. An item someone still holds is refused (409): return it first.
   * The status is written only if it is still what was checked, so an
   * assignment made at the same moment is not overwritten.
   */
  async retireAsset(actor: { id: string; name: string }, id: string, body: unknown) {
    const dto = readStatusBody(RetireAssetDto, body);
    const before = await this.prisma.companyAsset.findUnique({ where: { id }, include: { allocations: { where: { returned: false }, select: { employeeName: true }, take: 1 } } });
    if (!before) throw new NotFoundException('Asset not found.');
    const holder = before.allocations?.[0]?.employeeName?.trim();
    if (holder && !hasLeftCompany(before.status)) throw new ConflictException(`${before.assetCode} is still with ${holder}. Return it first, then retire it.`);
    const status = checkStatusChange(before.status, dto.status, 'retire', before.assetCode);
    const open = await this.prisma.assetFormItem.findFirst({ where: { assetId: id, active: true }, select: { form: { select: { formCode: true } } } });
    if (open) throw new ConflictException(`${before.assetCode} is on open asset form ${open.form.formCode}. Finish or cancel that form first, then retire it.`);
    const retiredAt = new Date();
    const data = {
      status, retiredAt, retiredById: actor.id, retiredReason: dto.reason,
      ...(status === 'RETURNED_TO_VENDOR' && !before.vendorReturnDate && { vendorReturnDate: dateColumn(retiredAt.toISOString().slice(0, 10)) }),
    };
    const written = await this.prisma.companyAsset.updateMany({ where: { id, status: before.status }, data });
    if (!written.count) throw new ConflictException(`${before.assetCode} changed while you were retiring it. Refresh the page.`);
    await this.audit(actor, 'ASSET', id, 'RETIRED', { status: before.status }, { status, retiredAt: retiredAt.toISOString(), retiredById: actor.id, retiredReason: dto.reason });
    return this.prisma.companyAsset.findUnique({ where: { id }, include: { assetType: true } });
  }

  /**
   * The register fields an edit sent, and the older columns they fill: brandModel
   * from brand + model (what is not sent keeps its saved value), modelNumber from
   * the serial number and specification from the specs, unless those were sent too.
   * Spread before the older fields, so a typed older value still wins.
   */
  private registerFieldData(before: any, body: any, fields: RegisterFieldValues) {
    const data: Record<string, unknown> = {};
    for (const key of ['brand', 'model', 'serialNumber', 'warrantyEndsOn', 'condition', 'entityName'] as const) if (key in fields) data[key] = fields[key];
    if ('specs' in fields) data.specs = specsColumn(fields.specs ?? null);
    if ('brand' in fields || 'model' in fields) {
      const joined = joinBrandModel('brand' in fields ? fields.brand : before.brand, 'model' in fields ? fields.model : before.model);
      if (joined && body.brandModel === undefined) data.brandModel = joined;
    }
    if ('serialNumber' in fields && body.modelNumber === undefined) data.modelNumber = fields.serialNumber ?? null;
    if (fields.specs && body.specification === undefined) data.specification = specsText(fields.specs);
    return data;
  }

  async createAllocation(user: any, body: any) {
    if (!body.assetId || !String(body.employeeName ?? '').trim() || !body.fromDate) throw new BadRequestException('Asset, employee name and from date are required.');
    const active = await this.prisma.assetAllocation.findFirst({ where: { assetId: body.assetId, returned: false } });
    if (active) throw new BadRequestException('This asset already has an active allocation.');
    const target = await this.prisma.companyAsset.findUnique({ where: { id: body.assetId }, select: { assetCode: true, status: true } });
    if (target && hasLeftCompany(target.status)) throw new BadRequestException(leftCompanyMessage(target.assetCode));
    await this.assertNotOnOpenForm(body.assetId);
    const row = await this.prisma.$transaction(async tx => {
      const created = await tx.assetAllocation.create({ data: {
        assetId: body.assetId, employeeId: clean(body.employeeId) as string | null, employeeName: String(body.employeeName).trim(),
        branch: clean(body.branch) as string | null, fromDate: date(body.fromDate)!, toDate: date(body.toDate),
        conditionAtIssue: clean(body.conditionAtIssue) as string | null, hodManagerName: clean(body.hodManagerName) as string | null,
        accessories: body.accessories ?? undefined, workflowStatus: String(body.workflowStatus ?? 'ACTIVE_ASSIGNMENT'), remarks: clean(body.remarks) as string | null,
      }, include: { asset: true } });
      await tx.companyAsset.update({ where: { id: body.assetId }, data: { status: 'ALLOCATED' } });
      return created;
    });
    await this.audit(user, 'ALLOCATION', row.id, 'CREATED', undefined, row);
    return row;
  }

  async returnAllocation(user: any, id: string, body: any) {
    const before = await this.prisma.assetAllocation.findUnique({ where: { id }, include: { asset: true } });
    if (!before) throw new NotFoundException('Allocation not found.');
    if (before.returned) throw new BadRequestException('This allocation is already closed.');
    await this.assertNotOnOpenForm(before.assetId);
    const needsRepair = bool(body.needsRepair);
    const returnedAt = date(body.toDate) ?? new Date();
    const row = await this.prisma.$transaction(async tx => {
      const updated = await tx.assetAllocation.update({ where: { id }, data: {
        returned: true, toDate: returnedAt, conditionAtReturn: clean(body.conditionAtReturn) as string | null,
        repairingCost: clean(body.repairingCost) as any, repairingDate: date(body.repairingDate), workflowStatus: 'CLOSED', remarks: clean(body.remarks) as string | null,
      }, include: { asset: true } });
      await tx.companyAsset.update({ where: { id: before.assetId }, data: { status: needsRepair ? 'IN_REPAIR' : 'AVAILABLE' } });
      if (needsRepair) {
        await tx.assetRepair.create({ data: {
          assetId: before.assetId,
          brand: before.asset.brandModel,
          specification: before.asset.specification,
          issues: String(clean(body.conditionAtReturn) ?? clean(body.remarks) ?? 'Returned asset requires repair or inspection.'),
          reportedDate: returnedAt,
          repairingDate: date(body.repairingDate),
          estimatedCost: clean(body.repairingCost) as any,
          status: 'REPORTED',
          remarks: clean(body.remarks) as string | null,
        } });
      }
      return updated;
    });
    await this.audit(user, 'ALLOCATION', id, 'RETURNED', before, row);
    return row;
  }

  async listUserAllocations(requester: any, userId: string) {
    return this.personAllocations(requester, userId, false);
  }

  /**
   * Assets a person has returned, newest first: the full record that stays on
   * the profile of an inactive or archived person too.
   */
  async listUserAssetHistory(requester: any, userId: string) {
    return this.personAllocations(requester, userId, true);
  }

  /**
   * Who may read a person's assets on their profile: the person, Admin, Super Admin,
   * or HR (decision 9, 27 Nov). HR is the isHR flag on the account, not a role, so it
   * is read from the database like assertCanRegister does.
   */
  async assertCanReadPersonAssets(requester: any, userId: string, message: string) {
    if (requester?.id && requester.id === userId) return;
    if (['ADMIN', 'SUPER_ADMIN'].includes(requester?.role?.name ?? requester?.role)) return;
    const row = requester?.id
      ? await this.prisma.user.findUnique({ where: { id: requester.id }, select: { isActive: true, isHR: true } })
      : null;
    if (!row?.isActive || !row.isHR) throw new ForbiddenException(message);
  }

  private async personAllocations(requester: any, userId: string, returned: boolean) {
    await this.assertCanReadPersonAssets(requester, userId, 'You can only view assets assigned to your own profile.');
    const employee = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, employeeId: true, name: true, email: true } });
    if (!employee) throw new NotFoundException('Employee not found.');
    const [users, allocations] = await Promise.all([
      this.prisma.user.findMany({ select: { id: true, employeeId: true, name: true, email: true } }),
      this.prisma.assetAllocation.findMany({
        where: { returned },
        include: { asset: { include: { assetType: true } } },
        orderBy: returned ? [{ toDate: { sort: 'desc', nulls: 'last' } }, { fromDate: 'desc' }] : { fromDate: 'desc' },
      }),
    ]);

    // Only a confirmed holder or an exact employee-ID match (owner, 14 Dec 2026): a name alone is never enough here.
    return allocations.filter(allocation => employeeSeesAsHolder(resolveHolder(allocation, users), employee.id));
  }

  async createRepair(user: any, body: any) {
    if (!String(body.brand ?? '').trim() || !String(body.issues ?? '').trim()) throw new BadRequestException('Laptop brand and issue are required.');
    const row = await this.prisma.assetRepair.create({ data: {
      assetId: clean(body.assetId) as string | null, brand: String(body.brand).trim(), specification: clean(body.specification) as string | null,
      issues: String(body.issues).trim(), reportedDate: date(body.reportedDate) ?? new Date(), repairingDate: date(body.repairingDate),
      expectedCompletionDate: date(body.expectedCompletionDate), estimatedCost: clean(body.estimatedCost) as any,
      status: String(body.status ?? 'REPORTED').toUpperCase(), repairVendor: clean(body.repairVendor) as string | null, remarks: clean(body.remarks) as string | null,
    }, include: { asset: true } });
    if (row.assetId) await this.prisma.companyAsset.update({ where: { id: row.assetId }, data: { status: 'IN_REPAIR' } });
    await this.audit(user, 'REPAIR', row.id, 'CREATED', undefined, row);
    return row;
  }

  async createRequest(user: any, body: any) {
    const allowedTypes = ['ASSET_REQUEST', 'ASSET_RETURN', 'ASSET_REPLACEMENT', 'MULTIPLE_ASSETS', 'ASSET_REPAIR', 'ASSET_DAMAGE', 'OTHER'];
    const requestType = String(body.requestType ?? 'ASSET_REQUEST').trim().toUpperCase();
    if (!allowedTypes.includes(requestType)) throw new BadRequestException('Choose a valid asset request type.');
    if (!String(body.reason ?? '').trim()) throw new BadRequestException('Request details are required.');
    const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(user?.role?.name);
    const requestedItems = Array.isArray(body.requestedItems) ? body.requestedItems.slice(0, 25).map((item: any) => ({
      assetType: clean(item?.assetType), assetCode: clean(item?.assetCode), assetId: clean(item?.assetId),
      quantity: Math.max(1, Math.min(50, Number(item?.quantity) || 1)), notes: clean(item?.notes),
    })).filter((item: any) => item.assetType || item.assetCode || item.assetId) : [];
    const requestedAssetType = clean(body.requestedAssetType) as string | null;
    if (['ASSET_REQUEST', 'ASSET_REPLACEMENT', 'MULTIPLE_ASSETS'].includes(requestType) && !requestedAssetType && !requestedItems.length) {
      throw new BadRequestException('Add at least one requested asset or asset type.');
    }
    const requestCode = `AR-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const row = await this.prisma.assetRequest.create({ data: {
      requestCode, requestType, employeeId: isAdmin ? clean(body.employeeId) as string | null : (user.employeeId ?? user.id),
      employeeName: isAdmin && clean(body.employeeName) ? String(body.employeeName).trim() : user.name,
      department: clean(body.department) as string | null ?? user.department?.name ?? null,
      branch: clean(body.branch) as string | null ?? user.workLocation ?? user.userLocation ?? null,
      managerName: clean(body.managerName) as string | null ?? user.reportingManager ?? null,
      requestedAssetType, requestedItems: requestedItems.length ? requestedItems : undefined,
      linkedAssetId: clean(body.linkedAssetId) as string | null, reason: String(body.reason).trim(),
      priority: String(body.priority ?? 'MEDIUM').toUpperCase(), requiredByDate: date(body.requiredByDate),
    } });
    await this.audit(user, 'REQUEST', row.id, 'CREATED', undefined, row);
    return row;
  }

  listMyRequests(user: any) {
    return this.prisma.assetRequest.findMany({
      where: { employeeId: { in: [user.employeeId, user.id].filter(Boolean) } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateRequest(user: any, id: string, body: any) {
    const before = await this.prisma.assetRequest.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Request not found.');
    if (before.ticketId && body.status !== undefined) throw new BadRequestException('Approve or reject asset tickets on the ticket, so the reason is recorded and the employee is told.');
    const row = await this.prisma.assetRequest.update({ where: { id }, data: {
      ...(body.status !== undefined && { status: String(body.status).toUpperCase() }),
      ...(body.adminOwner !== undefined && { adminOwner: clean(body.adminOwner) as string | null }),
      ...(body.managerRemark !== undefined && { managerRemark: clean(body.managerRemark) as string | null }),
      ...(body.adminRemark !== undefined && { adminRemark: clean(body.adminRemark) as string | null }),
    } });
    await this.audit(user, 'REQUEST', id, 'UPDATED', before, row);
    return row;
  }

  async updateRental(user: any, id: string, body: any) {
    const before = await this.prisma.assetRentalPayment.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Rental record not found.');
    const fields = pick(body, {
      periodMonth: (v) => { const d = date(v); if (!d || Number.isNaN(d.getTime())) throw new BadRequestException('Choose the month.'); d.setUTCDate(1); return d; },
      employeeName: text, branch: text, vendorName: text, specification: text, modelName: text,
      monthlyRent: (v) => { const n = money(v); if (n === null) throw new BadRequestException('Monthly rent can’t be empty.'); return n; },
      approvedBy: text, paid: bool,
    });
    const row = await this.prisma.assetRentalPayment.update({ where: { id }, data: fields, include: { asset: true } })
      .catch(error => rethrowTaken(error, 'This asset already has a rental record for that month.'));
    await this.audit(user, 'RENTAL_PAYMENT', id, 'UPDATED', before, row);
    return row;
  }

  async updateRepair(user: any, id: string, body: any) {
    const before = await this.prisma.assetRepair.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Repair record not found.');
    const status = body.status !== undefined ? String(body.status).toUpperCase() : undefined;
    if (status && !REPAIR_STATUSES.includes(status)) throw new BadRequestException('Choose a valid repair status.');
    const fields = pick(body, {
      brand: required('Company / brand'), specification: text, issues: required('Issues'),
      reportedDate: (v) => date(v) ?? before.reportedDate, repairingDate: date, expectedCompletionDate: date, completedDate: date,
      estimatedCost: money, finalCost: money, repairVendor: text, outcome: text, responsibility: text, remarks: text,
    });
    const row = await this.prisma.assetRepair.update({ where: { id }, data: {
      ...fields, ...(status && { status }),
      ...(status === 'COMPLETED' && !before.completedDate && { completedDate: date(body.completedDate) ?? new Date() }),
    }, include: { asset: true } });
    if (row.assetId && status === 'COMPLETED') await this.prisma.companyAsset.update({ where: { id: row.assetId }, data: { status: 'AVAILABLE' } });
    await this.audit(user, 'REPAIR', id, 'UPDATED', before, row);
    return row;
  }

  async updateMobile(user: any, id: string, body: any) {
    const before = await this.prisma.assetMobileSubscription.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Mobile/SIM record not found.');
    const fields = pick(body, {
      employeeName: required('Employee'), branch: text, model: text, simProvider: required('SIM provider'), phoneNumber: required('Assigned number'),
      plan: text, amount: money, frequency: (v) => String(v ?? '').trim().toUpperCase() || 'MONTHLY', lastRechargeDate: date, dueDate: date,
      status: (v) => { const s = String(v ?? '').toUpperCase(); if (!['ACTIVE', 'INACTIVE'].includes(s)) throw new BadRequestException('Choose Active or Inactive.'); return s; },
    });
    const row = await this.prisma.assetMobileSubscription.update({ where: { id }, data: fields })
      .catch(error => rethrowTaken(error, 'That number is already on another Mobile & SIM record.'));
    await this.audit(user, 'MOBILE_SUBSCRIPTION', id, 'UPDATED', before, row);
    return row;
  }

  async createRecharge(user: any, id: string, body: any) {
    const subscription = await this.prisma.assetMobileSubscription.findUnique({ where: { id } });
    if (!subscription) throw new NotFoundException('Mobile/SIM record not found.');
    const billingMonth = date(body.billingMonth);
    if (!billingMonth || clean(body.amount) === null) throw new BadRequestException('Billing month and amount are required.');
    billingMonth.setUTCDate(1);
    const row = await this.prisma.$transaction(async tx => {
      const recharge = await tx.assetMobileRecharge.upsert({ where: { subscriptionId_billingMonth: { subscriptionId: id, billingMonth } }, update: {
        rechargeDate: date(body.rechargeDate), dueDate: date(body.dueDate), plan: clean(body.plan) as string | null, amount: body.amount,
      }, create: { subscriptionId: id, billingMonth, rechargeDate: date(body.rechargeDate), dueDate: date(body.dueDate), plan: clean(body.plan) as string | null, amount: body.amount } });
      await tx.assetMobileSubscription.update({ where: { id }, data: { lastRechargeDate: date(body.rechargeDate), dueDate: date(body.dueDate), plan: clean(body.plan) as string | null, amount: body.amount } });
      return recharge;
    });
    await this.audit(user, 'MOBILE_RECHARGE', row.id, 'RECORDED', undefined, row);
    return row;
  }
}
