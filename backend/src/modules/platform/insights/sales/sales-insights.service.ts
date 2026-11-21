import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { mayRead } from '../insights-dashboards';
import { addDays, assertBusinessDate, financialYearPeriod, monthPeriod, reportingWeek } from '../insights-period';
import type { Audience, InsightsEnvelope } from '../attendance/attendance-insights.types';
import {
  DEPARTMENT_NOTE,
  FOLLOWUP_PENDING,
  LEAD_STEPS,
  LEFT_OUT_DATES_NOTE,
  NOT_AVAILABLE,
  OTHER_STEP,
  OTHER_STEP_NOTE,
  followupDay,
  followupTime,
  leadStep,
  sourceLabel,
} from './sales.definitions';
import type { CallRow, OwnerRow, SalesDashboardData, SalesData, SalesPeriodKind, SourceRow, StepRow, WeekRow } from './sales-insights.types';
import { buildSalesDashboard, type DashboardFollowup, type DashboardLead } from './sales-dashboard';

/** Query of GET /insights/sales/dashboard. Every field only narrows or picks a period. */
export interface SalesDashboardQuery {
  period?: SalesPeriodKind;
  date?: string;
  month?: string;
  fy?: string;
  departmentId?: string;
  personId?: string;
}

type LeadOwner = NonNullable<DashboardLead['owner']>;
const OWNER_SELECT = { select: { id: true, name: true, isActive: true, lastWorkingDate: true, department: { select: { id: true, name: true } } } };

type LeadRow = {
  id: string;
  leadStage: string;
  leadSource: string | null;
  createdAt: Date;
  owner: { id: string; name: string; isActive: boolean; lastWorkingDate: Date | null; department: { id: string; name: string } | null };
};
type FollowupRow = {
  id: string;
  type: string;
  followupDate: string;
  followupTime: string | null;
  lead: { id: string; company: string; owner: { id: string; name: string } };
};

const WEEKS = 8;
const byName = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });

/**
 * Dashboard 08 (Sales). Read-only: two plain Prisma reads (leads and
 * waiting follow-ups), no other service's method is called.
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

  async overview(viewer: any): Promise<InsightsEnvelope<SalesData>> {
    if (!mayRead(viewer, 'sales')) throw new ForbiddenException('The sales overview is for admins.');
    const scope = await this.scopes.resolve(viewer);
    if (scope.audience !== 'COMPANY') throw new ForbiddenException('The sales overview is for admins.');
    const processing = await this.availability.processing();
    const audience: Audience = { kind: 'COMPANY', departmentId: scope.departmentId, currentReportsOnly: false };
    const leadWhere = scope.departmentId ? { owner: this.scopes.userFilter(scope) } : {};
    return {
      processing,
      audience,
      generatedAt: this.tva.now().toISOString(),
      // Sales records do not depend on attendance processing: data is always sent.
      data: await this.build(leadWhere, scope.departmentId !== null),
    };
  }

  /**
   * Dashboard 08 in the Night Blue layout: six KPIs, six charts, flags and
   * filter choices. Admins only, like the overview. The Department and Person
   * filters narrow the reader's scope through InsightsScopeService.narrow;
   * they never widen it.
   */
  async dashboard(viewer: any, query: SalesDashboardQuery = {}): Promise<InsightsEnvelope<SalesDashboardData>> {
    if (!mayRead(viewer, 'sales')) throw new ForbiddenException('The sales overview is for admins.');
    const base = await this.scopes.resolve(viewer);
    if (base.audience !== 'COMPANY') throw new ForbiddenException('The sales overview is for admins.');
    const scope = this.scopes.narrow(base, { departmentId: query.departmentId, personId: query.personId });
    const period = this.dashboardPeriod(query);
    const processing = await this.availability.processing();
    const audience: Audience = { kind: 'COMPANY', departmentId: base.departmentId, currentReportsOnly: false };

    const where = this.leadWhere(scope);
    const yearStart = period.start < period.fy.months[0].start ? period.start : period.fy.months[0].start;
    const yearEnd = period.fy.months[period.fy.months.length - 1].end;
    const [leads, followups, owners] = await Promise.all([
      // Chart 1 needs the whole April-March year; a week may start in the year before.
      this.prisma.lead.findMany({
        where: { ...where, createdAt: { gte: yearStart, lt: yearEnd } },
        select: { createdAt: true, leadSource: true, owner: OWNER_SELECT },
      }) as Promise<DashboardLead[]>,
      this.prisma.followUp.findMany({
        where: { status: FOLLOWUP_PENDING, lead: where },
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
          departments: [...departments.values()].sort((a, b) => byName(a.name, b.name)),
          people,
        },
      },
    };
  }

  /**
   * Leads in a scope, by their owner. The whole company with no filter reads
   * every stored lead (as the overview always has); anything narrower goes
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
    // The April-March year holding the period's last counted day (a week can straddle 31 March).
    const startYear = Number(until.slice(0, 4)) - (Number(until.slice(5, 7)) < 4 ? 1 : 0);
    const year = financialYearPeriod(this.tva, `${startYear}-${startYear + 1}`);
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
      fy: { label: year.label, months },
    };
  }

  private async build(leadWhere: Record<string, unknown>, departmentView: boolean): Promise<SalesData> {
    const month = monthPeriod(this.tva);
    const today = month.today;
    const monthStart = this.tva.companyInstantAt(month.from, '00:00') as Date;
    const monthEnd = this.tva.companyInstantAt(addDays(month.to, 1), '00:00') as Date;
    const thisWeek = reportingWeek(this.tva, today);
    const weeks = Array.from({ length: WEEKS }, (_, i) => {
      const w = reportingWeek(this.tva, addDays(thisWeek.from, -7 * (WEEKS - 1 - i)));
      return { ...w, isCurrent: w.from === thisWeek.from };
    });

    const [leads, followups]: [LeadRow[], FollowupRow[]] = await Promise.all([
      this.prisma.lead.findMany({
        where: leadWhere,
        select: {
          id: true,
          leadStage: true,
          leadSource: true,
          createdAt: true,
          owner: { select: { id: true, name: true, isActive: true, lastWorkingDate: true, department: { select: { id: true, name: true } } } },
        },
      }) as Promise<LeadRow[]>,
      this.prisma.followUp.findMany({
        where: { status: FOLLOWUP_PENDING, lead: leadWhere },
        select: {
          id: true,
          type: true,
          followupDate: true,
          followupTime: true,
          lead: { select: { id: true, company: true, owner: { select: { id: true, name: true } } } },
        },
      }) as Promise<FollowupRow[]>,
    ]);

    // ── Leads ──────────────────────────────────────────────────────────────
    const stepCounts = new Map<string, number>([...LEAD_STEPS, OTHER_STEP].map((s) => [s, 0]));
    const otherTexts = new Set<string>();
    const sources = new Map<string, SourceRow>();
    const weekCounts = weeks.map(() => 0);
    const owners = new Map<string, OwnerRow>();
    let newLeads = 0;

    for (const lead of leads) {
      const step = leadStep(lead.leadStage);
      stepCounts.set(step, (stepCounts.get(step) ?? 0) + 1);
      if (step === OTHER_STEP) otherTexts.add(String(lead.leadStage ?? '').trim());

      const created = new Date(lead.createdAt).getTime();
      if (created >= monthStart.getTime() && created < monthEnd.getTime()) {
        newLeads += 1;
        const source = sourceLabel(lead.leadSource);
        const row = sources.get(source ?? '') ?? { source, leads: 0 };
        row.leads += 1;
        sources.set(source ?? '', row);
      }
      weeks.forEach((w, i) => {
        if (created >= w.start.getTime() && created < w.end.getTime()) weekCounts[i] += 1;
      });

      const owner = lead.owner;
      const ownerRow = owners.get(owner.id) ?? {
        userId: owner.id,
        name: owner.name,
        department: owner.department ? { id: owner.department.id, name: owner.department.name } : null,
        hasLeft: !owner.isActive || (owner.lastWorkingDate !== null && new Date(owner.lastWorkingDate).toISOString().slice(0, 10) < today),
        leads: 0,
      };
      ownerRow.leads += 1;
      owners.set(owner.id, ownerRow);
    }

    const steps: StepRow[] = [...LEAD_STEPS, OTHER_STEP]
      .map((step) => ({ step, leads: stepCounts.get(step) ?? 0 }))
      .filter((row) => row.step !== OTHER_STEP || row.leads > 0);

    // ── Follow-ups ─────────────────────────────────────────────────────────
    const callsToday: CallRow[] = [];
    let leftOutFollowups = 0;
    for (const f of followups) {
      const day = followupDay(f.followupDate);
      if (day === null) {
        leftOutFollowups += 1;
        continue;
      }
      if (day !== today) continue;
      callsToday.push({
        followupId: f.id,
        leadId: f.lead.id,
        company: f.lead.company,
        owner: { id: f.lead.owner.id, name: f.lead.owner.name },
        time: followupTime(f.followupTime),
        type: f.type,
      });
    }
    callsToday.sort((a, b) => {
      if (a.time !== b.time) {
        if (a.time === null) return 1;
        if (b.time === null) return -1;
        return a.time < b.time ? -1 : 1;
      }
      return byName(a.company, b.company) || (a.followupId < b.followupId ? -1 : 1);
    });

    const weekRows: WeekRow[] = weeks.map((w, i) => ({ from: w.from, to: w.to, leads: weekCounts[i], isCurrent: w.isCurrent }));

    return {
      today,
      month: { key: month.month, from: month.from, to: month.to },
      departmentView,
      numbers: {
        newLeadsThisMonth: newLeads,
        followupsDueToday: callsToday.length,
        followupsMissed: null,
        dealsOpen: null,
        dealsWonThisMonth: null,
        wonValueThisMonth: null,
      },
      notAvailable: { followupsMissed: NOT_AVAILABLE.followupsMissed, deals: NOT_AVAILABLE.deals },
      totalLeads: leads.length,
      leftOutFollowups,
      steps,
      otherStageTexts: otherTexts.size,
      callsToday,
      sources: [...sources.values()].sort((a, b) => {
        if (b.leads !== a.leads) return b.leads - a.leads;
        if (a.source === null) return 1;
        if (b.source === null) return -1;
        return byName(a.source, b.source);
      }),
      weeks: weekRows,
      deals: null,
      owners: [...owners.values()].sort((a, b) => byName(a.name, b.name) || (a.userId < b.userId ? -1 : 1)),
      notes: { department: departmentView ? DEPARTMENT_NOTE : null, leftOutDates: LEFT_OUT_DATES_NOTE, otherStep: OTHER_STEP_NOTE },
    };
  }
}
