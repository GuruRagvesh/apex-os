/**
 * Access-profile reconciliation tool: exact old-CRM function parity. The plan is pure; execution runs the REAL
 * SalesCrmAuthorizationService.update (the canonical audited administration path), built by the tool's own composition function,
 * over an in-memory database. Only the database driver is replaced.
 */
import { PrismaService } from '../../src/prisma/prisma.service';
import { EmailService } from '../../src/modules/platform/email/email.service';
import { NotificationsService } from '../../src/modules/operations/notifications/notifications.service';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { EntitlementProfileInput, EntitlementUserInput } from '../../src/modules/business/sales-crm/access/sales-crm-entitlement';
import {
  AccountRow, Loaded, MembershipRow, PROFILE_RECONCILIATION_REASON, PROFILE_TARGETS, SCOPE_RECONCILIATION_REASON, ReconcileOptions, Snapshot,
  assertLoopbackDatabase, blankOutboundProviders, composeAuthorization, loadSnapshot, parseArgs, planProfiles, reconcile,
} from '../../scripts/sales-crm-access-profile-reconcile';

const SD = 'd-sales-delivery';
const CT = 'd-corporate-training';
const OPS = 'd-ops';
const DEPARTMENTS = [{ id: SD, name: 'Sales & Delivery' }, { id: CT, name: 'Corporate Training' }, { id: OPS, name: 'Company / Operations' }];
const NOW = new Date('2026-11-23T12:00:00.000Z');

interface Seed { email: string; role: string; globalDept: string; crmDept: string | null; profileFunctions?: string[]; active?: boolean; /** Extra manager_dept_access departments (Apex-side; never changed by the tool). */ extraManaged?: string[] }
const SEEDS: Seed[] = [
  { email: 'ajay.singh@technoedgels.com', role: 'EMPLOYEE', globalDept: CT, crmDept: CT },
  { email: 'gunjan.ranglani@technoedgels.com', role: 'EMPLOYEE', globalDept: SD, crmDept: SD },
  { email: 'harshal.tilekar@technoedgels.com', role: 'EMPLOYEE', globalDept: SD, crmDept: SD, profileFunctions: ['CLIENT_MEETING', 'FOLLOW_UP', 'PRE_SALES'] },
  { email: 'krunal.mehta@technoedgels.com', role: 'MANAGER', globalDept: CT, crmDept: CT },
  { email: 'pavan.lalwani@technoedgels.com', role: 'ADMIN', globalDept: OPS, crmDept: null },
  { email: 'snehal.p@technoedgels.com', role: 'EMPLOYEE', globalDept: SD, crmDept: SD, profileFunctions: ['CLIENT_MEETING', 'FOLLOW_UP', 'PRE_SALES', 'SOURCING'] },
  { email: 'guru.thanumoorthy@technoedgels.com', role: 'SUPER_ADMIN', globalDept: OPS, crmDept: null },
  { email: 'sumedh.sadaphal@technoedgels.com', role: 'TEAM_LEAD', globalDept: SD, crmDept: SD },
  { email: 'sushant.gire@technoedgels.com', role: 'EMPLOYEE', globalDept: SD, crmDept: SD },
  { email: 'tejas.kadam@technoedgels.com', role: 'MANAGER', globalDept: OPS, crmDept: SD, extraManaged: [CT, OPS] },
  { email: 'vaishnavi@technoedgels.com', role: 'EMPLOYEE', globalDept: CT, crmDept: CT },
];
const idOf = (email: string) => `id-${email}`;
const profileOf = (functions: string[], over: Partial<EntitlementProfileInput> = {}): EntitlementProfileInput => ({
  mode: 'DERIVED', startsAt: null, expiresAt: null, scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], functions: functions as any, actionOverrides: [], reason: null, endedAt: null, employmentPeriodId: null, version: 1, ...over,
} as EntitlementProfileInput);

/** A pure snapshot (no database) built from the seeds, with the real entitlement inputs. */
function snapshot(seeds: Seed[] = SEEDS, over: { profiles?: Record<string, EntitlementProfileInput | null>; memberships?: MembershipRow[]; accounts?: AccountRow[] } = {}): Snapshot {
  const accounts: AccountRow[] = over.accounts ?? seeds.map((s) => ({ id: idOf(s.email), email: s.email, isActive: s.active ?? true, isSystemAccount: false, role: s.role }));
  const memberships: MembershipRow[] = over.memberships ?? seeds.map((s) => ({ userId: idOf(s.email), state: 'ACTIVE', departmentName: s.crmDept ? DEPARTMENTS.find((d) => d.id === s.crmDept)!.name : null }));
  const loaded: Record<string, Loaded> = {};
  const managed: Record<string, string[]> = {};
  for (const s of seeds) {
    const user: EntitlementUserInput = {
      id: idOf(s.email), roleName: s.role, departmentId: s.globalDept, isActive: s.active ?? true, isSystemAccount: false, employmentState: 'ACTIVE', accessEndsAt: null,
      departmentDefaultAccess: true, currentEmploymentPeriodId: null, crmMember: true, crmDepartmentId: s.crmDept,
    };
    const profile = over.profiles && idOf(s.email) in over.profiles ? over.profiles[idOf(s.email)] : s.profileFunctions ? profileOf(s.profileFunctions) : null;
    loaded[idOf(s.email)] = { user, profile, ctx: { managedDepartmentIds: s.role === 'MANAGER' ? [s.crmDept ?? s.globalDept, ...(s.extraManaged ?? [])] : [], ledTeamIds: [] } };
    managed[idOf(s.email)] = s.role === 'MANAGER' ? [s.crmDept ?? s.globalDept, ...(s.extraManaged ?? [])].map((id) => DEPARTMENTS.find((d) => d.id === id)!.name) : [];
  }
  return { accounts, memberships, departments: DEPARTMENTS, loaded, managedDepartmentNames: managed, now: NOW };
}
const options = (over: Partial<ReconcileOptions> = {}): ReconcileOptions => ({ apply: false, actorEmail: 'guru.thanumoorthy@technoedgels.com', ...over });
const person = (plan: ReturnType<typeof planProfiles>, email: string) => plan.people.find((p) => p.email === email)!;

describe('access-profile reconciliation — arguments and safety', () => {
  it('is a dry run by default; --apply is explicit', () => {
    expect(parseArgs([]).apply).toBe(false);
    expect(parseArgs(['--apply']).apply).toBe(true);
  });
  it('accepts no credentials, remote or unknown flags, and never echoes them', () => {
    expect(() => parseArgs(['--password=hunter2'])).toThrow(/refused option/);
    expect(() => parseArgs(['--password=hunter2'])).not.toThrow(/hunter2/);
    expect(() => parseArgs(['--allow-remote'])).toThrow(/refused option/);
    expect(() => parseArgs(['--email=a@b.c'])).toThrow(/Unknown/);
  });
  it('is local-only whatever the environment says', () => {
    expect(assertLoopbackDatabase('postgresql://u:p@127.0.0.1:5433/db')).toBe('127.0.0.1');
    process.env.SALES_CRM_RECONCILE_REMOTE_APPROVAL = 'approved:db.example.com';
    try { expect(() => assertLoopbackDatabase('postgresql://u:p@db.example.com/db')).toThrow(/not a loopback/); } finally { delete process.env.SALES_CRM_RECONCILE_REMOTE_APPROVAL; }
  });
  it('the approved targets are exactly the agreed function sets', () => {
    const fn = Object.fromEntries(PROFILE_TARGETS.map((t) => [t.email.split('@')[0], t.functions]));
    expect(fn).toEqual({
      'ajay.singh': ['PRE_SALES', 'SOURCING'], 'gunjan.ranglani': ['PRE_SALES'], 'harshal.tilekar': ['PRE_SALES'], 'krunal.mehta': ['LEADERSHIP'], 'pavan.lalwani': null,
      'snehal.p': ['PRE_SALES', 'SOURCING'], 'guru.thanumoorthy': null, 'sumedh.sadaphal': ['CLIENT_MEETING', 'DEAL_CLOSING', 'FOLLOW_UP', 'LEADERSHIP', 'PRE_SALES', 'SALES'],
      'sushant.gire': ['DELIVERY_OPERATION', 'PRE_SALES', 'SOURCING'], 'tejas.kadam': ['LEADERSHIP'], vaishnavi: ['PRE_SALES', 'SOURCING'], 'mitali.kamble': ['PRE_SALES'],
    });
  });
  it('builds the real administration service with every outbound provider blanked', () => {
    process.env.VAPID_PRIVATE_KEY = 'fake'; process.env.RESEND_API_KEY = 're_fake';
    const authz = composeAuthorization(new PrismaService());
    expect(authz).toBeInstanceOf(SalesCrmAuthorizationService);
    expect(process.env.VAPID_PRIVATE_KEY).toBeUndefined();
    expect(process.env.RESEND_API_KEY).toBeUndefined();
    expect((authz as any).email).toBeInstanceOf(EmailService);
    expect((authz as any).notifications).toBeInstanceOf(NotificationsService);
    expect((authz as any).gateway).toBeFalsy();
    blankOutboundProviders();
  });
});

describe('access-profile reconciliation — plan', () => {
  it('plans exact function parity: 9 changes, the two administrators skipped, Mitali pending, nothing blocked', () => {
    const plan = planProfiles(snapshot(), options());
    expect(plan.blockers).toEqual([]);
    const statuses = Object.fromEntries(plan.people.map((p) => [p.email.split('@')[0], p.status]));
    expect(statuses).toEqual({
      'ajay.singh': 'READY', 'gunjan.ranglani': 'READY', 'harshal.tilekar': 'READY', 'krunal.mehta': 'READY', 'pavan.lalwani': 'SKIP_ADMIN', 'snehal.p': 'READY', 'guru.thanumoorthy': 'SKIP_ADMIN',
      'sumedh.sadaphal': 'READY', 'sushant.gire': 'READY', 'tejas.kadam': 'READY', vaishnavi: 'READY', 'mitali.kamble': 'PENDING_ONBOARDING',
    });
    expect(person(plan, 'mitali.kamble@technoedgels.com').accountId).toBeNull();
  });

  it('Harshal and Snehal lose CLIENT_MEETING and FOLLOW_UP (and only meetings.manage with them); nothing else is removed', () => {
    const plan = planProfiles(snapshot(), options());
    for (const email of ['harshal.tilekar@technoedgels.com', 'snehal.p@technoedgels.com']) {
      const p = person(plan, email);
      expect(p.before!.functions).toEqual(expect.arrayContaining(['CLIENT_MEETING', 'FOLLOW_UP']));
      expect(p.after!.functions).not.toContain('CLIENT_MEETING');
      expect(p.after!.functions).not.toContain('FOLLOW_UP');
      expect(p.removed).toEqual(['meetings.manage']);
      expect(p.added).toEqual([]);
    }
  });

  it('Gunjan and Ajay gain exactly what PRE_SALES (and SOURCING) give, and become lead-owner eligible', () => {
    const plan = planProfiles(snapshot(), options());
    const gunjan = person(plan, 'gunjan.ranglani@technoedgels.com');
    expect(gunjan.before!.actions).toEqual(['crm.workspace.open', 'dashboard.reports.view']);
    expect(gunjan.after!.functions).toEqual(['PRE_SALES']);
    expect(gunjan.after!.leadOwner).toBe(true);
    expect(gunjan.after!.sourcingOwner).toBe(false);
    const ajay = person(plan, 'ajay.singh@technoedgels.com');
    expect(ajay.after!.functions).toEqual(['PRE_SALES', 'SOURCING']);
    expect(ajay.after!.sourcingOwner).toBe(true);
    expect(ajay.after!.trainerBudget).toBe(true);
  });

  it('scope changes only where the approved policy names it: Tejas and Sumedh get explicit Sales & Delivery DEPARTMENT scope; everyone else is unchanged', () => {
    const plan = planProfiles(snapshot(), options());
    const scoped = ['tejas.kadam@technoedgels.com', 'sumedh.sadaphal@technoedgels.com'];
    for (const p of plan.people.filter((x) => x.before && x.after && x.status === 'READY')) expect(p.scopeUnchanged).toBe(!scoped.includes(p.email));
    expect(person(plan, 'sushant.gire@technoedgels.com').after!.scope.level).toBe('OWN');
    expect(person(plan, 'krunal.mehta@technoedgels.com').after!.scope).toEqual({ level: 'DEPARTMENT', departments: ['Corporate Training'], teams: 0 });
    // Tejas: his CRM scope narrows to Sales & Delivery (before, an explicit scope was never set and his managed departments applied in production)
    expect(person(plan, 'tejas.kadam@technoedgels.com').before!.scope.departments).toEqual(['Company / Operations', 'Corporate Training', 'Sales & Delivery']);
    expect(person(plan, 'tejas.kadam@technoedgels.com').after!.scope).toEqual({ level: 'DEPARTMENT', departments: ['Sales & Delivery'], teams: 0 });
    // Sumedh: TEAM with no teams becomes the approved Sales & Delivery department scope (no fake team)
    expect(person(plan, 'sumedh.sadaphal@technoedgels.com').before!.scope).toEqual({ level: 'TEAM', departments: [], teams: 0 });
    expect(person(plan, 'sumedh.sadaphal@technoedgels.com').after!.scope).toEqual({ level: 'DEPARTMENT', departments: ['Sales & Delivery'], teams: 0 });
    expect(plan.blockers).toEqual([]);
    expect(plan.people.filter((x) => x.status === 'BLOCKED')).toEqual([]);
  });

  it('the Manager baseline already carries the approved operations; LEADERSHIP adds no new action, and Krunal can own leads and work Deals', () => {
    const plan = planProfiles(snapshot(), options());
    const krunal = person(plan, 'krunal.mehta@technoedgels.com');
    expect(krunal.added).toEqual([]);
    expect(krunal.before!.audit).toBe(true);
    expect(krunal.after!.audit).toBe(true);
    expect(krunal.after!.leadOwner).toBe(true);
    expect(krunal.after!.dealsWork).toBe(true);
    expect(krunal.after!.analytics).toBe(true);
    for (const reserved of ['leads.delete', 'leads.export', 'leads.sensitive.edit', 'crm.settings.manage', 'crm.access.admin', 'database.manage', 'database.archive', 'database.import', 'database.export']) expect(krunal.after!.actions).not.toContain(reserved);
  });

  it('flags what the approved function table grants that the old CRM guarded differently (information, not a block)', () => {
    const plan = planProfiles(snapshot(), options());
    expect(person(plan, 'gunjan.ranglani@technoedgels.com').flags.join('|')).toMatch(/leads\.reassign/);
    expect(person(plan, 'gunjan.ranglani@technoedgels.com').flags.join('|')).toMatch(/leads\.import/);
    expect(person(plan, 'pavan.lalwani@technoedgels.com').flags).toEqual([]);
  });

  it('is idempotent in the plan: a profile that already equals the approved set is skipped', () => {
    const profiles: Record<string, EntitlementProfileInput> = {};
    for (const t of PROFILE_TARGETS) if (t.functions) profiles[idOf(t.email)] = profileOf(t.functions, t.scope ? ({ scopeLevel: t.scope.level, scopeDepartmentIds: [SD] } as any) : {});
    const plan = planProfiles(snapshot(SEEDS, { profiles }), options());
    expect(plan.people.filter((p) => p.status === 'READY')).toEqual([]);
    expect(plan.people.filter((p) => p.status === 'ALREADY_CURRENT')).toHaveLength(9);
  });

  it('a globally inactive approved person (Ajay before reactivation) is DEFERRED: nothing is written for them and nobody else is blocked', () => {
    const s = snapshot();
    const plan = planProfiles({ ...s, accounts: s.accounts.map((a) => (a.email.startsWith('ajay') ? { ...a, isActive: false } : a)) }, options());
    expect(person(plan, 'ajay.singh@technoedgels.com')).toMatchObject({ status: 'DEFERRED_INACTIVE', blockers: [] });
    expect(plan.people.filter((p) => p.status === 'BLOCKED')).toEqual([]);
    expect(person(plan, 'harshal.tilekar@technoedgels.com').status).toBe('READY');
  });

  it('Gunjan with no account (staging) is pending onboarding, not a blocker', () => {
    const s = snapshot();
    const plan = planProfiles({ ...s, accounts: s.accounts.filter((a) => !a.email.startsWith('gunjan')) }, options());
    expect(person(plan, 'gunjan.ranglani@technoedgels.com').status).toBe('PENDING_ONBOARDING');
    expect(plan.people.filter((p) => p.status === 'BLOCKED')).toEqual([]);
  });

  it.each([
    ['an ambiguous email', (s: Snapshot) => ({ ...s, accounts: [...s.accounts, { ...s.accounts[0], id: 'dup', email: s.accounts[0].email.toUpperCase() }] }), /more than one account/],
    ['a missing membership', (s: Snapshot) => ({ ...s, memberships: s.memberships.filter((m) => m.userId !== idOf('ajay.singh@technoedgels.com')) }), /no ACTIVE Sales CRM membership/],
    ['a removed membership', (s: Snapshot) => ({ ...s, memberships: s.memberships.map((m) => (m.userId === idOf('ajay.singh@technoedgels.com') ? { ...m, state: 'REMOVED' } : m)) }), /no ACTIVE Sales CRM membership/],
    ['a role mismatch', (s: Snapshot) => ({ ...s, accounts: s.accounts.map((a) => (a.email.startsWith('krunal') ? { ...a, role: 'EMPLOYEE' } : a)) }), /role mismatch/],
    ['a different CRM department on the membership', (s: Snapshot) => ({ ...s, memberships: s.memberships.map((m) => (m.userId === idOf('gunjan.ranglani@technoedgels.com') ? { ...m, departmentName: 'Corporate Training' } : m)) }), /membership CRM department/],
    ['a missing department', (s: Snapshot) => ({ ...s, departments: s.departments.filter((d) => d.id !== CT) }), /not found/],
    ['a missing account', (s: Snapshot) => ({ ...s, accounts: s.accounts.filter((a) => !a.email.startsWith('vaishnavi')) }), /no account has this email/],
  ])('blocks on %s', (_name, mutate, message) => {
    const plan = planProfiles(mutate(snapshot()), options());
    expect(plan.people.flatMap((p) => p.blockers).join('|')).toMatch(message);
    expect(plan.people.some((p) => p.status === 'BLOCKED')).toBe(true);
  });

  it('blocks on an existing GRANT/DENY profile, or a profile with scope, overrides or dates (they would be silently dropped)', () => {
    const id = idOf('ajay.singh@technoedgels.com');
    const check = (profile: EntitlementProfileInput, message: RegExp) => {
      const plan = planProfiles(snapshot(SEEDS, { profiles: { [id]: profile } }), options());
      expect(person(plan, 'ajay.singh@technoedgels.com').blockers.join('|')).toMatch(message);
    };
    check(profileOf(['PRE_SALES'], { mode: 'GRANT' } as any), /GRANT profile would be overwritten/);
    check(profileOf([], { mode: 'DENY' } as any), /DENY profile would be overwritten/);
    check(profileOf(['PRE_SALES'], { scopeLevel: 'DEPARTMENT', scopeDepartmentIds: [CT] } as any), /scope override/);
    check(profileOf(['PRE_SALES'], { actionOverrides: [{ action: 'leads.delete', effect: 'DENY' }] } as any), /action overrides/);
    check(profileOf(['PRE_SALES'], { expiresAt: new Date('2027-01-01') } as any), /dates/);
  });

  it('refuses an actor who is not an active administrator member', () => {
    expect(planProfiles(snapshot(), options({ actorEmail: 'ajay.singh@technoedgels.com' })).blockers.join('|')).toMatch(/active ADMIN or SUPER_ADMIN/);
    const noMember = snapshot(SEEDS, { memberships: snapshot().memberships.filter((m) => m.userId !== idOf('guru.thanumoorthy@technoedgels.com')) });
    expect(planProfiles(noMember, options()).blockers.join('|')).toMatch(/ACTIVE Sales CRM member/);
  });

  it('an administrator with a plain stale DERIVED profile is planned for removal; an ended one is left alone; a non-plain one blocks', () => {
    const id = idOf('pavan.lalwani@technoedgels.com');
    expect(person(planProfiles(snapshot(SEEDS, { profiles: { [id]: profileOf(['PRE_SALES']) } }), options()), 'pavan.lalwani@technoedgels.com').status).toBe('REMOVE_STALE_ADMIN_PROFILE');
    expect(person(planProfiles(snapshot(SEEDS, { profiles: { [id]: profileOf(['PRE_SALES'], { endedAt: new Date('2026-11-01') }) } }), options()), 'pavan.lalwani@technoedgels.com').status).toBe('SKIP_ADMIN');
    expect(person(planProfiles(snapshot(SEEDS, { profiles: { [id]: profileOf(['PRE_SALES'], { mode: 'GRANT' } as any) } }), options()), 'pavan.lalwani@technoedgels.com').status).toBe('BLOCKED');
  });
});

/** An in-memory database just rich enough for authz.load, validate, applyInTx, removeInTx and recordState. */
function world(opts: { seeds?: Seed[]; failOn?: string } = {}) {
  const seeds = opts.seeds ?? SEEDS;
  const store = new Map<string, any>(); // userId -> profile row
  seeds.forEach((s, i) => { if (s.profileFunctions) store.set(idOf(s.email), { id: `p-${i}`, userId: idOf(s.email), mode: 'DERIVED', startsAt: null, expiresAt: null, scopeLevel: null, reason: null, endedAt: null, endedCause: null, endedById: null, employmentPeriodId: null, version: 1, functions: [...s.profileFunctions] }); });
  const audits: any[] = []; const states = new Map<string, any>();
  const row = (u: Seed) => {
    const p = store.get(idOf(u.email));
    return {
      id: idOf(u.email), isActive: u.active ?? true, isSystemAccount: false, employmentState: 'ACTIVE', accessEndsAt: null, departmentId: u.globalDept,
      role: { name: u.role }, department: { salesCrmDefaultAccess: true },
      salesCrmAccessProfile: p ? { ...p, functions: p.functions.map((f: string) => ({ function: f })), scopeDepartments: (p.scopeDeptIds ?? []).map((departmentId: string) => ({ departmentId })), scopeTeams: [], actionOverrides: [] } : null,
      salesCrmMember: { state: 'ACTIVE', departmentId: u.crmDept },
    };
  };
  const tx: any = {
    user: { findUnique: jest.fn(async ({ where }: any) => { const u = seeds.find((s) => idOf(s.email) === where.id); return u ? row(u) : null; }) },
    employmentPeriod: { findFirst: jest.fn(async () => null) },
    managerDeptAccess: { findMany: jest.fn(async () => []) },
    team: { findMany: jest.fn(async () => []) },
    salesCrmAccessProfile: {
      findUnique: jest.fn(async ({ where }: any) => store.get(where.userId) ?? null),
      create: jest.fn(async ({ data }: any) => { if (opts.failOn && data.userId === opts.failOn) throw new Error('simulated failure'); const created = { id: `new-${store.size}`, functions: [], version: 1, endedAt: null, ...data }; store.set(data.userId, created); return created; }),
      updateMany: jest.fn(async ({ where, data }: any) => { const p = [...store.values()].find((x) => x.id === where.id && x.version === where.version); if (!p) return { count: 0 }; const { version, ...rest } = data; Object.assign(p, rest, { version: p.version + 1 }); return { count: 1 }; }),
    },
    salesCrmAccessFunction: {
      deleteMany: jest.fn(async ({ where }: any) => { const p = [...store.values()].find((x) => x.id === where.profileId); if (p) p.functions = []; return { count: 0 }; }),
      createMany: jest.fn(async ({ data }: any) => { const p = [...store.values()].find((x) => x.id === data[0].profileId); p.functions = data.map((d: any) => d.function); return { count: data.length }; }),
    },
    salesCrmScopeDepartment: {
      deleteMany: jest.fn(async ({ where }: any) => { const p = [...store.values()].find((x) => x.id === where.profileId); if (p) p.scopeDeptIds = []; return { count: 0 }; }),
      createMany: jest.fn(async ({ data }: any) => { const p = [...store.values()].find((x) => x.id === data[0]?.profileId); if (p) p.scopeDeptIds = data.map((d: any) => d.departmentId); return { count: data.length }; }),
    },
    salesCrmScopeTeam: { deleteMany: jest.fn(async () => ({ count: 0 })), createMany: jest.fn(async () => ({ count: 0 })) },
    salesCrmActionOverride: { deleteMany: jest.fn(async () => ({ count: 0 })), createMany: jest.fn(async () => ({ count: 0 })) },
    salesCrmAccessAudit: { create: jest.fn(async ({ data }: any) => { audits.push(data); return data; }) },
    salesCrmAccessState: { upsert: jest.fn(async ({ where, create }: any) => { states.set(where.userId, create); return create; }) },
    salesCrmMember: { update: jest.fn(), create: jest.fn(), upsert: jest.fn() },
    department: { update: jest.fn() },
    role: { update: jest.fn() },
  };
  const prisma = new PrismaService();
  jest.spyOn(prisma.department, 'count').mockImplementation((async ({ where }: any) => (where?.id?.in ?? []).filter((id: string) => DEPARTMENTS.some((d) => d.id === id)).length) as any);
  jest.spyOn(prisma, '$transaction').mockImplementation((async (fn: any) => fn(tx)) as any);
  jest.spyOn(prisma.user, 'findUnique').mockImplementation(((args: any) => tx.user.findUnique(args)) as any);
  jest.spyOn(prisma.salesCrmAccessState, 'upsert').mockImplementation(((args: any) => tx.salesCrmAccessState.upsert(args)) as any);
  const rawTx: any = {
    ...tx,
    $executeRawUnsafe: jest.fn(async () => 0),
    $queryRawUnsafe: jest.fn(async (sql: string) => {
      if (sql.includes('FROM users u')) return seeds.map((s) => ({ id: idOf(s.email), email: s.email, isActive: s.active ?? true, isSystemAccount: false, role: s.role }));
      if (sql.includes('FROM sales_crm_members')) return seeds.map((s) => ({ userId: idOf(s.email), state: 'ACTIVE', departmentName: s.crmDept ? DEPARTMENTS.find((d) => d.id === s.crmDept)!.name : null }));
      if (sql.includes('FROM departments')) return DEPARTMENTS;
      if (sql.includes('manager_dept_access')) return [];
      throw new Error(`unexpected SQL: ${sql.slice(0, 50)}`);
    }),
  };
  (prisma.$transaction as any).mockImplementation(async (fn: any) => fn(rawTx));
  return { prisma, store, audits, states, tx };
}

describe('access-profile reconciliation — execution through the real administration service', () => {
  afterEach(() => jest.restoreAllMocks());
  const outbound = () => [
    jest.spyOn(NotificationsService.prototype, 'create' as any).mockResolvedValue(undefined as never),
    ...Object.getOwnPropertyNames(EmailService.prototype).filter((n) => n !== 'constructor' && n !== 'initResend' && typeof (EmailService.prototype as any)[n] === 'function').map((n) => jest.spyOn(EmailService.prototype as any, n).mockResolvedValue(undefined as never)),
  ];
  const run = async (w: ReturnType<typeof world>, apply: boolean) => {
    const authz = composeAuthorization(w.prisma);
    return reconcile(() => loadSnapshot(w.prisma, authz), authz, options({ apply }));
  };

  it('a dry run (the default) writes nothing', async () => {
    const w = world();
    const report = await run(w, false);
    expect(report.mode).toBe('DRY_RUN');
    expect(report.counts).toMatchObject({ planned: 9, changed: 0, skippedAdmin: 2, pendingOnboarding: 1, blocked: 0 });
    expect(w.audits).toEqual([]);
    expect(w.tx.salesCrmAccessProfile.create).not.toHaveBeenCalled();
    expect(w.tx.salesCrmAccessProfile.updateMany).not.toHaveBeenCalled();
  });

  it('--apply writes exact DERIVED function sets through the audited service, with one audit row each and no message sent', async () => {
    const w = world();
    const spies = outbound();
    const report = await run(w, true);
    expect(report.failed).toBeNull();
    expect(report.counts.changed).toBe(9);
    const fn = (email: string) => [...(w.store.get(idOf(email))?.functions ?? [])].sort();
    expect(fn('ajay.singh@technoedgels.com')).toEqual(['PRE_SALES', 'SOURCING']);
    expect(fn('gunjan.ranglani@technoedgels.com')).toEqual(['PRE_SALES']);
    expect(fn('harshal.tilekar@technoedgels.com')).toEqual(['PRE_SALES']); // CLIENT_MEETING and FOLLOW_UP removed
    expect(fn('snehal.p@technoedgels.com')).toEqual(['PRE_SALES', 'SOURCING']);
    expect(fn('krunal.mehta@technoedgels.com')).toEqual(['LEADERSHIP']);
    expect(fn('tejas.kadam@technoedgels.com')).toEqual(['LEADERSHIP']);
    expect(fn('sumedh.sadaphal@technoedgels.com')).toEqual(['CLIENT_MEETING', 'DEAL_CLOSING', 'FOLLOW_UP', 'LEADERSHIP', 'PRE_SALES', 'SALES']);
    expect(fn('sushant.gire@technoedgels.com')).toEqual(['DELIVERY_OPERATION', 'PRE_SALES', 'SOURCING']);
    expect(fn('vaishnavi@technoedgels.com')).toEqual(['PRE_SALES', 'SOURCING']);
    expect(w.store.has(idOf('pavan.lalwani@technoedgels.com'))).toBe(false);
    expect(w.store.has(idOf('guru.thanumoorthy@technoedgels.com'))).toBe(false);
    for (const [userId, profile] of w.store.entries()) {
      const scoped = userId === idOf('tejas.kadam@technoedgels.com') || userId === idOf('sumedh.sadaphal@technoedgels.com');
      expect(profile).toMatchObject({ mode: 'DERIVED', scopeLevel: scoped ? 'DEPARTMENT' : null });
      expect(profile.scopeDeptIds ?? []).toEqual(scoped ? [SD] : []);
    }
    expect(w.audits).toHaveLength(9);
    expect(w.audits.filter((a) => a.action === 'PROFILE_CREATED')).toHaveLength(7);
    expect(w.audits.filter((a) => a.action === 'PROFILE_UPDATED')).toHaveLength(2);
    expect(new Set(w.audits.map((a) => a.reason ?? null))).toEqual(new Set([PROFILE_RECONCILIATION_REASON, SCOPE_RECONCILIATION_REASON])); // documented reasons only
    expect(w.audits.filter((a) => a.reason === SCOPE_RECONCILIATION_REASON)).toHaveLength(2); // exactly Tejas and Sumedh
    expect([...w.store.entries()].every(([userId, p]) => p.reason === (userId === idOf('tejas.kadam@technoedgels.com') || userId === idOf('sumedh.sadaphal@technoedgels.com') ? SCOPE_RECONCILIATION_REASON : PROFILE_RECONCILIATION_REASON))).toBe(true);
    expect(w.audits.every((a) => a.actorId === idOf('guru.thanumoorthy@technoedgels.com'))).toBe(true);
    spies.forEach((spy) => expect(spy).not.toHaveBeenCalled());
    expect(w.tx.salesCrmMember.update).not.toHaveBeenCalled();
    expect(w.tx.department.update).not.toHaveBeenCalled();
    expect(w.tx.role.update).not.toHaveBeenCalled();
    expect((w.tx.user as any).update).toBeUndefined(); // global accounts are never written
  });

  it('a re-run is idempotent: nothing is written and no audit row is added', async () => {
    const w = world();
    await run(w, true);
    const audits = w.audits.length;
    const again = await run(w, true);
    expect(again.counts).toMatchObject({ planned: 0, changed: 0, skippedCurrent: 9, blocked: 0 });
    expect(w.audits).toHaveLength(audits);
  });

  it('a blocker stops the whole apply before any write', async () => {
    const w = world({ seeds: SEEDS.map((s) => (s.email.startsWith('krunal') ? { ...s, role: 'EMPLOYEE' } : s)) });
    const report = await run(w, true);
    expect(report.counts.blocked).toBe(1);
    expect(report.counts.changed).toBe(0);
    expect(report.notAttempted.length).toBe(report.counts.notAttempted);
    expect(w.audits).toEqual([]);
    expect(w.tx.salesCrmAccessProfile.create).not.toHaveBeenCalled();
  });

  it('stops at the first failure with a precise partial-result report', async () => {
    const w = world({ failOn: idOf('gunjan.ranglani@technoedgels.com') });
    const report = await run(w, true);
    expect(report.failed).toEqual({ email: 'gunjan.ranglani@technoedgels.com', message: 'simulated failure' });
    expect(report.applied).toEqual(['ajay.singh@technoedgels.com']);
    expect(report.notAttempted).toEqual(['harshal.tilekar@technoedgels.com', 'krunal.mehta@technoedgels.com', 'snehal.p@technoedgels.com', 'sumedh.sadaphal@technoedgels.com', 'sushant.gire@technoedgels.com', 'tejas.kadam@technoedgels.com', 'vaishnavi@technoedgels.com']);
  });

  it('the resulting effective actions match the plan exactly (what the dry run shows is what the evaluator gives after the write)', async () => {
    const w = world();
    const before = planProfiles(await (async () => { const authz = composeAuthorization(w.prisma); return loadSnapshot(w.prisma, authz); })(), options());
    await run(w, true);
    const authz = composeAuthorization(w.prisma);
    const after = planProfiles(await loadSnapshot(w.prisma, authz), options());
    for (const planned of before.people.filter((p) => p.status === 'READY')) {
      expect(after.people.find((p) => p.email === planned.email)!.before!.actions).toEqual(planned.after!.actions);
    }
  });
});
