/**
 * Sales CRM membership allowlist. Entitlement semantics are pure inputs; the administrative service, selectors and the
 * reconciliation report run against hand-rolled in-memory fakes (no database).
 */
import { ConflictException, BadRequestException, NotFoundException } from '@nestjs/common';
import { evaluateSalesCrmEntitlement, EntitlementUserInput } from '../../src/modules/business/sales-crm/access/sales-crm-entitlement';
import { SalesCrmMembershipService } from '../../src/modules/business/sales-crm/access/sales-crm-membership.service';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { CRM_ACTIVE_MEMBER_WHERE } from '../../src/modules/business/sales-crm/access/sales-crm-access.constants';
import { AnalyticsService } from '../../src/modules/business/sales-crm/analytics/analytics.service';
import { analyse, assertReconcileTarget, TARGETS, UserRow, DryRunInput, ALIGNMENT_REASON, RECONCILIATION_REASON, RECONCILIATION_REMOVAL_REASON } from '../../scripts/sales-crm-membership-dry-run';
import { assertLoopbackDatabase, parseArgs, preflight, run } from '../../scripts/sales-crm-membership-reconcile';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';

const NOW = new Date('2026-11-21T12:00:00.000Z');
const CTX = { managedDepartmentIds: [], ledTeamIds: [] };
const SALES = 'dept-sales-delivery';
const TRAINING = 'dept-corporate-training';
const OPS = 'dept-company-ops';

const user = (over: Partial<EntitlementUserInput> = {}): EntitlementUserInput => ({
  id: 'u1', roleName: 'EMPLOYEE', departmentId: OPS, isActive: true, isSystemAccount: false, employmentState: 'ACTIVE',
  accessEndsAt: null, departmentDefaultAccess: true, currentEmploymentPeriodId: 'p1', crmMember: true, ...over,
});
const ev = (u: EntitlementUserInput) => evaluateSalesCrmEntitlement(u, null, CTX, NOW);

describe('membership — entitlement semantics', () => {
  it('no membership row means no CRM access, even for a global ADMIN and SUPER_ADMIN', () => {
    expect(ev(user({ crmMember: undefined })).hasWorkspaceAccess).toBe(false);
    for (const roleName of ['ADMIN', 'SUPER_ADMIN']) {
      const e = ev(user({ roleName, crmMember: false }));
      expect(e.hasWorkspaceAccess).toBe(false);
      expect(e.policySource).toBe('membership.not_member');
      expect(e.actions).toEqual([]);
    }
  });

  it('an ACTIVE member with an active global account is entitled', () => {
    expect(ev(user()).hasWorkspaceAccess).toBe(true);
  });

  it('a REMOVED member is not entitled (the loader maps REMOVED to crmMember=false)', () => {
    expect(ev(user({ crmMember: false })).hasWorkspaceAccess).toBe(false);
  });

  it('a globally inactive account is denied even with an ACTIVE membership row', () => {
    const e = ev(user({ isActive: false, crmMember: true }));
    expect(e.hasWorkspaceAccess).toBe(false);
    expect(e.status).toBe('ACCOUNT_INACTIVE');
  });

  it('an allowlisted SUPER_ADMIN keeps the full administration action set', () => {
    const e = ev(user({ roleName: 'SUPER_ADMIN', crmMember: true }));
    expect(e.hasWorkspaceAccess).toBe(true);
    expect(e.actions).toContain('crm.access.admin');
    expect(e.scope.level).toBe('COMPANY');
  });

  it('roleLabel is display-only: it is not an entitlement input and cannot add authority', () => {
    const base = ev(user({ roleName: 'EMPLOYEE' }));
    const labelled = ev({ ...user({ roleName: 'EMPLOYEE' }), roleLabel: 'SUPER_ADMIN' } as any);
    expect(labelled.actions).toEqual(base.actions);
    expect(labelled.actions).not.toContain('crm.access.admin');
    expect(labelled.scope.level).toBe('OWN');
  });

  it('the CRM department replaces the Apex department for CRM scope only', () => {
    const manager = ev(user({ roleName: 'MANAGER', departmentId: OPS, crmDepartmentId: SALES }));
    expect(manager.scope.level).toBe('DEPARTMENT');
    expect(manager.scope.departmentIds).toEqual([SALES]);
    const noOverride = ev(user({ roleName: 'MANAGER', departmentId: OPS }));
    expect(noOverride.scope.departmentIds).toEqual([OPS]);
  });

  it('a CRM department does not grant access by itself', () => {
    expect(ev(user({ crmMember: false, crmDepartmentId: SALES })).hasWorkspaceAccess).toBe(false);
  });
});

describe('membership — authorization snapshot', () => {
  const service = (over: any) => new SalesCrmAuthorizationService(over.prisma, { now: () => NOW } as any, {} as any, {} as any);

  it('fails closed when membership cannot be resolved', async () => {
    const prisma = { user: { findUnique: jest.fn().mockRejectedValue(new Error('db down')) } };
    const s = service({ prisma });
    (s as any).now = () => NOW;
    const e = await s.snapshot('u1', NOW);
    expect(e.hasWorkspaceAccess).toBe(false);
  });

  it('changing or clearing roleLabel cannot change the loaded entitlement (the loader never reads it)', async () => {
    const snapshotWith = async (role: string, member: any) => {
      const prisma: any = {
        user: { findUnique: jest.fn().mockResolvedValue({
          id: 'u1', isActive: true, isSystemAccount: false, employmentState: 'ACTIVE', accessEndsAt: null, departmentId: OPS,
          role: { name: role }, department: { salesCrmDefaultAccess: true }, salesCrmAccessProfile: null, salesCrmMember: member,
        }) },
        employmentPeriod: { findFirst: jest.fn().mockResolvedValue({ id: 'p1' }) },
        managerDeptAccess: { findMany: jest.fn().mockResolvedValue([]) },
        team: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const s = service({ prisma });
      (s as any).now = () => NOW;
      const entitlement = await s.snapshot('u1', NOW);
      return { entitlement, selected: prisma.user.findUnique.mock.calls[0][0].select.salesCrmMember.select };
    };
    for (const role of ['EMPLOYEE', 'MANAGER', 'ADMIN', 'SUPER_ADMIN']) {
      const base = await snapshotWith(role, { state: 'ACTIVE', departmentId: null, roleLabel: null });
      for (const label of ['SUPER ADMIN', 'ADMIN', 'TL', 'EMPLOYEE', 'Chief Everything', '']) {
        const labelled = await snapshotWith(role, { state: 'ACTIVE', departmentId: null, roleLabel: label });
        expect(labelled.entitlement.actions).toEqual(base.entitlement.actions);
        expect(labelled.entitlement.scope).toEqual(base.entitlement.scope);
        expect(labelled.entitlement.hasWorkspaceAccess).toBe(base.entitlement.hasWorkspaceAccess);
      }
      expect(base.selected).toEqual({ state: true, departmentId: true }); // roleLabel is not even selected
    }
    const employee = await snapshotWith('EMPLOYEE', { state: 'ACTIVE', departmentId: null, roleLabel: 'SUPER ADMIN' });
    expect(employee.entitlement.actions).not.toContain('crm.access.admin');
  });

  it('workspaceUsers excludes non-members and applies the CRM display name', async () => {
    const row = (id: string, name: string, role: string, member: any) => ({
      id, name, isActive: true, isSystemAccount: false, employmentState: 'ACTIVE', accessEndsAt: null, departmentId: OPS,
      role: { name: role }, department: { salesCrmDefaultAccess: false }, employmentPeriods: [{ id: 'p1' }], salesCrmAccessProfile: null, salesCrmMember: member,
    });
    const prisma = {
      user: {
        findMany: jest.fn().mockResolvedValue([
          row('subrat', 'Subrat SuperAdmin', 'SUPER_ADMIN', { state: 'ACTIVE', displayName: 'Subrat Admin', departmentId: null }),
          row('komal', 'Komal', 'ADMIN', null),
          row('hr', 'Hema Testname', 'ADMIN', { state: 'REMOVED', displayName: null, departmentId: null }),
        ]),
      },
    };
    const s = service({ prisma });
    (s as any).now = () => NOW;
    await expect(s.workspaceUsers()).resolves.toEqual([{ id: 'subrat', name: 'Subrat Admin' }]);
  });
});

// ── administrative service ────────────────────────────────────────────────

function fakeDb(seed: { users: any[]; members?: any[]; departments?: any[] }) {
  const members: any[] = [...(seed.members ?? [])];
  const audits: any[] = [];
  const tx: any = {
    user: { findUnique: jest.fn(async ({ where }: any) => seed.users.find((u) => u.id === where.id) ?? null) },
    department: { findUnique: jest.fn(async ({ where }: any) => (seed.departments ?? []).find((d) => d.id === where.id) ?? null) },
    salesCrmMember: {
      findUnique: jest.fn(async ({ where }: any) => {
        const m = members.find((x) => x.userId === where.userId);
        if (!m) return null;
        const u = seed.users.find((x) => x.id === m.userId);
        return { ...m, user: { role: u?.role ?? null } };
      }),
      count: jest.fn(async ({ where }: any) => members.filter((m) => {
        const u = seed.users.find((x) => x.id === m.userId);
        return m.state === where.state && m.userId !== where.userId.not && u?.isActive && !u?.isSystemAccount && where.user.role.name.in.includes(u?.role?.name);
      }).length),
      create: jest.fn(async ({ data }: any) => { const m = { ...data, removedAt: null, removalReason: null }; members.push(m); return m; }),
      update: jest.fn(async ({ where, data }: any) => { const m = members.find((x) => x.userId === where.userId); Object.assign(m, data); return m; }),
    },
    salesCrmAccessAudit: { create: jest.fn(async ({ data }: any) => { audits.push(data); return data; }) },
  };
  const prisma: any = { ...tx, $transaction: async (fn: any) => fn(tx) };
  const tva = { now: () => NOW } as unknown as TVAService;
  return { svc: new SalesCrmMembershipService(prisma, tva), members, audits, tx };
}

const U = (id: string, role: string, extra: any = {}) => ({ id, isActive: true, isSystemAccount: false, role: { name: role }, ...extra });

describe('membership — administrative service', () => {
  it('adds a member, audits it, and is idempotent on repeat', async () => {
    const { svc, members, audits } = fakeDb({ users: [U('a', 'EMPLOYEE')], departments: [{ id: SALES }] });
    const first = await svc.upsert('admin', 'a', { reason: 'Approved CRM roster', displayName: ' Harshal  Tilekar ', departmentId: SALES, roleLabel: 'Sales Executive' });
    expect(first.changed).toBe(true);
    expect(members).toHaveLength(1);
    expect(audits.map((a) => a.action)).toEqual(['MEMBER_ADDED']);
    expect(members[0].displayName).toBe('Harshal Tilekar');
    const second = await svc.upsert('admin', 'a', { reason: 'Approved CRM roster', displayName: 'Harshal Tilekar', departmentId: SALES, roleLabel: 'Sales Executive' });
    expect(second.changed).toBe(false);
    expect(members).toHaveLength(1);
    expect(audits).toHaveLength(1);
  });

  it('requires a reason and an active, non-system Apex account; never touches global fields', async () => {
    const { svc, tx } = fakeDb({ users: [U('a', 'EMPLOYEE'), U('off', 'EMPLOYEE', { isActive: false }), U('sys', 'ADMIN', { isSystemAccount: true })] });
    await expect(svc.upsert('admin', 'a', { reason: '' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.upsert('admin', 'off', { reason: 'Because' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.upsert('admin', 'sys', { reason: 'Because' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.upsert('admin', 'missing', { reason: 'Because' })).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.user.update).toBeUndefined();
    expect(tx.department.update).toBeUndefined();
  });

  it('removal is audited, idempotent, and re-adding reactivates with fresh timestamps', async () => {
    const { svc, members, audits } = fakeDb({ users: [U('a', 'EMPLOYEE')] });
    await svc.upsert('admin', 'a', { reason: 'Approved CRM roster' });
    const removed = await svc.remove('admin', 'a', 'Left the sales team');
    expect(removed.changed).toBe(true);
    expect(members[0]).toMatchObject({ state: 'REMOVED', removalReason: 'Left the sales team' });
    expect((await svc.remove('admin', 'a', 'Left the sales team')).changed).toBe(false);
    await svc.upsert('admin', 'a', { reason: 'Returned to the team' });
    expect(members[0]).toMatchObject({ state: 'ACTIVE', removedAt: null, removalReason: null });
    expect(audits.map((a) => a.action)).toEqual(['MEMBER_ADDED', 'MEMBER_REMOVED', 'MEMBER_REACTIVATED']);
  });

  it('protects the final active CRM administrator, but allows removal once another exists', async () => {
    const { svc, members } = fakeDb({ users: [U('subrat', 'SUPER_ADMIN'), U('pavan', 'ADMIN')] });
    await svc.upsert('x', 'subrat', { reason: 'Approved CRM roster' });
    await expect(svc.remove('x', 'subrat', 'Cleanup')).rejects.toBeInstanceOf(ConflictException);
    expect(members[0].state).toBe('ACTIVE');
    await svc.upsert('x', 'pavan', { reason: 'Approved CRM roster' });
    await expect(svc.remove('x', 'subrat', 'Replaced by Pavan')).resolves.toMatchObject({ changed: true });
    await expect(svc.remove('x', 'pavan', 'Cleanup')).rejects.toBeInstanceOf(ConflictException);
  });

  it('a global ADMIN who is not an ACTIVE member does not count as a replacement administrator', async () => {
    const { svc } = fakeDb({ users: [U('subrat', 'SUPER_ADMIN'), U('komal', 'ADMIN')] });
    await svc.upsert('x', 'subrat', { reason: 'Approved CRM roster' });
    await expect(svc.remove('x', 'subrat', 'Cleanup')).rejects.toBeInstanceOf(ConflictException);
  });

  it('removing a non-member is a clear error, not a silent success', async () => {
    const { svc } = fakeDb({ users: [U('a', 'EMPLOYEE')] });
    await expect(svc.remove('admin', 'a', 'Cleanup')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('the member directory still shows the canonical Apex role after a roleLabel override is cleared', async () => {
    const row = (roleLabel: string | null) => ({
      userId: 'a', state: 'ACTIVE', displayName: null, departmentId: null, roleLabel, reason: 'seed', activatedAt: NOW, removedAt: null, removalReason: null, updatedAt: NOW,
      department: null, user: { name: 'Pavan Lalwani', email: 'Pavan.Lalwani@TechnoEdgeLS.com', isActive: true, role: { name: 'ADMIN' } },
    });
    const prisma: any = { salesCrmMember: { findMany: jest.fn().mockResolvedValueOnce([row('Boss')]).mockResolvedValueOnce([row(null)]) } };
    const svc = new SalesCrmMembershipService(prisma, { now: () => NOW } as unknown as TVAService);
    const [withLabel] = await svc.list();
    const [cleared] = await svc.list();
    expect(withLabel.apexRole).toBe('ADMIN');
    expect(cleared.apexRole).toBe('ADMIN');
    expect(cleared.roleLabel).toBeNull();
    expect(cleared.email).toBe('pavan.lalwani@technoedgels.com');
  });

  it('responses never carry credentials, hashes or contact details', async () => {
    const { svc } = fakeDb({ users: [U('a', 'EMPLOYEE', { passwordHash: 'x', email: 'a@x.com' })] });
    const { member } = await svc.upsert('admin', 'a', { reason: 'Approved CRM roster' });
    expect(Object.keys(member).sort()).toEqual(['activatedAt', 'departmentId', 'displayName', 'removalReason', 'removedAt', 'roleLabel', 'state', 'userId']);
  });
});

// ── selectors, analytics, audit filters ──────────────────────────────────

describe('membership — people lists derive from ACTIVE members', () => {
  it('the shared filter only admits ACTIVE membership rows', () => {
    expect(CRM_ACTIVE_MEMBER_WHERE).toEqual({ salesCrmMember: { is: { state: 'ACTIVE' } } });
  });

  it('analytics lists and totals only ACTIVE members, for company and scoped callers', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const access = { resolveEffectiveScope: jest.fn() } as any;
    const svc = new AnalyticsService({ user: { findMany }, team: { findMany: jest.fn().mockResolvedValue([]) } } as any, access, { listForViewer: jest.fn().mockResolvedValue([]) } as any, { canViewContact: () => false } as any);
    access.resolveEffectiveScope.mockResolvedValue({ level: 'COMPANY', departmentIds: [], userIds: ['x'] });
    await (svc as any).scope({ id: 'x' });
    expect(findMany.mock.calls[0][0].where).toMatchObject({ isActive: true, isSystemAccount: false, ...CRM_ACTIVE_MEMBER_WHERE });
    access.resolveEffectiveScope.mockResolvedValue({ level: 'DEPARTMENT', departmentIds: [SALES], userIds: ['x', 'y'] });
    await (svc as any).scope({ id: 'x' });
    expect(findMany.mock.calls[1][0].where).toMatchObject({ id: { in: ['x', 'y'] }, ...CRM_ACTIVE_MEMBER_WHERE });
  });

  it('the audit actor filter never falls back to the Apex directory', async () => {
    const { AuditReaderService } = await import('../../src/modules/business/sales-crm/audit/audit-reader.service');
    const findMany = jest.fn().mockResolvedValue([{ id: 'komal', name: 'Komal' }]);
    const reader: any = Object.create(AuditReaderService.prototype);
    reader.prisma = { user: { findMany }, salesCrmLegacyUserMap: { findMany: jest.fn().mockResolvedValue([]) } };
    reader.authorization = undefined;
    reader.scopeFor = async () => ({ level: 'COMPANY', userIds: [] });
    const out = await reader.filterOptions({ id: 'admin' });
    expect(findMany).not.toHaveBeenCalled();
    expect(out.actors.filter((a: any) => a.kind === 'apex')).toEqual([]);
  });

  it('the audit actor filter uses the member-aware resolver when present', async () => {
    const { AuditReaderService } = await import('../../src/modules/business/sales-crm/audit/audit-reader.service');
    const reader: any = Object.create(AuditReaderService.prototype);
    reader.prisma = { salesCrmLegacyUserMap: { findMany: jest.fn().mockResolvedValue([]) } };
    reader.authorization = { workspaceUsers: jest.fn().mockResolvedValue([{ id: 'subrat', name: 'Subrat Admin' }]) };
    reader.scopeFor = async () => ({ level: 'COMPANY', userIds: [] });
    const out = await reader.filterOptions({ id: 'admin' });
    expect(out.actors.filter((a: any) => a.kind === 'apex')).toEqual([{ kind: 'apex', id: 'subrat', name: 'Subrat Admin' }]);
  });
});

// ── explicit null clears; omitted leaves unchanged ───────────────────────────

describe('membership — optional overrides: null clears, omitted leaves unchanged', () => {
  const seeded = () => fakeDb({
    users: [U('a', 'EMPLOYEE')],
    departments: [{ id: SALES }],
    members: [{ userId: 'a', state: 'ACTIVE', displayName: 'Old Name', departmentId: SALES, roleLabel: 'Exec', reason: 'seed', activatedAt: NOW, removedAt: null, removalReason: null }],
  });
  it('omitted fields leave the current overrides unchanged', async () => {
    const { svc, members } = seeded();
    const result = await svc.upsert('x', 'a', { reason: 'No-op check' });
    expect(result.changed).toBe(false);
    expect(members[0]).toMatchObject({ displayName: 'Old Name', departmentId: SALES, roleLabel: 'Exec' });
  });
  it('explicit null clears a CRM department override, a stale display name and a label, and audits it once', async () => {
    const { svc, members, audits } = seeded();
    const result = await svc.upsert('x', 'a', { reason: 'Clear stale overrides', displayName: null, departmentId: null, roleLabel: null });
    expect(result.changed).toBe(true);
    expect(members[0]).toMatchObject({ displayName: null, departmentId: null, roleLabel: null });
    expect(audits.map((a) => a.action)).toEqual(['MEMBER_UPDATED']);
    expect((await svc.upsert('x', 'a', { reason: 'Clear stale overrides', displayName: null, departmentId: null, roleLabel: null })).changed).toBe(false);
    expect(audits).toHaveLength(1);
  });
});

// ── reconciliation: plan, preflight and the apply script ─────────────────────

describe('membership — reconciliation plan (exact email, 12 people)', () => {
  const dept = [
    { id: SALES, name: 'Sales & Delivery', salesCrmDefaultAccess: true },
    { id: TRAINING, name: 'Corporate Training', salesCrmDefaultAccess: true },
  ];
  const u = (name: string, email: string, role = 'EMPLOYEE', department: string | null = 'Sales & Delivery', isActive = true): UserRow => ({
    id: `id-${email.toLowerCase()}`, name, email, isActive, isSystemAccount: false, employmentState: null, role, department,
  });
  /** The local clone as audited: stored emails keep their own spelling. */
  const clone = (): UserRow[] => [
    u('Gunjan Ranglani', 'gunjan.ranglani@technoedgels.com', 'EMPLOYEE', 'Sales & Delivery', false),
    u('Harshal Tilekar', 'harshal.tilekar@technoedgels.com'),
    u('Sumedh Sadaphal', 'sumedh.sadaphal@technoedgels.com', 'TEAM_LEAD'),
    u('Sushant Gire', 'sushant.gire@technoedgels.com'),
    u('Tejas Kadam', 'tejas.kadam@technoedgels.com', 'MANAGER', 'Company / Operations'),
    u('Ajay Singh', 'ajay.singh@technoedgels.com', 'EMPLOYEE', 'Corporate Training', false),
    u('Krunal Mehta', 'krunal.mehta@technoedgels.com', 'MANAGER', 'Corporate Training'),
    u('Snehal P', 'Snehal.P@technoedgels.com', 'EMPLOYEE', 'Corporate Training'),
    u('Snehal Intern', 'technointern604@outlook.com', 'INTERN', 'Corporate Training'),
    u('Vaishnavi', 'Vaishnavi@technoedgels.com', 'EMPLOYEE', 'Corporate Training'),
    u('Pavan Lalwani', 'pavan.lalwani@technoedgels.com', 'ADMIN', 'Company / Operations'),
    u('Guru Ragvesh Thanumoorthy', 'Guru.Thanumoorthy@technoedgels.com', 'SUPER_ADMIN', 'AI and R&D'),
    u('Komal', 'finance@technoedgels.com', 'ADMIN', 'Company / Operations'),
    u('Hema Testname', 'hr@technoedgels.com', 'ADMIN', 'Company / Operations'),
  ];
  const GURU = 'id-guru.thanumoorthy@technoedgels.com';
  const bootstrap = { userId: GURU, state: 'ACTIVE', reason: 'Bootstrap: existing active SUPER_ADMIN', displayName: null, departmentId: null, roleLabel: null };
  const input = (users: UserRow[], existing: any[] = [bootstrap]): DryRunInput => ({ users, departments: dept, membershipTableExists: true, existingMembers: existing });
  const row = (report: ReturnType<typeof analyse>, name: string) => report.rows.find((r) => r.crmName === name)!;
  const current = (name: string, over: any = {}) => ({ userId: `id-${TARGETS.find((t) => t.crmName === name)!.email}`, state: 'ACTIVE', reason: 'x', displayName: null, departmentId: null, roleLabel: null, ...over });

  it('lists all 12 people with the corrected counts and never fabricates Mitali', () => {
    const report = analyse(input(clone()), '127.0.0.1', true);
    expect(TARGETS).toHaveLength(12);
    expect(report.rows).toHaveLength(12);
    expect(report.totals).toMatchObject({ planned: 8, alreadyCurrent: 1, deferred: 2, unresolved: 1, toRemove: 0, blocked: 0, finalExpectedActiveMembers: 9, usersWhoseGlobalFieldsWouldChange: 0 });
    expect(report.pendingOnboarding).toEqual(['Mitali Kamble']);
    expect(report.globallyInactiveDeferred.sort()).toEqual(['Ajay Singh', 'Gunjan Ranglani']);
    const mitali = row(report, 'Mitali Kamble');
    expect(mitali.status).toBe('PENDING_ONBOARDING');
    expect(mitali.account).toBeNull();
    expect(mitali.action).toMatch(/no user, no membership, no email/);
  });

  it('matches the confirmed accounts exactly, case-insensitively, and keeps the stored spelling', () => {
    const report = analyse(input(clone()), '127.0.0.1', true);
    expect(row(report, 'Snehal Pokharkar').account).toMatchObject({ id: 'id-snehal.p@technoedgels.com', email: 'Snehal.P@technoedgels.com' });
    expect(row(report, 'Snehal Pokharkar').crmDisplayName).toBe('Snehal Pokharkar');
    expect(row(report, 'Vaishnavi Bhandarkawthekar').account!.email).toBe('Vaishnavi@technoedgels.com');
    expect(row(report, 'Vaishnavi Bhandarkawthekar').crmDisplayName).toBe('Vaishnavi Bhandarkawthekar');
    expect(row(report, 'Guru Thanumoorthy').account).toMatchObject({ id: GURU, email: 'Guru.Thanumoorthy@technoedgels.com', globalRole: 'SUPER_ADMIN' });
    expect(row(report, 'Guru Thanumoorthy').crmDisplayName).toBeNull(); // the real Apex name is shown, never a hardcoded label
    expect(row(report, 'Guru Thanumoorthy').willChange).toBe(false); // the bootstrap row is already exact
    expect(TARGETS.map((t) => t.email.toLowerCase())).not.toContain('subrat@technoedgels.com');
    expect(JSON.stringify(report)).not.toMatch(/technointern604/);
  });

  it('never matches by name or by a partial email', () => {
    const report = analyse(input(clone().filter((x) => !x.email.toLowerCase().startsWith('snehal.p'))), '127.0.0.1', true);
    expect(row(report, 'Snehal Pokharkar').status).toBe('NOT_FOUND');
    expect(report.blockers.join('|')).toMatch(/Snehal Pokharkar: NOT_FOUND/);
  });

  it('defers globally inactive people (Ajay, Gunjan) instead of reactivating or adding them', () => {
    const report = analyse(input(clone()), '127.0.0.1', true);
    for (const name of ['Ajay Singh', 'Gunjan Ranglani']) {
      expect(row(report, name).status).toBe('GLOBALLY_INACTIVE');
      expect(row(report, name).willChange).toBe(false);
    }
  });

  it('plans removal of EVERY non-approved ACTIVE member, whatever the original reason, and keeps REMOVED rows out', () => {
    const existing = [
      bootstrap,
      { userId: 'id-finance@technoedgels.com', state: 'ACTIVE', reason: 'Added by hand', displayName: null, departmentId: null, roleLabel: null },
      { userId: 'id-hr@technoedgels.com', state: 'ACTIVE', reason: 'Bootstrap: existing active SUPER_ADMIN', displayName: null, departmentId: null, roleLabel: null },
      { userId: 'id-technointern604@outlook.com', state: 'ACTIVE', reason: 'Approved CRM roster', displayName: null, departmentId: null, roleLabel: null },
      { userId: 'id-someone.removed@technoedgels.com', state: 'REMOVED', reason: 'old', displayName: null, departmentId: null, roleLabel: null },
    ];
    const report = analyse(input(clone(), existing), '127.0.0.1', true);
    expect(report.nonApprovedActiveMembershipsToRemove.map((r) => r.email).sort()).toEqual(['finance@technoedgels.com', 'hr@technoedgels.com', 'technointern604@outlook.com']);
    expect(report.nonApprovedActiveMembershipsToRemove.map((r) => r.originalReason)).toEqual(expect.arrayContaining(['Added by hand', 'Approved CRM roster', 'Bootstrap: existing active SUPER_ADMIN']));
    expect(report.totals.toRemove).toBe(3);
    expect(report.finalExpectedActiveMembers).toBe(9);
  });

  it('compares the desired state EXACTLY: a CRM department override must clear for a company-wide person', () => {
    const report = analyse(input(clone(), [bootstrap, current('Pavan Lalwani', { departmentId: SALES })]), '127.0.0.1', true);
    const pavan = row(report, 'Pavan Lalwani');
    expect(pavan.desired.departmentId).toBeNull();
    expect(pavan.willChange).toBe(true);
  });

  it('compares the desired state EXACTLY: a stale display name must clear when the Apex name should be used', () => {
    const report = analyse(input(clone(), [bootstrap, current('Harshal Tilekar', { departmentId: SALES, displayName: 'Old Name' })]), '127.0.0.1', true);
    expect(row(report, 'Harshal Tilekar').desired.displayName).toBeNull();
    expect(row(report, 'Harshal Tilekar').willChange).toBe(true);
  });

  it('compares the desired state EXACTLY: a stale role label must clear, and exact current values need no write', () => {
    const stale = analyse(input(clone(), [bootstrap, current('Harshal Tilekar', { departmentId: SALES, roleLabel: 'Boss' })]), '127.0.0.1', true);
    expect(row(stale, 'Harshal Tilekar').willChange).toBe(true);
    const exact = analyse(input(clone(), [bootstrap, current('Harshal Tilekar', { departmentId: SALES })]), '127.0.0.1', true);
    expect(row(exact, 'Harshal Tilekar').willChange).toBe(false);
    expect(exact.approvedAlreadyCurrent).toContain('Harshal Tilekar');
  });

  it('two accounts that differ only by email case are AMBIGUOUS and block the apply', () => {
    const { blockers } = preflight(input([...clone(), u('Harshal Tilekar', 'HARSHAL.TILEKAR@technoedgels.com')]), 'subrat@technoedgels.com');
    expect(blockers.join('|')).toMatch(/Harshal Tilekar: AMBIGUOUS/);
  });

  it('a role mismatch, a missing required administrator or a missing department blocks the apply', () => {
    const mismatch = clone().map((x) => (x.email === 'pavan.lalwani@technoedgels.com' ? { ...x, role: 'EMPLOYEE' } : x));
    expect(preflight(input(mismatch), 'guru.thanumoorthy@technoedgels.com').blockers.join('|')).toMatch(/Pavan Lalwani: ROLE_MISMATCH/);
    const noGuru = clone().filter((x) => x.email.toLowerCase() !== 'guru.thanumoorthy@technoedgels.com');
    expect(preflight(input(noGuru, []), 'pavan.lalwani@technoedgels.com').blockers.join('|')).toMatch(/Guru Thanumoorthy: NOT_FOUND/);
    const noDept = { ...input(clone()), departments: dept.filter((d) => d.id !== TRAINING) };
    expect(analyse(noDept, '', true).blockers.join('|')).toMatch(/DEPARTMENT_NOT_FOUND/);
  });

  it('an actor who is not on the approved list is refused (the run would remove them)', () => {
    expect(preflight(input(clone(), [bootstrap, { userId: 'id-finance@technoedgels.com', state: 'ACTIVE', reason: 'x' }]), 'finance@technoedgels.com').blockers.join('|')).toMatch(/actor must be on the approved list/);
  });
});

describe('membership — reconciliation script (real service composition over an in-memory database)', () => {
  const dept = [
    { id: SALES, name: 'Sales & Delivery', salesCrmDefaultAccess: true },
    { id: TRAINING, name: 'Corporate Training', salesCrmDefaultAccess: true },
  ];
  const mk = (name: string, email: string, role = 'EMPLOYEE', department: string | null = 'Sales & Delivery', isActive = true): UserRow => ({
    id: `id-${email.toLowerCase()}`, name, email, isActive, isSystemAccount: false, employmentState: null, role, department,
  });
  const baseUsers = (): UserRow[] => [
    mk('Gunjan Ranglani', 'gunjan.ranglani@technoedgels.com', 'EMPLOYEE', 'Sales & Delivery', false),
    mk('Harshal Tilekar', 'harshal.tilekar@technoedgels.com'),
    mk('Sumedh Sadaphal', 'sumedh.sadaphal@technoedgels.com', 'TEAM_LEAD'),
    mk('Sushant Gire', 'sushant.gire@technoedgels.com'),
    mk('Tejas Kadam', 'tejas.kadam@technoedgels.com', 'MANAGER', 'Company / Operations'),
    mk('Ajay Singh', 'ajay.singh@technoedgels.com', 'EMPLOYEE', 'Corporate Training', false),
    mk('Krunal Mehta', 'krunal.mehta@technoedgels.com', 'MANAGER', 'Corporate Training'),
    mk('Snehal P', 'Snehal.P@technoedgels.com', 'EMPLOYEE', 'Corporate Training'),
    mk('Vaishnavi', 'Vaishnavi@technoedgels.com', 'EMPLOYEE', 'Corporate Training'),
    mk('Pavan Lalwani', 'pavan.lalwani@technoedgels.com', 'ADMIN', 'Company / Operations'),
    mk('Guru Ragvesh Thanumoorthy', 'Guru.Thanumoorthy@technoedgels.com', 'SUPER_ADMIN', 'AI and R&D'),
    mk('Komal', 'finance@technoedgels.com', 'ADMIN', 'Company / Operations'),
    mk('Hema Testname', 'hr@technoedgels.com', 'ADMIN', 'Company / Operations'),
    mk('Snehal Intern', 'technointern604@outlook.com', 'INTERN', 'Corporate Training'),
  ];
  const GURU = 'id-guru.thanumoorthy@technoedgels.com';
  const member = (userId: string, reason: string, over: any = {}) => ({ userId, state: 'ACTIVE', displayName: null, departmentId: null, roleLabel: null, reason, activatedAt: NOW, removedAt: null, removalReason: null, ...over });

  /**
   * The REAL PrismaService, SalesCrmMembershipService, TVAService and loadSnapshot, with only the database driver replaced by one
   * in-memory transaction. A re-run therefore reads the state the first run wrote.
   */
  function world(opts: { users?: UserRow[]; members?: any[] } = {}) {
    const us = opts.users ?? baseUsers();
    const db = fakeDb({
      users: us.map((x) => ({ id: x.id, isActive: x.isActive, isSystemAccount: false, role: { name: x.role } })),
      departments: dept,
      members: opts.members ?? [
        member(GURU, 'Bootstrap: existing active SUPER_ADMIN'),
        member('id-finance@technoedgels.com', 'Added by hand'),
        member('id-hr@technoedgels.com', 'Bootstrap: existing active SUPER_ADMIN'),
        member('id-technointern604@outlook.com', 'Approved CRM roster'),
      ],
    });
    const rawTx: any = {
      ...db.tx,
      $executeRawUnsafe: jest.fn(async () => 0),
      $queryRawUnsafe: jest.fn(async (sql: string) => {
        if (sql.includes('FROM users u')) return us;
        if (sql.includes('FROM departments')) return dept;
        if (sql.includes('to_regclass')) return [{ exists: true }];
        if (sql.includes('FROM sales_crm_members')) return db.members.map((m) => ({ userId: m.userId, state: m.state, reason: m.reason ?? null, displayName: m.displayName ?? null, departmentId: m.departmentId ?? null, roleLabel: m.roleLabel ?? null }));
        throw new Error(`unexpected SQL in test: ${sql.slice(0, 60)}`);
      }),
    };
    const prisma = new PrismaService();
    jest.spyOn(prisma, '$transaction').mockImplementation((async (fn: any) => fn(rawTx)) as any);
    return { ...db, prisma, rawTx };
  }
  const opts = (apply: boolean) => ({ apply, actorEmail: 'guru.thanumoorthy@technoedgels.com' });
  afterEach(() => jest.restoreAllMocks());

  it('is a dry run by default: it plans additions and removals and writes nothing', async () => {
    const w = world();
    const report = await run(w.prisma, parseArgs([]));
    expect(report.mode).toBe('DRY_RUN');
    expect(report.counts).toMatchObject({ planned: 8, changed: 0, removalsPlanned: 3, removed: 0, failed: 0, deferred: 2, unresolved: 1, finalExpectedActiveMembers: 9 });
    expect(report.removalsPlanned.map((r) => r.email).sort()).toEqual(['finance@technoedgels.com', 'hr@technoedgels.com', 'technointern604@outlook.com']);
    expect(w.audits).toHaveLength(0);
    expect(w.members.filter((m) => m.state === 'ACTIVE')).toHaveLength(4);
  });

  it('--apply adds and updates the approved people, then removes the rest, all through the audited service', async () => {
    const w = world();
    const report = await run(w.prisma, opts(true));
    expect(report.failed).toBeNull();
    expect(report.counts).toMatchObject({ planned: 8, changed: 8, removalsPlanned: 3, removed: 3, failed: 0, notAttempted: 0 });
    const active = w.members.filter((m) => m.state === 'ACTIVE').map((m) => m.userId).sort();
    expect(active).toHaveLength(9);
    expect(active).not.toContain('id-finance@technoedgels.com');
    for (const id of ['id-finance@technoedgels.com', 'id-hr@technoedgels.com', 'id-technointern604@outlook.com']) {
      expect(w.members.find((m) => m.userId === id)).toMatchObject({ state: 'REMOVED', removalReason: RECONCILIATION_REMOVAL_REASON }); // row kept, not deleted
    }
    // New and reactivated members carry the reconciliation reason; an update to an existing ACTIVE member carries the alignment reason.
    expect(w.audits.filter((a) => a.action === 'MEMBER_UPDATED').every((a) => a.reason === ALIGNMENT_REASON)).toBe(true);
    expect(w.audits.filter((a) => a.action === 'MEMBER_ADDED' || a.action === 'MEMBER_REACTIVATED').every((a) => a.reason === RECONCILIATION_REASON)).toBe(true);
    expect(w.audits.filter((a) => a.action === 'MEMBER_REMOVED').every((a) => a.reason === RECONCILIATION_REMOVAL_REASON)).toBe(true);
    expect(w.members.find((m) => m.userId === GURU)).toMatchObject({ state: 'ACTIVE', displayName: null, departmentId: null });
    expect(w.members.find((m) => m.userId === 'id-vaishnavi@technoedgels.com')).toMatchObject({ displayName: 'Vaishnavi Bhandarkawthekar', departmentId: TRAINING });
    expect(w.members.some((m) => ['id-ajay.singh@technoedgels.com', 'id-gunjan.ranglani@technoedgels.com'].includes(m.userId))).toBe(false);
    expect(w.tx.user.update).toBeUndefined(); // global accounts are never written
  });

  it('a re-run is idempotent: no changes, no removals and no duplicate audit rows', async () => {
    const w = world();
    await run(w.prisma, opts(true));
    const auditCount = w.audits.length;
    const again = await run(w.prisma, opts(true));
    expect(again.counts).toMatchObject({ planned: 0, changed: 0, removalsPlanned: 0, removed: 0, skipped: 9, failed: 0 });
    expect(w.audits).toHaveLength(auditCount);
  });

  it('apply clears a stale CRM department and display name through the service (explicit null)', async () => {
    const w = world({ members: [member(GURU, 'Bootstrap', { displayName: 'Old Admin Label' }), member('id-pavan.lalwani@technoedgels.com', 'Approved', { departmentId: SALES }), member('id-harshal.tilekar@technoedgels.com', 'Approved', { departmentId: SALES, displayName: 'Old Name' })] });
    const report = await run(w.prisma, opts(true));
    expect(report.failed).toBeNull();
    expect(w.members.find((m) => m.userId === 'id-pavan.lalwani@technoedgels.com')!.departmentId).toBeNull();
    expect(w.members.find((m) => m.userId === 'id-harshal.tilekar@technoedgels.com')!.displayName).toBeNull();
    expect(w.audits.filter((a) => a.userId === 'id-pavan.lalwani@technoedgels.com').map((a) => a.action)).toEqual(['MEMBER_UPDATED']);
  });

  it('an ambiguous identity fails the apply before ANY write, for additions and removals alike', async () => {
    const w = world({ users: [...baseUsers(), mk('Dup', 'HARSHAL.TILEKAR@technoedgels.com')] });
    const report = await run(w.prisma, opts(true));
    expect(report.blockers.join('|')).toMatch(/AMBIGUOUS/);
    expect(report.counts).toMatchObject({ changed: 0, removed: 0 });
    expect(w.audits).toHaveLength(0);
    expect(report.notAttempted.length).toBe(report.counts.notAttempted);
    expect(report.notAttempted.length).toBeGreaterThan(0);
  });

  it('refuses to start when the required administrator is unavailable, so nothing is removed', async () => {
    const users = baseUsers().map((x) => (x.email.toLowerCase() === 'guru.thanumoorthy@technoedgels.com' ? { ...x, isActive: false } : x));
    const w = world({ users });
    const report = await run(w.prisma, opts(true));
    expect(report.blockers.join('|')).toMatch(/required administrator|actor must be an active/);
    expect(w.audits).toHaveLength(0);
  });

  it('an actor who is not an ACTIVE member cannot run it', async () => {
    const w = world({ members: [member('id-finance@technoedgels.com', 'x')] });
    const report = await run(w.prisma, { apply: true, actorEmail: 'guru.thanumoorthy@technoedgels.com' });
    expect(report.blockers.join('|')).toMatch(/actor must already be an ACTIVE Sales CRM member/);
    expect(w.audits).toHaveLength(0);
  });

  it('stops safely on a failure with a precise partial-result report (additions before removals)', async () => {
    const w = world();
    const real = SalesCrmMembershipService.prototype.upsert;
    jest.spyOn(SalesCrmMembershipService.prototype, 'upsert').mockImplementation(function (this: any, actor: string, id: string, body: any) {
      if (id === 'id-sushant.gire@technoedgels.com') return Promise.reject(new Error('simulated failure'));
      return real.call(this, actor, id, body);
    });
    const report = await run(w.prisma, opts(true));
    expect(report.failed).toEqual({ target: 'Sushant Gire', message: 'simulated failure' });
    expect(report.applied.map((a) => a.crmName)).toEqual(['Harshal Tilekar', 'Sumedh Sadaphal']);
    expect(report.notAttempted).toEqual(['Tejas Kadam', 'Krunal Mehta', 'Snehal Pokharkar', 'Vaishnavi Bhandarkawthekar', 'Pavan Lalwani', 'finance@technoedgels.com', 'hr@technoedgels.com', 'technointern604@outlook.com']);
    expect(report.counts).toMatchObject({ failed: 1, removed: 0 });
    expect(w.members.find((m) => m.userId === 'id-finance@technoedgels.com')!.state).toBe('ACTIVE');
  });

  it('final-administrator protection: the service refuses to remove the last active administrator member', async () => {
    const w = world();
    const removeSpy = jest.spyOn(SalesCrmMembershipService.prototype, 'remove');
    await run(w.prisma, opts(true));
    expect(removeSpy).toHaveBeenCalledTimes(3);
    expect(w.members.find((m) => m.userId === GURU)!.state).toBe('ACTIVE');
    expect(w.members.some((m) => m.state === 'ACTIVE' && ['id-pavan.lalwani@technoedgels.com', GURU].includes(m.userId))).toBe(true);
  });

  it('run target: loopback always; a remote host only with the exact write approval; production never; no credential echoed', () => {
    const STAGING = 'postgresql://u:SECRETPASS@dpg-db2v0som7kps73ceebd0-a/apex_db';
    const PROD = 'postgresql://u:SECRETPASS@dpg-d8259omk1jcs73e37fbg-a.oregon-postgres.render.com/apex_db';
    expect(assertReconcileTarget('postgresql://u:p@127.0.0.1:5433/db', {})).toEqual({ host: '127.0.0.1', local: true });
    expect(() => assertReconcileTarget(STAGING, {})).toThrow(/needs SALES_CRM_RECONCILE_REMOTE_WRITE_APPROVAL/);
    expect(() => assertReconcileTarget(STAGING, { SALES_CRM_RECONCILE_REMOTE_APPROVAL: 'approved:dpg-db2v0som7kps73ceebd0-a' })).toThrow(/needs/); // the read approval is not enough
    expect(() => assertReconcileTarget(STAGING, { SALES_CRM_RECONCILE_REMOTE_WRITE_APPROVAL: 'approved-write:some-other-host' })).toThrow(/needs/);
    expect(assertReconcileTarget(STAGING, { SALES_CRM_RECONCILE_REMOTE_WRITE_APPROVAL: 'approved-write:dpg-db2v0som7kps73ceebd0-a' })).toEqual({ host: 'dpg-db2v0som7kps73ceebd0-a', local: false });
    expect(() => assertReconcileTarget(PROD, { SALES_CRM_RECONCILE_REMOTE_WRITE_APPROVAL: 'approved-write:dpg-d8259omk1jcs73e37fbg-a.oregon-postgres.render.com' })).toThrow(/production database/);
    expect(() => assertReconcileTarget('postgresql://u:SECRETPASS@dpg-d8259omk1jcs73e37fbg-a/apex_db', { SALES_CRM_RECONCILE_REMOTE_WRITE_APPROVAL: 'approved-write:dpg-d8259omk1jcs73e37fbg-a' })).toThrow(/production database/);
    let message = '';
    try { assertReconcileTarget(STAGING, {}); } catch (e: any) { message = e.message; }
    expect(message).not.toMatch(/SECRETPASS|dpg-db2v0som7kps73ceebd0-a/);
  });

  it('is local-only: every non-loopback database is refused, and no environment variable can change that', () => {
    expect(assertLoopbackDatabase('postgresql://u:p@127.0.0.1:5433/db')).toBe('127.0.0.1');
    expect(assertLoopbackDatabase('postgresql://u:p@localhost:5432/db')).toBe('localhost');
    process.env.SALES_CRM_RECONCILE_REMOTE_APPROVAL = 'approved:db.example.com';
    try {
      expect(() => assertLoopbackDatabase('postgresql://u:p@db.example.com/db')).toThrow(/not a loopback/);
    } finally { delete process.env.SALES_CRM_RECONCILE_REMOTE_APPROVAL; }
    let message = '';
    try { assertLoopbackDatabase('postgresql://user:SECRETPASS@db.example.com/db'); } catch (e: any) { message = e.message; }
    expect(message).not.toMatch(/SECRETPASS|user/);
  });

  it('2026-11-25 transfer: a former Subrat ACTIVE membership is moved to REMOVED with an audit row; Guru and the others are untouched', async () => {
    const subrat = mk('Subrat SuperAdmin', 'subrat@technoedgels.com', 'SUPER_ADMIN', 'Company / Operations');
    const w = world({ users: [...baseUsers(), subrat], members: [member(GURU, 'Bootstrap: existing active SUPER_ADMIN'), member(subrat.id, 'Approved administrator (corrective migration)', { displayName: 'Subrat Admin' })] });
    const plan = await run(w.prisma, opts(false));
    expect(plan.removalsPlanned).toEqual([{ email: 'subrat@technoedgels.com', globalRole: 'SUPER_ADMIN', originalReason: 'Approved administrator (corrective migration)' }]);
    const report = await run(w.prisma, opts(true));
    expect(report.failed).toBeNull();
    expect(w.members.find((m) => m.userId === subrat.id)).toMatchObject({ state: 'REMOVED', displayName: 'Subrat Admin', removalReason: RECONCILIATION_REMOVAL_REASON }); // row and history kept
    expect(w.audits.filter((a) => a.userId === subrat.id).map((a) => a.action)).toEqual(['MEMBER_REMOVED']);
    expect(w.audits.some((a) => a.userId === GURU)).toBe(false);
    expect(w.members.find((m) => m.userId === GURU)).toMatchObject({ state: 'ACTIVE', displayName: null });
  });

  it('2026-11-25 transfer: a REMOVED Guru membership is reactivated with an audit row, and a second run changes nothing', async () => {
    const w = world({ members: [member(GURU, 'old', { state: 'REMOVED', removedAt: NOW, removalReason: 'x' }), member('id-pavan.lalwani@technoedgels.com', 'Approved')] });
    const report = await run(w.prisma, { apply: true, actorEmail: 'pavan.lalwani@technoedgels.com' });
    expect(report.failed).toBeNull();
    expect(w.members.find((m) => m.userId === GURU)).toMatchObject({ state: 'ACTIVE', displayName: null });
    expect(w.audits.filter((a) => a.userId === GURU).map((a) => a.action)).toEqual(['MEMBER_REACTIVATED']);
    const count = w.audits.length;
    await run(w.prisma, opts(true));
    expect(w.audits).toHaveLength(count);
  });

  it('accepts no credentials, remote or unknown flags', () => {
    expect(() => parseArgs(['--password=hunter2'])).toThrow(/refused option/);
    expect(() => parseArgs(['--password=hunter2'])).not.toThrow(/hunter2/);
    expect(() => parseArgs(['--allow-remote'])).toThrow(/refused option/);
    expect(() => parseArgs(['--force'])).toThrow(/Unknown/);
    expect(parseArgs(['--apply', '--actor-email=Pavan.Lalwani@TechnoEdgeLS.com'])).toEqual({ apply: true, actorEmail: 'pavan.lalwani@technoedgels.com' });
    expect(parseArgs([])).toEqual({ apply: false, actorEmail: 'guru.thanumoorthy@technoedgels.com' }); // Guru is the default actor, not Subrat
  });
});

// ── readiness: an empty allowlist is loud, never silent ───────────────────────

describe('membership — readiness', () => {
  const tva = { now: () => NOW } as unknown as TVAService;
  const prismaWith = (members: number, admins: number) => ({ salesCrmMember: { count: jest.fn(async ({ where }: any) => (where.user ? admins : members)) } }) as any;

  it('reports ready only when an ACTIVE administrator member exists', async () => {
    expect(await new SalesCrmMembershipService(prismaWith(3, 1), tva).readiness()).toEqual({ activeMembers: 3, activeAdministrators: 1, ready: true });
    expect(await new SalesCrmMembershipService(prismaWith(3, 0), tva).readiness()).toEqual({ activeMembers: 3, activeAdministrators: 0, ready: false });
    expect((await new SalesCrmMembershipService(prismaWith(0, 0), tva).readiness()).ready).toBe(false);
  });

  it('logs an error at startup when there is no active administrator, and never throws or writes', async () => {
    const svc = new SalesCrmMembershipService(prismaWith(0, 0), tva);
    const error = jest.spyOn((svc as any).logger, 'error').mockImplementation(() => undefined);
    await expect(svc.onApplicationBootstrap()).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/NO active administrator member/));
  });

  it('stays quiet when ready, and logs (without throwing) when readiness cannot be read', async () => {
    const ok = new SalesCrmMembershipService(prismaWith(2, 1), tva);
    const quiet = jest.spyOn((ok as any).logger, 'error').mockImplementation(() => undefined);
    await ok.onApplicationBootstrap();
    expect(quiet).not.toHaveBeenCalled();
    const broken = new SalesCrmMembershipService({ salesCrmMember: { count: jest.fn().mockRejectedValue(new Error('no table')) } } as any, tva);
    const loud = jest.spyOn((broken as any).logger, 'error').mockImplementation(() => undefined);
    await expect(broken.onApplicationBootstrap()).resolves.toBeUndefined();
    expect(loud).toHaveBeenCalledWith(expect.stringMatching(/fail-closed/));
  });

  it('with no ACTIVE membership an administrator account is denied: entitlement stays fail-closed', () => {
    const e = ev(user({ roleName: 'SUPER_ADMIN', crmMember: false }));
    expect(e.hasWorkspaceAccess).toBe(false);
    expect(e.actions).toEqual([]);
  });
});

describe('membership — readiness query shape', () => {
  it('counts only ACTIVE members whose account is globally active, non-system and ADMIN/SUPER_ADMIN; roleLabel is not consulted', async () => {
    const count = jest.fn(async () => 1);
    const svc = new SalesCrmMembershipService({ salesCrmMember: { count } } as any, { now: () => NOW } as unknown as TVAService);
    await svc.readiness();
    const adminWhere = (count.mock.calls as any[][]).map((c) => c[0].where).find((w) => w.user);
    expect(adminWhere).toEqual({ state: 'ACTIVE', user: { isActive: true, isSystemAccount: false, role: { name: { in: ['ADMIN', 'SUPER_ADMIN'] } } } });
    expect(JSON.stringify(count.mock.calls)).not.toMatch(/roleLabel/);
  });
});
