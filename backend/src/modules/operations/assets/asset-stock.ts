/**
 * How many of each kind of asset the company has, for HR: the summary on Inventory →
 * Asset Registry and the "free" count beside each item on an asset ticket.
 *
 * Types are counted by name, ignoring case, so "Laptop" and "LAPTOP" are one line.
 * Assets that have left the company (returned to the vendor, scrapped, sold, lost) are not counted.
 */
import { LEFT_COMPANY_STATUSES } from './asset-states';

export interface StockLine {
  /** Upper-case name: the key used to match ticket items and the Registry type filter. */
  key: string;
  label: string;
  total: number;
  available: number;
  inUse: number;
  inRepair: number;
}

const IN_USE = ['ALLOCATED', 'RESERVED', 'RETURN_PENDING'];
const GONE: readonly string[] = LEFT_COMPANY_STATUSES;

export const stockKey = (name: string | null | undefined) => String(name ?? '').trim().toUpperCase();

/** "HARD DRIVE" → "Hard drive"; a name typed in mixed case is kept as typed. */
const labelOf = (names: string[]) => {
  const typed = names.find((name) => name !== name.toUpperCase());
  if (typed) return typed.trim();
  const upper = names[0].trim();
  return upper.charAt(0) + upper.slice(1).toLowerCase();
};

/** Counts per type from (type name, status, count) rows, largest stock first. */
export function stockLines(rows: Array<{ typeName: string | null; status: string; count: number }>): StockLine[] {
  const byKey = new Map<string, StockLine & { names: string[] }>();
  for (const row of rows) {
    const key = stockKey(row.typeName);
    if (!key || GONE.includes(row.status)) continue;
    const line = byKey.get(key) ?? { key, label: '', names: [], total: 0, available: 0, inUse: 0, inRepair: 0 };
    if (row.typeName && !line.names.includes(row.typeName)) line.names.push(row.typeName);
    line.total += row.count;
    if (row.status === 'AVAILABLE') line.available += row.count;
    else if (IN_USE.includes(row.status)) line.inUse += row.count;
    else if (row.status === 'IN_REPAIR') line.inRepair += row.count;
    byKey.set(key, line);
  }
  return [...byKey.values()]
    .filter((line) => line.total > 0)
    .map(({ names, ...line }) => ({ ...line, label: labelOf(names) }))
    .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
}

/** Reads the counts from the database (pass the asset types when they are already loaded). */
export async function loadStock(prisma: any, knownTypes?: Array<{ id: string; name: string }>): Promise<StockLine[]> {
  const [types, groups] = await Promise.all([
    knownTypes ?? prisma.assetType.findMany({ select: { id: true, name: true } }),
    prisma.companyAsset.groupBy({ by: ['assetTypeId', 'status'], _count: { _all: true } }),
  ]);
  const nameOf = new Map<string, string>(types.map((type: any) => [type.id, type.name]));
  return stockLines(groups.map((group: any) => ({ typeName: group.assetTypeId ? nameOf.get(group.assetTypeId) ?? null : null, status: group.status, count: group._count._all })));
}
