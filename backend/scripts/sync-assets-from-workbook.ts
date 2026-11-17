/**
 * Brings Inventory up to date with the asset workbook HR keeps
 * ("Master_Asset Managing Sheet"), using the workbook's own statuses.
 *
 * The Asset Master Sheet has one row per person per asset:
 *   Active             -> that person holds the asset now
 *   Not active         -> that person held it before (kept as history)
 *   Returned to vendor -> the asset has left the company
 * The Asset Allocation Sheet adds return dates and the condition (Good / Bad).
 *
 * For every asset in the workbook:
 *   - returned to vendor: open assignments are closed and the asset becomes
 *     RETURNED_TO_VENDOR (it no longer counts as stock);
 *   - nobody Active in either sheet: open assignments are closed and the asset
 *     is back in stock (AVAILABLE);
 *   - one person Active and Apex agrees: the asset is marked ALLOCATED;
 *   - the two sheets disagree, or Apex holds it for someone else: nothing is
 *     changed; the asset is listed for HR to check.
 * Return dates come from the Allocation Sheet (same asset and person), else the
 * Master's Date Of Return; a "Bad" condition is copied onto the return.
 * Assets on an open asset form are never touched. Every change gets an audit row.
 *
 * Dry run by default; nothing is written without --apply.
 *   npx ts-node --transpile-only scripts/sync-assets-from-workbook.ts "<workbook.xlsx>"
 *   npx ts-node --transpile-only scripts/sync-assets-from-workbook.ts "<workbook.xlsx>" --apply
 */

import { PrismaClient } from '@prisma/client';
import * as ExcelJS from 'exceljs';

const prisma = new PrismaClient();
const file = process.argv.slice(2).find((a) => !a.startsWith('--'));
const apply = process.argv.includes('--apply');
const SOURCE = 'Asset workbook sync';
const today = new Date().toISOString().slice(0, 10);

type Row = Record<string, string>;
const cell = (v: any): string => {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') return String(v.result ?? v.text ?? (v.richText ? v.richText.map((t: any) => t.text).join('') : ''));
  return String(v);
};
const name = (s: string | null | undefined) => String(s ?? '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
const word = (s: string | undefined) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const day = (s: string | undefined) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00.000Z`) : null);

function readSheet(wb: ExcelJS.Workbook, title: string): Row[] {
  const ws = wb.getWorksheet(title);
  if (!ws) throw new Error(`The workbook has no sheet called "${title}".`);
  const rows: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (r) => rows.push((r.values as any[]).slice(1).map(cell)));
  // The header is the first row with 3+ different values (merged banner rows repeat one text).
  const at = rows.findIndex((r) => new Set(r.filter(Boolean)).size >= 3);
  const header = rows[at].map((h) => h.trim());
  return rows.slice(at + 1).filter((r) => r.filter(Boolean).length >= 2)
    .map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()])));
}

async function main() {
  if (!file) throw new Error('Pass the workbook path.');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const master = readSheet(wb, 'Asset Master Sheet').filter((r) => /^[A-Z]+-?\d+$/i.test(r['Asset ID']));
  const sheet = readSheet(wb, 'Asset Allocation Sheet').filter((r) => r['Asset ID']);
  const code = (r: Row) => r['Asset ID'].toUpperCase();

  const assets = await prisma.companyAsset.findMany({
    include: { allocations: true, formItems: { where: { active: true }, select: { id: true } } },
  });
  const byCode = new Map(assets.map((a) => [a.assetCode.toUpperCase(), a]));

  const plan = { closeReturned: 0, closeVendor: 0, markAllocated: 0, badCondition: 0 };
  const forHr: string[] = [];
  const work: Array<(tx: any) => Promise<void>> = [];
  const audit = (tx: any, entityType: string, entityId: string, action: string, before: any, after: any) =>
    tx.assetAuditEvent.create({ data: { actorId: 'system', actorName: SOURCE, entityType, entityId, action, before, after, metadata: { workbook: file!.split(/[\\/]/).pop() } } });

  /** When this person handed this asset back, per the workbook. */
  const returnInfo = (assetCode: string, person: string) => {
    const s = sheet.find((r) => code(r) === assetCode && name(r['Employee Name']) === person && word(r['Returned?']) === 'returned');
    const m = master.find((r) => code(r) === assetCode && name(r['Current Employee']) === person);
    return { toDate: day(s?.['To Date']) ?? day(m?.['Date Of Return']), bad: word(s?.['Condition']) === 'bad' };
  };

  for (const assetCode of [...new Set(master.map(code))]) {
    const asset = byCode.get(assetCode);
    if (!asset) { forHr.push(`${assetCode}: in the workbook but not in Apex`); continue; }
    if (asset.formItems.length) { forHr.push(`${assetCode}: on an open asset form, left alone`); continue; }
    const rows = master.filter((r) => code(r) === assetCode);
    const vendor = rows.find((r) => word(r['Current Status']) === 'returned to vendor');
    const active = [...new Set(rows.filter((r) => word(r['Current Status']) === 'active').map((r) => name(r['Current Employee'])))];
    const sheetOpen = [...new Set(sheet.filter((r) => code(r) === assetCode && word(r['Returned?']) === 'not returned').map((r) => name(r['Employee Name'])))];
    const open = asset.allocations.filter((a) => !a.returned);

    const closeAll = (target: 'AVAILABLE' | 'RETURNED_TO_VENDOR') => {
      for (const a of open) {
        const info = returnInfo(assetCode, name(a.employeeName));
        const data = {
          returned: true, toDate: info.toDate ?? (target === 'RETURNED_TO_VENDOR' ? day(vendor?.['Date Of Return']) : null),
          workflowStatus: 'CLOSED', ...(info.bad && !a.conditionAtReturn && { conditionAtReturn: 'Bad' }),
          remarks: [a.remarks, `Closed from the asset workbook on ${today}${target === 'RETURNED_TO_VENDOR' ? ' (returned to vendor)' : ''}.`].filter(Boolean).join(' '),
        };
        work.push(async (tx) => {
          await tx.assetAllocation.update({ where: { id: a.id }, data });
          await audit(tx, 'ALLOCATION', a.id, 'RETURNED', { returned: false, toDate: a.toDate }, data);
        });
      }
      const vendorReturnDate = target === 'RETURNED_TO_VENDOR' ? day(vendor?.['Date Of Return']) ?? asset.vendorReturnDate : asset.vendorReturnDate;
      if (asset.status !== target || vendorReturnDate !== asset.vendorReturnDate) {
        work.push(async (tx) => {
          await tx.companyAsset.update({ where: { id: asset.id }, data: { status: target, vendorReturnDate } });
          await audit(tx, 'ASSET', asset.id, 'STATUS_SYNCED', { status: asset.status }, { status: target, vendorReturnDate });
        });
      }
    };

    if (vendor) {
      if (sheetOpen.length || active.length) { forHr.push(`${assetCode}: returned to vendor, but a sheet still shows a holder (${[...active, ...sheetOpen].join(', ')})`); continue; }
      plan.closeVendor += open.length;
      closeAll('RETURNED_TO_VENDOR');
    } else if (!active.length && !sheetOpen.length) {
      plan.closeReturned += open.length;
      closeAll('AVAILABLE');
    } else if (active.length === 1 && (!sheetOpen.length || sheetOpen.includes(active[0]))) {
      const apexHolders = open.map((a) => name(a.employeeName));
      if (apexHolders.length !== 1 || apexHolders[0] !== active[0]) { forHr.push(`${assetCode}: workbook says ${active[0]}, Apex says ${apexHolders.join(' + ') || 'nobody'}`); continue; }
      if (asset.status !== 'ALLOCATED') {
        plan.markAllocated += 1;
        work.push(async (tx) => {
          await tx.companyAsset.update({ where: { id: asset.id }, data: { status: 'ALLOCATED' } });
          await audit(tx, 'ASSET', asset.id, 'STATUS_SYNCED', { status: asset.status }, { status: 'ALLOCATED' });
        });
      }
    } else {
      forHr.push(`${assetCode}: Master says ${active.join(' + ') || 'nobody'}, Allocation sheet says ${sheetOpen.join(' + ') || 'nobody'}`);
    }
  }

  // "Bad" on returns that were already closed in Apex.
  for (const r of sheet.filter((x) => word(x['Condition']) === 'bad' && word(x['Returned?']) === 'returned')) {
    const asset = byCode.get(code(r));
    const hit = asset?.allocations.find((a) => a.returned && !a.conditionAtReturn && name(a.employeeName) === name(r['Employee Name']));
    if (!hit) continue;
    plan.badCondition += 1;
    work.push(async (tx) => {
      await tx.assetAllocation.update({ where: { id: hit.id }, data: { conditionAtReturn: 'Bad' } });
      await audit(tx, 'ALLOCATION', hit.id, 'CONDITION_SYNCED', { conditionAtReturn: null }, { conditionAtReturn: 'Bad' });
    });
  }

  console.log(apply ? 'SYNCING' : 'DRY RUN (add --apply to save)');
  console.log(`  close returned assignments:      ${plan.closeReturned}`);
  console.log(`  close returned-to-vendor ones:   ${plan.closeVendor}`);
  console.log(`  mark held assets ALLOCATED:      ${plan.markAllocated}`);
  console.log(`  copy "Bad" onto earlier returns: ${plan.badCondition}`);
  console.log(`For HR to check (${forHr.length}):\n  ${forHr.join('\n  ') || 'none'}`);
  if (!apply) return;
  await prisma.$transaction(async (tx) => { for (const step of work) await step(tx); }, { timeout: 120_000 });
  console.log(`Saved ${work.length} changes.`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
