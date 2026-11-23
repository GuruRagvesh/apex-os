import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { addDays, businessDateOf, dateOnly, financialYearPeriod, monthPeriod } from '../insights-period';
import { EMPTY_GROUP_LABEL, NO_DEPARTMENT_FILTER } from '../insights-shared.definitions';
import type { InsightsEnvelope } from '../attendance/attendance-insights.types';
import { buildAssetsDashboard, type DashboardPerson } from './assets-dashboard';
import { REQUEST_WAITING, repairIsOpen, toPaise } from './assets.definitions';
import type { AssetsDashboardData } from './assets-insights.types';

/** GET parameters of the Night Blue dashboard. departmentId NO_DEPARTMENT_FILTER = No department. */
export interface AssetsDashboardQuery {
  month?: string;
  departmentId?: string;
  personId?: string;
}

type RentQueryRow = { periodMonth: Date; monthlyRent: { toString(): string } | string | number; paid: boolean };

const byName = (a: string | null, b: string | null) => (a ?? '￿').localeCompare(b ?? '￿', 'en', { sensitivity: 'base' });

/**
 * Dashboard 07 (Assets). Read-only: every method here only reads, straight
 * from the tables (no other service's method is called).
 *
 * Company view only (HR flag, admins): the service refuses everyone else
 * itself, not only the controller. An admin's top-bar department narrows
 * the page to items held by people in that view, where the holder is a real
 * link to a person. Spare items and rent belong to no person, so they are
 * shown only for the whole company.
 */
@Injectable()
export class AssetsInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  /**
   * Dashboard 07 in the Night Blue layout: six KPIs, six charts, flags and
   * filter choices. Every population goes through InsightsScopeService
   * (resolve, then narrow by the Department and Person filters; never wider).
   * HR and admins only: anyone else is refused here before anything is read,
   * like the controller does (insights-dashboards.ts).
   */
  async dashboard(viewer: any, query: AssetsDashboardQuery = {}): Promise<InsightsEnvelope<AssetsDashboardData>> {
    if (!viewer?.id) throw new BadRequestException();
    const base = await this.scopes.resolve(viewer);
    if (base.audience !== 'COMPANY') throw new ForbiddenException('The assets dashboard is for HR and admins.');
    const noDepartment = query.departmentId === NO_DEPARTMENT_FILTER;
    const scope = this.scopes.narrow(base, { departmentId: noDepartment ? null : query.departmentId, personId: query.personId });
    const period = monthPeriod(this.tva, query.month);
    if (period.isFuture) throw new BadRequestException('month cannot be in the future');
    const wholeCompany = scope.audience === 'COMPANY' && !scope.departmentId && !scope.filter && !noDepartment;
    // "No department" only narrows: added on top of the reader's scope with AND, never merged into it.
    const viewWhere = noDepartment ? { AND: [this.scopes.userFilter(scope), { departmentId: null }] } : this.scopes.userFilter(scope);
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
}
