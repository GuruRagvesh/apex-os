/**
 * Sales CRM onboarding runner for one approved person (TARGET below). LOCAL DATABASE ONLY.
 *
 * DRY RUN IS THE DEFAULT. Nothing is written unless --apply is passed.
 *
 *   npx ts-node --transpile-only scripts/sales-crm-mitali-onboarding.ts            # read-only plan
 *   npx ts-node --transpile-only scripts/sales-crm-mitali-onboarding.ts --apply    # write (after approval)
 *
 * Approved target (everything else is fixed in code; there is no flag for it):
 *   the TARGET email and name, EMPLOYEE, Sales & Delivery, joining date 2026-11-23, attendance effective
 *   2026-11-23 (open-ended), no reporting manager, no team, ACTIVE CRM membership (Sales & Delivery), one DERIVED profile with
 *   PRE_SALES only (no scope, overrides, grants, denies or dates), scope OWN (role-derived). No historical record is migrated.
 *
 * Canonical services only (no direct Prisma writes for business records):
 *   1. UsersService.create({ inviteFirst: true })           account, employee id (apex_assign_employee_id), employment period,
 *                                                           attendance profile. Credential = random hash nobody knows; setup is
 *                                                           required; NO invitation row, token, email or notification is created here.
 *   2. SalesCrmAuthorizationService.validateForRole + applyInTx   the DERIVED PRE_SALES profile (the same function update() and Create
 *                                                           User use; audited PROFILE_CREATED). update() itself is NOT used because it
 *                                                           also records an access-state row, which would arm the reconciler early.
 *   3. SalesCrmMembershipService.upsert                     the ACTIVE membership (audited MEMBER_ADDED).
 *   4. SalesCrmAuthorizationService.recordState             the access baseline, written LAST. Until then no access-state row exists,
 *                                                           and the 10-minute access reconciler (the only background job that sends
 *                                                           access-change messages) records a silent baseline when it finds no row.
 *
 * Safety:
 * - Refuses every non-loopback DATABASE_URL (dry run included), with no bypass. Accepts and prints no credentials.
 * - Exact normalized email only. Blocks on any exact-email account that is not exactly what this runner would create, and on any
 *   credible duplicate identity (same first name or a first-name email). A surname-only match is reported, not blocked.
 * - Blocks on a missing or ambiguous role, department or attendance default, on a joining date that is not today or the next
 *   couple of days back (so no retrospective absence/LWP can be generated), and on a date in the future (the account would not be
 *   active).
 * - Idempotent and resumable: each step is performed only if its result is not already present; a complete state plans zero writes.
 * - No email, notification, push or realtime message: every outbound provider setting is blanked, no optional notifier is wired,
 *   and the authorization update runs with notify:false. Apply also refuses to start within 30 seconds of the access-reconciler tick.
 * - Never prints a password, hash, digest or token. The standalone CRM and its passwords are never read.
 */
import { ConfigService } from '@nestjs/config';
import { TVAService } from '../src/common/services/tva.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { UsersService } from '../src/modules/core/users/users.service';
import { SalesCrmAuthorizationService } from '../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { SalesCrmMembershipService } from '../src/modules/business/sales-crm/access/sales-crm-membership.service';
import { composeUsersService } from './sales-crm-reactivate-runner';
import { composeAuthorization } from './sales-crm-access-profile-reconcile';
import { APPROVED_CRM_ADMINISTRATOR_EMAIL, hostOf, isLoopback } from './sales-crm-membership-dry-run';

export const TARGET = {
  email: 'mitali.kamble@technoedgels.com',
  name: 'Mitali Kamble',
  role: 'EMPLOYEE',
  department: 'Sales & Delivery',
  joiningDate: '2026-11-23',
  functions: ['PRE_SALES'],
} as const;
export const ONBOARDING_REASON = 'Sales CRM onboarding: Mitali Kamble (EMPLOYEE, Sales & Delivery, PRE_SALES) approved 2026-11-23';
const DEFAULT_ACTOR_EMAIL = APPROVED_CRM_ADMINISTRATOR_EMAIL;
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];
const MAX_DAYS_AFTER_JOINING = 2; // the 3-day unreported-absence rule cannot be triggered by days before she was tracked

export interface Options { apply: boolean; actorEmail: string }
export function parseArgs(argv: string[]): Options {
  const options: Options = { apply: false, actorEmail: DEFAULT_ACTOR_EMAIL };
  for (const arg of argv) {
    if (arg === '--apply') options.apply = true;
    else if (arg === '--json') continue;
    else if (arg.startsWith('--actor-email=')) options.actorEmail = arg.slice('--actor-email='.length).trim().toLowerCase();
    else throw new Error(`Unknown or refused option: ${/pass|secret|token|key|remote|prod|date|role|dept|manager|team/i.test(arg) ? '(refused option)' : arg}`);
  }
  return options;
}
export function assertLoopbackDatabase(databaseUrl: string): string {
  const host = hostOf(databaseUrl);
  if (!host) throw new Error('DATABASE_URL is missing or unreadable; refusing.');
  if (!isLoopback(host)) throw new Error('DATABASE_URL is not a loopback database; this runner is local-only and refuses it.');
  return host;
}

export interface Account {
  id: string; email: string; name: string; isActive: boolean; isSystemAccount: boolean; employmentState: string | null; passwordSetupRequired: boolean; mustChangePassword: boolean;
  role: string | null; department: string | null; joiningDate: string | null; reportingManager: string | null; employeeId: string | null;
}
export interface Candidate { id: string; name: string; emailLocal: string; domain: string; isActive: boolean; role: string | null; department: string | null }
export interface Existing {
  employmentPeriods: Array<{ startDate: string; endDate: string | null; startReason: string | null }>;
  attendanceProfiles: Array<{ effectiveFrom: string; effectiveTo: string | null; category: string; attendanceRequired: boolean; reportingManagerId: string | null; hasShift: boolean; hasLeave: boolean; hasHoliday: boolean; hasWeeklyOff: boolean }>;
  teamMemberships: number; ledTeams: number; invitations: number; setupIssues: number;
  membership: { state: string; departmentName: string | null } | null;
  profile: { mode: string; functions: string[]; scopeLevel: string | null; scopeDepartments: number; scopeTeams: number; overrides: number; startsAt: string | null; expiresAt: string | null; endedAt: string | null } | null;
}
export interface Defaults { ok: boolean; reasons: string[]; shift?: string; leavePolicy?: string; holidayCalendar?: string; weeklyOff?: string }
export interface Snapshot {
  today: string;
  actor: { id: string; email: string; isActive: boolean; isSystemAccount: boolean; role: string | null; membershipActive: boolean } | null;
  exact: Account[];
  duplicates: Candidate[];
  surnameOnly: Candidate[];
  roles: Array<{ id: string; name: string }>;
  departments: Array<{ id: string; name: string }>;
  existing: Existing | null;
  defaults: Defaults;
  employeeId: { nextNumber: number | null; allocations: number };
  /** Whether an access-state row already exists for her (it would arm the reconciler before the final baseline). */
  accessStateExists?: boolean;
}

export type StepName = 'CREATE_ACCOUNT' | 'CREATE_PROFILE' | 'ADD_MEMBERSHIP' | 'RECORD_ACCESS_BASELINE';
export interface Plan {
  status: 'FRESH' | 'RESUME' | 'COMPLETE' | 'BLOCKED';
  blockers: string[]; informational: string[]; steps: StepName[]; present: string[];
  rows: Array<{ table: string; action: 'INSERT'; detail: string }>;
  expectedAudit: Array<{ store: string; action: string; count: number }>;
  attendance: Defaults & { effectiveFrom: string; open: true; retrospectiveDays: number };
  employeeId: Snapshot['employeeId'] & { format: string };
  /** Always zero: this runner never plans any of these. */
  notPlanned: { invitationRows: 0; invitationTokens: 0; emails: 0; notifications: 0; pushMessages: 0; realtimeMessages: 0; reportingManager: false; team: false; historicalRecords: 0 };
}

const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Pure: the same snapshot in, the same plan out. Dry run and apply share it. */
export function plan(s: Snapshot): Plan {
  const blockers: string[] = [];
  const informational: string[] = [];
  const present: string[] = [];
  const retrospectiveDays = Math.max(0, days(TARGET.joiningDate, s.today));

  if (s.today < TARGET.joiningDate) blockers.push(`today (${s.today}) is before the joining date ${TARGET.joiningDate}: the account would be SCHEDULED_TO_JOIN, not active`);
  if (retrospectiveDays > MAX_DAYS_AFTER_JOINING) blockers.push(`${retrospectiveDays} days have passed since ${TARGET.joiningDate}: the 3-day unreported-absence rule could charge days before she was tracked`);
  if (!s.actor) blockers.push('actor did not resolve to exactly one account');
  else {
    if (!s.actor.isActive || s.actor.isSystemAccount || !ADMIN_ROLES.includes(s.actor.role ?? '')) blockers.push('actor must be an active ADMIN or SUPER_ADMIN account');
    if (!s.actor.membershipActive) blockers.push('actor must be an ACTIVE Sales CRM member');
  }
  const roles = s.roles.filter((r) => r.name === TARGET.role);
  const departments = s.departments.filter((d) => d.name === TARGET.department);
  if (roles.length !== 1) blockers.push(`role ${TARGET.role}: expected exactly one, found ${roles.length}`);
  if (departments.length !== 1) blockers.push(`department "${TARGET.department}": expected exactly one, found ${departments.length}`);
  if (s.duplicates.length) blockers.push(`credible duplicate identity: ${s.duplicates.map((d) => `${d.name} <${d.emailLocal}@${d.domain}> (${d.isActive ? 'active' : 'inactive'})`).join('; ')}`);
  for (const c of s.surnameOnly) informational.push(`surname-only match, not a duplicate: ${c.name} (${c.role}, ${c.department}, ${c.isActive ? 'active' : 'inactive'})`);
  if (!s.defaults.ok) blockers.push(`attendance defaults not cleanly resolved for ${TARGET.joiningDate}: ${s.defaults.reasons.join(', ') || 'unavailable'}`);

  const steps: StepName[] = [];
  if (s.exact.length > 1) blockers.push(`ambiguous identity: ${s.exact.length} accounts match the email`);
  const account = s.exact.length === 1 ? s.exact[0] : null;

  if (!account) {
    steps.push('CREATE_ACCOUNT', 'CREATE_PROFILE', 'ADD_MEMBERSHIP', 'RECORD_ACCESS_BASELINE');
  } else {
    const mismatches: string[] = [];
    const e = s.existing;
    const check = (ok: boolean, what: string) => { if (!ok) mismatches.push(what); };
    check(!account.isSystemAccount, 'is a system account');
    check(account.name === TARGET.name, 'name differs');
    check(account.role === TARGET.role, `role is ${account.role}`);
    check(account.department === TARGET.department, `department is ${account.department}`);
    check(account.isActive === true, 'account is not active');
    check(account.employmentState === 'ACTIVE', `employment state is ${account.employmentState}`);
    check(account.passwordSetupRequired === true, 'password setup is not required (a credential may already exist)');
    check(account.mustChangePassword === false, 'must-change-password is set');
    check(account.joiningDate === TARGET.joiningDate, `joining date is ${account.joiningDate}`);
    check(!account.reportingManager, 'a reporting manager is set');
    check(/^TE-[1-9][0-9]{0,8}$/.test(account.employeeId ?? ''), 'employee id is missing or not canonical');
    if (!e) mismatches.push('related records could not be read');
    else {
      check(e.employmentPeriods.length === 1 && e.employmentPeriods[0].startDate === TARGET.joiningDate && e.employmentPeriods[0].endDate === null && e.employmentPeriods[0].startReason === 'NEW_HIRE', `employment periods are not exactly one open NEW_HIRE from ${TARGET.joiningDate} (found ${e.employmentPeriods.length})`);
      const ap = e.attendanceProfiles;
      check(ap.length === 1 && ap[0].effectiveFrom === TARGET.joiningDate && ap[0].effectiveTo === null && ap[0].category === 'REGULAR_EMPLOYEE' && ap[0].attendanceRequired && !ap[0].reportingManagerId && ap[0].hasShift && ap[0].hasLeave && ap[0].hasHoliday && ap[0].hasWeeklyOff, `attendance profiles are not exactly one open REGULAR_EMPLOYEE profile from ${TARGET.joiningDate} with complete defaults (found ${ap.length})`);
      check(e.teamMemberships === 0 && e.ledTeams === 0, 'a team relationship exists');
      check(e.invitations === 0, `${e.invitations} invitation row(s) exist; this runner never issues one`);
      check(e.setupIssues === 0, `${e.setupIssues} open setup issue(s) exist`);
      if (e.membership) {
        check(e.membership.state === 'ACTIVE' && e.membership.departmentName === TARGET.department, `membership is ${e.membership.state} in ${e.membership.departmentName}`);
        if (!mismatches.length) present.push('ADD_MEMBERSHIP');
      } else if (!mismatches.length) steps.push('ADD_MEMBERSHIP');
      if (e.profile) {
        const exact = e.profile.mode === 'DERIVED' && !e.profile.endedAt && !e.profile.scopeLevel && !e.profile.scopeDepartments && !e.profile.scopeTeams && !e.profile.overrides && !e.profile.startsAt && !e.profile.expiresAt && e.profile.functions.length === 1 && e.profile.functions[0] === 'PRE_SALES';
        check(exact, 'the CRM profile is not exactly a live DERIVED PRE_SALES profile with no scope, overrides or dates');
        if (exact) present.push('CREATE_PROFILE');
      } else if (!mismatches.length) steps.push('CREATE_PROFILE');
    }
    if (mismatches.length) blockers.push(`existing account is not exactly what this runner would create: ${mismatches.join('; ')}`);
    else {
      present.unshift('CREATE_ACCOUNT');
      if (steps.length) steps.push('RECORD_ACCESS_BASELINE');
    }
  }

  const rows: Plan['rows'] = [];
  if (steps.includes('CREATE_ACCOUNT')) {
    rows.push(
      { table: 'users', action: 'INSERT', detail: `${TARGET.name} <${TARGET.email}>, ${TARGET.role}, ${TARGET.department}, joining ${TARGET.joiningDate}, ACTIVE, passwordSetupRequired=true, mustChangePassword=false, random unknown credential (hash only), no reporting manager` },
      { table: 'employee_id_allocations', action: 'INSERT', detail: `one GENERATED allocation via apex_assign_employee_id; users.employeeId = TE-${s.employeeId.nextNumber ?? '?'} (the sequence number is consumed even if the transaction later rolls back)` },
      { table: 'employment_periods', action: 'INSERT', detail: `NEW_HIRE, start ${TARGET.joiningDate}, open-ended` },
      { table: 'employee_attendance_profiles', action: 'INSERT', detail: `REGULAR_EMPLOYEE, required, effective ${TARGET.joiningDate}, open-ended, defaults: shift ${s.defaults.shift ?? '?'}, leave policy ${s.defaults.leavePolicy ?? '?'}, holiday calendar ${s.defaults.holidayCalendar ?? '?'}, weekly off ${s.defaults.weeklyOff ?? '?'}` },
    );
  }
  if (steps.includes('CREATE_PROFILE')) rows.push({ table: 'sales_crm_access_profiles + sales_crm_access_functions', action: 'INSERT', detail: 'mode DERIVED, scope none, no overrides, no dates; one function row: PRE_SALES' });
  if (steps.includes('ADD_MEMBERSHIP')) rows.push({ table: 'sales_crm_members', action: 'INSERT', detail: `ACTIVE, CRM department ${TARGET.department}, no display name, no role label` });
  if (steps.includes('RECORD_ACCESS_BASELINE')) rows.push({ table: 'sales_crm_access_states', action: 'INSERT', detail: 'bookkeeping baseline (no message)' });

  const expectedAudit: Plan['expectedAudit'] = [];
  if (steps.includes('CREATE_ACCOUNT')) expectedAudit.push({ store: 'operational_events', action: 'USER_CREATED', count: 1 });
  if (steps.includes('CREATE_PROFILE')) expectedAudit.push({ store: 'sales_crm_access_audits', action: 'PROFILE_CREATED', count: 1 });
  if (steps.includes('ADD_MEMBERSHIP')) expectedAudit.push({ store: 'sales_crm_access_audits', action: 'MEMBER_ADDED', count: 1 });

  if (s.accessStateExists && steps.some((x) => x === 'CREATE_PROFILE' || x === 'ADD_MEMBERSHIP')) informational.push('an access-state row already exists for her (a background tick ran earlier): the final baseline is written within milliseconds, and the tick-window guard still applies');
  const status: Plan['status'] = blockers.length ? 'BLOCKED' : steps.length === 0 ? 'COMPLETE' : account ? 'RESUME' : 'FRESH';
  return {
    status, blockers, informational, steps: blockers.length ? [] : steps, present, rows: blockers.length ? [] : rows, expectedAudit: blockers.length ? [] : expectedAudit,
    attendance: { ...s.defaults, effectiveFrom: TARGET.joiningDate, open: true, retrospectiveDays },
    employeeId: { ...s.employeeId, format: 'TE-<n> from employee_id_te_seq; n is consumed on allocation' },
    notPlanned: { invitationRows: 0, invitationTokens: 0, emails: 0, notifications: 0, pushMessages: 0, realtimeMessages: 0, reportingManager: false, team: false, historicalRecords: 0 },
  };
}

/** The access reconciler runs at minutes 0,10,20,... in either clock. Stay 30 seconds clear of a tick. */
export function nearReconcilerTick(now: Date): boolean {
  const minute = now.getUTCMinutes() % 10;
  const second = now.getUTCSeconds();
  return (minute === 9 && second >= 30) || (minute === 0 && second <= 30);
}

export interface Services {
  users: Pick<UsersService, 'create'>;
  authz: Pick<SalesCrmAuthorizationService, 'validateForRole' | 'applyInTx' | 'recordState' | 'snapshot' | 'now'>;
  members: Pick<SalesCrmMembershipService, 'upsert'>;
  /** One database transaction, for the canonical applyInTx. */
  transact: <T>(fn: (tx: any) => Promise<T>) => Promise<T>;
}
export interface Report {
  mode: 'DRY_RUN' | 'APPLY'; plan: Plan; completed: StepName[]; failed: { step: StepName; message: string } | null; notAttempted: StepName[]; userId: string | null;
}

export async function onboard(load: () => Promise<Snapshot>, services: Services, options: Options, now: () => Date = () => new Date()): Promise<Report> {
  const snapshot = await load();
  const p = plan(snapshot);
  const report: Report = { mode: options.apply ? 'APPLY' : 'DRY_RUN', plan: p, completed: [], failed: null, notAttempted: [...p.steps], userId: snapshot.exact.length === 1 ? snapshot.exact[0].id : null };
  if (!options.apply || p.status === 'BLOCKED' || p.status === 'COMPLETE') return report;
  if (nearReconcilerTick(now())) {
    report.plan = { ...p, blockers: [...p.blockers, 'too close to the access-reconciler tick (minutes ending in 9:30 to 0:30); retry in a minute'], status: 'BLOCKED', steps: [] };
    return report;
  }
  // Re-read the state immediately before the first write: if anything (including the next employee number) changed since planning, stop.
  const fresh = await load();
  const freshPlan = plan(fresh);
  if (freshPlan.status === 'BLOCKED' || JSON.stringify(freshPlan.steps) !== JSON.stringify(p.steps) || fresh.employeeId.nextNumber !== snapshot.employeeId.nextNumber) {
    report.plan = { ...p, blockers: [...p.blockers, ...(freshPlan.blockers.length ? freshPlan.blockers : ['the state or the next employee number changed between planning and applying; re-run the dry run'])], status: 'BLOCKED', steps: [] };
    return report;
  }
  const roleId = snapshot.roles.find((r) => r.name === TARGET.role)!.id;
  const department = snapshot.departments.find((d) => d.name === TARGET.department)!;
  const actorId = snapshot.actor!.id;
  const run = async (step: StepName, fn: () => Promise<void>) => {
    if (!p.steps.includes(step)) return true;
    try { await fn(); report.completed.push(step); report.notAttempted = report.notAttempted.filter((x) => x !== step); return true; }
    catch (error: any) { report.failed = { step, message: String(error?.message ?? error).split('\n')[0].slice(0, 200) }; return false; }
  };
  if (!(await run('CREATE_ACCOUNT', async () => {
    const created = await services.users.create({ name: TARGET.name, email: TARGET.email, password: null, roleId, departmentId: department.id, joiningDate: TARGET.joiningDate }, actorId, { inviteFirst: true });
    report.userId = created.id;
    const expected = `TE-${snapshot.employeeId.nextNumber}`;
    const issued = (created as any).employeeId as string | null;
    if (!/^TE-[1-9][0-9]{0,8}$/.test(issued ?? '') || issued !== expected) throw new Error(`EMPLOYEE_ID_UNEXPECTED: the canonical allocator issued ${issued ?? 'nothing'}, the plan expected ${expected}; stopping before any CRM step`);
  }))) return report;
  const userId = report.userId!;
  // Profile first (no membership yet, so access stays denied), membership last, so there is exactly one visible transition.
  if (!(await run('CREATE_PROFILE', async () => {
    const clean = await services.authz.validateForRole(roleId, { mode: 'DERIVED', functions: [...TARGET.functions], reason: ONBOARDING_REASON, expectedVersion: null });
    const now = services.authz.now();
    await services.transact((tx) => services.authz.applyInTx(tx, actorId, userId, clean, now, { expectedVersion: null }));
  }))) return report;
  if (!(await run('ADD_MEMBERSHIP', async () => { await services.members.upsert(actorId, userId, { departmentId: department.id, reason: ONBOARDING_REASON }); }))) return report;
  await run('RECORD_ACCESS_BASELINE', async () => { await services.authz.recordState(userId, await services.authz.snapshot(userId)); });
  return report;
}

/** Real dependency graph: no way to message anyone. */
export function compose(prisma: PrismaService): Services & { tva: TVAService } {
  const authz = composeAuthorization(prisma); // blanks outbound providers
  const users = composeUsersService(prisma);
  const tva = new TVAService(new ConfigService({}));
  return { users, authz, members: new SalesCrmMembershipService(prisma, tva), tva, transact: (fn) => prisma.$transaction((tx) => fn(tx)) };
}

const lower = (s: string) => s.toLowerCase();

export async function loadSnapshot(prisma: PrismaService, users: UsersService, actorEmail: string): Promise<Snapshot> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    const q = <T = any>(sql: string) => tx.$queryRawUnsafe<T[]>(sql);
    const accounts = await q<any>(`SELECT u.id, u.email, u.name, u."isActive", u."isSystemAccount", u."employmentState"::text AS "employmentState", u."passwordSetupRequired", u."mustChangePassword", r.name AS role, d.name AS department, u."joiningDate"::date::text AS "joiningDate", u."reportingManager", u."employeeId" FROM users u LEFT JOIN roles r ON r.id=u."roleId" LEFT JOIN departments d ON d.id=u."departmentId" WHERE lower(trim(u.email)) = '${TARGET.email}'`);
    const candidates = await q<any>(`SELECT u.id, u.name, split_part(u.email,'@',1) AS "emailLocal", split_part(u.email,'@',2) AS domain, u."isActive", r.name AS role, d.name AS department FROM users u LEFT JOIN roles r ON r.id=u."roleId" LEFT JOIN departments d ON d.id=u."departmentId" WHERE lower(trim(u.email)) <> '${TARGET.email}' AND (u.name ILIKE '%mitali%' OR u.email ILIKE '%mitali%' OR lower(split_part(u.name,' ',1)) IN ('mitali','mitalee','meetali','mitaly') OR u.name ILIKE '%kamble%' OR u.email ILIKE '%kamble%')`);
    const credible = (c: Candidate) => /mitali|mitalee|meetali|mitaly/.test(lower(`${c.name} ${c.emailLocal}`));
    const roles = await q<any>(`SELECT id, name FROM roles WHERE name = '${TARGET.role}'`);
    const departments = await q<any>(`SELECT id, name FROM departments WHERE name = '${TARGET.department}'`);
    const actors = await q<any>(`SELECT u.id, u.email, u."isActive", u."isSystemAccount", r.name AS role, EXISTS (SELECT 1 FROM sales_crm_members m WHERE m."userId"=u.id AND m.state='ACTIVE') AS "membershipActive" FROM users u LEFT JOIN roles r ON r.id=u."roleId" WHERE lower(u.email)='${lower(actorEmail)}'`);

    let existing: Existing | null = null;
    if (accounts.length === 1) {
      const id = accounts[0].id;
      const ep = await q<any>(`SELECT "startDate"::date::text AS "startDate", "endDate"::date::text AS "endDate", "startReason"::text AS "startReason" FROM employment_periods WHERE "userId"='${id}' ORDER BY "startDate"`);
      const ap = await q<any>(`SELECT "effectiveFrom"::date::text AS "effectiveFrom", "effectiveTo"::date::text AS "effectiveTo", category::text AS category, "attendanceRequired", "reportingManagerId", ("assignedShiftId" IS NOT NULL) AS "hasShift", ("assignedLeavePolicyId" IS NOT NULL) AS "hasLeave", ("assignedHolidayCalendarId" IS NOT NULL) AS "hasHoliday", ("assignedWeeklyOffPolicyId" IS NOT NULL) AS "hasWeeklyOff" FROM employee_attendance_profiles WHERE "userId"='${id}' ORDER BY "effectiveFrom"`);
      const one = async (sql: string) => (await q<any>(sql))[0];
      const membership = await one(`SELECT m.state::text AS state, d.name AS "departmentName" FROM sales_crm_members m LEFT JOIN departments d ON d.id=m."departmentId" WHERE m."userId"='${id}'`);
      const profileRow = await one(`SELECT p.id, p.mode::text AS mode, p."scopeLevel"::text AS "scopeLevel", p."startsAt"::text AS "startsAt", p."expiresAt"::text AS "expiresAt", p."endedAt"::text AS "endedAt" FROM sales_crm_access_profiles p WHERE p."userId"='${id}'`);
      let profile: Existing['profile'] = null;
      if (profileRow) {
        const fns = await q<any>(`SELECT function::text AS f FROM sales_crm_access_functions WHERE "profileId"='${profileRow.id}'`);
        const c = async (t: string) => (await one(`SELECT count(*)::int AS n FROM ${t} WHERE "profileId"='${profileRow.id}'`)).n as number;
        profile = { mode: profileRow.mode, functions: fns.map((f: any) => f.f), scopeLevel: profileRow.scopeLevel, scopeDepartments: await c('sales_crm_scope_departments'), scopeTeams: await c('sales_crm_scope_teams'), overrides: await c('sales_crm_action_overrides'), startsAt: profileRow.startsAt, expiresAt: profileRow.expiresAt, endedAt: profileRow.endedAt };
      }
      const n = async (sql: string) => (await one(sql)).n as number;
      existing = {
        employmentPeriods: ep, attendanceProfiles: ap, membership: membership ?? null, profile,
        teamMemberships: await n(`SELECT count(*)::int AS n FROM team_members WHERE "userId"='${id}'`), ledTeams: await n(`SELECT count(*)::int AS n FROM teams WHERE "teamLeadId"='${id}'`),
        invitations: await n(`SELECT count(*)::int AS n FROM user_invitations WHERE "userId"='${id}'`), setupIssues: await n(`SELECT count(*)::int AS n FROM user_setup_issues WHERE "userId"='${id}' AND status IN ('OPEN','ACKNOWLEDGED')`),
      };
    }

    // The same canonical attendance-default resolution UsersService.create uses, read inside this read-only transaction.
    let defaults: Defaults;
    try {
      const resolved: any = await (users as any).attendanceDefaultsForOnboarding(tx, new Date(`${TARGET.joiningDate}T00:00:00.000Z`));
      const d = resolved.defaults;
      defaults = d && !resolved.setupPending
        ? { ok: true, reasons: [], shift: d.shift?.id, leavePolicy: d.leavePolicy?.id, holidayCalendar: d.calendar?.id, weeklyOff: d.weeklyOff?.id }
        : { ok: false, reasons: resolved.reasonCodes ?? ['POLICY_BUNDLE_UNAVAILABLE'] };
    } catch (error: any) {
      defaults = { ok: false, reasons: [String(error?.message ?? error).split('\n')[0].slice(0, 120)] };
    }
    const accessStateExists = accounts.length === 1 ? ((await q<any>(`SELECT count(*)::int AS n FROM sales_crm_access_states WHERE "userId"='${accounts[0].id}'`))[0].n > 0) : false;
    const seq = (await q<any>(`SELECT last_value::bigint AS last_value, is_called FROM "employee_id_te_seq"`))[0];
    const alloc = (await q<any>(`SELECT count(*)::int AS n FROM employee_id_allocations`))[0];
    const company = new Intl.DateTimeFormat('en-CA', { timeZone: process.env.COMPANY_TIMEZONE || 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    return {
      today: company,
      actor: actors.length === 1 ? { id: actors[0].id, email: actors[0].email, isActive: actors[0].isActive, isSystemAccount: actors[0].isSystemAccount, role: actors[0].role, membershipActive: actors[0].membershipActive } : null,
      exact: accounts, duplicates: candidates.filter(credible), surnameOnly: candidates.filter((c: Candidate) => !credible(c)),
      roles, departments, existing, defaults, accessStateExists,
      employeeId: { nextNumber: seq ? Number(seq.last_value) + (seq.is_called ? 1 : 0) : null, allocations: alloc.n },
    } as Snapshot;
  });
}

export function run(prisma: PrismaService, options: Options) {
  const services = compose(prisma);
  return onboard(() => loadSnapshot(prisma, services.users as UsersService, options.actorEmail), services, options);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  assertLoopbackDatabase(process.env.DATABASE_URL ?? '');
  const prisma = new PrismaService();
  try {
    const report = await run(prisma, options);
    console.log(JSON.stringify(report, null, 2));
    if (report.failed || (options.apply && report.plan.status === 'BLOCKED')) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) main().catch((error) => { console.error(`MITALI ONBOARDING FAILED: ${String(error?.message ?? error).split('\n')[0].slice(0, 200)}`); process.exit(1); });
