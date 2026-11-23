import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { addDays, businessDateOf, dateOnly, financialYearPeriod, monthPeriod } from '../insights-period';
import { EMPTY_GROUP_LABEL } from '../insights-shared.definitions';
import type { Audience, InsightsEnvelope } from '../attendance/attendance-insights.types';
import { buildAssetsDashboard, type DashboardPerson } from './assets-dashboard';
import {
  NO_DEPARTMENT_FILTER,
  CHECK_ORDER,
  CHECK_WITH_HR,
  CHECK_WORDS,
  DEPARTMENT_CHECKS,
  DEPARTMENT_NOTE,
  REQUEST_KIND_ORDER,
  REQUEST_KIND_WORDS,
  REQUEST_WAITING,
  UNLINKED_NOTE,
  holderHasLeft,
  holderLink,
  itemState,
  kindLabel,
  ownershipOf,
  repairIsOpen,
  requestKind,
  toPaise,
  type CheckKind,
  type HolderLink,
  type ItemState,
  type RequestKind,
} from './assets.definitions';
import type { AssetsDashboardData, AssetsData, CheckRow, HolderItemRow, KindRow, RentMonth, RepairRow, RequestRow } from './assets-insights.types';

/** GET parameters of the Night Blue dashboard. departmentId 'none' = No department. */
export interface AssetsDashboardQuery {
  month?: string;
  departmentId?: string;
  personId?: string;
}

type OpenAllocation = { id: string; employeeId: string | null; employeeName: string; fromDate: Date; workflowStatus: string };
type AssetRow = {
  id: string;
  assetCode: string;
  brandModel: string;
  status: string;
  ownership: string;
  assetType: { name: string } | null;
  allocations: OpenAllocation[];
};
type PersonRow = {
  id: string;
  employeeId: string | null;
  name: string;
  isActive: boolean;
  lastWorkingDate: Date | null;
  department: { id: string; name: string } | null;
};
type RequestQueryRow = { id: string; requestType: string; employeeId: string | null; createdAt: Date };
type RepairQueryRow = { id: string; assetId: string | null; status: string; completedDate: Date | null; repairingDate: Date | null; reportedDate: Date };
type RentQueryRow = { periodMonth: Date; monthlyRent: { toString(): string } | string | number; paid: boolean };

const byName = (a: string | null, b: string | null) => (a ?? '￿').localeCompare(b ?? '￿', 'en', { sensitivity: 'base' });
const dayDiff = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/**
 * Dashboard 07 (Assets). Read-only: every method here only reads, straight
 * from the tables (no other service's method is called).
 *
 * Company view only (HR flag, admins). An admin's top-bar department narrows
 * the page to items held by that department's people, where the holder is a
 * real link to a person; hand-outs to a typed name or an unknown ID are left
 * out and counted aside. Spare items, repairs and rent belong to no
 * department, so they are shown only for the whole company.
 */
@Injectable()
export class AssetsInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  async overview(viewer: any, month?: string): Promise<InsightsEnvelope<AssetsData>> {
    const scope = await this.scopes.resolve(viewer);
    if (scope.audience !== 'COMPANY') throw new ForbiddenException('The assets overview is for HR and admins.');
    const period = monthPeriod(this.tva, month);
    if (period.isFuture) throw new BadRequestException('month cannot be in the future');
    const processing = await this.availability.processing();
    const audience: Audience = { kind: 'COMPANY', departmentId: scope.departmentId, currentReportsOnly: false };
    const departmentIds = scope.departmentId
      ? new Set((await this.prisma.user.findMany({ where: this.scopes.userFilter(scope), select: { id: true } })).map((u) => u.id))
      : null;
    return {
      processing,
      audience,
      generatedAt: this.tva.now().toISOString(),
      // Asset records do not depend on attendance processing: data is always sent.
      data: await this.build(period, departmentIds),
    };
  }

  /**
   * Dashboard 07 in the Night Blue layout: six KPIs, six charts, flags and
   * filter choices. Every population goes through InsightsScopeService
   * (resolve, then narrow by the Department and Person filters; never wider).
   * The controller lets only HR and admins in (insights-dashboards.ts); the
   * counting itself follows whatever scope it is given, so a team or self
   * scope only ever sees items held by its own people.
   */
  async dashboard(viewer: any, query: AssetsDashboardQuery = {}): Promise<InsightsEnvelope<AssetsDashboardData>> {
    if (!viewer?.id) throw new BadRequestException();
    const base = await this.scopes.resolve(viewer);
    const noDepartment = query.departmentId === NO_DEPARTMENT_FILTER;
    const scope = this.scopes.narrow(base, { departmentId: noDepartment ? null : query.departmentId, personId: query.personId });
    const period = monthPeriod(this.tva, query.month);
    if (period.isFuture) throw new BadRequestException('month cannot be in the future');
    const wholeCompany = scope.audience === 'COMPANY' && !scope.departmentId && !scope.filter && !noDepartment;
    const viewWhere = { ...this.scopes.userFilter(scope), ...(noDepartment ? { departmentId: null } : {}) };
    const year = financialYearPeriod(this.tva, this.tva.financialYearBounds(this.tva.companyInstantAt(period.from, '12:00') as Date).financialYear.label);
    const yearStart = this.tva.companyInstantAt(year.from, '00:00') as Date;
    const yearEnd = this.tva.companyInstantAt(addDays(year.to, 1), '00:00') as Date;

    const [processing, viewPeople, assets, waiting, yearRequests, repairs, rents, options] = await Promise.all([
      this.availability.processing(),
      this.prisma.user.findMany({ where: viewWhere, select: { id: true, isActive: true, department: { select: { id: true, name: true } } } }) as Promise<
        Array<{ id: string; isActive: boolean; department: { id: string; name: string } | null }>
      >,
      this.prisma.companyAsset.findMany({
        select: {
          id: true,
          status: true,
          assetType: { select: { name: true } },
          allocations: { where: { returned: false }, select: { id: true, employeeId: true, fromDate: true } },
        },
      }) as Promise<Array<{ id: string; status: string; assetType: { name: string } | null; allocations: Array<{ id: string; employeeId: string | null; fromDate: Date }> }>>,
      this.prisma.assetRequest.findMany({ where: { status: REQUEST_WAITING }, select: { employeeId: true, createdAt: true } }),
      this.prisma.assetRequest.findMany({ where: { createdAt: { gte: yearStart, lt: yearEnd } }, select: { employeeId: true, createdAt: true } }),
      this.prisma.assetRepair.findMany({
        where: { completedDate: null, assetId: { not: null } },
        select: { assetId: true, status: true, completedDate: true, repairingDate: true, reportedDate: true },
      }),
      wholeCompany
        ? (this.prisma.assetRentalPayment.findMany({
            where: { periodMonth: { gte: dateOnly(year.from), lte: dateOnly(year.to) } },
            select: { periodMonth: true, monthlyRent: true, paid: true },
          }) as Promise<RentQueryRow[]>)
        : Promise.resolve([] as RentQueryRow[]),
      this.dashboardFilterOptions(base),
    ]);

    // People the hand-outs and requests point to: exact user id or employee code only (S3).
    const linkValues = [
      ...new Set(
        [...assets.flatMap((a) => a.allocations.map((al) => al.employeeId)), ...waiting.map((r) => r.employeeId), ...yearRequests.map((r) => r.employeeId)]
          .map((v) => String(v ?? '').trim())
          .filter(Boolean),
      ),
    ];
    const people = linkValues.length
      ? ((await this.prisma.user.findMany({
          where: { OR: [{ id: { in: linkValues } }, { employeeId: { in: linkValues } }] },
          select: { id: true, employeeId: true, isActive: true, lastWorkingDate: true, department: { select: { id: true, name: true } } },
        })) as DashboardPerson[])
      : [];

    const built = buildAssetsDashboard({
      today: period.today,
      month: period.month,
      yearMonths: year.months,
      wholeCompany,
      inView: new Set(viewPeople.map((p) => p.id)),
      assets: assets.map((a) => ({
        id: a.id,
        status: a.status,
        typeName: a.assetType?.name ?? null,
        allocations: a.allocations.map((al) => ({ id: al.id, employeeId: al.employeeId, fromDate: businessDateOf(al.fromDate) })),
      })),
      people,
      waitingRequests: waiting.map((r) => ({ employeeId: r.employeeId, raised: this.tva.companyBusinessDate(r.createdAt) })),
      yearRequests: yearRequests.map((r) => ({ employeeId: r.employeeId, raised: this.tva.companyBusinessDate(r.createdAt) })),
      openRepairs: repairs
        .filter(repairIsOpen)
        .map((r) => ({ assetId: r.assetId as string, since: businessDateOf(r.repairingDate ?? r.reportedDate) })),
      rents: rents.map((r) => ({ month: businessDateOf(r.periodMonth).slice(0, 7), paise: toPaise(r.monthlyRent), paid: r.paid })),
      headcount: viewPeople.filter((p) => p.isActive).map((p) => ({ department: p.department })),
    });

    return {
      processing,
      audience: {
        kind: scope.audience,
        departmentId: scope.audience === 'COMPANY' ? scope.departmentId : null,
        currentReportsOnly: scope.audience === 'TEAM',
      },
      generatedAt: this.tva.now().toISOString(),
      // Asset records do not depend on attendance processing: data is always sent.
      data: {
        ...built,
        month: { key: period.month, from: period.from, to: period.to, isCurrent: period.isCurrent },
        year: { label: year.label, from: year.from, to: year.to },
        filters: {
          departmentId: noDepartment ? NO_DEPARTMENT_FILTER : scope.filter?.departmentId ?? null,
          personId: scope.filter?.personId ?? null,
          ...options,
        },
      },
    };
  }

  /** Filter choices: active people in the reader's whole (unfiltered) scope, their departments, and "No department" when someone has none. */
  private async dashboardFilterOptions(base: InsightsScope): Promise<Pick<AssetsDashboardData['filters'], 'departments' | 'people'>> {
    const users = (await this.prisma.user.findMany({
      where: { ...this.scopes.userFilter(base), isActive: true },
      select: { id: true, name: true, department: { select: { id: true, name: true } } },
    })) as Array<{ id: string; name: string; department: { id: string; name: string } | null }>;
    const departments = new Map<string, string>();
    for (const u of users) if (u.department) departments.set(u.department.id, u.department.name);
    return {
      departments: [
        ...[...departments.entries()].sort((a, b) => byName(a[1], b[1])).map(([value, label]) => ({ value, label })),
        ...(users.some((u) => !u.department) ? [{ value: NO_DEPARTMENT_FILTER, label: EMPTY_GROUP_LABEL.department }] : []),
      ],
      people: users.map((u) => ({ id: u.id, name: u.name, departmentId: u.department?.id ?? null })).sort((a, b) => byName(a.name, b.name)),
    };
  }

  private async build(period: ReturnType<typeof monthPeriod>, departmentIds: Set<string> | null): Promise<AssetsData> {
    const today = period.today;
    const inDepartment = departmentIds !== null;
    const year = financialYearPeriod(this.tva, this.tva.financialYearBounds(this.tva.companyInstantAt(period.from, '12:00') as Date).financialYear.label);
    const thisMonthFrom = monthPeriod(this.tva).from;

    const [assets, requests, repairs, rents, rentAll, rentNotPaid]: [AssetRow[], RequestQueryRow[], RepairQueryRow[], RentQueryRow[], number, number] = await Promise.all([
      this.prisma.companyAsset.findMany({
        select: {
          id: true,
          assetCode: true,
          brandModel: true,
          status: true,
          ownership: true,
          assetType: { select: { name: true } },
          allocations: { where: { returned: false }, select: { id: true, employeeId: true, employeeName: true, fromDate: true, workflowStatus: true } },
        },
      }) as Promise<AssetRow[]>,
      this.prisma.assetRequest.findMany({ where: { status: REQUEST_WAITING }, select: { id: true, requestType: true, employeeId: true, createdAt: true } }),
      this.prisma.assetRepair.findMany({
        where: { completedDate: null },
        select: { id: true, assetId: true, status: true, completedDate: true, repairingDate: true, reportedDate: true },
      }),
      inDepartment
        ? Promise.resolve([] as RentQueryRow[])
        : (this.prisma.assetRentalPayment.findMany({
            where: { periodMonth: { gte: dateOnly(year.from), lte: dateOnly(year.to) } },
            select: { periodMonth: true, monthlyRent: true, paid: true },
          }) as Promise<RentQueryRow[]>),
      inDepartment ? Promise.resolve(0) : this.prisma.assetRentalPayment.count(),
      inDepartment ? Promise.resolve(0) : this.prisma.assetRentalPayment.count({ where: { paid: false, periodMonth: { lt: dateOnly(thisMonthFrom) } } }),
    ]);

    // People the hand-outs and requests point to: exact user id or employee code only.
    const linkValues = [
      ...new Set(
        [...assets.flatMap((a) => a.allocations.map((al) => al.employeeId)), ...requests.map((r) => r.employeeId)]
          .map((v) => String(v ?? '').trim())
          .filter(Boolean),
      ),
    ];
    const people: PersonRow[] = linkValues.length
      ? ((await this.prisma.user.findMany({
          where: { OR: [{ id: { in: linkValues } }, { employeeId: { in: linkValues } }] },
          select: { id: true, employeeId: true, name: true, isActive: true, lastWorkingDate: true, department: { select: { id: true, name: true } } },
        })) as PersonRow[])
      : [];
    const personById = new Map(people.map((p) => [p.id, p]));
    const linkCache = new Map<string, HolderLink>();
    const linkOf = (employeeId: string | null) => {
      const key = String(employeeId ?? '').trim();
      if (!linkCache.has(key)) linkCache.set(key, holderLink(key, people));
      return linkCache.get(key)!;
    };
    const inScope = (link: HolderLink) => !inDepartment || (link.kind === 'LINKED' && departmentIds!.has(link.userId));

    // ── Items ──────────────────────────────────────────────────────────────
    const checks = new Map<CheckKind, number>(CHECK_ORDER.map((k) => [k, 0]));
    const bump = (kind: CheckKind, n = 1) => checks.set(kind, (checks.get(kind) ?? 0) + n);
    const stateOf = new Map<string, ItemState>();
    const kinds = new Map<string, KindRow>();
    const holders: HolderItemRow[] = [];
    let items = 0;
    let withPeople = 0;
    let spare = 0;
    let inRepair = 0;
    let unclear = 0;
    let leftOutHolders = 0;

    for (const asset of assets) {
      const state = itemState(asset.status, asset.allocations.length);
      stateOf.set(asset.id, state);
      const kind = kindLabel(asset.assetType?.name);
      if (state === 'GONE') {
        // Returned to the vendor or scrapped, yet still handed out: the record does not add up.
        if (asset.allocations.length > 0) bump('UNCLEAR_RECORD');
        continue;
      }
      items += 1;
      if (state === 'UNCLEAR') {
        unclear += 1;
        bump('UNCLEAR_RECORD');
      }
      const kindRow = kinds.get(kind ?? '') ?? { kind, withPeople: 0, spare: inDepartment ? null : 0, inRepair: inDepartment ? null : 0 };
      kinds.set(kind ?? '', kindRow);
      if (state === 'SPARE') {
        spare += 1;
        if (kindRow.spare !== null) kindRow.spare += 1;
      }
      if (state === 'IN_REPAIR') {
        inRepair += 1;
        if (kindRow.inRepair !== null) kindRow.inRepair += 1;
      }

      for (const allocation of asset.allocations) {
        const link = linkOf(allocation.employeeId);
        if (!inScope(link)) {
          if (link.kind !== 'LINKED') leftOutHolders += 1;
          continue;
        }
        if (state === 'WITH_PERSON') {
          withPeople += 1;
          kindRow.withPeople += 1;
        }
        const person = link.kind === 'LINKED' ? personById.get(link.userId)! : null;
        const hasLeft = person ? holderHasLeft(person, today) : null;
        if (link.kind === 'TYPED_NAME') bump('TYPED_NAME');
        if (link.kind === 'LINK_NOT_FOUND') bump('LINK_NOT_FOUND');
        if (hasLeft) bump('HOLDER_LEFT');
        if (allocation.workflowStatus === CHECK_WITH_HR) bump('HR_TO_CONFIRM');
        holders.push({
          id: allocation.id,
          userId: person?.id ?? null,
          name: person ? person.name.trim() : allocation.employeeName.trim(),
          link: link.kind,
          department: person ? { id: person.department?.id ?? null, name: person.department?.name ?? null } : null,
          hasLeft,
          assetCode: asset.assetCode,
          kind,
          item: asset.brandModel,
          since: businessDateOf(allocation.fromDate),
          ownership: ownershipOf(asset.ownership),
          inRepair: state === 'IN_REPAIR',
        });
      }
    }
    // Under a department only items handed out to its people count; an item with
    // no holder in it adds nothing, so drop kinds that end up empty.
    const kindRows = [...kinds.values()]
      .filter((k) => !inDepartment || k.withPeople > 0)
      .sort((a, b) => byName(a.kind, b.kind));
    holders.sort((a, b) => byName(a.name, b.name) || a.assetCode.localeCompare(b.assetCode));

    // ── Requests waiting ────────────────────────────────────────────────────
    const requestMap = new Map<RequestKind, RequestRow>();
    let requestsWaiting = 0;
    let leftOutRequests = 0;
    for (const request of requests) {
      const link = linkOf(request.employeeId);
      if (!inScope(link)) {
        if (link.kind !== 'LINKED') leftOutRequests += 1;
        continue;
      }
      requestsWaiting += 1;
      const kind = requestKind(request.requestType);
      const raised = this.tva.companyBusinessDate(request.createdAt);
      const row = requestMap.get(kind) ?? { kind, label: REQUEST_KIND_WORDS[kind], requests: 0, oldest: raised };
      row.requests += 1;
      if (raised < row.oldest) row.oldest = raised;
      requestMap.set(kind, row);
    }
    const requestRows = [...requestMap.values()].sort(
      (a, b) => a.oldest.localeCompare(b.oldest) || REQUEST_KIND_ORDER.indexOf(a.kind) - REQUEST_KIND_ORDER.indexOf(b.kind),
    );

    // ── Repairs (whole company only) ──────────────────────────────────────
    let repairRows: RepairRow[] | null = null;
    let longestRepairDays: number | null = null;
    if (!inDepartment) {
      const openSince = new Map<string, string>();
      for (const repair of repairs.filter(repairIsOpen)) {
        if (!repair.assetId) {
          bump('REPAIR_NO_ITEM');
          continue;
        }
        const state = stateOf.get(repair.assetId);
        if (state !== 'IN_REPAIR') {
          bump('REPAIR_STILL_OPEN');
          continue;
        }
        const since = businessDateOf(repair.repairingDate ?? repair.reportedDate);
        const known = openSince.get(repair.assetId);
        if (!known || since < known) openSince.set(repair.assetId, since);
      }
      repairRows = assets
        .filter((a) => stateOf.get(a.id) === 'IN_REPAIR')
        .map((a): RepairRow => {
          const since = openSince.get(a.id) ?? null;
          // A repair date after today (typed ahead) gives no day count.
          const days = since && since <= today ? dayDiff(since, today) : null;
          return { assetId: a.id, assetCode: a.assetCode, kind: kindLabel(a.assetType?.name), item: a.brandModel, since, days };
        })
        .sort((a, b) => (a.since ?? '9999').localeCompare(b.since ?? '9999') || a.assetCode.localeCompare(b.assetCode));
      const known = repairRows.map((r) => r.days).filter((d): d is number => d !== null);
      longestRepairDays = known.length ? Math.max(...known) : null;
    }

    // ── Rent (whole company only) ─────────────────────────────────────────
    let rent: RentMonth[] | null = null;
    let rentThisMonth: number | null = null;
    let rentRecords: { records: number; paid: number } | null = null;
    if (!inDepartment) {
      const byMonth = new Map<string, { paise: number; records: number; paid: number }>();
      for (const row of rents) {
        const key = businessDateOf(row.periodMonth).slice(0, 7);
        const entry = byMonth.get(key) ?? { paise: 0, records: 0, paid: 0 };
        entry.paise += toPaise(row.monthlyRent);
        entry.records += 1;
        if (row.paid) entry.paid += 1;
        byMonth.set(key, entry);
      }
      const todayMonth = today.slice(0, 7);
      if (rentAll > 0) {
        rent = year.months.map((key): RentMonth => {
          const entry = byMonth.get(key);
          if (key > todayMonth || !entry) return { month: key, rupees: null, records: entry?.records ?? 0, paid: entry?.paid ?? 0 };
          return { month: key, rupees: entry.paise / 100, records: entry.records, paid: entry.paid };
        });
      }
      const current = byMonth.get(period.month);
      rentThisMonth = current ? current.paise / 100 : null;
      rentRecords = { records: current?.records ?? 0, paid: current?.paid ?? 0 };
      bump('RENT_NOT_PAID', rentNotPaid);
    }

    const checkRows: CheckRow[] = CHECK_ORDER.filter((k) => !inDepartment || DEPARTMENT_CHECKS.includes(k)).map((kind) => ({
      kind,
      label: CHECK_WORDS[kind].label,
      rule: CHECK_WORDS[kind].rule,
      count: checks.get(kind) ?? 0,
    }));

    return {
      today,
      month: { key: period.month, from: period.from, to: period.to, isCurrent: period.isCurrent },
      year: { label: year.label, from: year.from, to: year.to },
      departmentView: inDepartment,
      numbers: {
        items: inDepartment ? null : items,
        withPeople,
        spare: inDepartment ? null : spare,
        inRepair: inDepartment ? null : inRepair,
        requestsWaiting,
        rentThisMonth,
      },
      rentRecords,
      longestRepairDays,
      unclearItems: inDepartment ? null : unclear,
      leftOut: inDepartment ? { holders: leftOutHolders, requests: leftOutRequests } : null,
      kinds: kindRows,
      requests: requestRows,
      holders,
      repairs: repairRows,
      rent,
      checks: checkRows,
      notes: { department: inDepartment ? DEPARTMENT_NOTE : null, unlinked: inDepartment ? UNLINKED_NOTE : null },
    };
  }
}
