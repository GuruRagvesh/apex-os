import 'reflect-metadata';
import { CanActivate, ExecutionContext, INestApplication, NotFoundException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { SalesCrmAccessGuard } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { SALES_CRM_REQUIREMENTS } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { LeadsController } from '../../src/modules/business/sales-crm/leads.controller';
import { LeadsService } from '../../src/modules/business/sales-crm/leads.service';
import { LeadStageService } from '../../src/modules/business/sales-crm/leads/lead-stage.service';
import { LeadActivityService } from '../../src/modules/business/sales-crm/leads/lead-activity.service';
import { LeadCallLogService } from '../../src/modules/business/sales-crm/leads/lead-call-log.service';
import { LeadNotesService } from '../../src/modules/business/sales-crm/leads/lead-notes.service';
import { LeadColumnsService } from '../../src/modules/business/sales-crm/leads/lead-columns.service';

class AllowGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest().user = { id: 'u1', role: { name: 'EMPLOYEE' } };
    return true;
  }
}

/** The lead-requirement route is the canonical one: delegated to the creation service and validated by the approved DTO. */
describe('WP-12 canonical lead-requirement route: wiring', () => {
  let app: INestApplication;
  const leads = { addRequirement: jest.fn(async (..._a: any[]) => ({ id: 'r1' })) };
  const noop = {};

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [LeadsController],
      providers: [
        { provide: LeadsService, useValue: leads }, { provide: LeadStageService, useValue: noop }, { provide: LeadActivityService, useValue: noop }, { provide: LeadCallLogService, useValue: noop },
        { provide: LeadNotesService, useValue: noop }, { provide: LeadColumnsService, useValue: noop },
      ],
    }).overrideGuard(JwtAuthGuard).useClass(AllowGuard).overrideGuard(SalesCrmAccessGuard).useClass(AllowGuard).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => jest.clearAllMocks());
  const http = () => request(app.getHttpServer());

  describe('POST /leads/:id/requirements', () => {
    it('uses the class workspace guard and leaves the narrow collaboration decision to the lead policy', () => {
      const entries = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, (LeadsController.prototype as any).addRequirement) ?? [];
      expect(entries.flatMap((e: any) => e.actions ?? [])).toEqual([]);
    });

    it('accepts the old minimal body (including ownerId and a free status text that is a valid status)', async () => {
      await http().post('/sales-crm/leads/l1/requirements').send({ title: ' Java ', details: 'd', priority: 'High', status: 'New Requirement', timeline: 'Q1', ownerId: 'u9' }).expect(201);
      expect(leads.addRequirement).toHaveBeenCalledWith('l1', expect.objectContaining({ title: 'Java', priority: 'High', status: 'New Requirement', ownerId: 'u9' }), expect.objectContaining({ id: 'u1' }));
    });

    it('accepts the extended body and the creation key', async () => {
      await http().post('/sales-crm/leads/l1/requirements').send({ title: 'T', technologies: ['AWS'], requirementBudget: 1000, trainingStartDate: '2026-12-01', creationRequestId: 'create-12345678', sourcingLeadId: 'u2' }).expect(201);
      expect(leads.addRequirement.mock.calls[0][1]).toMatchObject({ technologies: ['AWS'], requirementBudget: 1000, creationRequestId: 'create-12345678', sourcingLeadId: 'u2' });
    });

    it.each([
      [{}], [{ title: '' }], [{ title: 'x'.repeat(251) }], [{ title: 't', priority: 'Urgent' }], [{ title: 't', status: 'Teleported' }], [{ title: 't', requirementBudget: -1 }],
      [{ title: 't', creationRequestId: 'short' }], [{ title: 't', batchSize: 0 }], [{ title: 't', unknownField: 1 }], [{ title: 't', clientId: 'not valid' }],
    ])('rejects %j with 400 before the service', async (body) => {
      await http().post('/sales-crm/leads/l1/requirements').send(body).expect(400);
      expect(leads.addRequirement).not.toHaveBeenCalled();
    });

    it('an inaccessible lead is the service\'s 404', async () => {
      leads.addRequirement.mockRejectedValueOnce(new NotFoundException('Lead not found'));
      await http().post('/sales-crm/leads/l9/requirements').send({ title: 'T' }).expect(404);
    });
  });
});
