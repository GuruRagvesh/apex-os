/**
 * Sales CRM access-profile reconciliation: exact old-CRM FUNCTION parity for the approved members. Loopback, or one named non-production host.
 *
 * DRY RUN IS THE DEFAULT. Nothing is written unless --apply is passed.
 *
 *   npx ts-node --transpile-only scripts/sales-crm-access-profile-reconcile.ts            # plan + before/after action matrix
 *   npx ts-node --transpile-only scripts/sales-crm-access-profile-reconcile.ts --apply    # write
 *   ... --actor-email=<admin email>                                                  # who the audit rows name (default: APPROVED_CRM_ADMINISTRATOR_EMAIL)
 *
 * What it does: creates or updates a DERIVED access profile to EXACTLY the approved function set, through the canonical audited
 * administration service (SalesCrmAuthorizationService.update, notify:false). It never writes profile rows itself. These are
 * function-profile targets, not role changes: it never alters global roles, departments, membership or credentials, never sets a
 * scope, an override, a grant or a deny, and never changes any person's scope (a change of scope blocks the plan).
 *
 * Safety:
 * - Refuses a non-loopback DATABASE_URL (dry run included) unless SALES_CRM_RECONCILE_REMOTE_WRITE_APPROVAL=approved-write:<that exact
 *   host> is set; the production database is always refused. Accepts and prints no credentials.
 * - Exact, lower-cased email matching; nothing is guessed. Only the approved people can be named.
 * - Blocks (before any write) on: ambiguous or missing account, system account, inactive account, no ACTIVE CRM membership,
 *   role mismatch, an unknown function, a missing or different CRM department, an existing GRANT/DENY profile, a profile that
 *   carries scope, overrides or dates (it would be silently dropped), or a plan that would change anyone's scope.
 * - Idempotent: a profile that already equals the approved set is skipped; a re-run writes nothing and adds no audit row.
 * - ADMIN / SUPER_ADMIN are skipped (the canonical role stays authoritative). A stale DERIVED profile on one of them is removed
 *   through the same service; anything else on them blocks.
 * - No notification, e-mail, push or realtime message is sent: the service runs with notify:false, and the concrete dependency
 *   graph is built with every outbound provider setting blanked.
 * - One transaction per person (inside the service); the run stops at the first failure with a precise partial-result report.
 */
import { ConfigService } from '@nestjs/config';
import { TVAService } from '../src/common/services/tva.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { EmailService } from '../src/modules/platform/email/email.service';
import { NotificationsService } from '../src/modules/operations/notifications/notifications.service';
import { PushNotificationService } from '../src/modules/operations/notifications/push-notification.service';
import { SalesCrmAuthorizationService } from '../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { EntitlementProfileInput, EntitlementUserInput, evaluateSalesCrmEntitlement } from '../src/modules/business/sales-crm/access/sales-crm-entitlement';
import { SALES_CRM_FUNCTIONS } from '../src/modules/business/sales-crm/access/sales-crm-access.constants';
import { APPROVED_CRM_ADMINISTRATOR_EMAIL, assertReconcileTarget, hostOf, isLoopback } from './sales-crm-membership-dry-run';

export const PROFILE_RECONCILIATION_REASON = 'Sales CRM access profile reconciliation: exact old-CRM function parity (2026-11)';
export const SCOPE_RECONCILIATION_REASON = 'Sales CRM access policy: explicit Sales & Delivery CRM department scope (2026-11)';
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];
const DEFAULT_ACTOR_EMAIL = APPROVED_CRM_ADMINISTRATOR_EMAIL;
const LEAD_OWNER_ACTIONS = ['leads.view', 'leads.update'];

export interface ProfileTarget {
  crmName: string;
  email: string;
  expectedRole: 'EMPLOYEE' | 'MANAGER' | 'TEAM_LEAD' | 'ADMIN' | 'SUPER_ADMIN';
  /** Expected CRM department name on the membership, or null for company-wide. Checked, never changed. */
  crmDepartment: 'Sales & Delivery' | 'Corporate Training' | null;
  /** The exact old-CRM function set, or null when the canonical role is authoritative (no profile). */
  functions: string[] | null;
  /** An explicit CRM record scope (approved policy). Only the Sales CRM profile is changed; Apex roles, departments and manager mappings never are. */
  scope?: { level: 'DEPARTMENT'; departments: string[] };
  pendingOnboarding?: boolean;
}

/** Old-CRM functions per person (rehearsal dump 2026-11-13) as approved. */
export const PROFILE_TARGETS: ProfileTarget[] = [
  { crmName: 'Ajay Singh', email: 'ajay.singh@technoedgels.com', expectedRole: 'EMPLOYEE', crmDepartment: 'Corporate Training', functions: ['PRE_SALES', 'SOURCING'] },
  { crmName: 'Gunjan Ranglani', email: 'gunjan.ranglani@technoedgels.com', expectedRole: 'EMPLOYEE', crmDepartment: 'Sales & Delivery', functions: ['PRE_SALES'], pendingOnboarding: true },
  { crmName: 'Guru Thanumoorthy', email: APPROVED_CRM_ADMINISTRATOR_EMAIL, expectedRole: 'SUPER_ADMIN', crmDepartment: null, functions: null },
  { crmName: 'Harshal Tilekar', email: 'harshal.tilekar@technoedgels.com', expectedRole: 'EMPLOYEE', crmDepartment: 'Sales & Delivery', functions: ['PRE_SALES'] },
  { crmName: 'Krunal Mehta', email: 'krunal.mehta@technoedgels.com', expectedRole: 'MANAGER', crmDepartment: 'Corporate Training', functions: ['LEADERSHIP'] },
  { crmName: 'Pavan Lalwani', email: 'pavan.lalwani@technoedgels.com', expectedRole: 'ADMIN', crmDepartment: null, functions: null },
  { crmName: 'Snehal Pokharkar', email: 'snehal.p@technoedgels.com', expectedRole: 'EMPLOYEE', crmDepartment: 'Sales & Delivery', functions: ['PRE_SALES', 'SOURCING'] },
  { crmName: 'Sumedh Sadaphal', email: 'sumedh.sadaphal@technoedgels.com', expectedRole: 'TEAM_LEAD', crmDepartment: 'Sales & Delivery', functions: ['CLIENT_MEETING', 'DEAL_CLOSING', 'FOLLOW_UP', 'LEADERSHIP', 'PRE_SALES', 'SALES'], scope: { level: 'DEPARTMENT', departments: ['Sales & Delivery'] } },
  { crmName: 'Sushant Gire', email: 'sushant.gire@technoedgels.com', expectedRole: 'EMPLOYEE', crmDepartment: 'Sales & Delivery', functions: ['DELIVERY_OPERATION', 'PRE_SALES', 'SOURCING'] },
  { crmName: 'Tejas Kadam', email: 'tejas.kadam@technoedgels.com', expectedRole: 'MANAGER', crmDepartment: 'Sales & Delivery', functions: ['LEADERSHIP'], scope: { level: 'DEPARTMENT', departments: ['Sales & Delivery'] } },
  { crmName: 'Vaishnavi Bhandarkawthekar', email: 'vaishnavi@technoedgels.com', expectedRole: 'EMPLOYEE', crmDepartment: 'Corporate Training', functions: ['PRE_SALES', 'SOURCING'] },
  { crmName: 'Mitali Kamble', email: 'mitali.kamble@technoedgels.com', expectedRole: 'EMPLOYEE', crmDepartment: 'Sales & Delivery', functions: ['PRE_SALES'], pendingOnboarding: true },
];

export interface AccountRow { id: string; email: string; isActive: boolean; isSystemAccount: boolean; role: string | null }
export interface MembershipRow { userId: string; state: string; departmentName: string | null }
export interface Loaded { user: EntitlementUserInput; profile: EntitlementProfileInput | null; ctx: { managedDepartmentIds: string[]; ledTeamIds: string[] } }
export interface Snapshot {
  accounts: AccountRow[];
  memberships: MembershipRow[];
  departments: Array<{ id: string; name: string }>;
  loaded: Record<string, Loaded>;
  managedDepartmentNames: Record<string, string[]>;
  now: Date;
}

export interface ReconcileOptions { apply: boolean; actorEmail: string }

export function parseArgs(argv: string[]): ReconcileOptions {
  const options: ReconcileOptions = { apply: false, actorEmail: DEFAULT_ACTOR_EMAIL };
  for (const arg of argv) {
    if (arg === '--apply') options.apply = true;
    else if (arg === '--json') continue;
    else if (arg.startsWith('--actor-email=')) options.actorEmail = arg.slice('--actor-email='.length).trim().toLowerCase();
    else throw new Error(`Unknown or refused option: ${/pass|secret|token|key|remote|prod/i.test(arg) ? '(refused option)' : arg}`);
  }
  return options;
}

export function assertLoopbackDatabase(databaseUrl: string): string {
  const host = hostOf(databaseUrl);
  if (!host) throw new Error('DATABASE_URL is missing or unreadable; refusing.');
  if (!isLoopback(host)) throw new Error('DATABASE_URL is not a loopback database; this tool is local-only and refuses it.');
  return host;
}

const OUTBOUND_ENV = ['RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'MICROSOFT_TENANT_ID', 'MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET', 'ONEDRIVE_USER_ID', 'ONEDRIVE_BACKUP_FOLDER_PATH', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'];
export function blankOutboundProviders(env: NodeJS.ProcessEnv = process.env) { for (const key of OUTBOUND_ENV) delete env[key]; }

/** The real dependency graph the administration service needs, with no way to message anyone. */
export function composeAuthorization(prisma: PrismaService): SalesCrmAuthorizationService {
  blankOutboundProviders();
  const config = new ConfigService({});
  const tva = new TVAService(config);
  const notifications = new NotificationsService(prisma, new PushNotificationService(prisma, config, tva));
  return new SalesCrmAuthorizationService(prisma, tva, notifications, new EmailService(prisma, config));
}

const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);
const sorted = (a: readonly string[]) => [...a].sort();

export interface ActionView {
  functions: string[]; actions: string[]; scope: { level: string; departments: string[]; teams: number };
  leadOwner: boolean; sourcingOwner: boolean; analytics: boolean; audit: boolean; dealsWork: boolean; dealMoney: boolean; requirementsBudget: boolean; trainerBudget: boolean;
}
export interface PersonPlan {
  crmName: string; email: string; status: 'READY' | 'ALREADY_CURRENT' | 'SKIP_ADMIN' | 'REMOVE_STALE_ADMIN_PROFILE' | 'PENDING_ONBOARDING' | 'DEFERRED_INACTIVE' | 'BLOCKED';
  accountId: string | null; role: string | null; blockers: string[]; profileMode: string | null; profileVersion: number | null;
  before: ActionView | null; after: ActionView | null; added: string[]; removed: string[]; scopeUnchanged: boolean | null;
  managedDepartments: string[]; flags: string[];
}

function view(entitlement: ReturnType<typeof evaluateSalesCrmEntitlement>, departmentName: (id: string) => string): ActionView {
  const has = (a: string) => entitlement.actions.includes(a as any);
  return {
    functions: sorted(entitlement.functions), actions: sorted(entitlement.actions),
    scope: { level: entitlement.scope.level, departments: sorted((entitlement.scope.departmentIds ?? []).map(departmentName)), teams: entitlement.scope.teamIds?.length ?? 0 },
    leadOwner: entitlement.hasWorkspaceAccess && entitlement.status === 'ACTIVE' && LEAD_OWNER_ACTIONS.every(has),
    sourcingOwner: entitlement.hasWorkspaceAccess && entitlement.status === 'ACTIVE' && has('sourcing.work'),
    analytics: has('analytics.view'), audit: has('crm.audit.view'), dealsWork: has('deals.work'),
    dealMoney: has('deals.amount.view'), requirementsBudget: has('requirements.budget.view'), trainerBudget: has('sourcing.trainer_budget.view'),
  };
}

/** Review notes on things the approved function table grants that the old CRM guarded differently. Information, not a block. */
function flagsFor(actions: readonly string[], role: string | null): string[] {
  const out: string[] = [];
  if (actions.includes('leads.reassign') && !ADMIN_ROLES.includes(role ?? '')) out.push('leads.reassign (from PRE_SALES / SALES / LEADERSHIP): the old CRM allowed owner change to Super Admin only and used a request/approval flow, which was removed; here the person can move leads within assertCanChangeLeadOwner (admin, in-scope manager or the lead owner)');
  if (actions.includes('leads.import') && !ADMIN_ROLES.includes(role ?? '')) out.push('leads.import (from PRE_SALES): bulk lead import; no old-CRM per-person evidence either way');
  return out;
}

/** Pure: the same snapshot in, the same plan out. */
export function planProfiles(snapshot: Snapshot, options: ReconcileOptions): { people: PersonPlan[]; actor: AccountRow | null; blockers: string[] } {
  const blockers: string[] = [];
  const deptName = (id: string) => snapshot.departments.find((d) => d.id === id)?.name ?? id;
  const actors = snapshot.accounts.filter((a) => norm(a.email) === norm(options.actorEmail));
  const actor = actors.length === 1 ? actors[0] : null;
  if (!actor) blockers.push(`actor ${options.actorEmail} did not resolve to exactly one account`);
  else {
    if (!actor.isActive || actor.isSystemAccount || !ADMIN_ROLES.includes(actor.role ?? '')) blockers.push('actor must be an active ADMIN or SUPER_ADMIN account');
    if (!snapshot.memberships.some((m) => m.userId === actor.id && m.state === 'ACTIVE')) blockers.push('actor must be an ACTIVE Sales CRM member');
  }

  const people = PROFILE_TARGETS.map((target): PersonPlan => {
    const base: PersonPlan = { crmName: target.crmName, email: target.email, status: 'BLOCKED', accountId: null, role: null, blockers: [], profileMode: null, profileVersion: null, before: null, after: null, added: [], removed: [], scopeUnchanged: null, managedDepartments: [], flags: [] };
    const matches = snapshot.accounts.filter((a) => norm(a.email) === target.email);
    if (matches.length === 0) {
      if (target.pendingOnboarding) { base.status = 'PENDING_ONBOARDING'; return base; }
      base.blockers.push('no account has this email'); return base;
    }
    if (matches.length > 1) { base.blockers.push('more than one account matches this email'); return base; }
    const account = matches[0];
    base.accountId = account.id; base.role = account.role;
    if (account.isSystemAccount) base.blockers.push('system accounts cannot receive CRM profiles');
    // A globally inactive approved person (e.g. someone awaiting reactivation) is deferred, exactly like the membership plan defers them:
    // nothing is written for them and they do not block everyone else. Re-run after the approved reactivation.
    if (!account.isActive && !account.isSystemAccount) { base.status = 'DEFERRED_INACTIVE'; return base; }
    if (account.role !== target.expectedRole) base.blockers.push(`role mismatch: expected ${target.expectedRole}, actual ${account.role}`);
    const membership = snapshot.memberships.find((m) => m.userId === account.id);
    if (!membership || membership.state !== 'ACTIVE') base.blockers.push('no ACTIVE Sales CRM membership');
    if (target.crmDepartment) {
      if (!snapshot.departments.some((d) => norm(d.name) === norm(target.crmDepartment))) base.blockers.push(`department "${target.crmDepartment}" not found`);
      else if (membership && norm(membership.departmentName) !== norm(target.crmDepartment)) base.blockers.push(`membership CRM department is "${membership.departmentName}", expected "${target.crmDepartment}"`);
    } else if (membership && membership.departmentName) base.blockers.push(`membership has CRM department "${membership.departmentName}", expected company-wide`);
    const loaded = snapshot.loaded[account.id];
    if (!loaded) { base.blockers.push('entitlement inputs could not be loaded'); return base; }
    base.managedDepartments = snapshot.managedDepartmentNames[account.id] ?? [];
    // An ended profile (endedAt set) is no live profile; its version is still needed for the optimistic-lock check.
    const current = loaded.profile && !loaded.profile.endedAt ? loaded.profile : null;
    base.profileMode = current?.mode ?? null; base.profileVersion = loaded.profile?.version ?? null;
    const beforeEntitlement = evaluateSalesCrmEntitlement(loaded.user, current, loaded.ctx, snapshot.now);
    base.before = view(beforeEntitlement, deptName);

    if (target.functions === null) { // ADMIN / SUPER_ADMIN: the canonical role is authoritative
      if (!current) { base.status = base.blockers.length ? 'BLOCKED' : 'SKIP_ADMIN'; base.after = base.before; return base; }
      const plain = current.mode === 'DERIVED' && !current.scopeLevel && !(current.scopeDepartmentIds?.length) && !(current.scopeTeamIds?.length) && !(current.actionOverrides?.length) && !current.startsAt && !current.expiresAt;
      if (!plain) base.blockers.push('an administrator has a profile that is not a plain DERIVED one; removal needs separate review');
      base.status = base.blockers.length ? 'BLOCKED' : 'REMOVE_STALE_ADMIN_PROFILE';
      base.after = base.before; return base;
    }
    for (const fn of target.functions) if (!(SALES_CRM_FUNCTIONS as readonly string[]).includes(fn)) base.blockers.push(`unknown function ${fn}`);

    const targetScopeIds = target.scope ? target.scope.departments.map((name) => snapshot.departments.find((d) => norm(d.name) === norm(name))?.id).filter((id): id is string => Boolean(id)) : [];
    if (target.scope && targetScopeIds.length !== target.scope.departments.length) base.blockers.push(`scope department not found: ${target.scope.departments.join(', ')}`);
    if (current) {
      if (current.mode !== 'DERIVED') base.blockers.push(`existing ${current.mode} profile would be overwritten; explicit grants and denies are never changed by this tool`);
      if (!target.scope && (current.scopeLevel || current.scopeDepartmentIds?.length || current.scopeTeamIds?.length)) base.blockers.push('existing profile carries a scope override that would be dropped');
      if (current.actionOverrides?.length) base.blockers.push('existing profile carries action overrides that would be dropped');
      if (current.startsAt || current.expiresAt) base.blockers.push('existing profile carries dates that would be dropped');
    }
    const proposed: EntitlementProfileInput = {
      mode: 'DERIVED', startsAt: null, expiresAt: null, scopeLevel: target.scope?.level ?? null, scopeDepartmentIds: targetScopeIds, scopeTeamIds: [], functions: target.functions as any,
      actionOverrides: [], reason: target.scope ? SCOPE_RECONCILIATION_REASON : PROFILE_RECONCILIATION_REASON, endedAt: null, employmentPeriodId: loaded.user.currentEmploymentPeriodId, version: (current?.version ?? 0) + 1,
    } as EntitlementProfileInput;
    const afterEntitlement = evaluateSalesCrmEntitlement(loaded.user, proposed, loaded.ctx, snapshot.now);
    base.after = view(afterEntitlement, deptName);
    base.added = base.after.actions.filter((a) => !base.before!.actions.includes(a));
    base.removed = base.before.actions.filter((a) => !base.after!.actions.includes(a));
    base.scopeUnchanged = JSON.stringify(base.before.scope) === JSON.stringify(base.after.scope);
    // A scope change is allowed only when the approved target declares it (and then it must land on exactly that scope).
    if (!base.scopeUnchanged && !target.scope) base.blockers.push('the plan would change this person\'s scope');
    if (target.scope && (base.after.scope.level !== target.scope.level || JSON.stringify(base.after.scope.departments) !== JSON.stringify(sorted(target.scope.departments)))) base.blockers.push('the proposed scope does not equal the approved scope');
    base.flags = flagsFor(base.after.actions, account.role);

    const scopeCurrent = target.scope
      ? Boolean(current && current.scopeLevel === target.scope.level && sameSet(current.scopeDepartmentIds ?? [], targetScopeIds) && !(current.scopeTeamIds?.length))
      : true;
    const alreadyCurrent = Boolean(current && current.mode === 'DERIVED' && sameSet(current.functions as string[], target.functions) && scopeCurrent && !base.blockers.length);
    base.status = base.blockers.length ? 'BLOCKED' : alreadyCurrent ? 'ALREADY_CURRENT' : 'READY';
    return base;
  });
  return { people, actor, blockers };
}

export interface ProfileReport {
  mode: 'DRY_RUN' | 'APPLY';
  counts: { planned: number; removalsPlanned: number; changed: number; skippedCurrent: number; skippedAdmin: number; pendingOnboarding: number; deferred: number; blocked: number; failed: number; notAttempted: number };
  people: PersonPlan[]; blockers: string[]; applied: string[]; failed: { email: string; message: string } | null; notAttempted: string[];
}

type Admin = Pick<SalesCrmAuthorizationService, 'update' | 'remove'>;

export async function reconcile(load: () => Promise<Snapshot>, admin: Admin, options: ReconcileOptions): Promise<ProfileReport> {
  const snapshot = await load();
  const { people, actor, blockers } = planProfiles(snapshot, options);
  const todo = people.filter((p) => p.status === 'READY' || p.status === 'REMOVE_STALE_ADMIN_PROFILE');
  const anyBlocked = blockers.length > 0 || people.some((p) => p.status === 'BLOCKED');
  const report: ProfileReport = {
    mode: options.apply ? 'APPLY' : 'DRY_RUN',
    counts: {
      planned: people.filter((p) => p.status === 'READY').length, removalsPlanned: people.filter((p) => p.status === 'REMOVE_STALE_ADMIN_PROFILE').length, changed: 0,
      skippedCurrent: people.filter((p) => p.status === 'ALREADY_CURRENT').length, skippedAdmin: people.filter((p) => p.status === 'SKIP_ADMIN').length,
      pendingOnboarding: people.filter((p) => p.status === 'PENDING_ONBOARDING').length, deferred: people.filter((p) => p.status === 'DEFERRED_INACTIVE').length, blocked: people.filter((p) => p.status === 'BLOCKED').length, failed: 0, notAttempted: 0,
    },
    people, blockers, applied: [], failed: null, notAttempted: [],
  };
  if (!options.apply) return report;
  if (anyBlocked) { report.notAttempted = todo.map((p) => p.email); report.counts.notAttempted = todo.length; return report; } // refuse before any write

  for (let i = 0; i < todo.length; i++) {
    const p = todo[i];
    const target = PROFILE_TARGETS.find((t) => t.email === p.email)!;
    try {
      if (p.status === 'REMOVE_STALE_ADMIN_PROFILE') {
        await admin.remove(actor!.id, p.accountId!, PROFILE_RECONCILIATION_REASON, p.profileVersion, { notify: false });
      } else {
        const scopeDepartmentIds = target.scope ? target.scope.departments.map((name) => snapshot.departments.find((d) => norm(d.name) === norm(name))!.id) : [];
        await admin.update(actor!.id, p.accountId!, { mode: 'DERIVED', functions: target.functions!, ...(target.scope ? { scopeLevel: target.scope.level, scopeDepartmentIds } : {}), reason: target.scope ? SCOPE_RECONCILIATION_REASON : PROFILE_RECONCILIATION_REASON, expectedVersion: p.profileVersion }, { notify: false });
      }
      report.applied.push(p.email); report.counts.changed += 1;
    } catch (error: any) {
      report.failed = { email: p.email, message: String(error?.message ?? error).split('\n')[0].slice(0, 200) }; report.counts.failed = 1;
      report.notAttempted = todo.slice(i + 1).map((x) => x.email); report.counts.notAttempted = report.notAttempted.length;
      return report;
    }
  }
  return report;
}

export async function loadSnapshot(prisma: PrismaService, authz: SalesCrmAuthorizationService): Promise<Snapshot> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    const emails = PROFILE_TARGETS.map((t) => `'${t.email}'`).join(',');
    const accounts = await tx.$queryRawUnsafe<AccountRow[]>(`SELECT u.id, u.email, u."isActive", u."isSystemAccount", r.name AS role FROM users u LEFT JOIN roles r ON r.id = u."roleId" WHERE lower(u.email) IN (${emails}, '${DEFAULT_ACTOR_EMAIL}')`);
    const memberships = await tx.$queryRawUnsafe<MembershipRow[]>(`SELECT m."userId", m.state::text AS state, d.name AS "departmentName" FROM sales_crm_members m LEFT JOIN departments d ON d.id = m."departmentId"`);
    const departments = await tx.$queryRawUnsafe<Array<{ id: string; name: string }>>('SELECT id, name FROM departments');
    const loaded: Record<string, Loaded> = {};
    const managed: Record<string, string[]> = {};
    for (const a of accounts) {
      const l = await authz.load(tx, a.id);
      if (l) loaded[a.id] = l as Loaded;
      const rows = await tx.$queryRawUnsafe<Array<{ name: string }>>(`SELECT d.name FROM manager_dept_access x JOIN departments d ON d.id = x."departmentId" WHERE x."managerId" = '${a.id}' ORDER BY d.name`);
      managed[a.id] = rows.map((r) => r.name);
    }
    return { accounts, memberships, departments, loaded, managedDepartmentNames: managed, now: new Date() };
  });
}

/** What main() runs, so tests exercise the real composition path. */
export function run(prisma: PrismaService, options: ReconcileOptions) {
  const authz = composeAuthorization(prisma);
  return reconcile(() => loadSnapshot(prisma, authz), authz, options);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  assertReconcileTarget(process.env.DATABASE_URL ?? ''); // loopback, or the named non-production host (see assertReconcileTarget)
  const prisma = new PrismaService();
  try {
    const report = await run(prisma, options);
    console.log(JSON.stringify(report, null, 2));
    if (report.failed || (options.apply && (report.blockers.length || report.counts.blocked))) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) main().catch((error) => { console.error(`PROFILE RECONCILE FAILED: ${String(error?.message ?? error).split('\n')[0].slice(0, 200)}`); process.exit(1); });
