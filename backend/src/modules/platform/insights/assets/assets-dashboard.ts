import { EMPTY_GROUP_LABEL, percentOf } from '../insights-shared.definitions';
import {
  ASSET_GROUP_LABEL,
  MAX_TYPE_SERIES,
  STATUS_SLICE_WORDS,
  assetsFlags,
  holderHasLeft,
  holderLink,
  itemState,
  kindLabel,
  type HolderLink,
  type ItemState,
  type PersonLink,
} from './assets.definitions';
import type { AssetsDashboardData, AssetsGroupRow } from './assets-insights.types';

/**
 * Dashboard 07 in the Night Blue layout: six KPIs and six charts from stored
 * asset records. Pure: the service loads the rows, this file only counts them
 * with the same per-item rules (itemState, holderLink) as the older page.
 */

export interface DashboardAllocation {
  id: string;
  employeeId: string | null;
  /** 'yyyy-MM-dd'. */
  fromDate: string;
}

export interface DashboardAsset {
  id: string;
  status: string;
  /** AssetType.name as stored; null = no type. */
  typeName: string | null;
  /** Open hand-outs only (returned = false). */
  allocations: DashboardAllocation[];
}

export interface DashboardPerson extends PersonLink {
  isActive: boolean;
  lastWorkingDate: Date | null;
  department: { id: string; name: string } | null;
}

export interface AssetsDashboardInput {
  /** Company today, 'yyyy-MM-dd'. */
  today: string;
  /** The chosen month, 'yyyy-MM'. */
  month: string;
  /** The twelve months of the financial year holding the chosen month. */
  yearMonths: string[];
  /** Whole company, nothing narrowed. Otherwise only items held by people in the view count. */
  wholeCompany: boolean;
  /** Ids of the people in the view (ignored for the whole company). */
  inView: ReadonlySet<string>;
  assets: DashboardAsset[];
  /** Everyone a hand-out or request may point to (exact id or employee code). */
  people: DashboardPerson[];
  /** SUBMITTED requests: requester link and the day raised (company time). */
  waitingRequests: Array<{ employeeId: string | null; raised: string }>;
  /** Requests of any status raised in the shown year. */
  yearRequests: Array<{ employeeId: string | null; raised: string }>;
  /** Open repair records with an item: the day each started (repair date, else report date). */
  openRepairs: Array<{ assetId: string; since: string }>;
  /** Rent records of the shown year, whole company only (empty otherwise). */
  rents: Array<{ month: string; paise: number; paid: boolean }>;
  /** Active people in the view and their department. */
  headcount: Array<{ department: { id: string; name: string } | null }>;
}

type Group = { key: string; label: string; order: number };

const UNASSIGNED: Group = { key: 'unassigned', label: ASSET_GROUP_LABEL.unassigned, order: 3 };
const NOT_LINKED: Group = { key: 'not-linked', label: ASSET_GROUP_LABEL.notLinked, order: 2 };
const NO_DEPARTMENT: Group = { key: 'no-department', label: EMPTY_GROUP_LABEL.department, order: 1 };
const departmentGroup = (department: { id: string; name: string } | null): Group =>
  department ? { key: department.id, label: department.name, order: 0 } : NO_DEPARTMENT;
const byGroup = (a: Group, b: Group) => a.order - b.order || a.label.localeCompare(b.label, 'en', { sensitivity: 'base' }) || a.key.localeCompare(b.key);
const dayDiff = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const earliest = (a: DashboardAllocation, b: DashboardAllocation) => a.fromDate.localeCompare(b.fromDate) || a.id.localeCompare(b.id);

interface CountedItem {
  state: Exclude<ItemState, 'GONE'>;
  kind: string | null;
  group: Group;
  holder: DashboardPerson | null;
  assetId: string;
}

export function buildAssetsDashboard(input: AssetsDashboardInput): Omit<AssetsDashboardData, 'filters' | 'month' | 'year'> {
  const personById = new Map(input.people.map((p) => [p.id, p]));
  const links = new Map<string, HolderLink>();
  const linkOf = (employeeId: string | null) => {
    const key = String(employeeId ?? '').trim();
    if (!links.has(key)) links.set(key, holderLink(key, input.people));
    return links.get(key)!;
  };
  const linkedInView = (link: HolderLink) => link.kind === 'LINKED' && input.inView.has(link.userId);
  const todayMonth = input.today.slice(0, 7);

  // ── Which items count, and where each one sits ──────────────────────────
  const items: CountedItem[] = [];
  for (const asset of input.assets) {
    const state = itemState(asset.status, asset.allocations.length);
    if (state === 'GONE') continue;
    const holders = input.wholeCompany ? asset.allocations : asset.allocations.filter((a) => linkedInView(linkOf(a.employeeId)));
    if (!input.wholeCompany && holders.length === 0) continue;
    const kind = kindLabel(asset.typeName);
    if (holders.length === 0) {
      items.push({ state, kind, group: UNASSIGNED, holder: null, assetId: asset.id });
      continue;
    }
    const first = [...holders].sort(earliest)[0];
    const link = linkOf(first.employeeId);
    const person = link.kind === 'LINKED' ? personById.get(link.userId) ?? null : null;
    items.push({ state, kind, group: person ? departmentGroup(person.department) : NOT_LINKED, holder: person, assetId: asset.id });
  }
  const countState = (state: CountedItem['state']) => items.filter((i) => i.state === state).length;

  // ── Requests ────────────────────────────────────────────────────────────
  const requestInView = (employeeId: string | null) => input.wholeCompany || linkedInView(linkOf(employeeId));
  const waiting = input.waitingRequests.filter((r) => requestInView(r.employeeId));
  const oldest = waiting.length ? waiting.map((r) => r.raised).sort()[0] : null;
  const yearRequests = input.yearRequests.filter((r) => requestInView(r.employeeId));

  // ── Repairs: days in repair of each counted in-repair item ──────────────
  const since = new Map<string, string>();
  for (const r of input.openRepairs) {
    const known = since.get(r.assetId);
    if (!known || r.since < known) since.set(r.assetId, r.since);
  }
  const repairDays = items
    .filter((i) => i.state === 'IN_REPAIR')
    .map((i) => since.get(i.assetId))
    .filter((s): s is string => s != null && s <= input.today)
    .map((s) => dayDiff(s, input.today));

  // ── Rent (whole company only) ───────────────────────────────────────────
  const rentByMonth = new Map<string, { paise: number; records: number; paid: number }>();
  for (const r of input.rents) {
    const entry = rentByMonth.get(r.month) ?? { paise: 0, records: 0, paid: 0 };
    entry.paise += r.paise;
    entry.records += 1;
    if (r.paid) entry.paid += 1;
    rentByMonth.set(r.month, entry);
  }
  const shown = rentByMonth.get(input.month);
  const unpaidIn = (month: string) => {
    const entry = rentByMonth.get(month);
    return entry ? entry.records - entry.paid : 0;
  };

  // ── Chart 3: by department and type ─────────────────────────────────────
  const typeTotals = new Map<string, number>();
  for (const i of items) typeTotals.set(i.kind ?? '', (typeTotals.get(i.kind ?? '') ?? 0) + 1);
  const typeOrder = [...typeTotals.entries()]
    .filter(([k]) => k !== '')
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k]) => k);
  const hasNoType = typeTotals.has('');
  const room = MAX_TYPE_SERIES - (hasNoType ? 1 : 0);
  const kept = typeOrder.length > room ? typeOrder.slice(0, room - 1) : typeOrder;
  const folded = typeOrder.length > kept.length;
  const types = [
    ...kept.map((label, i) => ({ key: `t${i}`, label })),
    ...(folded ? [{ key: 'other', label: ASSET_GROUP_LABEL.otherTypes }] : []),
    ...(hasNoType ? [{ key: 'none', label: EMPTY_GROUP_LABEL.type }] : []),
  ];
  const typeKeyOf = (kind: string | null) => (kind == null ? 'none' : kept.includes(kind) ? `t${kept.indexOf(kind)}` : 'other');

  const groups = new Map<string, { group: Group; items: CountedItem[] }>();
  for (const i of items) {
    const g = groups.get(i.group.key) ?? { group: i.group, items: [] };
    g.items.push(i);
    groups.set(i.group.key, g);
  }
  const sortedGroups = [...groups.values()].sort((a, b) => byGroup(a.group, b.group));
  const byDepartmentAndType: AssetsGroupRow[] = sortedGroups.map(({ group, items: gi }) => {
    const counts: Record<string, number> = Object.fromEntries(types.map((t) => [t.key, 0]));
    for (const i of gi) counts[typeKeyOf(i.kind)] += 1;
    return { key: group.key, label: group.label, total: gi.length, counts };
  });

  // ── Chart 4: headcount vs items held, per department ────────────────────
  const scatter = new Map<string, { group: Group; headcount: number; assets: number }>();
  for (const p of input.headcount) {
    const group = departmentGroup(p.department);
    const row = scatter.get(group.key) ?? { group, headcount: 0, assets: 0 };
    row.headcount += 1;
    scatter.set(group.key, row);
  }
  for (const i of items) {
    if (i.group.order > 1) continue; // Unassigned and holders not in Apex are not departments.
    const row = scatter.get(i.group.key) ?? { group: i.group, headcount: 0, assets: 0 };
    row.assets += 1;
    scatter.set(i.group.key, row);
  }

  // ── Chart 6: in repair by group ─────────────────────────────────────────
  const repairByDepartment = sortedGroups
    .map(({ group, items: gi }) => ({ key: group.key, label: group.label, inRepair: gi.filter((i) => i.state === 'IN_REPAIR').length }))
    .filter((r) => r.inRepair > 0)
    .sort((a, b) => b.inRepair - a.inRepair);

  const heldByLeavers = items.filter((i) => i.state === 'WITH_PERSON' && i.holder && holderHasLeft(i.holder, input.today)).length;
  const needsReview = countState('UNCLEAR');
  const assigned = countState('WITH_PERSON');
  const spare = input.wholeCompany ? countState('SPARE') : null;

  return {
    today: input.today,
    wholeCompany: input.wholeCompany,
    kpis: {
      totalAssets: items.length,
      assigned,
      assignedPercent: percentOf(assigned, items.length),
      spare,
      sparePercent: spare == null ? null : percentOf(spare, items.length),
      inRepair: countState('IN_REPAIR'),
      pendingRequests: { value: waiting.length, oldest },
      monthlyRent: input.wholeCompany ? { rupees: shown ? shown.paise / 100 : null, records: shown?.records ?? 0, paid: shown?.paid ?? 0 } : null,
      heldByLeavers,
      longestRepairDays: repairDays.length ? Math.max(...repairDays) : null,
    },
    charts: {
      rentByMonth: input.wholeCompany
        ? input.yearMonths.map((month) => {
            const entry = rentByMonth.get(month);
            return { month, rupees: month > todayMonth || !entry ? null : entry.paise / 100 };
          })
        : null,
      assetsByStatus: (Object.keys(STATUS_SLICE_WORDS) as Array<CountedItem['state']>).map((state) => ({
        state,
        label: STATUS_SLICE_WORDS[state],
        count: countState(state),
      })),
      byDepartmentAndType: { types, rows: byDepartmentAndType },
      assetsVsHeadcount: [...scatter.values()]
        .sort((a, b) => byGroup(a.group, b.group))
        .map(({ group, headcount, assets }) => ({ key: group.key, label: group.label, headcount, assets })),
      requestsTrend: input.yearMonths.map((month) => ({
        month,
        raised: month > todayMonth ? null : yearRequests.filter((r) => r.raised.startsWith(month)).length,
      })),
      repairByDepartment,
    },
    flags: assetsFlags({
      heldByLeavers,
      repairDays,
      requestWaitDays: waiting.map((r) => dayDiff(r.raised, input.today)),
      unpaidShownPastMonth: input.wholeCompany && input.month < todayMonth ? unpaidIn(input.month) : null,
      unpaidPastInYear: input.wholeCompany ? input.yearMonths.filter((m) => m < todayMonth).reduce((n, m) => n + unpaidIn(m), 0) : null,
      needsReview,
      repairByGroup: repairByDepartment.map((r) => r.inRepair),
    }),
  };
}
