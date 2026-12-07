import { Period, inPeriod, inPeriods } from './analytics-time';

/**
 * Requirements & Clients (unified Dashboard, 2026-11-25) as a pure function over canonical Requirement rows.
 *
 * Status groups use the 14 canonical requirement statuses:
 *   - converted: `Deal` (the requirement became a deal);
 *   - fulfilled: `Fulfillment`, `Scheduled`, `In Progress`, `Completed` (delivery has started or finished);
 *   - cancelled: `Cancelled`;
 *   - pending: every other status (received, in discussion, proposal, review, approved, on hold).
 * Trainer selection reads the requirement's trainer mappings: any APPROVED mapping is "Trainer approved", otherwise any mapping is
 * "Trainer shortlisted", otherwise "No trainer yet".
 */
export const REQUIREMENT_CONVERTED_STATUSES: ReadonlySet<string> = new Set(['Deal']);
export const REQUIREMENT_FULFILLED_STATUSES: ReadonlySet<string> = new Set(['Fulfillment', 'Scheduled', 'In Progress', 'Completed']);
export const REQUIREMENT_CANCELLED_STATUSES: ReadonlySet<string> = new Set(['Cancelled']);

export type RequirementGroup = 'pending' | 'converted' | 'fulfilled' | 'cancelled';

export function requirementGroup(status: string): RequirementGroup {
  if (REQUIREMENT_CONVERTED_STATUSES.has(status)) return 'converted';
  if (REQUIREMENT_FULFILLED_STATUSES.has(status)) return 'fulfilled';
  if (REQUIREMENT_CANCELLED_STATUSES.has(status)) return 'cancelled';
  return 'pending';
}

export function trainerSelection(statuses: readonly string[]): 'approved' | 'shortlisted' | 'none' {
  if (statuses.includes('APPROVED')) return 'approved';
  return statuses.length ? 'shortlisted' : 'none';
}

export interface ReportRequirement {
  status: string;
  createdAt: Date;
  /** The requirement owner, or its creator when it has no owner. */
  responsibleId: string | null;
  responsibleName: string | null;
  clientName: string | null;
  trainerStatuses: string[];
}

const NO_CLIENT = 'No client record';
const UNASSIGNED = 'Unassigned';

export function computeRequirementsReport(rows: ReportRequirement[], period: Period, periods?: readonly Period[]) {
  const kpis = { total: rows.length, addedInPeriod: 0, pending: 0, converted: 0, fulfilled: 0, cancelled: 0 };
  const byStatus = new Map<string, number>();
  const byClient = new Map<string, { clientName: string; requirements: number; pending: number; converted: number; fulfilled: number }>();
  const byOwner = new Map<string, { personId: string; personName: string; requirements: number; pending: number; converted: number; fulfilled: number }>();
  const trainer = { approved: 0, shortlisted: 0, none: 0 };
  for (const row of rows) {
    const group = requirementGroup(row.status);
    kpis[group]++;
    if (periods?.length ? inPeriods(row.createdAt, periods) : inPeriod(row.createdAt, period)) kpis.addedInPeriod++;
    byStatus.set(row.status, (byStatus.get(row.status) ?? 0) + 1);
    const clientName = row.clientName?.trim() || NO_CLIENT;
    const client = byClient.get(clientName.toLocaleLowerCase('en-US')) ?? { clientName, requirements: 0, pending: 0, converted: 0, fulfilled: 0 };
    client.requirements++;
    if (group !== 'cancelled') client[group]++;
    byClient.set(clientName.toLocaleLowerCase('en-US'), client);
    const ownerKey = row.responsibleId ?? '__unassigned__';
    const owner = byOwner.get(ownerKey) ?? { personId: ownerKey, personName: row.responsibleId ? row.responsibleName ?? UNASSIGNED : UNASSIGNED, requirements: 0, pending: 0, converted: 0, fulfilled: 0 };
    owner.requirements++;
    if (group !== 'cancelled') owner[group]++;
    byOwner.set(ownerKey, owner);
    trainer[trainerSelection(row.trainerStatuses)]++;
  }
  return {
    kpis,
    byStatus: [...byStatus].map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count || a.status.localeCompare(b.status)),
    byClient: [...byClient.values()].sort((a, b) => b.requirements - a.requirements || a.clientName.localeCompare(b.clientName)),
    byOwner: [...byOwner.values()].sort((a, b) => b.requirements - a.requirements || a.personName.localeCompare(b.personName)),
    trainerSelection: [
      { status: 'approved', label: 'Trainer approved', count: trainer.approved },
      { status: 'shortlisted', label: 'Trainer shortlisted', count: trainer.shortlisted },
      { status: 'none', label: 'No trainer yet', count: trainer.none },
    ],
  };
}
