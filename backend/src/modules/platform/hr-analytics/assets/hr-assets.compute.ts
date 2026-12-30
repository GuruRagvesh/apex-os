/**
 * HR Management -> Assets: the rules, as pure functions of rows already read.
 * No database access here, so every figure is unit-tested with a hand-counted
 * data set (test/unit/hr-assets-compute.spec.ts).
 *
 * Where an item is today (AssetState):
 *   LEFT        status RETURNED_TO_VENDOR, SCRAPPED, SOLD or LOST (retired): not stock,
 *               not counted, out of the register unless "Show retired" is on
 *   IN_REPAIR   status IN_REPAIR
 *   WITH_LEAVER an open allocation whose holder has left the company
 *   IN_USE      an open allocation held by a current employee (or ALLOCATED / RETURN_PENDING)
 *   RESERVED    status RESERVED (on an open asset form)
 *   SPARE       anything else (AVAILABLE, nobody holds it)
 *
 * Damaged (condition DAMAGED) and Missing (missingSince set) are flags on top
 * of the state: an item in use can be damaged, a spare one missing. Both need
 * attention and are not healthy (Block 7 item 2).
 */
import { LEFT_COMPANY_STATUSES } from '../../../operations/assets/asset-states';
import type { HolderState } from '../../../operations/assets/asset-holder-state';
import { computeAssetsHealth } from './hr-assets-health.compute';
import type {
  AssetCondition,
  AssetsFilterOptions,
  FilterOption,
  AssetRequestRow,
  AssetsCan,
  AssetSpecs,
  AssetsRegisterData,
  AssetsRequestsData,
  AssetState,
  AssetStory,
  AssetsTabData,
  AttentionRow,
  FormPurpose,
  MonthAmount,
  PersonRef,
  RegisterAssetRow,
  RegisterPersonRow,
  RequestForm,
} from './hr-assets.types';

export const GONE_STATUSES: readonly string[] = LEFT_COMPANY_STATUSES;
export const CHECK_WITH_HR = 'CHECK_WITH_HR';
export const WAITING_ALERT_DAYS = 3;
export const UNASSIGNED_DAYS = 90;
export const LONG_REPAIR_DAYS = 14;
export const MOVEMENT_MONTHS = 4;
/** Every design part now reads recorded fields; "Right laptop for the job" waits for an owner decision (speed levels per role), not a schema change. */
export const NEEDS_SCHEMA: string[] = [];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const AGE_BUCKETS = ['Under 1 y', '1–2 y', '2–3 y', '3–4 y', '4+ y', 'Unknown'] as const;

export interface AssetIn {
  id: string;
  code: string;
  typeId: string | null;
  typeName: string | null;
  brandModel: string;
  specification: string | null;
  serial: string | null;
  /** Register fields (migration 20261205133846); absent or null when not recorded. */
  brand?: string | null;
  model?: string | null;
  specs?: AssetSpecs | null;
  warrantyEndsOn?: string | null;
  condition?: AssetCondition | null;
  entityName?: string | null;
  ownership: string;
  vendor: string | null;
  acquiredOn: string | null;
  vendorReturnOn: string | null;
  /** Rent renewal date (yyyy-MM-dd); absent or null when not recorded. */
  rentRenewsOn?: string | null;
  cost: number | null;
  rent: number | null;
  status: string;
  chargerIncluded: boolean;
  notes: string | null;
  createdOn: string;
  updatedOn: string;
  /** Missing (yyyy-MM-dd) and the last-seen note; absent or null when not missing. */
  missingSince?: string | null;
  lastSeenNote?: string | null;
  /** Retire: the day (company date), the person's name (null when not found) and the reason. */
  retiredOn?: string | null;
  retiredBy?: string | null;
  retiredReason?: string | null;
}

export interface AllocIn {
  id: string;
  assetId: string;
  /** The matched user id, or null when the plain-text employee could not be matched. */
  holderId: string | null;
  /** How sure the holder is (asset-holder-state.ts); absent in older fixtures, read as an ID match. */
  holderState?: HolderState;
  employeeName: string;
  fromDate: string;
  toDate: string | null;
  returned: boolean;
  workflowStatus: string;
  conditionAtReturn: string | null;
  createdOn: string;
  updatedOn: string;
}

export interface PersonIn {
  id: string;
  name: string;
  departmentId: string | null;
  departmentName: string | null;
  /** Job title from the profile; null when not recorded. */
  designation?: string | null;
  /** Last day, when it has passed (or the account is inactive): the person has left. */
  leftOn: string | null;
  /** A future last working day (within reach of "Next 30 days"). */
  leavesOn: string | null;
  /** A future joining date. */
  joinsOn: string | null;
}

export interface RepairIn {
  id: string;
  assetId: string | null;
  reportedOn: string;
  completedOn: string | null;
  cost: number | null;
  status: string;
  /** Expected completion (yyyy-MM-dd); absent or null when not recorded. */
  expectedOn?: string | null;
  /** What broke (AssetRepair.problemCategory); absent or null when not recorded. */
  problemCategory?: string | null;
}

export interface RentIn {
  assetId: string;
  month: string;
  amount: number;
}

export interface AuditIn {
  actor: string;
  action: string;
  entityType: string;
  entityId: string;
  on: string;
  /** The event's "after" values (read for one item's story only). */
  after?: Record<string, unknown> | null;
}

/** The header filters a status can take: where the item is today, or a flag on top of it. */
export const STATUS_FILTERS = ['IN_USE', 'SPARE', 'RESERVED', 'IN_REPAIR', 'DAMAGED', 'MISSING', 'WITH_LEAVER', 'RETURNED_TO_VENDOR'] as const;
export const OWNERSHIP_FILTERS = ['OWNED', 'RENTED'] as const;
/** Warranty: more than 60 days left, ending within 60 days (the design's window), ended, not recorded. */
export const WARRANTY_FILTERS = ['active', 'soon', 'ended', 'unknown'] as const;
export const WARRANTY_SOON_DAYS = 60;
/** Age from the date bought or rented: the Age profile buckets (0 = under 1 y ... 4 = 4+ y, unk = not recorded). */
export const AGE_FILTERS = ['0', '1', '2', '3', '4', 'unk'] as const;
export const NONE = 'none';

export interface Filters {
  departmentId?: string;
  typeId?: string;
  search?: string;
  /** The asset type's category; "none" = a type with no category. */
  category?: string;
  /** The company (entity); "none" = not recorded. */
  entity?: string;
  /** Brand and model, trimmed, any case; "none" = not recorded. */
  model?: string;
  status?: (typeof STATUS_FILTERS)[number];
  ownership?: (typeof OWNERSHIP_FILTERS)[number];
  /** "fy2025": the financial year added (date bought or rented, else the day it was registered). */
  year?: string;
  warranty?: (typeof WARRANTY_FILTERS)[number];
  age?: (typeof AGE_FILTERS)[number];
  /** "missing": rented items with no monthly rent written down. */
  rent?: 'missing';
  /** The dates picked, yyyy-MM-dd: only items added (bought or rented, else registered) on or between them. */
  addedFrom?: string;
  addedTo?: string;
}

export interface AssetWorld {
  today: string;
  /** First month of the financial year (1-12) for "Year added"; April when absent. */
  fyStartMonth?: number;
  assets: AssetIn[];
  allocations: AllocIn[];
  people: PersonIn[];
  types: Array<{ id: string; name: string; codePrefix: string | null; hasSpecs?: boolean; category?: string | null }>;
  departments: Array<{ id: string; name: string }>;
  /** Asset id -> its open repair id (for Back from repair). */
  openRepairs?: Map<string, string>;
}

// ---------- small helpers ----------

export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ’${m.slice(2, 4)}`;

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function monthsFromTo(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10)) - Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10))) / 86400000);
}

export function addDaysTo(day: string, n: number): string {
  const d = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10) + n));
  return d.toISOString().slice(0, 10);
}

const round2 = (v: number) => Math.round(v * 100) / 100;
const typeLabel = (a: AssetIn) => (a.typeName ?? '').trim() || 'No type';
const typeKey = (a: AssetIn) => a.typeId ?? 'none';
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

/** The current holder of each asset: the latest open allocation. */
function openByAsset(allocations: AllocIn[]): Map<string, AllocIn> {
  const out = new Map<string, AllocIn>();
  for (const a of allocations) {
    if (a.returned) continue;
    const prev = out.get(a.assetId);
    if (!prev || a.fromDate > prev.fromDate) out.set(a.assetId, a);
  }
  return out;
}

export function stateOf(asset: AssetIn, open: AllocIn | undefined, people: Map<string, PersonIn>): AssetState {
  const status = asset.status.toUpperCase();
  if (GONE_STATUSES.includes(status)) return 'LEFT';
  if (status === 'IN_REPAIR') return 'IN_REPAIR';
  if (open) {
    const p = open.holderId ? people.get(open.holderId) : undefined;
    if (p?.leftOn) return 'WITH_LEAVER';
    return 'IN_USE';
  }
  if (status === 'ALLOCATED' || status === 'RETURN_PENDING') return 'IN_USE';
  if (status === 'RESERVED') return 'RESERVED';
  return 'SPARE';
}

function personRef(open: AllocIn | undefined, people: Map<string, PersonIn>): PersonRef | null {
  if (!open) return null;
  const p = open.holderId ? people.get(open.holderId) : undefined;
  return { id: p?.id ?? null, name: p?.name ?? open.employeeName, department: p?.departmentName ?? null, designation: p?.designation ?? null };
}

/** Every asset with its state, holder and the filters applied. */
export function registerRows(world: AssetWorld, filters: Filters, includeLeft = false): RegisterAssetRow[] {
  const people = new Map(world.people.map((p) => [p.id, p]));
  const open = openByAsset(world.allocations);
  const q = (filters.search ?? '').trim().toLowerCase();
  const rows: RegisterAssetRow[] = [];
  const withSpecs = new Set(world.types.filter((t) => t.hasSpecs).map((t) => t.id));
  const categoryOf = new Map(world.types.map((t) => [t.id, cleanText(t.category)]));
  const fyStart = world.fyStartMonth ?? 4;
  const model = filters.model ? (filters.model === NONE ? NONE : modelKey(filters.model)) : null;
  for (const a of world.assets) {
    const o = open.get(a.id);
    const state = stateOf(a, o, people);
    // Picking "Returned to vendor" shows those items even with "Show retired" off.
    if (state === 'LEFT' && !includeLeft && filters.status !== 'RETURNED_TO_VENDOR') continue;
    if (filters.typeId && typeKey(a) !== filters.typeId) continue;
    if (filters.category && ((a.typeId ? categoryOf.get(a.typeId) : null) ?? NONE) !== filters.category) continue;
    if (filters.entity && (a.entityName ?? NONE) !== filters.entity) continue;
    if (model && (modelKey(a.brandModel) || NONE) !== model) continue;
    if (filters.status && !statusMatches(filters.status, state, a)) continue;
    if (filters.ownership && ownershipOf(a) !== filters.ownership) continue;
    if (filters.year && `fy${fyOf(addedOn(a), fyStart)}` !== filters.year) continue;
    if (filters.warranty && warrantyOf(a.warrantyEndsOn ?? null, world.today) !== filters.warranty) continue;
    if (filters.age && AGE_FILTERS[ageBucket(a.acquiredOn, world.today)] !== filters.age) continue;
    if (filters.rent === 'missing' && !(ownershipOf(a) === 'RENTED' && a.rent === null)) continue;
    if (filters.addedFrom && addedOn(a) < filters.addedFrom) continue;
    if (filters.addedTo && addedOn(a) > filters.addedTo) continue;
    const holder = personRef(o, people);
    const holderPerson = o?.holderId ? people.get(o.holderId) : undefined;
    if (filters.departmentId) {
      const dep = holderPerson ? holderPerson.departmentId ?? 'none' : null;
      if (dep !== filters.departmentId) continue;
    }
    if (q && ![a.code, a.brandModel, a.serial ?? '', holder?.name ?? '', typeLabel(a)].some((s) => s.toLowerCase().includes(q))) continue;
    const unclear = o?.workflowStatus === CHECK_WITH_HR;
    const missingSince = a.missingSince ?? null;
    // A retired item needs nothing more; damaged and missing items in stock do.
    const flagged = state !== 'LEFT' && (a.condition === 'DAMAGED' || !!missingSince);
    rows.push({
      id: a.id,
      code: a.code,
      typeId: a.typeId,
      type: typeLabel(a),
      hasSpecs: !!a.typeId && withSpecs.has(a.typeId),
      brandModel: a.brandModel,
      brand: a.brand ?? null,
      model: a.model ?? null,
      specification: a.specification,
      specs: a.specs ?? null,
      serial: a.serial,
      warrantyEndsOn: a.warrantyEndsOn ?? null,
      condition: a.condition ?? null,
      entityName: a.entityName ?? null,
      ownership: a.ownership,
      vendor: a.vendor,
      acquiredOn: a.acquiredOn,
      cost: a.cost,
      rent: a.rent,
      status: a.status,
      state,
      holder,
      since: o?.fromDate ?? null,
      allocationId: o?.id ?? null,
      holderState: o ? o.holderState ?? 'ID_MATCH' : null,
      openRepairId: world.openRepairs?.get(a.id) ?? null,
      unclear,
      attention: unclear || state === 'IN_REPAIR' || state === 'WITH_LEAVER' || flagged,
      chargerIncluded: a.chargerIncluded,
      notes: a.notes,
      missingSince,
      lastSeenNote: a.lastSeenNote ?? null,
      retiredOn: a.retiredOn ?? null,
      retiredBy: a.retiredBy ?? null,
      retiredReason: a.retiredReason ?? null,
    });
  }
  return rows.sort((x, y) => x.code.localeCompare(y.code, undefined, { numeric: true }));
}

const cleanText = (v: string | null | undefined) => (typeof v === 'string' && v.trim() ? v.trim() : null);
/** Brand and model compared trimmed, in any case, with runs of spaces as one. */
const modelKey = (v: string | null | undefined) => (v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const ownershipOf = (a: AssetIn): 'OWNED' | 'RENTED' => (a.ownership.toUpperCase() === 'RENTED' ? 'RENTED' : 'OWNED');
/** Year added: the date bought or rented, else the day it was registered. */
const addedOn = (a: AssetIn) => a.acquiredOn ?? a.createdOn;
/** The month the oldest item in stock was added: where "All time" starts. */
export const earliestAddedMonth = (world: Pick<AssetWorld, 'assets'>): string | null =>
  world.assets.filter((a) => !GONE_STATUSES.includes(a.status.toUpperCase())).map((a) => addedOn(a).slice(0, 7)).sort()[0] ?? null;
/** The year the financial year containing this day starts in. */
export const fyOf = (day: string, fyStartMonth: number) => (Number(day.slice(5, 7)) >= fyStartMonth ? Number(day.slice(0, 4)) : Number(day.slice(0, 4)) - 1);
const fyLabel = (fy: number, fyStartMonth: number) => (fyStartMonth === 1 ? `Added ${fy}` : `Added FY ${String(fy % 100).padStart(2, '0')}–${String((fy + 1) % 100).padStart(2, '0')}`);

export function warrantyOf(endsOn: string | null, today: string): (typeof WARRANTY_FILTERS)[number] {
  if (!endsOn) return 'unknown';
  if (endsOn < today) return 'ended';
  return endsOn <= addDaysTo(today, WARRANTY_SOON_DAYS) ? 'soon' : 'active';
}

function statusMatches(status: (typeof STATUS_FILTERS)[number], state: AssetState, a: AssetIn): boolean {
  if (status === 'DAMAGED') return state !== 'LEFT' && a.condition === 'DAMAGED';
  if (status === 'MISSING') return state !== 'LEFT' && !!a.missingSince;
  if (status === 'RETURNED_TO_VENDOR') return a.status.toUpperCase() === 'RETURNED_TO_VENDOR';
  return state === status;
}

const STATUS_OPTIONS: FilterOption[] = [
  { id: 'IN_USE', label: 'Working (in use)' },
  { id: 'SPARE', label: 'Spare' },
  { id: 'RESERVED', label: 'Reserved for a form' },
  { id: 'IN_REPAIR', label: 'In repair' },
  { id: 'DAMAGED', label: 'Damaged' },
  { id: 'MISSING', label: 'Missing' },
  { id: 'WITH_LEAVER', label: 'With leavers' },
  { id: 'RETURNED_TO_VENDOR', label: 'Returned to vendor' },
];
const WARRANTY_OPTIONS: FilterOption[] = [
  { id: 'active', label: 'Warranty active' },
  { id: 'soon', label: `Ending in ${WARRANTY_SOON_DAYS} days` },
  { id: 'ended', label: 'Warranty ended' },
  { id: 'unknown', label: 'Warranty not recorded' },
];
const AGE_OPTIONS: FilterOption[] = AGE_FILTERS.map((id, i) => ({ id, label: id === 'unk' ? 'Age not recorded' : `Age ${AGE_BUCKETS[i]}` }));

/**
 * The header filters' choices. Categories, companies, models and years come
 * from the items in stock today (retired items left out), whatever is picked,
 * so a choice never disappears while it is selected.
 */
export function filterOptions(world: AssetWorld): Omit<AssetsFilterOptions, 'departments' | 'types'> {
  const rows = world.assets.filter((a) => !GONE_STATUSES.includes(a.status.toUpperCase())).sort((x, y) => x.code.localeCompare(y.code, undefined, { numeric: true }));
  const categoryOf = new Map(world.types.map((t) => [t.id, cleanText(t.category)]));
  const fyStart = world.fyStartMonth ?? 4;
  const byLabel = (a: FilterOption, b: FilterOption) => a.label.localeCompare(b.label);
  const listOf = (values: Array<string | null>, noneLabel: string) => {
    const seen = new Map<string, FilterOption>();
    let none = false;
    for (const v of values) {
      if (!v) { none = true; continue; }
      const key = v.toLowerCase();
      if (!seen.has(key)) seen.set(key, { id: v, label: v });
    }
    return [...[...seen.values()].sort(byLabel), ...(none ? [{ id: NONE, label: noneLabel }] : [])];
  };
  const years = [...new Set(rows.map((a) => fyOf(addedOn(a), fyStart)))].sort((a, b) => b - a);
  return {
    categories: listOf(rows.map((a) => (a.typeId ? categoryOf.get(a.typeId) ?? null : null)), 'No category'),
    entities: listOf(rows.map((a) => a.entityName ?? null), 'Company not recorded'),
    models: listOf(rows.map((a) => cleanText(a.brandModel)?.replace(/\s+/g, ' ') ?? null), 'Model not recorded'),
    statuses: STATUS_OPTIONS,
    ownerships: [{ id: 'OWNED', label: 'Owned' }, { id: 'RENTED', label: 'Rented' }],
    years: years.map((fy) => ({ id: `fy${fy}`, label: fyLabel(fy, fyStart) })),
    warranties: WARRANTY_OPTIONS,
    ages: AGE_OPTIONS,
  };
}

function ageBucket(acquiredOn: string | null, today: string): number {
  if (!acquiredOn) return 5;
  const years = daysBetween(acquiredOn, today) / 365.25;
  return years < 1 ? 0 : years < 2 ? 1 : years < 3 ? 2 : years < 4 ? 3 : 4;
}

/** The last day an item stopped being used: its last return, else its registration. */
function idleSince(asset: AssetIn, allocations: AllocIn[]): string {
  const returns = allocations.filter((x) => x.assetId === asset.id && x.returned).map((x) => x.toDate ?? x.updatedOn);
  return returns.length ? returns.sort().at(-1)! : asset.acquiredOn ?? asset.createdOn;
}

const GOOD = /^(good|ok|okay|fine|working|excellent|new|like new)\b/i;

// ---------- the tab ----------

export interface TabInput extends AssetWorld {
  fyStartMonth: number;
  fromMonth: string;
  toMonth: string;
  filters: Filters;
  can: AssetsCan;
  repairs: RepairIn[];
  rents: RentIn[];
  audit: AuditIn[];
  generatedAt: string;
}

export function computeAssetsTab(input: TabInput): AssetsTabData {
  const { today, filters } = input;
  const thisMonth = today.slice(0, 7);
  const from = `${input.fromMonth}-01`;
  const lastDay = monthEndOf(input.toMonth);
  const until = lastDay < today ? lastDay : today;
  const people = new Map(input.people.map((p) => [p.id, p]));
  const rows = registerRows(input, filters);
  const ids = new Set(rows.map((r) => r.id));
  const assetById = new Map(input.assets.map((a) => [a.id, a]));
  const allocations = input.allocations.filter((x) => ids.has(x.assetId));
  const repairs = input.repairs.filter((r) => r.assetId && ids.has(r.assetId));
  const inRange = (d: string) => d >= from && d <= until;

  // KPIs: today
  const count = (s: AssetState) => rows.filter((r) => r.state === s).length;
  const inRepair = count('IN_REPAIR');
  const withLeavers = count('WITH_LEAVER');
  const unclear = rows.filter((r) => r.unclear && r.state !== 'IN_REPAIR' && r.state !== 'WITH_LEAVER').length;
  const damaged = rows.filter((r) => r.condition === 'DAMAGED').length;
  const missing = rows.filter((r) => r.missingSince).length;
  // Each item once, whatever the number of reasons (in repair, with a leaver, unclear, damaged, missing).
  const needs = rows.filter((r) => r.attention).length;
  const openRepairs = repairs.filter((r) => !r.completedOn && !['COMPLETED', 'CANCELLED'].includes(r.status.toUpperCase()));
  const longRepairs = openRepairs.filter((r) => daysBetween(r.reportedOn, today) > LONG_REPAIR_DAYS).length;
  const spareRows = rows.filter((r) => r.state === 'SPARE');
  const unassignedRows = spareRows.filter((r) => daysBetween(idleSince(assetById.get(r.id)!, input.allocations), today) > UNASSIGNED_DAYS);
  const unassigned90 = unassignedRows.length;

  const rentMonths = monthsFromTo(addMonths(thisMonth, -5), thisMonth);
  const rents = input.rents.filter((r) => ids.has(r.assetId));
  const rentOf = (m: string) => round2(sum(rents.filter((r) => r.month === m).map((r) => r.amount)));
  const repairCostOf = (r: RepairIn) => r.cost ?? 0;
  // Money the cards add up: null when nothing is written down, so a missing figure never reads as 0.
  const sumKnown = (vs: Array<number | null>) => (vs.some((v) => v !== null) ? round2(sum(vs.map((v) => v ?? 0))) : null);
  const isRented = (r: RegisterAssetRow) => r.ownership.toUpperCase() === 'RENTED';
  const worthOf = (set: RegisterAssetRow[]) => {
    const owned = set.filter((r) => !isRented(r));
    return { amount: sumKnown(owned.map((r) => r.cost)), missing: owned.filter((r) => r.cost === null).length, rented: set.length - owned.length };
  };
  const rentedRows = rows.filter(isRented);
  // Distinct holders of items in use: the person, else the name as written (trimmed, spaces squeezed, any case).
  const inUseHolders = new Set(rows.filter((r) => r.state === 'IN_USE' && r.holder).map((r) => r.holder!.id ?? `name:${r.holder!.name.trim().replace(/\s+/g, ' ').toLowerCase()}`)).size;
  const rangeMonths = monthsFromTo(input.fromMonth, input.toMonth);
  const rangeRepairs = repairs.filter((r) => inRange(r.reportedOn));
  // Days out: back date, or today while still open; cancelled repairs left out.
  const timed = rangeRepairs.filter((r) => r.status.toUpperCase() !== 'CANCELLED');
  const daysOut = timed.map((r) => Math.max(0, daysBetween(r.reportedOn, r.completedOn ?? today)));
  const repairCost = {
    amount: rangeRepairs.length ? sumKnown(rangeRepairs.map((r) => r.cost)) : 0,
    count: rangeRepairs.length,
    missingCost: rangeRepairs.filter((r) => r.cost === null).length,
    avgDaysOut: daysOut.length ? Math.round((sum(daysOut) / daysOut.length) * 10) / 10 : null,
    completed: timed.filter((r) => r.completedOn).length,
    open: timed.filter((r) => !r.completedOn).length,
  };

  // Next 30 days
  const horizon = addDaysTo(today, 30);
  const heldBy = new Map<string, number>();
  for (const r of rows) if (r.holder?.id && (r.state === 'IN_USE' || r.state === 'WITH_LEAVER')) heldBy.set(r.holder.id, (heldBy.get(r.holder.id) ?? 0) + 1);
  const depOk = (p: PersonIn) => !filters.departmentId || (p.departmentId ?? 'none') === filters.departmentId;
  const joiners = input.people
    .filter((p) => p.joinsOn && p.joinsOn > today && p.joinsOn <= horizon && depOk(p))
    .map((p) => ({ id: p.id, name: p.name, department: p.departmentName, joinsOn: p.joinsOn!, items: heldBy.get(p.id) ?? 0 }))
    .sort((a, b) => a.joinsOn.localeCompare(b.joinsOn));
  const leavers = input.people
    .filter((p) => p.leavesOn && p.leavesOn >= today && p.leavesOn <= horizon && (heldBy.get(p.id) ?? 0) > 0 && depOk(p))
    .map((p) => ({ id: p.id, name: p.name, department: p.departmentName, leavesOn: p.leavesOn!, items: heldBy.get(p.id) ?? 0 }))
    .sort((a, b) => a.leavesOn.localeCompare(b.leavesOn));
  const inWindow = (d: string | null | undefined): d is string => !!d && d >= today && d <= horizon;
  const allocById = new Map(input.allocations.map((x) => [x.id, x]));
  const due = new Map<string, AssetsTabData['next30']['returns'][number]>();
  for (const r of rows) {
    if (!r.holder || !r.allocationId || (r.state !== 'IN_USE' && r.state !== 'WITH_LEAVER')) continue;
    const back = allocById.get(r.allocationId)?.toDate ?? null;
    const leaves = r.holder.id ? people.get(r.holder.id)?.leavesOn ?? null : null;
    const picks = [inWindow(back) ? { dueOn: back, why: 'RETURN_DATE' as const } : null, inWindow(leaves) ? { dueOn: leaves, why: 'LEAVING' as const } : null].filter((x) => x !== null);
    const first = picks.sort((a, b) => a.dueOn.localeCompare(b.dueOn))[0];
    if (first) due.set(r.id, { assetId: r.id, code: r.code, type: r.type, person: r.holder, ...first });
  }
  const byDay = <T,>(xs: T[], on: (x: T) => string) => xs.sort((a, b) => on(a).localeCompare(on(b)));
  const returnsDue = byDay([...due.values()], (x) => x.dueOn);
  const warranties = byDay(rows.filter((r) => inWindow(r.warrantyEndsOn)).map((r) => ({ assetId: r.id, code: r.code, type: r.type, endsOn: r.warrantyEndsOn! })), (x) => x.endsOn);
  const renewals = byDay(rows.filter((r) => inWindow(assetById.get(r.id)?.rentRenewsOn)).map((r) => ({ assetId: r.id, code: r.code, type: r.type, renewsOn: assetById.get(r.id)!.rentRenewsOn! })), (x) => x.renewsOn);
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const backSeen = new Set<string>();
  const backFromRepair = byDay(openRepairs.filter((r) => r.assetId && inWindow(r.expectedOn) && !backSeen.has(r.assetId) && backSeen.add(r.assetId)).map((r) => { const row = rowById.get(r.assetId!)!; return { assetId: row.id, code: row.code, type: row.type, expectedOn: r.expectedOn! }; }), (x) => x.expectedOn);
  const needKit = joiners.filter((j) => j.items === 0);
  const days = Array.from({ length: 31 }, (_, i) => {
    const d = addDaysTo(today, i);
    return {
      day: d,
      returns: returnsDue.filter((x) => x.dueOn === d).length,
      joiners: needKit.filter((x) => x.joinsOn === d).length,
      warranties: warranties.filter((x) => x.endsOn === d).length,
      renewals: renewals.filter((x) => x.renewsOn === d).length,
      repairs: backFromRepair.filter((x) => x.expectedOn === d).length,
    };
  });

  // By type
  const typeLines = new Map<string, AssetsTabData['byType'][number]>();
  for (const r of rows) {
    const key = r.typeId ?? 'none';
    const line = typeLines.get(key) ?? { id: key, label: r.type, total: 0, inUse: 0, spare: 0, reserved: 0, inRepair: 0, withLeavers: 0, damaged: 0, missing: 0 };
    line.total += 1;
    if (r.condition === 'DAMAGED') line.damaged = (line.damaged ?? 0) + 1;
    if (r.missingSince) line.missing = (line.missing ?? 0) + 1;
    if (r.state === 'IN_USE') line.inUse += 1;
    else if (r.state === 'SPARE') line.spare += 1;
    else if (r.state === 'RESERVED') line.reserved += 1;
    else if (r.state === 'IN_REPAIR') line.inRepair += 1;
    else if (r.state === 'WITH_LEAVER') line.withLeavers += 1;
    typeLines.set(key, line);
  }
  const byType = [...typeLines.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));

  // By department (items held, by the holder's department)
  const depLines = new Map<string, { id: string; label: string; items: number; people: Set<string>; inRepair: number; withLeavers: number }>();
  for (const r of rows) {
    if (!r.holder || (r.state !== 'IN_USE' && r.state !== 'WITH_LEAVER' && r.state !== 'IN_REPAIR')) continue;
    const p = r.holder.id ? people.get(r.holder.id) : undefined;
    const id = p ? p.departmentId ?? 'none' : 'unmatched';
    const label = p ? p.departmentName ?? 'No department' : 'Not matched to a person';
    const line = depLines.get(id) ?? { id, label, items: 0, people: new Set<string>(), inRepair: 0, withLeavers: 0 };
    line.items += 1;
    line.people.add(r.holder.id ?? `name:${r.holder.name}`);
    if (r.state === 'IN_REPAIR') line.inRepair += 1;
    if (r.state === 'WITH_LEAVER') line.withLeavers += 1;
    depLines.set(id, line);
  }
  const byDepartment = [...depLines.values()]
    .map((l) => ({ id: l.id, label: l.label, items: l.items, people: l.people.size, perPerson: l.people.size ? round2(l.items / l.people.size) : null, inRepair: l.inRepair, withLeavers: l.withLeavers }))
    .sort((a, b) => b.items - a.items || a.label.localeCompare(b.label));

  // Top holders
  const holders = new Map<string, { person: PersonRef; items: number; types: Set<string> }>();
  for (const r of rows) {
    if (!r.holder || (r.state !== 'IN_USE' && r.state !== 'WITH_LEAVER')) continue;
    const key = r.holder.id ?? `name:${r.holder.name}`;
    const h = holders.get(key) ?? { person: r.holder, items: 0, types: new Set<string>() };
    h.items += 1;
    h.types.add(r.type);
    holders.set(key, h);
  }
  const topHolders = [...holders.values()]
    .map((h) => ({ person: h.person, items: h.items, types: [...h.types].sort() }))
    .sort((a, b) => b.items - a.items || a.person.name.localeCompare(b.person.name))
    .slice(0, 12);

  // Available stock: ready, or check first (the last return noted a condition other than good)
  const lastReturn = new Map<string, AllocIn>();
  for (const x of allocations) if (x.returned) { const p = lastReturn.get(x.assetId); if (!p || (x.toDate ?? '') > (p.toDate ?? '')) lastReturn.set(x.assetId, x); }
  const avail = new Map<string, { type: string; ready: number; checkFirst: number }>();
  for (const r of spareRows) {
    const line = avail.get(r.type) ?? { type: r.type, ready: 0, checkFirst: 0 };
    const cond = lastReturn.get(r.id)?.conditionAtReturn?.trim();
    if (cond && !GOOD.test(cond)) line.checkFirst += 1;
    else line.ready += 1;
    avail.set(r.type, line);
  }
  const available = [...avail.values()].sort((a, b) => b.ready + b.checkFirst - (a.ready + a.checkFirst) || a.type.localeCompare(b.type));

  // Needing attention
  const repairSince = new Map<string, string>();
  for (const r of openRepairs) if (r.assetId) { const p = repairSince.get(r.assetId); if (!p || r.reportedOn < p) repairSince.set(r.assetId, r.reportedOn); }
  const attention: AttentionRow[] = rows
    .filter((r) => r.attention)
    .map((r) => {
      const reason: AttentionRow['reason'] = r.missingSince ? 'MISSING' : r.state === 'IN_REPAIR' ? 'IN_REPAIR' : r.state === 'WITH_LEAVER' ? 'WITH_LEAVER' : r.unclear ? 'UNCLEAR' : 'DAMAGED';
      const holderLeft = r.holder?.id ? people.get(r.holder.id)?.leftOn ?? null : null;
      // Damaged has no recorded date: "—", never 0 days.
      const since = reason === 'MISSING' ? r.missingSince ?? null : reason === 'IN_REPAIR' ? repairSince.get(r.id) ?? null : reason === 'WITH_LEAVER' ? holderLeft : reason === 'UNCLEAR' ? r.since : null;
      return { assetId: r.id, code: r.code, type: r.type, reason, holder: r.holder, since, days: since ? daysBetween(since, today) : null };
    })
    .sort((a, b) => (b.days ?? -1) - (a.days ?? -1));

  // Repairs by month (dates picked)
  const repairsByMonth = rangeMonths.map((m) => {
    const rs = rangeRepairs.filter((r) => r.reportedOn.startsWith(m));
    return { month: m, label: monthLabel(m), count: rs.length, cost: round2(sum(rs.map(repairCostOf))) };
  });

  // Age
  const ageMap = new Map<string, [number, number, number, number, number, number]>();
  const repairsByAsset = new Map<string, number>();
  for (const r of repairs) if (r.assetId) repairsByAsset.set(r.assetId, (repairsByAsset.get(r.assetId) ?? 0) + 1);
  const ageItems = [0, 0, 0, 0, 0, 0];
  const ageRepairs = [0, 0, 0, 0, 0, 0];
  for (const r of rows) {
    const b = ageBucket(r.acquiredOn, today);
    const line = ageMap.get(r.type) ?? [0, 0, 0, 0, 0, 0];
    line[b] += 1;
    ageMap.set(r.type, line);
    ageItems[b] += 1;
    ageRepairs[b] += repairsByAsset.get(r.id) ?? 0;
  }
  const ageByType = [...ageMap.entries()].map(([type, buckets]) => ({ type, buckets })).sort((a, b) => sum(b.buckets) - sum(a.buckets) || a.type.localeCompare(b.type));
  const repairsPer10ByAge = AGE_BUCKETS.map((bucket, i) => ({ bucket, items: ageItems[i], repairs: ageRepairs[i], per10: ageItems[i] ? round2((ageRepairs[i] / ageItems[i]) * 10) : null }));

  // Configurations (from the text spec)
  const cfg = new Map<string, { type: string; config: string; count: number }>();
  for (const r of rows) {
    const config = [r.brandModel.trim(), (r.specification ?? '').trim()].filter(Boolean).join(' · ');
    if (!config) continue;
    const key = `${r.type}|${config.toLowerCase()}`;
    const c = cfg.get(key) ?? { type: r.type, config, count: 0 };
    c.count += 1;
    cfg.set(key, c);
  }
  const configurations = [...cfg.values()].sort((a, b) => b.count - a.count || a.config.localeCompare(b.config)).slice(0, 15);

  // Lifecycle: every item, including those that left (the filters still apply)
  const all = registerRows(input, filters, true);
  const leftOn = (id: string) => {
    const a = assetById.get(id)!;
    return a.retiredOn ?? a.vendorReturnOn ?? a.updatedOn;
  };
  const years = new Map<string, { year: string; bought: number; rented: number; left: number }>();
  const yr = (y: string) => years.get(y) ?? { year: y, bought: 0, rented: 0, left: 0 };
  for (const r of all) {
    const a = assetById.get(r.id)!;
    const cameIn = a.acquiredOn ?? a.createdOn;
    const y = yr(cameIn.slice(0, 4));
    if (a.ownership.toUpperCase() === 'RENTED') y.rented += 1;
    else y.bought += 1;
    years.set(y.year, y);
    if (r.state === 'LEFT') {
      const l = yr(leftOn(r.id).slice(0, 4));
      l.left += 1;
      years.set(l.year, l);
    }
  }
  const byYear = [...years.values()].sort((a, b) => a.year.localeCompare(b.year));
  const whyLeftMap = new Map<string, number>();
  for (const r of all) if (r.state === 'LEFT') {
    const reason = leftLabel(r.status);
    whyLeftMap.set(reason, (whyLeftMap.get(reason) ?? 0) + 1);
  }
  const whyLeft = [...whyLeftMap.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);
  const allIds = new Set(all.map((r) => r.id));
  const allAllocs = input.allocations.filter((x) => allIds.has(x.assetId));
  const movesByMonth = rangeMonths.map((m) => ({
    month: m,
    label: monthLabel(m),
    given: allAllocs.filter((x) => x.fromDate.startsWith(m)).length,
    returned: allAllocs.filter((x) => x.returned && (x.toDate ?? '').startsWith(m)).length,
  }));

  // Money (stock today). A sum is null ("—") when none of its items has the
  // price or rent written down, so a missing figure never shows as 0.
  const known = (vs: Array<number | null>) => (vs.some((v) => v !== null) ? round2(sum(vs.map((v) => v ?? 0))) : null);
  const valueMap = new Map<string, { type: string; costs: Array<number | null>; rents: Array<number | null> }>();
  const vendorMap = new Map<string, { vendor: string; bought: number; rented: number }>();
  const rentedRents: Array<number | null> = [];
  const ownedCosts: Array<number | null> = [];
  for (const r of rows) {
    const v = valueMap.get(r.type) ?? { type: r.type, costs: [], rents: [] };
    const rented = r.ownership.toUpperCase() === 'RENTED';
    const vendor = (r.vendor ?? '').trim() || 'No vendor';
    const vm = vendorMap.get(vendor.toLowerCase()) ?? { vendor, bought: 0, rented: 0 };
    if (rented) {
      const year = r.rent === null ? null : r.rent * 12;
      v.rents.push(year);
      rentedRents.push(year);
      vm.rented += 1;
    } else {
      v.costs.push(r.cost);
      ownedCosts.push(r.cost);
      vm.bought += 1;
    }
    valueMap.set(r.type, v);
    vendorMap.set(vendor.toLowerCase(), vm);
  }
  const rentedItems = rentedRents.length;
  const ownedItems = ownedCosts.length;
  const rentYear = known(rentedRents);
  const ownedValue = known(ownedCosts);
  const valueByType = [...valueMap.values()]
    .map((v) => ({ type: v.type, bought: known(v.costs), rentYear: known(v.rents) }))
    .sort((a, b) => (b.bought ?? 0) + (b.rentYear ?? 0) - ((a.bought ?? 0) + (a.rentYear ?? 0)));
  const byVendor = [...vendorMap.values()].sort((a, b) => b.bought + b.rented - (a.bought + a.rented) || a.vendor.localeCompare(b.vendor)).slice(0, 12);
  const rentByMonth: MonthAmount[] = monthsFromTo(addMonths(input.toMonth, -11), input.toMonth).map((m) => ({ month: m, label: monthLabel(m), amount: rentOf(m) }));

  // Handled by admin (dates picked; audit events on assets, allocations and repairs)
  const actors = new Map<string, { actor: string; given: number; taken: number; repairs: number }>();
  for (const e of input.audit) {
    if (!inRange(e.on)) continue;
    const kind = auditKind(e);
    if (!kind) continue;
    const a = actors.get(e.actor) ?? { actor: e.actor, given: 0, taken: 0, repairs: 0 };
    a[kind] += 1;
    actors.set(e.actor, a);
  }
  const handledByAdmin = [...actors.values()].sort((a, b) => b.given + b.taken + b.repairs - (a.given + a.taken + a.repairs) || a.actor.localeCompare(b.actor));

  // Data completeness (stock today)
  const filled = (f: (r: RegisterAssetRow) => unknown) => rows.filter((r) => { const v = f(r); return v !== null && v !== undefined && String(v).trim() !== ''; }).length;
  const completeness = [
    { field: 'type', label: 'Asset type', filled: filled((r) => r.typeId), total: rows.length },
    { field: 'serial', label: 'Serial number', filled: filled((r) => r.serial), total: rows.length },
    { field: 'acquiredOn', label: 'Date bought or rented', filled: filled((r) => r.acquiredOn), total: rows.length },
    { field: 'vendor', label: 'Vendor', filled: filled((r) => r.vendor), total: rows.length },
    { field: 'price', label: 'Price or rent', filled: filled((r) => (r.ownership.toUpperCase() === 'RENTED' ? r.rent : r.cost)), total: rows.length },
    { field: 'holder', label: 'Holder matched to a person', filled: rows.filter((r) => !r.allocationId || r.holder?.id).length, total: rows.length },
  ];

  const deps = [...input.departments].sort((a, b) => a.name.localeCompare(b.name)).map((d) => ({ id: d.id, label: d.name }));
  if (input.people.some((p) => !p.departmentId)) deps.push({ id: 'none', label: 'No department' });
  // Only choices that match at least one item today, so no choice in the header leads to an empty page.
  const dates: Filters = { addedFrom: filters.addedFrom, addedTo: filters.addedTo };
  const live = <T extends { id: string }>(key: keyof Filters, options: T[]) => options.filter((o) => registerRows(input, { ...dates, [key]: o.id } as Filters).length > 0);
  const options = filterOptions(input);
  const filterLists = {
    departments: live('departmentId', deps),
    types: live('typeId', input.types.map((t) => ({ id: t.id, label: t.name })).sort((a, b) => a.label.localeCompare(b.label))),
    categories: live('category', options.categories),
    entities: live('entity', options.entities),
    models: live('model', options.models),
    statuses: live('status', options.statuses),
    ownerships: live('ownership', options.ownerships),
    years: live('year', options.years),
    warranties: live('warranty', options.warranties),
    ages: live('age', options.ages),
  };

  return {
    scope: 'COMPANY',
    generatedAt: input.generatedAt,
    range: { fromMonth: input.fromMonth, toMonth: input.toMonth, from, until, today, fyStartMonth: input.fyStartMonth, earliestMonth: earliestAddedMonth(input), datesPicked: !!filters.addedFrom },
    filters: filterLists,
    can: input.can,
    kpis: {
      total: rows.length,
      byOwnership: { owned: rows.filter((r) => r.ownership.toUpperCase() !== 'RENTED').length, rented: rows.filter((r) => r.ownership.toUpperCase() === 'RENTED').length },
      inUse: count('IN_USE'),
      spare: spareRows.length,
      joinersNext30: joiners.length,
      needsAttention: { count: needs, inRepair, withLeavers, unclear, longRepairs, damaged, missing, alert: longRepairs > 0 || missing > 0 },
      healthRate: { pct: rows.length ? round2(((rows.length - needs) / rows.length) * 100) : null, healthy: rows.length - needs, total: rows.length },
      inUseHolders,
      unassigned90,
      unassignedValue: worthOf(unassignedRows),
      spareValue: worthOf(spareRows),
      monthlyRent: {
        amount: sumKnown(rentedRows.map((r) => r.rent)),
        items: rentedRows.length,
        missing: rentedRows.filter((r) => r.rent === null).length,
        bars: rentMonths.map((m) => ({ month: m, label: monthLabel(m), amount: rentOf(m) })),
      },
      repairCost: { ...repairCost, bars: repairsByMonth.map((r) => ({ month: r.month, label: r.label, amount: r.cost })) },
    },
    next30: { joiners, leavers, returns: returnsDue, warranties, renewals, backFromRepair, days },
    byType,
    byDepartment,
    topHolders,
    available,
    attention,
    repairsByMonth,
    ageByType,
    repairsPer10ByAge,
    configurations,
    lifecycle: { byYear, whyLeft, movesByMonth },
    money: {
      valueByType,
      rentByMonth,
      rentVsBuy: { rented: { items: rentedItems, rentYear }, owned: { items: ownedItems, value: ownedValue } },
      byVendor,
    },
    handledByAdmin,
    completeness,
    needsSchema: NEEDS_SCHEMA,
    health: computeAssetsHealth({ world: input, filters, rows, rangeRepairs }),
    assumptions: { waitingAlertDays: WAITING_ALERT_DAYS, unassignedDays: UNASSIGNED_DAYS, longRepairDays: LONG_REPAIR_DAYS },
  };
}

export function monthEndOf(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

/** Audit actions counted in "Handled by admin". */
export function auditKind(e: AuditIn): 'given' | 'taken' | 'repairs' | null {
  const action = e.action.toUpperCase();
  const entity = e.entityType.toUpperCase();
  if (entity.includes('REPAIR') && (action.includes('CREATE') || action.includes('REPAIR'))) return 'repairs';
  if (entity.includes('ALLOCATION')) {
    if (action.includes('RETURN')) return 'taken';
    if (action.includes('CREATE') || action.includes('ALLOCATE') || action.includes('ASSIGN')) return 'given';
  }
  return null;
}

// ---------- register ----------

/** Why an item left, in words HR reads ("Sold", "Lost" ...); an unknown status is shown as written. */
export function leftLabel(status: string): string {
  const s = status.toUpperCase();
  return ({ SCRAPPED: 'Scrapped', SOLD: 'Sold', LOST: 'Lost', RETURNED_TO_VENDOR: 'Returned to the vendor' } as Record<string, string>)[s] ?? (s ? s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ') : 'Not recorded');
}

/** The register. Retired items (sold, lost, scrapped, returned to the vendor) only with includeRetired; never counted as attention. */
export function computeRegister(world: AssetWorld, filters: Filters, view: 'asset' | 'person', attentionOnly: boolean, can: AssetsCan, includeRetired = false): AssetsRegisterData {
  const all = registerRows(world, filters, includeRetired);
  const attentionCount = all.filter((r) => r.attention).length;
  const assets = attentionOnly ? all.filter((r) => r.attention) : all;
  const people = new Map(world.people.map((p) => [p.id, p]));
  const byPerson = new Map<string, RegisterPersonRow>();
  for (const r of assets) {
    if (!r.holder || !r.allocationId) continue;
    const key = r.holder.id ?? `name:${r.holder.name.toLowerCase()}`;
    const row = byPerson.get(key) ?? { person: r.holder, left: !!(r.holder.id && people.get(r.holder.id)?.leftOn), items: [] };
    row.items.push({ assetId: r.id, code: r.code, type: r.type, brandModel: r.brandModel, since: r.since, allocationId: r.allocationId, unclear: r.unclear });
    byPerson.set(key, row);
  }
  return {
    view,
    assets,
    people: [...byPerson.values()].sort((a, b) => b.items.length - a.items.length || a.person.name.localeCompare(b.person.name)),
    attentionCount,
    total: all.length,
    can,
    types: world.types.map((t) => ({ id: t.id, label: t.name, codePrefix: t.codePrefix, hasSpecs: !!t.hasSpecs })).sort((a, b) => a.label.localeCompare(b.label)),
  };
}

export const REGISTER_CSV_HEADER = ['Asset ID', 'Type', 'Brand / model', 'Specification', 'Serial no.', 'Owned or rented', 'Vendor', 'Date bought or rented', 'Price', 'Rent a month', 'Where it is', 'Held by', 'Department', 'Since', 'Needs attention'];
const STATE_LABEL: Record<AssetState, string> = { IN_USE: 'In use', SPARE: 'Spare', RESERVED: 'Reserved for a form', IN_REPAIR: 'In repair', WITH_LEAVER: 'With a leaver', LEFT: 'Left the company' };
export const stateLabel = (s: AssetState) => STATE_LABEL[s];

/** A cell that a spreadsheet will not read as a formula. */
export function safeCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export function registerCsv(rows: RegisterAssetRow[]): string {
  const esc = (v: unknown) => {
    const s = safeCell(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [REGISTER_CSV_HEADER.map(esc).join(',')];
  for (const r of rows) {
    lines.push(
      [r.code, r.type, r.brandModel, r.specification, r.serial, r.ownership.toUpperCase() === 'RENTED' ? 'Rented' : 'Owned', r.vendor, r.acquiredOn, r.cost, r.rent, r.state === 'LEFT' ? leftLabel(r.status) : stateLabel(r.state), r.holder?.name, r.holder?.department, r.since, r.attention ? (r.missingSince ? `Missing since ${r.missingSince}` : r.unclear ? 'Unclear record' : 'Yes') : '']
        .map(esc)
        .join(','),
    );
  }
  return `﻿${lines.join('\r\n')}\r\n`;
}

// ---------- requests and movements ----------

export interface RequestIn {
  id: string;
  code: string;
  kind: string;
  employeeId: string | null;
  employeeName: string;
  department: string | null;
  items: string;
  reason: string;
  raisedOn: string;
  status: string;
  decision: string | null;
  ticketId: string | null;
  /** Give to a colleague: the colleague's name; null when not recorded. */
  transferTo?: string | null;
  /** Lost or stolen: when last seen (yyyy-MM-dd) and where. */
  lostOn?: string | null;
  lostPlace?: string | null;
  /** HR's steps after approval and the employee's cancel (yyyy-MM-dd, company time). */
  readyOn?: string | null;
  handedOverOn?: string | null;
  cancelledOn?: string | null;
  cancelReason?: string | null;
  /** Its asset is on an earlier open ticket: why it waits, in words. */
  onHold?: string | null;
  /** How many photos the request has (Block 7 item 3b). */
  photos?: number;
  /** Manager step (Block 7 item 8): the manager it waits for ("Not recorded" when unnamed); null when not waiting. */
  waitingForManager?: string | null;
  /** The asset forms that fit this kind (formPurposesFor on the server); [] when none do. */
  formPurposes?: FormPurpose[];
  /** The form sent for this request (asset_forms.assetRequestId): the newest open one, else the newest not cancelled. */
  linkedForm?: { id: string; code: string; status: string } | null;
  /** Give to a colleague, approved: the forms still to send, one to each person. */
  transferForms?: FormPurpose[];
  /** The last form went out without an item (none spare): once that form is done, Form sends the next one. */
  stillToGive?: boolean;
}

/**
 * The Form button on a request row: open the form already sent for it, send one when the
 * request is at a stage where a form fits, or say why not. Exported for the tests.
 */
export function requestForm(r: Pick<RequestIn, 'kind' | 'status' | 'decision' | 'ticketId' | 'employeeId' | 'cancelledOn' | 'waitingForManager' | 'formPurposes' | 'linkedForm' | 'stillToGive' | 'transferForms'>): RequestForm {
  if (r.transferForms?.length) return { kind: 'send', purposes: r.transferForms, together: true };
  if (r.linkedForm && !(r.stillToGive && r.linkedForm.status === 'COMPLETED')) return { kind: 'open', ...r.linkedForm };
  const status = r.status.toUpperCase();
  const none = (why: string): RequestForm => ({ kind: 'none', why });
  if (r.cancelledOn || status === 'CANCELLED') return none('Cancelled: no form');
  if (!r.ticketId) return none('Old Inventory request: use + New asset forms');
  if (r.waitingForManager) return none(r.waitingForManager === 'Not recorded' ? 'Waiting for the manager first' : `Waiting for ${r.waitingForManager} (manager) first`);
  if ((r.decision ?? '').toUpperCase() === 'REJECTED' || status === 'REJECTED') return none('Not approved: no form');
  if (!r.decision) return none('Approve the request first');
  const purposes = r.formPurposes ?? [];
  if (!purposes.length) return none(`No asset form for ${requestKindLabel(r.kind)}${HANDS_OVER.has(r.kind.toUpperCase()) ? ': Handed over moves the item' : ''}`);
  if (CLOSED_REQUEST.includes(status)) return none('Request complete');
  if (!r.employeeId) return none('The employee is not an active Apex user');
  return { kind: 'send', purposes };
}

export interface FormIn {
  id: string;
  code: string;
  purpose: string;
  status: string;
  recipient: string;
  /** The recipient's department as recorded on the form when it was sent; null when not recorded. */
  department: string | null;
  sentOn: string;
  items: number;
}

const CLOSED_REQUEST = ['COMPLETED', 'CLOSED', 'REJECTED', 'CANCELLED', 'FULFILLED', 'DONE'];

/** What each stored request type is called on screen (the employee page's names). */
const REQUEST_KIND_LABEL: Record<string, string> = {
  ASSET_REQUEST: 'New item', NEW: 'New item',
  ASSET_REPLACEMENT: 'Replacement', REPLACE: 'Replacement',
  ASSET_RETURN: 'Return', RETURN: 'Return',
  GIVE_TO_COLLEAGUE: 'Give to a colleague', TRANSFER: 'Give to a colleague',
  LOST_OR_STOLEN: 'Lost or stolen', LOST: 'Lost or stolen',
  REPAIR: 'Repair or damage', ASSET_REPAIR: 'Repair or damage',
  OFFICE_SUPPLY: 'Office supplies', SUPPLY: 'Office supplies',
};
/** Ticket kinds where HR marks ready, then handed over, after approving. */
const HANDS_OVER = new Set(['ASSET_REQUEST', 'ASSET_REPLACEMENT', 'GIVE_TO_COLLEAGUE', 'NEW', 'REPLACE', 'TRANSFER', 'OFFICE_SUPPLY', 'SUPPLY']);
export const requestKindLabel = (kind: string) => REQUEST_KIND_LABEL[kind.toUpperCase()] ?? (kind ? kind.charAt(0).toUpperCase() + kind.slice(1).toLowerCase().replace(/_/g, ' ') : '—');

/** The one button HR has next on a request; null when there is nothing to do. */
export function requestNext(r: Pick<RequestIn, 'kind' | 'status' | 'decision' | 'ticketId' | 'readyOn' | 'handedOverOn' | 'cancelledOn' | 'waitingForManager'>): AssetRequestRow['next'] {
  const closed = CLOSED_REQUEST.includes(r.status.toUpperCase()) || Boolean(r.cancelledOn);
  if (closed) return null;
  // The manager decides first: nothing for HR to press yet.
  if (r.waitingForManager) return null;
  if (!r.decision) return 'decide';
  if (!r.ticketId || !['ACCEPTED', 'PARTIAL'].includes(r.decision) || !HANDS_OVER.has(r.kind.toUpperCase())) return null;
  // Give to a colleague moves with its two forms; only one already marked ready finishes the old way.
  if (!r.readyOn) return ['GIVE_TO_COLLEAGUE', 'TRANSFER'].includes(r.kind.toUpperCase()) ? null : 'ready';
  if (!r.handedOverOn) return 'handover';
  return null;
}

/** Give to a colleague, approved, with a form still to send: HR's next step, though it has no `next` button. */
const formsToSend = (r: AssetRequestRow) => r.form.kind === 'send' && Boolean(r.form.together);
const hasButton = (r: AssetRequestRow) => r.next !== null || formsToSend(r);

export function computeRequests(world: AssetWorld, input: { requests: RequestIn[]; forms: FormIn[]; can: AssetsCan; filters: Filters }): AssetsRequestsData {
  const { today } = world;
  const f = input.filters;
  const people = new Map(world.people.map((p) => [p.id, p]));
  const q = (f.search ?? '').trim().toLowerCase();
  const depOf = (id: string | null) => (id ? people.get(id) : undefined);
  const requests: AssetRequestRow[] = input.requests
    .filter((r) => {
      if (f.departmentId) {
        const p = depOf(r.employeeId);
        if (!p || (p.departmentId ?? 'none') !== f.departmentId) return false;
      }
      return !q || [r.employeeName, r.code, r.items, r.reason].some((s) => s.toLowerCase().includes(q));
    })
    .map((r) => {
      const p = depOf(r.employeeId);
      const open = !r.decision && !r.cancelledOn && !CLOSED_REQUEST.includes(r.status.toUpperCase());
      return {
        id: r.id,
        code: r.code,
        kind: r.kind,
        kindLabel: requestKindLabel(r.kind),
        next: requestNext(r),
        transferTo: r.transferTo ?? null,
        lostOn: r.lostOn ?? null,
        lostPlace: r.lostPlace ?? null,
        readyOn: r.readyOn ?? null,
        handedOverOn: r.handedOverOn ?? null,
        cancelledOn: r.cancelledOn ?? null,
        cancelReason: r.cancelReason ?? null,
        onHold: r.onHold ?? null,
        photos: r.photos ?? 0,
        waitingForManager: r.waitingForManager ?? null,
        form: requestForm(r),
        person: { id: p?.id ?? null, name: p?.name ?? r.employeeName, department: p?.departmentName ?? r.department },
        items: r.items,
        reason: r.reason,
        raisedOn: r.raisedOn,
        waitingDays: open ? Math.max(0, daysBetween(r.raisedOn, today)) : 0,
        status: r.status,
        decision: r.decision,
        via: r.ticketId ? ('ticket' as const) : ('legacy' as const),
        ticketId: r.ticketId ?? null,
        open,
      };
    })
    // The rows with a button first (waiting for a decision, then to hand over), then the rest.
    .sort((a, b) => Number(hasButton(b)) - Number(hasButton(a)) || Number(b.open) - Number(a.open) || b.raisedOn.localeCompare(a.raisedOn));

  const since = `${addMonths(today.slice(0, 7), -(MOVEMENT_MONTHS - 1))}-01`;
  const rows = new Map(registerRows(world, f, true).map((r) => [r.id, r]));
  const movements: AssetsRequestsData['movements'] = [];
  for (const x of world.allocations) {
    const r = rows.get(x.assetId);
    if (!r) continue;
    const p = x.holderId ? people.get(x.holderId) : undefined;
    const name = p?.name ?? x.employeeName;
    const department = p?.departmentName ?? null;
    if (x.fromDate >= since) movements.push({ allocationId: x.id, assetId: r.id, code: r.code, type: r.type, person: name, department, kind: 'GIVEN', on: x.fromDate });
    if (x.returned && x.toDate && x.toDate >= since) movements.push({ allocationId: x.id, assetId: r.id, code: r.code, type: r.type, person: name, department, kind: 'RETURNED', on: x.toDate });
  }
  movements.sort((a, b) => b.on.localeCompare(a.on) || a.code.localeCompare(b.code));

  return {
    requests,
    counts: { waiting: requests.filter((r) => r.next === 'decide').length, toHandOver: requests.filter((r) => r.next === 'ready' || r.next === 'handover' || formsToSend(r)).length },
    forms: input.forms.filter((x) => !q || [x.recipient, x.code].some((s) => s.toLowerCase().includes(q))).sort((a, b) => b.sentOn.localeCompare(a.sentOn)),
    movements,
    can: input.can,
    alertDays: WAITING_ALERT_DAYS,
  };
}

// ---------- one item's story ----------

export function computeStory(world: AssetWorld, assetId: string, repairs: RepairIn[], audit: AuditIn[]): AssetStory | null {
  const row = registerRows(world, {}, true).find((r) => r.id === assetId);
  const asset = world.assets.find((a) => a.id === assetId);
  if (!row || !asset) return null;
  const people = new Map(world.people.map((p) => [p.id, p]));
  const events: AssetStory['events'] = [{ on: asset.acquiredOn ?? asset.createdOn, kind: 'REGISTERED', text: `${asset.ownership.toUpperCase() === 'RENTED' ? 'Rented' : 'Bought'}${asset.vendor ? ` from ${asset.vendor}` : ''}`, by: null }];
  for (const x of world.allocations.filter((a) => a.assetId === assetId)) {
    const name = (x.holderId ? people.get(x.holderId)?.name : undefined) ?? x.employeeName;
    events.push({ on: x.fromDate, kind: 'GIVEN', text: `Given to ${name}`, by: null });
    if (x.returned && x.toDate) events.push({ on: x.toDate, kind: 'RETURNED', text: `Returned by ${name}${x.conditionAtReturn ? ` · ${x.conditionAtReturn}` : ''}`, by: null });
  }
  for (const r of repairs.filter((x) => x.assetId === assetId)) {
    events.push({ on: r.reportedOn, kind: 'REPAIR', text: `Sent for repair${r.cost !== null ? ` · ₹${Math.round(r.cost).toLocaleString('en-IN')}` : ''}`, by: null });
    if (r.completedOn) events.push({ on: r.completedOn, kind: 'BACK_FROM_REPAIR', text: 'Back from repair', by: null });
  }
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  let missingLogged = false;
  let retiredLogged = false;
  for (const e of audit.filter((x) => x.entityId === assetId && x.entityType.toUpperCase().includes('ASSET') && !x.entityType.toUpperCase().includes('ALLOCATION'))) {
    const action = e.action.toUpperCase();
    if (action.includes('CREATE')) continue;
    if (action === 'MARKED_MISSING') {
      missingLogged = true;
      const note = text(e.after?.lastSeenNote);
      events.push({ on: text(e.after?.missingSince) ?? e.on, kind: 'MISSING', text: `Missing${note ? ` · last seen: ${note}` : ''}`, by: e.actor });
    } else if (action === 'FOUND') {
      const note = text(e.after?.note);
      events.push({ on: e.on, kind: 'FOUND', text: `Found${note ? ` · ${note}` : ''}`, by: e.actor });
    } else if (action === 'TRANSFERRED') {
      // Give to a colleague, handed over: the allocations show the return and the new assignment; this names the step.
      const to = text(e.after?.holder);
      events.push({ on: e.on, kind: 'CHANGE', text: `Given to ${to ?? 'a colleague'} (Give to a colleague)`, by: e.actor });
    } else if (action === 'RETIRED') {
      retiredLogged = true;
      const why = text(e.after?.retiredReason);
      events.push({ on: e.on, kind: 'RETIRED', text: `Retired: ${leftLabel(text(e.after?.status) ?? asset.status)}${why ? ` · ${why}` : ''}`, by: e.actor });
    } else {
      events.push({ on: e.on, kind: 'CHANGE', text: 'Details changed', by: e.actor });
    }
  }
  // The columns, when the audit trail has no event for them (older rows, or a trimmed trail).
  if (asset.missingSince && !missingLogged) events.push({ on: asset.missingSince, kind: 'MISSING', text: `Missing${asset.lastSeenNote ? ` · last seen: ${asset.lastSeenNote}` : ''}`, by: null });
  if (row.state === 'LEFT' && !retiredLogged) {
    events.push(asset.retiredOn
      ? { on: asset.retiredOn, kind: 'RETIRED', text: `Retired: ${leftLabel(asset.status)}${asset.retiredReason ? ` · ${asset.retiredReason}` : ''}`, by: asset.retiredBy ?? null }
      : { on: asset.vendorReturnOn ?? asset.updatedOn, kind: 'CHANGE', text: leftLabel(asset.status), by: null });
  }
  events.sort((a, b) => a.on.localeCompare(b.on));
  return { asset: row, events };
}
