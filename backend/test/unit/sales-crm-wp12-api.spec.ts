import 'reflect-metadata';
import { CanActivate, ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { SalesCrmAccessGuard } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { RequirementsController } from '../../src/modules/business/sales-crm/requirements/requirements.controller';
import { RequirementsService } from '../../src/modules/business/sales-crm/requirements/requirements.service';

class AllowGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest().user = { id: 'u1', role: { name: 'EMPLOYEE' } };
    return true;
  }
}

describe('WP-12 requirements API: validation and wiring (the access policy has its own spec)', () => {
  let app: INestApplication;
  const svc = {
    listFulfilled: jest.fn(async () => ({ items: [], total: 0 })),
    createDirect: jest.fn(async () => ({ id: 'r1' })),
    updateFulfilledStatus: jest.fn(async () => ({ id: 'r1' })),
    detail: jest.fn(async () => ({ id: 'r1' })),
    update: jest.fn(async () => ({ id: 'r1' })),
    addActivity: jest.fn(async () => ({ id: 'a1' })),
    addNote: jest.fn(async () => ({ id: 'n1' })),
    changeOwner: jest.fn(async () => ({ id: 'r1' })),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [RequirementsController], providers: [{ provide: RequirementsService, useValue: svc }] })
      .overrideGuard(JwtAuthGuard).useClass(AllowGuard)
      .overrideGuard(SalesCrmAccessGuard).useClass(AllowGuard)
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true })); // the options main.ts uses
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => jest.clearAllMocks());
  const http = () => request(app.getHttpServer());
  const direct = { title: ' Java batch ', clientId: 'c1', pocId: 'k1', technologies: ['Java'], requirementBudget: 50000 };
  const V = '2026-11-05T10:00:00.000Z';

  describe('routes and order', () => {
    it('serves `fulfilled` before `:id`', async () => {
      await http().get('/sales-crm/requirements/fulfilled').expect(200);
      expect(svc.listFulfilled).toHaveBeenCalledWith(expect.objectContaining({ page: 1, pageSize: 25 }), expect.objectContaining({ id: 'u1' }));
      expect(svc.detail).not.toHaveBeenCalled();
      await http().get('/sales-crm/requirements/r1').expect(200);
      expect(svc.detail).toHaveBeenCalledWith('r1', expect.anything());
    });

    it.each(['pageSize=101', 'pageSize=0', 'page=0', 'search=' + 'x'.repeat(201), 'unknown=1', 'clientId=has space'])('rejects the list query %s with 400', async (query) => {
      await http().get(`/sales-crm/requirements/fulfilled?${query}`).expect(400);
      expect(svc.listFulfilled).not.toHaveBeenCalled();
    });

    it('has no delete, no archive and no source-style create route', async () => {
      await http().delete('/sales-crm/requirements/r1').expect(404);
      await http().post('/sales-crm/requirements').send(direct).expect(404);
    });
  });

  describe('POST /fulfilled', () => {
    it('trims, converts numbers and passes the actor', async () => {
      await http().post('/sales-crm/requirements/fulfilled').send(direct).expect(201);
      expect(svc.createDirect).toHaveBeenCalledWith(expect.objectContaining({ title: 'Java batch', clientId: 'c1', pocId: 'k1', requirementBudget: 50000 }), expect.objectContaining({ id: 'u1' }));
    });

    it.each([
      [{ ...direct, clientId: undefined }],
      [{ ...direct, pocId: undefined }],
      [{ ...direct, title: '' }],
      [{ ...direct, requirementBudget: -1 }],
      [{ ...direct, trainerBudget: -5 }],
      [{ ...direct, batchSize: 0 }],
      [{ ...direct, priority: 'Urgent' }],
      [{ ...direct, status: 'Teleported' }],
      [{ ...direct, trainingStartDate: 'soon' }],
      [{ ...direct, creationRequestId: 'short' }],
      [{ ...direct, clientId: 'bad id!' }],
      [{ ...direct, ownerId: 'u9' }],
      [{ ...direct, createdById: 'u9' }],
      [{ ...direct, technologies: Array.from({ length: 101 }, (_v, i) => `t${i}`) }],
    ])('rejects the body %j with 400 and never calls the service', async (body) => {
      await http().post('/sales-crm/requirements/fulfilled').send(body).expect(400);
      expect(svc.createDirect).not.toHaveBeenCalled();
    });

    it('accepts a creation request id in the allowed form (a source UUID is only one such form)', async () => {
      await http().post('/sales-crm/requirements/fulfilled').send({ ...direct, creationRequestId: '3f2b8c1e-aaaa-bbbb-cccc-1234567890ab' }).expect(201);
      await http().post('/sales-crm/requirements/fulfilled').send({ ...direct, creationRequestId: 'req_01HZXYZ12345' }).expect(201);
    });
  });

  describe('PATCH /:id requires expectedUpdatedAt (D12-12)', () => {
    it('passes a partial body with the version', async () => {
      await http().patch('/sales-crm/requirements/r1').send({ location: 'Pune', expectedUpdatedAt: V }).expect(200);
      expect(svc.update).toHaveBeenCalledWith('r1', expect.objectContaining({ location: 'Pune', expectedUpdatedAt: V }), expect.anything());
    });

    it.each([
      [{ location: 'Pune' }],
      [{ location: 'Pune', expectedUpdatedAt: 'yesterday' }],
      [{ requirementBudget: -1, expectedUpdatedAt: V }],
      [{ ownerId: 'u9', expectedUpdatedAt: V }],
      [{ title: '', expectedUpdatedAt: V }],
      [{ trainingEndDate: 'x', expectedUpdatedAt: V }],
    ])('rejects %j with 400', async (body) => {
      await http().patch('/sales-crm/requirements/r1').send(body).expect(400);
      expect(svc.update).not.toHaveBeenCalled();
    });
  });

  describe('children and owner', () => {
    it('activity: manual types only; note: visibility; owner: id and reason', async () => {
      await http().post('/sales-crm/requirements/r1/activities').send({ activityType: 'CALL', comment: ' hello ' }).expect(201);
      expect(svc.addActivity).toHaveBeenCalledWith('r1', expect.objectContaining({ activityType: 'CALL', comment: 'hello' }), expect.anything());
      for (const bad of [{ activityType: 'TRANSFERRED_TO_PIPELINE', comment: 'x' }, { activityType: 'CALL', comment: '  ' }, { activityType: 'CALL', comment: 'x', createdById: 'u9' }]) {
        await http().post('/sales-crm/requirements/r1/activities').send(bad).expect(400);
      }
      await http().post('/sales-crm/requirements/r1/notes').send({ body: ' note ', visibility: 'ALL_AUTHORIZED_USERS' }).expect(201);
      await http().post('/sales-crm/requirements/r1/notes').send({ body: 'x', visibility: 'PUBLIC' }).expect(400);
      await http().patch('/sales-crm/requirements/r1/owner').send({ ownerId: 'u2', reason: 'handover' }).expect(200);
      await http().patch('/sales-crm/requirements/r1/owner').send({}).expect(400);
      expect(svc.addActivity).toHaveBeenCalledTimes(1);
      expect(svc.addNote).toHaveBeenCalledTimes(1);
      expect(svc.changeOwner).toHaveBeenCalledTimes(1);
    });

    it('fulfilment status accepts only the six fulfilled statuses', async () => {
      await http().patch('/sales-crm/requirements/fulfilled/r1/status').send({ status: 'In Progress' }).expect(200);
      await http().patch('/sales-crm/requirements/fulfilled/r1/status').send({ status: 'Deal' }).expect(400);
      expect(svc.updateFulfilledStatus).toHaveBeenCalledTimes(1);
    });
  });
});
