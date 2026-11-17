import 'reflect-metadata';
import { CanActivate, ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { SALES_CRM_REQUIREMENTS, SalesCrmAccessGuard } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { TemplatesController } from '../../src/modules/business/sales-crm/templates/templates.controller';
import { TemplatesService } from '../../src/modules/business/sales-crm/templates/templates.service';

class AllowGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest().user = { id: 'u1', role: { name: 'EMPLOYEE' } };
    return true;
  }
}

describe('WP-18 templates API: validation and wiring (the access guard has its own spec)', () => {
  let app: INestApplication;
  const templates = {
    catalog: jest.fn(() => ({ channels: [] })),
    list: jest.fn(async () => ({ items: [], total: 0 })),
    get: jest.fn(async () => ({ id: 't1' })),
    create: jest.fn(async () => ({ id: 't1' })),
    update: jest.fn(async () => ({ id: 't1' })),
    setStatus: jest.fn(async () => ({ id: 't1' })),
    versions: jest.fn(async () => ({ items: [], nextCursor: null })),
    preview: jest.fn(async () => ({ subject: '', body: '' })),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [TemplatesController], providers: [{ provide: TemplatesService, useValue: templates }] })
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
  const base = '/sales-crm/settings/templates';
  const valid = { name: ' Intro ', channel: 'email', category: 'intro', subject: 'Hello', body: 'Dear {{contact_person}}' };

  it('every route requires workspace access and crm.settings.manage at class level, with no per-route exceptions', () => {
    const classRequirements = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, TemplatesController);
    expect(classRequirements).toHaveLength(2);
    expect(classRequirements).toEqual(expect.arrayContaining([{ workspace: true }, { workspace: true, actions: ['crm.settings.manage'] }]));
    const methods = Object.getOwnPropertyNames(TemplatesController.prototype).filter((name) => name !== 'constructor');
    expect(methods.sort()).toEqual(['catalog', 'create', 'detail', 'list', 'preview', 'setStatus', 'update', 'versions']);
    for (const method of methods) expect(Reflect.getMetadata(SALES_CRM_REQUIREMENTS, (TemplatesController.prototype as any)[method])).toBeUndefined();
  });

  it('has no delete route', async () => {
    await http().delete(`${base}/t1`).expect(404);
  });

  it('catalog and preview are routed before :id', async () => {
    await http().get(`${base}/catalog`).expect(200);
    await http().post(`${base}/preview`).send({ channel: 'email', body: 'x' }).expect(200);
    expect(templates.get).not.toHaveBeenCalled();
  });

  describe('list', () => {
    it('applies defaults and passes filters', async () => {
      await http().get(base).expect(200);
      expect(templates.list).toHaveBeenCalledWith(expect.objectContaining({ page: 1, pageSize: 25 }));
      await http().get(`${base}?channel=whatsapp&category=quick_follow_up&status=active&search=%20ping%20&page=2&pageSize=50`).expect(200);
      expect(templates.list).toHaveBeenLastCalledWith(expect.objectContaining({ channel: 'whatsapp', category: 'quick_follow_up', status: 'active', search: 'ping', page: 2, pageSize: 50 }));
    });

    it.each(['channel=call', 'channel=sms', 'category=nope', 'status=draft', 'pageSize=51', 'page=0', `search=${'x'.repeat(101)}`, 'unknown=1'])('rejects %s', async (query) => {
      await http().get(`${base}?${query}`).expect(400);
      expect(templates.list).not.toHaveBeenCalled();
    });
  });

  describe('create', () => {
    it('trims the name and passes the idempotency key', async () => {
      await http().post(base).set('X-Idempotency-Key', 'tpl-create-0001').send(valid).expect(201);
      expect(templates.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Intro', channel: 'email', category: 'intro' }), 'u1', 'tpl-create-0001');
    });

    it.each([
      ['no name', { ...valid, name: undefined }],
      ['a blank name', { ...valid, name: '  ' }],
      ['a name over 120', { ...valid, name: 'x'.repeat(121) }],
      ['a dropped channel', { ...valid, channel: 'location' }],
      ['an unknown category', { ...valid, category: 'spam' }],
      ['no body', { ...valid, body: undefined }],
      ['a numeric body', { ...valid, body: 5 }],
      ['a status (new templates are always inactive)', { ...valid, status: 'active' }],
      ['role access (not ported)', { ...valid, roleAccess: ['ADMIN'] }],
      ['an id', { ...valid, id: 'mine' }],
    ])('rejects %s', async (_name, body) => {
      await http().post(base).send(body).expect(400);
      expect(templates.create).not.toHaveBeenCalled();
    });

    it('rejects a malformed idempotency key', async () => {
      await http().post(base).set('X-Idempotency-Key', 'short').send(valid).expect(400);
      expect(templates.create).not.toHaveBeenCalled();
    });
  });

  describe('update, status, detail and versions', () => {
    it('update needs expectedRevision', async () => {
      await http().put(`${base}/t1`).send({ ...valid, expectedRevision: 3 }).expect(200);
      expect(templates.update).toHaveBeenCalledWith('t1', expect.objectContaining({ expectedRevision: 3 }), 'u1');
      for (const body of [valid, { ...valid, expectedRevision: 0 }, { ...valid, expectedRevision: '3' }]) await http().put(`${base}/t1`).send(body).expect(400);
      expect(templates.update).toHaveBeenCalledTimes(1);
    });

    it('status takes active or inactive with expectedRevision and returns 200', async () => {
      await http().post(`${base}/t1/status`).send({ status: 'active', expectedRevision: 1, reason: 'Launch' }).expect(200);
      expect(templates.setStatus).toHaveBeenCalledWith('t1', expect.objectContaining({ status: 'active', expectedRevision: 1, reason: 'Launch' }), 'u1');
      await http().post(`${base}/t1/status`).send({ status: 'deleted', expectedRevision: 1 }).expect(400);
      await http().post(`${base}/t1/status`).send({ status: 'inactive' }).expect(400);
    });

    it('ids are validated', async () => {
      await http().get(`${base}/bad%20id`).expect(400);
      await http().get(`${base}/${'x'.repeat(65)}`).expect(400);
      expect(templates.get).not.toHaveBeenCalled();
    });

    it('versions page with cursor and a limit up to 50', async () => {
      await http().get(`${base}/t1/versions?cursor=4&limit=10`).expect(200);
      expect(templates.versions).toHaveBeenCalledWith('t1', expect.objectContaining({ cursor: 4, limit: 10 }));
      await http().get(`${base}/t1/versions?limit=51`).expect(400);
    });
  });

  describe('preview', () => {
    it('takes a template id or a draft, never a record id', async () => {
      await http().post(`${base}/preview`).send({ templateId: 't1' }).expect(200);
      await http().post(`${base}/preview`).send({ channel: 'teams', subject: 'x', body: 'y' }).expect(200);
      for (const body of [{ leadId: 'l1', templateId: 't1' }, { recordId: 'r1' }, { channel: 'sms', body: 'x' }, { templateId: 'bad id' }]) await http().post(`${base}/preview`).send(body).expect(400);
      expect(templates.preview).toHaveBeenCalledTimes(2);
    });
  });
});
