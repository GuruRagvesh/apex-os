/**
 * Local-only reactivation runner for the two approved Sales CRM people (ajay.singh@ and gunjan.ranglani@technoedgels.com).
 *
 * DRY RUN IS THE DEFAULT. Nothing is written unless --execute is passed.
 *
 *   npx ts-node --transpile-only scripts/sales-crm-reactivate-runner.ts
 *   npx ts-node --transpile-only scripts/sales-crm-reactivate-runner.ts --execute --close-attendance-at-deactivation
 *
 * It calls the approved UsersService.reactivate (the same method behind POST /users/:id/reactivate). There is no raw SQL write,
 * no HTTP login and no password anywhere. What it adds is a read-only preflight, a field-by-field plan, and refusal rules.
 *
 * Safety:
 * - Refuses every non-loopback DATABASE_URL, dry run included. There is no environment or flag bypass.
 * - Accepts and prints no credentials. Unknown flags (and anything credential- or remote-shaped) are refused.
 * - Only the two approved emails can be targeted; nothing else can be named on the command line.
 * - UsersService is built from its real required dependencies. Its optional collaborators (setup-issue notifier, transition
 *   capabilities, realtime gateway) are deliberately NOT provided, so no notification, push or realtime message can leave, and
 *   the e-mail and backup-vault providers are built with their provider settings blanked, so no external message can be sent.
 *   The reactivate path does not send e-mail itself (verified in the audit); this makes that a guarantee rather than an assumption.
 * - Idempotent: an account that is already active is skipped; closing attendance is a no-op when already closed.
 * - Refuses an archived account (that needs Rehire, which requires a password), a scheduled-to-join account, a running lifecycle
 *   operation, a system account, an ambiguous or missing email, and an actor who is the target or not an active admin.
 * - Attendance: legacy deactivations did not close the attendance profile, so the nightly unreported-absence job (45-day lookback)
 *   could charge the whole inactive gap as LWP once the person is active. Execution therefore requires an explicit choice:
 *   --close-attendance-at-deactivation (end the open profile on the deactivation day, exactly as today's deactivate flow does, and
 *   let Reactivate open a fresh one from today) or --accept-attendance-exposure (leave it, knowingly).
 * - Each account is its own transaction; the run stops at the first failure with a precise partial-result report.
 */
import { ConfigService } from '@nestjs/config';
import { AccessPolicyService } from '../src/common/services/access-policy.service';
import { EventLoggerService } from '../src/common/services/event-logger.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { EmailService } from '../src/modules/platform/email/email.service';
import { BackupVaultService } from '../src/modules/platform/backup-vault/backup-vault.service';
import { UsersService } from '../src/modules/core/users/users.service';
import { closeProfilesAt } from '../src/modules/platform/attendance/timeline/profile-continuity';
import { APPROVED_CRM_ADMINISTRATOR_EMAIL, hostOf, isLoopback } from './sales-crm-membership-dry-run';

export const TARGET_EMAILS = ['ajay.singh@technoedgels.com', 'gunjan.ranglani@technoedgels.com'] as const;
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];
const DEFAULT_ACTOR_EMAIL = APPROVED_CRM_ADMINISTRATOR_EMAIL;
const ARCHIVE_ACTIONS = ['USER_ARCHIVED_AFTER_BACKUP', 'USER_ARCHIVED'];
const REACTIVATE_ACTIONS = ['USER_REACTIVATED', 'USER_REHIRED'];

export interface RunnerOptions {
  execute: boolean;
  actorEmail: string;
  closeAttendanceAtDeactivation: boolean;
  acceptAttendanceExposure: boolean;
}

export interface AccountRow {
  id: string; email: string; name: string; isActive: boolean; isSystemAccount: boolean;
  employmentState: string | null; scheduledActivationOn: string | null; joiningDate: string | null;
  lastWorkingDate: string | null; accessEndsAt: string | null; sessionsRevokedAt: string | null; mustChangePassword: boolean;
  role: string | null; department: string | null;
}
export interface ProfileRow { userId: string; effectiveFrom: string; effectiveTo: string | null }
export interface LifecycleEvent { userId: string; action: string; timestamp: string }
export interface Snapshot {
  users: AccountRow[];
  events: LifecycleEvent[];
  runningOperations: Array<{ userId: string }>;
  profiles: ProfileRow[];
  /** Company "today" (yyyy-MM-dd). */
  today: string;
}

export function parseArgs(argv: string[]): RunnerOptions {
  const options: RunnerOptions = { execute: false, actorEmail: DEFAULT_ACTOR_EMAIL, closeAttendanceAtDeactivation: false, acceptAttendanceExposure: false };
  for (const arg of argv) {
    if (arg === '--execute') options.execute = true;
    else if (arg === '--close-attendance-at-deactivation') options.closeAttendanceAtDeactivation = true;
    else if (arg === '--accept-attendance-exposure') options.acceptAttendanceExposure = true;
    else if (arg === '--json') continue;
    else if (arg.startsWith('--actor-email=')) options.actorEmail = arg.slice('--actor-email='.length).trim().toLowerCase();
    else throw new Error(`Unknown or refused option: ${/pass|secret|token|key|remote|prod/i.test(arg) ? '(refused option)' : arg}`);
  }
  if (options.closeAttendanceAtDeactivation && options.acceptAttendanceExposure) throw new Error('Choose one attendance option, not both.');
  return options;
}

export function assertLoopbackDatabase(databaseUrl: string): string {
  const host = hostOf(databaseUrl);
  if (!host) throw new Error('DATABASE_URL is missing or unreadable; refusing.');
  if (!isLoopback(host)) throw new Error('DATABASE_URL is not a loopback database; this runner is local-only and refuses it.');
  return host;
}

/** Provider settings that could let anything leave the machine. Blanked before any service is built. */
const OUTBOUND_ENV = [
  'RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'MICROSOFT_TENANT_ID', 'MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET',
  'ONEDRIVE_USER_ID', 'ONEDRIVE_BACKUP_FOLDER_PATH', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS',
];

export function blankOutboundProviders(env: NodeJS.ProcessEnv = process.env) {
  for (const key of OUTBOUND_ENV) delete env[key];
}

/** The real UsersService, built from its real required dependencies, with no way to message anyone. */
export function composeUsersService(prisma: PrismaService): UsersService {
  blankOutboundProviders();
  const config = new ConfigService({});
  return new UsersService(prisma, new AccessPolicyService(prisma), new EventLoggerService(prisma), new EmailService(prisma, config), new BackupVaultService(config));
}

const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();

/** Company calendar day of an instant. */
export function companyDateOf(iso: string, timeZone = process.env.COMPANY_TIMEZONE || 'Asia/Kolkata'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`));
}

export interface Change { field: string; from: unknown; to: unknown }
export interface TargetPlan {
  email: string;
  status: 'READY' | 'ALREADY_ACTIVE' | 'BLOCKED';
  accountId: string | null;
  blockers: string[];
  changes: Change[];
  unchanged: string[];
  attendance: { openProfile: boolean; coversToday: boolean; closeAt: string | null; freshProfileFromToday: boolean; exposure: string | null };
  lastDeactivation: string | null;
}

/** Pure: the same snapshot in, the same plan out. Every field the approved workflow would touch is listed. */
export function planReactivation(snapshot: Snapshot, options: RunnerOptions, nowIso: string): { targets: TargetPlan[]; actor: AccountRow | null; blockers: string[] } {
  const blockers: string[] = [];
  const actors = snapshot.users.filter((u) => norm(u.email) === norm(options.actorEmail));
  const actor = actors.length === 1 ? actors[0] : null;
  if (!actor) blockers.push(`actor ${options.actorEmail} did not resolve to exactly one account`);
  else if (!actor.isActive || actor.isSystemAccount || !ADMIN_ROLES.includes(actor.role ?? '')) blockers.push('actor must be an active ADMIN or SUPER_ADMIN account');

  const targets = TARGET_EMAILS.map((email): TargetPlan => {
    const matches = snapshot.users.filter((u) => norm(u.email) === email);
    const base: TargetPlan = { email, status: 'BLOCKED', accountId: null, blockers: [], changes: [], unchanged: [], attendance: { openProfile: false, coversToday: false, closeAt: null, freshProfileFromToday: false, exposure: null }, lastDeactivation: null };
    if (matches.length !== 1) { base.blockers.push(matches.length === 0 ? 'no account has this email' : 'more than one account matches this email'); return base; }
    const a = matches[0];
    base.accountId = a.id;
    if (a.isSystemAccount) base.blockers.push('system accounts cannot be reactivated');
    if (actor && actor.id === a.id) base.blockers.push('an account cannot reactivate itself');

    const events = snapshot.events.filter((e) => e.userId === a.id);
    const latestLifecycle = [...events].filter((e) => [...ARCHIVE_ACTIONS, ...REACTIVATE_ACTIONS].includes(e.action)).sort((x, y) => y.timestamp.localeCompare(x.timestamp))[0];
    if (latestLifecycle && ARCHIVE_ACTIONS.includes(latestLifecycle.action)) base.blockers.push('archived: ordinary reactivation is refused; Rehire (which needs a password) is the only way back');
    const lastDeactivation = [...events].filter((e) => e.action === 'USER_DEACTIVATED').sort((x, y) => y.timestamp.localeCompare(x.timestamp))[0];
    base.lastDeactivation = lastDeactivation?.timestamp ?? null;
    if (a.employmentState === 'SCHEDULED_TO_JOIN') base.blockers.push('scheduled to join: the account activates on its joining date');
    if (snapshot.runningOperations.some((o) => o.userId === a.id)) base.blockers.push('an archive, rehire or deletion is running for this user');

    const profiles = snapshot.profiles.filter((p) => p.userId === a.id);
    const covering = profiles.find((p) => p.effectiveFrom <= snapshot.today && (p.effectiveTo === null || p.effectiveTo >= snapshot.today));
    base.attendance.openProfile = profiles.some((p) => p.effectiveTo === null);
    base.attendance.coversToday = Boolean(covering);

    if (a.isActive && a.employmentState === 'ACTIVE') { base.status = base.blockers.length ? 'BLOCKED' : 'ALREADY_ACTIVE'; base.unchanged.push('everything: already active'); return base; }
    if (a.isActive) base.blockers.push(`account is active but its employment state is "${a.employmentState}"; not an ordinary reactivation`);

    // Attendance: what the approved flow would do, and the exposure it leaves when the profile was never closed.
    if (covering && options.closeAttendanceAtDeactivation) {
      const closeAt = lastDeactivation ? companyDateOf(lastDeactivation.timestamp) : null;
      if (!closeAt) base.blockers.push('cannot close attendance: no deactivation event to date it from');
      else if (closeAt < covering.effectiveFrom) base.blockers.push(`cannot close attendance: the deactivation day ${closeAt} is before the profile starts (${covering.effectiveFrom})`);
      else { base.attendance.closeAt = closeAt; base.attendance.freshProfileFromToday = true; }
    } else if (covering) {
      base.attendance.exposure = `an open-ended attendance profile (from ${covering.effectiveFrom}) already covers today, so Reactivate opens no new profile and the unreported-absence job (45-day lookback, runs of 3+ unreported working days) can charge the inactive gap as LWP`;
      if (options.execute && !options.acceptAttendanceExposure) base.blockers.push('attendance exposure not resolved: pass --close-attendance-at-deactivation (recommended) or --accept-attendance-exposure');
    }

    base.changes.push({ field: 'isActive', from: a.isActive, to: true });
    base.changes.push({ field: 'employmentState', from: a.employmentState, to: 'ACTIVE' });
    if (a.scheduledActivationOn !== null) base.changes.push({ field: 'scheduledActivationOn', from: a.scheduledActivationOn, to: null });
    base.changes.push({ field: 'sessionsRevokedAt', from: a.sessionsRevokedAt, to: nowIso });
    if (base.attendance.closeAt) base.changes.push({ field: 'employee_attendance_profiles.effectiveTo (open profile)', from: null, to: base.attendance.closeAt });
    if (base.attendance.freshProfileFromToday) base.changes.push({ field: 'employee_attendance_profiles (new row from today, copied assignments)', from: null, to: snapshot.today });
    base.changes.push({ field: 'operational_events: USER_REACTIVATED', from: null, to: 'one audit event (DEACTIVATED -> ACTIVE) with previous and new role/department ids' });
    base.unchanged.push('id', 'password hash', 'email', 'name', 'roleId', 'departmentId', 'joiningDate', 'lastWorkingDate', 'accessEndsAt', 'mustChangePassword', 'passwordSetupRequired', 'reportingManager', 'employment periods', 'team memberships', 'invitations', 'sales_crm_members');
    base.status = base.blockers.length ? 'BLOCKED' : 'READY';
    return base;
  });
  return { targets, actor, blockers };
}

export interface RunnerReport {
  mode: 'DRY_RUN' | 'EXECUTE';
  actor: string | null;
  blockers: string[];
  targets: TargetPlan[];
  applied: Array<{ email: string; closedProfiles: number; reactivated: boolean }>;
  skipped: string[];
  failed: { email: string; message: string } | null;
  notAttempted: string[];
}

type Db = Pick<PrismaService, '$transaction'>;

export async function loadSnapshot(prisma: PrismaService): Promise<Snapshot> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    const emails = TARGET_EMAILS.map((e) => `'${e}'`).join(',');
    const users = await tx.$queryRawUnsafe<AccountRow[]>(`
      SELECT u.id, u.email, u.name, u."isActive", u."isSystemAccount", u."employmentState"::text AS "employmentState",
             u."scheduledActivationOn"::text AS "scheduledActivationOn", u."joiningDate"::text AS "joiningDate",
             u."lastWorkingDate"::text AS "lastWorkingDate", u."accessEndsAt"::text AS "accessEndsAt",
             u."sessionsRevokedAt"::text AS "sessionsRevokedAt", u."mustChangePassword", r.name AS role, d.name AS department
      FROM users u LEFT JOIN roles r ON r.id = u."roleId" LEFT JOIN departments d ON d.id = u."departmentId"
      WHERE lower(u.email) IN (${emails}, '${DEFAULT_ACTOR_EMAIL}')`);
    const ids = users.map((u) => `'${u.id}'`).join(',') || `''`;
    const events = await tx.$queryRawUnsafe<LifecycleEvent[]>(`
      SELECT "entityId" AS "userId", action, "timestamp"::text AS "timestamp" FROM operational_events
      WHERE "entityType" = 'User' AND "entityId" IN (${ids}) AND action IN ('USER_ARCHIVED','USER_ARCHIVED_AFTER_BACKUP','USER_DEACTIVATED','USER_REACTIVATED','USER_REHIRED')`);
    const runningOperations = await tx.$queryRawUnsafe<Array<{ userId: string }>>(`SELECT "userId" FROM user_lifecycle_operations WHERE "userId" IN (${ids}) AND state::text IN ('RUNNING','VERIFIED_FOR_DELETE')`);
    const profiles = await tx.$queryRawUnsafe<ProfileRow[]>(`SELECT "userId", "effectiveFrom"::date::text AS "effectiveFrom", "effectiveTo"::date::text AS "effectiveTo" FROM employee_attendance_profiles WHERE "userId" IN (${ids})`);
    return { users, events, runningOperations, profiles, today: companyDateOf(new Date().toISOString()) };
  });
}

/** What main() runs, so tests exercise the real composition path. */
export async function run(prisma: PrismaService, options: RunnerOptions, load: () => Promise<Snapshot> = () => loadSnapshot(prisma)): Promise<RunnerReport> {
  const snapshot = await load();
  const nowIso = new Date().toISOString();
  const { targets, actor, blockers } = planReactivation(snapshot, options, nowIso);
  const report: RunnerReport = { mode: options.execute ? 'EXECUTE' : 'DRY_RUN', actor: actor?.email ? norm(actor.email) : null, blockers, targets, applied: [], skipped: [], failed: null, notAttempted: [] };
  if (!options.execute) return report;

  const todo = targets.filter((t) => t.status === 'READY');
  report.skipped = targets.filter((t) => t.status === 'ALREADY_ACTIVE').map((t) => t.email);
  const anyBlocked = blockers.length > 0 || targets.some((t) => t.status === 'BLOCKED');
  if (anyBlocked) { report.notAttempted = todo.map((t) => t.email); return report; } // refuse before any write

  const users = composeUsersService(prisma);
  for (let i = 0; i < todo.length; i++) {
    const t = todo[i];
    try {
      let closed = 0;
      if (t.attendance.closeAt) {
        closed = await (prisma as Db).$transaction(async (tx) => closeProfilesAt(tx as any, t.accountId!, t.attendance.closeAt!, actor!.id));
      }
      await users.reactivate(t.accountId!, {}, actor!.id);
      report.applied.push({ email: t.email, closedProfiles: closed, reactivated: true });
    } catch (error: any) {
      report.failed = { email: t.email, message: String(error?.message ?? error).split('\n')[0].slice(0, 200) };
      report.notAttempted = todo.slice(i + 1).map((x) => x.email);
      return report;
    }
  }
  return report;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  assertLoopbackDatabase(process.env.DATABASE_URL ?? '');
  const prisma = new PrismaService();
  try {
    const report = await run(prisma, options);
    console.log(JSON.stringify(report, null, 2));
    if (report.failed || (options.execute && (report.blockers.length || report.targets.some((t) => t.status === 'BLOCKED')))) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) main().catch((error) => { console.error(`REACTIVATION RUNNER FAILED: ${String(error?.message ?? error).split('\n')[0].slice(0, 200)}`); process.exit(1); });
