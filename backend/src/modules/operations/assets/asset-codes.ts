import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/**
 * Automatic Asset IDs. Each asset type has a prefix (LAPTOP → L, MONITOR → S,
 * DESKTOP → CPU); a new asset gets <prefix>-<highest number used + 1>, with at
 * least two digits (L-58, M-47, KB-07). Numbers are never reused, so an old
 * sticker can't end up naming two assets.
 */

type Client = Prisma.TransactionClient | { companyAsset: Prisma.TransactionClient['companyAsset']; assetType: Prisma.TransactionClient['assetType'] };

const PREFIX = /^[A-Z]{1,6}$/;

/** "l" → "L"; rejects anything that isn't 1–6 letters. */
export function cleanPrefix(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const prefix = String(raw).trim().toUpperCase().replace(/-+$/, '');
  if (!PREFIX.test(prefix)) throw new BadRequestException('The Asset ID prefix must be 1 to 6 letters, like L or CPU.');
  return prefix;
}

/** The prefix of an Asset ID such as "L-36", or null if it doesn't follow <letters>-<number>. */
export function prefixOf(assetCode: string): string | null {
  const match = /^([A-Za-z]{1,6})-\d+$/.exec(assetCode.trim());
  return match ? match[1].toUpperCase() : null;
}

/** The next free Asset ID for a prefix. */
export async function nextAssetCode(client: Client, prefix: string): Promise<string> {
  const rows = await client.companyAsset.findMany({ where: { assetCode: { startsWith: `${prefix}-`, mode: 'insensitive' } }, select: { assetCode: true } });
  const pattern = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  const highest = rows.reduce((max, row) => {
    const match = pattern.exec(row.assetCode.trim());
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `${prefix}-${String(highest + 1).padStart(2, '0')}`;
}

/** Prefix for an asset type, by id or by (case-insensitive) name. */
export async function typePrefix(client: Client, type: { id?: string | null; name?: string | null }): Promise<string | null> {
  if (!type.id && !type.name) return null;
  const row = type.id
    ? await client.assetType.findUnique({ where: { id: type.id }, select: { codePrefix: true } })
    : await client.assetType.findFirst({ where: { name: { equals: type.name as string, mode: 'insensitive' }, codePrefix: { not: null } }, select: { codePrefix: true } });
  return row?.codePrefix ?? null;
}
