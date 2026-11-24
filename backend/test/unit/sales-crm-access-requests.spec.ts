/**
 * Sales CRM Phase 0D: maker-checker access requests, the reconciler that
 * notifies lifecycle-driven changes, and the change messages.
 */
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { SalesCrmAccessRequestsService } from '../../src/modules/business/sales-crm/access/sales-crm-access-requests.service';
import { SalesCrmAccessReconcilerService } from '../../src/modules/business/sales-crm/access/sales-crm-access-reconciler.service';
import { SalesCrmDepartmentAccessService } from '../../src/modules/business/sales-crm/access/sales-crm-department-access.service';
import { companyDay, describeAccessChange, lastCompanyDay } from '../../src/modules/business/sales-crm/access/sales-crm-access-messages';
import { evaluateSalesCrmEntitlement, EntitlementUserInput } from '../../src/modules/business/sales-crm/access/sales-crm-entitlement';

const NOW = new Date('2026-11-02T06:30:00.000Z');
const u = (over: Partial<EntitlementUserInput> = {}): EntitlementUserInput => ({
  id: 'emp', roleName: 'EMPLOYEE', departmentId: 'sales', isActive: true, employmentState: 'ACTIVE',
  accessEndsAt: null, isSystemAccount: false, crmMember: true, departmentDefaultAccess: false, currentEmploymentPeriodId: 'p1', ...over,
});
const ent = (over: Partial<EntitlementUserInput> = {}, profile: any = null) =>
  evaluateSalesCrmEntitlement(u(over), profile, { managedDepartmentIds: [], ledTeamIds: [] }, NOW);

// ── Requests ─────────────────────────────────────────────────────────────────

function requestsHarness() {
  const users: Record<string, any> = {
    mgr: { id: 'mgr', name: 'Manager', isActive: true, departmentId: 'sales', role: { name: 'MANAGER' } },
    tl: { id: 'tl', name: 'Lead', isActive: true, departmentId: 'sales', role: { name: 'TEAM_LEAD' } },
    admin: { id: 'admin', name: 'Admin', isActive: true, departmentId: 'ops', role: { name: 'ADMIN' } },
    admin2: { id: 'admin2', name: 'Admin Two', isActive: true, departmentId: 'ops', role: { name: 'SUPER_ADMIN' } },
    emp: { id: 'emp', name: 'Employee', isActive: true, departmentId: 'sales', isSystemAccount: false, role: { name: 'EMPLOYEE' } },
    other: { id: 'other', name: 'Elsewhere', isActive: true, departmentId: 'hr', isSystemAccount: false, role: { name: 'EMPLOYEE' } },
  };
  const requests: Record<string, any> = {};
  let profileVersion: number | null = null;
  let seq = 0;
  const prisma: any = {
    user: {
      findUnique: jest.fn(async ({ where }: any) => users[where.id] ?? null),
      findMany: jest.fn(async ({ where }: any) => (where?.id?.in ? where.id.in.map((id: string) => users[id]).filter(Boolean) : [users.admin, users.admin2])),
    },
    managerDeptAccess: { findMany: jest.fn(async () => []) },
    teamMember: { count: jest.fn(async ({ where }: any) => (where.userId === 'emp' && where.team.teamLeadId === 'tl' ? 1 : 0)) },
    salesCrmAccessProfile: { findUnique: jest.fn(async () => (profileVersion === null ? null : { version: profileVersion, endedAt: null })) },
    salesCrmAccessRequest: {
      findFirst: jest.fn(async ({ where }: any) => Object.values(requests).find((r: any) => r.targetUserId === where.targetUserId && r.status === where.status) ?? null),
      findMany: jest.fn(async ({ where }: any) => Object.values(requests).filter((r: any) => !where?.requestedById || r.requestedById === where.requestedById).map((r: any) => ({ id: r.id }))),
      findUnique: jest.fn(async ({ where }: any) => (requests[where.id] ? { ...requests[where.id], requestedDepartments: [], requestedTeams: [] } : null)),
      create: jest.fn(async ({ data }: any) => { const r = { id: `r${++seq}`, status: 'PENDING', createdAt: NOW, decidedById: null, cancelledById: null, ...data }; requests[r.id] = r; return r; }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const r = requests[where.id];
        if (!r || r.status !== where.status) return { count: 0 };
        Object.assign(r, data);
        return { count: 1 };
      }),
      update: jest.fn(async ({ where, data }: any) => Object.assign(requests[where.id], data)),
    },
    salesCrmAccessRequestDepartment: { createMany: jest.fn() },
    salesCrmAccessRequestTeam: { createMany: jest.fn() },
    salesCrmAccessAudit: { create: jest.fn(async () => ({})) },
    reviewQueueAssignment: { findFirst: jest.fn(async () => null) },
  };
  prisma.$transaction = jest.fn(async (fn: any) => fn(prisma));
  const applied = ent({}, { mode: 'GRANT', startsAt: null, expiresAt: null, scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], functions: ['SALES'], actionOverrides: [], reason: 'x', endedAt: null, employmentPeriodId: 'p1', version: 1 });
  const authz: any = {
    now: () => NOW,
    requireReason: (r: any, m: string) => { if (typeof r !== 'string' || r.trim().length < 3) throw new BadRequestException(m); return r.trim(); },
    validateConfig: jest.fn(async (_role: string, input: any) => ({ mode: input.mode, functions: input.functions ?? [], scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], actionOverrides: [], startsAt: null, expiresAt: null, reason: input.reason })),
    snapshot: jest.fn(async () => ent()),
    previewConfig: jest.fn(async () => applied),
    applyInTx: jest.fn(async () => ({ before: ent(), after: applied, profile: null })),
    removeInTx: jest.fn(async () => ({ before: applied, after: ent() })),
    notifyChange: jest.fn(async () => null),
    recordState: jest.fn(async () => undefined),
  };
  const notifications: any = { create: jest.fn(async () => ({})) };
  const service = new SalesCrmAccessRequestsService(prisma, authz, notifications);
  return { service, prisma, authz, notifications, requests, setVersion: (v: number | null) => { profileVersion = v; } };
}

describe('Sales CRM access requests (maker-checker)', () => {
  const body = { targetUserId: 'emp', mode: 'GRANT' as const, functions: ['SALES'], reason: 'Joining the sales desk' };

  it('a Manager can request access for someone in their department', async () => {
    const { service, requests, notifications } = requestsHarness();
    const view = await service.create('mgr', body);
    expect(view.status).toBe('PENDING');
    expect(Object.values(requests)).toHaveLength(1);
    // Admins are told; the notice names people, not ids or reasons.
    expect(notifications.create).toHaveBeenCalledWith('admin', 'Sales CRM access request', expect.not.stringContaining('Joining'), 'INFO', expect.any(String), expect.any(String), 'SalesCrmAccessRequest');
  });

  it('a Team Lead can request only for members of a team they lead', async () => {
    const { service } = requestsHarness();
    await expect(service.create('tl', body)).resolves.toBeDefined();
    const h = requestsHarness();
    await expect(h.service.create('tl', { ...body, targetUserId: 'other' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('a Manager cannot request outside their scope', async () => {
    const { service } = requestsHarness();
    await expect(service.create('mgr', { ...body, targetUserId: 'other' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it.each(['emp', 'admin'])('%s cannot raise a request', async (who) => {
    const { service } = requestsHarness();
    await expect(service.create(who, body)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('action overrides are never requestable', async () => {
    const { service } = requestsHarness();
    await expect(service.create('mgr', { ...body, actionOverrides: [{ action: 'leads.export', effect: 'ALLOW' }] } as any)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('a reason is required and only one request may be pending per employee', async () => {
    const { service } = requestsHarness();
    await expect(service.create('mgr', { ...body, reason: '' })).rejects.toBeInstanceOf(BadRequestException);
    await service.create('mgr', body);
    await expect(service.create('mgr', body)).rejects.toBeInstanceOf(ConflictException);
  });

  it('only an Admin or Super Admin may decide, and never their own request', async () => {
    const { service, requests } = requestsHarness();
    const view = await service.create('mgr', body);
    await expect(service.decide('mgr', view.id, 'APPROVE', undefined)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.decide('emp', view.id, 'APPROVE', undefined)).rejects.toBeInstanceOf(ForbiddenException);
    requests[view.id].requestedById = 'admin';
    await expect(service.decide('admin', view.id, 'APPROVE', undefined)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejection needs a reason, changes nothing and tells requester and employee (without the reason)', async () => {
    const { service, authz, notifications, requests } = requestsHarness();
    const view = await service.create('mgr', body);
    await expect(service.decide('admin', view.id, 'REJECT', '')).rejects.toBeInstanceOf(BadRequestException);
    await service.decide('admin', view.id, 'REJECT', 'Not in this quarter');
    expect(requests[view.id]).toMatchObject({ status: 'REJECTED', decidedById: 'admin', decisionReason: 'Not in this quarter' });
    expect(authz.applyInTx).not.toHaveBeenCalled();
    const toEmployee = notifications.create.mock.calls.find((c: any[]) => c[0] === 'emp');
    expect(toEmployee[2]).not.toContain('quarter');
    expect(notifications.create.mock.calls.some((c: any[]) => c[0] === 'mgr' && /rejected/.test(c[1]))).toBe(true);
  });

  it('approval applies through the shared write path with the base version, then notifies', async () => {
    const { service, authz, requests, notifications } = requestsHarness();
    const view = await service.create('mgr', body);
    await service.decide('admin', view.id, 'APPROVE', undefined);
    expect(authz.applyInTx).toHaveBeenCalledWith(expect.anything(), 'admin', 'emp', expect.objectContaining({ mode: 'GRANT' }), NOW, expect.objectContaining({ expectedVersion: null, requestId: view.id }));
    expect(requests[view.id].status).toBe('APPROVED');
    expect(requests[view.id].appliedSnapshot.hasWorkspaceAccess).toBe(true);
    expect(authz.notifyChange).toHaveBeenCalledWith('emp', expect.anything(), expect.anything());
    expect(notifications.create.mock.calls.some((c: any[]) => c[0] === 'mgr' && /approved/.test(c[1]))).toBe(true);
  });

  it('a request raised against an older access version is refused as stale (409)', async () => {
    const h = requestsHarness();
    const view = await h.service.create('mgr', body);
    h.setVersion(3); // an admin edited the employee's access after the request
    await expect(h.service.decide('admin', view.id, 'APPROVE', undefined)).rejects.toBeInstanceOf(ConflictException);
    expect(h.authz.applyInTx).not.toHaveBeenCalled();
  });

  it('an already-decided request cannot be decided again', async () => {
    const { service } = requestsHarness();
    const view = await service.create('mgr', body);
    await service.decide('admin', view.id, 'REJECT', 'No thanks');
    await expect(service.decide('admin2', view.id, 'APPROVE', undefined)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('the requester can cancel while pending; nobody else can', async () => {
    const { service, requests, prisma } = requestsHarness();
    const view = await service.create('mgr', body);
    await expect(service.cancel('tl', view.id)).rejects.toBeInstanceOf(NotFoundException);
    prisma.reviewQueueAssignment.findFirst.mockResolvedValueOnce({ id: 'asg' });
    await expect(service.cancel('mgr', view.id)).rejects.toBeInstanceOf(ConflictException);
    await service.cancel('mgr', view.id, 'Changed plan');
    expect(requests[view.id]).toMatchObject({ status: 'CANCELLED', cancelledById: 'mgr' });
    await expect(service.cancel('mgr', view.id)).rejects.toBeInstanceOf(ConflictException);
  });

  it("a requester's own list hides internal scope ids", async () => {
    const { service } = requestsHarness();
    await service.create('mgr', body);
    const [mine] = await service.mine('mgr');
    expect(mine.proposed.scope).toEqual({ level: expect.any(String), overridden: expect.any(Boolean) });
  });
});

// ── Reconciler ───────────────────────────────────────────────────────────────

function reconcilerHarness() {
  let current = ent();
  let state: any = null;
  const prisma: any = {
    user: { findMany: jest.fn(async () => [{ id: 'emp' }]) },
    salesCrmAccessState: { findUnique: jest.fn(async () => state) },
  };
  const authz: any = {
    now: () => NOW,
    snapshot: jest.fn(async () => current),
    sendAccessMessage: jest.fn(async () => undefined),
    recordState: jest.fn(async (_id: string, e: any, extra: any = {}) => {
      state = {
        hasAccess: e.hasWorkspaceAccess, status: e.status, accessSource: e.accessSource,
        functionsKey: [...e.functions].sort().join(','),
        scopeKey: `${e.scope.level}|${[...e.scope.departmentIds].sort().join(',')}|${[...e.scope.teamIds].sort().join(',')}|${e.scope.overridden ? 1 : 0}`,
        scheduleNoticedFor: e.status === 'SCHEDULED' && e.startsAt ? new Date(e.startsAt) : state?.scheduleNoticedFor ?? null,
        expiryWarnedFor: extra.expiryWarnedFor ?? state?.expiryWarnedFor ?? null,
      };
    }),
  };
  const svc = new SalesCrmAccessReconcilerService(prisma, authz);
  return { svc, authz, set: (e: any) => { current = e; } };
}

describe('Sales CRM access reconciler (lifecycle notices)', () => {
  it('records a first-seen person silently', async () => {
    const { svc, authz } = reconcilerHarness();
    expect(await svc.reconcileOne('emp', NOW)).toBe(false);
    expect(authz.sendAccessMessage).not.toHaveBeenCalled();
    expect(authz.recordState).toHaveBeenCalledTimes(1);
  });

  it('a transfer into a flagged department notifies once, and a second run is silent', async () => {
    const h = reconcilerHarness();
    await h.svc.reconcileOne('emp', NOW);
    h.set(ent({ crmMember: true, departmentDefaultAccess: true }));
    expect(await h.svc.reconcileOne('emp', NOW)).toBe(true);
    expect(h.authz.sendAccessMessage).toHaveBeenCalledWith('emp', expect.objectContaining({ kind: 'GAINED' }), expect.anything());
    expect(await h.svc.reconcileOne('emp', NOW)).toBe(false);
    expect(h.authz.sendAccessMessage).toHaveBeenCalledTimes(1);
  });

  it('a transfer out of the department tells the person access was removed', async () => {
    const h = reconcilerHarness();
    h.set(ent({ crmMember: true, departmentDefaultAccess: true }));
    await h.svc.reconcileOne('emp', NOW);
    h.set(ent({ crmMember: true, departmentDefaultAccess: false }));
    await h.svc.reconcileOne('emp', NOW);
    expect(h.authz.sendAccessMessage).toHaveBeenLastCalledWith('emp', expect.objectContaining({ kind: 'LOST' }), expect.anything());
  });

  it('deactivation sends no CRM notice (the account change is the message)', async () => {
    const h = reconcilerHarness();
    h.set(ent({ crmMember: true, departmentDefaultAccess: true }));
    await h.svc.reconcileOne('emp', NOW);
    h.set(ent({ crmMember: true, departmentDefaultAccess: true, isActive: false, employmentState: 'DEACTIVATED' }));
    expect(await h.svc.reconcileOne('emp', NOW)).toBe(false);
    expect(h.authz.sendAccessMessage).not.toHaveBeenCalled();
  });

  it('warns once when temporary access is about to expire', async () => {
    const h = reconcilerHarness();
    const profile = { mode: 'GRANT', startsAt: null, expiresAt: new Date(NOW.getTime() + 2 * 86400000), scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], functions: ['SALES'], actionOverrides: [], reason: 'temp', endedAt: null, employmentPeriodId: 'p1', version: 1 };
    h.set(ent({}, profile));
    await h.svc.reconcileOne('emp', NOW);
    expect(await h.svc.reconcileOne('emp', NOW)).toBe(true);
    expect(h.authz.sendAccessMessage).toHaveBeenCalledWith('emp', expect.objectContaining({ title: 'Sales CRM access ending soon' }), expect.anything());
    expect(await h.svc.reconcileOne('emp', NOW)).toBe(false);
    expect(h.authz.sendAccessMessage).toHaveBeenCalledTimes(1);
  });

  it('a scheduled start that arrives is announced as gained', async () => {
    const h = reconcilerHarness();
    const startsAt = new Date(NOW.getTime() + 86400000);
    const profile = { mode: 'GRANT', startsAt, expiresAt: null, scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], functions: ['SALES'], actionOverrides: [], reason: 'later', endedAt: null, employmentPeriodId: 'p1', version: 1 };
    h.set(ent({}, profile));
    await h.svc.reconcileOne('emp', NOW);
    h.set(evaluateSalesCrmEntitlement(u(), profile as any, { managedDepartmentIds: [], ledTeamIds: [] }, new Date(startsAt.getTime() + 1000)));
    await h.svc.reconcileOne('emp', NOW);
    expect(h.authz.sendAccessMessage).toHaveBeenLastCalledWith('emp', expect.objectContaining({ kind: 'GAINED' }), expect.anything());
  });
});

// ── Department defaults ──────────────────────────────────────────────────────

describe('Department Sales CRM default (by id, with reason and preview)', () => {
  function harness() {
    const dept = { id: 'd1', name: 'Sales & Delivery', salesCrmDefaultAccess: false };
    const prisma: any = {
      department: { findUnique: jest.fn(async () => dept), update: jest.fn(async ({ data }: any) => Object.assign(dept, data)) },
      user: { findMany: jest.fn(async () => [{ id: 'emp', name: 'Employee', employeeId: 'E1', role: { name: 'EMPLOYEE' } }, { id: 'denied', name: 'Denied', employeeId: 'E2', role: { name: 'EMPLOYEE' } }]) },
    };
    prisma.$transaction = jest.fn(async (fn: any) => fn(prisma));
    const authz: any = {
      now: () => NOW,
      requireReason: (r: any, m: string) => { if (typeof r !== 'string' || r.trim().length < 3) throw new BadRequestException(m); return r.trim(); },
      load: jest.fn(async (_db: any, id: string) => ({
        user: u({ id, crmMember: true, departmentDefaultAccess: dept.salesCrmDefaultAccess }),
        profile: id === 'denied' ? { mode: 'DENY', startsAt: null, expiresAt: null, scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], functions: [], actionOverrides: [], reason: 'no', endedAt: null, employmentPeriodId: 'p1', version: 1 } : null,
        ctx: { managedDepartmentIds: [], ledTeamIds: [] },
      })),
    };
    const reconciler: any = { reconcileAll: jest.fn(async () => ({ checked: 2, notified: 1 })) };
    const events: any = { log: jest.fn(async () => undefined) };
    return { svc: new SalesCrmDepartmentAccessService(prisma, authz, reconciler, events), prisma, reconciler, events, dept };
  }

  it('preview lists who gains access and flags explicit denials', async () => {
    const { svc } = harness();
    const out: any = await svc.preview('d1', true);
    expect(out.gaining).toBe(1);
    expect(out.explicitDenials).toBe(1);
    expect(out.users.find((r: any) => r.id === 'denied').changes).toBe(false);
  });

  it('changing the flag requires a reason, is audited and reconciles members', async () => {
    const { svc, events, reconciler, dept } = harness();
    await expect(svc.set('admin', 'd1', true, '')).rejects.toBeInstanceOf(BadRequestException);
    expect(dept.salesCrmDefaultAccess).toBe(false);
    await svc.set('admin', 'd1', true, 'Approved mapping for Sales & Delivery');
    expect(dept.salesCrmDefaultAccess).toBe(true);
    expect(events.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'SALES_CRM_DEPARTMENT_DEFAULT_CHANGED', entityType: 'Department', entityId: 'd1' }));
    expect(reconciler.reconcileAll).toHaveBeenCalled();
  });
});

// ── Messages ────────────────────────────────────────────────────────────────

describe('Sales CRM access change messages', () => {
  const like = (over: any = {}) => ({ hasWorkspaceAccess: false, status: 'NOT_GRANTED', accessSource: 'NONE', startsAt: null, functionsKey: '', scopeKey: '', functions: [], ...over });
  it('describes gain, loss, denial, expiry and function changes', () => {
    expect(describeAccessChange(like(), like({ hasWorkspaceAccess: true, status: 'ACTIVE', accessSource: 'DEPARTMENT_DEFAULT' }))?.message).toContain('through your department');
    expect(describeAccessChange(like({ hasWorkspaceAccess: true }), like({ status: 'EXPLICIT_DENY' }))?.kind).toBe('DENIED');
    expect(describeAccessChange(like({ hasWorkspaceAccess: true }), like({ status: 'EXPIRED' }))?.kind).toBe('EXPIRED');
    expect(describeAccessChange(like({ hasWorkspaceAccess: true }), like({ status: 'NOT_GRANTED' }))?.kind).toBe('LOST');
    expect(describeAccessChange(like({ hasWorkspaceAccess: true }), like({ status: 'ACCOUNT_INACTIVE' }))).toBeNull();
    const fn = describeAccessChange(like({ hasWorkspaceAccess: true, functionsKey: 'SALES' }), like({ hasWorkspaceAccess: true, functionsKey: 'PRE_SALES', functions: ['PRE_SALES'] }));
    expect(fn).toMatchObject({ kind: 'FUNCTIONS_CHANGED', email: true });
    expect(describeAccessChange(like(), like())).toBeNull();
  });
  it('shows company-calendar dates, not UTC dates', () => {
    // 00:00 on 5 Nov in India is 18:30 on 4 Nov UTC.
    expect(companyDay('2026-11-04T18:30:00.000Z')).toBe('2026-11-05');
    // An expiry at 00:00 on 6 Nov (exclusive) means the last day is 5 Nov.
    expect(lastCompanyDay('2026-11-05T18:30:00.000Z')).toBe('2026-11-05');
  });
});
