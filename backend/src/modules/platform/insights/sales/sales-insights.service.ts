import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { InsightsScopeService } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { mayRead } from '../insights-dashboards';
import { addDays, monthPeriod, reportingWeek } from '../insights-period';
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
import type { CallRow, OwnerRow, SalesData, SourceRow, StepRow, WeekRow } from './sales-insights.types';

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
