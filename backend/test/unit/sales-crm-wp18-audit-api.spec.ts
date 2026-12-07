import 'reflect-metadata';
import { CanActivate, ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { SALES_CRM_REQUIREMENTS, SalesCrmAccessGuard } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { AuditController } from '../../src/modules/business/sales-crm/audit/audit.controller';
import { AuditReaderService, decodeCursor, encodeCursor } from '../../src/modules/business/sales-crm/audit/audit-reader.service';

class AllowGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest().user = { id: 'u1', role: { name: 'EMPLOYEE' } };
    return true;
  }
}

describe('WP-18 audit API: validation and wiring (the access guard has its own spec)', () => {
  let app: INestApplication;
  const reader = {
    list: jest.fn(async () => ({ items: [], nextCursor: null, total: 0, totalCapped: false })),
    filterOptions: jest.fn(async () => ({ actors: [] })),
    detail: jest.fn(async () => ({ recordId: 'apex.a1' })),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [AuditController], providers: [{ provide: AuditReaderService, useValue: reader }] })
      .overrideGuard(JwtAuthGuard).useClass(AllowGuard)
      .overrideGuard(SalesCrmAccessGuard).useClass(AllowGuard)
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => jest.clearAllMocks());

  const http = () => request(app.getHttpServer());
  const cursor = encodeCursor({ t: '2026-11-17T08:00:00.123456Z', s: 'apex', id: 'abc' });

  it('every route requires workspace access and crm.audit.view at class level; there are three read routes and no export', () => {
    const classRequirements = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, AuditController);
    expect(classRequirements).toHaveLength(2);
    expect(classRequirements).toEqual(expect.arrayContaining([{ workspace: true }, { workspace: true, actions: ['crm.audit.view'] }]));
    expect(Object.getOwnPropertyNames(AuditController.prototype).filter((n) => n !== 'constructor').sort()).toEqual(['detail', 'filterOptions', 'list']);
  });

  it('list applies defaults and passes every filter with the caller', async () => {
    await http().get('/sales-crm/audit').expect(200);
    expect(reader.list).toHaveBeenCalledWith(expect.objectContaining({ source: 'all', limit: 50 }), expect.objectContaining({ id: 'u1' }));
    await http().get(`/sales-crm/audit?from=2026-11-01T00:00:00.000Z&to=2026-11-17T00:00:00.000Z&actorId=u9&action=crm.lead.created&entityType=lead&entityId=l1&source=legacy&cursor=${cursor}&limit=100`).expect(200);
    expect(reader.list).toHaveBeenLastCalledWith(expect.objectContaining({ actorId: 'u9', action: 'crm.lead.created', entityType: 'lead', entityId: 'l1', source: 'legacy', cursor, limit: 100 }), expect.anything());
  });

  it.each([
    'limit=101', 'limit=0', 'source=other', 'action=crm.unknown.thing', 'action=SALES_CRM_DEPARTMENT_DEFAULT_CHANGED', 'entityType=user_secret', 'from=yesterday',
    'actorId=has%20space', `entityId=${'x'.repeat(101)}`, 'cursor=not%20base64!', 'unknown=1',
  ])('list rejects %s with 400 and never calls the reader', async (query) => {
    await http().get(`/sales-crm/audit?${query}`).expect(400);
    expect(reader.list).not.toHaveBeenCalled();
  });

  it('filter-options is routed before records and needs no parameters', async () => {
    await http().get('/sales-crm/audit/filter-options').expect(200);
    expect(reader.filterOptions).toHaveBeenCalledWith(expect.objectContaining({ id: 'u1' }));
  });

  it('detail takes apex.<id> or legacy.<id> only', async () => {
    await http().get('/sales-crm/audit/records/apex.abc123').expect(200);
    await http().get('/sales-crm/audit/records/legacy.abc123').expect(200);
    expect(reader.detail).toHaveBeenCalledWith('apex.abc123', expect.objectContaining({ id: 'u1' }));
    for (const bad of ['abc123', 'other.abc', 'apex.', 'apex.a%20b', `apex.${'x'.repeat(65)}`]) await http().get(`/sales-crm/audit/records/${bad}`).expect(400);
    expect(reader.detail).toHaveBeenCalledTimes(2);
  });

  it('cursors round-trip and a tampered one is refused', () => {
    expect(decodeCursor(cursor)).toEqual({ t: '2026-11-17T08:00:00.123456Z', s: 'apex', id: 'abc' });
    for (const bad of [Buffer.from('{"t":"x","s":"apex","id":"a"}').toString('base64url'), Buffer.from('{"t":"2026-11-17T08:00:00.123456Z","s":"other","id":"a"}').toString('base64url'), Buffer.from('nope').toString('base64url'), encodeCursor({ t: '2026-11-17T08:00:00.123456Z', s: 'apex', id: "a' OR 1=1" } as any)]) {
      expect(() => decodeCursor(bad)).toThrow();
    }
  });
});

describe('WP-18 audit actor options', () => {
  it('asks the CRM entitlement service for actors instead of exposing the Apex directory', async () => {
    const prisma = {
      user: { findMany: jest.fn() },
      salesCrmLegacyUserMap: { findMany: jest.fn(async () => []) },
    } as any;
    const access = { resolveAuditScope: jest.fn(async () => ({ level: 'COMPANY', userIds: [], departmentIds: [], teamIds: [] })) } as any;
    const authorization = { workspaceUsers: jest.fn(async () => [{ id: 'crm-1', name: 'CRM User' }]) } as any;
    const service = new AuditReaderService(prisma, access, authorization);

    const result = await service.filterOptions({ id: 'admin' });

    expect(authorization.workspaceUsers).toHaveBeenCalledWith(undefined, 1000);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
    expect(result.actors).toContainEqual({ kind: 'apex', id: 'crm-1', name: 'CRM User' });
  });
});
