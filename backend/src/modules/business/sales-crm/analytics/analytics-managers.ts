import { MoneyRule } from '../dashboard/dashboard-formulas';
import { ANALYTICS_ACTIVE_STAGES, FOLLOWUP_OVERDUE_MS } from './analytics.constants';
import { classifyFollowup, completedFollowupId, informationAddedCount, isConnectedCall, isEngagementActivity, isLeadCreation, leader, percentage } from './analytics-metrics';
import { money } from './analytics-overview';
import { Period, bucketOfDay, inPeriod, localDateKey, patternGranularity } from './analytics-time';
import { AActivity, ADeal, AFollowup, ALead, AnalyticsPerson } from './analytics.types';

export interface ManagerActivity extends AActivity { person: AnalyticsPerson }
export interface ManagerFollowup extends AFollowup { person: AnalyticsPerson }
export interface ManagerWonDeal { deal: ADeal; person: AnalyticsPerson }

interface PerfRow {
  personId: string;
  personName: string;
  role: string | null;
  department: string | null;
  newLeads: number;
  calls: number;
  connectedCalls: number;
  stageChanges: number;
  informationAdded: number;
  engagementActivities: number;
  onTimeFollowups: number;
  completedLateFollowups: number;
  pendingFollowups: number;
  overdueFollowups: number;
  missedFollowups: number;
  conversionsPerformed: number;
  currentLeadPortfolio: number;
}

interface PatternRow {
  newLeads: number;
  calls: number;
  connectedCalls: number;
  engagements: number;
  stageChanges: number;
  informationAdded: number;
  onTimeFollowups: number;
  completedLateFollowups: number;
  overdueFollowups: number;
  missedFollowups: number;
}

const emptyPattern = (): PatternRow => ({ newLeads: 0, calls: 0, connectedCalls: 0, engagements: 0, stageChanges: 0, informationAdded: 0, onTimeFollowups: 0, completedLateFollowups: 0, overdueFollowups: 0, missedFollowups: 0 });

/**
 * A10: the manager analysis. `leads` are the scoped leads (portfolio, tasks, attention counts); `activities`,
 * `followups` and `wonDeals` are the work of the people in the actor's scope, already read with the request filters.
 */
export function computeManagers(input: {
  leads: ALead[];
  period: Period;
  now: Date;
  timezone: string;
  rule: MoneyRule;
  filters: unknown;
  trackedPeople: AnalyticsPerson[];
  activities: ManagerActivity[];
  followups: ManagerFollowup[];
  wonDeals: ManagerWonDeal[];
  /** Leads scored 80+ with an engagement in the period, when the caller already asked the database; otherwise read from each lead's activities. */
  highScoreLeadIds?: Set<string>;
}) {
  const { leads, period, now, timezone, rule, filters, trackedPeople, activities, followups, wonDeals, highScoreLeadIds } = input;
  const inP = (date: Date) => inPeriod(date, period);
  const performance = new Map<string, PerfRow>();
  const pipelineDeals = new Map<string, ADeal[]>();
  const revenueDeals = new Map<string, ADeal[]>();
  const ensure = (person: AnalyticsPerson): PerfRow => {
    const existing = performance.get(person.id);
    if (existing) return existing;
    const created: PerfRow = {
      personId: person.id, personName: person.name, role: person.role, department: person.departmentName,
      newLeads: 0, calls: 0, connectedCalls: 0, stageChanges: 0, informationAdded: 0, engagementActivities: 0, onTimeFollowups: 0, completedLateFollowups: 0,
      pendingFollowups: 0, overdueFollowups: 0, missedFollowups: 0, conversionsPerformed: 0, currentLeadPortfolio: 0,
    };
    performance.set(person.id, created);
    return created;
  };
  trackedPeople.forEach(ensure);

  const recentPattern = new Map<string, PatternRow>();
  const granularity = patternGranularity(period);
  const patternRowOfDay = (day: string) => {
    const key = bucketOfDay(day, granularity);
    const row = recentPattern.get(key) ?? emptyPattern();
    recentPattern.set(key, row);
    return row;
  };
  const patternRow = (date: Date) => patternRowOfDay(localDateKey(date, timezone));

  for (const activity of activities) {
    const row = ensure(activity.person);
    const pattern = patternRow(activity.occurredAt);
    if (isLeadCreation(activity.activityType)) { row.newLeads++; pattern.newLeads++; }
    if (activity.activityType === 'Call') {
      row.calls++; pattern.calls++;
      if (isConnectedCall(activity.stageDetails)) { row.connectedCalls++; pattern.connectedCalls++; }
    }
    if (isEngagementActivity(activity.activityType)) { row.engagementActivities++; pattern.engagements++; }
    if (activity.activityType === 'Status Changed') {
      row.stageChanges++; pattern.stageChanges++;
      if (activity.newStage && ['Level 5', 'Level 6'].includes(activity.newStage)) row.conversionsPerformed++;
    }
    if (activity.activityType === 'Lead Updated') {
      const additions = informationAddedCount(activity.stageDetails);
      row.informationAdded += additions;
      pattern.informationAdded += additions;
    }
  }

  for (const { deal, person } of wonDeals) {
    ensure(person);
    const list = revenueDeals.get(person.id) ?? [];
    list.push(deal);
    revenueDeals.set(person.id, list);
  }

  const timeline = new Map<string, { onTime: number; completedLate: number; missed: number; overdue: number; pending: number }>();
  let onTime = 0, missed = 0, completedLate = 0, pending = 0, overdue = 0;
  let overdueTasks = 0, missedTasks = 0, leadsWithNoTask = 0, highScoreEngagements = 0;

  for (const lead of leads) {
    const ownerRow = lead.ownerId ? performance.get(lead.ownerId) : undefined;
    if (ownerRow) ownerRow.currentLeadPortfolio++;
    if (ownerRow && lead.ownerId && ['Level 5', 'Level 6'].includes(lead.stage)) {
      const list = pipelineDeals.get(lead.ownerId) ?? [];
      list.push(...lead.deals.filter((deal) => !['Won', 'Lost', 'Closed', 'Cancelled'].includes(deal.stage) && !['Won', 'Lost', 'Closed', 'Cancelled'].includes(deal.status)));
      pipelineDeals.set(lead.ownerId, list);
    }
    const openFollowups = lead.followups.filter((followup) => followup.status !== 'Completed');
    if ((ANALYTICS_ACTIVE_STAGES as readonly string[]).includes(lead.stage) && openFollowups.length === 0) leadsWithNoTask++;
    if (highScoreLeadIds ? highScoreLeadIds.has(lead.id) : (lead.leadScore ?? 0) >= 80 && lead.activities.some((activity) => isEngagementActivity(activity.activityType) && inP(activity.occurredAt))) highScoreEngagements++;
  }

  // The completion activity of each follow-up (who completed it), for the on-time and late credit.
  const completionBy = new Map<string, ManagerActivity>();
  for (const activity of activities) {
    if (activity.activityType !== 'Follow-up Done') continue;
    const id = completedFollowupId(activity.stageDetails);
    if (id && !completionBy.has(id)) completionBy.set(id, activity);
  }

  for (const followup of followups) {
    const status = classifyFollowup(followup.dueAt, followup.completedAt, now);
    if (followup.status !== 'Completed') {
      if (status === 'overdue') overdueTasks++;
      if (status === 'missed') missedTasks++;
    }
    const responsible = ensure(followup.person);
    if (status === 'pending') responsible.pendingFollowups++;
    if (status === 'overdue') responsible.overdueFollowups++;
    if (status === 'missed') responsible.missedFollowups++;
    if (!inP(followup.dueAt)) continue;
    const date = localDateKey(followup.dueAt, timezone);
    const bucket = timeline.get(date) ?? { onTime: 0, completedLate: 0, missed: 0, overdue: 0, pending: 0 };
    if (status === 'onTime') { onTime++; bucket.onTime++; }
    else if (status === 'completedLate') { completedLate++; bucket.completedLate++; }
    else if (status === 'missed') { missed++; bucket.missed++; }
    else if (status === 'overdue') { overdue++; bucket.overdue++; }
    else if (status === 'pending') { pending++; bucket.pending++; }
    const pattern = patternRowOfDay(date);
    if (status === 'onTime') pattern.onTimeFollowups++;
    if (status === 'completedLate') pattern.completedLateFollowups++;
    if (status === 'overdue') pattern.overdueFollowups++;
    if (status === 'missed') pattern.missedFollowups++;
    const completion = followup.completedAt ? completionBy.get(followup.id) : undefined;
    const completionRow = completion?.createdById ? performance.get(completion.createdById) : undefined;
    if (status === 'onTime' && completionRow) completionRow.onTimeFollowups++;
    if (status === 'completedLate' && completionRow) completionRow.completedLateFollowups++;
    timeline.set(date, bucket);
  }

  const people = [...performance.values()]
    .map((row) => ({
      ...row,
      pipelineOwned: money(pipelineDeals.get(row.personId) ?? [], rule),
      revenueGenerated: money(revenueDeals.get(row.personId) ?? [], rule),
      otherCalls: Math.max(0, row.calls - row.connectedCalls),
      connectionRate: percentage(row.connectedCalls, row.calls),
      totalActivity: row.newLeads + row.engagementActivities + row.stageChanges + row.informationAdded,
    }))
    .sort((a, b) => b.totalActivity - a.totalActivity || a.personName.localeCompare(b.personName));
  const totals = people.reduce(
    (sum, row) => ({
      newLeadsAdded: sum.newLeadsAdded + row.newLeads,
      callCount: sum.callCount + row.calls,
      connectedCalls: sum.connectedCalls + row.connectedCalls,
      engagements: sum.engagements + row.engagementActivities,
      stageChanges: sum.stageChanges + row.stageChanges,
      informationAdded: sum.informationAdded + row.informationAdded,
    }),
    { newLeadsAdded: 0, callCount: 0, connectedCalls: 0, engagements: 0, stageChanges: 0, informationAdded: 0 },
  );
  const pendingTasks = followups.filter((followup) => followup.status !== 'Completed' && now.getTime() - followup.dueAt.getTime() < FOLLOWUP_OVERDUE_MS).length;

  return {
    filters,
    kpis: { ...totals },
    attentionCounts: { overdueTasks, missedTasks, pendingTasks, leadsWithNoTask, highScoreEngagements, informationAdded: totals.informationAdded },
    followups: {
      onTime, completedLate, missed, overdue, pending,
      onTimeRate: percentage(onTime, onTime + completedLate),
      timeline: [...timeline].map(([date, values]) => ({ date, ...values })).sort((a, b) => a.date.localeCompare(b.date)),
    },
    recentPattern: {
      granularity: patternGranularity(period),
      timeline: [...recentPattern].map(([date, values]) => ({ date, ...values })).sort((a, b) => a.date.localeCompare(b.date)),
    },
    leaders: {
      leadGeneration: leader(people, 'newLeads'),
      calling: leader(people, 'calls'),
      stageMovement: leader(people, 'stageChanges'),
      information: leader(people, 'informationAdded'),
    },
    personPerformance: people,
  };
}
