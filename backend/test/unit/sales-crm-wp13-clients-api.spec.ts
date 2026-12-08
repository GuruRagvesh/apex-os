import 'reflect-metadata';
import { CanActivate, ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { SalesCrmAccessGuard } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { ClientsController } from '../../src/modules/business/sales-crm/clients/clients.controller';
import { ClientsService } from '../../src/modules/business/sales-crm/clients/clients.service';
import { ClientChildrenService } from '../../src/modules/business/sales-crm/clients/client-children.service';

class AllowGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest().user = { id: 'u1', role: { name: 'EMPLOYEE' } };
    return true;
  }
}

describe('WP-13 clients API: validation and wiring (the access guard has its own spec)', () => {
  let app: INestApplication;
  const clients = {
    list: jest.fn(async () => ({ items: [], total: 0 })),
    options: jest.fn(async () => []),
    create: jest.fn(async () => ({ id: 'c1' })),
    detail: jest.fn(async () => ({ id: 'c1' })),
    update: jest.fn(async () => ({ id: 'c1' })),
    contacts: jest.fn(async () => []),
    listRequirements: jest.fn(async () => ({ items: [] })),
  };
  const children = {
    addActivity: jest.fn(async () => ({ id: 'a1' })),
    addNote: jest.fn(async () => ({ id: 'n1' })),
    addFollowup: jest.fn(async () => ({ id: 'f1' })),
    completeFollowup: jest.fn(async () => ({ id: 'f1' })),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [ClientsController], providers: [{ provide: ClientsService, useValue: clients }, { provide: ClientChildrenService, useValue: children }] })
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
  const valid = { companyName: ' Beta Labs ', industry: 'IT', classification: 'SMB', status: 'Active', pocFullName: 'Ravi Sample', pocDesignation: 'CTO', pocEmail: ' ravi@beta.test ' };

  describe('GET /sales-crm/clients', () => {
    it('applies the defaults (page 1, 25 per page, by name ascending)', async () => {
      await http().get('/sales-crm/clients').expect(200);
      expect(clients.list).toHaveBeenCalledWith(expect.objectContaining({ page: 1, pageSize: 25, sortBy: 'companyName', sortDirection: 'asc' }), expect.objectContaining({ id: 'u1' }));
    });

    it('converts numbers and passes filters', async () => {
      await http().get('/sales-crm/clients?page=3&pageSize=100&search=acme&status=Active&classification=SMB&ownerId=u9&sortBy=createdAt&sortDirection=desc').expect(200);
      expect(clients.list).toHaveBeenCalledWith(expect.objectContaining({ page: 3, pageSize: 100, search: 'acme', status: 'Active', classification: 'SMB', ownerId: 'u9', sortBy: 'createdAt', sortDirection: 'desc' }), expect.anything());
    });

    it.each(['pageSize=101', 'pageSize=0', 'page=0', 'page=abc', 'sortBy=password', 'sortDirection=up', `search=${'x'.repeat(201)}`, 'ownerId=has space', 'unknown=1'])('rejects %s with 400 and never calls the service', async (query) => {
      await http().get(`/sales-crm/clients?${query}`).expect(400);
      expect(clients.list).not.toHaveBeenCalled();
    });
  });

  describe('GET /sales-crm/clients/options', () => {
    it('defaults to 25 and caps at 50', async () => {
      await http().get('/sales-crm/clients/options').expect(200);
      expect(clients.options).toHaveBeenCalledWith(expect.objectContaining({ limit: 25 }));
      await http().get('/sales-crm/clients/options?limit=50&search=ac').expect(200);
      await http().get('/sales-crm/clients/options?limit=51').expect(400);
      expect(clients.options).toHaveBeenCalledTimes(2);
    });

    it('is routed before :id (options is not a client id)', async () => {
      await http().get('/sales-crm/clients/options').expect(200);
      expect(clients.detail).not.toHaveBeenCalled();
    });
  });

  describe('POST /sales-crm/clients', () => {
    it('trims text and passes a valid body through', async () => {
      await http().post('/sales-crm/clients').send(valid).expect(201);
      expect(clients.create).toHaveBeenCalledWith(expect.objectContaining({ companyName: 'Beta Labs', pocEmail: 'ravi@beta.test' }), expect.objectContaining({ id: 'u1' }));
    });

    it('treats blank optional text as absent', async () => {
      await http().post('/sales-crm/clients').send({ ...valid, paymentTerms: '  ', website: '', pocPhone: '', empanelledAt: '' }).expect(201);
      const dto = (clients.create.mock.calls[0] as any[])[0];
      expect(dto.paymentTerms).toBeUndefined();
      expect(dto.website).toBeUndefined();
      expect(dto.pocPhone).toBeUndefined();
    });

    it.each(['companyName', 'industry', 'classification', 'status', 'pocFullName', 'pocDesignation', 'pocEmail'])('requires %s', async (field) => {
      await http().post('/sales-crm/clients').send({ ...valid, [field]: undefined }).expect(400);
      await http().post('/sales-crm/clients').send({ ...valid, [field]: '   ' }).expect(400);
      expect(clients.create).not.toHaveBeenCalled();
    });

    it.each([
      ['an owner (owners are never taken from the body)', { ownerId: 'someone' }],
      ['a legacy owner', { legacyOwnerId: 'x' }],
      ['a normalised key', { normalizedCompanyName: 'x' }],
      ['an archive flag', { archivedAt: '2026-01-01' }],
      ['a bad POC e-mail', { pocEmail: 'not-an-email' }],
      ['a website without a protocol', { website: 'acme.test' }],
      ['a negative value', { logisticsValue: -1 }],
      ['a non-numeric value', { logisticsValue: 'lots' }],
      ['more than 30 locations', { operatingLocations: Array.from({ length: 31 }, (_, i) => `City ${i}`) }],
      ['a non-date empanelment', { empanelledAt: 'soon' }],
      ['an over-long company name', { companyName: 'x'.repeat(251) }],
      ['an over-long phone', { pocPhone: '9'.repeat(51) }],
    ])('rejects %s', async (_name, extra) => {
      await http().post('/sales-crm/clients').send({ ...valid, ...extra }).expect(400);
      expect(clients.create).not.toHaveBeenCalled();
    });

    it('accepts the optional fields when valid', async () => {
      await http().post('/sales-crm/clients').send({ ...valid, paymentTerms: 'Net 30', website: 'https://beta.test', operatingLocations: ['Pune'], empanelledAt: '2026-01-01', logisticsValue: 12.5, pocPhone: '+91 90000 00001' }).expect(201);
      expect(clients.create).toHaveBeenCalled();
    });
  });

  describe('PATCH /sales-crm/clients/:id (expectedUpdatedAt is required)', () => {
    const stamp = '2026-11-05T10:00:00.000Z';

    it('passes a partial body with the expected timestamp', async () => {
      await http().patch('/sales-crm/clients/c1').send({ expectedUpdatedAt: stamp, industry: 'Finance' }).expect(200);
      expect(clients.update).toHaveBeenCalledWith('c1', expect.objectContaining({ expectedUpdatedAt: stamp, industry: 'Finance' }), expect.objectContaining({ id: 'u1' }));
    });

    it.each([
      ['a missing expectedUpdatedAt', { industry: 'Finance' }],
      ['an empty expectedUpdatedAt', { industry: 'Finance', expectedUpdatedAt: '' }],
      ['a non-date expectedUpdatedAt', { industry: 'Finance', expectedUpdatedAt: 'yesterday' }],
      ['a numeric expectedUpdatedAt', { industry: 'Finance', expectedUpdatedAt: 12345 }],
      ['an owner change', { expectedUpdatedAt: stamp, ownerId: 'u2' }],
      ['an invalid e-mail', { expectedUpdatedAt: stamp, pocEmail: 'nope' }],
    ])('rejects %s with 400 and never calls the service', async (_name, payload) => {
      await http().patch('/sales-crm/clients/c1').send(payload).expect(400);
      expect(clients.update).not.toHaveBeenCalled();
    });
  });

  describe('detail, contacts and requirements', () => {
    it('routes the id and the caller to the service', async () => {
      await http().get('/sales-crm/clients/c1').expect(200);
      expect(clients.detail).toHaveBeenCalledWith('c1', expect.objectContaining({ id: 'u1' }));
      await http().get('/sales-crm/clients/c1/contacts').expect(200);
      expect(clients.contacts).toHaveBeenCalledWith('c1');
    });

    it('pages requirements (default 5 per page, at most 100)', async () => {
      await http().get('/sales-crm/clients/c1/requirements').expect(200);
      expect(clients.listRequirements).toHaveBeenCalledWith('c1', expect.objectContaining({ page: 1, pageSize: 5 }), expect.anything());
      await http().get('/sales-crm/clients/c1/requirements?pageSize=101').expect(400);
      await http().get('/sales-crm/clients/c1/requirements?page=0').expect(400);
      expect(clients.listRequirements).toHaveBeenCalledTimes(1);
    });
  });

  describe('children routes', () => {
    const future = '2099-01-01T10:00:00+05:30';

    it('adds an activity, forwarding the idempotency header', async () => {
      await http().post('/sales-crm/clients/c1/activities').set('x-idempotency-key', 'key-12345678').send({ activityType: 'CALL', comment: ' hello ' }).expect(201);
      expect(children.addActivity).toHaveBeenCalledWith('c1', expect.objectContaining({ activityType: 'CALL', comment: 'hello' }), expect.objectContaining({ id: 'u1' }), 'key-12345678');
    });

    it.each([
      [{ activityType: 'FAX', comment: 'x' }],
      [{ activityType: 'CALL', comment: '   ' }],
      [{ activityType: 'CALL' }],
      [{ activityType: 'CALL', comment: 'x', createdById: 'u9' }],
    ])('rejects the activity %j with 400', async (body) => {
      await http().post('/sales-crm/clients/c1/activities').send(body).expect(400);
      expect(children.addActivity).not.toHaveBeenCalled();
    });

    it('adds a note and rejects an empty body, an unknown visibility and extra fields', async () => {
      await http().post('/sales-crm/clients/c1/notes').send({ body: ' Note ', visibility: 'OWNER' }).expect(201);
      expect(children.addNote).toHaveBeenCalledWith('c1', expect.objectContaining({ body: 'Note', visibility: 'OWNER' }), expect.anything());
      for (const bad of [{ body: '' }, { body: 'x', visibility: 'PUBLIC' }, { body: 'x', isPinned: true }]) {
        await http().post('/sales-crm/clients/c1/notes').send(bad).expect(400);
      }
      expect(children.addNote).toHaveBeenCalledTimes(1);
    });

    it('adds a follow-up with a zoned due time and rejects a missing offset or extra fields', async () => {
      await http().post('/sales-crm/clients/c1/followups').set('x-idempotency-key', 'key-87654321').send({ type: 'Call', nextAction: 'Ring', dueAt: future }).expect(201);
      expect(children.addFollowup).toHaveBeenCalledWith('c1', expect.objectContaining({ type: 'Call', nextAction: 'Ring', dueAt: future }), expect.anything(), 'key-87654321');
      for (const bad of [{ type: 'Call', nextAction: 'Ring', dueAt: '2099-01-01T10:00:00' }, { type: 'Call', nextAction: 'Ring' }, { type: 'Call', nextAction: 'Ring', dueAt: future, status: 'Completed' }]) {
        await http().post('/sales-crm/clients/c1/followups').send(bad).expect(400);
      }
      expect(children.addFollowup).toHaveBeenCalledTimes(1);
    });

    it('completes a follow-up only with a completion note, and has no edit, delete or cancel route', async () => {
      await http().post('/sales-crm/clients/c1/followups/f1/complete').send({ completionNote: ' done ' }).expect(201);
      expect(children.completeFollowup).toHaveBeenCalledWith('c1', 'f1', expect.objectContaining({ completionNote: 'done' }), expect.anything());
      await http().post('/sales-crm/clients/c1/followups/f1/complete').send({}).expect(400);
      await http().patch('/sales-crm/clients/c1/followups/f1').send({ nextAction: 'x' }).expect(404);
      await http().delete('/sales-crm/clients/c1/followups/f1').expect(404);
      await http().post('/sales-crm/clients/c1/followups/f1/cancel').expect(404);
    });
  });

  it('has no delete, archive or owner route', async () => {
    await http().delete('/sales-crm/clients/c1').expect(404);
    await http().post('/sales-crm/clients/c1/archive').expect(404);
    await http().patch('/sales-crm/clients/c1/owner').send({ ownerId: 'u2' }).expect(404);
  });
});
