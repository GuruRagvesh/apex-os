/**
 * Links imported asset assignments to the Apex account of the person who holds
 * them, so Inventory, profiles and the History rule stop guessing from names.
 *
 * The asset workbook only carried a name ("Asha Rani Testname"). This
 * script stores the account's id in AssetAllocation.employeeId when the name
 * is a SURE match:
 *   - the same full name (display or legal name; text in brackets ignored), or
 *   - the same first and last name ("Asha Rani Testname" = "Asha Testname").
 * When one person has two accounts, the ADMIN / SUPER_ADMIN one wins; a
 * manager login never takes the link. Anything still ambiguous is skipped.
 *
 * Near matches ("Suresh Demopal" vs "Suresh Demophal") are only listed. HR
 * confirms them and they are linked with --link "Sheet name=email".
 *
 * Dry run by default; nothing is written without --apply. Rows that already
 * have an employeeId are never touched.
 *
 *   npx ts-node --transpile-only scripts/link-asset-holders.ts
 *   npx ts-node --transpile-only scripts/link-asset-holders.ts --apply
 *   npx ts-node --transpile-only scripts/link-asset-holders.ts --apply --link "Suresh Demopal=suresh@integration.invalid"
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');
const confirmed = new Map<string, string>(); // normalised sheet name → email
process.argv.forEach((arg, i) => {
  if (arg !== '--link') return;
  const [name, email] = String(process.argv[i + 1] ?? '').split('=');
  if (!name || !email) throw new Error('--link needs "Sheet name=email".');
  confirmed.set(norm(name), email.trim().toLowerCase());
});

function norm(value: string | null | undefined) {
  return String(value ?? '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
}
const tokens = (value: string | null | undefined) => norm(value).split(' ').filter(Boolean);
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

type Person = { id: string; name: string; legalName: string | null; email: string; role: { name: string } | null };

function sureMatches(sheetName: string, people: Person[]): Person[] {
  const key = norm(sheetName);
  const sheet = tokens(sheetName);
  const names = (p: Person) => [p.name, p.legalName].filter(Boolean) as string[];
  const exact = people.filter((p) => names(p).some((n) => norm(n) === key));
  if (exact.length) return exact;
  if (sheet.length < 2) return [];
  return people.filter((p) => names(p).some((n) => {
    const t = tokens(n);
    return t.length >= 2 && t[0] === sheet[0] && t[t.length - 1] === sheet[sheet.length - 1];
  }));
}

/** One account, or null when the name stays ambiguous. Admin login beats a manager login. */
function pick(candidates: Person[]): Person | null {
  if (candidates.length === 1) return candidates[0];
  const admins = candidates.filter((p) => ADMIN_ROLES.includes(p.role?.name ?? ''));
  return admins.length === 1 ? admins[0] : null;
}

async function main() {
  const people: Person[] = await prisma.user.findMany({ select: { id: true, name: true, legalName: true, email: true, role: { select: { name: true } } } });
  const rows = await prisma.assetAllocation.findMany({ where: { employeeId: null }, select: { id: true, employeeName: true } });
  const byName = new Map<string, { sheet: string; ids: string[] }>();
  for (const row of rows) {
    const key = norm(row.employeeName);
    if (!byName.has(key)) byName.set(key, { sheet: row.employeeName, ids: [] });
    byName.get(key)!.ids.push(row.id);
  }

  const plan: Array<{ sheet: string; person: Person; ids: string[]; why: string }> = [];
  const left: string[] = [];
  for (const [key, { sheet, ids }] of byName) {
    const email = confirmed.get(key);
    if (email) {
      const person = people.find((p) => p.email.toLowerCase() === email);
      if (!person) throw new Error(`No Apex account has the email ${email} (for "${sheet}").`);
      plan.push({ sheet, person, ids, why: 'confirmed by hand' });
      continue;
    }
    const candidates = sureMatches(sheet, people);
    const person = pick(candidates);
    if (person) plan.push({ sheet, person, ids, why: candidates.length > 1 ? 'admin account of two' : 'same name' });
    else left.push(`${sheet} (${ids.length})${candidates.length > 1 ? ' — more than one account' : ''}`);
  }

  console.log(`${apply ? 'LINKING' : 'DRY RUN (add --apply to save)'}: ${plan.length} names, ${plan.reduce((s, p) => s + p.ids.length, 0)} assignments`);
  for (const p of plan) console.log(`  ${p.sheet} → ${p.person.name} <${p.person.email}> [${p.person.role?.name}] · ${p.ids.length} · ${p.why}`);
  console.log(`Not linked (${left.length}): ${left.join('; ') || 'none'}`);

  if (!apply) return;
  await prisma.$transaction(async (tx) => {
    for (const p of plan) {
      await tx.assetAllocation.updateMany({ where: { id: { in: p.ids }, employeeId: null }, data: { employeeId: p.person.id } });
      await tx.assetAuditEvent.createMany({
        data: p.ids.map((id) => ({
          actorId: 'system', actorName: 'Asset holder link', entityType: 'ALLOCATION', entityId: id, action: 'HOLDER_LINKED',
          before: { employeeId: null, employeeName: p.sheet }, after: { employeeId: p.person.id, employeeName: p.person.name }, metadata: { why: p.why },
        })),
      });
    }
  });
  console.log('Saved.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
