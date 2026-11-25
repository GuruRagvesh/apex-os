/**
 * Reactivation runner for the two approved Sales CRM people. The plan is pure; execution runs the REAL UsersService.reactivate,
 * built by the runner's own composition function, over an in-memory database (only the database driver is replaced).
 */
import { PrismaService } from '../../src/prisma/prisma.service';
import { EmailService } from '../../src/modules/platform/email/email.service';
import { UsersService } from '../../src/modules/core/users/users.service';
import {
  AccountRow, LifecycleEvent, ProfileRow, RunnerOptions, Snapshot, TARGET_EMAILS,
  assertLoopbackDatabase, blankOutboundProviders, companyDateOf, composeUsersService, parseArgs, planReactivation, run,
} from '../../scripts/sales-crm-reactivate-runner';

const NOW = new Date();
const TODAY = companyDateOf(NOW.toISOString());
const addDays = (day: string, n: number) => { const d = new Date(`${day}T00:00:00.000Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const D60 = addDays(TODAY, -60);
const D40 = addDays(TODAY, -40);

const account = (email: string, over: Partial<AccountRow> = {}): AccountRow => ({
  id: `id-${email}`, email, name: email.split('@')[0], isActive: false, isSystemAccount: false, employmentState: null,
  scheduledActivationOn: null, joiningDate: null, lastWorkingDate: null, accessEndsAt: null, sessionsRevokedAt: null,
  mustChangePassword: false, role: 'EMPLOYEE', department: 'Corporate Training', ...over,
});
const SUBRAT = account('subrat@technoedgels.com', { isActive: true, employmentState: 'ACTIVE', role: 'SUPER_ADMIN', department: 'Company / Operations' });
const AJAY = () => account('ajay.singh@technoedgels.com');
const GUNJAN = () => account('gunjan.ranglani@technoedgels.com', { department: 'Sales & Delivery' });
const deactivation = (u: AccountRow, at: string): LifecycleEvent => ({ userId: u.id, action: 'USER_DEACTIVATED', timestamp: at });
const openProfile = (u: AccountRow, from = D60): ProfileRow => ({ userId: u.id, effectiveFrom: from, effectiveTo: null });

const snapshot = (over: Partial<Snapshot> = {}): Snapshot => {
  const a = AJAY(); const g = GUNJAN();
  return {
    users: [SUBRAT, a, g],
    events: [deactivation(a, `${D40}T11:57:27.294Z`), deactivation(g, `${D60}T13:05:00.358Z`)],
    runningOperations: [],
    profiles: [openProfile(a), openProfile(g)],
    today: TODAY,
    ...over,
  };
};
const options = (over: Partial<RunnerOptions> = {}): RunnerOptions => ({ execute: false, actorEmail: 'subrat@technoedgels.com', closeAttendanceAtDeactivation: false, acceptAttendanceExposure: false, ...over });
const nowIso = NOW.toISOString();
const target = (plan: ReturnType<typeof planReactivation>, email: string) => plan.targets.find((t) => t.email === email)!;

describe('reactivation runner — arguments and safety', () => {
  it('is a dry run by default and needs --execute to write', () => {
    expect(parseArgs([]).execute).toBe(false);
    expect(parseArgs(['--execute']).execute).toBe(true);
  });
  it('accepts no credentials, remote or unknown flags, and never echoes them', () => {
    expect(() => parseArgs(['--password=hunter2'])).toThrow(/refused option/);
    expect(() => parseArgs(['--password=hunter2'])).not.toThrow(/hunter2/);
    expect(() => parseArgs(['--allow-remote'])).toThrow(/refused option/);
    expect(() => parseArgs(['--email=someone@x.com'])).toThrow(/Unknown/);
  });
  it('the two attendance options are mutually exclusive', () => {
    expect(() => parseArgs(['--close-attendance-at-deactivation', '--accept-attendance-exposure'])).toThrow(/one attendance option/);
  });
  it('only the two approved accounts can ever be targeted', () => {
    expect([...TARGET_EMAILS]).toEqual(['ajay.singh@technoedgels.com', 'gunjan.ranglani@technoedgels.com']);
  });
  it('is local-only: every non-loopback database is refused whatever the environment says', () => {
    expect(assertLoopbackDatabase('postgresql://u:p@127.0.0.1:5433/db')).toBe('127.0.0.1');
    process.env.SALES_CRM_RECONCILE_REMOTE_APPROVAL = 'approved:db.example.com';
    try { expect(() => assertLoopbackDatabase('postgresql://u:p@db.example.com/db')).toThrow(/not a loopback/); } finally { delete process.env.SALES_CRM_RECONCILE_REMOTE_APPROVAL; }
    let message = '';
    try { assertLoopbackDatabase('postgresql://user:SECRETPASS@db.example.com/db'); } catch (e: any) { message = e.message; }
    expect(message).not.toMatch(/SECRETPASS|user/);
  });
  it('builds the real UsersService with every outbound provider blanked, so no external message can be sent', () => {
    process.env.RESEND_API_KEY = 're_fake'; process.env.RESEND_FROM_EMAIL = 'x@example.com'; process.env.MICROSOFT_CLIENT_SECRET = 'fake';
    const prisma = new PrismaService();
    const users = composeUsersService(prisma);
    expect(users).toBeInstanceOf(UsersService);
    expect(process.env.RESEND_API_KEY).toBeUndefined();
    expect(process.env.MICROSOFT_CLIENT_SECRET).toBeUndefined();
    expect((users as any).emailService).toBeInstanceOf(EmailService);
    expect((users as any).emailService.resendClient).toBeFalsy();
    // the optional collaborators that could notify or push are deliberately absent
    expect((users as any).setupIssues).toBeFalsy();
    expect((users as any).gateway).toBeFalsy();
    expect((users as any).capabilities).toBeFalsy();
    blankOutboundProviders();
  });
});

describe('reactivation runner — plan (field by field)', () => {
  it('lists exactly the fields the approved workflow changes, and what stays', () => {
    const plan = planReactivation(snapshot(), options(), nowIso);
    const ajay = target(plan, 'ajay.singh@technoedgels.com');
    expect(ajay.status).toBe('READY');
    expect(ajay.changes.map((c) => c.field)).toEqual(['isActive', 'employmentState', 'sessionsRevokedAt', 'operational_events: USER_REACTIVATED']);
    expect(ajay.changes[0]).toEqual({ field: 'isActive', from: false, to: true });
    expect(ajay.changes[1]).toEqual({ field: 'employmentState', from: null, to: 'ACTIVE' });
    for (const kept of ['id', 'password hash', 'roleId', 'departmentId', 'lastWorkingDate', 'accessEndsAt', 'mustChangePassword', 'reportingManager', 'employment periods', 'invitations', 'sales_crm_members']) expect(ajay.unchanged).toContain(kept);
    for (const never of ['lastWorkingDate', 'accessEndsAt', 'mustChangePassword', 'roleId', 'departmentId', 'password']) expect(ajay.changes.map((c) => c.field)).not.toContain(never);
  });

  it('flags the attendance exposure when an open-ended profile was never closed, and blocks execution until a choice is made', () => {
    const dry = target(planReactivation(snapshot(), options(), nowIso), 'ajay.singh@technoedgels.com');
    expect(dry.attendance.exposure).toMatch(/unreported-absence job/);
    expect(dry.status).toBe('READY'); // a dry run only reports it
    const exec = target(planReactivation(snapshot(), options({ execute: true }), nowIso), 'ajay.singh@technoedgels.com');
    expect(exec.status).toBe('BLOCKED');
    expect(exec.blockers.join('|')).toMatch(/attendance exposure not resolved/);
    expect(target(planReactivation(snapshot(), options({ execute: true, acceptAttendanceExposure: true }), nowIso), 'ajay.singh@technoedgels.com').status).toBe('READY');
  });

  it('--close-attendance-at-deactivation ends the open profile on the deactivation day and opens a fresh one from today', () => {
    const plan = planReactivation(snapshot(), options({ closeAttendanceAtDeactivation: true }), nowIso);
    const ajay = target(plan, 'ajay.singh@technoedgels.com');
    expect(ajay.attendance).toMatchObject({ closeAt: D40, freshProfileFromToday: true, exposure: null });
    expect(ajay.changes.map((c) => c.field)).toEqual(expect.arrayContaining(['employee_attendance_profiles.effectiveTo (open profile)', 'employee_attendance_profiles (new row from today, copied assignments)']));
    expect(target(plan, 'gunjan.ranglani@technoedgels.com').attendance.closeAt).toBe(D60);
  });

  it('an already-active account is skipped (idempotent)', () => {
    const a = account('ajay.singh@technoedgels.com', { isActive: true, employmentState: 'ACTIVE' });
    const plan = planReactivation(snapshot({ users: [SUBRAT, a, GUNJAN()] }), options({ execute: true, acceptAttendanceExposure: true }), nowIso);
    expect(target(plan, 'ajay.singh@technoedgels.com').status).toBe('ALREADY_ACTIVE');
  });

  it('refuses an archived account (Rehire territory), a scheduled-to-join account, a running lifecycle operation, and a system account', () => {
    const a = AJAY(); const g = GUNJAN();
    const archived = planReactivation(snapshot({ events: [{ userId: a.id, action: 'USER_ARCHIVED', timestamp: `${D40}T10:00:00Z` }] }), options(), nowIso);
    expect(target(archived, a.email).blockers.join('|')).toMatch(/archived/);
    const reactivatedSince = planReactivation(snapshot({ events: [{ userId: a.id, action: 'USER_ARCHIVED', timestamp: `${D60}T10:00:00Z` }, { userId: a.id, action: 'USER_REACTIVATED', timestamp: `${D40}T10:00:00Z` }] }), options(), nowIso);
    expect(target(reactivatedSince, a.email).blockers.join('|')).not.toMatch(/archived/);
    const scheduled = planReactivation(snapshot({ users: [SUBRAT, { ...a, employmentState: 'SCHEDULED_TO_JOIN' }, g] }), options(), nowIso);
    expect(target(scheduled, a.email).blockers.join('|')).toMatch(/scheduled to join/);
    expect(target(planReactivation(snapshot({ runningOperations: [{ userId: a.id }] }), options(), nowIso), a.email).blockers.join('|')).toMatch(/running/);
    expect(target(planReactivation(snapshot({ users: [SUBRAT, { ...a, isSystemAccount: true }, g] }), options(), nowIso), a.email).blockers.join('|')).toMatch(/system accounts/);
  });

  it('refuses a missing or ambiguous email, a self-reactivation, and an actor who is not an active administrator', () => {
    const missing = planReactivation(snapshot({ users: [SUBRAT, GUNJAN()] }), options(), nowIso);
    expect(target(missing, 'ajay.singh@technoedgels.com').blockers.join('|')).toMatch(/no account/);
    const dup = planReactivation(snapshot({ users: [SUBRAT, AJAY(), { ...AJAY(), id: 'other', email: 'AJAY.SINGH@technoedgels.com' }, GUNJAN()] }), options(), nowIso);
    expect(target(dup, 'ajay.singh@technoedgels.com').blockers.join('|')).toMatch(/more than one/);
    const self = planReactivation(snapshot(), options({ actorEmail: 'ajay.singh@technoedgels.com' }), nowIso);
    expect(self.blockers.join('|')).toMatch(/active ADMIN or SUPER_ADMIN/);
    expect(target(self, 'ajay.singh@technoedgels.com').blockers.join('|')).toMatch(/cannot reactivate itself/);
    const inactiveActor = planReactivation(snapshot({ users: [{ ...SUBRAT, isActive: false }, AJAY(), GUNJAN()] }), options(), nowIso);
    expect(inactiveActor.blockers.join('|')).toMatch(/active ADMIN or SUPER_ADMIN/);
  });
});

/** An in-memory database just rich enough for UsersService.reactivate, reopenProfileFrom and closeProfilesAt. */
function world(opts: { failOn?: string; events?: LifecycleEvent[]; extraProfiles?: ProfileRow[] } = {}) {
  const users: any[] = [SUBRAT, AJAY(), GUNJAN()].map((u) => ({ ...u, password: `hash-of-${u.id}`, roleId: `role-${u.role}`, departmentId: `dept-${u.department}`, joiningDate: null, lastWorkingDate: null, scheduledActivationOn: null, sessionsRevokedAt: null }));
  const events: any[] = [...(opts.events ?? [deactivation(users[1], `${D40}T11:57:27.294Z`), deactivation(users[2], `${D60}T13:05:00.358Z`)])].map((e) => ({ entityType: 'User', entityId: e.userId, action: e.action, timestamp: new Date(e.timestamp) }));
  const profiles: any[] = [
    { id: 'p-ajay', userId: users[1].id, effectiveFrom: new Date(`${D60}T00:00:00Z`), effectiveTo: null, category: 'REGULAR', attendanceRequired: true, assignedShiftId: 's1', assignedLeavePolicyId: 'l1', assignedHolidayCalendarId: 'h1', assignedWeeklyOffPolicyId: 'w1', assignedAttendanceLocationId: null, reportingManagerId: null, hrReviewerId: null },
    { id: 'p-gunjan', userId: users[2].id, effectiveFrom: new Date(`${D60}T00:00:00Z`), effectiveTo: null, category: 'REGULAR', attendanceRequired: true, assignedShiftId: 's1', assignedLeavePolicyId: 'l1', assignedHolidayCalendarId: 'h1', assignedWeeklyOffPolicyId: 'w1', assignedAttendanceLocationId: null, reportingManagerId: null, hrReviewerId: null },
    ...(opts.extraProfiles ?? []).map((p, i) => ({ id: `x${i}`, ...p })),
  ];
  const byId = (id: string) => users.find((u) => u.id === id);
  const inRange = (p: any, day: Date) => p.effectiveFrom <= day && (p.effectiveTo === null || p.effectiveTo >= day);
  const memberships: any[] = [];
  const assignments: any[] = [];
  const tx: any = {
    $queryRaw: jest.fn(async () => []),
    userLifecycleOperation: { count: jest.fn(async () => 0) },
    operationalEvent: {
      findFirst: jest.fn(async ({ where }: any) => [...events].filter((e) => e.entityId === where.entityId && where.action.in.includes(e.action)).sort((a, b) => +b.timestamp - +a.timestamp)[0] ?? null),
      create: jest.fn(async ({ data }: any) => { events.push({ ...data, timestamp: new Date() }); return data; }),
    },
    role: { findUnique: jest.fn(async ({ where }: any) => ({ id: where.id })) },
    department: { findUnique: jest.fn(async ({ where }: any) => ({ id: where.id, name: where.id })) },
    // The organisation projection the canonical reactivation now aligns in the same transaction.
    userDepartmentMembership: { findMany: jest.fn(async ({ where }: any) => memberships.filter((m) => m.userId === where.userId).map((m) => ({ ...m, department: { name: m.departmentId } }))), create: jest.fn(async ({ data }: any) => { memberships.push(data); return data; }), updateMany: jest.fn(async () => ({ count: 1 })), deleteMany: jest.fn(async () => ({ count: 1 })) },
    userRoleAssignment: { findMany: jest.fn(async ({ where }: any) => assignments.filter((x) => x.userId === where.userId).map((x) => ({ ...x, role: { name: 'EMPLOYEE' }, department: { name: x.departmentId } }))), create: jest.fn(async ({ data }: any) => { assignments.push(data); return data; }), updateMany: jest.fn(async () => ({ count: 1 })) },
    user: {
      findUnique: jest.fn(async ({ where }: any) => { const u = byId(where.id); return u ? { ...u, role: { name: 'EMPLOYEE' }, department: { name: u.departmentId } } : null; }),
      update: jest.fn(async ({ where, data }: any) => {
        if (opts.failOn && where.id === opts.failOn) throw new Error('simulated failure');
        Object.assign(byId(where.id), data);
        return { ...byId(where.id), role: { name: 'EMPLOYEE' }, department: { name: 'x' } };
      }),
    },
    employeeAttendanceProfile: {
      findFirst: jest.fn(async ({ where, orderBy }: any) => {
        const mine = profiles.filter((p) => p.userId === where.userId);
        if (where.OR) { const day = where.effectiveFrom.lte; return mine.find((p) => p.effectiveFrom <= day && (p.effectiveTo === null || p.effectiveTo >= day)) ?? null; }
        if (where.effectiveFrom?.gt) return mine.filter((p) => p.effectiveFrom > where.effectiveFrom.gt).sort((a, b) => +a.effectiveFrom - +b.effectiveFrom)[0] ?? null;
        if (where.effectiveFrom?.lt) return mine.filter((p) => p.effectiveFrom < where.effectiveFrom.lt).sort((a, b) => +b.effectiveFrom - +a.effectiveFrom)[0] ?? null;
        return null;
      }),
      create: jest.fn(async ({ data }: any) => { const row = { id: `new-${profiles.length}`, ...data }; profiles.push(row); return row; }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const end = where.effectiveFrom.lte;
        const hit = profiles.filter((p) => p.userId === where.userId && p.effectiveFrom <= end && (p.effectiveTo === null || p.effectiveTo > end));
        hit.forEach((p) => Object.assign(p, data)); return { count: hit.length };
      }),
    },
  };
  void inRange;
  const prisma = new PrismaService();
  jest.spyOn(prisma, '$transaction').mockImplementation((async (fn: any) => fn(tx)) as any);
  jest.spyOn(prisma.user, 'findUnique').mockImplementation((async ({ where }: any) => { const u = byId(where.id); return u ? { ...u } : null; }) as any);
  jest.spyOn(prisma.operationalEvent, 'findFirst').mockImplementation(((args: any) => tx.operationalEvent.findFirst(args)) as any);
  const load = async (): Promise<Snapshot> => ({
    users: users.map((u) => ({ id: u.id, email: u.email, name: u.name, isActive: u.isActive, isSystemAccount: false, employmentState: u.employmentState, scheduledActivationOn: null, joiningDate: null, lastWorkingDate: null, accessEndsAt: null, sessionsRevokedAt: u.sessionsRevokedAt ? String(u.sessionsRevokedAt) : null, mustChangePassword: false, role: u.role, department: u.department })),
    events: events.map((e) => ({ userId: e.entityId, action: e.action, timestamp: e.timestamp.toISOString() })),
    runningOperations: [],
    profiles: profiles.map((p) => ({ userId: p.userId, effectiveFrom: p.effectiveFrom.toISOString().slice(0, 10), effectiveTo: p.effectiveTo ? p.effectiveTo.toISOString().slice(0, 10) : null })),
    today: TODAY,
  });
  return { prisma, users, events, profiles, tx, load };
}

describe('reactivation runner — execution through the real UsersService', () => {
  afterEach(() => jest.restoreAllMocks());
  const emailSpies = () => Object.getOwnPropertyNames(EmailService.prototype).filter((n) => n !== 'constructor' && n !== 'initResend' && typeof (EmailService.prototype as any)[n] === 'function').map((n) => jest.spyOn(EmailService.prototype as any, n).mockResolvedValue(undefined as never));

  it('a dry run (the default) writes nothing', async () => {
    const w = world();
    const report = await run(w.prisma, options(), w.load);
    expect(report.mode).toBe('DRY_RUN');
    expect(w.tx.user.update).not.toHaveBeenCalled();
    expect(w.users[1].isActive).toBe(false);
  });

  it('refuses to execute until the attendance exposure is resolved, writing nothing', async () => {
    const w = world();
    const report = await run(w.prisma, options({ execute: true }), w.load);
    expect(report.targets.every((t) => t.status === 'BLOCKED')).toBe(true);
    expect(report.notAttempted).toEqual([]); // nothing was READY to attempt
    expect(w.tx.user.update).not.toHaveBeenCalled();
    expect(w.tx.employeeAttendanceProfile.updateMany).not.toHaveBeenCalled();
  });

  it('with the recommended option it reactivates both, preserving ids and password hashes, closing the old profile and opening a fresh one', async () => {
    const w = world();
    const mail = emailSpies();
    const report = await run(w.prisma, options({ execute: true, closeAttendanceAtDeactivation: true }), w.load);
    expect(report.failed).toBeNull();
    expect(report.applied.map((a) => a.email)).toEqual(['ajay.singh@technoedgels.com', 'gunjan.ranglani@technoedgels.com']);
    for (const idx of [1, 2]) {
      const u = w.users[idx];
      expect(u).toMatchObject({ isActive: true, employmentState: 'ACTIVE', scheduledActivationOn: null });
      expect(u.sessionsRevokedAt).toBeInstanceOf(Date);
      expect(u.password).toBe(`hash-of-${u.id}`);
      expect(u.id).toBe(`id-${u.email}`);
      expect(u.roleId).toBe(`role-${u.role}`);
      expect(u.departmentId).toBe(`dept-${u.department}`);
      expect(u.lastWorkingDate).toBeNull();
      expect(u.mustChangePassword).toBe(false);
    }
    const ajayProfiles = w.profiles.filter((p) => p.userId === w.users[1].id);
    expect(ajayProfiles).toHaveLength(2);
    expect(ajayProfiles.find((p) => p.id === 'p-ajay').effectiveTo.toISOString().slice(0, 10)).toBe(D40);
    const fresh = ajayProfiles.find((p) => p.id !== 'p-ajay');
    expect(fresh).toMatchObject({ effectiveTo: null, assignedShiftId: 's1', assignedLeavePolicyId: 'l1', attendanceRequired: true });
    expect(fresh.effectiveFrom.toISOString().slice(0, 10)).toBe(TODAY);
    expect(w.events.filter((e) => e.action === 'USER_REACTIVATED')).toHaveLength(2);
    expect(w.events.find((e) => e.action === 'USER_REACTIVATED').metadata).toMatchObject({ reasonCode: 'USER_REACTIVATED' });
    mail.forEach((spy) => expect(spy).not.toHaveBeenCalled());
    expect(w.users[0]).toMatchObject({ isActive: true }); // Subrat untouched
    expect(w.users[0].sessionsRevokedAt).toBeNull();
  });

  it('a re-run is idempotent: both are already active, nothing is written and no second audit event appears', async () => {
    const w = world();
    await run(w.prisma, options({ execute: true, closeAttendanceAtDeactivation: true }), w.load);
    const events = w.events.length; const profiles = w.profiles.length;
    const again = await run(w.prisma, options({ execute: true, closeAttendanceAtDeactivation: true }), w.load);
    expect(again.skipped).toEqual(['ajay.singh@technoedgels.com', 'gunjan.ranglani@technoedgels.com']);
    expect(again.applied).toEqual([]);
    expect(w.events).toHaveLength(events);
    expect(w.profiles).toHaveLength(profiles);
  });

  it('--accept-attendance-exposure reactivates without touching attendance (and reports that choice)', async () => {
    const w = world();
    const report = await run(w.prisma, options({ execute: true, acceptAttendanceExposure: true }), w.load);
    expect(report.applied).toHaveLength(2);
    expect(w.tx.employeeAttendanceProfile.updateMany).not.toHaveBeenCalled();
    expect(w.profiles.filter((p) => p.userId === w.users[1].id)).toHaveLength(1); // an open profile already covered today
  });

  it('an archived account blocks the whole execution before any write', async () => {
    const w = world({ events: [{ userId: 'id-ajay.singh@technoedgels.com', action: 'USER_ARCHIVED', timestamp: `${D40}T10:00:00Z` }, deactivation(GUNJAN(), `${D60}T13:05:00Z`)] });
    const report = await run(w.prisma, options({ execute: true, closeAttendanceAtDeactivation: true }), w.load);
    expect(report.targets.find((t) => t.email === 'ajay.singh@technoedgels.com')!.status).toBe('BLOCKED');
    expect(report.applied).toEqual([]);
    expect(report.notAttempted).toEqual(['gunjan.ranglani@technoedgels.com']);
    expect(w.tx.user.update).not.toHaveBeenCalled();
  });

  it('stops at the first failure with a precise partial-result report', async () => {
    const w = world({ failOn: 'id-ajay.singh@technoedgels.com' });
    const report = await run(w.prisma, options({ execute: true, closeAttendanceAtDeactivation: true }), w.load);
    expect(report.failed).toEqual({ email: 'ajay.singh@technoedgels.com', message: 'simulated failure' });
    expect(report.applied).toEqual([]);
    expect(report.notAttempted).toEqual(['gunjan.ranglani@technoedgels.com']);
    expect(w.users[2].isActive).toBe(false);
  });
});

describe('expected membership result after reactivation', () => {
  it('the shared reconcile plan then adds exactly Gunjan (Sales & Delivery) and Ajay (Corporate Training), leaves Mitali pending, final 11', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { analyse } = require('../../scripts/sales-crm-membership-dry-run');
    const dept = [{ id: 'd-s', name: 'Sales & Delivery', salesCrmDefaultAccess: true }, { id: 'd-t', name: 'Corporate Training', salesCrmDefaultAccess: true }];
    const row = (email: string, name: string, role: string, active = true) => ({ id: `id-${email}`, name, email, isActive: active, isSystemAccount: false, employmentState: active ? 'ACTIVE' : null, role, department: 'Corporate Training' });
    const everyone = [
      row('subrat@technoedgels.com', 'Subrat SuperAdmin', 'SUPER_ADMIN'), row('pavan.lalwani@technoedgels.com', 'Pavan Lalwani', 'ADMIN'),
      row('harshal.tilekar@technoedgels.com', 'Harshal Tilekar', 'EMPLOYEE'), row('sumedh.sadaphal@technoedgels.com', 'Sumedh Sadaphal', 'TEAM_LEAD'),
      row('sushant.gire@technoedgels.com', 'Sushant Gire', 'EMPLOYEE'), row('tejas.kadam@technoedgels.com', 'Tejas Kadam', 'MANAGER'),
      row('krunal.mehta@technoedgels.com', 'Krunal Mehta', 'MANAGER'), row('snehal.p@technoedgels.com', 'Snehal P', 'EMPLOYEE'), row('vaishnavi@technoedgels.com', 'Vaishnavi', 'EMPLOYEE'),
    ];
    const current = everyone.map((u) => ({ userId: u.id, state: 'ACTIVE', reason: 'x', displayName: ['snehal.p@technoedgels.com', 'vaishnavi@technoedgels.com', 'subrat@technoedgels.com'].includes(u.email) ? ({ 'snehal.p@technoedgels.com': 'Snehal Pokharkar', 'vaishnavi@technoedgels.com': 'Vaishnavi Bhandarkawthekar', 'subrat@technoedgels.com': 'Subrat Admin' } as any)[u.email] : null,
      departmentId: ['harshal.tilekar@technoedgels.com', 'sumedh.sadaphal@technoedgels.com', 'sushant.gire@technoedgels.com', 'tejas.kadam@technoedgels.com', 'snehal.p@technoedgels.com'].includes(u.email) ? 'd-s' : ['krunal.mehta@technoedgels.com', 'vaishnavi@technoedgels.com'].includes(u.email) ? 'd-t' : null, roleLabel: null }));
    const inactive = [row('ajay.singh@technoedgels.com', 'Ajay Singh', 'EMPLOYEE', false), row('gunjan.ranglani@technoedgels.com', 'Gunjan Ranglani', 'EMPLOYEE', false)];
    const base = { departments: dept, membershipTableExists: true, existingMembers: current };
    const before = analyse({ ...base, users: [...everyone, ...inactive] }, '', true);
    expect(before.totals).toMatchObject({ planned: 0, deferred: 2, finalExpectedActiveMembers: 9 });
    const after = analyse({ ...base, users: [...everyone, ...inactive.map((u) => ({ ...u, isActive: true, employmentState: 'ACTIVE' }))] }, '', true);
    expect(after.approvedAdditionsOrUpdates.sort()).toEqual(['Ajay Singh', 'Gunjan Ranglani']);
    expect(after.totals).toMatchObject({ planned: 2, deferred: 0, unresolved: 1, finalExpectedActiveMembers: 11, blocked: 0 });
    expect(after.pendingOnboarding).toEqual(['Mitali Kamble']);
  });
});
