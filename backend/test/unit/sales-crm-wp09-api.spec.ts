import 'reflect-metadata';
import { CanActivate, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { LeadsController } from '../../src/modules/business/sales-crm/leads.controller';
import { LeadsService } from '../../src/modules/business/sales-crm/leads.service';
import { SalesCrmAccessGuard, SALES_CRM_REQUIREMENTS } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { LeadStageService } from '../../src/modules/business/sales-crm/leads/lead-stage.service';
import { LeadActivityService } from '../../src/modules/business/sales-crm/leads/lead-activity.service';
import { LeadCallLogService } from '../../src/modules/business/sales-crm/leads/lead-call-log.service';
import { LeadNotesService } from '../../src/modules/business/sales-crm/leads/lead-notes.service';
import { LeadColumnsService } from '../../src/modules/business/sales-crm/leads/lead-columns.service';

const allow: CanActivate = { canActivate: () => true };

/**
 * API contract: boots the real LeadsController with the production validation
 * pipe options and checks what a client can rely on (paging switch, legacy
 * bodies, unknown-field rejection, route order, typed actions).
 */
describe('WP-09 API contract', () => {
  let app: INestApplication;
  const leads = {
    findAll: jest.fn(async () => []), findOne: jest.fn(async () => ({ id: 'l1' })), create: jest.fn(async () => ({ id: 'n1' })), update: jest.fn(async () => ({})),
    remove: jest.fn(async () => ({ success: true })), checkIdentity: jest.fn(async () => ({ duplicate: false })), bulkUpdate: jest.fn(async () => ({})),
    reassignOwner: jest.fn(async () => ({})), addFollowup: jest.fn(async () => ({})), addRequirement: jest.fn(async () => ({})), addDeal: jest.fn(async () => ({})),
  };
  const stage = { changeStage: jest.fn(async () => ({ id: 'l1' })) };
  const activities = { list: jest.fn(async () => []), add: jest.fn(async () => ({})), update: jest.fn(async () => ({})), remove: jest.fn(async () => undefined) };
  const callLogs = { add: jest.fn(async () => ({})) };
  const notes = { add: jest.fn(async () => ({})) };
  const columns = { get: jest.fn(async () => ({ columns: [] })), update: jest.fn(async () => ({ columns: [] })) };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [LeadsController],
      providers: [
        { provide: LeadsService, useValue: leads }, { provide: LeadStageService, useValue: stage }, { provide: LeadActivityService, useValue: activities },
        { provide: LeadCallLogService, useValue: callLogs }, { provide: LeadNotesService, useValue: notes }, { provide: LeadColumnsService, useValue: columns },
      ],
    }).overrideGuard(JwtAuthGuard).useValue(allow).overrideGuard(SalesCrmAccessGuard).useValue(allow).compile();
    app = moduleRef.createNestApplication();
    app.use((req: any, _res: any, next: () => void) => { req.user = { id: 'u1', role: { name: 'ADMIN' } }; next(); });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => jest.clearAllMocks());
  const http = () => request(app.getHttpServer());

  describe('list', () => {
    it('passes no paging parameters through when none are sent (legacy array)', async () => {
      await http().get('/sales-crm/leads').expect(200);
      const query = (leads.findAll.mock.calls[0] as any[])[0];
      expect(query.page).toBeUndefined();
      expect(query.pageSize).toBeUndefined();
    });
    it('converts page and pageSize to numbers and forwards the filters', async () => {
      await http().get('/sales-crm/leads?page=2&pageSize=10&leadStage=Cold&search=acme&overdueOnly=true').expect(200);
      expect((leads.findAll.mock.calls[0] as any[])[0]).toMatchObject({ page: 2, pageSize: 10, leadStage: 'Cold', search: 'acme', overdueOnly: true });
    });
    it('answers 400 for out-of-range paging, an unknown sort column, or an unknown query parameter', async () => {
      await http().get('/sales-crm/leads?pageSize=500').expect(400);
      await http().get('/sales-crm/leads?sortBy=password').expect(400);
      await http().get('/sales-crm/leads?surprise=1').expect(400);
      expect(leads.findAll).not.toHaveBeenCalled();
    });
  });

  describe('bodies', () => {
    it('accepts the body the existing client sends for create and update', async () => {
      await http().post('/sales-crm/leads').send({ company: 'Acme', poc: 'A', email: 'a@b.test', phone: '+919000000001', alternatePhone: '', designation: '', linkedin: '', website: '', leadStage: 'Created', leadSource: '', priority: 'Medium', headquarters: '', age: 30 }).expect(201);
      await http().put('/sales-crm/leads/l1').send({ company: 'Acme', poc: 'A', designation: 'CTO', phone: '+919000000001', email: 'a@b.test', location: 'Pune', score: 55 }).expect(200);
      await http().patch('/sales-crm/leads/l1').send({ alternatePhone: '', linkedin: '', website: '', leadSource: 'Referral', companySize: '50', industry: 'IT', priority: 'High', serviceInterest: 'AWS', initialNotes: '' }).expect(200);
      expect(leads.create).toHaveBeenCalledTimes(1);
      expect(leads.update).toHaveBeenCalledTimes(2);
    });
    it('rejects unknown fields and bad vocabularies on create, update and stage change', async () => {
      await http().post('/sales-crm/leads').send({ company: 'A', hacked: true }).expect(400);
      await http().put('/sales-crm/leads/l1').send({ ownerId: 'u2' }).expect(400);
      await http().post('/sales-crm/leads/l1/stage-change').send({ stage: 'Prospect', comment: 'x' }).expect(400);
      await http().post('/sales-crm/leads/l1/stage-change').send({ stage: 'Cold', comment: 'x', followupDueAt: '2030-01-01T10:00:00' }).expect(400);
      expect(leads.create).not.toHaveBeenCalled();
      expect(stage.changeStage).not.toHaveBeenCalled();
    });
    it('accepts the legacy activity body and the new source bodies', async () => {
      await http().post('/sales-crm/leads/l1/activities').send({ activityType: 'Call', comment: 'c', stage: 'Cold', occurredAt: '2026-11-05T10:30', followupDate: '2026-11-06', followupTime: '10:30', followupNote: 'n' }).expect(201);
      await http().post('/sales-crm/leads/l1/call-logs').set('x-idempotency-key', 'k1').send({ phoneUsed: '+919000000001', callOutcome: 'Connected', durationMinutes: 5, notes: 'ok' }).expect(201);
      expect((callLogs.add.mock.calls[0] as any[])[3]).toBe('k1');
      await http().post('/sales-crm/leads/l1/notes').send({ body: 'hello' }).expect(201);
      await http().put('/sales-crm/leads/columns').send({ columns: [{ id: 'company' }] }).expect(200);
      await http().post('/sales-crm/leads/identity-check').send({ phone: '+919000000001' }).expect(201);
    });
    it('keeps the existing routes\' free-form bodies (follow-up, requirement, deal, owner, bulk) untouched', async () => {
      await http().post('/sales-crm/leads/l1/followups').send({ followupDate: '2026-11-05', type: 'Call', anything: 1 }).expect(201);
      await http().post('/sales-crm/leads/l1/requirements').send({ title: 't', whatever: true }).expect(201);
      await http().post('/sales-crm/leads/l1/deals').send({ stage: 'Won', value: 5 }).expect(201);
      await http().patch('/sales-crm/leads/l1/owner').send({ ownerId: 'u2' }).expect(200);
      await http().patch('/sales-crm/leads/bulk').send({ leadIds: ['a'], ownerId: 'u2' }).expect(200);
    });
  });

  describe('routing', () => {
    it('serves the static segments before ":id" (columns, identity-check, bulk)', async () => {
      await http().get('/sales-crm/leads/columns').expect(200);
      expect(columns.get).toHaveBeenCalled();
      expect(leads.findOne).not.toHaveBeenCalled();
      await http().patch('/sales-crm/leads/bulk').send({ leadIds: ['a'], leadStage: 'Cold' }).expect(200);
      expect(leads.bulkUpdate).toHaveBeenCalled();
      expect(leads.update).not.toHaveBeenCalled();
    });
    it('routes the delete of an activity and a lead to different handlers', async () => {
      await http().delete('/sales-crm/leads/l1/activities/a1').expect(200);
      expect(activities.remove).toHaveBeenCalledWith('l1', 'a1', expect.objectContaining({ id: 'u1' }));
      await http().delete('/sales-crm/leads/l1').expect(200);
      expect(leads.remove).toHaveBeenCalled();
    });
  });

  it('declares a typed Sales CRM action on every route, with the planned action per operation', () => {
    const proto = LeadsController.prototype as any;
    const actionOf = (method: string) => (Reflect.getMetadata(SALES_CRM_REQUIREMENTS, proto[method]) ?? []).flatMap((r: any) => r.actions ?? []);
    const expected: Record<string, string[]> = {
      findAll: ['leads.view'], getColumns: ['leads.view'], updateColumns: ['leads.view'], checkIdentity: ['leads.create'], bulkUpdate: ['leads.bulk'],
      findOne: ['leads.view'], create: ['leads.create'], update: ['leads.update'], patch: ['leads.update'], remove: ['leads.delete'],
      changeStage: ['leads.update'], reassignOwner: ['leads.reassign'], activities: ['leads.view'], addActivity: ['leads.activity.create'],
      addCallLog: ['leads.activity.create'], updateActivity: ['leads.sensitive.edit'], deleteActivity: ['leads.sensitive.edit'], addNote: ['leads.activity.create'],
      addFollowup: ['followups.manage'], addRequirement: ['requirements.manage'], addDeal: ['deals.work'],
    };
    const methods = Object.getOwnPropertyNames(proto).filter((m) => m !== 'constructor');
    expect(methods.sort()).toEqual(Object.keys(expected).sort());
    for (const [method, actions] of Object.entries(expected)) expect([method, actionOf(method)]).toEqual([method, actions]);
  });
});
