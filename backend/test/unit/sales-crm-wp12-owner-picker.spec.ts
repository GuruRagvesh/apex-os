import 'reflect-metadata';
import { CanActivate, ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { SALES_CRM_REQUIREMENTS, SalesCrmAccessGuard } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { SALES_CRM_ERROR } from '../../src/modules/business/sales-crm/common/sales-crm-errors';
import { RequirementsController } from '../../src/modules/business/sales-crm/requirements/requirements.controller';
import { RequirementsService } from '../../src/modules/business/sales-crm/requirements/requirements.service';
import { SOURCING_OWNER_DEFAULT_LIMIT, SOURCING_OWNER_MAX_LIMIT, SourcingOwnerEligibilityService } from '../../src/modules/business/sales-crm/requirements/sourcing-owner-eligibility.service';
import { SourcingController } from '../../src/modules/business/sales-crm/sourcing/sourcing.controller';
import { SourcingService } from '../../src/modules/business/sales-crm/sourcing/sourcing.service';

class FakeJwt implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest().user = { id: 'caller', role: { name: 'EMPLOYEE' } };
    return true;
  }
}

describe('Fulfillment Owner picker: GET /requirements/sourcing-owners', () => {
  let app: INestApplication;
  let callerActions: string[] = [];
  const authz = { snapshot: jest.fn(async () => ({ hasWorkspaceAccess: true, status: 'ACTIVE', functions: [], actions: callerActions })) };
  const owners = { listEligible: jest.fn(async (..._a: any[]) => [{ id: 'u1', name: 'Uma', department: 'Sourcing' }]) };
  const requirements = { detail: jest.fn(async () => ({ id: 'r1' })) };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [SourcingController, RequirementsController],
      providers: [
        { provide: SourcingService, useValue: {} }, { provide: RequirementsService, useValue: requirements },
        { provide: SourcingOwnerEligibilityService, useValue: owners }, { provide: SalesCrmAuthorizationService, useValue: authz },
      ],
    }).overrideGuard(JwtAuthGuard).useClass(FakeJwt).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => { jest.clearAllMocks(); callerActions = ['requirements.manage']; });
  const http = () => request(app.getHttpServer());

  it('requires exactly requirements.manage (not sourcing.work)', () => {
    const entries = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, (SourcingController.prototype as any).sourcingOwners) ?? [];
    expect(entries.flatMap((e: any) => e.actions ?? [])).toEqual(['requirements.manage']);
  });

  it('a caller with requirements.manage gets the list, and the literal segment is not mistaken for a requirement id', async () => {
    const res = await http().get('/sales-crm/requirements/sourcing-owners?search=um&limit=5').expect(200);
    expect(res.body).toEqual([{ id: 'u1', name: 'Uma', department: 'Sourcing' }]);
    expect(owners.listEligible).toHaveBeenCalledWith({ search: 'um', limit: 5 });
    expect(requirements.detail).not.toHaveBeenCalled();
  });

  it('a caller without requirements.manage is 403 and nothing is evaluated', async () => {
    callerActions = ['sourcing.work', 'leads.view'];
    const res = await http().get('/sales-crm/requirements/sourcing-owners').expect(403);
    expect(res.body.code).toBe('SALES_CRM_ACTION_REQUIRED');
    expect(owners.listEligible).not.toHaveBeenCalled();
  });

  it('a caller without CRM workspace access is 403', async () => {
    authz.snapshot.mockResolvedValueOnce({ hasWorkspaceAccess: false, status: 'DENIED', functions: [], actions: [] } as any);
    await http().get('/sales-crm/requirements/sourcing-owners').expect(403);
    expect(owners.listEligible).not.toHaveBeenCalled();
  });

  it.each(['limit=0', 'limit=51', 'limit=abc', `search=${'x'.repeat(101)}`, 'unknown=1'])('rejects the query %s with 400', async (query) => {
    await http().get(`/sales-crm/requirements/sourcing-owners?${query}`).expect(400);
    expect(owners.listEligible).not.toHaveBeenCalled();
  });

  it('a blank search is treated as no search', async () => {
    await http().get('/sales-crm/requirements/sourcing-owners?search=%20%20').expect(200);
    expect(owners.listEligible).toHaveBeenCalledWith({ search: undefined, limit: undefined });
  });
});

describe('SourcingOwnerEligibilityService (logic with a stubbed entitlement service)', () => {
  const entitlement = (over: Record<string, any> = {}) => ({ hasWorkspaceAccess: true, status: 'ACTIVE', actions: ['sourcing.work'], ...over });
  const build = (users: any[], by: Record<string, any>) => {
    const prisma: any = {
      user: {
        findMany: jest.fn(async () => users),
        findUnique: jest.fn(async ({ where }: any) => users.find((u) => u.id === where.id) ?? null),
      },
    };
    const authz: any = { snapshot: jest.fn(async (id: string) => by[id] ?? entitlement()) };
    return { service: new SourcingOwnerEligibilityService(prisma, authz), prisma, authz };
  };
  const user = (id: string, over: Record<string, any> = {}) => ({ id, name: id, isActive: true, isSystemAccount: false, department: { name: 'Ops' }, ...over });

  it('asks the database for active non-system people only, ordered by name then id, with the optional name filter', async () => {
    const { service, prisma } = build([], {});
    await service.listEligible({ search: ' ann ' });
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { isActive: true, isSystemAccount: false, salesCrmMember: { is: { state: 'ACTIVE' } }, name: { contains: 'ann', mode: 'insensitive' } }, orderBy: [{ name: 'asc' }, { id: 'asc' }] }));
  });

  it('keeps only ACTIVE workspace access that holds sourcing.work; the role or department is never consulted', async () => {
    const { service } = build([user('a'), user('b'), user('c'), user('d'), user('e')], {
      b: entitlement({ actions: ['leads.view'] }), c: entitlement({ hasWorkspaceAccess: false, status: 'DENIED' }), d: entitlement({ status: 'EXPIRED' }),
    });
    expect((await service.listEligible()).map((o) => o.id)).toEqual(['a', 'e']);
    expect(Object.keys((await service.listEligible())[0]).sort()).toEqual(['department', 'id', 'name']);
  });

  it('stops scanning once the limit is reached, and the limit is clamped to the maximum', async () => {
    const many = Array.from({ length: 200 }, (_v, i) => user(`u${String(i).padStart(3, '0')}`));
    const { service, authz } = build(many, {});
    expect(await service.listEligible({ limit: 3 })).toHaveLength(3);
    expect(authz.snapshot.mock.calls.length).toBeLessThanOrEqual(10);
    expect(await service.listEligible({ limit: 99999 })).toHaveLength(SOURCING_OWNER_MAX_LIMIT);
    expect(await service.listEligible({ limit: -4 })).toHaveLength(1);
    expect(await service.listEligible({})).toHaveLength(SOURCING_OWNER_DEFAULT_LIMIT);
  });

  it('isEligible refuses a missing, inactive or system account without evaluating access; assertEligible is a 400 with the stable code', async () => {
    const { service, authz } = build([user('gone', { isActive: false }), user('sys', { isSystemAccount: true }), user('ok')], {});
    expect(await service.isEligible('')).toBe(false);
    expect(await service.isEligible('nobody')).toBe(false);
    expect(await service.isEligible('gone')).toBe(false);
    expect(await service.isEligible('sys')).toBe(false);
    expect(authz.snapshot).not.toHaveBeenCalled();
    expect(await service.isEligible('ok')).toBe(true);
    const error: any = await service.assertEligible('gone', 'The owner').catch((e) => e);
    expect([error.getStatus(), error.getResponse().code]).toEqual([400, SALES_CRM_ERROR.SOURCING_OWNER_NOT_ELIGIBLE]);
  });
});
