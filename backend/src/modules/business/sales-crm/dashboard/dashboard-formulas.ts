import { Prisma } from '@prisma/client';
import { subDays } from 'date-fns';
import { FOLLOWUP_OVERDUE_GRACE_MS, isFollowupOverdue } from '../followups/followup-logic';
import {
  DashboardMode,
  FUNNEL_GROUPS,
  INACTIVE_LEAD_STAGES,
  NEEDS_ATTENTION_LIMIT,
  TERMINAL_DEAL_STAGES,
} from './dashboard.constants';
import { clockTime, todayBounds } from './dashboard-time';

/**
 * The Dashboard formulas D01-D13 as pure functions over already-loaded rows (WP-16). They are the standalone CRM's
 * `dashboard.service.ts` logic, ported without improvement; the service decides which rows to load and the response shaping
 * around them. Every difference from the source is listed in the WP-16 report:
 *   - deal money is `value_next` (Decimal) and a figure is `null` instead of a silent 0 when a deal in it is hidden from the
 *     caller (the source added 0 for a hidden deal);
 *   - rows the Apex schema allows to be empty (a lead with no owner, a follow-up with no creator or no due time) are handled
 *     explicitly instead of crashing.
 */

export interface DashLead { id: string; ownerId: string | null; ownerName: string | null; company: string; poc: string; leadStage: string; createdAt: Date }
export interface DashDeal { id: string; leadId: string; leadOwnerId: string | null; stage: string; amount: Prisma.Decimal; wonAt?: Date | null }
export interface DashRequirement { id: string; leadId: string; status: string; createdById: string | null; createdByName: string | null }
export interface DashFollowup { id: string; leadId: string; type: string; nextAction: string | null; status: string; dueAt: Date; createdById: string | null; createdByName: string | null }

export interface MoneyRule {
  /** `deals.amount.view`: every deal's amount is visible. */
  canViewAll: boolean;
  /** Whose own leads' deals are visible too; null for a person without deal access. */
  actorId: string | null;
}

export const UNASSIGNED_ID = 'unassigned';
const UNASSIGNED_NAME = 'Unassigned';

const isActiveDeal = (deal: { stage: string }) => !(TERMINAL_DEAL_STAGES as readonly string[]).includes(deal.stage);
const canSee = (deal: DashDeal, rule: MoneyRule) => rule.canViewAll || (deal.leadOwnerId !== null && deal.leadOwnerId === rule.actorId);

/** Sum the amounts of `deals` for the caller: a figure, or `null` when any of them is hidden from the caller. */
export function visibleSum(deals: DashDeal[], rule: MoneyRule): number | null {
  if (deals.some((deal) => !canSee(deal, rule))) return null;
  return deals.reduce((sum, deal) => sum.plus(deal.amount), new Prisma.Decimal(0)).toNumber();
}

/** D01-D10. `leads` are the scoped, non-archived leads created in the selected range; the rest belong to those leads. */
export function computeSummary(input: { leads: DashLead[]; deals: DashDeal[]; requirements: DashRequirement[]; rule: MoneyRule; now: Date }) {
  const { leads, deals, requirements, rule, now } = input;
  const total = leads.length;
  const active = leads.filter((lead) => !(INACTIVE_LEAD_STAGES as readonly string[]).includes(lead.leadStage));
  const activeDeals = deals.filter(isActiveDeal);
  const wonDeals = deals.filter((deal) => deal.stage === 'Won');
  const leadsWithWon = new Set(wonDeals.map((deal) => deal.leadId));
  const leadsWithRequirements = new Set(requirements.map((requirement) => requirement.leadId));
  const sevenDaysAgo = subDays(now, 7);
  const opportunityValue = visibleSum(activeDeals, rule);
  const revenue = visibleSum(wonDeals, rule);
  const revenueTrendYear = now.getUTCFullYear();
  const revenueTrend = Array.from({ length: 4 }, (_unused, index) => {
    const quarterDeals = wonDeals.filter((deal) => deal.wonAt
      && deal.wonAt.getUTCFullYear() === revenueTrendYear
      && Math.floor(deal.wonAt.getUTCMonth() / 3) === index);
    return { label: `Q${index + 1}`, value: visibleSum(quarterDeals, rule) };
  });
  const revenueTrendExcludedDeals = wonDeals.filter((deal) => !deal.wonAt || deal.wonAt.getUTCFullYear() !== revenueTrendYear).length;
  const convertedLeads = leads.filter((lead) => leadsWithWon.has(lead.id)).length;

  return {
    totalLeads: total,
    activeLeads: active.length,
    activeLeadsPercentage: total ? Math.round((active.length / total) * 100) : 0,
    newLeads: leads.filter((lead) => lead.createdAt >= sevenDaysAgo).length,
    conversionRate: total ? Math.round((convertedLeads / total) * 100) : 0,
    convertedLeads,
    opportunityPipeline: activeDeals.length,
    opportunityValue,
    revenue,
    revenueTrendYear,
    revenueTrend,
    revenueTrendExcludedDeals,
    requirementsCaptured: {
      total: leads.filter((lead) => leadsWithRequirements.has(lead.id) || lead.leadStage === 'Level 4(A)').length,
      // TQ-12 (approved): requirements are created as "Requirement Received", so they count as in progress, never new.
      new: requirements.filter((requirement) => requirement.status === 'New Requirement').length,
      inProgress: requirements.filter((requirement) => !['New Requirement', 'Deal'].includes(requirement.status)).length,
      converted: requirements.filter((requirement) => requirement.status === 'Deal').length,
    },
    activeDeals: { count: activeDeals.length, value: opportunityValue },
    leadFunnel: computeFunnel(leads),
    moneyHidden: opportunityValue === null || revenue === null,
  };
}

/** D10: seven groups; the bottleneck is the first open group (not "Closed") holding the maximum count, when that is above zero. */
export function computeFunnel(leads: DashLead[]) {
  const result = FUNNEL_GROUPS.map(([groupName, stages, meaning, color]) => ({
    groupName,
    stages: [...stages],
    count: leads.filter((lead) => (stages as readonly string[]).includes(lead.leadStage)).length,
    meaning,
    color,
    isBottleneck: false,
  }));
  const open = result.slice(0, -1);
  const max = Math.max(0, ...open.map((row) => row.count));
  const bottleneck = open.find((row) => row.count === max && max > 0);
  if (bottleneck) bottleneck.isBottleneck = true;
  return result;
}

/** D11. `leads` are every scoped lead (the reporting range is ignored); personal mode also includes leads the actor authored work on. */
export function computeActionBoard(input: { leads: DashLead[]; followups: DashFollowup[]; requirements: DashRequirement[]; actorId: string; mode: DashboardMode; timezone: string; now: Date }) {
  const { leads, followups, requirements, actorId, mode, timezone, now } = input;
  const { start, end } = todayBounds(timezone, now);
  const followupsByLead = groupBy(followups, (followup) => followup.leadId);
  const requirementsByLead = groupBy(requirements, (requirement) => requirement.leadId);

  const workList: Array<{ id: string; time: string; type: string; leadCompany: string; owner: string; action: string; leadId: string; status: 'Overdue' | 'Pending'; dueAt: string }> = [];
  const overdueFollowups: Array<{ followupId: string; leadId: string; company: string; poc: string; followupType: string; nextAction: string; dueAt: string; createdById: string | null; createdByName: string | null; overdueSince: string }> = [];
  let callsDue = 0;
  let followupsDue = 0;
  let meetingsToday = 0;
  let requirementsPending = 0;

  for (const lead of leads) {
    requirementsPending += (requirementsByLead.get(lead.id) ?? []).filter(
      (requirement) => !['Deal', 'Proposal'].includes(requirement.status) && (mode !== 'personal' || requirement.createdById === actorId),
    ).length;
    for (const followup of followupsByLead.get(lead.id) ?? []) {
      if (followup.status === 'Completed') continue;
      const overdue = isFollowupOverdue(followup, now);
      if (overdue && lead.ownerId === actorId) {
        overdueFollowups.push({
          followupId: followup.id, leadId: lead.id, company: lead.company, poc: lead.poc, followupType: followup.type, nextAction: followup.nextAction ?? '',
          dueAt: followup.dueAt.toISOString(), createdById: followup.createdById, createdByName: followup.createdByName,
          overdueSince: new Date(followup.dueAt.getTime() + FOLLOWUP_OVERDUE_GRACE_MS).toISOString(),
        });
      }
      if (mode === 'personal' && followup.createdById !== actorId) continue;
      const isToday = followup.dueAt >= start && followup.dueAt < end;
      if (!overdue && !isToday) continue;
      followupsDue += 1;
      if (followup.type.toLowerCase().includes('call')) callsDue += 1;
      if (isToday && followup.type.toLowerCase().includes('meet')) meetingsToday += 1;
      workList.push({
        id: followup.id, time: clockTime(followup.dueAt, timezone), type: followup.type, leadCompany: `${lead.poc} / ${lead.company}`,
        owner: followup.createdByName ?? '', action: followup.nextAction ?? '', leadId: lead.id, status: overdue ? 'Overdue' : 'Pending', dueAt: followup.dueAt.toISOString(),
      });
    }
  }
  workList.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  overdueFollowups.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  return { summary: { callsDue, followupsOverdue: overdueFollowups.length, followupsDue, meetingsToday, requirementsPending }, overdueFollowups, workList };
}

export interface OwnerRow { ownerId: string; ownerName: string; leads: number; followups: number; requirements: number; deals: number; risk: number; duplicateAttempts: number }

/** D12 without the audit counts (added by the caller). `leadsWithoutActivity` are the ids of leads with no activity at all. */
export function computeOwnerPerformance(input: { leads: DashLead[]; deals: DashDeal[]; followups: DashFollowup[]; requirements: DashRequirement[]; leadsWithoutActivity: Set<string>; now: Date }) {
  const { leads, deals, followups, requirements, leadsWithoutActivity, now } = input;
  const map = new Map<string, OwnerRow>();
  const ensure = (ownerId: string | null, ownerName: string | null): OwnerRow => {
    const id = ownerId ?? UNASSIGNED_ID;
    const existing = map.get(id);
    if (existing) return existing;
    const created: OwnerRow = { ownerId: id, ownerName: ownerName ?? UNASSIGNED_NAME, leads: 0, followups: 0, requirements: 0, deals: 0, risk: 0, duplicateAttempts: 0 };
    map.set(id, created);
    return created;
  };
  const dealsByLead = groupBy(deals, (deal) => deal.leadId);
  const followupsByLead = groupBy(followups, (followup) => followup.leadId);
  const requirementsByLead = groupBy(requirements, (requirement) => requirement.leadId);

  for (const lead of leads) {
    const row = ensure(lead.ownerId, lead.ownerName);
    row.leads += 1;
    row.deals += (dealsByLead.get(lead.id) ?? []).filter(isActiveDeal).length;
    for (const followup of followupsByLead.get(lead.id) ?? []) {
      if (followup.status === 'Completed') continue;
      // A follow-up with no recorded creator (migrated history) counts against the lead's owner.
      const assignee = followup.createdById ? ensure(followup.createdById, followup.createdByName) : row;
      assignee.followups += 1;
      if (isFollowupOverdue(followup, now)) assignee.risk += 1;
    }
    for (const requirement of requirementsByLead.get(lead.id) ?? []) {
      if (requirement.status === 'Deal') continue;
      const assignee = requirement.createdById ? ensure(requirement.createdById, requirement.createdByName) : row;
      assignee.requirements += 1;
    }
    if (leadsWithoutActivity.has(lead.id) && lead.leadStage !== 'Created') row.risk += 1;
  }
  return { rows: map, ensure };
}

/** D13: at most 20 alerts, in lead order and, within a lead, in the source's category order. */
export function computeNeedsAttention(input: { leads: DashLead[]; followups: DashFollowup[]; requirements: DashRequirement[]; deals: DashDeal[]; leadsWithoutActivity: Set<string>; leadsWithFollowups: Set<string>; actorId: string; mode: DashboardMode; now: Date }) {
  const { leads, followups, requirements, deals, leadsWithoutActivity, leadsWithFollowups, actorId, mode, now } = input;
  const followupsByLead = groupBy(followups, (followup) => followup.leadId);
  const requirementsByLead = groupBy(requirements, (requirement) => requirement.leadId);
  const dealsByLead = groupBy(deals, (deal) => deal.leadId);
  const items: Array<{ id: string; title: string; instruction: string; type: 'warning' | 'error'; leadId: string }> = [];

  for (const lead of leads) {
    const ownAlert = mode !== 'personal' || lead.ownerId === actorId;
    const leadFollowups = followupsByLead.get(lead.id) ?? [];
    if (ownAlert && leadsWithoutActivity.has(lead.id) && !['Closed', 'Invalid', 'Hold', 'Created'].includes(lead.leadStage)) {
      items.push({ id: `no-activity-${lead.id}`, title: 'No Activity', instruction: `Log activity for ${lead.company}`, type: 'error', leadId: lead.id });
    }
    for (const followup of leadFollowups) {
      if (mode === 'personal' && followup.createdById !== actorId) continue;
      if (isFollowupOverdue(followup, now)) {
        items.push({ id: `overdue-${followup.id}`, title: 'Overdue Follow-up', instruction: `Complete ${followup.type} for ${lead.company}`, type: 'error', leadId: lead.id });
      }
    }
    if (ownAlert && lead.leadStage === 'Level 1' && !leadsWithFollowups.has(lead.id)) {
      items.push({ id: `callback-${lead.id}`, title: 'Level 1 No Callback', instruction: `Set callback date for ${lead.company}`, type: 'warning', leadId: lead.id });
    }
    if (ownAlert && lead.leadStage === 'Level 4(A)' && !(requirementsByLead.get(lead.id) ?? []).length) {
      items.push({ id: `requirement-${lead.id}`, title: 'Level 4(A) Stuck', instruction: `Add requirements for ${lead.company}`, type: 'warning', leadId: lead.id });
    }
    for (const deal of ownAlert ? dealsByLead.get(lead.id) ?? [] : []) {
      if (deal.stage === 'Payment Pending') {
        items.push({ id: `payment-${deal.id}`, title: 'Payment Pending', instruction: `Follow up payment for ${lead.company}`, type: 'warning', leadId: lead.id });
      }
    }
  }
  return items.slice(0, NEEDS_ATTENTION_LIMIT);
}

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const list = map.get(k);
    if (list) list.push(row);
    else map.set(k, [row]);
  }
  return map;
}
