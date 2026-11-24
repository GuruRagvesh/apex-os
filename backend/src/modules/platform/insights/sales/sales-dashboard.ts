import { EMPTY_GROUP_LABEL, percentOf } from '../insights-shared.definitions';
import {
  DASHBOARD_NOT_AVAILABLE,
  OTHER_SOURCES_LABEL,
  SOURCE_SLICES_MAX,
  followupDay,
  salesFlags,
  sourceLabel,
} from './sales.definitions';
import type { SalesDashboardData, SalesPeriodKind } from './sales-insights.types';

/**
 * Dashboard 08 (Sales) in the Night Blue layout. Pure: the service loads the
 * stored leads and waiting follow-ups (already narrowed to the reader's scope
 * and filters); this file only counts them.
 *
 * Only stored rows are counted. Deals are never read: every deal number is
 * null with a reason (DASHBOARD_NOT_AVAILABLE).
 */

export interface DashboardLead {
  createdAt: Date;
  leadSource: string | null;
  owner: {
    id: string;
    name: string;
    isActive: boolean;
    lastWorkingDate: Date | null;
    department: { id: string; name: string } | null;
  } | null;
}

export interface DashboardFollowup {
  followupDate: string;
  lead: { owner: { id: string } | null };
}

export interface SalesDashboardInput {
  kind: SalesPeriodKind;
  key: string;
  from: string;
  to: string;
  /** Last day counted: the period's end, or today when the period is still running. */
  until: string;
  today: string;
  /** Start of `from` and end (exclusive) of `until` in company time. */
  start: Date;
  end: Date;
  /** Chart 1: the company financial year holding the period ('yyyy-MM-dd' bounds). */
  fy: { label: string; from: string; to: string; months: Array<{ key: string; start: Date; end: Date }> };
  leads: DashboardLead[];
  followups: DashboardFollowup[];
}

const byName = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });
const inSpan = (at: Date, start: Date, end: Date) => at.getTime() >= start.getTime() && at.getTime() < end.getTime();

function hasLeft(owner: NonNullable<DashboardLead['owner']>, today: string): boolean {
  if (!owner.isActive) return true;
  return owner.lastWorkingDate !== null && new Date(owner.lastWorkingDate).toISOString().slice(0, 10) < today;
}

/**
 * Sources most first (named ones A to Z on a tie), "No source" last. When
 * there are more than SOURCE_SLICES_MAX slices, the smallest named sources are
 * added up as "Other sources" so the total never changes.
 */
export function sourceSlices(counts: Map<string | null, number>): SalesDashboardData['charts']['leadsBySource'] {
  const named = [...counts.entries()]
    .filter(([source]) => source !== null)
    .map(([source, leads]) => ({ source, label: source as string, leads }))
    .sort((a, b) => b.leads - a.leads || byName(a.label, b.label));
  const none = counts.get(null) ?? 0;
  const noneRow = none > 0 ? [{ source: null, label: EMPTY_GROUP_LABEL.source, leads: none }] : [];
  const room = SOURCE_SLICES_MAX - noneRow.length;
  if (named.length <= room) return [...named, ...noneRow];
  const kept = named.slice(0, room - 1);
  const rest = named.slice(room - 1).reduce((t, r) => t + r.leads, 0);
  return [...kept, { source: OTHER_SOURCES_LABEL, label: OTHER_SOURCES_LABEL, leads: rest }, ...noneRow];
}

export function buildSalesDashboard(input: SalesDashboardInput): Omit<SalesDashboardData, 'filters'> {
  const newLeads = input.leads.filter((l) => inSpan(new Date(l.createdAt), input.start, input.end));

  // ── Slot 1: leads by month of the year ──────────────────────────────────
  const thisMonth = input.today.slice(0, 7);
  const leadsByMonth = input.fy.months.map((m) => ({
    key: m.key,
    leads: m.key > thisMonth ? null : input.leads.filter((l) => inSpan(new Date(l.createdAt), m.start, m.end)).length,
  }));

  // ── Slot 2: new leads by source ("No source" kept) ──────────────────────
  const sources = new Map<string | null, number>();
  for (const lead of newLeads) {
    const source = sourceLabel(lead.leadSource);
    sources.set(source, (sources.get(source) ?? 0) + 1);
  }

  // ── Slot 3: new leads by owner ("No owner" kept) ────────────────────────
  type OwnerRow = SalesDashboardData['charts']['leadsAndWonByOwner'][number];
  const owners = new Map<string, OwnerRow>();
  for (const lead of newLeads) {
    const o = lead.owner;
    const key = o?.id ?? '';
    const row: OwnerRow = owners.get(key) ?? {
      userId: o?.id ?? null,
      name: o?.name ?? EMPTY_GROUP_LABEL.owner,
      department: o?.department ? { id: o.department.id, name: o.department.name } : { id: null, name: null },
      hasLeft: o ? hasLeft(o, input.today) : false,
      leads: 0,
      dealsWon: null,
    };
    row.leads += 1;
    owners.set(key, row);
  }
  const ownerRows = [...owners.values()].sort((a, b) => {
    if (a.userId === null) return 1;
    if (b.userId === null) return -1;
    return byName(a.name, b.name) || (a.userId < b.userId ? -1 : 1);
  });

  // ── Follow-ups set for today (the service reads only those) ────────────
  const dueByOwner = new Map<string, number>();
  for (const f of input.followups) {
    if (followupDay(f.followupDate) !== input.today) continue;
    const key = f.lead.owner?.id ?? '';
    dueByOwner.set(key, (dueByOwner.get(key) ?? 0) + 1);
  }
  const followupsDue = [...dueByOwner.values()].reduce((t, n) => t + n, 0);

  return {
    period: { kind: input.kind, key: input.key, from: input.from, to: input.to, until: input.until },
    today: input.today,
    kpis: {
      newLeads: newLeads.length,
      followupsDue,
      followupsMissed: null,
      openDeals: null,
      dealsWon: null,
      valueWon: null,
    },
    charts: {
      leadsByMonth: { fy: input.fy.label, from: input.fy.from, to: input.fy.to, rows: leadsByMonth },
      leadsBySource: sourceSlices(sources),
      leadsAndWonByOwner: ownerRows,
      followupsVsWonByOwner: null,
      valueWonTrend: null,
      openDealsByStage: null,
    },
    shares: { noSource: percentOf(sources.get(null) ?? 0, newLeads.length) },
    notAvailable: { ...DASHBOARD_NOT_AVAILABLE },
    flags: salesFlags({
      followupsDueByOwner: [...dueByOwner.values()],
      newLeads: newLeads.length,
      noSourceLeads: sources.get(null) ?? 0,
      leadsWithLeaver: ownerRows.filter((r) => r.hasLeft).reduce((t, r) => t + r.leads, 0),
    }),
  };
}
