/**
 * Dashboard 07 (Assets): every word, number and rule in one place, plus the
 * small pure functions that apply them to one item, one holder or one record.
 *
 * Sources (confirmed in prisma/schema.prisma and modules/operations/assets):
 *  - CompanyAsset.status is free text (String, default AVAILABLE). Values the
 *    code writes: AVAILABLE, ALLOCATED, IN_REPAIR (assets.service.ts),
 *    RETURN_PENDING (asset-forms.service.ts:414), RETURNED_TO_VENDOR and
 *    SCRAPPED (asset-states.ts LEFT_COMPANY_STATUSES, asset-records.service.ts:110).
 *    RESERVED is read (asset-forms.service.ts:221, asset-workbook-merge.ts:39)
 *    but never written. The admin edit form uppercases any typed status.
 *  - AssetAllocation: open while `returned` is false. `employeeId` is a plain
 *    text field with no link: a user id, an employee code (requests store
 *    `user.employeeId ?? user.id`, assets.service.ts createRequest), the
 *    marker '[deleted-user]' after permanent delete, or empty when only a
 *    typed name (`employeeName`) is known. `workflowStatus` CHECK_WITH_HR
 *    marks an assignment HR still has to confirm (asset-states.ts).
 *  - AssetRepair.status: REPORTED on create, COMPLETED when finished (sets
 *    completedDate). Workbook imports create REPORTED rows dated the import
 *    day, often with no item linked.
 *  - AssetRentalPayment: one row per item per month (`periodMonth`, the 1st
 *    of the month), `monthlyRent` Decimal(14,2) in rupees, `paid` yes/no.
 *    No due date and no paid date are stored.
 *  - AssetRequest.status: SUBMITTED on create; the Inventory screen sets
 *    APPROVED or REJECTED. requestType is one of seven fixed values.
 *
 * Money: the only amount on this page is asset rent. Purchase cost, repair
 * cost and phone recharge amounts are never read.
 *
 * Status: PROPOSED. Nothing here is an approved measure.
 */
import type { NumberDefinition } from '../attendance/attendance.definitions';

/** Statuses of items that have left the company: kept as a record, never counted. */
export const GONE_STATUSES = ['RETURNED_TO_VENDOR', 'SCRAPPED'] as const;
export const IN_REPAIR = 'IN_REPAIR';
export const AVAILABLE = 'AVAILABLE';
/** Statuses that agree with an open assignment. */
export const HELD_STATUSES = ['ALLOCATED', 'RETURN_PENDING'] as const;
export const CHECK_WITH_HR = 'CHECK_WITH_HR';
export const REQUEST_WAITING = 'SUBMITTED';
export const REPAIR_DONE = 'COMPLETED';
/** What permanent delete leaves in AssetAllocation.employeeId (asset-history.ts DELETED_LINK). */
export const DELETED_LINK = '[deleted-user]';

/** Where one item is right now. GONE items are not counted anywhere. */
export type ItemState = 'WITH_PERSON' | 'SPARE' | 'IN_REPAIR' | 'UNCLEAR' | 'GONE';

const norm = (status: string | null | undefined) => String(status ?? '').trim().toUpperCase();

/**
 * One item's state from its status and how many open assignments it has.
 *  - left the company (returned to the vendor, scrapped): GONE;
 *  - marked in repair: IN_REPAIR, even while still assigned (a repair can be
 *    logged on an item someone holds);
 *  - assigned and marked handed out or being returned: WITH_PERSON;
 *  - not assigned and marked available: SPARE;
 *  - anything else (status and assignment disagree, an unknown status,
 *    RESERVED, or two open assignments): UNCLEAR, listed under "Needs review".
 */
export function itemState(status: string | null | undefined, openAssignments: number): ItemState {
  const s = norm(status);
  if ((GONE_STATUSES as readonly string[]).includes(s)) return 'GONE';
  if (s === IN_REPAIR) return 'IN_REPAIR';
  if (openAssignments === 1 && (HELD_STATUSES as readonly string[]).includes(s)) return 'WITH_PERSON';
  if (openAssignments === 0 && s === AVAILABLE) return 'SPARE';
  return 'UNCLEAR';
}

export interface PersonLink {
  id: string;
  employeeId: string | null;
}

/**
 * The person an assignment or request points to, or why there is none.
 * Only an exact user id or an exact employee code counts; a name is never
 * matched to a person here (the Inventory screen does guess by name; this
 * page does not).
 */
export type HolderLink =
  | { kind: 'LINKED'; userId: string }
  | { kind: 'TYPED_NAME' }
  | { kind: 'LINK_NOT_FOUND' };

export function holderLink(employeeId: string | null | undefined, people: PersonLink[]): HolderLink {
  const value = String(employeeId ?? '').trim();
  if (!value) return { kind: 'TYPED_NAME' };
  if (value === DELETED_LINK) return { kind: 'LINK_NOT_FOUND' };
  const byId = people.filter((p) => p.id === value);
  const byCode = people.filter((p) => p.employeeId === value);
  const all = new Set([...byId, ...byCode].map((p) => p.id));
  if (all.size === 1) return { kind: 'LINKED', userId: [...all][0] };
  return { kind: 'LINK_NOT_FOUND' };
}

/** A holder counts as gone when sign-in is off or the last working day has passed. */
export function holderHasLeft(person: { isActive: boolean; lastWorkingDate: Date | null }, today: string): boolean {
  if (!person.isActive) return true;
  return person.lastWorkingDate !== null && new Date(person.lastWorkingDate).toISOString().slice(0, 10) < today;
}

/** An open repair record: not marked finished and no finish date. */
export function repairIsOpen(repair: { status: string | null; completedDate: Date | null }): boolean {
  return norm(repair.status) !== REPAIR_DONE && repair.completedDate === null;
}

/** A Decimal(14,2) rupee amount as whole paise, so sums never drift. */
export function toPaise(value: { toString(): string } | string | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const text = String(value).trim();
  if (!/^-?\d+(\.\d+)?$/.test(text)) return 0;
  const [whole, frac = ''] = text.replace('-', '').split('.');
  const paise = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return text.startsWith('-') ? -paise : paise;
}

/** "LAPTOP" → "Laptop", "MOBILE PHONE" → "Mobile phone". Null stays null. */
export function kindLabel(name: string | null | undefined): string | null {
  const text = String(name ?? '').trim();
  if (!text) return null;
  const lower = text.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export type OwnershipWord = 'OURS' | 'RENTED' | 'NOT_SET';
export function ownershipOf(ownership: string | null | undefined): OwnershipWord {
  const s = norm(ownership);
  if (s === 'OWNED') return 'OURS';
  if (s === 'RENTED' || s === 'RENT') return 'RENTED';
  return 'NOT_SET';
}

export type RequestKind = 'NEW_ITEM' | 'REPLACEMENT' | 'SEVERAL_ITEMS' | 'REPAIR' | 'DAMAGE' | 'RETURN' | 'OTHER';
const REQUEST_KINDS: Record<string, RequestKind> = {
  ASSET_REQUEST: 'NEW_ITEM',
  ASSET_REPLACEMENT: 'REPLACEMENT',
  MULTIPLE_ASSETS: 'SEVERAL_ITEMS',
  ASSET_REPAIR: 'REPAIR',
  ASSET_DAMAGE: 'DAMAGE',
  ASSET_RETURN: 'RETURN',
};
export function requestKind(requestType: string | null | undefined): RequestKind {
  return REQUEST_KINDS[norm(requestType)] ?? 'OTHER';
}
export const REQUEST_KIND_ORDER: RequestKind[] = ['NEW_ITEM', 'REPLACEMENT', 'SEVERAL_ITEMS', 'REPAIR', 'DAMAGE', 'RETURN', 'OTHER'];
export const REQUEST_KIND_WORDS: Record<RequestKind, string> = {
  NEW_ITEM: 'New item',
  REPLACEMENT: 'Replacement',
  SEVERAL_ITEMS: 'Several items',
  REPAIR: 'Repair',
  DAMAGE: 'Damage',
  RETURN: 'Return',
  OTHER: 'Other',
};

export type CheckKind =
  | 'TYPED_NAME'
  | 'LINK_NOT_FOUND'
  | 'HOLDER_LEFT'
  | 'HR_TO_CONFIRM'
  | 'UNCLEAR_RECORD'
  | 'REPAIR_STILL_OPEN'
  | 'REPAIR_NO_ITEM'
  | 'RENT_NOT_PAID';

export const CHECK_ORDER: CheckKind[] = ['TYPED_NAME', 'LINK_NOT_FOUND', 'HOLDER_LEFT', 'HR_TO_CONFIRM', 'UNCLEAR_RECORD', 'REPAIR_STILL_OPEN', 'REPAIR_NO_ITEM', 'RENT_NOT_PAID'];
export const CHECK_WORDS: Record<CheckKind, { label: string; rule: string }> = {
  TYPED_NAME: { label: 'Held by a typed name, not a person in Apex', rule: 'Items handed out where only a name was typed. The name is shown as typed; it is never matched to a person.' },
  LINK_NOT_FOUND: { label: 'Held by someone Apex cannot find', rule: 'Items handed out to an ID that matches nobody in Apex, or more than one person.' },
  HOLDER_LEFT: { label: 'Not returned after the last day', rule: 'Items still with people whose sign-in is off or whose last working day has passed.' },
  HR_TO_CONFIRM: { label: 'Hand-outs HR still has to confirm', rule: 'Items whose hand-out record is unclear and waits for HR.' },
  UNCLEAR_RECORD: { label: 'Item with no clear holder', rule: 'Items whose status and hand-out record do not agree, whose status is unknown, or that are handed out to two people at once.' },
  REPAIR_STILL_OPEN: { label: 'Repair still open on an item not in repair', rule: 'Repair records not marked finished for items that are no longer marked in repair.' },
  REPAIR_NO_ITEM: { label: 'Repair not tied to any item', rule: 'Open repair records with no item linked. They are left out of the repair list.' },
  RENT_NOT_PAID: { label: 'Rent not marked as paid', rule: 'Rent records for months before this one that are not marked paid.' },
};

/** Checks that still apply when the page is narrowed to one department. */
export const DEPARTMENT_CHECKS: CheckKind[] = ['HOLDER_LEFT', 'HR_TO_CONFIRM'];

export const OWNERSHIP_WORDS: Record<OwnershipWord, string> = { OURS: 'Ours', RENTED: 'Rented', NOT_SET: 'Not set' };

export const ASSET_NUMBERS: NumberDefinition[] = [
  { id: 'items', label: 'Total assets', info: 'Every registered item not returned to its vendor or scrapped.', rule: 'Every registered item that has not been returned to its vendor or scrapped.' },
  { id: 'withPeople', label: 'Assigned', info: 'Items handed out to one employee right now. Items in repair are not counted.', rule: 'Items handed out to one person right now and marked as handed out. Items in repair are counted under repair.' },
  { id: 'spare', label: 'Available', info: 'Items marked available that nobody holds.', rule: 'Items marked available that nobody holds.' },
  { id: 'inRepair', label: 'In repair', info: 'Items marked in repair, even if an employee still holds them.', rule: 'Items marked in repair. Days are counted from the repair date, or the day the repair was reported.' },
  { id: 'requestsWaiting', label: 'Pending requests', info: 'Asset requests still waiting for a decision.', rule: 'Asset requests still waiting for a decision. Approved and rejected requests are not counted.' },
  { id: 'rentThisMonth', label: 'Rent this month', info: 'Rent recorded for the month for every rented item, paid or not.', rule: 'Rent recorded for the month, for every rented item, paid or not. A month with no rent records shows "—".' },
];

export const DEPARTMENT_NOTE = "Only items handed out to this department's people are counted. Spare items, items in repair, rent and the item total belong to no department, so they show for the whole company only.";
export const UNLINKED_NOTE = 'Items held by a typed name, or by an ID Apex cannot find, cannot be placed in a department. They are left out of this view and counted here.';

export const ASSETS_DEFINITIONS = { numbers: ASSET_NUMBERS, checks: CHECK_WORDS, requestKinds: REQUEST_KIND_WORDS, status: 'PROPOSED' as const };

// ── Night Blue dashboard (one layout, six KPIs, six charts) ──────────────────

/** KPI keys of the Night Blue assets dashboard, in hero order. */
export const ASSETS_KPI_KEYS = ['totalAssets', 'assigned', 'spare', 'inRepair', 'pendingRequests', 'monthlyRent'] as const;
export type AssetsKpiKey = (typeof ASSETS_KPI_KEYS)[number];

/** Chart keys of the Night Blue assets dashboard, in slot order 1-6. */
export const ASSETS_CHART_KEYS = ['rentByMonth', 'assetsByStatus', 'byDepartmentAndType', 'assetsVsHeadcount', 'requestsTrend', 'repairByDepartment'] as const;
export type AssetsChartKey = (typeof ASSETS_CHART_KEYS)[number];

/**
 * Group labels on the dashboard. A holder with no department is the shared
 * "No department" group and an item with no kind the shared "No type" group
 * (EMPTY_GROUP_LABEL in insights-shared.definitions.ts). Two more groups
 * that are not a department at all, never dropped:
 *  - an item nobody holds (spare, or in repair / unclear with no open hand-out);
 *  - an item handed out to a typed name or an ID Apex cannot find (S3): its
 *    department cannot be read, so it is not guessed.
 */
export const ASSET_GROUP_LABEL = {
  unassigned: 'Unassigned',
  notLinked: 'Holder not in Apex',
  otherTypes: 'Other types',
} as const;

/** Chart 3 shows at most this many item kinds; the rest fold into "Other types" ("No type" is never folded). */
export const MAX_TYPE_SERIES = 6;

/** Words of chart 2. Every counted item has exactly one, so the slices add up to Total Assets. */
export const STATUS_SLICE_WORDS: Record<Exclude<ItemState, 'GONE'>, string> = {
  WITH_PERSON: 'Assigned',
  SPARE: 'Spare',
  IN_REPAIR: 'In repair',
  UNCLEAR: 'Needs review',
};

/**
 * Which items the dashboard counts (PROPOSED, new Night Blue rule).
 *  - Whole company (HR or admin, no top-bar department, no Department or
 *    Person filter): every item not returned to its vendor or scrapped.
 *  - Any narrower view (top-bar department, Department or Person filter, or
 *    a team or self scope): only items with an open hand-out to a linked
 *    person inside that view. Spare items and rent belong to no person, so
 *    Spare and Monthly Rent show "—" and the rent chart says "whole company
 *    only". In Repair counts the in-repair items those people still hold.
 * An item with two open hand-outs is placed with its earliest one (fromDate, then id).
 */
export const DASHBOARD_NUMBERS: NumberDefinition[] = [
  { id: 'totalAssets', label: 'Total Assets', info: 'Items not returned to the vendor or scrapped.', rule: 'Every registered item that has not been returned to its vendor or scrapped. In a narrower view: items handed out to people in it.' },
  { id: 'assigned', label: 'Assigned', info: 'Items handed out to one person right now.', rule: 'Items with one open hand-out, marked handed out or being returned. Items in repair are counted under In Repair (the old "With people" rule).' },
  { id: 'spare', label: 'Spare', info: 'Items marked available that nobody holds.', rule: 'Items marked AVAILABLE with no open hand-out (the old "Available" rule). Whole company only.' },
  { id: 'inRepair', label: 'In Repair', info: 'Items marked in repair, even if someone still holds them.', rule: 'Items marked IN_REPAIR. In a narrower view: those still handed out to people in it.' },
  { id: 'pendingRequests', label: 'Pending Requests', info: 'Asset requests still waiting for a decision.', rule: 'AssetRequest rows with status SUBMITTED whose requester is in the view (whole company: all of them).' },
  { id: 'monthlyRent', label: 'Monthly Rent', info: 'Rent recorded for the chosen month, paid or not.', rule: 'Sum of AssetRentalPayment.monthlyRent for the chosen month, paid or not (S5). Whole company only; no records = "—".' },
];

export const DASHBOARD_CHARTS: Array<{ id: AssetsChartKey; title: string; rule: string }> = [
  { id: 'rentByMonth', title: 'Rent by Month', rule: 'Rent recorded per month of the financial year (April to March) holding the chosen month (S6). Months ahead or with no records are gaps. Whole company only.' },
  { id: 'assetsByStatus', title: 'Assets by Status', rule: 'Counted items by state: Assigned, Spare, In repair, Needs review. The slices add up to Total Assets.' },
  { id: 'byDepartmentAndType', title: 'Assets by Department and Type', rule: "Counted items by the holder's department, stacked by item kind. Groups: each department, No department, Holder not in Apex, Unassigned; kinds include No type. The bars add up to Total Assets." },
  { id: 'assetsVsHeadcount', title: 'Assets vs Headcount by Department', rule: 'One dot per department (No department included): active people in the view against counted items they hold. Unassigned items and holders not in Apex are not departments and are not dots.' },
  { id: 'requestsTrend', title: 'Asset Requests Trend', rule: 'Asset requests raised per month (company time) of the financial year holding the chosen month, any status, requester in the view. Months ahead are gaps.' },
  { id: 'repairByDepartment', title: 'Assets in Repair by Department', rule: "In-repair items by the holder's department; items nobody holds are Unassigned." },
];

/** The "No department" Department-filter choice (a GET value, not an id). It only narrows. */
export const NO_DEPARTMENT_FILTER = 'none';

/**
 * "Needs attention" rules. The server decides every flag from these; the page
 * only draws what it is sent.
 *
 * Status: PROPOSED, awaiting owner approval. The thresholds are a first proposal.
 */
export const ASSETS_FLAG_RULES = {
  /** Assigned is flagged when more than this many counted items are still with people who have left. */
  heldByLeaversAbove: 0,
  /** In Repair is flagged when any counted item has been in repair more than this many days. */
  repairDaysAbove: 30,
  /** Pending Requests is flagged when any waiting request was raised more than this many days ago. */
  requestWaitingDaysAbove: 7,
  /** Monthly Rent (shown month) and Rent by Month (shown year) are flagged when a month before this one has more than this many rent records not marked paid. */
  unpaidPastRecordsAbove: 0,
  /** Assets by Status is flagged when more than this many items need review. */
  needsReviewAbove: 0,
  /** Assets in Repair by Department is flagged when any group has more than this many items in repair. */
  departmentRepairAbove: 3,
} as const;

export const ASSETS_FLAG_TEXT: Partial<Record<AssetsKpiKey | AssetsChartKey, string>> = {
  assigned: 'Items are still with people who have left.',
  inRepair: 'An item has been in repair more than 30 days.',
  pendingRequests: 'A request has waited more than 7 days.',
  monthlyRent: 'Rent for this past month is not all marked paid.',
  rentByMonth: 'A past month of this year has rent not marked paid.',
  assetsByStatus: 'Items need review: status and hand-out do not agree.',
  repairByDepartment: 'A group has more than 3 items in repair.',
};

export interface AssetsFlagInput {
  heldByLeavers: number;
  /** Days in repair of each counted in-repair item whose start is known. */
  repairDays: number[];
  /** Days each waiting request in the view has waited. */
  requestWaitDays: number[];
  /** Unpaid records of the shown month when it is before this month; null otherwise or when rent is not shown. */
  unpaidShownPastMonth: number | null;
  /** Unpaid records in months before this one within the shown year; null when rent is not shown. */
  unpaidPastInYear: number | null;
  needsReview: number;
  repairByGroup: number[];
}

/** Applies ASSETS_FLAG_RULES. A number that is not known is never flagged. */
export function assetsFlags(input: AssetsFlagInput): Record<AssetsKpiKey | AssetsChartKey, boolean> {
  const r = ASSETS_FLAG_RULES;
  return {
    totalAssets: false,
    assigned: input.heldByLeavers > r.heldByLeaversAbove,
    spare: false,
    inRepair: input.repairDays.some((d) => d > r.repairDaysAbove),
    pendingRequests: input.requestWaitDays.some((d) => d > r.requestWaitingDaysAbove),
    monthlyRent: input.unpaidShownPastMonth != null && input.unpaidShownPastMonth > r.unpaidPastRecordsAbove,
    rentByMonth: input.unpaidPastInYear != null && input.unpaidPastInYear > r.unpaidPastRecordsAbove,
    assetsByStatus: input.needsReview > r.needsReviewAbove,
    byDepartmentAndType: false,
    assetsVsHeadcount: false,
    requestsTrend: false,
    repairByDepartment: input.repairByGroup.some((n) => n > r.departmentRepairAbove),
  };
}

export const ASSETS_DASHBOARD_DEFINITIONS = {
  numbers: DASHBOARD_NUMBERS,
  charts: DASHBOARD_CHARTS,
  flagRules: ASSETS_FLAG_RULES,
  groups: ASSET_GROUP_LABEL,
  status: 'PROPOSED' as const,
};
