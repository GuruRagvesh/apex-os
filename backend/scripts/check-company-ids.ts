/**
 * READ-ONLY check before the company-ID migration
 * (prisma/migrations/20261117120000_company_employee_ids) runs on a database.
 *
 * It runs the migration inside a transaction, compares before and after, prints
 * what WOULD change, and then rolls everything back. Nothing is kept.
 *
 *   DATABASE_URL=<staging url> npx ts-node --transpile-only scripts/check-company-ids.ts
 *
 * Reports:
 *   - people who would get their OWN ID (and their old ID);
 *   - list emails not found in this database (skipped);
 *   - IDs already held by someone else (skipped);
 *   - records whose old ID text would move to the new ID;
 *   - archived profiles that would be created, and those skipped because
 *     someone with the same name already exists (give them their ID by hand).
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { PrismaClient } from '@prisma/client';

class Rollback extends Error {}
const prisma = new PrismaClient();
const FILE = join(__dirname, '..', 'prisma', 'migrations', '20261117120000_company_employee_ids', 'migration.sql');

(async () => {
  const raw = readFileSync(FILE, 'utf8');
  const sql = raw.replace(/--[^\n]*\n/g, '\n');
  const listed = [...raw.matchAll(/\('([^']+@[^']+)', '(OWN\d{4})'/g)].map((m) => ({ email: m[1], id: m[2] }));
  const former = [...raw.matchAll(/\('former-own\d{4}', '([^']+)', '[^']+', '(OWN\d{4})'/g)].map((m) => ({ name: m[1], id: m[2] }));
  const target = (process.env.DATABASE_URL ?? '').replace(/\/\/[^@]*@/, '//***@');
  console.log(`Database: ${target}\nList: ${listed.length} people with accounts, ${former.length} former employees\n`);

  await prisma.$transaction(async (tx) => {
    const before = await tx.user.findMany({ select: { id: true, email: true, name: true, employeeId: true } });
    const byEmail = new Map(before.map((u) => [u.email.toLowerCase(), u]));
    const textRows = async (code: string) => (await Promise.all([
      tx.assetRequest.count({ where: { employeeId: code } }), tx.assetAllocation.count({ where: { employeeId: code } }), tx.assetMobileSubscription.count({ where: { employeeId: code } }),
    ])).reduce((a, b) => a + b, 0);

    const notFound = listed.filter((l) => !byEmail.has(l.email));
    const takenBy = listed.filter((l) => byEmail.has(l.email)).map((l) => ({ ...l, holder: before.find((u) => u.employeeId === l.id && u.email.toLowerCase() !== l.email) })).filter((x) => x.holder);
    const oldText: string[] = [];
    for (const l of listed) {
      const u = byEmail.get(l.email);
      if (u?.employeeId && u.employeeId !== l.id) { const n = await textRows(u.employeeId); if (n) oldText.push(`${u.name.trim()}: ${n} record(s) saved as ${u.employeeId} -> ${l.id}`); }
    }

    for (const s of sql.split(/;\s*\n/).map((x) => x.trim()).filter(Boolean)) await tx.$executeRawUnsafe(s);

    const after = await tx.user.findMany({ select: { id: true, email: true, name: true, employeeId: true } });
    const changed = after.filter((u) => { const b = before.find((x) => x.id === u.id); return b && b.employeeId !== u.employeeId; });
    const created = after.filter((u) => !before.some((b) => b.id === u.id));
    const formerSkipped = former.filter((f) => !created.some((c) => c.employeeId === f.id));

    console.log(`WOULD GET THEIR OWN ID (${changed.length}):`);
    for (const u of changed) console.log(`  ${u.name.trim()} <${u.email}>: ${before.find((b) => b.id === u.id)?.employeeId ?? 'none'} -> ${u.employeeId}`);
    console.log(`\nNOT FOUND BY EMAIL, skipped (${notFound.length}):${notFound.map((n) => `\n  ${n.id} ${n.email}`).join('') || ' none'}`);
    console.log(`\nID ALREADY HELD BY SOMEONE ELSE, skipped (${takenBy.length}):${takenBy.map((t) => `\n  ${t.id} wanted by ${t.email}, held by ${t.holder!.name.trim()} <${t.holder!.email}>`).join('') || ' none'}`);
    console.log(`\nOLD ID TEXT MOVED TO THE NEW ID (${oldText.length}):${oldText.map((t) => `\n  ${t}`).join('') || ' none'}`);
    console.log(`\nARCHIVED PROFILES CREATED (${created.length}):${created.map((c) => `\n  ${c.employeeId} ${c.name}`).join('') || ' none'}`);
    console.log(`\nFORMER EMPLOYEES NOT CREATED (${formerSkipped.length}) — already in Apex by ID or same name; give them their ID with Change Employee ID if needed:`);
    for (const f of formerSkipped) {
      const same = after.filter((u) => u.name.trim().replace(/\s+/g, ' ').toLowerCase() === f.name.toLowerCase());
      console.log(`  ${f.id} ${f.name}${same.length ? ` -> existing: ${same.map((s) => `${s.name.trim()} (${s.employeeId ?? 'no ID'})`).join(', ')}` : ''}`);
    }
    throw new Rollback();
  }, { timeout: 120_000 }).catch((e) => { if (!(e instanceof Rollback)) throw e; console.log('\nRolled back: nothing was changed.'); });
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
