import { MoneyRule } from '../dashboard/dashboard-formulas';
import { FOLLOWUP_OVERDUE_MS, HIGH_SCORE_THRESHOLD } from './analytics.constants';
import { classifyFollowup, completedFollowupId, informationAddedCount, isCompletedCall, isCompletedMeeting, isConnectedCall, isEngagementActivity, leader, percentage } from './analytics-metrics';
import { UNASSIGNED_PERSON_ID, UNASSIGNED_PERSON_NAME, canonicalNewLeads, newLeadsByCreator } from './analytics-new-leads';
import { money } from './analytics-overview';
import { Period, bucketOfDay, inPeriod, inPeriods, localDateKey, patternGranularity } from './analytics-time';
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
  meetings: number;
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
  meetings: number;
  engagements: number;
  stageChanges: number;
  informationAdded: number;
  onTimeFollowups: number;
  completedLateFollowups: number;
  overdueFollowups: number;
  missedFollowups: number;
}

const emptyPattern = (): PatternRow => ({ newLeads: 0, calls: 0, connectedCalls: 0, meetings: 0, engagements: 0, stageChanges: 0, informationAdded: 0, onTimeFollowups: 0, completedLateFollowups: 0, overdueFollowups: 0, missedFollowups: 0 });

/**
 * A10: the manager analysis. `leads` are the scoped leads (portfolio, tasks, attention counts); `activities`,
 * `followups` and `wonDeals` are the work of the people in the actor's scope, already read with the request filters.
 */
export function computeManagers(input: {
  leads: ALead[];
  period: Period;
  periods?: readonly Period[];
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
  /** Creator of each lead's earliest creation activity, for leads whose own creator is missing (see `canonicalNewLeads`). */
  creationActors?: ReadonlyMap<string, string | null>;
  employeeId?: string | null;
  /** The chart grouping the person chose (By Day / Week / Month); otherwise derived from the period length. */
  granularity?: 'day' | 'week' | 'month';
  /** Leads with No Task under the approved rule (`isLeadWithNoTask`), counted by the caller from the database. */
  leadsWithNoTask?: number;
}) {
  const { leads, period, periods, now, timezone, rule, filters, trackedPeople, activities, followups, wonDeals, highScoreLeadIds, creationActors, employeeId } = input;
  const inP = (date: Date) => periods?.length ? inPeriods(date, periods) : inPeriod(date, period);
  const performance = new Map<string, PerfRow>();
  const pipelineDeals = new Map<string, ADeal[]>();
  const revenueDeals = new Map<string, ADeal[]>();
  // Won revenue by the canonical won date (`wonAt`), bucketed like the pattern chart; a bucket holding a hidden deal is null.
  const revenueBuckets = new Map<string, ADeal[]>();
  const ensure = (person: AnalyticsPerson): PerfRow => {
    const existing = performance.get(person.id);
    if (existing) return existing;
    const created: PerfRow = {
      personId: person.id, personName: person.name, role: person.role, department: person.departmentName,
      newLeads: 0, calls: 0, connectedCalls: 0, meetings: 0, stageChanges: 0, informationAdded: 0, engagementActivities: 0, onTimeFollowups: 0, completedLateFollowups: 0,
      pendingFollowups: 0, overdueFollowups: 0, missedFollowups: 0, conversionsPerformed: 0, currentLeadPortfolio: 0,
    };
    performance.set(person.id, created);
    return created;
  };
  trackedPeople.forEach(ensure);
  const trackedIds = new Set(trackedPeople.map((person) => person.id));

  const recentPattern = new Map<string, PatternRow>();
  const granularity = input.granularity ?? patternGranularity(period);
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
    if (isCompletedMeeting(activity.activityType)) { row.meetings++; pattern.meetings++; }
    if (isCompletedCall(activity.activityType)) {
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

  // New leads are distinct lead records (never creation activities), dated by the lead's own createdAt, credited to the lead's creator.
  const newLeads = canonicalNewLeads({ leads, period, periods, creationActors, employeeId });
  const attributed = newLeadsByCreator(newLeads, trackedIds);
  for (const [personId, count] of attributed.byPerson) { const row = performance.get(personId); if (row) row.newLeads += count; }
  for (const { lead } of newLeads) patternRow(lead.createdAt).newLeads++;

  for (const { deal, person } of wonDeals) {
    ensure(person);
    const list = revenueDeals.get(person.id) ?? [];
    list.push(deal);
    revenueDeals.set(person.id, list);
    const bucket = bucketOfDay(localDateKey(deal.wonAt as Date, timezone), granularity);
    const inBucket = revenueBuckets.get(bucket) ?? [];
    inBucket.push(deal);
    revenueBuckets.set(bucket, inBucket);
  }

  const timeline = new Map<string, { onTime: number; completedLate: number; missed: number; overdue: number; pending: number }>();
  let onTime = 0, missed = 0, completedLate = 0, pending = 0, overdue = 0;
  let overdueTasks = 0, missedTasks = 0, highScoreEngagements = 0;
  const leadsWithNoTask = input.leadsWithNoTask ?? 0;

  for (const lead of leads) {
    const ownerRow = lead.ownerId ? performance.get(lead.ownerId) : undefined;
    if (ownerRow) ownerRow.currentLeadPortfolio++;
    if (ownerRow && lead.ownerId && ['Level 5', 'Level 6'].includes(lead.stage)) {
      const list = pipelineDeals.get(lead.ownerId) ?? [];
      list.push(...lead.deals.filter((deal) => !['Won', 'Lost', 'Closed', 'Cancelled'].includes(deal.stage) && !['Won', 'Lost', 'Closed', 'Cancelled'].includes(deal.status)));
      pipelineDeals.set(lead.ownerId, list);
    }
    if (highScoreLeadIds ? highScoreLeadIds.has(lead.id) : (lead.leadScore ?? 0) >= HIGH_SCORE_THRESHOLD && lead.activities.some((activity) => isEngagementActivity(activity.activityType) && inP(activity.occurredAt))) highScoreEngagements++;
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

  const unassignedRow: PerfRow[] = attributed.unassigned > 0 ? [{
    personId: UNASSIGNED_PERSON_ID, personName: UNASSIGNED_PERSON_NAME, role: null, department: null, newLeads: attributed.unassigned, calls: 0, connectedCalls: 0, meetings: 0, stageChanges: 0, informationAdded: 0,
    engagementActivities: 0, onTimeFollowups: 0, completedLateFollowups: 0, pendingFollowups: 0, overdueFollowups: 0, missedFollowups: 0, conversionsPerformed: 0, currentLeadPortfolio: 0,
  }] : [];
  const people = [...performance.values(), ...unassignedRow]
    .map((row) => ({
      ...row,
      pipelineOwned: money(pipelineDeals.get(row.personId) ?? [], rule),
      revenueGenerated: money(revenueDeals.get(row.personId) ?? [], rule),
      otherCalls: Math.max(0, row.calls - row.connectedCalls),
      connectionRate: percentage(row.connectedCalls, row.calls),
      totalActivity: row.newLeads + row.engagementActivities + row.stageChanges + row.informationAdded,
    }))
    .sort((a, b) => Number(a.personId === UNASSIGNED_PERSON_ID) - Number(b.personId === UNASSIGNED_PERSON_ID) || b.totalActivity - a.totalActivity || a.personName.localeCompare(b.personName));
  const namedPeople = people.filter((row) => row.personId !== UNASSIGNED_PERSON_ID);
  const totals = people.reduce(
    (sum, row) => ({
      newLeadsAdded: sum.newLeadsAdded + row.newLeads,
      callCount: sum.callCount + row.calls,
      connectedCalls: sum.connectedCalls + row.connectedCalls,
      meetings: sum.meetings + row.meetings,
      engagements: sum.engagements + row.engagementActivities,
      stageChanges: sum.stageChanges + row.stageChanges,
      informationAdded: sum.informationAdded + row.informationAdded,
    }),
    { newLeadsAdded: 0, callCount: 0, connectedCalls: 0, meetings: 0, engagements: 0, stageChanges: 0, informationAdded: 0 },
  );
  const pendingTasks = followups.filter((followup) => followup.status !== 'Completed' && now.getTime() - followup.dueAt.getTime() < FOLLOWUP_OVERDUE_MS).length;

  return {
    filters,
    kpis: { ...totals, otherCalls: Math.max(0, totals.callCount - totals.connectedCalls), newLeadsUnassigned: attributed.unassigned },
    attentionCounts: { overdueTasks, missedTasks, pendingTasks, leadsWithNoTask, highScoreEngagements, informationAdded: totals.informationAdded },
    followups: {
      onTime, completedLate, missed, overdue, pending,
      onTimeRate: percentage(onTime, onTime + completedLate),
      timeline: [...timeline].map(([date, values]) => ({ date, ...values })).sort((a, b) => a.date.localeCompare(b.date)),
    },
    recentPattern: {
      granularity,
      timeline: [...recentPattern].map(([date, values]) => ({ date, ...values })).sort((a, b) => a.date.localeCompare(b.date)),
    },
    leaders: {
      leadGeneration: leader(namedPeople, 'newLeads'),
      calling: leader(namedPeople, 'calls'),
      stageMovement: leader(namedPeople, 'stageChanges'),
      information: leader(namedPeople, 'informationAdded'),
      // Unified Dashboard Activity Leaders (2026-11-25): explicit completed work only.
      connectedCalls: leader(namedPeople, 'connectedCalls'),
      meetings: leader(namedPeople, 'meetings'),
      followups: leader(namedPeople.map((row) => ({ ...row, followupsCompleted: row.onTimeFollowups + row.completedLateFollowups })), 'followupsCompleted'),
      engagements: leader(namedPeople, 'engagementActivities'),
    },
    personPerformance: people,
    revenueTrend: [...revenueBuckets].map(([date, deals]) => ({ date, value: money(deals, rule), deals: deals.length })).sort((a, b) => a.date.localeCompare(b.date)),
  };
}
