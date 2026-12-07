/**
 * Sales CRM membership reconciliation — PLAN / DRY RUN.
 *
 * STRICTLY READ ONLY: runs inside a READ ONLY transaction, refuses every mutation-looking flag, refuses a non-loopback database
 * unless the separate remote approval is supplied, and never prints credentials, hashes or connection details.
 * Each approved person is matched by their EXACT email, compared lower-cased (the stored account keeps its own spelling). There
 * is no name matching and no partial matching. A person with no Apex account is reported as "pending onboarding"; no user is
 * ever invented. Writing is done only by sales-crm-membership-reconcile.ts, through the audited membership service.
 *
 *   npx ts-node --transpile-only scripts/sales-crm-membership-dry-run.ts [--json]
 */
import { PrismaClient } from '@prisma/client';

const FORBIDDEN = ['--apply', '--write', '--fix', '--update', '--commit', '--execute'];

export interface Target {
  crmName: string;
  /** Exact Apex account email (compared lower-cased). */
  email: string;
  /** Canonical Apex department name (CRM department/scope), or null for company-wide. */
  crmDepartment: 'Sales & Delivery' | 'Corporate Training' | null;
  /** Authority is never taken from this; it is only a sanity check against the account's real role. */
  expectedRole?: 'ADMIN' | 'SUPER_ADMIN';
  /** No Apex account exists yet and none may be created here. Reported as unresolved until approved onboarding happens. */
  pendingOnboarding?: boolean;
  /** Never set a CRM display-name override: the CRM shows the account's real Apex name. */
  useApexName?: boolean;
}

/**
 * The approved Sales CRM administrator (2026-11-25: Guru Thanumoorthy replaced subrat@technoedgels.com). Compared lower-cased.
 * It is also the default audit actor of the CRM membership, access-profile, onboarding and reactivation tools.
 */
export const APPROVED_CRM_ADMINISTRATOR_EMAIL = 'guru.thanumoorthy@technoedgels.com';

export const TARGETS: Target[] = [
  { crmName: 'Gunjan Ranglani', email: 'gunjan.ranglani@technoedgels.com', crmDepartment: 'Sales & Delivery', pendingOnboarding: true }, // no account on staging (2026-11-25)
  { crmName: 'Harshal Tilekar', email: 'harshal.tilekar@technoedgels.com', crmDepartment: 'Sales & Delivery' },
  { crmName: 'Mitali Kamble', email: 'mitali.kamble@technoedgels.com', crmDepartment: 'Sales & Delivery', pendingOnboarding: true },
  { crmName: 'Sumedh Sadaphal', email: 'sumedh.sadaphal@technoedgels.com', crmDepartment: 'Sales & Delivery' },
  { crmName: 'Sushant Gire', email: 'sushant.gire@technoedgels.com', crmDepartment: 'Sales & Delivery' },
  { crmName: 'Tejas Kadam', email: 'tejas.kadam@technoedgels.com', crmDepartment: 'Sales & Delivery' },
  { crmName: 'Ajay Singh', email: 'ajay.singh@technoedgels.com', crmDepartment: 'Corporate Training' },
  { crmName: 'Krunal Mehta', email: 'krunal.mehta@technoedgels.com', crmDepartment: 'Corporate Training' },
  { crmName: 'Snehal Pokharkar', email: 'snehal.p@technoedgels.com', crmDepartment: 'Sales & Delivery' },
  { crmName: 'Vaishnavi Bhandarkawthekar', email: 'vaishnavi@technoedgels.com', crmDepartment: 'Corporate Training' },
  { crmName: 'Pavan Lalwani', email: 'pavan.lalwani@technoedgels.com', crmDepartment: null, expectedRole: 'ADMIN' },
  { crmName: 'Guru Thanumoorthy', email: APPROVED_CRM_ADMINISTRATOR_EMAIL, crmDepartment: null, expectedRole: 'SUPER_ADMIN', useApexName: true },
];

/** The one documented reason written to every audit row this reconciliation creates. */
export const RECONCILIATION_REASON = 'Sales CRM membership reconciliation: approved allowlist (2026-11)';
/** The reason on a MEMBER_UPDATED row when an existing ACTIVE member's CRM presentation or department is aligned (no new membership). */
export const ALIGNMENT_REASON = 'Align Sales CRM department with the approved Apex department change.';
export const RECONCILIATION_REMOVAL_REASON = 'Sales CRM membership reconciliation: not on the approved allowlist (2026-11)';

const norm = (v: string | null | undefined) => (v ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

export interface UserRow { id: string; name: string; email: string; isActive: boolean; isSystemAccount: boolean; employmentState: string | null; role: string | null; department: string | null }
export interface MemberRow { userId: string; state: string; reason: string | null; displayName?: string | null; departmentId?: string | null; roleLabel?: string | null }
export interface DryRunInput {
  users: UserRow[];
  departments: Array<{ id: string; name: string; salesCrmDefaultAccess: boolean }>;
  membershipTableExists: boolean;
  existingMembers: MemberRow[];
}

export const isLoopback = (host: string) => ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host);

export const hostOf = (url: string) => { try { return new URL(url).hostname; } catch { return ''; } };

/** The production Render database (internal and external host names both start with its id). Never a reconciliation target here. */
export const PRODUCTION_DATABASE_HOST_PREFIXES: ReadonlyArray<string> = ['dpg-d8259omk1jcs73e37fbg-a'];
export const REMOTE_WRITE_APPROVAL_VARIABLE = 'SALES_CRM_RECONCILE_REMOTE_WRITE_APPROVAL';

/**
 * Target check for the membership and access-profile reconciliation tools (2026-11-25: staging had never been reconciled, so
 * its approved people had no membership). A loopback database is always allowed. A remote database is allowed only when the
 * operator names that exact host in SALES_CRM_RECONCILE_REMOTE_WRITE_APPROVAL=approved-write:<host> (separate from the read-only
 * approval), and the production database is refused whatever the variable says. Dry run stays the default; nothing here prints a
 * credential or connection string.
 */
export function assertReconcileTarget(databaseUrl: string, env: NodeJS.ProcessEnv = process.env): { host: string; local: boolean } {
  const host = hostOf(databaseUrl);
  if (!host) throw new Error('DATABASE_URL is missing or unreadable; refusing.');
  if (isLoopback(host)) return { host, local: true };
  if (PRODUCTION_DATABASE_HOST_PREFIXES.some((prefix) => host.startsWith(prefix))) throw new Error('This is the production database; this tool refuses it.');
  if (env[REMOTE_WRITE_APPROVAL_VARIABLE] !== `approved-write:${host}`) {
    throw new Error(`DATABASE_URL is not a loopback database; a remote run needs ${REMOTE_WRITE_APPROVAL_VARIABLE}=approved-write:<that exact host>.`);
  }
  return { host, local: false };
}

/** Reads everything the plan needs inside a READ ONLY transaction. */
export async function loadSnapshot(prisma: PrismaClient): Promise<DryRunInput> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    const users = await tx.$queryRawUnsafe<UserRow[]>(`
      SELECT u.id, u.name, u.email, u."isActive", u."isSystemAccount", u."employmentState"::text AS "employmentState",
             r.name AS role, d.name AS department
      FROM users u LEFT JOIN roles r ON r.id = u."roleId" LEFT JOIN departments d ON d.id = u."departmentId"`);
    const departments = await tx.$queryRawUnsafe<DryRunInput['departments']>('SELECT id, name, "salesCrmDefaultAccess" FROM departments');
    const tableRows = await tx.$queryRawUnsafe<Array<{ exists: boolean }>>(`SELECT to_regclass('public.sales_crm_members') IS NOT NULL AS exists`);
    const membershipTableExists = Boolean(tableRows[0]?.exists);
    const existingMembers = membershipTableExists
      ? await tx.$queryRawUnsafe<MemberRow[]>('SELECT "userId", state::text AS state, reason, "displayName", "departmentId", "roleLabel" FROM sales_crm_members')
      : [];
    return { users, departments, membershipTableExists, existingMembers };
  });
}

async function main() {
  const args = process.argv.slice(2);
  const bad = args.filter((a) => FORBIDDEN.includes(a));
  if (bad.length) throw new Error(`This script is read-only and refuses: ${bad.join(', ')}`);
  const host = hostOf(process.env.DATABASE_URL ?? '');
  const local = isLoopback(host);
  if (!local && process.env.SALES_CRM_RECONCILE_REMOTE_APPROVAL !== `approved:${host}`) {
    throw new Error('DATABASE_URL is not a loopback database; refusing (a remote read needs the separate approval variable).');
  }
  const prisma = new PrismaClient();
  try {
    console.log(JSON.stringify(analyse(await loadSnapshot(prisma), host, local), null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

/** Administrators the plan cannot do without: if one is not READY (or already an ACTIVE member) the apply is refused. */
const REQUIRED_ROLES = ['SUPER_ADMIN'];
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];
export const APPROVED_EMAILS: ReadonlySet<string> = new Set(TARGETS.map((t) => norm(t.email)));

/**
 * Pure and shared by the dry run and the apply script: the same rows in, the same plan out. Nothing is read or written here.
 *
 * Desired state is compared EXACTLY: a null desired display name or CRM department means "clear it", so a stale override
 * is planned for change rather than ignored. Every ACTIVE membership whose account email is outside the approved set (or whose
 * account is a system account) is planned for removal, whatever its original reason.
 */
export function analyse(result: DryRunInput, host: string, local: boolean) {
  const byEmail = new Map<string, UserRow[]>();
  for (const u of result.users) byEmail.set(norm(u.email), [...(byEmail.get(norm(u.email)) ?? []), u]);
  const emailDuplicates = [...byEmail.entries()].filter(([, rows]) => rows.length > 1).map(([email, rows]) => ({ email, count: rows.length }));

  const rows = TARGETS.map((target) => {
    const matches = byEmail.get(norm(target.email)) ?? [];
    const dept = target.crmDepartment ? result.departments.filter((d) => norm(d.name) === norm(target.crmDepartment)) : [];
    const account = matches.length === 1 ? matches[0] : null;
    let status: string;
    let action: string;
    if (matches.length === 0 && target.pendingOnboarding) { status = 'PENDING_ONBOARDING'; action = 'REPORT_ONLY: pending onboarding; no user, no membership, no email'; }
    else if (matches.length === 0) { status = 'NOT_FOUND'; action = 'STOP: no Apex account has this email; nothing is guessed'; }
    else if (matches.length > 1) { status = 'AMBIGUOUS'; action = 'STOP: more than one account matches this email; resolve manually'; }
    else if (matches[0].isSystemAccount) { status = 'SYSTEM_ACCOUNT'; action = 'STOP: system accounts cannot be members'; }
    else if (!matches[0].isActive || (matches[0].employmentState && matches[0].employmentState !== 'ACTIVE')) { status = 'GLOBALLY_INACTIVE'; action = 'DEFER: needs the approved Apex reactivation first; membership cannot be added until the account is active'; }
    else if (target.crmDepartment && dept.length !== 1) { status = 'DEPARTMENT_NOT_FOUND'; action = `STOP: expected exactly one department named "${target.crmDepartment}", found ${dept.length}`; }
    else { status = 'READY'; action = `UPSERT ACTIVE membership${target.crmDepartment ? `, CRM department "${target.crmDepartment}"` : ', company-wide (clear any CRM department)'}`; }

    const roleNote = account && target.expectedRole && account.role !== target.expectedRole ? `ROLE_MISMATCH(expected ${target.expectedRole}, actual ${account.role})` : null;
    // The desired state, exactly. null means "clear the override": the Apex name / Apex department / no label.
    const desired = {
      displayName: account && !target.useApexName && norm(target.crmName) !== norm(account.name) ? target.crmName : null,
      departmentId: target.crmDepartment && dept.length === 1 ? dept[0].id : null,
      roleLabel: null as string | null,
    };
    const existing = account ? result.existingMembers.find((m) => m.userId === account.id) : undefined;
    const alreadyCurrent = Boolean(existing && existing.state === 'ACTIVE'
      && (existing.displayName ?? null) === desired.displayName
      && (existing.departmentId ?? null) === desired.departmentId
      && (existing.roleLabel ?? null) === desired.roleLabel);
    return {
      crmName: target.crmName,
      requestedEmail: norm(target.email),
      status,
      action,
      roleNote,
      required: Boolean(target.expectedRole && REQUIRED_ROLES.includes(target.expectedRole)),
      willChange: status === 'READY' && !roleNote && !alreadyCurrent,
      account: account ? { id: account.id, apexName: account.name, email: account.email, globalActive: account.isActive, employmentState: account.employmentState, globalRole: account.role, globalDepartment: account.department } : null,
      candidateCount: matches.length,
      crmDisplayName: desired.displayName,
      crmDepartment: target.crmDepartment ?? 'company-wide',
      crmDepartmentId: desired.departmentId,
      desired,
      existingMembership: existing ? { state: existing.state, displayName: existing.displayName ?? null, departmentId: existing.departmentId ?? null, roleLabel: existing.roleLabel ?? null } : null,
      globalDepartmentUnchanged: true,
    };
  });

  const usable = (r: (typeof rows)[number]) => r.status === 'READY' && !r.roleNote && r.account;
  const userById = new Map(result.users.map((u) => [u.id, u]));

  // ACTIVE memberships outside the approved set, whatever their reason. A system account is never an allowed member.
  const removals = result.existingMembers
    .filter((m) => m.state === 'ACTIVE')
    .map((m) => ({ m, u: userById.get(m.userId) }))
    .filter(({ u }) => !u || !APPROVED_EMAILS.has(norm(u.email)) || u.isSystemAccount)
    .map(({ m, u }) => ({ userId: m.userId, apexName: u?.name ?? null, email: u ? norm(u.email) : null, globalRole: u?.role ?? null, originalReason: m.reason, isAdmin: ADMIN_ROLES.includes(u?.role ?? ''), systemAccount: Boolean(u?.isSystemAccount), effect: 'membership set to REMOVED (history kept); global Apex account, role and department untouched' }));
  const removalIds = new Set(removals.map((r) => r.userId));

  // Final expected ACTIVE members: today's ACTIVE rows that stay, plus every approved person who will be added.
  const finalIds = new Set<string>([
    ...result.existingMembers.filter((m) => m.state === 'ACTIVE' && !removalIds.has(m.userId)).map((m) => m.userId),
    ...rows.filter(usable).map((r) => r.account!.id),
  ]);
  const finalAdmins = [...finalIds].filter((id) => { const u = userById.get(id); return u && u.isActive && !u.isSystemAccount && ADMIN_ROLES.includes(u.role ?? ''); });

  const blockers: string[] = [];
  for (const r of rows) {
    if (['AMBIGUOUS', 'SYSTEM_ACCOUNT', 'DEPARTMENT_NOT_FOUND', 'NOT_FOUND'].includes(r.status)) blockers.push(`${r.crmName}: ${r.status} (${r.action})`);
    if (r.roleNote) blockers.push(`${r.crmName}: ${r.roleNote}`);
    if (r.required && !usable(r) && !(r.existingMembership?.state === 'ACTIVE' && r.account?.globalActive)) blockers.push(`${r.crmName}: required administrator is not available (${r.status})`);
  }
  if (emailDuplicates.length) blockers.push(`accounts that differ only by email case: ${emailDuplicates.map((d) => d.email).join(', ')}`);
  if (!result.membershipTableExists) blockers.push('sales_crm_members does not exist; the migration chain has not run');
  if (finalAdmins.length === 0) blockers.push('the result would leave no active administrator member');

  return {
    database: { host, local, membershipTableExists: result.membershipTableExists },
    existingMembershipRows: result.existingMembers.map((m) => ({ userId: m.userId, state: m.state, reason: m.reason })),
    emailCaseDuplicates: emailDuplicates,
    approvedAdditionsOrUpdates: rows.filter((r) => r.willChange).map((r) => r.crmName),
    approvedAlreadyCurrent: rows.filter((r) => usable(r) && !r.willChange).map((r) => r.crmName),
    globallyInactiveDeferred: rows.filter((r) => r.status === 'GLOBALLY_INACTIVE').map((r) => r.crmName),
    pendingOnboarding: rows.filter((r) => r.status === 'PENDING_ONBOARDING').map((r) => r.crmName),
    nonApprovedActiveMembershipsToRemove: removals,
    blockers,
    finalExpectedActiveMembers: finalIds.size,
    totals: {
      approvedPeople: TARGETS.length,
      planned: rows.filter((r) => r.willChange).length,
      alreadyCurrent: rows.filter((r) => usable(r) && !r.willChange).length,
      deferred: rows.filter((r) => r.status === 'GLOBALLY_INACTIVE').length,
      unresolved: rows.filter((r) => ['PENDING_ONBOARDING', 'NOT_FOUND'].includes(r.status)).length,
      toRemove: removals.length,
      blocked: blockers.length,
      finalExpectedActiveMembers: finalIds.size,
      usersWhoseGlobalFieldsWouldChange: 0,
    },
    rows,
  };
}

if (require.main === module) main().catch((error) => { console.error(`DRY RUN FAILED: ${error.message}`); process.exit(1); });
