import 'reflect-metadata';
import { CanActivate, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { SalesCrmAccessGuard, SALES_CRM_REQUIREMENTS } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { FollowupsController } from '../../src/modules/business/sales-crm/followups/followups.controller';
import { FollowupsService } from '../../src/modules/business/sales-crm/followups/followups.service';
import { OwnershipTransferController } from '../../src/modules/business/sales-crm/ownership/ownership-transfer.controller';
import { OwnershipTransferService } from '../../src/modules/business/sales-crm/ownership/ownership-transfer.service';

const allow: CanActivate = { canActivate: () => true };

/**
 * API contract: boots the real WP-11 controllers with the production validation
 * pipe options and checks what a client can rely on.
 */
describe('WP-11 API contract', () => {
  let app: INestApplication;
  const followups = {
    list: jest.fn(async () => []), create: jest.fn(async () => ({ id: 'f1' })), update: jest.fn(async () => ({ id: 'f1' })),
    remove: jest.fn(async () => ({ success: true })), complete: jest.fn(async () => ({ id: 'a1' })), updateById: jest.fn(async () => ({ id: 'f1' })),
  };
  const ownership = {
    create: jest.fn(async () => ({ id: 'r1' })), list: jest.fn(async () => []), approve: jest.fn(async () => ({ id: 'r1' })), reject: jest.fn(async () => ({ id: 'r1' })),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [FollowupsController, OwnershipTransferController],
      providers: [{ provide: FollowupsService, useValue: followups }, { provide: OwnershipTransferService, useValue: ownership }],
    }).overrideGuard(JwtAuthGuard).useValue(allow).overrideGuard(SalesCrmAccessGuard).useValue(allow).compile();
    app = moduleRef.createNestApplication();
    app.use((req: any, _res: any, next: () => void) => { req.user = { id: 'u1', role: { name: 'ADMIN' } }; next(); });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => jest.clearAllMocks());
  const http = () => request(app.getHttpServer());

  describe('follow-ups', () => {
    it('keeps accepting the legacy create body and answers 201', async () => {
      await http().post('/sales-crm/leads/l1/followups').send({ type: 'Call', note: 'ring', followupDate: '2026-11-05', followupTime: '10:30' }).expect(201);
      await http().post('/sales-crm/leads/l1/followups').send({ followupDate: '2026-11-05', followupTime: '', type: 'Call', note: '' }).expect(201);
      expect(followups.create).toHaveBeenCalledTimes(2);
      expect((followups.create.mock.calls[0] as any[])[0]).toBe('l1');
    });
    it('accepts the source body and rejects unknown fields and malformed values with 400 before the service is reached', async () => {
      await http().post('/sales-crm/leads/l1/followups').send({ type: 'Meeting', nextAction: 'Demo', dueAt: '2026-11-05T05:00:00Z' }).expect(201);
      await http().post('/sales-crm/leads/l1/followups').send({ followupDate: '2026-11-05', ownerId: 'x' }).expect(400);
      await http().post('/sales-crm/leads/l1/followups').send({ dueAt: '2026-11-05T05:00:00' }).expect(400);
      expect(followups.create).toHaveBeenCalledTimes(1);
    });
    it('lists, edits, completes and deletes with the documented verbs and statuses', async () => {
      await http().get('/sales-crm/leads/l1/followups').expect(200);
      await http().patch('/sales-crm/leads/l1/followups/f1').send({ nextAction: 'Send deck' }).expect(200);
      await http().post('/sales-crm/leads/l1/followups/f1/complete').send({ completionNote: 'Done' }).expect(201);
      await http().delete('/sales-crm/leads/l1/followups/f1').expect(200);
      await http().patch('/sales-crm/followups/f1').send({ status: 'Pending', dueAt: '2026-11-05T05:00:00Z' }).expect(200);
      expect(followups.update).toHaveBeenCalledWith('l1', 'f1', { nextAction: 'Send deck' }, expect.objectContaining({ id: 'u1' }));
      expect(followups.complete).toHaveBeenCalledWith('l1', 'f1', { completionNote: 'Done' }, expect.objectContaining({ id: 'u1' }));
      expect(followups.remove).toHaveBeenCalledWith('l1', 'f1', expect.objectContaining({ id: 'u1' }));
      expect(followups.updateById).toHaveBeenCalledWith('f1', expect.objectContaining({ status: 'Pending' }), expect.objectContaining({ id: 'u1' }));
    });
    it('rejects a completion without a note, a Cancelled status and an empty edit body field', async () => {
      await http().post('/sales-crm/leads/l1/followups/f1/complete').send({}).expect(400);
      await http().patch('/sales-crm/leads/l1/followups/f1').send({ status: 'Cancelled' }).expect(400);
      expect(followups.complete).not.toHaveBeenCalled();
      expect(followups.update).not.toHaveBeenCalled();
    });
  });

  describe('ownership', () => {
    it('creates a request for the lead in the path and never reads the owner or approver from the body', async () => {
      await http().post('/sales-crm/leads/l1/ownership-requests').send({ newOwnerId: 'u2', reason: 'Moving accounts' }).expect(201);
      expect(ownership.create).toHaveBeenCalledWith('l1', { newOwnerId: 'u2', reason: 'Moving accounts' }, expect.objectContaining({ id: 'u1' }));
      await http().post('/sales-crm/leads/l1/ownership-requests').send({ newOwnerId: 'u2', reason: 'x', fromOwnerId: 'u9' }).expect(400);
      await http().post('/sales-crm/leads/l1/ownership-requests').send({ reason: 'x' }).expect(400);
      expect(ownership.create).toHaveBeenCalledTimes(1);
    });
    it('lists with optional filters and rejects unknown query parameters', async () => {
      await http().get('/sales-crm/ownership-requests?status=PENDING&leadId=l1').expect(200);
      expect((ownership.list.mock.calls[0] as any[])[0]).toMatchObject({ status: 'PENDING', leadId: 'l1' });
      await http().get('/sales-crm/ownership-requests?status=CANCELLED').expect(400);
      await http().get('/sales-crm/ownership-requests?surprise=1').expect(400);
    });
    it('approves and rejects by request id with an optional comment and no other body fields', async () => {
      await http().post('/sales-crm/ownership-requests/r1/approve').send({ comment: 'ok' }).expect(201);
      await http().post('/sales-crm/ownership-requests/r1/reject').send({}).expect(201);
      await http().post('/sales-crm/ownership-requests/r1/approve').send({ decision: 'APPROVED' }).expect(400);
      expect(ownership.approve).toHaveBeenCalledWith('r1', { comment: 'ok' }, expect.objectContaining({ id: 'u1' }));
      expect(ownership.reject).toHaveBeenCalledTimes(1);
    });
    it('has no cancel route and no second direct owner-change route', async () => {
      await http().post('/sales-crm/ownership-requests/r1/cancel').send({}).expect(404);
      await http().post('/sales-crm/leads/l1/owner').send({ ownerId: 'u2' }).expect(404);
    });
  });

  it('declares the planned typed Sales CRM action on every WP-11 route', () => {
    const actionOf = (proto: any, method: string) => (Reflect.getMetadata(SALES_CRM_REQUIREMENTS, proto[method]) ?? []).flatMap((r: any) => r.actions ?? []);
    const followupExpected: Record<string, string[]> = {
      list: ['leads.view'], create: ['followups.manage'], update: ['leads.sensitive.edit'], remove: ['leads.sensitive.edit'], complete: ['followups.manage'], updateById: ['leads.sensitive.edit'],
    };
    const ownershipExpected: Record<string, string[]> = {
      create: ['leads.reassign'], list: ['leads.view'], approve: ['leads.owner.approve'], reject: ['leads.owner.approve'],
    };
    for (const [controller, expected] of [[FollowupsController, followupExpected], [OwnershipTransferController, ownershipExpected]] as const) {
      const proto = controller.prototype as any;
      const methods = Object.getOwnPropertyNames(proto).filter((m) => m !== 'constructor');
      expect(methods.sort()).toEqual(Object.keys(expected).sort());
      for (const [method, actions] of Object.entries(expected)) expect([method, actionOf(proto, method)]).toEqual([method, actions]);
    }
  });
});
