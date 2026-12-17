/**
 * Puts back mobile recharges that an older asset import turned into ₹0.
 *
 * HR's Recharge Sheet repeats each phone every month. A month with no recharge
 * shows 0 with the LAST recharge's date, so the old import saved that 0 over
 * the real recharge (May ₹489 became ₹0). The import no longer does this; this
 * script repairs what is already stored.
 *
 * It reads the same workbook HR imported (Excel, CSV or JSON, read exactly as
 * the import reads it) and, for each real recharge in it (an amount above 0):
 *   - a stored recharge for that phone and month of ₹0 or empty gets the
 *     sheet's amount, date, due date and plan;
 *   - a phone whose current amount is ₹0 or empty gets its latest real one.
 * Nothing else is touched: a stored amount above 0 is never changed, and no
 * recharge or phone is added.
 *
 * Dry run by default; nothing is written without --apply.
 *
 *   npx ts-node --transpile-only scripts/repair-zero-recharges.ts "<path to the workbook>"
 *   npx ts-node --transpile-only scripts/repair-zero-recharges.ts "<path to the workbook>" --apply
 */
import { readFileSync } from 'fs';
import { basename } from 'path';
import { PrismaClient } from '@prisma/client';
import { AssetWorkbookService } from '../src/modules/operations/assets/asset-workbook.service';

const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');
const path = process.argv.slice(2).find((a) => !a.startsWith('--'));

const text = (v: unknown) => String(v ?? '').trim();
const money = (v: unknown) => { const n = Number(text(v).replace(/[₹,]/g, '')); return text(v) && Number.isFinite(n) ? n : null; };
const asDate = (v: unknown): Date | null => {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate()));
  const s = text(v);
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
  const d = new Date(`${s.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '—');

async function main() {
  if (!path) throw new Error('Give the path of the workbook HR imported.');
  const service: any = new AssetWorkbookService(prisma as any);
  const { parsed } = await service.read({ originalname: basename(path), buffer: readFileSync(path) });
  const rows = parsed.filter((s: any) => s.key === 'RECHARGE').flatMap((s: any) => s.rows);

  // The first real recharge per phone and month, as the import now keeps it.
  const real = new Map<string, { phone: string; month: Date; date: Date; amount: number; due: Date | null; plan: string | null }>();
  for (const row of rows) {
    const amount = money(row['Amount']);
    const date = asDate(row['Last Recharge Date']);
    const phone = text(row['Number']);
    if (!amount || !date || !phone) continue;
    const month = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
    const key = `${phone}|${month.toISOString()}`;
    if (!real.has(key)) real.set(key, { phone, month, date, amount, due: asDate(row['Due Date']), plan: text(row['Plan']) || null });
  }

  let fixes = 0;
  const latest = new Map<string, { date: Date; amount: number; plan: string | null; due: Date | null }>();
  for (const r of real.values()) {
    const l = latest.get(r.phone);
    if (!l || r.date > l.date) latest.set(r.phone, r);
    const sub = await prisma.assetMobileSubscription.findUnique({ where: { phoneNumber: r.phone }, select: { id: true } });
    if (!sub) continue;
    const stored = await prisma.assetMobileRecharge.findUnique({ where: { subscriptionId_billingMonth: { subscriptionId: sub.id, billingMonth: r.month } } });
    if (!stored || Number(stored.amount ?? 0) > 0) continue;
    fixes++;
    console.log(`${r.phone} ${r.month.toISOString().slice(0, 7)}: ₹${Number(stored.amount ?? 0)} → ₹${r.amount} (recharged ${ymd(r.date)})`);
    if (apply) await prisma.assetMobileRecharge.update({ where: { id: stored.id }, data: { amount: r.amount, rechargeDate: r.date, dueDate: r.due, plan: r.plan } });
  }
  for (const [phone, l] of latest) {
    const sub = await prisma.assetMobileSubscription.findUnique({ where: { phoneNumber: phone } });
    if (!sub || Number(sub.amount ?? 0) > 0) continue;
    if (sub.lastRechargeDate && sub.lastRechargeDate > l.date) continue;
    fixes++;
    console.log(`${phone} current amount: ₹${Number(sub.amount ?? 0)} → ₹${l.amount} (latest recharge ${ymd(l.date)})`);
    if (apply) await prisma.assetMobileSubscription.update({ where: { id: sub.id }, data: { amount: l.amount, plan: l.plan, lastRechargeDate: l.date, dueDate: l.due } });
  }
  console.log(fixes ? `${fixes} value${fixes === 1 ? '' : 's'} ${apply ? 'repaired' : 'to repair (dry run: add --apply to write)'}.` : 'Nothing to repair.');
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
