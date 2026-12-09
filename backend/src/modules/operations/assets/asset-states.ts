import { BadRequestException, ConflictException } from '@nestjs/common';

/**
 * Asset statuses for assets that have left the company. They stay in the
 * registry as a record, but they are not stock: they cannot be assigned,
 * picked on an asset form or linked to one. SOLD and LOST (Block 7 item 2)
 * are set only by Retire, with a reason.
 */
export const LEFT_COMPANY_STATUSES = ['RETURNED_TO_VENDOR', 'SCRAPPED', 'SOLD', 'LOST'] as const;

export const hasLeftCompany = (status: string | null | undefined) =>
  (LEFT_COMPANY_STATUSES as readonly string[]).includes(String(status ?? '').toUpperCase());

/**
 * An open assignment whose record is unclear (the workbook contradicts
 * itself). It stays as it is, shown in red with a reminder, until HR confirms
 * what really happened.
 */
export const CHECK_WITH_HR = 'CHECK_WITH_HR';

export const leftCompanyMessage = (assetCode: string) =>
  `${assetCode} is no longer with the company (returned to the vendor, scrapped, sold or lost).`;

/**
 * Every value company_assets.status may hold. The owner's decision (Block 7
 * item 2): the list is checked here, in code, never by a CHECK constraint.
 */
export const ASSET_STATUSES = ['AVAILABLE', 'ALLOCATED', 'RESERVED', 'RETURN_PENDING', 'IN_REPAIR', ...LEFT_COMPANY_STATUSES] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];

/** Statuses that come from an assignment or an open asset form, never typed by hand. */
export const HELD_STATUSES = ['ALLOCATED', 'RESERVED', 'RETURN_PENDING'] as const;
/** Statuses HR can type on an asset nobody holds (Edit, and a new asset). Unchanged from before SOLD and LOST. */
export const MANUAL_ASSET_STATUSES = ['AVAILABLE', 'IN_REPAIR', 'RETURNED_TO_VENDOR', 'SCRAPPED'] as const;
/** Why an asset leaves the active register when HR retires it. */
export const RETIRE_STATUSES = ['SCRAPPED', 'SOLD', 'LOST', 'RETURNED_TO_VENDOR'] as const;
export type RetireStatus = (typeof RETIRE_STATUSES)[number];
/** Final: nothing moves an asset out of these (a sold or lost item stays sold or lost). */
export const FINAL_STATUSES = ['SOLD', 'LOST'] as const;

const has = (list: readonly string[], value: string) => list.includes(value);

/** "RETURNED_TO_VENDOR" -> "returned to the vendor", for messages. */
export const statusWords = (status: string) =>
  ({ RETURNED_TO_VENDOR: 'returned to the vendor', SCRAPPED: 'scrapped', SOLD: 'sold', LOST: 'lost', IN_REPAIR: 'in repair', AVAILABLE: 'available' } as Record<string, string>)[status]
  ?? status.toLowerCase().replace(/_/g, ' ');

/**
 * The allowed status changes, in one place. Throws (400 for a value or route
 * that is not allowed, 409 when the asset's current state forbids it) or
 * returns the upper-case status to store.
 *
 *   create   a new asset: one of MANUAL_ASSET_STATUSES (AVAILABLE by default)
 *   edit     Edit's status field: MANUAL_ASSET_STATUSES, never from or to a held
 *            status (Assign, Return and asset forms set those), never out of
 *            SOLD or LOST, and never to SOLD or LOST (Retire, with a reason)
 *   retire   Retire: to one of RETIRE_STATUSES, only from AVAILABLE or IN_REPAIR
 *            (an item someone holds, or on an asset form, is returned first)
 */
export function checkStatusChange(from: string | null, rawTo: unknown, via: 'create' | 'edit' | 'retire', assetCode = 'This asset'): AssetStatus {
  const to = String(rawTo ?? '').trim().toUpperCase();
  if (!has(ASSET_STATUSES, to)) {
    throw new BadRequestException(via === 'retire' ? 'Choose why it leaves: scrapped, sold, lost or returned to the vendor.' : 'Choose a valid status.');
  }
  if (via === 'create') {
    if (!has(MANUAL_ASSET_STATUSES, to)) throw new BadRequestException('A new asset starts as available or in repair (or scrapped / returned to the vendor, for an old record).');
    return to as AssetStatus;
  }
  const now = String(from ?? '').toUpperCase();
  if (via === 'retire') {
    if (!has(RETIRE_STATUSES, to)) throw new BadRequestException('Choose why it leaves: scrapped, sold, lost or returned to the vendor.');
    if (hasLeftCompany(now)) throw new ConflictException(`${assetCode} has already left the company (${statusWords(now)}).`);
    if (now === 'ALLOCATED') throw new ConflictException(`${assetCode} is still given to someone. Return it first, then retire it.`);
    if (has(HELD_STATUSES, now)) throw new ConflictException(`${assetCode} is on an open asset form. Finish or cancel that form first, then retire it.`);
    return to as AssetStatus;
  }
  // edit
  if (to === now) return to as AssetStatus;
  if (has(FINAL_STATUSES, now)) throw new ConflictException(`${assetCode} was ${statusWords(now)}; its status can’t change.`);
  if (has(HELD_STATUSES, now) || has(HELD_STATUSES, to)) throw new BadRequestException('This status follows the asset’s assignment. Use Assign, Return or an asset form to change it.');
  if (has(FINAL_STATUSES, to)) throw new BadRequestException('Use Retire to mark an asset sold or lost: it needs a reason.');
  if (!has(MANUAL_ASSET_STATUSES, to)) throw new BadRequestException('Choose a valid status.');
  return to as AssetStatus;
}
