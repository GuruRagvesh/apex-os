import 'reflect-metadata';
import { CanActivate, ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { SALES_CRM_REQUIREMENTS, SalesCrmAccessGuard } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { RequirementsController } from '../../src/modules/business/sales-crm/requirements/requirements.controller';
import { RequirementsService } from '../../src/modules/business/sales-crm/requirements/requirements.service';
import { SourcingOwnerEligibilityService } from '../../src/modules/business/sales-crm/requirements/sourcing-owner-eligibility.service';
import { SourcingController } from '../../src/modules/business/sales-crm/sourcing/sourcing.controller';
import { SourcingService } from '../../src/modules/business/sales-crm/sourcing/sourcing.service';

class AllowGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest().user = { id: 'u1', role: { name: 'EMPLOYEE' } };
    return true;
  }
}

describe('WP-12 sourcing API: wiring, validation and the action each route needs', () => {
  let app: INestApplication;
  const sourcing = {
    queue: jest.fn(async () => ({ items: [], total: 0 })), matches: jest.fn(async () => []), recalculate: jest.fn(async () => []),
    select: jest.fn(async () => ({ id: 'm1' })), bulkSelect: jest.fn(async () => ({ count: 1, skipped: 0 })), review: jest.fn(async (..._a: any[]) => ({ id: "m1" })),
    transfer: jest.fn(async (..._a: any[]) => ({ id: 'r1' })), registerDocumentLink: jest.fn(async (..._a: any[]) => ({ id: 'd1' })), deleteDocument: jest.fn(async (..._a: any[]) => ({ id: 'd1', removed: true })),
  };
  const requirements = { detail: jest.fn(async () => ({ id: 'r1' })) };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      // The same order as the module: sourcing owns the literal `sourcing` segment before `:id`.
      controllers: [SourcingController, RequirementsController],
      providers: [{ provide: SourcingService, useValue: sourcing }, { provide: RequirementsService, useValue: requirements }, { provide: SourcingOwnerEligibilityService, useValue: { listEligible: jest.fn(async () => []) } }],
    }).overrideGuard(JwtAuthGuard).useClass(AllowGuard).overrideGuard(SalesCrmAccessGuard).useClass(AllowGuard).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => jest.clearAllMocks());
  const http = () => request(app.getHttpServer());

  it('every sourcing route requires exactly sourcing.work', () => {
    for (const method of ['queue', 'matches', 'recalculate', 'select', 'bulkSelect', 'review', 'transfer', 'registerDocumentLink', 'deleteDocument']) {
      const entries = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, (SourcingController.prototype as any)[method]) ?? [];
      expect({ method, actions: entries.flatMap((e: any) => e.actions ?? []) }).toEqual({ method, actions: ['sourcing.work'] });
    }
  });

  it('GET /requirements/sourcing is the queue, not a requirement called "sourcing"', async () => {
    await http().get('/sales-crm/requirements/sourcing?view=legacy&pageSize=10').expect(200);
    expect(sourcing.queue).toHaveBeenCalledWith(expect.objectContaining({ view: 'legacy', pageSize: 10 }), expect.anything());
    expect(requirements.detail).not.toHaveBeenCalled();
  });

  it.each(['view=everything', 'pageSize=101', 'page=0', 'unknown=1'])('rejects the queue query %s with 400', async (query) => {
    await http().get(`/sales-crm/requirements/sourcing?${query}`).expect(400);
    expect(sourcing.queue).not.toHaveBeenCalled();
  });

  it('matches and recalculate go to the sourcing service', async () => {
    await http().get('/sales-crm/requirements/r1/trainer-matches').expect(200);
    await http().post('/sales-crm/requirements/r1/trainer-matches/recalculate').expect(201);
    expect(sourcing.matches).toHaveBeenCalledWith('r1', expect.anything());
    expect(sourcing.recalculate).toHaveBeenCalledWith('r1', expect.anything());
  });

  it('select: a trainer id and an optional non-negative rate; nothing else', async () => {
    await http().post('/sales-crm/requirements/r1/trainers').send({ trainerId: 't1', proposedRate: 9000 }).expect(201);
    for (const bad of [{}, { trainerId: 'bad id' }, { trainerId: 't1', proposedRate: -1 }, { trainerId: 't1', status: 'APPROVED' }]) {
      await http().post('/sales-crm/requirements/r1/trainers').send(bad).expect(400);
    }
    expect(sourcing.select).toHaveBeenCalledTimes(1);
  });

  it('bulk select: 1 to 50 distinct ids', async () => {
    await http().post('/sales-crm/requirements/r1/trainers/bulk').send({ trainerIds: ['a', 'b'] }).expect(201);
    for (const bad of [{ trainerIds: [] }, { trainerIds: ['a', 'a'] }, { trainerIds: Array.from({ length: 51 }, (_v, i) => `t${i}`) }, {}]) {
      await http().post('/sales-crm/requirements/r1/trainers/bulk').send(bad).expect(400);
    }
    expect(sourcing.bulkSelect).toHaveBeenCalledTimes(1);
  });

  it('transfer: routed to the sourcing service with the key and the actor (not read as a requirement id); the key is required and 8-100 safe characters', async () => {
    await http().post('/sales-crm/requirements/r1/transfer').send({ transferIdempotencyKey: 'transfer-12345678' }).expect(201);
    expect(sourcing.transfer).toHaveBeenCalledWith('r1', { transferIdempotencyKey: 'transfer-12345678' }, expect.objectContaining({ id: 'u1' }));
    for (const bad of [{}, { transferIdempotencyKey: 'short' }, { transferIdempotencyKey: 'x'.repeat(101) }, { transferIdempotencyKey: 'has space 12345' }, { transferIdempotencyKey: 'transfer-12345678', status: 'Completed' }]) {
      await http().post('/sales-crm/requirements/r1/transfer').send(bad).expect(400);
    }
    expect(sourcing.transfer).toHaveBeenCalledTimes(1);
  });

  it('document links: a category, a name and an http(s) link; delete goes to the sourcing service', async () => {
    await http().post('/sales-crm/requirements/r1/document-links').send({ category: 'CLIENT_PO', fileName: 'po-1', url: 'https://files.test/po-1' }).expect(201);
    for (const bad of [{}, { category: 'NOPE', fileName: 'x', url: 'https://files.test/x' }, { category: 'OTHER', fileName: '', url: 'https://files.test/x' }, { category: 'OTHER', fileName: 'x', url: 'ftp://files.test/x' }, { category: 'OTHER', fileName: 'x', url: 'not a link' }, { category: 'OTHER', fileName: 'x', url: 'https://files.test/x', fileId: 'f1' }]) {
      await http().post('/sales-crm/requirements/r1/document-links').send(bad).expect(400);
    }
    expect(sourcing.registerDocumentLink).toHaveBeenCalledTimes(1);
    await http().delete('/sales-crm/requirements/r1/documents/d1').expect(200);
    expect(sourcing.deleteDocument).toHaveBeenCalledWith('r1', 'd1', expect.anything());
  });

  it('review: status, optional rates and reason; approving also names the approval the reviewer saw (null is allowed)', async () => {
    await http().patch('/sales-crm/requirements/r1/trainers/m1').send({ status: 'APPROVED', approvedRate: 8000, expectedApprovedMappingId: null }).expect(200);
    await http().patch('/sales-crm/requirements/r1/trainers/m1').send({ status: 'REJECTED', rejectionReason: 'Not available' }).expect(200);
    await http().patch('/sales-crm/requirements/r1/trainers/m1').send({ status: 'APPROVED', expectedApprovedMappingId: 'm0' }).expect(200);
    for (const bad of [{ status: 'SELECTED' }, { status: 'APPROVED', approvedRate: -1 }, { status: 'APPROVED', expectedApprovedMappingId: 'bad id' }, { status: 'REJECTED', trainerId: 'x' }]) {
      await http().patch('/sales-crm/requirements/r1/trainers/m1').send(bad).expect(400);
    }
    expect(sourcing.review).toHaveBeenCalledTimes(3);
    expect(sourcing.review.mock.calls[0][2]).toMatchObject({ expectedApprovedMappingId: null });
  });
});
