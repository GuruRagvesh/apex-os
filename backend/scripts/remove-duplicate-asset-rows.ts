/**
 * Removes the duplicate assignment rows the first workbook import created
 * (27 Oct 2026). A pair is the same asset, person and start date twice:
 *   - empty copy: one row has branch / condition / HOD from the Allocation
 *     sheet, the other has none of them (made from the Asset Master's
 *     "Current Employee" column). The empty copy goes.
 *   - same-day copy: the sheet listed the row twice, so the importer closed one
 *     "returned the day it was issued". That closed copy goes; the open row stays.
 * Never touched: rows flagged CHECK_WITH_HR, rows an asset form points at, and
 * any pair that doesn't fit one of the two shapes exactly.
 *
 * Every row of every pair is written to a backup JSON first, and each deletion
 * gets an audit row holding the deleted row.
 *
 * Dry run by default.
 *   npx ts-node --transpile-only scripts/remove-duplicate-asset-rows.ts --backup ../output/x.json [--apply]
 */
import { PrismaClient } from '@prisma/client';
import { writeFileSync } from 'fs';

const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');
const backupAt = process.argv.indexOf('--backup');
const backupPath = backupAt > 0 ? process.argv[backupAt + 1] : null;
const n = (s: string | null | undefined) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');
const empty = (r: any) => !r.branch && !r.hodManagerName && !r.conditionAtIssue;

async function main() {
  if (!backupPath) throw new Error('Pass --backup <file.json>.');
  const rows = await prisma.assetAllocation.findMany({ include: { asset: { select: { assetCode: true } } }, orderBy: { createdAt: 'asc' } });
  const onForms = new Set((await prisma.assetFormItem.findMany({ where: { allocationId: { not: null } }, select: { allocationId: true } })).map((i) => i.allocationId));
  const groups = new Map<string, any[]>();
  for (const r of rows) {
    const key = `${r.asset.assetCode}|${n(r.employeeName)}|${day(r.fromDate)}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const remove: Array<{ row: any; keep: any; kind: string }> = [];
  const skipped: string[] = [];
  const backup: any[] = [];
  for (const [key, pair] of groups) {
    if (pair.length < 2) continue;
    backup.push({ key, rows: pair });
    if (pair.length !== 2) { skipped.push(`${key}: ${pair.length} rows`); continue; }
    if (pair.some((r) => r.workflowStatus === 'CHECK_WITH_HR')) { skipped.push(`${key}: flagged for HR`); continue; }
    if (pair.some((r) => onForms.has(r.id))) { skipped.push(`${key}: on an asset form`); continue; }
    const [a, b] = pair;
    if (empty(a) !== empty(b)) {
      const copy = empty(a) ? a : b; const keep = copy === a ? b : a;
      remove.push({ row: copy, keep, kind: 'empty copy' });
    } else if (!empty(a) && !empty(b) && a.returned !== b.returned) {
      const copy = a.returned ? a : b; const keep = copy === a ? b : a;
      if (day(copy.toDate) !== day(copy.fromDate)) { skipped.push(`${key}: closed row is not same-day`); continue; }
      remove.push({ row: copy, keep, kind: 'same-day copy' });
    } else skipped.push(`${key}: shape not recognised`);
  }

  writeFileSync(backupPath, JSON.stringify({ takenAt: new Date().toISOString(), note: 'Every row of every duplicate pair, before cleanup.', pairs: backup }, null, 2));
  const count = (k: string) => remove.filter((x) => x.kind === k).length;
  console.log(`${apply ? 'DELETING' : 'DRY RUN (add --apply)'}: ${remove.length} rows (${count('empty copy')} empty copies, ${count('same-day copy')} same-day copies)`);
  console.log(`Backup of ${backup.length} pairs: ${backupPath}`);
  console.log(`Left alone (${skipped.length}): ${skipped.join('; ') || 'none'}`);
  if (!apply) return;
  await prisma.$transaction(async (tx) => {
    for (const { row, keep, kind } of remove) {
      const { asset, ...data } = row;
      await tx.assetAuditEvent.create({ data: {
        actorId: 'system', actorName: 'Asset data cleanup', entityType: 'ALLOCATION', entityId: row.id, action: 'DUPLICATE_REMOVED',
        before: JSON.parse(JSON.stringify(data)), after: null as any, metadata: { kind, keptRowId: keep.id, assetCode: asset.assetCode },
      } });
      await tx.assetAllocation.delete({ where: { id: row.id } });
    }
  }, { timeout: 120_000 });
  console.log('Deleted.');
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
