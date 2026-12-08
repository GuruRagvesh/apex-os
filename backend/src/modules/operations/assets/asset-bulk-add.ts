import { BadRequestException } from '@nestjs/common';
import { REGISTER_FIELD_LIMITS } from './asset-register-fields';

/**
 * Bulk add (Block 7 item 7): POST /asset-registry/bulk adds 1 to 50 identical
 * items, each with its own automatic Asset ID. These are the request rules;
 * AssetsService.createAssets writes the items in one transaction.
 */

export const BULK_ADD_MAX = 50;

/** "How many": a whole number from 1 to 50 (a number, or digits as text). */
export function readBulkCount(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\s*\d+\s*$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > BULK_ADD_MAX) throw new BadRequestException(`How many must be a whole number from 1 to ${BULK_ADD_MAX}.`);
  return n;
}

/**
 * Serial numbers for a batch: none (every item null), or a list with one entry
 * per item. Entries are trimmed; an empty one means that item has none. The
 * same serial twice in the list (any case) is refused.
 */
export function readSerialNumbers(raw: unknown, count: number): Array<string | null> {
  if (raw === undefined || raw === null) return Array.from({ length: count }, () => null);
  if (!Array.isArray(raw) || raw.length !== count) throw new BadRequestException(`Send one serial number per item (${count}), or none.`);
  const max = REGISTER_FIELD_LIMITS.serialNumber;
  const seen = new Set<string>();
  return raw.map((value) => {
    if (value !== null && typeof value !== 'string') throw new BadRequestException('Serial numbers must be text.');
    const serial = (value ?? '').trim();
    if (!serial) return null;
    if (serial.length > max) throw new BadRequestException(`A serial number can be at most ${max} characters.`);
    const key = serial.toUpperCase();
    if (seen.has(key)) throw new BadRequestException(`${serial} is in the list twice. Each item needs its own serial number.`);
    seen.add(key);
    return serial;
  });
}

/** "L-58", 3 → L-58, L-59, L-60 (at least two digits, as nextAssetCode gives them). */
export function consecutiveCodes(first: string, count: number): string[] {
  const match = /^([A-Za-z]{1,6})-(\d+)$/.exec(first);
  if (!match) throw new Error(`Not an automatic Asset ID: ${first}`);
  const start = Number(match[2]);
  return Array.from({ length: count }, (_, i) => `${match[1]}-${String(start + i).padStart(2, '0')}`);
}
