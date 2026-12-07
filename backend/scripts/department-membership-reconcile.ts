/**
 * Department membership reconciliation: aligns ONE person's organisation projection (primary department membership, primary role
 * assignment, and optionally their org-chart supervisor and legacy reporting manager) with the authoritative User.departmentId,
 * through DepartmentMembershipSyncService. LOCAL DATABASE ONLY.
 *
 *   npx ts-node --transpile-only scripts/department-membership-reconcile.ts                      # dry run, every user (report only)
 *   npx ts-node --transpile-only scripts/department-membership-reconcile.ts --user <email|id>    # dry run, one user
 *   npx ts-node --transpile-only scripts/department-membership-reconcile.ts --user <email|id> --apply --reason "<why>"
 *        [--supervisor <email>] [--reporting-manager "<name>"] [--actor-email <admin email>]
 *
 * DRY RUN IS THE DEFAULT. --apply needs exactly one --user and a --reason: there is no bulk apply. Refuses every non-loopback
 * DATABASE_URL, prints no credentials, exits non-zero on ambiguity and writes nothing then. A second apply plans no writes.
 * It never runs the old D2 backfill.
 */
import { PrismaService } from '../src/prisma/prisma.service';
import { DepartmentMembershipSyncService, DepartmentSyncPlan, DepartmentSyncReporting } from '../src/modules/core/hierarchy/department-membership-sync.service';
import { hostOf, isLoopback } from './sales-crm-membership-dry-run';

const DEFAULT_ACTOR_EMAIL = 'subrat@technoedgels.com';
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

export interface ReconcileArgs {
  apply: boolean;
  user: string | null;
  reason: string | null;
  supervisor: string | null;
  reportingManager: string | null;
  actorEmail: string;
}

export function parseArgs(argv: string[]): ReconcileArgs {
  const args: ReconcileArgs = { apply: false, user: null, reason: null, supervisor: null, reportingManager: null, actorEmail: DEFAULT_ACTOR_EMAIL };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => { const next = argv[++i]; if (next === undefined || next.startsWith('--')) throw new Error(`${arg} needs a value`); return next; };
    if (arg === '--apply') args.apply = true;
    else if (arg === '--user') args.user = value().trim();
    else if (arg === '--reason') args.reason = value().trim();
    else if (arg === '--supervisor') args.supervisor = value().trim().toLowerCase();
    else if (arg === '--reporting-manager') args.reportingManager = value().trim();
    else if (arg === '--actor-email') args.actorEmail = value().trim().toLowerCase();
    else throw new Error(`Unknown or refused option: ${/pass|secret|token|key|remote|prod|all|bulk/i.test(arg) ? '(refused option)' : arg}`);
  }
  if (args.apply) {
    if (!args.user) throw new Error('--apply needs exactly one --user (there is no bulk apply)');
    if (!args.reason) throw new Error('--apply needs a --reason');
  }
  if (!args.user && (args.supervisor || args.reportingManager)) throw new Error('--supervisor and --reporting-manager need --user');
  return args;
}

export function assertLoopback(url: string): string {
  const host = hostOf(url);
  if (!host) throw new Error('DATABASE_URL is missing or unreadable; refusing.');
  if (!isLoopback(host)) throw new Error('DATABASE_URL is not a loopback database; this tool is local-only and refuses it.');
  return host;
}

async function findUser(prisma: any, selector: string) {
  const rows = await prisma.user.findMany({ where: { OR: [{ id: selector }, { email: { equals: selector, mode: 'insensitive' } }] }, select: { id: true, email: true, name: true, isSystemAccount: true } });
  if (rows.length === 0) throw new Error(`No user matches "${selector}"`);
  if (rows.length > 1) throw new Error(`"${selector}" matches ${rows.length} users; use the exact email`);
  return rows[0];
}

async function resolveReporting(prisma: any, args: ReconcileArgs): Promise<DepartmentSyncReporting | undefined> {
  if (!args.supervisor && args.reportingManager === null) return undefined;
  const reporting: DepartmentSyncReporting = {};
  if (args.supervisor) reporting.supervisorUserId = (await findUser(prisma, args.supervisor)).id;
  if (args.reportingManager !== null) reporting.reportingManagerName = args.reportingManager || null;
  return reporting;
}

export interface ReconcileReport {
  mode: 'DRY_RUN' | 'APPLY';
  user: string | null;
  plans: DepartmentSyncPlan[];
  summary: { usersChecked: number; wouldChange: number; blocked: number };
  applied: Array<{ user: string; auditEventId: string | null; applied: boolean }>;
  blockers: string[];
}

export async function reconcile(prisma: any, service: DepartmentMembershipSyncService, args: ReconcileArgs): Promise<ReconcileReport> {
  const report: ReconcileReport = { mode: args.apply ? 'APPLY' : 'DRY_RUN', user: args.user, plans: [], summary: { usersChecked: 0, wouldChange: 0, blocked: 0 }, applied: [], blockers: [] };

  if (!args.user) { // read-only survey of everyone
    const users = await prisma.user.findMany({ where: { isSystemAccount: false, departmentId: { not: null } }, select: { id: true }, orderBy: { name: 'asc' } });
    for (const { id } of users) {
      const plan = await service.plan(prisma, id);
      report.summary.usersChecked++;
      if (plan.blockers.length) report.summary.blocked++;
      if (plan.changed || plan.blockers.length) { report.plans.push(plan); if (plan.changed) report.summary.wouldChange++; }
    }
    return report;
  }

  const target = await findUser(prisma, args.user);
  const reporting = await resolveReporting(prisma, args);
  const plan = await service.plan(prisma, target.id, reporting);
  report.plans.push(plan);
  report.summary = { usersChecked: 1, wouldChange: plan.changed ? 1 : 0, blocked: plan.blockers.length ? 1 : 0 };
  report.blockers.push(...plan.blockers);
  if (!args.apply || plan.blockers.length || !plan.changed) return report;

  const actors = await prisma.user.findMany({ where: { email: { equals: args.actorEmail, mode: 'insensitive' } }, select: { id: true, isActive: true, isSystemAccount: true, role: { select: { name: true } } } });
  const actor = actors.length === 1 ? actors[0] : null;
  if (!actor || !actor.isActive || actor.isSystemAccount || !ADMIN_ROLES.includes(actor.role?.name ?? '')) { report.blockers.push('actor must be one active ADMIN or SUPER_ADMIN account'); return report; }

  const result = await prisma.$transaction((tx: any) => service.sync(tx, target.id, { actorId: actor.id, reason: args.reason!, operation: 'RECONCILE_TOOL' }, reporting));
  report.applied.push({ user: target.email, auditEventId: result.auditEventId, applied: result.applied });
  return report;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  assertLoopback(process.env.DATABASE_URL ?? '');
  const prisma = new PrismaService();
  try {
    const report = await reconcile(prisma, new DepartmentMembershipSyncService(), args);
    console.log(JSON.stringify(report, null, 2));
    if (report.blockers.length) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) main().catch((error) => { console.error(`RECONCILE FAILED: ${String(error?.message ?? error).split('\n')[0].slice(0, 240)}`); process.exit(1); });
