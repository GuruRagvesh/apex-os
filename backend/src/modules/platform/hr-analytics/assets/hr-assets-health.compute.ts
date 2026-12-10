/**
 * HR Management -> Assets -> Analytics: health by company (brand), repair rate
 * by company, repairs by problem, the configuration explorer and the two holder
 * figures ("have no laptop or PC", "items per holder"). Pure functions of rows
 * already read; unit-tested in test/unit/hr-assets-compute.spec.ts.
 *
 * Reads the register fields of migration 20261205133846 (CompanyAsset.brand,
 * CompanyAsset.specs, AssetRepair.problemCategory). Anything not recorded is
 * counted in its own "Not recorded" row, never dropped and never shown as 0.
 */
import { LEFT_COMPANY_STATUSES } from '../../../operations/assets/asset-states';
import type { AllocIn, AssetWorld, Filters, RepairIn } from './hr-assets.compute';
import type { AssetsHealth, RegisterAssetRow } from './hr-assets.types';

/** A type counts as "a laptop or PC" when it asks for specs (laptops, desktops) or its name says so. */
const COMPUTER_NAME = /laptop|desktop|\bpc\b/i;
const SPEC_DIMS = [
  { key: 'ramGb', label: 'RAM' },
  { key: 'storageGb', label: 'Storage' },
  { key: 'cpu', label: 'Processor' },
] as const;
export const NOT_RECORDED = 'Not recorded';
export const SPECS_NOT_RECORDED = 'Specs not recorded';

const clean = (v: string | null | undefined) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ') : null);
const round1 = (v: number) => Math.round(v * 10) / 10;
const round2 = (v: number) => Math.round(v * 100) / 100;

/** RAM and storage as written; a bare number or "16gb" reads "16 GB", "1tb" reads "1 TB". */
export function specValue(key: string, raw: string | null | undefined): string | null {
  const v = clean(raw);
  if (!v) return null;
  if (key === 'cpu') return v;
  const m = /^(\d+(?:\.\d+)?)\s*(gb|tb)?$/i.exec(v);
  return m ? `${m[1]} ${(m[2] ?? 'GB').toUpperCase()}` : v;
}

const sizeOf = (v: string) => {
  const m = /^(\d+(?:\.\d+)?) (GB|TB)$/.exec(v);
  return m ? Number(m[1]) * (m[2] === 'TB' ? 1024 : 1) : null;
};

/** Each item in one state, the first that applies: missing, in repair, damaged, with a leaver, else healthy (working or spare). */
function healthOf(r: RegisterAssetRow): 'missing' | 'inRepair' | 'damaged' | 'withLeavers' | 'healthy' {
  if (r.missingSince) return 'missing';
  if (r.state === 'IN_REPAIR') return 'inRepair';
  if (r.condition === 'DAMAGED') return 'damaged';
  if (r.state === 'WITH_LEAVER') return 'withLeavers';
  return 'healthy';
}

export interface HealthInput {
  world: AssetWorld;
  filters: Filters;
  /** The items shown today (page filters applied). */
  rows: RegisterAssetRow[];
  /** Repairs reported in the dates picked on those items. */
  rangeRepairs: RepairIn[];
}

export function computeAssetsHealth({ world, filters, rows, rangeRepairs }: HealthInput): AssetsHealth {
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const repairsOf = new Map<string, number>();
  for (const r of rangeRepairs) if (r.assetId) repairsOf.set(r.assetId, (repairsOf.get(r.assetId) ?? 0) + 1);

  // Health and repair rate by company, per type.
  const typeTotal = new Map<string, number>();
  for (const r of rows) typeTotal.set(r.typeId ?? 'none', (typeTotal.get(r.typeId ?? 'none') ?? 0) + 1);
  type Line = AssetsHealth['byCompany'][number];
  const lines = new Map<string, Line>();
  for (const r of rows) {
    const brand = clean(r.brand);
    const typeId = r.typeId ?? 'none';
    const key = `${typeId}|${brand?.toLowerCase() ?? ''}`;
    const line = lines.get(key) ?? { typeId, type: r.type, brand, items: 0, healthy: 0, inRepair: 0, damaged: 0, missing: 0, withLeavers: 0, repairs: 0, per10: null };
    line.items += 1;
    line[healthOf(r)] += 1;
    line.repairs += repairsOf.get(r.id) ?? 0;
    lines.set(key, line);
  }
  const byCompany = [...lines.values()]
    .map((l) => ({ ...l, per10: l.items ? round1((l.repairs / l.items) * 10) : null }))
    .sort((a, b) => (typeTotal.get(b.typeId) ?? 0) - (typeTotal.get(a.typeId) ?? 0) || a.type.localeCompare(b.type)
      || Number(a.brand === null) - Number(b.brand === null) || b.items - a.items || (a.brand ?? '').localeCompare(b.brand ?? ''));

  // Repairs by problem (dates picked), split by item type.
  const types = [...new Set(rangeRepairs.map((r) => rowById.get(r.assetId ?? '')?.type).filter((t): t is string => !!t))]
    .sort((a, b) => rangeRepairs.filter((r) => rowById.get(r.assetId ?? '')?.type === b).length - rangeRepairs.filter((r) => rowById.get(r.assetId ?? '')?.type === a).length || a.localeCompare(b));
  const problems = new Map<string, { problem: string | null; repairs: number; byType: number[]; costs: Array<number | null> }>();
  for (const r of rangeRepairs) {
    const problem = clean(r.problemCategory);
    const key = problem?.toLowerCase() ?? '';
    const p = problems.get(key) ?? { problem, repairs: 0, byType: types.map(() => 0), costs: [] };
    p.repairs += 1;
    const t = types.indexOf(rowById.get(r.assetId ?? '')?.type ?? '');
    if (t >= 0) p.byType[t] += 1;
    p.costs.push(r.cost);
    problems.set(key, p);
  }
  const byProblem = {
    types,
    rows: [...problems.values()]
      .map((p) => ({ problem: p.problem, repairs: p.repairs, byType: p.byType, cost: p.costs.some((c) => c !== null) ? round2(p.costs.reduce<number>((s, c) => s + (c ?? 0), 0)) : null }))
      .sort((a, b) => Number(a.problem === null) - Number(b.problem === null) || b.repairs - a.repairs || (a.problem ?? '').localeCompare(b.problem ?? '')),
  };

  // Configuration explorer: types that ask for specs.
  const specTypes = new Set(world.types.filter((t) => t.hasSpecs).map((t) => t.id));
  const byType = new Map<string, RegisterAssetRow[]>();
  for (const r of rows) if (r.typeId && specTypes.has(r.typeId)) byType.set(r.typeId, [...(byType.get(r.typeId) ?? []), r]);
  const rank = (v: string) => (v === SPECS_NOT_RECORDED ? 2 : v === NOT_RECORDED ? 1 : 0);
  const configurations = [...byType.entries()]
    .map(([typeId, items]) => {
      const recorded = items.filter((r) => r.specs && Object.values(r.specs).some((v) => clean(v)));
      const dims = SPEC_DIMS.map(({ key, label }) => {
        const vals = new Map<string, { value: string; items: number; attention: number }>();
        for (const r of items) {
          const value = !recorded.includes(r) ? SPECS_NOT_RECORDED : specValue(key, r.specs?.[key]) ?? NOT_RECORDED;
          const k = value.toLowerCase();
          const v = vals.get(k) ?? { value, items: 0, attention: 0 };
          v.items += 1;
          if (r.attention) v.attention += 1;
          vals.set(k, v);
        }
        const values = [...vals.values()].sort((a, b) => rank(a.value) - rank(b.value) || (sizeOf(a.value) ?? Infinity) - (sizeOf(b.value) ?? Infinity) || b.items - a.items || a.value.localeCompare(b.value));
        return { key, label, values };
      });
      return { typeId, type: items[0].type, items: items.length, specsRecorded: recorded.length, dims };
    })
    .sort((a, b) => b.items - a.items || a.type.localeCompare(b.type));

  return { byCompany, byProblem, configurations, holders: holderFigures(world, filters, rows) };
}

function holderFigures(world: AssetWorld, filters: Filters, rows: RegisterAssetRow[]): AssetsHealth['holders'] {
  // No laptop or PC: every item the person holds counts, whatever type is picked; only the department filter applies.
  const computerTypes = new Set(world.types.filter((t) => t.hasSpecs || COMPUTER_NAME.test(t.name)).map((t) => t.id));
  const computers = new Set(world.assets.filter((a) => a.typeId && computerTypes.has(a.typeId) && !(LEFT_COMPANY_STATUSES as readonly string[]).includes(a.status.toUpperCase())).map((a) => a.id));
  const withComputer = new Set(world.allocations.filter((x: AllocIn) => !x.returned && x.holderId && computers.has(x.assetId)).map((x) => x.holderId!));
  const current = world.people.filter((p) => !p.leftOn && !p.joinsOn && (!filters.departmentId || (p.departmentId ?? 'none') === filters.departmentId));
  const noComputer = current.length ? current.filter((p) => !withComputer.has(p.id)).length : null;

  // Items per holder: items in use with a holder (page filters applied) ÷ distinct holders (the person, else the name as written).
  const held = rows.filter((r) => r.state === 'IN_USE' && r.holder);
  const holders = new Set(held.map((r) => r.holder!.id ?? `name:${r.holder!.name.trim().replace(/\s+/g, ' ').toLowerCase()}`)).size;
  return {
    activePeople: current.length,
    noComputer,
    noComputerWhy: noComputer === null ? 'No current employees in this view' : null,
    inUseItems: held.length,
    holders,
    itemsPerHolder: holders ? round1(held.length / holders) : null,
    itemsPerHolderWhy: holders ? null : 'Nobody holds an item in use in this view',
  };
}
