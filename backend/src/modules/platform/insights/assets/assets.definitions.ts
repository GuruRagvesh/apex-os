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
