import 'reflect-metadata';
import { CanActivate, ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { SalesCrmAccessGuard } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { TrainersController } from '../../src/modules/business/sales-crm/trainers/trainers.controller';
import { TrainersService } from '../../src/modules/business/sales-crm/trainers/trainers.service';
import { TrainerChildrenService } from '../../src/modules/business/sales-crm/trainers/trainer-children.service';

class AllowGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest().user = { id: 'u1', role: { name: 'EMPLOYEE' } };
    return true;
  }
}

describe('WP-13 trainers API: validation and wiring (the access guard has its own spec)', () => {
  let app: INestApplication;
  const trainers = {
    list: jest.fn(async () => ({ items: [], total: 0 })),
    options: jest.fn(async () => []),
    create: jest.fn(async () => ({ id: 't1' })),
    detail: jest.fn(async () => ({ id: 't1' })),
    update: jest.fn(async () => ({ id: 't1' })),
    listRequirements: jest.fn(async () => ({ items: [] })),
  };
  const children = {
    addActivity: jest.fn(async () => ({ id: 'a1' })),
    addFeedback: jest.fn(async () => ({ id: 'f1' })),
    registerDocumentLink: jest.fn(async () => ({ id: 'd1' })),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [TrainersController], providers: [{ provide: TrainersService, useValue: trainers }, { provide: TrainerChildrenService, useValue: children }] })
      .overrideGuard(JwtAuthGuard).useClass(AllowGuard)
      .overrideGuard(SalesCrmAccessGuard).useClass(AllowGuard)
      .compile();
    app = moduleRef.createNestApplication();
    // The same options main.ts uses.
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => jest.clearAllMocks());

  const http = () => request(app.getHttpServer());
  const valid = { fullName: ' Meera Nair ', email: ' meera@trainers.test ', technologies: ['Python'] };

  describe('GET /sales-crm/trainers', () => {
    it('applies the defaults (page 1, 25 per page, by name ascending)', async () => {
      await http().get('/sales-crm/trainers').expect(200);
      expect(trainers.list).toHaveBeenCalledWith(expect.objectContaining({ page: 1, pageSize: 25, sortBy: 'name', sortDirection: 'asc' }), expect.objectContaining({ id: 'u1' }));
    });

    it('converts numbers and passes filters', async () => {
      await http().get('/sales-crm/trainers?page=3&pageSize=100&search=ravi&technology=Java&availability=ON_LEAVE&sortBy=experienceYears&sortDirection=desc').expect(200);
      expect(trainers.list).toHaveBeenCalledWith(expect.objectContaining({ page: 3, pageSize: 100, search: 'ravi', technology: 'Java', availability: 'ON_LEAVE', sortBy: 'experienceYears', sortDirection: 'desc' }), expect.anything());
    });

    it.each(['pageSize=101', 'pageSize=0', 'page=0', 'page=abc', 'sortBy=dailyRate', 'sortBy=password', 'sortDirection=up', 'availability=BUSY', `search=${'x'.repeat(201)}`, 'unknown=1'])('rejects %s with 400 and never calls the service', async (query) => {
      await http().get(`/sales-crm/trainers?${query}`).expect(400);
      expect(trainers.list).not.toHaveBeenCalled();
    });
  });

  describe('GET /sales-crm/trainers/options', () => {
    it('is served before :id, with defaults, and passes filters', async () => {
      await http().get('/sales-crm/trainers/options').expect(200);
      expect(trainers.options).toHaveBeenCalledWith(expect.objectContaining({ limit: 25 }));
      expect(trainers.detail).not.toHaveBeenCalled();
      await http().get('/sales-crm/trainers/options?search=ra&technology=Java&availability=AVAILABLE&limit=50').expect(200);
      expect(trainers.options).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'ra', technology: 'Java', availability: 'AVAILABLE', limit: 50 }));
    });

    it.each(['limit=51', 'limit=0', 'availability=NO', 'page=2'])('rejects %s with 400', async (query) => {
      await http().get(`/sales-crm/trainers/options?${query}`).expect(400);
      expect(trainers.options).not.toHaveBeenCalled();
    });
  });

  describe('POST /sales-crm/trainers', () => {
    it('trims text and passes the actor', async () => {
      await http().post('/sales-crm/trainers').send({ ...valid, phone: ' 99 ', dailyRate: 15000, availability: 'AVAILABLE' }).expect(201);
      expect(trainers.create).toHaveBeenCalledWith(expect.objectContaining({ fullName: 'Meera Nair', email: 'meera@trainers.test', phone: '99', dailyRate: 15000 }), expect.objectContaining({ id: 'u1' }));
    });

    it.each([
      [{ ...valid, fullName: '' }],
      [{ ...valid, email: 'not-an-email' }],
      [{ fullName: 'x', email: 'a@b.test' }],
      [{ ...valid, technologies: 'Java' }],
      [{ ...valid, dailyRate: -1 }],
      [{ ...valid, availability: 'BUSY' }],
      [{ ...valid, experienceYears: 1.5 }],
      [{ ...valid, ownerId: 'u9' }],
      [{ ...valid, status: 'Archived' }],
      [{ ...valid, technologies: Array.from({ length: 101 }, (_v, i) => `t${i}`) }],
    ])('rejects the body %j with 400', async (payload) => {
      await http().post('/sales-crm/trainers').send(payload).expect(400);
      expect(trainers.create).not.toHaveBeenCalled();
    });
  });

  describe('PATCH /sales-crm/trainers/:id', () => {
    it('accepts a partial body with the version the editor loaded', async () => {
      await http().patch('/sales-crm/trainers/t1').send({ location: 'Delhi', expectedUpdatedAt: '2026-11-05T10:00:00.000Z' }).expect(200);
      expect(trainers.update).toHaveBeenCalledWith('t1', expect.objectContaining({ location: 'Delhi', expectedUpdatedAt: '2026-11-05T10:00:00.000Z' }), expect.objectContaining({ id: 'u1' }));
    });

    it.each([
      [{ location: 'Delhi' }],
      [{ location: 'Delhi', expectedUpdatedAt: 'yesterday' }],
      [{ location: 'Delhi', expectedUpdatedAt: '2026-11-05T10:00:00.000Z', ownerId: 'u9' }],
      [{ email: 'bad', expectedUpdatedAt: '2026-11-05T10:00:00.000Z' }],
    ])('rejects the body %j with 400', async (payload) => {
      await http().patch('/sales-crm/trainers/t1').send(payload).expect(400);
      expect(trainers.update).not.toHaveBeenCalled();
    });
  });

  it('serves the detail and pages requirements (default 5 per page, at most 100)', async () => {
    await http().get('/sales-crm/trainers/t1').expect(200);
    expect(trainers.detail).toHaveBeenCalledWith('t1', expect.objectContaining({ id: 'u1' }));
    await http().get('/sales-crm/trainers/t1/requirements').expect(200);
    expect(trainers.listRequirements).toHaveBeenCalledWith('t1', expect.objectContaining({ page: 1, pageSize: 5 }), expect.anything());
    await http().get('/sales-crm/trainers/t1/requirements?pageSize=101').expect(400);
    await http().get('/sales-crm/trainers/t1/requirements?page=0').expect(400);
    expect(trainers.listRequirements).toHaveBeenCalledTimes(1);
  });

  describe('children routes', () => {
    it('adds an activity, forwarding the idempotency header', async () => {
      await http().post('/sales-crm/trainers/t1/activities').set('x-idempotency-key', 'key-12345678').send({ activityType: ' Screening call ', comment: ' hello ' }).expect(201);
      expect(children.addActivity).toHaveBeenCalledWith('t1', expect.objectContaining({ activityType: 'Screening call', comment: 'hello' }), expect.objectContaining({ id: 'u1' }), 'key-12345678');
    });

    it.each([
      [{ comment: 'x' }],
      [{ activityType: 'Call', comment: '   ' }],
      [{ activityType: 'Call', comment: 'x', createdById: 'u9' }],
    ])('rejects the activity %j with 400', async (body) => {
      await http().post('/sales-crm/trainers/t1/activities').send(body).expect(400);
      expect(children.addActivity).not.toHaveBeenCalled();
    });

    it('adds feedback with a whole-number rating from 1 to 5', async () => {
      await http().post('/sales-crm/trainers/t1/feedback').send({ rating: 5, comment: ' Great ', requirementId: 'req_1' }).expect(201);
      expect(children.addFeedback).toHaveBeenCalledWith('t1', expect.objectContaining({ rating: 5, comment: 'Great', requirementId: 'req_1' }), expect.anything());
      for (const bad of [{ rating: 0 }, { rating: 6 }, { rating: 2.5 }, {}, { rating: 3, requirementId: 'bad id' }, { rating: 3, trainerId: 't9' }]) {
        await http().post('/sales-crm/trainers/t1/feedback').send(bad).expect(400);
      }
      expect(children.addFeedback).toHaveBeenCalledTimes(1);
    });

    it('registers a document link and refuses a non-http link, an unknown category and a file id', async () => {
      await http().post('/sales-crm/trainers/t1/document-links').send({ category: 'RESUME', fileName: 'cv.pdf', url: 'https://files.test/cv' }).expect(201);
      expect(children.registerDocumentLink).toHaveBeenCalledWith('t1', expect.objectContaining({ category: 'RESUME', url: 'https://files.test/cv' }), expect.anything());
      for (const bad of [{ category: 'RESUME', fileName: 'cv.pdf', url: 'ftp://files.test/cv' }, { category: 'PASSPORT', fileName: 'cv.pdf', url: 'https://files.test/cv' }, { category: 'RESUME', fileName: 'cv.pdf', fileId: 'f1' }, { category: 'RESUME', url: 'https://files.test/cv' }]) {
        await http().post('/sales-crm/trainers/t1/document-links').send(bad).expect(400);
      }
      expect(children.registerDocumentLink).toHaveBeenCalledTimes(1);
    });

    it('has no upload-by-file-id, edit, delete or feedback-edit route', async () => {
      await http().post('/sales-crm/trainers/t1/documents').send({ fileId: 'f1', category: 'RESUME' }).expect(404);
      await http().delete('/sales-crm/trainers/t1/document-links/d1').expect(404);
      await http().patch('/sales-crm/trainers/t1/feedback/f1').send({ rating: 1 }).expect(404);
      await http().delete('/sales-crm/trainers/t1/activities/a1').expect(404);
    });
  });

  it('has no delete, archive or owner route', async () => {
    await http().delete('/sales-crm/trainers/t1').expect(404);
    await http().post('/sales-crm/trainers/t1/archive').expect(404);
    await http().patch('/sales-crm/trainers/t1/owner').send({ ownerId: 'u2' }).expect(404);
  });
});
