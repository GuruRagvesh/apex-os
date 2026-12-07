import { differenceInCalendarDays } from 'date-fns';
import { MoneyRule, visibleSum } from '../dashboard/dashboard-formulas';
import { ANALYTICS_ACTIVE_STAGES, ANALYTICS_STAGES } from './analytics.constants';
import { isActiveDeal, isConnectedCall, isEngagementActivity, leadInformationCompleteness, normalizedCompanyKey, percentage } from './analytics-metrics';
import { canonicalNewLeads } from './analytics-new-leads';
import { Period, inPeriod, inPeriods } from './analytics-time';
import { ADeal, ALead } from './analytics.types';

/** Sum of deal amounts for the caller: a number, or null when any deal in the sum is hidden from them (decision D6). */
export const money = (deals: ADeal[], rule: MoneyRule): number | null => visibleSum(deals, rule);
const addMoney = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a + b);
/** Hidden values never decide an order: a null sorts as zero, so ranking cannot reveal an amount. */
const sortKey = (value: number | null) => value ?? 0;

interface CompanyRow {
  companyId: string;
  companyName: string;
  leads: ALead[];
  requirements: ALead['requirements'];
  deals: ADeal[];
}

export function companyRows(leads: ALead[]): Map<string, CompanyRow> {
  const map = new Map<string, CompanyRow>();
  for (const lead of leads) {
    const companyId = normalizedCompanyKey(lead.companyId, lead.company);
    const row = map.get(companyId) ?? { companyId, companyName: lead.company, leads: [], requirements: [], deals: [] };
    row.leads.push(lead);
    row.requirements.push(...lead.requirements);
    row.deals.push(...lead.deals);
    map.set(companyId, row);
  }
  return map;
}

const ADVANCED_STAGES: ReadonlySet<string> = new Set(['Level 3', 'Level 3(A)', 'Level 4', 'Level 4(A)', 'Level 4(B)', 'Level 5', 'Level 6']);
const CONVERTED_STAGES: ReadonlySet<string> = new Set(['Level 5', 'Level 6']);

/** Lead Source: every lead counts once for each source it lists (a lead may name several, comma-separated); attributed to the lead owner. */
export function sourceBreakdown(leads: ALead[]) {
  const rows = new Map<string, { source: string; leads: number; active: number; advanced: number; converted: number }>();
  for (const lead of leads) {
    const names = [...new Set((lead.source || '').split(',').map((part) => part.trim().replace(/\s+/g, ' ')).filter(Boolean))];
    for (const name of names.length ? names : ['Not recorded']) {
      const key = name.toLocaleLowerCase('en-US');
      const row = rows.get(key) ?? { source: name, leads: 0, active: 0, advanced: 0, converted: 0 };
      row.leads++;
      if ((ANALYTICS_ACTIVE_STAGES as readonly string[]).includes(lead.stage)) row.active++;
      if (ADVANCED_STAGES.has(lead.stage)) row.advanced++;
      if (CONVERTED_STAGES.has(lead.stage)) row.converted++;
      rows.set(key, row);
    }
  }
  return [...rows.values()].map((row) => ({ ...row, advanceRate: percentage(row.advanced, row.leads) })).sort((a, b) => b.leads - a.leads || a.source.localeCompare(b.source));
}

/** Data Health by owner: how complete each owner's leads are. Leads without an owner form the Unassigned row. */
export function ownerQuality(leads: ALead[]) {
  const rows = new Map<string, { ownerId: string; ownerName: string; leads: number; completenessTotal: number; completeLeads: number }>();
  for (const lead of leads) {
    const id = lead.ownerId ?? '__unassigned__';
    const row = rows.get(id) ?? { ownerId: id, ownerName: lead.ownerId ? lead.ownerName : 'Unassigned', leads: 0, completenessTotal: 0, completeLeads: 0 };
    const score = leadInformationCompleteness(lead.info);
    row.leads++;
    row.completenessTotal += score;
    if (score === 100) row.completeLeads++;
    rows.set(id, row);
  }
  return [...rows.values()]
    .map(({ completenessTotal, ...row }) => ({ ...row, averageCompleteness: row.leads ? Math.round(completenessTotal / row.leads) : 0 }))
    .sort((a, b) => a.averageCompleteness - b.averageCompleteness || b.leads - a.leads || a.ownerName.localeCompare(b.ownerName));
}

/** The lead fields the Data Health report checks, with their labels. Contact fields (phone, email, LinkedIn) are never read here. */
export const DATA_HEALTH_FIELDS = [
  ['designation', 'Designation'], ['location', 'Location'], ['source', 'Lead source'], ['industry', 'Industry'], ['serviceInterest', 'Service interest'],
  ['website', 'Website'], ['companySize', 'Company size'], ['department', 'Department'],
] as const;

/** How many visible leads are missing each checked field (blank, "-", "n/a", "na" or "unknown" counts as missing). */
export function missingFields(leads: ALead[]) {
  const blank = (value: unknown) => {
    if (value === null || value === undefined) return true;
    const text = String(value).trim().toLowerCase();
    return !text || ['-', 'n/a', 'na', 'unknown'].includes(text);
  };
  return DATA_HEALTH_FIELDS.map(([field, label]) => {
    const missing = leads.filter((lead) => blank((lead.info as Record<string, unknown>)[field])).length;
    return { field, label, missing, percentageMissing: percentage(missing, leads.length) };
  });
}

export function stageAgeDays(lead: ALead, now: Date): number {
  const latest = [...lead.activities].reverse().find((activity) => activity.activityType === 'Status Changed' && activity.newStage === lead.stage);
  return Math.max(0, differenceInCalendarDays(now, latest?.occurredAt ?? lead.createdAt));
}

function businessComparison(leads: ALead[], period: Period, now: Date, rule: MoneyRule, periods?: readonly Period[]) {
  const inP = (date: Date) => periods?.length ? inPeriods(date, periods) : inPeriod(date, period);
  return [...companyRows(leads).values()]
    .flatMap((row) => {
      const level5 = row.leads.find((lead) => lead.stage === 'Level 5');
      const level6 = row.leads.find((lead) => lead.stage === 'Level 6');
      const lead = level5 ?? level6;
      if (!lead) return [];
      const activities = row.leads.flatMap((item) => item.activities.filter((activity) => inP(activity.occurredAt) && isEngagementActivity(activity.activityType)));
      const completedFollowups = row.leads.flatMap((item) => item.followups.filter((followup) => followup.completedAt && inP(followup.completedAt)));
      const level5LeadIds = new Set(row.leads.filter((item) => item.stage === 'Level 5').map((item) => item.id));
      const level6LeadIds = new Set(row.leads.filter((item) => item.stage === 'Level 6').map((item) => item.id));
      const newBusinessPipeline = money(row.deals.filter((deal) => level5LeadIds.has(deal.leadId) && isActiveDeal(deal)), rule);
      const repeatRevenue = money(row.deals.filter((deal) => level6LeadIds.has(deal.leadId) && deal.stage === 'Won' && deal.wonAt && inP(deal.wonAt)), rule);
      const businessValue = addMoney(newBusinessPipeline, repeatRevenue);
      const latest = [...activities].sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())[0];
      return [{
        companyId: row.companyId,
        companyName: row.companyName,
        leadId: lead.id,
        ownerId: lead.ownerId,
        ownerName: lead.ownerName,
        departmentId: lead.ownerDepartmentId ?? '',
        leadSource: lead.source,
        stage: level5 && level6 ? 'Level 5 & Level 6' : level5 ? 'Level 5' : 'Level 6',
        clientType: level5 && level6 ? 'New & Existing Client' : level5 ? 'New Client' : 'Existing Client',
        businessType: 'Pipeline & Repeat Revenue',
        businessValue,
        newBusinessPipeline,
        repeatRevenue,
        requirementsCount: row.requirements.length,
        activityCount: activities.length + completedFollowups.length + row.requirements.length,
        connectedCallCount: activities.filter((activity) => activity.activityType === 'Call' && isConnectedCall(activity.stageDetails)).length,
        latestActivityType: latest?.activityType ?? null,
        latestActivityDescription: latest?.comment ?? latest?.message ?? null,
        latestActivityBy: latest?.createdByName ?? null,
        latestActivityAt: latest?.occurredAt.toISOString() ?? null,
        daysSinceLastActivity: latest ? Math.max(0, differenceInCalendarDays(now, latest.occurredAt)) : null,
      }];
    })
    .sort((a, b) => sortKey(b.businessValue) - sortKey(a.businessValue) || a.companyName.localeCompare(b.companyName));
}

/** A01-A09. `leads` are the actor's scoped, non-archived leads after the request filters. */
export function computeOverview(input: { leads: ALead[]; period: Period; periods?: readonly Period[]; now: Date; rule: MoneyRule; filters: unknown; creationActors?: ReadonlyMap<string, string | null>; employeeId?: string | null }) {
  const { leads, period, periods, now, rule, filters, creationActors, employeeId } = input;
  const inP = (date: Date) => periods?.length ? inPeriods(date, periods) : inPeriod(date, period);
  // The canonical "New leads added": the same distinct-lead rule the manager analysis uses, so the two always reconcile.
  const leadsCreatedInPeriod = canonicalNewLeads({ leads, period, periods, creationActors, employeeId }).map(({ lead }) => lead);
  const newLeadApproaches = leadsCreatedInPeriod.reduce(
    (sum, lead) => sum + lead.activities.filter((activity) => inP(activity.occurredAt) && isEngagementActivity(activity.activityType)).length,
    0,
  );
  const activeDeals = leads.flatMap((lead) => (['Level 5', 'Level 6'].includes(lead.stage) ? lead.deals.filter(isActiveDeal) : []));
  const requirements = leads.flatMap((lead) => lead.requirements);
  const wonDealsInPeriod = leads.flatMap((lead) => lead.deals.filter((deal) => deal.stage === 'Won' && deal.wonAt && inP(deal.wonAt)));
  const informationTotal = leads.reduce((sum, lead) => sum + leadInformationCompleteness(lead.info), 0);
  const convertedLeads = leads.filter(
    (lead) => ['Level 5', 'Level 6'].includes(lead.stage) || lead.activities.some((activity) => activity.activityType === 'Status Changed' && Boolean(activity.newStage && ['Level 5', 'Level 6'].includes(activity.newStage))),
  ).length;

  const companyMap = companyRows(leads);
  const avg = (values: number[]) => (values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : 0);
  const companyAnalysis = [...companyMap.values()]
    .map((row) => ({
      companyId: row.companyId,
      companyName: row.companyName,
      leadCount: row.leads.length,
      requirementsCount: row.requirements.length,
      informationCompleteness: avg(row.leads.map((lead) => leadInformationCompleteness(lead.info))),
      pipelineValue: money(row.deals.filter(isActiveDeal), rule),
      revenueAdded: money(row.deals.filter((deal) => deal.stage === 'Won' && deal.wonAt && inP(deal.wonAt)), rule),
    }))
    .sort((a, b) => b.leadCount - a.leadCount || a.companyName.localeCompare(b.companyName));

  const requirementContributors = [...companyMap.values()]
    .filter((row) => row.requirements.length > 0)
    .map((row) => {
      const statuses: Record<string, number> = {};
      for (const requirement of row.requirements) statuses[requirement.status] = (statuses[requirement.status] ?? 0) + 1;
      const latest = [...row.requirements].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
      return {
        companyId: row.companyId,
        companyName: row.companyName,
        requirementCount: row.requirements.length,
        requirementStatusDistribution: statuses,
        requirementOwner: latest?.ownerName ?? latest?.createdByName ?? null,
        currentLeadOwners: [...new Set(row.leads.map((lead) => lead.ownerName))],
        openPipeline: money(row.deals.filter(isActiveDeal), rule),
        wonRevenue: money(row.deals.filter((deal) => deal.stage === 'Won' && deal.wonAt && inP(deal.wonAt)), rule),
        lastRequirementAt: latest?.createdAt.toISOString() ?? null,
      };
    })
    .sort((a, b) => b.requirementCount - a.requirementCount);

  const companyWiseLeads = [...companyMap.values()]
    .map((row) => {
      const stages: Record<string, number> = {};
      for (const lead of row.leads) stages[lead.stage] = (stages[lead.stage] ?? 0) + 1;
      return {
        companyId: row.companyId,
        companyName: row.companyName,
        leadCount: row.leads.length,
        owners: [...new Set(row.leads.map((lead) => lead.ownerName))],
        currentStageDistribution: stages,
        averageLeadScore: avg(row.leads.map((lead) => lead.leadScore ?? 0)),
        informationCompleteness: avg(row.leads.map((lead) => leadInformationCompleteness(lead.info))),
      };
    })
    .sort((a, b) => b.leadCount - a.leadCount || a.companyName.localeCompare(b.companyName));

  return {
    filters,
    kpis: {
      newClientsAdded: leadsCreatedInPeriod.length,
      newClientsApproached: newLeadApproaches,
      pipelineValue: money(activeDeals, rule),
      requirementsAdded: requirements.length,
      leadInformationRatio: leads.length ? Math.round((informationTotal / leads.length) * 10) / 10 : 0,
      revenueAdded: money(wonDealsInPeriod, rule),
      conversionRate: percentage(convertedLeads, leads.length),
    },
    activeLeads: leads.filter((lead) => (ANALYTICS_ACTIVE_STAGES as readonly string[]).includes(lead.stage)).length,
    stageDistribution: ANALYTICS_STAGES.map((stage) => {
      const stageLeads = leads.filter((lead) => lead.stage === stage);
      return {
        stage,
        leadCount: stageLeads.length,
        percentageOfTotal: percentage(stageLeads.length, leads.length),
        requirementsCount: stageLeads.reduce((sum, lead) => sum + lead.requirements.length, 0),
        averageStageAgeDays: stageLeads.length ? Math.round(stageLeads.reduce((sum, lead) => sum + stageAgeDays(lead, now), 0) / stageLeads.length) : 0,
      };
    }),
    newBusinessVsRepeatBusiness: businessComparison(leads, period, now, rule, periods),
    companyAnalysis,
    requirementContributors,
    companyWiseLeads,
    sourceBreakdown: sourceBreakdown(leads),
    ownerQuality: ownerQuality(leads),
    missingFields: missingFields(leads),
  };
}
