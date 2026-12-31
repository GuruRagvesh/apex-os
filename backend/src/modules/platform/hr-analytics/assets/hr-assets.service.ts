import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { formatInTimeZone } from 'date-fns-tz';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { resolveHolder } from '../../../operations/assets/asset-holder-state';
import { ASSET_CONDITIONS, cleanSpecs, readEntityName } from '../../../operations/assets/asset-register-fields';
import { formPurposesFor, transferFormsMissing, KIND_OF_REQUEST_TYPE, managerWaiting, owedItems } from '../../../operations/assets/asset-ticket-rules';
import { holdText, loadHolds } from '../../../operations/assets/asset-ticket-cancel';
import { HrAccessService } from '../hr-access.service';
import { HrScopeService, type HrScope } from '../hr-scope.service';
import { addMonths } from '../people/hr-people.compute';
import {
  computeAssetsTab,
  earliestAddedMonth,
  monthEndOf,
  computeRegister,
  computeRequests,
  computeStory,
  registerCsv,
  type AllocIn,
  type AssetIn,
  type AssetWorld,
  type AuditIn,
  type Filters,
  type FormIn,
  type PersonIn,
  type RepairIn,
  type RequestIn,
} from './hr-assets.compute';
import { ACTIVE_FORM_STATUSES } from '../../../operations/assets/asset-form-statuses';
import { ASSET_ID, type AssetsFilterDto, type AssetsQueryDto, type AssetsRegisterQueryDto } from './hr-assets.dto';
import type { AssetCondition, AssetsCan, AssetSpecs, AssetsRegisterData, AssetsRequestsData, AssetStory, AssetsTabData } from './hr-assets.types';

type Scope = Exclude<HrScope, { kind: 'NONE' }>;

/** The dates picked can cover at most this many months. */
const MAX_MONTHS = 60;
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

const day = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);
const money = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
/** Only the spec keys the form writes, as text; null when none is recorded. */
const readSpecs = (v: unknown): AssetSpecs | null => cleanSpecs(v && typeof v === 'object' && !Array.isArray(v) ? (Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, x]) => typeof x === 'string')) as AssetSpecs) : null);
/** A condition outside the list (typed elsewhere) shows as not recorded rather than as a wrong label. */
const readCondition = (v: unknown): AssetCondition | null => {
  const s = typeof v === 'string' ? v.trim().toUpperCase() : '';
  return (ASSET_CONDITIONS as readonly string[]).includes(s) ? (s as AssetCondition) : null;
};

/**
 * HR Management -> Assets. Reads only, through the HR gate: the switch must be
 * on (404 otherwise) and the viewer must be in COMPANY scope (admin, super
 * admin or the HR flag). Managers and team leads get 403 until the manager step
 * of the schema proposal is approved. Every action on the page calls the
 * existing Inventory endpoints, which keep their own checks.
 */
@Injectable()
export class HrAssetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly access: HrAccessService,
    private readonly scopes: HrScopeService,
  ) {}

  async analytics(viewer: any, query: AssetsQueryDto = {}): Promise<AssetsTabData> {
    const scope = await this.gate(viewer);
    const today = this.tva.companyToday();
    const thisMonth = today.slice(0, 7);
    const [world, repairs, rents, audit] = await Promise.all([
      this.world(scope, today),
      this.repairs(),
      this.prisma.assetRentalPayment.findMany({ select: { assetId: true, periodMonth: true, monthlyRent: true } }),
      this.audit(),
    ]);
    // No dates picked = All time: every item counts, and the month charts run from the oldest item (at most MAX_MONTHS).
    const picked = !!(query.from || query.to);
    const allFrom = [earliestAddedMonth(world) ?? thisMonth, addMonths(thisMonth, -(MAX_MONTHS - 1))].sort().at(-1)!;
    const toMonth = query.to ?? thisMonth;
    const fromMonth = query.from ?? (picked ? [allFrom, toMonth].sort()[0] : allFrom);
    if (toMonth > thisMonth) throw new BadRequestException('to cannot be after this month');
    if (fromMonth > toMonth) throw new BadRequestException('from must be on or before to');
    if (fromMonth < addMonths(toMonth, -(MAX_MONTHS - 1))) throw new BadRequestException(`the range can be at most ${MAX_MONTHS} months`);
    return computeAssetsTab({
      ...world,
      fyStartMonth: this.tva.financialYearStartMonth(),
      fromMonth,
      toMonth,
      filters: this.filters(query),
      can: this.can(viewer),
      repairs,
      rents: rents.map((r: any) => ({ assetId: r.assetId, month: day(r.periodMonth)!.slice(0, 7), amount: Number(r.monthlyRent) })),
      audit,
      generatedAt: this.tva.now().toISOString(),
    });
  }

  async register(viewer: any, query: AssetsRegisterQueryDto = {}): Promise<AssetsRegisterData> {
    const scope = await this.gate(viewer);
    const world = await this.world(scope, this.tva.companyToday());
    return computeRegister(world, this.filters(query), query.view ?? 'asset', query.attention === '1', this.can(viewer), query.retired === '1');
  }

  /** The register as CSV: the rows the page shows (filters and "needs attention" applied). */
  async registerCsv(viewer: any, query: AssetsRegisterQueryDto = {}): Promise<{ filename: string; body: string }> {
    const data = await this.register(viewer, { ...query, view: 'asset' });
    return { filename: `asset-register-${this.tva.companyToday()}.csv`, body: registerCsv(data.assets) };
  }

  async requests(viewer: any, query: AssetsFilterDto = {}): Promise<AssetsRequestsData> {
    const scope = await this.gate(viewer);
    const world = await this.world(scope, this.tva.companyToday());
    const [requests, forms] = await Promise.all([
      this.prisma.assetRequest.findMany({
        where: {
          OR: [
            { decision: null, cancelledAt: null, status: { notIn: ['COMPLETED', 'CLOSED', 'REJECTED', 'CANCELLED', 'FULFILLED'] } },
            // Approved tickets still to hand over, however long ago they last changed.
            { ticketId: { not: null }, decision: { in: ['ACCEPTED', 'PARTIAL'] }, handedOverAt: null, cancelledAt: null, requestType: { in: ['ASSET_REQUEST', 'ASSET_REPLACEMENT', 'GIVE_TO_COLLEAGUE'] }, status: { notIn: ['COMPLETED', 'CLOSED', 'REJECTED', 'CANCELLED', 'FULFILLED'] } },
            { updatedAt: { gte: new Date(Date.now() - 120 * 86400000) } },
          ],
        },
        select: {
          id: true, requestCode: true, requestType: true, employeeId: true, employeeName: true, department: true, requestedAssetType: true, requestedItems: true, reason: true, createdAt: true, status: true, decision: true, ticketId: true,
          transferToUserId: true, lostOn: true, lostPlace: true, readyAt: true, handedOverAt: true, cancelledAt: true, cancelReason: true,
          managerId: true, managerName: true, managerDecision: true,
          _count: { select: { attachments: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      this.prisma.assetForm.findMany({
        where: { OR: [{ status: { in: [...ACTIVE_FORM_STATUSES] } }, { updatedAt: { gte: new Date(Date.now() - 120 * 86400000) } }] },
        select: { id: true, formCode: true, purpose: true, status: true, recipientName: true, recipientDepartment: true, sentAt: true, _count: { select: { items: true } } },
        orderBy: { sentAt: 'desc' },
        take: 300,
      }),
    ]);
    const users = world.people.map((p) => ({ id: p.id, name: p.name }));
    // The form sent for each request (asset_forms.assetRequestId): the newest open one, else the newest not cancelled.
    const requestIds = requests.map((r: any) => r.id);
    const linked = requestIds.length
      ? await this.prisma.assetForm.findMany({
          where: { assetRequestId: { in: requestIds }, status: { not: 'CANCELLED' } },
          select: { id: true, formCode: true, purpose: true, status: true, assetRequestId: true, sentAt: true },
          orderBy: { sentAt: 'desc' },
        })
      : [];
    const formOf = new Map<string, { id: string; code: string; status: string }>();
    for (const f of linked as any[]) {
      const have = formOf.get(f.assetRequestId);
      const open = ACTIVE_FORM_STATUSES.includes(f.status);
      if (!have || (open && !ACTIVE_FORM_STATUSES.includes(have.status))) formOf.set(f.assetRequestId, { id: f.id, code: f.formCode, status: f.status });
    }
    // Give to a colleague: the colleague's name from any account; null ("Not recorded") when gone.
    const transferIds = [...new Set(requests.map((r: any) => r.transferToUserId).filter((x: unknown): x is string => typeof x === 'string' && x.length > 0))];
    const colleagues = transferIds.length ? await this.prisma.user.findMany({ where: { id: { in: transferIds } }, select: { id: true, name: true } }) : [];
    const colleagueName = new Map(colleagues.map((u: any) => [u.id, String(u.name ?? '').trim() || null]));
    const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    const holds = await loadHolds(this.prisma, requests).catch(() => new Map());
    const reqs: RequestIn[] = requests.map((r: any) => {
      const holder = r.employeeId && users.some((u) => u.id === r.employeeId) ? r.employeeId : null;
      return {
        id: r.id,
        code: r.requestCode,
        kind: r.requestType,
        employeeId: holder,
        employeeName: r.employeeName,
        department: r.department,
        items: this.itemsText(r.requestedItems, r.requestedAssetType),
        reason: r.reason,
        raisedOn: this.dateOf(r.createdAt),
        status: r.status,
        decision: r.decision,
        ticketId: r.ticketId,
        transferTo: r.transferToUserId ? colleagueName.get(r.transferToUserId) ?? null : null,
        lostOn: day(r.lostOn),
        lostPlace: text(r.lostPlace),
        readyOn: r.readyAt ? this.dateOf(r.readyAt) : null,
        handedOverOn: r.handedOverAt ? this.dateOf(r.handedOverAt) : null,
        cancelledOn: r.cancelledAt ? this.dateOf(r.cancelledAt) : null,
        cancelReason: text(r.cancelReason),
        onHold: holds.get(r.id)?.hold ? holdText(holds.get(r.id)!.hold!) : null,
        photos: r._count?.attachments ?? 0,
        waitingForManager: managerWaiting(KIND_OF_REQUEST_TYPE[r.requestType], r) ? text(r.managerName) ?? 'Not recorded' : null,
        formPurposes: r.ticketId ? formPurposesFor(KIND_OF_REQUEST_TYPE[r.requestType]) : [],
        linkedForm: formOf.get(r.id) ?? null,
        transferForms: r.ticketId ? transferFormsMissing(KIND_OF_REQUEST_TYPE[r.requestType], r, (linked as any[]).filter((f) => f.assetRequestId === r.id)) : [],
        stillToGive: owedItems(Array.isArray(r.requestedItems) ? r.requestedItems : [], (linked as any[]).filter((f) => f.assetRequestId === r.id)).length > 0,
      };
    });
    const formRows: FormIn[] = forms.map((f: any) => ({ id: f.id, code: f.formCode, purpose: f.purpose, status: f.status, recipient: f.recipientName, department: f.recipientDepartment ?? null, sentOn: this.dateOf(f.sentAt), items: f._count.items }));
    return computeRequests(world, { requests: reqs, forms: formRows, can: this.can(viewer), filters: this.filters(query) });
  }

  async story(viewer: any, assetId: string): Promise<AssetStory> {
    const scope = await this.gate(viewer);
    if (!ASSET_ID.test(assetId)) throw new NotFoundException();
    const world = await this.world(scope, this.tva.companyToday());
    const [repairs, audit] = await Promise.all([this.repairs(assetId), this.audit(assetId)]);
    const story = computeStory(world, assetId, repairs, audit);
    if (!story) throw new NotFoundException('No such asset.');
    return story;
  }

  // ---------- reads ----------

  /** The switch must be on (404), and the viewer in COMPANY scope (403 for managers and team leads). */
  private async gate(viewer: any): Promise<Scope> {
    const scope = await this.access.assertTab(viewer, 'assets');
    if (scope.kind !== 'COMPANY') throw new ForbiddenException('Assets is for HR and admins until the manager step is approved.');
    return scope;
  }

  private can(viewer: any): AssetsCan {
    const role = typeof viewer?.role === 'string' ? viewer.role : viewer?.role?.name ?? '';
    // Everyone who reaches the tab is HR or an admin (company scope), so stock actions are open to all of them.
    return { register: true, stockActions: true, adminActions: ADMIN_ROLES.includes(role) };
  }

  /** Every header filter; an empty value means "all". */
  private filters(q: AssetsFilterDto): Filters {
    return {
      departmentId: q.departmentId || undefined,
      typeId: q.typeId || undefined,
      search: q.search || undefined,
      category: q.category || undefined,
      entity: q.entity || undefined,
      model: q.model || undefined,
      status: q.status || undefined,
      ownership: q.ownership || undefined,
      year: q.year || undefined,
      warranty: q.warranty || undefined,
      age: q.age || undefined,
      rent: q.rent || undefined,
      // The dates picked narrow the items to those added in them.
      addedFrom: q.from ? `${q.from}-01` : undefined,
      addedTo: q.to ? monthEndOf(q.to) : undefined,
    };
  }

  private async world(scope: Scope, today: string): Promise<AssetWorld> {
    const [assets, allocations, users, types, departments, openRepairs] = await Promise.all([
      this.prisma.companyAsset.findMany({
        select: {
          id: true, assetCode: true, assetTypeId: true, brandModel: true, specification: true, modelNumber: true, ownership: true, vendorName: true,
          brand: true, model: true, serialNumber: true, specs: true, warrantyEndsOn: true, condition: true, entityName: true,
          acquisitionDate: true, vendorReturnDate: true, rentRenewsOn: true, purchaseCost: true, monthlyRent: true, status: true, chargerIncluded: true, notes: true, createdAt: true, updatedAt: true,
          missingSince: true, lastSeenNote: true, retiredAt: true, retiredById: true, retiredReason: true,
          assetType: { select: { name: true } },
        },
      }),
      this.prisma.assetAllocation.findMany({
        select: { id: true, assetId: true, userId: true, employeeId: true, employeeName: true, fromDate: true, toDate: true, returned: true, workflowStatus: true, conditionAtReturn: true, createdAt: true, updatedAt: true },
      }),
      this.prisma.user.findMany({
        where: this.scopes.userWhere(scope),
        select: { id: true, name: true, employeeId: true, designation: true, isActive: true, joiningDate: true, lastWorkingDate: true, department: { select: { id: true, name: true } } },
      }),
      this.prisma.assetType.findMany({ select: { id: true, name: true, codePrefix: true, hasSpecs: true, category: true } }),
      this.prisma.department.findMany({ select: { id: true, name: true } }),
      this.prisma.assetRepair.findMany({ where: { completedDate: null, status: { notIn: ['COMPLETED', 'CANCELLED'] }, assetId: { not: null } }, select: { id: true, assetId: true }, orderBy: { reportedDate: 'desc' } }),
    ]);
    const people: PersonIn[] = users.map((u: any) => {
      const last = day(u.lastWorkingDate);
      const joins = day(u.joiningDate);
      const left = (last && last < today) || (!u.isActive && !(joins && joins > today)) ? last ?? today : null;
      return {
        id: u.id,
        name: String(u.name ?? '').trim(),
        departmentId: u.department?.id ?? null,
        departmentName: u.department?.name ?? null,
        designation: typeof u.designation === 'string' && u.designation.trim() ? u.designation.trim() : null,
        leftOn: left,
        leavesOn: last && last >= today ? last : null,
        joinsOn: joins && joins > today ? joins : null,
      };
    });
    const matchable = users.map((u: any) => ({ id: u.id, employeeId: u.employeeId, name: String(u.name ?? '') }));
    const allocs: AllocIn[] = allocations.map((x: any) => {
      const holder = resolveHolder(x, matchable);
      return {
      id: x.id,
      assetId: x.assetId,
      holderId: holder.userId,
      holderState: holder.state,
      employeeName: x.employeeName,
      fromDate: day(x.fromDate)!,
      toDate: day(x.toDate),
      returned: x.returned,
      workflowStatus: x.workflowStatus,
      conditionAtReturn: x.conditionAtReturn,
      createdOn: this.dateOf(x.createdAt),
      updatedOn: this.dateOf(x.updatedAt),
      };
    });
    const assetRows: AssetIn[] = assets.map((a: any) => ({
      id: a.id,
      code: a.assetCode,
      typeId: a.assetTypeId,
      typeName: a.assetType?.name ?? null,
      brandModel: a.brandModel,
      specification: a.specification,
      // The serial number; rows registered before the register fields kept it in modelNumber.
      serial: a.serialNumber ?? a.modelNumber,
      brand: a.brand ?? null,
      model: a.model ?? null,
      specs: readSpecs(a.specs),
      warrantyEndsOn: day(a.warrantyEndsOn),
      condition: readCondition(a.condition),
      entityName: readEntityName(a.entityName),
      ownership: a.ownership,
      vendor: a.vendorName,
      acquiredOn: day(a.acquisitionDate),
      vendorReturnOn: day(a.vendorReturnDate),
      rentRenewsOn: day(a.rentRenewsOn),
      cost: money(a.purchaseCost),
      rent: money(a.monthlyRent),
      status: a.status,
      chargerIncluded: a.chargerIncluded,
      notes: a.notes,
      createdOn: this.dateOf(a.createdAt),
      updatedOn: this.dateOf(a.updatedAt),
      missingSince: day(a.missingSince),
      lastSeenNote: typeof a.lastSeenNote === 'string' && a.lastSeenNote.trim() ? a.lastSeenNote.trim() : null,
      retiredOn: a.retiredAt ? this.dateOf(a.retiredAt) : null,
      retiredBy: null,
      retiredReason: typeof a.retiredReason === 'string' && a.retiredReason.trim() ? a.retiredReason.trim() : null,
    }));
    // Who retired an item: any account, even one outside the viewer's people list; "Not recorded" (null) when gone.
    const retiredIds = [...new Set(assets.map((a: any) => a.retiredById).filter((x: unknown): x is string => typeof x === 'string' && x.length > 0))];
    const retirers = retiredIds.length ? await this.prisma.user.findMany({ where: { id: { in: retiredIds } }, select: { id: true, name: true } }) : [];
    const retirerName = new Map(retirers.map((u: any) => [u.id, String(u.name ?? '').trim() || null]));
    for (const row of assetRows) {
      const a: any = assets.find((x: any) => x.id === row.id);
      row.retiredBy = a?.retiredById ? retirerName.get(a.retiredById) ?? null : null;
    }
    const repairOf = new Map<string, string>();
    for (const r of openRepairs as any[]) if (r.assetId && !repairOf.has(r.assetId)) repairOf.set(r.assetId, r.id);
    return { today, fyStartMonth: this.tva.financialYearStartMonth(), assets: assetRows, allocations: allocs, people, types, departments, openRepairs: repairOf };
  }

  private async repairs(assetId?: string): Promise<RepairIn[]> {
    const rows = await this.prisma.assetRepair.findMany({
      where: assetId ? { assetId } : undefined,
      select: { id: true, assetId: true, reportedDate: true, completedDate: true, expectedCompletionDate: true, finalCost: true, estimatedCost: true, status: true, problemCategory: true },
    });
    return rows.map((r: any) => ({ id: r.id, assetId: r.assetId, reportedOn: day(r.reportedDate)!, completedOn: day(r.completedDate), cost: money(r.finalCost ?? r.estimatedCost), status: r.status, expectedOn: day(r.expectedCompletionDate), problemCategory: typeof r.problemCategory === 'string' && r.problemCategory.trim() ? r.problemCategory.trim() : null }));
  }

  private async audit(entityId?: string): Promise<AuditIn[]> {
    const rows = await this.prisma.assetAuditEvent.findMany({
      where: entityId ? { entityId } : undefined,
      // The "after" values only for one item's story (missing date, retire reason); not for the 5000-row tab read.
      select: { actorName: true, action: true, entityType: true, entityId: true, createdAt: true, ...(entityId && { after: true }) },
      orderBy: { createdAt: 'desc' },
      take: entityId ? 200 : 5000,
    });
    return rows.map((e: any) => ({
      actor: String(e.actorName ?? '').trim() || 'Someone', action: e.action, entityType: e.entityType, entityId: e.entityId, on: this.dateOf(e.createdAt),
      ...(e.after && typeof e.after === 'object' && !Array.isArray(e.after) && { after: e.after as Record<string, unknown> }),
    }));
  }

  private itemsText(items: unknown, type: string | null): string {
    if (Array.isArray(items) && items.length) {
      return items
        .map((i: any) => (typeof i === 'string' ? i : [i?.quantity && Number(i.quantity) > 1 ? `${i.quantity} ×` : '', i?.type ?? i?.assetType ?? i?.name ?? ''].join(' ').trim()))
        .filter(Boolean)
        .join(', ');
    }
    return type ?? '';
  }

  private dateOf(at: Date): string {
    return formatInTimeZone(at, this.tva.companyTimezone(), 'yyyy-MM-dd');
  }
}
