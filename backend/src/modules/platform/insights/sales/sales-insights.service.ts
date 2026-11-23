import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { mayRead } from '../insights-dashboards';
import { addDays, assertBusinessDate, financialYearPeriod, monthPeriod, reportingWeek } from '../insights-period';
import type { Audience, InsightsEnvelope } from '../attendance/attendance-insights.types';
import { EMPTY_GROUP_LABEL, NO_DEPARTMENT_FILTER } from '../insights-shared.definitions';
import { FOLLOWUP_PENDING } from './sales.definitions';
import type { SalesDashboardData, SalesPeriodKind } from './sales-insights.types';
import { buildSalesDashboard, type DashboardFollowup, type DashboardLead } from './sales-dashboard';

/** Query of GET /insights/sales/dashboard. Every field only narrows or picks a period. */
export interface SalesDashboardQuery {
  period?: SalesPeriodKind;
  date?: string;
  month?: string;
  fy?: string;
  /** A department id, or NO_DEPARTMENT_FILTER for owners with no department. */
  departmentId?: string;
  personId?: string;
}

type LeadOwner = NonNullable<DashboardLead['owner']>;
const OWNER_SELECT = { select: { id: true, name: true, isActive: true, lastWorkingDate: true, department: { select: { id: true, name: true } } } };

const byName = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });

/**
 * Dashboard 08 (Sales). Read-only: plain Prisma reads (leads, follow-ups
 * set for today, and the owners for the filter choices), no other service's method is called.
 *
 * Admins only. An admin's top-bar department narrows the page to leads whose
 * owner is one of that department's people (the scope helper's userFilter),
 * so follow-ups follow their lead. Deals are never read: see NOT_AVAILABLE.
 */
@Injectable()
export class SalesInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  /**
   * Dashboard 08 in the Night Blue layout: six KPIs, six charts, flags and
   * filter choices. Admins only. The Department and Person
   * filters narrow the reader's scope through InsightsScopeService.narrow;
   * they never widen it.
   */
  async dashboard(viewer: any, query: SalesDashboardQuery = {}): Promise<InsightsEnvelope<SalesDashboardData>> {
    if (!mayRead(viewer, 'sales')) throw new ForbiddenException('The sales dashboard is for admins.');
    const base = await this.scopes.resolve(viewer);
    if (base.audience !== 'COMPANY') throw new ForbiddenException('The sales dashboard is for admins.');
    const noDepartment = query.departmentId === NO_DEPARTMENT_FILTER;
    const scope = this.scopes.narrow(base, { departmentId: noDepartment ? null : query.departmentId, personId: query.personId });
    const period = this.dashboardPeriod(query);
    const processing = await this.availability.processing();
    const audience: Audience = { kind: 'COMPANY', departmentId: base.departmentId, currentReportsOnly: false };

    // "No department" only narrows: "owner has no department" is ANDed onto the scope, never merged into it.
    const where = noDepartment ? { owner: { AND: [this.scopes.userFilter(scope), { departmentId: null }] } } : this.leadWhere(scope);
    const yearStart = period.start < period.fy.months[0].start ? period.start : period.fy.months[0].start;
    const yearEnd = period.fy.months[period.fy.months.length - 1].end;
    const [leads, followups, owners] = await Promise.all([
      // Chart 1 needs the whole financial year; a week may start in the year before.
      this.prisma.lead.findMany({
        where: { ...where, createdAt: { gte: yearStart, lt: yearEnd } },
        select: { createdAt: true, leadSource: true, owner: OWNER_SELECT },
      }) as Promise<DashboardLead[]>,
      // Only follow-ups set for today (indexed followupDate). Follow-ups never leave Pending, so
      // reading every waiting one would grow with history.
      this.prisma.followUp.findMany({
        where: { status: FOLLOWUP_PENDING, followupDate: period.today, lead: where },
        select: { followupDate: true, lead: { select: { owner: { select: { id: true } } } } },
      }) as Promise<DashboardFollowup[]>,
      // Filter choices: the people who own leads in the reader's whole scope (before the filters).
      this.prisma.lead.findMany({
        where: this.leadWhere(base),
        distinct: ['ownerId'],
        select: { owner: OWNER_SELECT },
      }) as Promise<Array<{ owner: LeadOwner | null }>>,
    ]);

    const data = buildSalesDashboard({ ...period, leads, followups });
    const people = owners
      .map((o) => o.owner)
      .filter((o): o is LeadOwner => o !== null)
      .map((o) => ({ id: o.id, name: o.name, departmentId: o.department?.id ?? null }))
      .sort((a, b) => byName(a.name, b.name) || (a.id < b.id ? -1 : 1));
    const departments = new Map<string, { id: string; name: string }>();
    for (const o of owners) if (o.owner?.department) departments.set(o.owner.department.id, { id: o.owner.department.id, name: o.owner.department.name });
    const ownerWithoutDepartment = owners.some((o) => o.owner && !o.owner.department);

    return {
      processing,
      audience,
      generatedAt: this.tva.now().toISOString(),
      // Sales records do not depend on attendance processing: data is always sent.
      data: {
        ...data,
        filters: {
          departmentId: query.departmentId || null,
          personId: query.personId || null,
          // A to Z, "No department" last and only when an owner in scope has none.
          departments: [
            ...[...departments.values()].sort((a, b) => byName(a.name, b.name)),
            ...(ownerWithoutDepartment ? [{ id: NO_DEPARTMENT_FILTER, name: EMPTY_GROUP_LABEL.department }] : []),
          ],
          people,
        },
      },
    };
  }

  /**
   * Leads in a scope, by their owner. The whole company with no filter reads
   * every stored lead; anything narrower goes
   * through the scope helper's userFilter on the owner.
   */
  private leadWhere(scope: InsightsScope): Record<string, unknown> {
    if (scope.audience === 'COMPANY' && !scope.departmentId && !scope.filter) return {};
    return { owner: this.scopes.userFilter(scope) };
  }

  private dashboardPeriod(query: SalesDashboardQuery) {
    const today = this.tva.companyToday();
    const kind: SalesPeriodKind = query.period ?? 'month';
    const pickDate = () => {
      const date = query.date ? assertBusinessDate(query.date) : today;
      if (date > today) throw new BadRequestException('date cannot be in the future');
      return date;
    };
    let span: { key: string; from: string; to: string };
    if (kind === 'today') {
      const date = pickDate();
      span = { key: date, from: date, to: date };
    } else if (kind === 'week') {
      const week = reportingWeek(this.tva, pickDate());
      span = { key: week.from, from: week.from, to: week.to };
    } else if (kind === 'month') {
      const m = monthPeriod(this.tva, query.month);
      if (m.isFuture) throw new BadRequestException('month cannot be in the future');
      span = { key: m.month, from: m.from, to: m.to };
    } else {
      const y = financialYearPeriod(this.tva, query.fy);
      if (y.from > today) throw new BadRequestException('fy cannot be in the future');
      span = { key: y.label, from: y.from, to: y.to };
    }
    const until = span.to < today ? span.to : today;
    // The company financial year (FINANCIAL_YEAR_START_MONTH) holding the period's last counted day; a week can straddle the year end.
    const year = financialYearPeriod(this.tva, this.tva.financialYearBounds(this.tva.companyInstantAt(until, '12:00') as Date).financialYear.label);
    const instant = (date: string) => this.tva.companyInstantAt(date, '00:00') as Date;
    const months = year.months.map((key) => ({ key, start: instant(`${key}-01`), end: instant(addDays(monthPeriod(this.tva, key).to, 1)) }));
    const start = instant(span.from);
    return {
      kind,
      ...span,
      until,
      today,
      start,
      end: instant(addDays(until, 1)),
      fy: { label: year.label, from: year.from, to: year.to, months },
    };
  }
}
