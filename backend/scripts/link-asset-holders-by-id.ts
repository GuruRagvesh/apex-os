/**
 * ID-only holder linking: fills AssetAllocation.userId for open assignments
 * whose employee code fits exactly one account. Never links by name.
 *
 * Staging only. Refuses to run when APP_ENV is production. Prints counts and a
 * run id only: no names, emails or employee codes.
 *
 *   cd backend
 *   npx ts-node --transpile-only scripts/link-asset-holders-by-id.ts                 # dry run (default)
 *   npx ts-node --transpile-only scripts/link-asset-holders-by-id.ts --apply         # link, one transaction
 *   npx ts-node --transpile-only scripts/link-asset-holders-by-id.ts --undo          # undo the latest run
 *   npx ts-node --transpile-only scripts/link-asset-holders-by-id.ts --undo <runId>  # undo that run
 *
 * How undo works: --apply writes one asset audit event per linked assignment
 * (action HOLDER_ID_LINKED, metadata.runId), in the same transaction as the
 * links. That is the saved list of allocation ids; it lives in the database,
 * so it survives a redeploy (the Render Shell disk does not). --undo clears
 * userId again only where it still holds the account that run set, and writes
 * a HOLDER_ID_UNLINKED event for each. Running --apply or --undo twice changes
 * nothing the second time.
 *
 * The dry-run buckets equal docs/hr-management/holder-link-dry-run.sql.
 */

import { randomUUID } from 'crypto';
import { PrismaClient, Prisma } from '@prisma/client';
import { preventDestructiveOperation } from '../src/common/safety/destructive-operation-guard';
import { planHolderIdLinks, type HolderIdLinkCounts } from '../src/modules/operations/assets/asset-holder-id-link';

const LINKED = 'HOLDER_ID_LINKED';
const UNLINKED = 'HOLDER_ID_UNLINKED';
const ACTOR = { actorId: 'system', actorName: 'Asset holder link (ID only)' };

if (process.env.APP_ENV === 'production') {
  console.error('Refusing to run: this script is for staging or local only.');
  process.exit(1);
}

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const undoAt = args.indexOf('--undo');
const undo = undoAt >= 0;
const undoRunId = undo && args[undoAt + 1] && !args[undoAt + 1].startsWith('--') ? args[undoAt + 1] : null;
const known = new Set(['--apply', '--undo', ...(undoRunId ? [undoRunId] : [])]);
const unknown = args.filter((a) => !known.has(a));
if (unknown.length || (apply && undo)) {
  console.error('Usage: [--apply] | [--undo [runId]]   (no flag = dry run)');
  process.exit(2);
}

const prisma = new PrismaClient();
const TX = { timeout: 60_000, maxWait: 10_000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable };

async function readPlan(tx: Prisma.TransactionClient) {
  const [people, allocations] = await Promise.all([
    tx.user.findMany({ select: { id: true, employeeId: true, name: true, isSystemAccount: true } }),
    tx.assetAllocation.findMany({
      where: { returned: false },
      select: { id: true, employeeId: true, employeeName: true, returned: true, userId: true },
    }),
  ]);
  return planHolderIdLinks(allocations, people);
}

function printCounts(c: HolderIdLinkCounts) {
  const row = (label: string, n: number) => console.log(`  ${label.padEnd(36)} ${String(n).padStart(6)}`);
  row('Open assignments', c.openAllocations);
  row('Already linked', c.alreadyLinked);
  row('Open, not linked', c.openUnlinked);
  row('1  Link by employee ID (this script)', c.byEmployeeId);
  row('2  Exact name only (not linked)', c.byExactName);
  row('3  Name fits several (not linked)', c.nameFitsSeveral);
  row('4  No match (not linked)', c.noMatch);
  row('   ID fits several people (skipped)', c.idFitsSeveral);
}

async function dryRun() {
  const plan = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return readPlan(tx);
  });
  console.log('DRY RUN: nothing is written. Add --apply to link the employee-ID matches.');
  printCounts(plan.counts);
}

async function applyLinks() {
  preventDestructiveOperation('link-asset-holders-by-id --apply');
  const runId = randomUUID();
  const result = await prisma.$transaction(async (tx) => {
    const plan = await readPlan(tx);
    for (const link of plan.links) {
      // Guarded: only an assignment still open and still unlinked is changed.
      const { count } = await tx.assetAllocation.updateMany({
        where: { id: link.allocationId, userId: null, returned: false },
        data: { userId: link.userId },
      });
      if (count !== 1) throw new Error('An assignment changed during the run; nothing was saved. Run again.');
    }
    if (plan.links.length) {
      await tx.assetAuditEvent.createMany({
        data: plan.links.map((link) => ({
          ...ACTOR, entityType: 'ALLOCATION', entityId: link.allocationId, action: LINKED,
          before: { userId: null }, after: { userId: link.userId },
          metadata: { runId, method: 'employee_id' },
        })),
      });
    }
    return plan;
  }, TX);
  console.log(`APPLIED in one transaction. Linked ${result.links.length} assignment(s).`);
  printCounts(result.counts);
  console.log(result.links.length ? `Run id: ${runId}   (undo: --undo ${runId})` : 'Nothing to link; no run was recorded.');
}

async function undoLinks() {
  preventDestructiveOperation('link-asset-holders-by-id --undo');
  const latest = undoRunId ? null : await prisma.assetAuditEvent.findFirst({
    where: { action: LINKED, entityType: 'ALLOCATION' },
    orderBy: { createdAt: 'desc' },
    select: { metadata: true },
  });
  const id = undoRunId ?? (latest?.metadata as { runId?: string } | null)?.runId;
  if (!id) {
    console.log('No ID-link run found; nothing to undo.');
    return;
  }

  const outcome = await prisma.$transaction(async (tx) => {
    const events = await tx.assetAuditEvent.findMany({
      where: { action: LINKED, entityType: 'ALLOCATION', metadata: { path: ['runId'], equals: id } },
      select: { entityId: true, after: true },
    });
    const undone: Array<{ allocationId: string; userId: string }> = [];
    for (const e of events) {
      const userId = (e.after as { userId?: string } | null)?.userId;
      if (!userId) continue;
      // Only where the link this run made is still in place.
      const { count } = await tx.assetAllocation.updateMany({
        where: { id: e.entityId, userId },
        data: { userId: null },
      });
      if (count === 1) undone.push({ allocationId: e.entityId, userId });
    }
    if (undone.length) {
      await tx.assetAuditEvent.createMany({
        data: undone.map((u) => ({
          ...ACTOR, entityType: 'ALLOCATION', entityId: u.allocationId, action: UNLINKED,
          before: { userId: u.userId }, after: { userId: null },
          metadata: { runId: id, method: 'undo' },
        })),
      });
    }
    return { inRun: events.length, unlinked: undone.length };
  }, TX);

  console.log(`UNDO of run ${id}: ${outcome.inRun} linked by that run, ${outcome.unlinked} unlinked now, ` +
    `${outcome.inRun - outcome.unlinked} left alone (already undone or changed since).`);
}

(apply ? applyLinks() : undo ? undoLinks() : dryRun())
  .catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
