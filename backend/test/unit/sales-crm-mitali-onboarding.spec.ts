/**
 * Mitali onboarding runner. The plan is pure; apply runs the REAL UsersService.create, SalesCrmAuthorizationService.update and
 * SalesCrmMembershipService.upsert, built by the runner's own composition function, over an in-memory database. Only the database
 * driver and the policy-bundle lookup are replaced.
 */
import * as bcrypt from 'bcryptjs';
import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { SalesCrmAccessReconcilerService } from '../../src/modules/business/sales-crm/access/sales-crm-access-reconciler.service';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { EmailService } from '../../src/modules/platform/email/email.service';
import { NotificationsService } from '../../src/modules/operations/notifications/notifications.service';
import { UsersService } from '../../src/modules/core/users/users.service';
import { UserInvitationsService } from '../../src/modules/core/users/invitations/user-invitations.service';
import { EventLoggerService } from '../../src/common/services/event-logger.service';
import {
  Account, Existing, ONBOARDING_REASON, Options, Snapshot, TARGET, assertLoopbackDatabase, compose, loadSnapshot, nearReconcilerTick, onboard, parseArgs, plan,
} from '../../scripts/sales-crm-mitali-onboarding';

const SD = 'd-sales-delivery';
const EMP = 'r-employee';
const TODAY = '2026-11-23';
const QUIET = () => new Date('2026-11-23T08:35:00.000Z'); // minute 5: far from an access-reconciler tick
const opts = (over: Partial<Options> = {}): Options => ({ apply: false, actorEmail: 'guru.thanumoorthy@technoedgels.com', ...over });
const DEFAULTS = { ok: true, reasons: [], shift: 's1', leavePolicy: 'l1', holidayCalendar: 'h1', weeklyOff: 'w1' };

// ── pure plan ────────────────────────────────────────────────────────────────

const account = (over: Partial<Account> = {}): Account => ({
  id: 'u-mitali', email: TARGET.email, name: TARGET.name, isActive: true, isSystemAccount: false, employmentState: 'ACTIVE', passwordSetupRequired: true, mustChangePassword: false,
  role: 'EMPLOYEE', department: 'Sales & Delivery', joiningDate: TODAY, reportingManager: null, employeeId: 'TE-2', ...over,
});
const completeExisting = (over: Partial<Existing> = {}): Existing => ({
  employmentPeriods: [{ startDate: TODAY, endDate: null, startReason: 'NEW_HIRE' }],
  attendanceProfiles: [{ effectiveFrom: TODAY, effectiveTo: null, category: 'REGULAR_EMPLOYEE', attendanceRequired: true, reportingManagerId: null, hasShift: true, hasLeave: true, hasHoliday: true, hasWeeklyOff: true }],
  teamMemberships: 0, ledTeams: 0, invitations: 0, setupIssues: 0,
  membership: { state: 'ACTIVE', departmentName: 'Sales & Delivery' },
  profile: { mode: 'DERIVED', functions: ['PRE_SALES'], scopeLevel: null, scopeDepartments: 0, scopeTeams: 0, overrides: 0, startsAt: null, expiresAt: null, endedAt: null },
  ...over,
});
const base = (over: Partial<Snapshot> = {}): Snapshot => ({
  today: TODAY,
  actor: { id: 'u-guru', email: 'guru.thanumoorthy@technoedgels.com', isActive: true, isSystemAccount: false, role: 'SUPER_ADMIN', membershipActive: true },
  exact: [], duplicates: [], surnameOnly: [], roles: [{ id: EMP, name: 'EMPLOYEE' }], departments: [{ id: SD, name: 'Sales & Delivery' }], existing: null, defaults: DEFAULTS,
  employeeId: { nextNumber: 2, allocations: 1 }, ...over,
});

describe('onboarding plan', () => {
  it('a fresh state plans exactly: account, profile, membership, baseline, with the expected rows and catalogue audit', () => {
    const p = plan(base());
    expect(p.status).toBe('FRESH');
    expect(p.blockers).toEqual([]);
    expect(p.steps).toEqual(['CREATE_ACCOUNT', 'CREATE_PROFILE', 'ADD_MEMBERSHIP', 'RECORD_ACCESS_BASELINE']);
    expect(p.rows.map((r) => r.table)).toEqual(['users', 'employee_id_allocations', 'employment_periods', 'employee_attendance_profiles', 'sales_crm_access_profiles + sales_crm_access_functions', 'sales_crm_members', 'sales_crm_access_states']);
    expect(p.expectedAudit).toEqual([
      { store: 'operational_events', action: 'USER_CREATED', count: 1 },
      { store: 'sales_crm_access_audits', action: 'PROFILE_CREATED', count: 1 },
      { store: 'sales_crm_access_audits', action: 'MEMBER_ADDED', count: 1 },
    ]);
    expect(p.attendance).toMatchObject({ effectiveFrom: '2026-11-23', open: true, retrospectiveDays: 0 });
    expect(p.notPlanned).toEqual({ invitationRows: 0, invitationTokens: 0, emails: 0, notifications: 0, pushMessages: 0, realtimeMessages: 0, reportingManager: false, team: false, historicalRecords: 0 });
    expect(p.rows.filter((r) => r.action === 'INSERT' && /invitation|notification|push|team|manager/i.test(r.table))).toEqual([]);
    expect(JSON.stringify(p.rows)).toMatch(/TE-2/);
    expect(JSON.stringify(p)).not.toMatch(/password"?:\s*"[^"]+"/i);
  });

  it('the target is exactly the approved person, role, department, date and function', () => {
    expect(TARGET).toEqual({ email: 'mitali.kamble@technoedgels.com', name: 'Mitali Kamble', role: 'EMPLOYEE', department: 'Sales & Delivery', joiningDate: '2026-11-23', functions: ['PRE_SALES'] });
  });

  it('a complete, exact state plans zero writes (a verified no-op)', () => {
    const p = plan(base({ exact: [account()], existing: completeExisting() }));
    expect(p.status).toBe('COMPLETE');
    expect(p.steps).toEqual([]);
    expect(p.rows).toEqual([]);
    expect(p.present).toEqual(['CREATE_ACCOUNT', 'ADD_MEMBERSHIP', 'CREATE_PROFILE']);
  });

  it.each([
    ['account only', { membership: null, profile: null }, ['ADD_MEMBERSHIP', 'CREATE_PROFILE', 'RECORD_ACCESS_BASELINE'], ['CREATE_ACCOUNT']],
    ['account and profile', { membership: null }, ['ADD_MEMBERSHIP', 'RECORD_ACCESS_BASELINE'], ['CREATE_ACCOUNT', 'CREATE_PROFILE']],
    ['account and membership', { profile: null }, ['CREATE_PROFILE', 'RECORD_ACCESS_BASELINE'], ['CREATE_ACCOUNT', 'ADD_MEMBERSHIP']],
  ])('partial state (%s) is identified exactly and resumed without duplicating what exists', (_name, over, steps, present) => {
    const p = plan(base({ exact: [account()], existing: completeExisting(over as any) }));
    expect(p.status).toBe('RESUME');
    expect([...p.steps].sort()).toEqual([...steps].sort());
    expect([...p.present].sort()).toEqual([...present].sort());
    expect(p.steps).not.toContain('CREATE_ACCOUNT');
  });

  it.each([
    ['an inactive existing account', { exact: [account({ isActive: false })], existing: completeExisting() }, /account is not active/],
    ['an account that is not setup-required (a credential may exist)', { exact: [account({ passwordSetupRequired: false })], existing: completeExisting() }, /password setup is not required/],
    ['the wrong role', { exact: [account({ role: 'MANAGER' })], existing: completeExisting() }, /role is MANAGER/],
    ['the wrong department', { exact: [account({ department: 'Corporate Training' })], existing: completeExisting() }, /department is Corporate Training/],
    ['a different joining date', { exact: [account({ joiningDate: '2026-10-09' })], existing: completeExisting() }, /joining date is 2026-10-09/],
    ['a reporting manager set', { exact: [account({ reportingManager: 'Tejas Kadam' })], existing: completeExisting() }, /reporting manager is set/],
    ['a non-canonical employee id', { exact: [account({ employeeId: 'OWN0019' })], existing: completeExisting() }, /employee id/],
    ['a historical employment period', { exact: [account()], existing: completeExisting({ employmentPeriods: [{ startDate: '2026-10-09', endDate: null, startReason: 'NEW_HIRE' }] }) }, /employment periods/],
    ['two attendance profiles', { exact: [account()], existing: completeExisting({ attendanceProfiles: [...completeExisting().attendanceProfiles, ...completeExisting().attendanceProfiles] }) }, /attendance profiles/],
    ['an attendance profile starting earlier', { exact: [account()], existing: completeExisting({ attendanceProfiles: [{ ...completeExisting().attendanceProfiles[0], effectiveFrom: '2026-10-09' }] }) }, /attendance profiles/],
    ['an attendance profile with a reporting manager', { exact: [account()], existing: completeExisting({ attendanceProfiles: [{ ...completeExisting().attendanceProfiles[0], reportingManagerId: 'x' }] }) }, /attendance profiles/],
    ['a team relationship', { exact: [account()], existing: completeExisting({ teamMemberships: 1 }) }, /team relationship/],
    ['an existing invitation row', { exact: [account()], existing: completeExisting({ invitations: 1 }) }, /invitation row/],
    ['a removed membership', { exact: [account()], existing: completeExisting({ membership: { state: 'REMOVED', departmentName: 'Sales & Delivery' } }) }, /membership is REMOVED/],
    ['a membership in another department', { exact: [account()], existing: completeExisting({ membership: { state: 'ACTIVE', departmentName: 'Corporate Training' } }) }, /membership is ACTIVE in Corporate Training/],
    ['a profile with extra functions', { exact: [account()], existing: completeExisting({ profile: { ...completeExisting().profile!, functions: ['PRE_SALES', 'SOURCING'] } }) }, /not exactly a live DERIVED PRE_SALES/],
    ['a profile with a scope', { exact: [account()], existing: completeExisting({ profile: { ...completeExisting().profile!, scopeLevel: 'DEPARTMENT', scopeDepartments: 1 } }) }, /not exactly a live DERIVED PRE_SALES/],
    ['a GRANT profile', { exact: [account()], existing: completeExisting({ profile: { ...completeExisting().profile!, mode: 'GRANT' } }) }, /not exactly a live DERIVED PRE_SALES/],
    ['a system account', { exact: [account({ isSystemAccount: true })], existing: completeExisting() }, /system account/],
    ['an ambiguous identity (two accounts for the email)', { exact: [account(), account({ id: 'dup' })] }, /ambiguous identity/],
  ])('blocks on %s', (_name, over, message) => {
    const p = plan(base(over as Partial<Snapshot>));
    expect(p.status).toBe('BLOCKED');
    expect(p.blockers.join('|')).toMatch(message);
    expect(p.steps).toEqual([]);
    expect(p.rows).toEqual([]);
  });

  it('blocks on a credible duplicate under another email, but only reports a surname-only match', () => {
    const dup = { id: 'x', name: 'Mitali K', emailLocal: 'mitali.k', domain: 'technoedgels.com', isActive: true, role: 'EMPLOYEE', department: 'Content' };
    expect(plan(base({ duplicates: [dup] })).blockers.join('|')).toMatch(/credible duplicate identity: Mitali K/);
    const pooja = { id: 'p', name: 'Pooja Kamble', emailLocal: 'pooja.kamble', domain: 'technoedgels.com', isActive: true, role: 'EMPLOYEE', department: 'Content' };
    const p = plan(base({ surnameOnly: [pooja] }));
    expect(p.status).toBe('FRESH');
    expect(p.informational.join('|')).toMatch(/surname-only match, not a duplicate: Pooja Kamble/);
  });

  it.each([
    ['a missing role', { roles: [] }, /role EMPLOYEE: expected exactly one, found 0/],
    ['an ambiguous role', { roles: [{ id: 'a', name: 'EMPLOYEE' }, { id: 'b', name: 'EMPLOYEE' }] }, /found 2/],
    ['a missing department', { departments: [] }, /department "Sales & Delivery": expected exactly one, found 0/],
    ['an ambiguous department', { departments: [{ id: 'a', name: 'Sales & Delivery' }, { id: 'b', name: 'Sales & Delivery' }] }, /found 2/],
    ['unresolved attendance defaults', { defaults: { ok: false, reasons: ['SHIFT_POLICY_OVERLAP'] } }, /attendance defaults not cleanly resolved.*SHIFT_POLICY_OVERLAP/],
    ['unavailable attendance defaults', { defaults: { ok: false, reasons: [] } }, /attendance defaults not cleanly resolved/],
    ['an actor who is not an administrator member', { actor: { id: 'a', email: 'a@x.test', isActive: true, isSystemAccount: false, role: 'EMPLOYEE', membershipActive: true } }, /ADMIN or SUPER_ADMIN/],
    ['no actor', { actor: null }, /actor did not resolve/],
  ])('blocks on %s', (_name, over, message) => {
    expect(plan(base(over as Partial<Snapshot>)).blockers.join('|')).toMatch(message);
  });

  it('blocks a run after the joining date window (no retrospective absence) and before it (account would not be active)', () => {
    expect(plan(base({ today: '2026-11-25' })).status).toBe('FRESH'); // two days after is still safe
    expect(plan(base({ today: '2026-11-26' })).blockers.join('|')).toMatch(/3 days have passed.*3-day unreported-absence rule/);
    expect(plan(base({ today: '2026-11-22' })).blockers.join('|')).toMatch(/SCHEDULED_TO_JOIN/);
  });

  it('keeps a distance from the 10-minute access-reconciler tick', () => {
    expect(nearReconcilerTick(new Date('2026-11-23T08:39:45Z'))).toBe(true);
    expect(nearReconcilerTick(new Date('2026-11-23T08:40:10Z'))).toBe(true);
    expect(nearReconcilerTick(new Date('2026-11-23T08:35:00Z'))).toBe(false);
    expect(nearReconcilerTick(new Date('2026-11-23T08:41:00Z'))).toBe(false);
  });
});

describe('arguments and safety', () => {
  it('is a dry run by default; --apply is explicit; nothing about the person can be changed by a flag', () => {
    expect(parseArgs([]).apply).toBe(false);
    expect(parseArgs(['--apply']).apply).toBe(true);
    for (const flag of ['--password=x', '--joining-date=2026-10-09', '--role=ADMIN', '--department=HR', '--manager=Tejas', '--team=1', '--allow-remote']) expect(() => parseArgs([flag])).toThrow(/refused option/);
    expect(() => parseArgs(['--password=hunter2'])).not.toThrow(/hunter2/);
  });
  it('refuses every non-loopback database whatever the environment says', () => {
    expect(assertLoopbackDatabase('postgresql://u:p@127.0.0.1:5433/db')).toBe('127.0.0.1');
    process.env.SALES_CRM_RECONCILE_REMOTE_APPROVAL = 'approved:db.example.com';
    try { expect(() => assertLoopbackDatabase('postgresql://u:p@db.example.com/db')).toThrow(/not a loopback/); } finally { delete process.env.SALES_CRM_RECONCILE_REMOTE_APPROVAL; }
    let message = '';
    try { assertLoopbackDatabase('postgresql://user:SECRETPASS@db.example.com/db'); } catch (e: any) { message = e.message; }
    expect(message).not.toMatch(/SECRETPASS|user/);
  });
});

// ── the real services over an in-memory database ─────────────────────────────

function world(opts2: { seed?: 'empty' | 'account' | 'account+profile' | 'complete' } = {}) {
  const users: any[] = [
    { id: 'u-guru', name: 'Guru Ragvesh Thanumoorthy', email: 'guru.thanumoorthy@technoedgels.com', isActive: true, isSystemAccount: false, employmentState: 'ACTIVE', accessEndsAt: null, departmentId: 'd-ops', roleName: 'SUPER_ADMIN', passwordSetupRequired: false, password: 'hash-guru' },
    { id: 'u-pooja', name: 'Pooja Kamble', email: 'pooja.kamble@technoedgels.com', isActive: true, isSystemAccount: false, employmentState: 'ACTIVE', accessEndsAt: null, departmentId: 'd-content', roleName: 'EMPLOYEE', passwordSetupRequired: false, password: 'hash-pooja' },
  ];
  const state = { periods: [] as any[], attendance: [] as any[], profiles: new Map<string, any>(), members: new Map<string, any>(), audits: [] as any[], events: [] as any[], memberships: [] as any[], assignments: [] as any[], states: new Map<string, any>(), nextEmployee: 2 };
  state.members.set('u-guru', { userId: 'u-guru', state: 'ACTIVE', displayName: null, departmentId: null, roleLabel: null, activatedAt: new Date(), removedAt: null, removalReason: null });
  const departments = [{ id: SD, name: 'Sales & Delivery', salesCrmDefaultAccess: true }, { id: 'd-ops', name: 'Company / Operations', salesCrmDefaultAccess: true }, { id: 'd-content', name: 'Content', salesCrmDefaultAccess: false }];
  const roleByName: Record<string, string> = { EMPLOYEE: EMP, SUPER_ADMIN: 'r-sa' };
  const dept = (id: string | null) => departments.find((d) => d.id === id) ?? null;

  const userRow = (u: any) => {
    const profile = state.profiles.get(u.id);
    const member = state.members.get(u.id);
    return {
      ...u, role: { name: u.roleName }, department: dept(u.departmentId),
      salesCrmAccessProfile: profile ? { ...profile, functions: profile.functions.map((f: string) => ({ function: f })), scopeDepartments: [], scopeTeams: [], actionOverrides: [] } : null,
      salesCrmMember: member ? { state: member.state, departmentId: member.departmentId, displayName: member.displayName } : null,
      employmentPeriods: state.periods.filter((p) => p.userId === u.id).map((p) => ({ id: p.id })),
    };
  };
  const tx: any = {
    // The real allocator (a SQL function) also writes users."employeeId"; the fake does the same so the stored row matches.
    $queryRaw: jest.fn(async (strings: any, ...values: any[]) => {
      if (!String(strings?.join?.('?') ?? strings).includes('apex_assign_employee_id')) return [];
      const employeeId = `TE-${state.nextEmployee++}`;
      const target = users.find((u) => u.id === values[0]);
      if (target) target.employeeId = employeeId;
      return [{ employeeId }];
    }),
    user: {
      findFirst: jest.fn(async ({ where }: any) => users.find((u) => u.email.toLowerCase() === String(where.email.equals).toLowerCase()) ?? null),
      findUnique: jest.fn(async ({ where }: any) => { const u = users.find((x) => x.id === where.id); return u ? userRow(u) : null; }),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: 'u-mitali', accessEndsAt: null, isSystemAccount: false, employeeId: null, reportingManager: null, mustChangePassword: false, passwordSetupRequired: false, ...data };
        row.roleName = Object.keys(roleByName).find((k) => roleByName[k] === data.roleId);
        users.push(row);
        return { ...row, role: { id: data.roleId, name: row.roleName }, department: dept(data.departmentId) };
      }),
    },
    role: { findUnique: jest.fn(async ({ where }: any) => { const name = Object.keys(roleByName).find((k) => roleByName[k] === where.id); return name ? { id: where.id, name } : null; }) },
    department: { findUnique: jest.fn(async ({ where }: any) => dept(where.id)) },
    employmentPeriod: { create: jest.fn(async ({ data }: any) => { state.periods.push(data); return data; }), findFirst: jest.fn(async () => (state.periods[0] ? { id: state.periods[0].id } : null)) },
    employeeAttendanceProfile: { create: jest.fn(async ({ data }: any) => { state.attendance.push(data); return data; }) },
    // The organisation projection a created user now gets in the same transaction (DepartmentMembershipSyncService).
    userDepartmentMembership: { findMany: jest.fn(async () => state.memberships.map((m: any) => ({ ...m, department: { name: 'Sales & Delivery' } }))), create: jest.fn(async ({ data }: any) => { state.memberships.push(data); return data; }), updateMany: jest.fn(async () => ({ count: 1 })), deleteMany: jest.fn(async () => ({ count: 1 })) },
    userRoleAssignment: { findMany: jest.fn(async () => state.assignments.map((x: any) => ({ ...x, role: { name: 'EMPLOYEE' }, department: { name: 'Sales & Delivery' } }))), create: jest.fn(async ({ data }: any) => { state.assignments.push(data); return data; }), updateMany: jest.fn(async () => ({ count: 1 })) },
    organizationReportingLine: { findUnique: jest.fn(async () => null) },
    operationalEvent: { create: jest.fn(async ({ data }: any) => { state.events.push(data); return { id: 'evt' }; }) },
    managerDeptAccess: { findMany: jest.fn(async () => []) },
    team: { findMany: jest.fn(async () => []) },
    salesCrmAccessProfile: {
      findUnique: jest.fn(async ({ where }: any) => state.profiles.get(where.userId) ?? null),
      create: jest.fn(async ({ data }: any) => { const row = { id: `p-${state.profiles.size + 1}`, version: 1, endedAt: null, functions: [], ...data }; state.profiles.set(data.userId, row); return row; }),
      updateMany: jest.fn(async () => ({ count: 0 })),
    },
    salesCrmAccessFunction: { deleteMany: jest.fn(async () => ({ count: 0 })), createMany: jest.fn(async ({ data }: any) => { const p = [...state.profiles.values()].find((x) => x.id === data[0].profileId); p.functions = data.map((d: any) => d.function); return { count: data.length }; }) },
    salesCrmScopeDepartment: { deleteMany: jest.fn(), createMany: jest.fn() },
    salesCrmScopeTeam: { deleteMany: jest.fn(), createMany: jest.fn() },
    salesCrmActionOverride: { deleteMany: jest.fn(), createMany: jest.fn() },
    salesCrmMember: {
      findUnique: jest.fn(async ({ where }: any) => { const m = state.members.get(where.userId); return m ? { ...m, user: { role: { name: users.find((u) => u.id === where.userId)?.roleName } } } : null; }),
      create: jest.fn(async ({ data }: any) => { const row = { removedAt: null, removalReason: null, ...data }; state.members.set(data.userId, row); return row; }),
      update: jest.fn(async ({ where, data }: any) => Object.assign(state.members.get(where.userId), data)),
    },
    salesCrmAccessAudit: { create: jest.fn(async ({ data }: any) => { state.audits.push(data); return data; }) },
    salesCrmAccessState: {
      upsert: jest.fn(async ({ where, create }: any) => { state.states.set(where.userId, create); return create; }),
      findUnique: jest.fn(async ({ where }: any) => state.states.get(where.userId) ?? null),
    },
  };
  const prisma = new PrismaService();
  jest.spyOn(prisma, '$transaction').mockImplementation((async (fn: any) => fn(tx)) as any);
  for (const key of ['user', 'salesCrmAccessState', 'employmentPeriod', 'role'] as const) for (const method of Object.keys(tx[key])) jest.spyOn((prisma as any)[key], method).mockImplementation(((args: any) => tx[key][method](args)) as any);
  jest.spyOn(prisma.operationalEvent, 'create').mockImplementation((async ({ data }: any) => { state.events.push(data); return data; }) as any);
  jest.spyOn(UsersService.prototype as any, 'attendanceDefaultsForOnboarding').mockResolvedValue({
    defaults: { shift: { id: 's1' }, leavePolicy: { id: 'l1' }, calendar: { id: 'h1' }, weeklyOff: { id: 'w1' }, assignedAttendanceLocationId: null, effectiveFrom: new Date(`${TODAY}T00:00:00.000Z`), configurationWarnings: [] }, setupPending: false, reasonCodes: [],
  });

  // seeds (used for resume tests): build the exact state the runner itself would leave
  const seedAccount = () => {
    users.push({ id: 'u-mitali', name: TARGET.name, email: TARGET.email, isActive: true, isSystemAccount: false, employmentState: 'ACTIVE', accessEndsAt: null, departmentId: SD, roleName: 'EMPLOYEE', passwordSetupRequired: true, mustChangePassword: false, joiningDate: new Date(`${TODAY}T00:00:00Z`), employeeId: 'TE-2', reportingManager: null, password: 'x' });
    state.periods.push({ id: 'ep', userId: 'u-mitali', startDate: new Date(`${TODAY}T00:00:00Z`), startReason: 'NEW_HIRE' });
    state.attendance.push({ userId: 'u-mitali', category: 'REGULAR_EMPLOYEE', attendanceRequired: true, effectiveFrom: new Date(`${TODAY}T00:00:00Z`), effectiveTo: null });
    state.nextEmployee = 3;
  };
  const seedProfile = () => state.profiles.set('u-mitali', { id: 'p-seed', userId: 'u-mitali', mode: 'DERIVED', startsAt: null, expiresAt: null, scopeLevel: null, version: 1, endedAt: null, functions: ['PRE_SALES'] });
  const seedMembership = () => state.members.set('u-mitali', { userId: 'u-mitali', state: 'ACTIVE', displayName: null, departmentId: SD, roleLabel: null, activatedAt: new Date(), removedAt: null, removalReason: null });
  if (opts2.seed && opts2.seed !== 'empty') { seedAccount(); if (opts2.seed !== 'account') seedProfile(); if (opts2.seed === 'complete') seedMembership(); }

  const snapshotNow = async (over: Partial<Snapshot> = {}): Promise<Snapshot> => {
    const u = users.find((x) => x.email === TARGET.email);
    const exact: Account[] = u ? [{ id: u.id, email: u.email, name: u.name, isActive: u.isActive, isSystemAccount: false, employmentState: u.employmentState, passwordSetupRequired: u.passwordSetupRequired, mustChangePassword: u.mustChangePassword, role: u.roleName, department: dept(u.departmentId)?.name ?? null, joiningDate: u.joiningDate ? new Date(u.joiningDate).toISOString().slice(0, 10) : null, reportingManager: u.reportingManager ?? null, employeeId: u.employeeId ?? null }] : [];
    const profile = u ? state.profiles.get(u.id) : null;
    const member = u ? state.members.get(u.id) : null;
    const existing: Existing | null = u ? {
      employmentPeriods: state.periods.filter((p) => p.userId === u.id).map((p) => ({ startDate: new Date(p.startDate).toISOString().slice(0, 10), endDate: null, startReason: p.startReason })),
      attendanceProfiles: state.attendance.filter((a) => a.userId === u.id).map((a) => ({ effectiveFrom: new Date(a.effectiveFrom).toISOString().slice(0, 10), effectiveTo: null, category: a.category, attendanceRequired: a.attendanceRequired, reportingManagerId: a.reportingManagerId ?? null, hasShift: true, hasLeave: true, hasHoliday: true, hasWeeklyOff: true })),
      teamMemberships: 0, ledTeams: 0, invitations: 0, setupIssues: 0,
      membership: member ? { state: member.state, departmentName: dept(member.departmentId)?.name ?? null } : null,
      profile: profile ? { mode: profile.mode, functions: [...profile.functions], scopeLevel: profile.scopeLevel ?? null, scopeDepartments: 0, scopeTeams: 0, overrides: 0, startsAt: null, expiresAt: null, endedAt: profile.endedAt ?? null } : null,
    } : null;
    return base({ exact, existing, employeeId: { nextNumber: state.nextEmployee, allocations: 1 }, ...over });
  };
  return { prisma, users, state, tx, snapshotNow };
}

const emailSpies = () => [
  jest.spyOn(NotificationsService.prototype, 'create' as any).mockResolvedValue(undefined as never),
  ...Object.getOwnPropertyNames(EmailService.prototype).filter((n) => n !== 'constructor' && n !== 'initResend' && typeof (EmailService.prototype as any)[n] === 'function').map((n) => jest.spyOn(EmailService.prototype as any, n).mockResolvedValue(undefined as never)),
];

describe('onboarding through the real canonical services', () => {
  afterEach(() => jest.restoreAllMocks());
  const run = (w: ReturnType<typeof world>, apply: boolean, over: Partial<Snapshot> = {}) => onboard(() => w.snapshotNow(over), compose(w.prisma), opts({ apply }), QUIET);
  const snapshotOthers = (w: ReturnType<typeof world>) => JSON.stringify(w.users.filter((u) => u.id !== 'u-mitali'));

  it('a dry run (the default) performs zero writes', async () => {
    const w = world();
    const report = await run(w, false);
    expect(report.mode).toBe('DRY_RUN');
    expect(report.plan.status).toBe('FRESH');
    for (const write of [w.tx.user.create, w.tx.employmentPeriod.create, w.tx.employeeAttendanceProfile.create, w.tx.salesCrmAccessProfile.create, w.tx.salesCrmMember.create, w.tx.salesCrmAccessAudit.create, w.tx.salesCrmAccessState.upsert]) expect(write).not.toHaveBeenCalled();
    expect(w.users.find((u) => u.id === 'u-mitali')).toBeUndefined();
  });

  it('--apply creates exactly the approved state, in order, with the catalogue audit and nothing outbound', async () => {
    const w = world();
    const outbound = emailSpies();
    const others = snapshotOthers(w);
    const report = await run(w, true);
    expect(report.failed).toBeNull();
    expect(report.completed).toEqual(['CREATE_ACCOUNT', 'CREATE_PROFILE', 'ADD_MEMBERSHIP', 'RECORD_ACCESS_BASELINE']);

    const user = w.users.find((u) => u.id === 'u-mitali');
    expect(user).toMatchObject({ name: 'Mitali Kamble', email: 'mitali.kamble@technoedgels.com', roleId: EMP, departmentId: SD, isActive: true, employmentState: 'ACTIVE', passwordSetupRequired: true, mustChangePassword: false });
    expect(user.joiningDate.toISOString().slice(0, 10)).toBe('2026-11-23');
    expect(user.scheduledActivationOn).toBeNull();
    expect(user.reportingManager).toBeFalsy();
    expect(w.state.periods).toHaveLength(1);
    expect(w.state.periods[0]).toMatchObject({ userId: 'u-mitali', startReason: 'NEW_HIRE' });
    expect(w.state.periods[0].startDate.toISOString().slice(0, 10)).toBe('2026-11-23');
    expect(w.state.attendance).toHaveLength(1);
    expect(w.state.attendance[0]).toMatchObject({ userId: 'u-mitali', category: 'REGULAR_EMPLOYEE', attendanceRequired: true, effectiveTo: null, assignedShiftId: 's1', assignedLeavePolicyId: 'l1', assignedHolidayCalendarId: 'h1', assignedWeeklyOffPolicyId: 'w1' });
    expect(w.state.attendance[0].effectiveFrom.toISOString().slice(0, 10)).toBe('2026-11-23');
    expect(w.state.attendance[0].reportingManagerId).toBeUndefined();
    expect([...w.state.attendance, ...w.state.periods].every((r) => r.userId === 'u-mitali')).toBe(true);

    expect(w.state.members.get('u-mitali')).toMatchObject({ state: 'ACTIVE', departmentId: SD, displayName: null, roleLabel: null });
    const profile = w.state.profiles.get('u-mitali');
    expect(profile).toMatchObject({ mode: 'DERIVED', scopeLevel: null, startsAt: null, expiresAt: null });
    expect(profile.functions).toEqual(['PRE_SALES']);
    expect(profile.reason).toBe(ONBOARDING_REASON);

    // audit: actual catalogue identifiers
    expect(w.state.events.map((e) => e.action)).toEqual(['DEPARTMENT_MEMBERSHIP_SYNCED', 'USER_CREATED']); // creation aligns the department projection in the same transaction
    expect(w.state.audits.map((a) => a.action).sort()).toEqual(['MEMBER_ADDED', 'PROFILE_CREATED']);
    expect(w.state.audits.every((a) => a.actorId === 'u-guru' && a.userId === 'u-mitali')).toBe(true);
    expect(w.state.states.has('u-mitali')).toBe(true);
    expect(w.state.states.get('u-mitali')).toMatchObject({ hasAccess: true, status: 'ACTIVE' });

    outbound.forEach((spy) => expect(spy).not.toHaveBeenCalled());
    expect(snapshotOthers(w)).toBe(others); // unrelated users untouched
    expect(JSON.stringify(w.state.audits)).not.toMatch(/password|hash|token/i);
  });

  it('the account has no usable credential: setup is required, the stored value is a hash nobody knows, and no known password matches', async () => {
    const w1 = world(); const w2 = world();
    await run(w1, true); await run(w2, true);
    const h1 = w1.users.find((u) => u.id === 'u-mitali').password;
    const h2 = w2.users.find((u) => u.id === 'u-mitali').password;
    expect(h1).not.toBe(h2); // random, not derived from anything
    for (const guess of ['Mitali@2026', 'mitali.kamble', 'Mitali Kamble', 'Password@123', 'Mitali@123', 'Welcome@2026']) expect(await bcrypt.compare(guess, h1)).toBe(false);
    expect(w1.users.find((u) => u.id === 'u-mitali').passwordSetupRequired).toBe(true);
    expect(JSON.stringify(await run(world(), false))).not.toContain(h1);
  });

  it('creates no invitation row, token, notification or setup issue (the canonical lower-level create does not)', async () => {
    const w = world();
    const outbound = emailSpies();
    await run(w, true);
    expect((w.tx as any).userInvitation).toBeUndefined(); // a write to it would have thrown
    expect((w.tx as any).userSetupIssue).toBeUndefined();
    expect((w.tx as any).notification).toBeUndefined();
    expect(w.state.events.map((e) => e.action)).not.toContain('USER_INVITATION_CREATED');
    outbound.forEach((spy) => expect(spy).not.toHaveBeenCalled());
  });

  it('contrast: the canonical INVITATION service does create a row and stores only the token hash (issuing one is a separate, approved step)', async () => {
    const rows: any[] = []; const events: any[] = [];
    const prisma: any = {
      user: { findUnique: jest.fn(async () => ({ id: 'u-mitali', name: 'Mitali Kamble', email: TARGET.email, isActive: true, isSystemAccount: false, employmentState: 'ACTIVE', scheduledActivationOn: null, accessEndsAt: null, passwordSetupRequired: true })) },
      userInvitation: { findMany: jest.fn(async () => []), updateMany: jest.fn(), create: jest.fn(async ({ data }: any) => { rows.push(data); return { id: 'inv1' }; }), update: jest.fn(async () => ({})) },
      $queryRaw: jest.fn(async () => []),
      $transaction: jest.fn(async (fn: any) => fn(prisma)),
    };
    const email: any = { sendWelcomeInvitation: jest.fn(async () => true) };
    const logger: any = { log: jest.fn(async (e: any) => { events.push(e); }) };
    const previous = process.env.FRONTEND_URL; delete process.env.FRONTEND_URL;
    try {
      const out: any = await new UserInvitationsService(prisma, email, logger as EventLoggerService).issue('u-mitali', 'u-guru');
      expect(rows).toHaveLength(1);
      expect(rows[0].tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(Object.keys(out).sort()).toEqual(['deliveryStatus', 'expiresAt', 'invitationId']); // the raw token is never returned
      expect(out.deliveryStatus).toBe('SKIPPED'); // no FRONTEND_URL: nothing is emailed
      expect(email.sendWelcomeInvitation).not.toHaveBeenCalled();
      expect(createHash('sha256').update('anything').digest('hex')).not.toBe(rows[0].tokenHash);
    } finally { if (previous !== undefined) process.env.FRONTEND_URL = previous; }
  });

  it('a complete rerun plans zero writes and writes nothing', async () => {
    const w = world();
    await run(w, true);
    const audits = w.state.audits.length; const events = w.state.events.length;
    const again = await run(w, true);
    expect(again.plan.status).toBe('COMPLETE');
    expect(again.completed).toEqual([]);
    expect(w.state.audits).toHaveLength(audits);
    expect(w.state.events).toHaveLength(events);
    expect(w.state.periods).toHaveLength(1);
    expect(w.state.attendance).toHaveLength(1);
    expect(w.users.filter((u) => u.email === TARGET.email)).toHaveLength(1);
  });

  it.each([
    ['account only', 'account', ['CREATE_PROFILE', 'ADD_MEMBERSHIP', 'RECORD_ACCESS_BASELINE']],
    ['account and profile', 'account+profile', ['ADD_MEMBERSHIP', 'RECORD_ACCESS_BASELINE']],
  ] as const)('resumes from %s without creating a second account, period or attendance profile', async (_name, seed, steps) => {
    const w = world({ seed });
    const report = await run(w, true);
    expect(report.plan.status).toBe('RESUME');
    expect(report.completed).toEqual(steps);
    expect(w.tx.user.create).not.toHaveBeenCalled();
    expect(w.state.periods).toHaveLength(1);
    expect(w.state.attendance).toHaveLength(1);
    expect(w.users.filter((u) => u.email === TARGET.email)).toHaveLength(1);
    expect(w.state.members.get('u-mitali')?.state).toBe('ACTIVE');
    expect(w.state.profiles.get('u-mitali').functions).toEqual(['PRE_SALES']);
  });

  it('a blocked plan writes nothing even with --apply', async () => {
    const w = world();
    const report = await run(w, true, { defaults: { ok: false, reasons: ['SHIFT_POLICY_OVERLAP'] } });
    expect(report.plan.status).toBe('BLOCKED');
    expect(report.completed).toEqual([]);
    expect(w.tx.user.create).not.toHaveBeenCalled();
    expect(w.state.audits).toEqual([]);
  });

  it('refuses to apply close to the access-reconciler tick, and writes nothing', async () => {
    const w = world();
    const report = await onboard(() => w.snapshotNow(), compose(w.prisma), opts({ apply: true }), () => new Date('2026-11-23T08:39:50.000Z'));
    expect(report.plan.status).toBe('BLOCKED');
    expect(report.plan.blockers.join('|')).toMatch(/access-reconciler tick/);
    expect(w.tx.user.create).not.toHaveBeenCalled();
  });

  it('stops at the first failure with an exact partial-result report; a rerun resumes', async () => {
    const w = world();
    w.tx.salesCrmMember.create.mockRejectedValueOnce(new Error('simulated failure'));
    const report = await run(w, true);
    expect(report.failed).toEqual({ step: 'ADD_MEMBERSHIP', message: 'simulated failure' });
    expect(report.completed).toEqual(['CREATE_ACCOUNT', 'CREATE_PROFILE']);
    expect(report.notAttempted).toEqual(['ADD_MEMBERSHIP', 'RECORD_ACCESS_BASELINE']);
    const retry = await run(w, true);
    expect(retry.plan.status).toBe('RESUME');
    expect(retry.completed).toEqual(['ADD_MEMBERSHIP', 'RECORD_ACCESS_BASELINE']);
    expect(w.users.filter((u) => u.email === TARGET.email)).toHaveLength(1);
  });

  it('no historical attendance or absence rows are generated (no absence/LWP delegates are ever touched)', async () => {
    const w = world();
    await run(w, true);
    expect((w.tx as any).unreportedAbsenceDecision).toBeUndefined();
    expect((w.tx as any).dailyAttendance).toBeUndefined();
    expect(w.state.attendance.map((a) => a.effectiveFrom.toISOString().slice(0, 10))).toEqual(['2026-11-23']);
  });

  it('composition: every outbound provider is blanked and no optional notifier is wired', () => {
    process.env.RESEND_API_KEY = 're_fake'; process.env.VAPID_PRIVATE_KEY = 'fake';
    const services: any = compose(new PrismaService());
    expect(services.users).toBeInstanceOf(UsersService);
    expect(process.env.RESEND_API_KEY).toBeUndefined();
    expect(process.env.VAPID_PRIVATE_KEY).toBeUndefined();
    expect(services.users.setupIssues).toBeFalsy();
    expect(services.users.gateway).toBeFalsy();
    expect(services.authz.gateway).toBeFalsy();
  });
});

describe('invitations: the canonical lower-level create never invites, and the runner never calls the invitation or onboarding services', () => {
  afterEach(() => jest.restoreAllMocks());

  it('UsersService.create alone (invitation-first) creates no invitation row, token, email or notification, and leaves setup required with an unknown credential', async () => {
    const w = world();
    const outbound = emailSpies();
    const issue = jest.spyOn(UserInvitationsService.prototype, 'issue');
    const services: any = compose(w.prisma);
    const created: any = await services.users.create({ name: TARGET.name, email: TARGET.email, password: null, roleId: EMP, departmentId: SD, joiningDate: TODAY }, 'u-guru', { inviteFirst: true });
    expect(created.passwordSetupRequired).toBe(true);
    expect(created.mustChangePassword).toBe(false);
    expect('password' in created).toBe(false); // the credential hash is never returned
    expect((w.tx as any).userInvitation).toBeUndefined();
    expect(issue).not.toHaveBeenCalled();
    outbound.forEach((spy) => expect(spy).not.toHaveBeenCalled());
    expect(w.state.events.map((e) => e.action)).toEqual(['DEPARTMENT_MEMBERSHIP_SYNCED', 'USER_CREATED']); // creation aligns the department projection in the same transaction
    // it is the invitation service, not the user service, that holds the user-invitation dependency
    expect(Object.keys(services.users).some((k) => /invitation/i.test(k))).toBe(false);
  });

  it('the runner source never imports or calls the invitation service, the onboarding service, announceNewUser, or update()', () => {
    const source = readFileSync(join(__dirname, '../../scripts/sales-crm-mitali-onboarding.ts'), 'utf8');
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/(^|[^:])\/\/.*$/, '$1')).join('\n');
    expect(code).not.toMatch(/UserInvitationsService|UserOnboardingService|announceNewUser|\.issue\(|sendAccessMessage|sendWelcome/);
    expect(code).not.toMatch(/authz\.update\(/);
    expect(code).toMatch(/applyInTx/);
  });

  it('apply never invokes the invitation service even through the real services', async () => {
    const w = world();
    const issue = jest.spyOn(UserInvitationsService.prototype, 'issue');
    await onboard(() => w.snapshotNow(), compose(w.prisma), opts({ apply: true }), QUIET);
    expect(issue).not.toHaveBeenCalled();
  });
});

describe('background access reconciler: which job could notify, and how the runner prevents it', () => {
  afterEach(() => jest.restoreAllMocks());
  /** Runs the real onboarding with the REAL reconciler (cron body) invoked at chosen points. */
  async function withTicks(after: Array<'account' | 'profile' | 'membership'>) {
    const w = world();
    const sent = jest.spyOn(SalesCrmAuthorizationService.prototype, 'sendAccessMessage' as any).mockResolvedValue(undefined as never);
    const real = compose(w.prisma);
    const reconciler = new SalesCrmAccessReconcilerService(w.prisma, real.authz as any);
    const tick = async () => { await reconciler.reconcileOne('u-mitali', new Date()); };
    const services: any = {
      ...real,
      users: { create: async (...a: any[]) => { const r = await (real.users as any).create(...a); if (after.includes('account')) await tick(); return r; } },
      transact: async (fn: any) => { const r = await real.transact(fn); if (after.includes('profile')) await tick(); return r; },
      members: { upsert: async (...a: any[]) => { const r = await (real.members as any).upsert(...a); if (after.includes('membership')) await tick(); return r; } },
    };
    const report = await onboard(() => w.snapshotNow(), services, opts({ apply: true }), QUIET);
    return { w, report, sent, reconciler };
  }

  it('the only job that sends access-change messages is the reconciler (cron every 10 minutes); the other senders are never called', () => {
    const cron = Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', SalesCrmAccessReconcilerService.prototype.scheduled);
    expect(cron).toMatchObject({ name: 'sales-crm-access-reconcile' });
    const source = readFileSync(join(__dirname, '../../scripts/sales-crm-mitali-onboarding.ts'), 'utf8');
    expect(source).not.toMatch(/notifyChange|announceNewUser|sendAccessMessage/);
  });

  it.each([['account'], ['profile'], ['membership']] as const)('a reconciler tick landing right after the %s step sends nothing (no access-state row exists yet, so it records a silent baseline)', async (point) => {
    const { w, report, sent, reconciler } = await withTicks([point]);
    expect(report.failed).toBeNull();
    expect(sent).not.toHaveBeenCalled();
    // and once onboarding is done the recorded state equals the live entitlement, so later ticks stay silent
    await reconciler.reconcileOne('u-mitali', new Date());
    expect(sent).not.toHaveBeenCalled();
    expect(w.state.states.get('u-mitali')).toMatchObject({ hasAccess: true, status: 'ACTIVE' });
  });

  it('no access-state row is written before the entitlement-changing steps are done (profile and membership use no recordState)', async () => {
    const w = world();
    const order: string[] = [];
    w.tx.employeeAttendanceProfile.create.mockImplementationOnce(async ({ data }: any) => { order.push('account'); w.state.attendance.push(data); return data; });
    w.tx.salesCrmAccessProfile.create.mockImplementationOnce(async ({ data }: any) => { order.push('profile'); const row = { id: 'p-1', version: 1, endedAt: null, functions: [], ...data }; w.state.profiles.set(data.userId, row); return row; });
    w.tx.salesCrmMember.create.mockImplementationOnce(async ({ data }: any) => { order.push('membership'); const row = { removedAt: null, removalReason: null, ...data }; w.state.members.set(data.userId, row); return row; });
    w.tx.salesCrmAccessState.upsert.mockImplementation(async ({ where, create }: any) => { order.push('state'); w.state.states.set(where.userId, create); return create; });
    await onboard(() => w.snapshotNow(), compose(w.prisma), opts({ apply: true }), QUIET);
    expect(order).toEqual(['account', 'profile', 'membership', 'state']);
    expect(w.tx.salesCrmAccessState.upsert).toHaveBeenCalledTimes(1);
  });

  it('REMAINING RACE (documented, cannot occur with a 10-minute cron): two ticks inside the same sub-second run, with the second between the membership commit and the final baseline, would send one message', async () => {
    const { sent } = await withTicks(['account', 'membership']);
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('the tick-window guard covers that residual: apply refuses within 30 seconds of a tick and does not disable the reconciler or any other job', async () => {
    const w = world();
    const report = await onboard(() => w.snapshotNow(), compose(w.prisma), opts({ apply: true }), () => new Date('2026-11-23T08:30:20.000Z'));
    expect(report.plan.status).toBe('BLOCKED');
    expect(w.tx.user.create).not.toHaveBeenCalled();
    const source = readFileSync(join(__dirname, '../../scripts/sales-crm-mitali-onboarding.ts'), 'utf8');
    expect(source).not.toMatch(new RegExp(['@nestjs', 'schedule'].join('/') + '|SchedulerRegistry|stopCronJob|setInterval|clearInterval')); // nothing is paused or stopped
  });
});

describe('employee-id allocation is never hard-coded and is re-checked at apply time', () => {
  afterEach(() => jest.restoreAllMocks());

  it('the planned number comes from the live sequence (not a constant), and is verified against what the canonical allocator issues', async () => {
    const source = readFileSync(join(__dirname, '../../scripts/sales-crm-mitali-onboarding.ts'), 'utf8');
    expect(source).not.toMatch(/['"`]TE-2['"`]/);
    const w = world();
    w.state.nextEmployee = 41;
    const report = await onboard(() => w.snapshotNow({ employeeId: { nextNumber: 41, allocations: 40 } }), compose(w.prisma), opts({ apply: true }), QUIET);
    expect(report.failed).toBeNull();
    expect(w.users.find((u) => u.id === 'u-mitali').employeeId).toBe('TE-41');
    expect(JSON.stringify(report.plan.rows)).toMatch(/TE-41/);
  });

  it('stops before any write if the next employee number changes between planning and applying', async () => {
    const w = world();
    let calls = 0;
    const report = await onboard(async () => { calls += 1; return w.snapshotNow({ employeeId: { nextNumber: calls === 1 ? 2 : 3, allocations: 1 } }); }, compose(w.prisma), opts({ apply: true }), QUIET);
    expect(report.plan.status).toBe('BLOCKED');
    expect(report.plan.blockers.join('|')).toMatch(/next employee number changed/);
    expect(w.tx.user.create).not.toHaveBeenCalled();
  });

  it('stops before any CRM step if the allocator issues a different or non-canonical identifier than planned', async () => {
    const w = world();
    w.state.nextEmployee = 7; // the allocator will issue TE-7 while the plan expected TE-2
    const report = await onboard(() => w.snapshotNow({ employeeId: { nextNumber: 2, allocations: 1 } }), compose(w.prisma), opts({ apply: true }), QUIET);
    expect(report.failed?.step).toBe('CREATE_ACCOUNT');
    expect(report.failed?.message).toMatch(/EMPLOYEE_ID_UNEXPECTED.*TE-7.*TE-2/);
    expect(report.completed).toEqual([]);
    expect(w.state.profiles.size).toBe(0);
    expect(w.state.members.has('u-mitali')).toBe(false);
  });
});

describe('loadSnapshot (the real queries, routed over a fake driver)', () => {
  it('separates credible duplicates from surname-only matches, and reads nothing but metadata', async () => {
    const prisma = new PrismaService();
    const sqls: string[] = [];
    const tx: any = {
      $executeRawUnsafe: jest.fn(async () => 0),
      $queryRawUnsafe: jest.fn(async (sql: string) => {
        sqls.push(sql);
        if (sql.includes("lower(trim(u.email)) = '")) return [];
        if (sql.includes("lower(trim(u.email)) <> '")) return [
          { id: 'a', name: 'Pooja Kamble', emailLocal: 'pooja.kamble', domain: 'technoedgels.com', isActive: true, role: 'EMPLOYEE', department: 'Content' },
          { id: 'b', name: 'Mitali K', emailLocal: 'mitali.k', domain: 'technoedgels.com', isActive: false, role: 'EMPLOYEE', department: 'Content' },
        ];
        if (sql.includes('FROM roles')) return [{ id: EMP, name: 'EMPLOYEE' }];
        if (sql.includes('FROM departments')) return [{ id: SD, name: 'Sales & Delivery' }];
        if (sql.includes('lower(u.email)=')) return [{ id: 'u-guru', email: 'guru.thanumoorthy@technoedgels.com', isActive: true, isSystemAccount: false, role: 'SUPER_ADMIN', membershipActive: true }];
        if (sql.includes('employee_id_te_seq')) return [{ last_value: 1n, is_called: true }];
        if (sql.includes('employee_id_allocations')) return [{ n: 1 }];
        return [];
      }),
    };
    jest.spyOn(prisma, '$transaction').mockImplementation((async (fn: any) => fn(tx)) as any);
    const users: any = { attendanceDefaultsForOnboarding: jest.fn(async () => ({ defaults: { shift: { id: 's' }, leavePolicy: { id: 'l' }, calendar: { id: 'h' }, weeklyOff: { id: 'w' } }, setupPending: false, reasonCodes: [] })) };
    const snap = await loadSnapshot(prisma, users, 'guru.thanumoorthy@technoedgels.com');
    expect(snap.duplicates.map((d) => d.name)).toEqual(['Mitali K']);
    expect(snap.surnameOnly.map((d) => d.name)).toEqual(['Pooja Kamble']);
    expect(snap.defaults.ok).toBe(true);
    expect(snap.employeeId.nextNumber).toBe(2);
    expect(tx.$executeRawUnsafe).toHaveBeenCalledWith('SET TRANSACTION READ ONLY');
    expect(sqls.join(' ')).not.toMatch(/\bpassword\b|"password"|tokenHash|\bINSERT\b|\bUPDATE\b|\bDELETE\b/i);
    const defaultsCall = users.attendanceDefaultsForOnboarding.mock.calls[0];
    expect(defaultsCall[0]).toBe(tx);
    expect(defaultsCall[1].toISOString().slice(0, 10)).toBe('2026-11-23');
  });
});
