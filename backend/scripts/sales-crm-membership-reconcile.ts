/**
 * Sales CRM membership reconciliation. Loopback databases, or one named non-production remote host (see below).
 *
 * DRY RUN IS THE DEFAULT. Nothing is written unless --apply is passed.
 *
 *   npx ts-node --transpile-only scripts/sales-crm-membership-reconcile.ts             # plan only
 *   npx ts-node --transpile-only scripts/sales-crm-membership-reconcile.ts --apply     # write
 *   ... --actor-email=<admin email>                                               # who the audit rows name (default: APPROVED_CRM_ADMINISTRATOR_EMAIL)
 *
 * Safety:
 * - A non-loopback DATABASE_URL (dry run included) is refused unless SALES_CRM_RECONCILE_REMOTE_WRITE_APPROVAL=approved-write:<that
 *   exact host> is set (e.g. staging, from the Render shell). The production database is refused whatever the variable says.
 * - Accepts and prints no passwords, tokens or connection details. Unknown flags (including anything credential-shaped) are refused.
 * - Writes ONLY through SalesCrmMembershipService (upsert for the approved people, remove for everyone else who is ACTIVE), the
 *   same audited, idempotent path the API uses. It never writes membership rows directly, never edits a user's global role,
 *   department, name, password or active state, never creates a user, and never sends an invitation or email.
 * - The plan is the shared planner in sales-crm-membership-dry-run.ts (one target list, one function). The apply refuses to start
 *   on any blocker: an ambiguous identity, a missing or role-mismatched required administrator, a missing department, an actor who
 *   is not an approved ACTIVE administrator member, or a result with no active administrator.
 * - Additions and updates run first, then removals, so the last active administrator is never removed (the service also refuses).
 * - One reason per kind of change. A re-run finds everyone already exact, writes nothing and adds no audit rows.
 * - The service commits one person per transaction, so the batch is not atomic. On a failure the run stops and prints a precise
 *   partial-result report (applied, failed, not attempted). Re-running after fixing the cause is safe.
 * - The service is built from its real dependencies (PrismaService, TVAService over ConfigService). No Nest app, scheduler,
 *   email, realtime or background job is started, and nothing is stubbed with null.
 */
import { ConfigService } from '@nestjs/config';
import { TVAService } from '../src/common/services/tva.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SalesCrmMembershipService } from '../src/modules/business/sales-crm/access/sales-crm-membership.service';
import { ALIGNMENT_REASON, APPROVED_EMAILS, DryRunInput, RECONCILIATION_REASON, RECONCILIATION_REMOVAL_REASON, analyse, APPROVED_CRM_ADMINISTRATOR_EMAIL, assertReconcileTarget, hostOf, isLoopback, loadSnapshot } from './sales-crm-membership-dry-run';

const DEFAULT_ACTOR_EMAIL = APPROVED_CRM_ADMINISTRATOR_EMAIL;
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

export interface ReconcileOptions { apply: boolean; actorEmail: string }
type Members = Pick<SalesCrmMembershipService, 'upsert' | 'remove'>;

export interface ReconcileReport {
  mode: 'DRY_RUN' | 'APPLY';
  counts: { planned: number; changed: number; removalsPlanned: number; removed: number; skipped: number; failed: number; notAttempted: number; deferred: number; unresolved: number; finalExpectedActiveMembers: number };
  applied: Array<{ crmName: string; userId: string; changed: boolean }>;
  removedMembers: Array<{ email: string | null; userId: string; changed: boolean }>;
  failed: { target: string; message: string } | null;
  notAttempted: string[];
  deferred: string[];
  unresolved: string[];
  removalsPlanned: Array<{ email: string | null; globalRole: string | null; originalReason: string | null }>;
  blockers: string[];
}

export function parseArgs(argv: string[]): ReconcileOptions {
  let apply = false;
  let actorEmail = DEFAULT_ACTOR_EMAIL;
  for (const arg of argv) {
    if (arg === '--apply') apply = true;
    else if (arg === '--json') continue;
    else if (arg.startsWith('--actor-email=')) actorEmail = arg.slice('--actor-email='.length).trim().toLowerCase();
    else throw new Error(`Unknown or refused option: ${/pass|secret|token|key|remote|prod/i.test(arg) ? '(refused option)' : arg}`);
  }
  return { apply, actorEmail };
}

/** Loopback only. Nothing in the environment can widen this. */
export function assertLoopbackDatabase(databaseUrl: string): string {
  const host = hostOf(databaseUrl);
  if (!host) throw new Error('DATABASE_URL is missing or unreadable; refusing.');
  if (!isLoopback(host)) throw new Error('DATABASE_URL is not a loopback database; this script is local-only and refuses it.');
  return host;
}

/** The real dependency graph the membership service needs: a clock and the database. */
export function composeMembershipService(prisma: PrismaService): SalesCrmMembershipService {
  return new SalesCrmMembershipService(prisma, new TVAService(new ConfigService()));
}

/** Plan-level blockers (shared planner) plus the actor checks. Empty means it is safe to apply. */
export function preflight(snapshot: DryRunInput, actorEmail: string) {
  const plan = analyse(snapshot, '', true);
  const blockers = [...plan.blockers];
  const actors = snapshot.users.filter((u) => u.email.toLowerCase() === actorEmail);
  const actor = actors.length === 1 ? actors[0] : null;
  if (!actor) blockers.push(`actor ${actorEmail} did not resolve to exactly one account`);
  else {
    if (!actor.isActive || actor.isSystemAccount || !ADMIN_ROLES.includes(actor.role ?? '')) blockers.push('actor must be an active ADMIN or SUPER_ADMIN account');
    if (!APPROVED_EMAILS.has(actorEmail)) blockers.push('actor must be on the approved list (the run would remove them otherwise)');
    if (!snapshot.existingMembers.some((m) => m.userId === actor.id && m.state === 'ACTIVE')) blockers.push('actor must already be an ACTIVE Sales CRM member');
  }
  return { plan, actor, blockers };
}

export async function reconcile(load: () => Promise<DryRunInput>, members: Members, options: ReconcileOptions): Promise<ReconcileReport> {
  const snapshot = await load();
  const { plan, actor, blockers } = preflight(snapshot, options.actorEmail);
  const adds = plan.rows.filter((r) => r.willChange);
  const removals = plan.nonApprovedActiveMembershipsToRemove;
  const out: ReconcileReport = {
    mode: options.apply ? 'APPLY' : 'DRY_RUN',
    counts: {
      planned: adds.length, changed: 0, removalsPlanned: removals.length, removed: 0, skipped: plan.totals.alreadyCurrent, failed: 0, notAttempted: 0,
      deferred: plan.totals.deferred, unresolved: plan.totals.unresolved, finalExpectedActiveMembers: plan.finalExpectedActiveMembers,
    },
    applied: [], removedMembers: [], failed: null, notAttempted: [],
    deferred: plan.globallyInactiveDeferred, unresolved: plan.pendingOnboarding,
    removalsPlanned: removals.map((r) => ({ email: r.email, globalRole: r.globalRole, originalReason: r.originalReason })),
    blockers,
  };
  if (!options.apply) return out;
  const steps = [...adds.map((r) => ({ kind: 'upsert' as const, label: r.crmName, row: r })), ...removals.map((r) => ({ kind: 'remove' as const, label: r.email ?? r.userId, removal: r }))];
  if (blockers.length) { out.notAttempted = steps.map((s) => s.label); out.counts.notAttempted = steps.length; return out; } // refuse before any write

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    try {
      if (step.kind === 'upsert') {
        const { desired, account } = step.row;
        // Explicit nulls clear stale overrides; the plan already compared the exact desired state.
        const result = await members.upsert(actor!.id, account!.id, { reason: step.row.existingMembership?.state === 'ACTIVE' ? ALIGNMENT_REASON : RECONCILIATION_REASON, displayName: desired.displayName, departmentId: desired.departmentId, roleLabel: desired.roleLabel });
        out.applied.push({ crmName: step.label, userId: account!.id, changed: result.changed });
        if (result.changed) out.counts.changed += 1; else out.counts.skipped += 1;
      } else {
        const result = await members.remove(actor!.id, step.removal.userId, RECONCILIATION_REMOVAL_REASON);
        out.removedMembers.push({ email: step.removal.email, userId: step.removal.userId, changed: result.changed });
        if (result.changed) out.counts.removed += 1; else out.counts.skipped += 1;
      }
    } catch (error: any) {
      out.failed = { target: step.label, message: String(error?.message ?? error) };
      out.counts.failed = 1;
      out.notAttempted = steps.slice(i + 1).map((s) => s.label);
      out.counts.notAttempted = out.notAttempted.length;
      return out;
    }
  }
  return out;
}

/** What main() runs, so tests exercise the real composition path. */
export function run(prisma: PrismaService, options: ReconcileOptions) {
  return reconcile(() => loadSnapshot(prisma), composeMembershipService(prisma), options);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  assertReconcileTarget(process.env.DATABASE_URL ?? ''); // loopback, or the named non-production host (see assertReconcileTarget)
  const prisma = new PrismaService();
  try {
    const report = await run(prisma, options);
    console.log(JSON.stringify(report, null, 2));
    if (report.failed || (options.apply && report.blockers.length)) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) main().catch((error) => { console.error(`RECONCILE FAILED: ${error.message}`); process.exit(1); });
