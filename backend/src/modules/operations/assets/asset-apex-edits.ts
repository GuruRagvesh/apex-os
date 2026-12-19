import { checkItem, type CheckItem, type CheckRow, type CheckSheet } from './asset-checks';
import { asDate, money } from './asset-sheet-values';

/**
 * Asset details HR corrected in Apex (Edit) win over the workbook.
 *
 * Each Edit is saved as an UPDATED history entry with the asset before and after.
 * A re-import keeps HR's latest value for every detail HR changed, and when the
 * sheet still says something else, it adds a "To check" item so HR can fix the
 * sheet too. Details HR never touched still come from the sheet.
 */

export const DETAILS = [
  { field: 'assetTypeId', column: 'Asset Type', kind: 'type' },
  { field: 'brandModel', column: 'Brand/Model', kind: 'text' },
  { field: 'specification', column: 'Specification', kind: 'text' },
  { field: 'modelNumber', column: 'Model Number', kind: 'text' },
  { field: 'ownership', column: 'Owned/Rent', kind: 'ownership' },
  { field: 'vendorName', column: 'Vendor Name', kind: 'text' },
  { field: 'acquisitionDate', column: 'Purchase/Issue Date', kind: 'date' },
  { field: 'purchaseCost', column: 'Purchase Cost', kind: 'money' },
  { field: 'monthlyRent', column: 'Monthly Rent', kind: 'money' },
] as const;
type Detail = (typeof DETAILS)[number];

/** HR's latest value for each detail it edited: the stored value, and how it reads on screen. */
export interface ApexEdit { value: unknown; shown: string }
/** Asset code (upper case) → field → HR's edit. */
export type ApexEdits = Map<string, Map<string, ApexEdit>>;

const text = (v: unknown) => String(v ?? '').trim();
const key = (code: unknown) => text(code).toUpperCase();
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Owned or Rented, as the import reads it (a rent amount means Rented). */
export function sheetOwnership(row: CheckRow): 'OWNED' | 'RENTED' {
  const v = text(row['Owned/Rent']).toUpperCase();
  if (v === 'OWNED') return 'OWNED';
  if (v === 'RENT' || v === 'RENTED') return 'RENTED';
  return money(row['Monthly Rent']) !== null ? 'RENTED' : 'OWNED';
}

function shown(d: Detail, value: unknown, typeNames: Map<string, string>): string {
  if (value === null || value === undefined || value === '') return '';
  switch (d.kind) {
    case 'type': return typeNames.get(String(value)) ?? String(value);
    case 'ownership': return String(value).toUpperCase() === 'RENTED' ? 'Rented' : 'Owned';
    case 'date': {
      const day = new Date(String(value));
      return Number.isNaN(day.getTime()) ? String(value) : day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    }
    case 'money': return Number(value).toLocaleString('en-IN');
    default: return text(value);
  }
}

/** The details HR edited in Apex for the workbook's assets. */
export async function loadApexEdits(db: any, codes: unknown[]): Promise<ApexEdits> {
  const edits: ApexEdits = new Map();
  const wanted = [...new Set(codes.map(text).filter(Boolean))];
  if (!wanted.length) return edits;
  const assets = await db.companyAsset.findMany({ where: { assetCode: { in: wanted, mode: 'insensitive' } }, select: { id: true, assetCode: true } });
  if (!assets.length) return edits;
  const codeOf = new Map<string, string>(assets.map((a: any) => [a.id, key(a.assetCode)]));
  const events = await db.assetAuditEvent.findMany({
    where: { entityType: 'ASSET', action: 'UPDATED', entityId: { in: [...codeOf.keys()] }, actorId: { not: 'system' } },
    orderBy: { createdAt: 'asc' }, select: { entityId: true, before: true, after: true },
  });
  if (!events.length) return edits;
  const types = await db.assetType.findMany({ select: { id: true, name: true } });
  const typeNames = new Map<string, string>(types.map((t: any) => [t.id, t.name]));
  for (const e of events) {
    const before = (e.before ?? {}) as Record<string, unknown>;
    const after = (e.after ?? {}) as Record<string, unknown>;
    const code = codeOf.get(e.entityId)!;
    for (const d of DETAILS) {
      if (!(d.field in after) || same(before[d.field], after[d.field])) continue;
      if (!edits.has(code)) edits.set(code, new Map());
      edits.get(code)!.set(d.field, { value: after[d.field], shown: shown(d, after[d.field], typeNames) });
    }
  }
  return edits;
}

/** HR's values as they go back into the database (dates as dates). */
export function keptValues(edited: Map<string, ApexEdit> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!edited) return out;
  for (const d of DETAILS) {
    const e = edited.get(d.field);
    if (!e) continue;
    out[d.field] = d.kind === 'date' && e.value ? new Date(String(e.value)) : e.value ?? null;
  }
  return out;
}

/** What the sheet row says for a detail, read the same way the import reads it. */
function sheetShown(d: Detail, row: CheckRow): string {
  switch (d.kind) {
    case 'type': return text(row['Asset Type']);
    case 'ownership': return shown(d, sheetOwnership(row), new Map());
    case 'date': { const v = asDate(row[d.column]); return v ? shown(d, v.toISOString(), new Map()) : ''; }
    case 'money': { const v = money(row[d.column]); return v === null ? '' : shown(d, v, new Map()); }
    default: return text(row[d.column]);
  }
}

/** One "To check" item per detail where the sheet disagrees with HR's edit (the asset's last row in the sheet). */
export function apexEditChecks(sheets: CheckSheet[], edits: ApexEdits): CheckItem[] {
  if (!edits.size) return [];
  const last = new Map<string, { sheet: CheckSheet; row: CheckRow }>();
  for (const sheet of sheets.filter(s => s.key === 'MASTER' || s.key === 'LAPTOPS')) for (const row of sheet.rows) {
    const code = key(row['Asset ID']);
    if (edits.has(code)) last.set(code, { sheet, row });
  }
  const out: CheckItem[] = [];
  for (const [code, { sheet, row }] of last) for (const d of DETAILS) {
    const e = edits.get(code)!.get(d.field);
    if (!e) continue;
    // The Asset Type column is optional on some sheets: no column, nothing to compare.
    if (d.kind === 'type' && !text(row['Asset Type'])) continue;
    const inSheet = sheetShown(d, row);
    if (inSheet.toUpperCase() === e.shown.toUpperCase()) continue;
    const apex = e.shown ? `"${e.shown}"` : 'empty';
    const says = inSheet ? `the sheet says "${inSheet}"` : 'the sheet leaves it empty';
    out.push(checkItem('APEX', sheet, row, `${d.column}: HR changed it in Apex to ${apex}, but ${says}. Apex kept ${apex}; change the sheet to match.`));
  }
  return out;
}
