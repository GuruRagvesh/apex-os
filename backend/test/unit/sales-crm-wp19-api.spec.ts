import 'reflect-metadata';
import { CanActivate, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { SALES_CRM_REQUIREMENTS, SalesCrmAccessGuard } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { CommunicationsController } from '../../src/modules/business/sales-crm/communications/communications.controller';
import { CommunicationStatusController } from '../../src/modules/business/sales-crm/communications/communication-status.controller';
import { CommunicationsService } from '../../src/modules/business/sales-crm/communications/communications.service';

const allow: CanActivate = { canActivate: () => true };
const ok = { record: { id: 'act1' }, status: 'logged_not_sent', label: 'Logged only — not sent', followup: null, idempotentReplay: false };

/**
 * WP-19 API contract: the real controllers, the production validation pipe options, a mocked service. Proves the DTO
 * shape (unknown fields rejected, including any sender or address field), status codes, header pass-through, route
 * order and the typed Sales CRM action on every route.
 */
describe('WP-19 communications API contract', () => {
  let app: INestApplication;
  const service = {
    status: jest.fn(() => ({ mode: 'LOG_ONLY' })),
    context: jest.fn(async () => ({ mode: 'LOG_ONLY' })),
    dispatch: jest.fn(async () => ok),
    history: jest.fn(async () => ({ items: [], nextCursor: null })),
    detail: jest.fn(async () => ({ record: { id: 'act1' } })),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [CommunicationsController, CommunicationStatusController],
      providers: [{ provide: CommunicationsService, useValue: service }],
    }).overrideGuard(JwtAuthGuard).useValue(allow).overrideGuard(SalesCrmAccessGuard).useValue(allow).compile();
    app = moduleRef.createNestApplication();
    app.use((req: any, _res: any, next: () => void) => { req.user = { id: 'u1', role: { name: 'EMPLOYEE' } }; next(); });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => jest.clearAllMocks());
  const http = () => request(app.getHttpServer());
  const body = { channel: 'email', destinationRef: 'lead.email', subject: 'Hello', body: 'Text', confirm: true };

  it('dispatch: 201 for a new record, 200 for an exact replay; the header reaches the service; actor from the session', async () => {
    await http().post('/sales-crm/leads/l1/communications').set('X-Idempotency-Key', 'key-00000001').send(body).expect(201);
    expect(service.dispatch).toHaveBeenCalledWith('l1', expect.objectContaining({ channel: 'email', confirm: true }), expect.objectContaining({ id: 'u1' }), 'key-00000001');
    service.dispatch.mockResolvedValueOnce({ ...ok, idempotentReplay: true });
    await http().post('/sales-crm/leads/l1/communications').set('X-Idempotency-Key', 'key-00000001').send(body).expect(200);
  });

  it.each([
    ['an actor field', { actorId: 'u9' }],
    ['a sender field', { senderEmail: 'x@y.test' }],
    ['a raw address', { to: 'x@y.test' }],
    ['a template id (slice 2)', { templateId: 't1' }],
    ['a status claim', { status: 'sent' }],
    ['a provider field', { provider: 'resend' }],
  ])('dispatch rejects %s (forbidNonWhitelisted)', async (_label, extra) => {
    await http().post('/sales-crm/leads/l1/communications').set('X-Idempotency-Key', 'key-00000001').send({ ...body, ...extra }).expect(400);
    expect(service.dispatch).not.toHaveBeenCalled();
  });

  it.each([
    ['unknown channel', { channel: 'sms' }],
    ['free-text destination', { destinationRef: 'someone@else.test' }],
    ['empty body', { body: '' }],
    ['body over 5000', { body: 'x'.repeat(5001) }],
    ['subject over 250', { subject: 'x'.repeat(251) }],
    ['confirm missing', { confirm: undefined }],
    ['confirm as string', { confirm: 'true' }],
    ['recipients with an address', { channel: 'teams', destinationRef: undefined, recipients: [{ type: 'email', id: 'x@y.test' }] }],
    ['26 recipients', { channel: 'teams', destinationRef: undefined, recipients: Array.from({ length: 26 }, (_, i) => ({ type: 'user', id: `u${i}` })) }],
    ['follow-up without offset', { followup: { dueAt: '2027-01-01T10:00:00', nextAction: 'x' } }],
    ['follow-up without action', { followup: { dueAt: '2027-01-01T10:00:00Z' } }],
  ])('dispatch DTO rejects %s', async (_label, patch) => {
    await http().post('/sales-crm/leads/l1/communications').set('X-Idempotency-Key', 'key-00000001').send({ ...body, ...patch }).expect(400);
    expect(service.dispatch).not.toHaveBeenCalled();
  });

  it('context, history (with paging) and detail route to their handlers; context is not captured by :activityId', async () => {
    await http().get('/sales-crm/leads/l1/communications/context?channel=whatsapp').expect(200);
    expect(service.context).toHaveBeenCalledWith('l1', expect.anything(), 'whatsapp');
    expect(service.detail).not.toHaveBeenCalled();
    await http().get('/sales-crm/leads/l1/communications?limit=10&channel=teams').expect(200);
    expect(service.history).toHaveBeenCalledWith('l1', expect.anything(), expect.objectContaining({ limit: 10, channel: 'teams' }));
    await http().get('/sales-crm/leads/l1/communications?limit=51').expect(400);
    await http().get('/sales-crm/leads/l1/communications/act9').expect(200);
    expect(service.detail).toHaveBeenCalledWith('l1', 'act9', expect.anything());
    await http().get('/sales-crm/communications/status').expect(200);
  });

  it('declares workspace access plus the planned action on every route (authorization metadata)', () => {
    const actionsOf = (klass: any, method: string) => {
      const reqs = [...(Reflect.getMetadata(SALES_CRM_REQUIREMENTS, klass) ?? []), ...(Reflect.getMetadata(SALES_CRM_REQUIREMENTS, klass.prototype[method]) ?? [])];
      return { workspace: reqs.some((r: any) => r.workspace), actions: reqs.flatMap((r: any) => r.actions ?? []) };
    };
    expect(actionsOf(CommunicationsController, 'context')).toEqual({ workspace: true, actions: ['leads.activity.create'] });
    expect(actionsOf(CommunicationsController, 'dispatch')).toEqual({ workspace: true, actions: ['leads.activity.create'] });
    expect(actionsOf(CommunicationsController, 'history')).toEqual({ workspace: true, actions: ['leads.view'] });
    expect(actionsOf(CommunicationsController, 'detail')).toEqual({ workspace: true, actions: ['leads.view'] });
    // D-19.13: integration status only with crm.settings.manage.
    expect(actionsOf(CommunicationStatusController, 'status')).toEqual({ workspace: true, actions: ['crm.settings.manage'] });
  });
});
