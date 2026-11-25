import { ANALYTICS_STAGES } from './analytics.constants';
import { FOLLOWUP_MISSED_MS, FOLLOWUP_OVERDUE_MS, ANALYTICS_ACTIVE_STAGES } from './analytics.constants';
import { isEngagementActivity, normalizedCompanyKey } from './analytics-metrics';
import { Period, inPeriod } from './analytics-time';
import { ALead } from './analytics.types';

export interface LifecycleMove {
  createdById: string;
  personName: string;
  actorDepartmentId: string | null;
  personDepartmentId: string | null;
  personDepartmentName: string | null;
  previousStage: string | null;
  newStage: string | null;
}

/** A11: who moved leads between which stages in the period. `departmentNames` resolves the actor department stored on each activity. */
export function computeLifecycle(input: { moves: LifecycleMove[]; departmentNames: Map<string, string>; filters: unknown }) {
  const transitions = new Map<string, number>();
  for (const move of input.moves) {
    if (!move.previousStage || !move.newStage) continue;
    const key = [
      move.createdById,
      move.personName,
      move.actorDepartmentId ?? move.personDepartmentId ?? '',
      input.departmentNames.get(move.actorDepartmentId ?? '') ?? move.personDepartmentName ?? '',
      move.previousStage,
      move.newStage,
    ].join('\u0000');
    transitions.set(key, (transitions.get(key) ?? 0) + 1);
  }
  const rows = [...transitions].map(([key, movementCount]) => {
    const [employeeId, employeeName, departmentId, departmentName, previousStage, newStage] = key.split('\u0000');
    return {
      employeeId,
      employeeName,
      departmentId,
      departmentName,
      previousStage,
      newStage,
      direction: ANALYTICS_STAGES.indexOf(newStage as never) >= ANALYTICS_STAGES.indexOf(previousStage as never) ? 'forward' : 'backward',
      movementCount,
    };
  });
  return { filters: input.filters, totalMovements: rows.reduce((sum, row) => sum + row.movementCount, 0), stages: [...ANALYTICS_STAGES], transitions: rows };
}

const DRILLDOWN_KINDS = ['attention.overdue', 'attention.missed', 'attention.pending', 'attention.no-task', 'attention.high-score', 'attention.information', 'manager', 'company', 'stage-movement'] as const;
export type DrilldownKind = (typeof DRILLDOWN_KINDS)[number];

const baseLead = (lead: ALead) => ({ leadId: lead.id, company: lead.company, poc: lead.poc, owner: lead.ownerName, stage: lead.stage });

/** A12 for the kinds that read the scoped leads (everything except `manager`, which needs a person lookup). */
export function computeDrilldown(input: { kind: Exclude<DrilldownKind, 'manager'>; key: string; leads: ALead[]; period: Period; now: Date }) {
  const { kind, key, leads, period, now } = input;
  if (kind === 'company') {
    const matches = leads.filter((lead) => normalizedCompanyKey(lead.companyId, lead.company) === key);
    return { kind, title: matches[0]?.company ?? 'Company', records: matches.map(baseLead) };
  }
  if (kind === 'stage-movement') {
    const [previousStage, newStage] = key.split('|');
    return {
      kind,
      title: `${previousStage} to ${newStage}`,
      records: leads.flatMap((lead) =>
        lead.activities
          .filter((activity) => activity.activityType === 'Status Changed' && activity.previousStage === previousStage && activity.newStage === newStage && inPeriod(activity.occurredAt, period))
          .map((activity) => ({ ...baseLead(lead), previousStage, newStage, changedBy: activity.createdByName, movementDate: activity.occurredAt.toISOString() })),
      ),
    };
  }
  const records = leads.filter((lead) => {
    const open = lead.followups.filter((item) => item.status !== 'Completed');
    const age = (item: { dueAt: Date }) => now.getTime() - item.dueAt.getTime();
    if (kind === 'attention.overdue') return open.some((item) => age(item) >= FOLLOWUP_OVERDUE_MS && age(item) < FOLLOWUP_MISSED_MS);
    if (kind === 'attention.missed') return open.some((item) => age(item) >= FOLLOWUP_MISSED_MS);
    if (kind === 'attention.pending') return open.some((item) => age(item) < FOLLOWUP_OVERDUE_MS);
    if (kind === 'attention.no-task') return (ANALYTICS_ACTIVE_STAGES as readonly string[]).includes(lead.stage) && open.length === 0;
    if (kind === 'attention.high-score') return (lead.leadScore ?? 0) >= 80 && lead.activities.some((item) => isEngagementActivity(item.activityType) && inPeriod(item.occurredAt, period));
    return lead.activities.some((item) => item.activityType === 'Lead Updated' && inPeriod(item.occurredAt, period));
  });
  return { kind, title: kind.replace('attention.', '').replace('-', ' '), records: records.map(baseLead) };
}

export { DRILLDOWN_KINDS };
