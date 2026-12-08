/**
 * DRY RUN ONLY: how many asset assignments would get a reliable userId link.
 *
 * AssetAllocation.userId is empty on imported rows; the app still finds the
 * holder by employee id or name each time (matchAllocationUser). This script
 * runs that same matcher over every assignment and prints COUNTS ONLY: no ids,
 * names or emails. It never writes. There is no --apply flag; filling userId is
 * a separate, owner-approved step.
 *
 * Refuses to run when APP_ENV is production. The owner runs it on staging:
 *   cd backend && npx ts-node --transpile-only scripts/asset-allocation-user-backfill-dry-run.ts
 */

import { PrismaClient } from '@prisma/client';
import { planAllocationUserBackfill, type BackfillCount } from '../src/modules/operations/assets/asset-allocation-user-backfill';

if (process.env.APP_ENV === 'production') {
  console.error('Refusing to run: this dry run is for staging or local only.');
  process.exit(1);
}

const prisma = new PrismaClient();

async function main() {
  // One read-only transaction: the database itself refuses any write.
  const [users, allocations] = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return Promise.all([
      tx.user.findMany({ select: { id: true, employeeId: true, name: true, email: true } }),
      tx.assetAllocation.findMany({ select: { id: true, userId: true, employeeId: true, employeeName: true, returned: true } }),
    ]);
  });
  const plan = planAllocationUserBackfill(allocations, users);
  const row = (label: string, count: BackfillCount) =>
    console.log(`${label.padEnd(34)} ${String(count.all).padStart(6)} ${String(count.open).padStart(6)} ${String(count.returned).padStart(9)}`);

  console.log('DRY RUN: nothing is written.');
  console.log(`${'Assignments'.padEnd(34)} ${'all'.padStart(6)} ${'open'.padStart(6)} ${'returned'.padStart(9)}`);
  row('Total', plan.total);
  row('Already linked (userId set)', plan.alreadyLinked);
  row('Would link: employee id', plan.byId);
  row('Would link: one clear name', plan.byName);
  row('Would link: total', plan.wouldLink);
  row('Left: name fits several people', plan.ambiguousName);
  row('Left: no account matches', plan.noMatch);
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
