import 'reflect-metadata';
import { CanActivate, ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { SalesCrmAccessGuard, SALES_CRM_REQUIREMENTS } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { EntitlementProfileInput, EntitlementUserInput, evaluateSalesCrmEntitlement } from '../../src/modules/business/sales-crm/access/sales-crm-entitlement';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { LeadOwnerEligibilityService } from '../../src/modules/business/sales-crm/leads/lead-owner-eligibility.service';
import { LeadOwnersController } from '../../src/modules/business/sales-crm/leads/lead-owners.controller';
import { LeadsService } from '../../src/modules/business/sales-crm/leads.service';
import { LeadOwnershipRecorder } from '../../src/modules/business/sales-crm/leads/lead-ownership.recorder';
import { admin, leadPolicy, leadRow } from '../helpers/sales-crm-wp09-fixtures';

type Person = { user: EntitlementUserInput; profile?: EntitlementProfileInput | null; name: string; email: string };
const base = (over: Partial<EntitlementUserInput>): EntitlementUserInput => ({
  id: 'x', roleName: 'EMPLOYEE', departmentId: 'd1', isActive: true, employmentState: 'ACTIVE', accessEndsAt: null,
  isSystemAccount: false, crmMember: true, departmentDefaultAccess: false, currentEmploymentPeriodId: 'p1', ...over,
});
const grant = (functions: string[], over: Partial<EntitlementProfileInput> = {}): EntitlementProfileInput => ({
  mode: 'GRANT', startsAt: null, expiresAt: null, scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], functions,
  actionOverrides: [], reason: 'test', endedAt: null, employmentPeriodId: 'p1', version: 1, ...over,
});
const day = 86_400_000;

/** The mutable "database": entitlements come from the real evaluator, so grants, denials, schedules and expiry apply for real. */
const people: Record<string, Person> = {};
function reset() {
  for (const key of Object.keys(people)) delete people[key];
  const add = (id: string, name: string, user: Partial<EntitlementUserInput>, profile?: EntitlementProfileInput | null) => {
    people[id] = { name, email: `${id}@secret.example`, user: base({ id, ...user }), profile };
  };
  add('admin', 'Asha Admin', { roleName: 'ADMIN' });
  add('super', 'Zed Super', { roleName: 'SUPER_ADMIN' });
  add('mgr', 'Maya Manager', { roleName: 'MANAGER', crmMember: true, departmentDefaultAccess: true }, grant(['LEADERSHIP', 'SALES'], { mode: 'DERIVED' }));
  add('leadonly', 'Lena Leadership', { roleName: 'TEAM_LEAD', crmMember: true, departmentDefaultAccess: true }, grant(['LEADERSHIP'], { mode: 'DERIVED' })); // a Team Lead with Leadership alone can view and reassign but cannot update leads (a Manager now can, by role baseline)
  add('sales', 'Sam Sales', { crmMember: true, departmentDefaultAccess: true }, grant(['SALES'], { mode: 'DERIVED' }));
  add('sales2', 'Sam Sales', {}, grant(['SALES'])); // same name as `sales`: order falls back to id
  add('viewer', 'Vera Viewer', {}, grant(['FOLLOW_UP'])); // leads.view but not leads.update
  add('denied', 'Dan Denied', { crmMember: true, departmentDefaultAccess: true }, grant([], { mode: 'DENY' }));
  add('expired', 'Eve Expired', {}, grant(['SALES'], { expiresAt: new Date(Date.now() - 1000) }));
  add('future', 'Finn Future', {}, grant(['SALES'], { startsAt: new Date(Date.now() + day) }));
  add('none', 'Nina None', {});
  add('inactive', 'Ian Inactive', { isActive: false }, grant(['SALES']));
  add('exited', 'Ed Exited', { employmentState: 'EXITED' as any }, grant(['SALES']));
  add('ended', 'Ada Ended', { accessEndsAt: new Date(Date.now() - 1000) }, grant(['SALES']));
  add('system', 'Sys Account', { isSystemAccount: true }, grant(['SALES']));
}

function build() {
  const authz: any = {
    snapshot: jest.fn(async (id: string) => {
      const p = people[id];
      if (!p) return evaluateSalesCrmEntitlement(base({ id, isActive: false }), null, { managedDepartmentIds: [], ledTeamIds: [] }, new Date());
      return evaluateSalesCrmEntitlement(p.user, p.profile ?? null, { managedDepartmentIds: [], ledTeamIds: [] }, new Date());
    }),
  };
  const prisma: any = {
    user: {
      findUnique: jest.fn(async ({ where }: any) => { const p = people[where.id]; return p ? { id: p.user.id, isActive: p.user.isActive, isSystemAccount: Boolean(p.user.isSystemAccount), departmentId: 'd1' } : null; }),
      findMany: jest.fn(async ({ where }: any) => Object.values(people).filter((p) => p.user.isActive === where.isActive && Boolean(p.user.isSystemAccount) === where.isSystemAccount).map((p) => ({ id: p.user.id, name: p.name }))),
    },
  };
  const access: any = { resolveEffectiveScope: jest.fn(async () => null) }; // these cases exercise listEligible/isEligible only
  return { service: new LeadOwnerEligibilityService(prisma, authz, access), prisma, authz };
}

describe('WP-10a eligible lead owners', () => {
  beforeEach(reset);

  describe('who is eligible', () => {
    it('1. Admin and Super Admin are eligible, and so is a Manager who also holds a lead-working function', async () => {
      const { service } = build();
      const ids = (await service.listEligible()).map((o) => o.id);
      expect(ids).toEqual(expect.arrayContaining(['admin', 'super', 'mgr']));
    });
    it('2. a Sales user with leads.view and leads.update is eligible, with or without department default access', async () => {
      const ids = (await build().service.listEligible()).map((o) => o.id);
      expect(ids).toEqual(expect.arrayContaining(['sales', 'sales2']));
    });
    it('4. an explicit deny is excluded even where the department grants access', async () => {
      const { service } = build();
      expect((await service.listEligible()).map((o) => o.id)).not.toContain('denied');
      expect(await service.isEligible('denied')).toBe(false);
    });
    it('5. an expired grant and a not-yet-started grant are excluded', async () => {
      const { service } = build();
      const ids = (await service.listEligible()).map((o) => o.id);
      expect(ids).not.toContain('expired');
      expect(ids).not.toContain('future');
    });
    it('6. inactive, exited, access-ended and system accounts are excluded', async () => {
      const { service } = build();
      const ids = (await service.listEligible()).map((o) => o.id);
      for (const id of ['inactive', 'exited', 'ended', 'system']) expect(ids).not.toContain(id);
      for (const id of ['inactive', 'exited', 'ended', 'system', 'missing']) expect(await service.isEligible(id)).toBe(false);
    });
    it('7. a user who can view but not update leads is excluded, and so is a user with no functions', async () => {
      const ids = (await build().service.listEligible()).map((o) => o.id);
      expect(ids).not.toContain('viewer');
      expect(ids).not.toContain('none');
      expect(ids).not.toContain('leadonly'); // Leadership alone (Team Lead) grants leads.view and leads.reassign but not leads.update
    });
    it('does not derive eligibility from role or department alone', async () => {
      const { service } = build();
      expect(await service.isEligible('none')).toBe(false); // an ordinary employee in a department
      people.none.user.departmentDefaultAccess = true;
      expect(await service.isEligible('none')).toBe(false); // workspace access without lead functions is still not enough
    });
  });

  describe('response shape and order', () => {
    it('8 and 12. returns only id and name: no email, department, role or access data', async () => {
      const result = await build().service.listEligible();
      expect(result.length).toBeGreaterThan(0);
      for (const owner of result) expect(Object.keys(owner).sort()).toEqual(['id', 'name']);
      expect(JSON.stringify(result)).not.toContain('secret.example');
    });
    it('only asks the database for id, name and CRM display name of active, non-system, ACTIVE-member accounts', async () => {
      const probe = build();
      await probe.service.listEligible();
      expect(probe.prisma.user.findMany).toHaveBeenCalledWith({ where: { isActive: true, isSystemAccount: false, salesCrmMember: { is: { state: 'ACTIVE' } } }, select: { id: true, name: true, salesCrmMember: { select: { displayName: true } } } });
    });
    it('9. is ordered by name and then id, identically on every call', async () => {
      const first = await build().service.listEligible();
      const second = await build().service.listEligible();
      expect(first).toEqual(second);
      expect(first.map((o) => o.name)).toEqual([...first.map((o) => o.name)].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())));
      const sams = first.filter((o) => o.name === 'Sam Sales').map((o) => o.id);
      expect(sams).toEqual(['sales', 'sales2']);
    });
  });

  describe('assertEligible', () => {
    it('passes for an eligible person and answers 400 SALES_CRM_OWNER_NOT_ELIGIBLE otherwise', async () => {
      const { service } = build();
      await expect(service.assertEligible('sales', 'New owner')).resolves.toBeUndefined();
      const error: any = await service.assertEligible('viewer', 'New owner').catch((e) => e);
      expect(error.getStatus()).toBe(400);
      expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_OWNER_NOT_ELIGIBLE' });
    });
    it('11. a candidate who becomes ineligible after the list loaded is refused: nothing is cached', async () => {
      const { service } = build();
      expect((await service.listEligible()).map((o) => o.id)).toContain('sales');
      people.sales.profile = grant([], { mode: 'DENY' }); // access revoked after the picker loaded
      people.sales.user.departmentDefaultAccess = true;
      await expect(service.assertEligible('sales', 'New owner')).rejects.toMatchObject({ status: 400 });
    });
  });
});

describe('WP-10a the owner-change routes validate the target themselves', () => {
  beforeEach(reset);

  function leads() {
    const { service: eligibility, prisma: userPrisma } = build();
    const tx: any = { lead: { updateMany: jest.fn(async () => ({ count: 1 })) } };
    const prisma: any = {
      user: userPrisma.user,
      lead: { findMany: jest.fn(async () => [{ id: 'l1', ownerId: 'u1', leadStage: 'Created' }]), findUniqueOrThrow: jest.fn(async () => ({ id: 'l1' })) },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };
    const access: any = {
      findAccessibleLead: jest.fn(async () => leadRow()),
      assertCanChangeLeadOwner: jest.fn(async () => undefined),
      assertCanBulkManageLeads: jest.fn(async () => undefined),
      buildLeadWhereForUser: jest.fn(async () => ({})),
      leadScopeFlags: jest.fn(async (ids: string[]) => ({ record: new Set(ids), write: new Set(ids) })),
    };
    const events: any = { record: jest.fn(async () => []), deliverAfterCommit: jest.fn() };
    const recorder = new LeadOwnershipRecorder();
    jest.spyOn(recorder, 'record').mockResolvedValue(undefined);
    const service = new LeadsService(prisma, access, new AccessPolicyService(prisma), { log: jest.fn(async () => undefined) } as any, leadPolicy(), events, recorder, eligibility, new SalesCrmIdempotencyService(prisma as any));
    return { service, prisma, tx, events };
  }
  const caller = admin();

  it('10. direct owner change to an eligible person succeeds; to an ineligible person it is 400 and nothing is written', async () => {
    const ok = leads();
    await expect(ok.service.reassignOwner('l1', { ownerId: 'sales' }, caller)).resolves.toBeDefined();
    expect(ok.tx.lead.updateMany).toHaveBeenCalled();
    for (const target of ['viewer', 'denied', 'expired', 'future', 'inactive', 'exited', 'none']) {
      const ctx = leads();
      const error: any = await ctx.service.reassignOwner('l1', { ownerId: target }, caller).catch((e) => e);
      expect([target, error.getStatus?.()]).toEqual([target, 400]);
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.events.record).not.toHaveBeenCalled();
    }
  });
  it('10. bulk reassignment checks the target too', async () => {
    const ok = leads();
    await expect(ok.service.bulkUpdate({ leadIds: ['l1'], ownerId: 'sales' }, caller)).resolves.toBeDefined();
    const bad = leads();
    const error: any = await bad.service.bulkUpdate({ leadIds: ['l1'], ownerId: 'viewer' }, caller).catch((e) => e);
    expect(error.getStatus()).toBe(400);
    expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_OWNER_NOT_ELIGIBLE' });
    expect(bad.prisma.$transaction).not.toHaveBeenCalled();
  });
  it('11. a target the picker showed earlier but who lost access since is refused on the mutation', async () => {
    const ctx = leads();
    people.sales.profile = grant([], { mode: 'DENY' });
    people.sales.user.departmentDefaultAccess = true;
    await expect(ctx.service.reassignOwner('l1', { ownerId: 'sales' }, caller)).rejects.toMatchObject({ status: 400 });
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });
  it('an admin assigning another owner at creation is held to the same rule, creating for oneself is not re-checked', async () => {
    const ctx = leads();
    await expect(ctx.service.create({ company: 'A', poc: 'B', email: 'a@b.test', phone: '+919000000001', ownerId: 'viewer' } as any, caller)).rejects.toMatchObject({ status: 400 });
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('WP-10a GET /sales-crm/lead-owners over HTTP', () => {
  let app: INestApplication;
  class HeaderJwtGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
      const req = context.switchToHttp().getRequest();
      const id = req.headers['x-test-user'];
      if (!id || !people[id]) return false;
      req.user = { id, role: { name: people[id].user.roleName } };
      return true;
    }
  }
  beforeAll(async () => {
    reset();
    const { service, authz } = (() => { const b = build(); return { service: b.service, authz: b.authz }; })();
    const moduleRef = await Test.createTestingModule({
      controllers: [LeadOwnersController],
      providers: [
        { provide: LeadOwnerEligibilityService, useValue: service },
        { provide: SalesCrmAuthorizationService, useValue: authz },
        SalesCrmAccessGuard,
      ],
    }).overrideGuard(JwtAuthGuard).useClass(HeaderJwtGuard).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  const http = () => request(app.getHttpServer());

  it('is protected by workspace access and leads.reassign (declared on the route)', () => {
    const requirements = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, LeadOwnersController.prototype.list) as any[];
    expect(requirements.flatMap((r) => r.actions ?? [])).toEqual(['leads.reassign']);
  });
  it('3. a caller without leads.reassign gets 403 and no data', async () => {
    reset();
    const res = await http().get('/sales-crm/lead-owners').set('x-test-user', 'viewer').expect(403);
    expect(res.body.code).toBe('SALES_CRM_ACTION_REQUIRED');
    await http().get('/sales-crm/lead-owners').set('x-test-user', 'none').expect(403);
    await http().get('/sales-crm/lead-owners').set('x-test-user', 'denied').expect(403);
  });
  it('2. a Manager with leads.reassign and an Admin get the list, id and name only', async () => {
    reset();
    for (const who of ['mgr', 'admin', 'super']) {
      const res = await http().get('/sales-crm/lead-owners').set('x-test-user', who).expect(200);
      expect(Array.isArray(res.body)).toBe(true);
      for (const owner of res.body) expect(Object.keys(owner).sort()).toEqual(['id', 'name']);
    }
  });
  it('an unauthenticated caller is refused', async () => {
    await http().get('/sales-crm/lead-owners').expect(403);
  });
});
