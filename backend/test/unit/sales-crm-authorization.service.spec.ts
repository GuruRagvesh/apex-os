/**
 * Sales CRM Phase 0B — SalesCrmAuthorizationService against an in-memory
 * Prisma double: validation, audit, optimistic concurrency, notifications
 * and company-timezone date handling.
 */
import { BadRequestException, ConflictException } from '@nestjs/common';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';

function makeDb() {
  const state: any = {
    users: {
      target: { id: 'target', isActive: true, isSystemAccount: false, employmentState: 'ACTIVE', accessEndsAt: null, departmentId: 'ops', role: { name: 'EMPLOYEE' }, email: 't@example.com', name: 'Target' },
      tejas: { id: 'tejas', isActive: true, isSystemAccount: false, employmentState: 'ACTIVE', accessEndsAt: null, departmentId: 'ops', role: { name: 'MANAGER' }, email: 'tj@example.com', name: 'Tejas' },
      boss: { id: 'boss', isActive: true, isSystemAccount: false, employmentState: 'ACTIVE', accessEndsAt: null, departmentId: 'ops', role: { name: 'ADMIN' }, email: 'b@example.com', name: 'Boss' },
    },
    departments: { ops: { id: 'ops', salesCrmDefaultAccess: false }, sales: { id: 'sales', salesCrmDefaultAccess: true } },
    profiles: {} as Record<string, any>,
    functions: [] as any[], scopeDepartments: [] as any[], scopeTeams: [] as any[], overrides: [] as any[],
    audits: [] as any[], notifications: [] as any[],
  };
  let seq = 0;
  const profileWithRelations = (p: any) => p && ({
    ...p,
    functions: state.functions.filter((f: any) => f.profileId === p.id).map((f: any) => ({ function: f.function })),
    scopeDepartments: state.scopeDepartments.filter((d: any) => d.profileId === p.id).map((d: any) => ({ departmentId: d.departmentId })),
    scopeTeams: state.scopeTeams.filter((t: any) => t.profileId === p.id).map((t: any) => ({ teamId: t.teamId })),
    actionOverrides: state.overrides.filter((o: any) => o.profileId === p.id).map((o: any) => ({ action: o.action, effect: o.effect })),
  });
  const db: any = {
    user: {
      findUnique: jest.fn(async ({ where }: any) => {
        const u = state.users[where.id];
        if (!u) return null;
        const profile = Object.values(state.profiles).find((p: any) => p.userId === u.id);
        return { ...u, department: u.departmentId ? { salesCrmDefaultAccess: state.departments[u.departmentId]?.salesCrmDefaultAccess ?? false } : null, salesCrmAccessProfile: profileWithRelations(profile) ?? null,
          // Everyone in these fixtures is an ACTIVE CRM member unless a case sets `salesCrmMember` itself (null = not a member).
          salesCrmMember: u.salesCrmMember === undefined ? { state: 'ACTIVE', displayName: null, departmentId: null } : u.salesCrmMember };
      }),
      findMany: jest.fn(async () => Object.values(state.users).map((u: any) => ({ id: u.id, name: u.name }))),
    },
    employmentPeriod: { findFirst: jest.fn(async () => ({ id: 'p1' })) },
    managerDeptAccess: { findMany: jest.fn(async () => []) },
    team: { findMany: jest.fn(async () => []), count: jest.fn(async ({ where }: any) => where.id.in.filter((id: string) => id === 'team-1').length) },
    department: { count: jest.fn(async ({ where }: any) => where.id.in.filter((id: string) => state.departments[id]).length) },
    salesCrmAccessProfile: {
      findUnique: jest.fn(async ({ where }: any) => Object.values(state.profiles).find((p: any) => p.userId === where.userId) ?? null),
      create: jest.fn(async ({ data }: any) => { const p = { id: `prof-${++seq}`, version: 1, ...data }; state.profiles[p.id] = p; return p; }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const p = state.profiles[where.id];
        if (!p || p.version !== where.version) return { count: 0 };
        const { version, ...rest } = data;
        Object.assign(p, rest, { version: p.version + (version?.increment ?? 0) });
        return { count: 1 };
      }),
    },
    salesCrmAccessFunction: { deleteMany: jest.fn(async ({ where }: any) => { state.functions = state.functions.filter((f: any) => f.profileId !== where.profileId); }), createMany: jest.fn(async ({ data }: any) => { state.functions.push(...data); }) },
    salesCrmScopeDepartment: { deleteMany: jest.fn(async ({ where }: any) => { state.scopeDepartments = state.scopeDepartments.filter((f: any) => f.profileId !== where.profileId); }), createMany: jest.fn(async ({ data }: any) => { state.scopeDepartments.push(...data); }) },
    salesCrmScopeTeam: { deleteMany: jest.fn(async ({ where }: any) => { state.scopeTeams = state.scopeTeams.filter((f: any) => f.profileId !== where.profileId); }), createMany: jest.fn(async ({ data }: any) => { state.scopeTeams.push(...data); }) },
    salesCrmActionOverride: { deleteMany: jest.fn(async ({ where }: any) => { state.overrides = state.overrides.filter((f: any) => f.profileId !== where.profileId); }), createMany: jest.fn(async ({ data }: any) => { state.overrides.push(...data); }) },
    salesCrmAccessAudit: {
      create: jest.fn(async ({ data }: any) => { state.audits.push({ id: `a${state.audits.length}`, createdAt: new Date(), ...data }); }),
      findFirst: jest.fn(async () => state.audits[state.audits.length - 1] ?? null),
      findMany: jest.fn(async () => [...state.audits].reverse()),
    },
  };
  db.$transaction = jest.fn(async (fn: any) => fn(db));
  return { db, state };
}

function makeService(now = new Date('2026-11-02T12:00:00.000Z'), gateway?: any) {
  const { db, state } = makeDb();
  const tva: any = { now: () => now, companyTimezone: () => 'Asia/Kolkata' };
  const notifications: any = { create: jest.fn(async (...args: any[]) => { state.notifications.push(args); }) };
  const email: any = { sendEmail: jest.fn(async () => true) };
  const service = new SalesCrmAuthorizationService(db, tva, notifications, email, gateway);
  return { service, db, state, notifications, email };
}

describe('SalesCrmAuthorizationService', () => {
  it('grants access, records functions and writes an audit entry with before/after snapshots', async () => {
    const { service, state } = makeService();
    const out = await service.update('boss', 'target', { mode: 'GRANT', functions: ['PRE_SALES', 'SOURCING'], reason: 'Joining pre-sales' });
    expect(out.entitlement.hasWorkspaceAccess).toBe(true);
    expect(out.entitlement.functions).toEqual(['PRE_SALES', 'SOURCING']);
    expect(state.audits).toHaveLength(1);
    expect(state.audits[0]).toMatchObject({ userId: 'target', actorId: 'boss', action: 'PROFILE_CREATED', reason: 'Joining pre-sales' });
    expect(state.audits[0].before.entitlement.hasWorkspaceAccess).toBe(false);
    expect(state.audits[0].after.entitlement.hasWorkspaceAccess).toBe(true);
    // The decision is tied to the current employment period (rehire safety).
    expect(Object.values(state.profiles)[0]).toMatchObject({ employmentPeriodId: 'p1', createdById: 'boss', updatedById: 'boss' });
  });

  it('sends an Apex notification and a CRM-access email when access is gained', async () => {
    const { service, notifications, email } = makeService();
    await service.update('boss', 'target', { mode: 'GRANT', functions: ['SALES'], reason: 'New role' });
    expect(notifications.create).toHaveBeenCalledWith('target', 'Sales CRM access granted', expect.stringContaining('Sales'), 'SUCCESS', '/sales-crm', 'target', 'SalesCrmAccess');
    expect(email.sendEmail).toHaveBeenCalledWith('t@example.com', 'You now have Sales CRM access in Apex OS', expect.not.stringContaining('password'));
  });

  it('WP-20 B-U12: emits sales-crm:access-changed only after the change committed; a throwing gateway changes nothing', async () => {
    const order: string[] = [];
    const gateway = { emitSalesCrmAccessChanged: jest.fn(() => { order.push('emit'); throw new Error('socket down'); }) };
    const { service, db, state } = makeService(undefined, gateway);
    const inner = db.$transaction.getMockImplementation();
    db.$transaction.mockImplementation(async (fn: any) => { order.push('begin'); const r = await inner(fn); order.push('commit'); return r; });
    const out = await service.update('boss', 'target', { mode: 'GRANT', functions: ['SALES'], reason: 'New role' });
    expect(out.entitlement.hasWorkspaceAccess).toBe(true);
    expect(order).toEqual(['begin', 'commit', 'emit']);
    expect(gateway.emitSalesCrmAccessChanged).toHaveBeenCalledWith('target');
    expect(state.audits).toHaveLength(1);
  });

  it('an email failure does not undo the access change', async () => {
    const { service, email, state } = makeService();
    email.sendEmail.mockRejectedValueOnce(new Error('provider down'));
    const out = await service.update('boss', 'target', { mode: 'GRANT', functions: ['SALES'], reason: 'New role' });
    expect(out.entitlement.hasWorkspaceAccess).toBe(true);
    expect(state.audits).toHaveLength(1);
  });

  it('removal ends the profile, audits it and notifies the user', async () => {
    const { service, state, notifications } = makeService();
    await service.update('boss', 'target', { mode: 'GRANT', functions: ['SALES'], reason: 'New role' });
    const out = await service.remove('boss', 'target', 'Left the sales team');
    expect(out.entitlement.hasWorkspaceAccess).toBe(false);
    const p: any = Object.values(state.profiles)[0];
    expect(p).toMatchObject({ endedCause: 'MANUAL', endedById: 'boss' });
    expect(state.audits.map((a: any) => a.action)).toEqual(['PROFILE_CREATED', 'PROFILE_REMOVED']);
    expect(notifications.create).toHaveBeenLastCalledWith('target', 'Sales CRM access removed', expect.any(String), 'WARNING', '/sales-crm', 'target', 'SalesCrmAccess');
  });

  it('re-granting after removal starts a fresh live profile (manual removal is not silently restored)', async () => {
    const { service, state } = makeService();
    await service.update('boss', 'target', { mode: 'GRANT', functions: ['SALES'], reason: 'New role' });
    await service.remove('boss', 'target', 'Left');
    expect((await service.snapshot('target')).hasWorkspaceAccess).toBe(false);
    await service.update('boss', 'target', { mode: 'GRANT', functions: ['SALES'], reason: 'Back again' });
    expect((await service.snapshot('target')).hasWorkspaceAccess).toBe(true);
    expect(state.audits).toHaveLength(3);
  });

  it('rejects a stale expectedVersion with 409 (concurrent admin edits)', async () => {
    const { service } = makeService();
    await service.update('boss', 'target', { mode: 'GRANT', functions: ['SALES'], reason: 'First' });
    await service.update('boss', 'target', { mode: 'GRANT', functions: ['PRE_SALES'], reason: 'Second', expectedVersion: 1 });
    await expect(service.update('boss', 'target', { mode: 'GRANT', functions: ['SOURCING'], reason: 'Stale', expectedVersion: 1 })).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects a write that loses the version race inside the transaction', async () => {
    const { service, db } = makeService();
    await service.update('boss', 'target', { mode: 'GRANT', functions: ['SALES'], reason: 'First' });
    db.salesCrmAccessProfile.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.update('boss', 'target', { mode: 'GRANT', functions: ['SALES'], reason: 'Race' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('Tejas: DEPARTMENT scope override on the Sales & Delivery department, Apex department unchanged', async () => {
    const { service, state } = makeService();
    const out = await service.update('boss', 'tejas', { mode: 'GRANT', functions: ['LEADERSHIP'], scopeLevel: 'DEPARTMENT', scopeDepartmentIds: ['sales'], reason: 'Approved Sales & Delivery manager scope' });
    expect(out.entitlement.scope).toEqual({ level: 'DEPARTMENT', departmentIds: ['sales'], teamIds: [], overridden: true });
    expect(state.users.tejas.departmentId).toBe('ops');
    expect(state.users.tejas.role.name).toBe('MANAGER');
  });

  describe('validation', () => {
    const cases: Array<[string, any]> = [
      ['unknown mode', { mode: 'MAYBE', reason: 'x x x' }],
      ['unknown function', { mode: 'GRANT', functions: ['POST_SALES'], reason: 'x x x' }],
      ['missing reason on a grant', { mode: 'GRANT', functions: ['SALES'] }],
      ['missing reason on a denial', { mode: 'DENY' }],
      ['denial with functions', { mode: 'DENY', functions: ['SALES'], reason: 'x x x' }],
      ['unknown action override', { mode: 'GRANT', actionOverrides: [{ action: 'leads.nuke', effect: 'ALLOW' }], reason: 'x x x' }],
      ['override granting delete', { mode: 'GRANT', actionOverrides: [{ action: 'leads.delete', effect: 'ALLOW' }], reason: 'x x x' }],
      ['override granting access admin', { mode: 'GRANT', actionOverrides: [{ action: 'crm.access.admin', effect: 'ALLOW' }], reason: 'x x x' }],
      ['bad override effect', { mode: 'GRANT', actionOverrides: [{ action: 'leads.view', effect: 'MAYBE' }], reason: 'x x x' }],
      ['nonexistent scope department', { mode: 'GRANT', scopeLevel: 'DEPARTMENT', scopeDepartmentIds: ['nope'], reason: 'x x x' }],
      ['DEPARTMENT scope without departments', { mode: 'GRANT', scopeLevel: 'DEPARTMENT', reason: 'x x x' }],
      ['teams on a non-TEAM scope', { mode: 'GRANT', scopeLevel: 'OWN', scopeTeamIds: ['team-1'], reason: 'x x x' }],
      ['nonexistent team', { mode: 'GRANT', scopeLevel: 'TEAM', scopeTeamIds: ['team-404'], reason: 'x x x' }],
      ['unknown scope level', { mode: 'GRANT', scopeLevel: 'GALAXY', reason: 'x x x' }],
      ['expiry before start', { mode: 'GRANT', startsAt: '2026-11-10', expiresAt: '2026-11-09', reason: 'x x x' }],
      ['invalid date', { mode: 'GRANT', startsAt: 'next tuesday', reason: 'x x x' }],
      ['dates on DERIVED', { mode: 'DERIVED', startsAt: '2026-11-10' }],
    ];
    it.each(cases)('rejects %s', async (_label, input) => {
      const { service, state } = makeService();
      await expect(service.update('boss', 'target', input)).rejects.toBeInstanceOf(BadRequestException);
      expect(state.audits).toHaveLength(0);
    });

    it('refuses to configure an Admin (they always have full access)', async () => {
      const { service } = makeService();
      await expect(service.update('boss', 'boss', { mode: 'DENY', reason: 'x x x' })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('a DERIVED profile with only functions needs no reason', async () => {
      const { service } = makeService();
      await expect(service.update('boss', 'target', { mode: 'DERIVED', functions: ['PRE_SALES'] })).resolves.toBeDefined();
    });

    it('removal requires a reason', async () => {
      const { service } = makeService();
      await service.update('boss', 'target', { mode: 'GRANT', functions: ['SALES'], reason: 'New role' });
      await expect(service.remove('boss', 'target', '')).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('company timezone (Asia/Kolkata) date boundaries', () => {
    it('a date-only start begins at 00:00 IST (18:30 UTC the day before)', () => {
      const { service } = makeService();
      expect(service.parseBoundary('2026-11-10', 'start')!.toISOString()).toBe('2026-11-09T18:30:00.000Z');
    });
    it('a date-only expiry ends at the following 00:00 IST, so the whole last day is included', () => {
      const { service } = makeService();
      expect(service.parseBoundary('2026-11-10', 'end')!.toISOString()).toBe('2026-11-10T18:30:00.000Z');
    });
    it('a grant starting "today" in IST is active at 00:30 IST even though UTC is still yesterday', async () => {
      const { service } = makeService(new Date('2026-11-09T19:00:00.000Z')); // 00:30 IST on 10 Nov
      const out = await service.update('boss', 'target', { mode: 'GRANT', functions: ['SALES'], startsAt: '2026-11-10', reason: 'Starts today' });
      expect(out.entitlement.status).toBe('ACTIVE');
    });
    it('a grant expiring on a date is gone at 00:00 IST the next day', async () => {
      const { service } = makeService(new Date('2026-11-10T18:30:00.000Z'));
      const out = await service.update('boss', 'target', { mode: 'GRANT', functions: ['SALES'], expiresAt: '2026-11-10', startsAt: '2026-11-01', reason: 'Temporary' });
      expect(out.entitlement.status).toBe('EXPIRED');
    });
  });

  it('snapshot of an unknown user is no access', async () => {
    const { service } = makeService();
    const e = await service.snapshot('ghost');
    expect(e.hasWorkspaceAccess).toBe(false);
    expect(e.status).toBe('ACCOUNT_INACTIVE');
  });

  it('a department flagged salesCrmDefaultAccess gives derived access through the service', async () => {
    const { service, state } = makeService();
    state.users.target.departmentId = 'sales';
    const e = await service.snapshot('target');
    expect(e.accessSource).toBe('DEPARTMENT_DEFAULT');
  });

  it('audit history lists entries newest first with the actor name', async () => {
    const { service } = makeService();
    await service.update('boss', 'target', { mode: 'GRANT', functions: ['SALES'], reason: 'One' });
    await service.update('boss', 'target', { mode: 'GRANT', functions: ['PRE_SALES'], reason: 'Two' });
    const rows = await service.auditHistory('target');
    expect(rows.map((r: any) => r.reason)).toEqual(['Two', 'One']);
    expect(rows[0].actorName).toBe('Boss');
  });
});
