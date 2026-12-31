import 'reflect-metadata';
import { CanActivate, ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { SALES_CRM_REQUIREMENTS, SalesCrmAccessGuard } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { DEAL_PAYMENT_STATUSES, DEAL_STAGES, DEAL_STATUSES } from '../../src/modules/business/sales-crm/deals/deal.constants';
import { FUNCTION_ACTIONS } from '../../src/modules/business/sales-crm/access/sales-crm-access.constants';
import { DashboardService } from '../../src/modules/business/sales-crm/dashboard/dashboard.service';
import { Prisma } from '@prisma/client';
import { canViewDealMoney, toDealRowView, toDealView } from '../../src/modules/business/sales-crm/deals/deal-view';
import { DealsController } from '../../src/modules/business/sales-crm/deals/deals.controller';
import { DealsService } from '../../src/modules/business/sales-crm/deals/deals.service';
import { CreateDealDto, DealListQueryDto, UpdateDealDto } from '../../src/modules/business/sales-crm/deals/dto/deal.dto';
import { LeadsController } from '../../src/modules/business/sales-crm/leads.controller';
import { crmUser, leadPolicy } from '../helpers/sales-crm-wp09-fixtures';

const errorsOf = async (cls: any, body: any) => (await validate(plainToInstance(cls, body) as object, { whitelist: true, forbidNonWhitelisted: true })).map((e) => e.property).sort();

describe('WP-14 deal DTOs match the database CHECKs and the source rules', () => {
  it('vocabularies equal the WP-06 CHECK constraints', () => {
    expect([...DEAL_STAGES]).toEqual(['Proposal Sent', 'Negotiation', 'Confirmed', 'Payment Pending', 'Won', 'Lost', 'Closed', 'Cancelled']);
    expect([...DEAL_PAYMENT_STATUSES]).toEqual(['Pending', 'Partial', 'Paid']);
    expect([...DEAL_STATUSES]).toEqual(['Active', 'Closed']);
  });

  it.each(DEAL_STAGES)('create accepts the stage %s and every other field is optional', async (stage) => {
    expect(await errorsOf(CreateDealDto, { stage })).toEqual([]);
  });

  it.each([
    ['an unknown stage', { stage: 'Pending' }, ['stage']],
    ['an unknown payment status', { paymentStatus: 'Overdue' }, ['paymentStatus']],
    ['an unknown status', { status: 'Open' }, ['status']],
    ['a negative value', { value: -1 }, ['value']],
    ['more than two decimals', { value: 10.123 }, ['value']],
    ['a value above numeric(15,2)', { value: 1e13 }, ['value']],
    ['Infinity', { value: Infinity }, ['value']],
    ['NaN', { value: NaN }, ['value']],
    ['a text value', { value: 'lots' }, ['value']],
    ['a bad date', { expectedCloseAt: 'tomorrow' }, ['expectedCloseAt']],
    ['a short request key', { creationRequestId: 'abc' }, ['creationRequestId']],
    ['an unknown field', { wonById: 'x' }, ['wonById']],
    ['a bad requirement id', { requirementId: 'bad id!' }, ['requirementId']],
  ])('create rejects %s', async (_label, body, properties) => {
    expect(await errorsOf(CreateDealDto, body)).toEqual(properties);
  });

  it('create accepts the largest amount the column holds, zero, and two decimals', async () => {
    for (const value of [0, 0.01, 1234.5, 9_999_999_999_999.99]) expect(await errorsOf(CreateDealDto, { value })).toEqual([]);
  });

  it('update needs the version the editor loaded, allows null to clear the requirement and the close date, and refuses unknown fields', async () => {
    const version = '2026-11-16T10:00:00.000Z';
    expect(await errorsOf(UpdateDealDto, { stage: 'Won' })).toEqual(['expectedUpdatedAt']);
    expect(await errorsOf(UpdateDealDto, { expectedUpdatedAt: version, requirementId: null, expectedCloseAt: null })).toEqual([]);
    expect(await errorsOf(UpdateDealDto, { expectedUpdatedAt: 'not a date', stage: 'Won' })).toEqual(['expectedUpdatedAt']);
    expect(await errorsOf(UpdateDealDto, { expectedUpdatedAt: version, wonAt: '2026-01-01' })).toEqual(['wonAt']);
    expect(await errorsOf(UpdateDealDto, { expectedUpdatedAt: version, value: -5 })).toEqual(['value']);
  });

  it('the list query is bounded', async () => {
    expect(await errorsOf(DealListQueryDto, { pageSize: 100 })).toEqual([]);
    expect(await errorsOf(DealListQueryDto, { pageSize: 101 })).toEqual(['pageSize']);
    expect(await errorsOf(DealListQueryDto, { page: 0 })).toEqual(['page']);
    expect(await errorsOf(DealListQueryDto, { stage: 'Nope' })).toEqual(['stage']);
    expect(await errorsOf(DealListQueryDto, { search: 'x'.repeat(201) })).toEqual(['search']);
  });
});

describe('WP-14 deal money redaction (the server is the authority)', () => {
  const policy = leadPolicy();
  const deal = { id: 'd1', leadId: 'l1', stage: 'Won', value: 12.5, valueNext: { toString: () => '12500.00' }, paymentStatus: 'Paid', status: 'Closed', legacyId: 'L', legacyWonById: 'x', migrationBatchId: 'b', wonByDepartmentId: 'dep', wonByTeamId: 't', wonById: 'u9' };
  const lead = { id: 'l1', ownerId: 'u1', company: 'Acme' };

  it('a lead owner who works on deals and anyone with deals.amount.view see the amount, read from value_next, never the Float', () => {
    expect(toDealView(deal, lead, crmUser('u1', { actions: ['deals.work'] }), policy).value).toBe(12500);
    expect(toDealView(deal, lead, crmUser('u2', { actions: ['deals.amount.view'] }), policy).value).toBe(12500);
  });

  it('everyone else gets null, whatever their role name or other actions', () => {
    expect(toDealView(deal, lead, crmUser('u2', { actions: ['deals.work', 'leads.view'] }), policy).value).toBeNull();
    expect(toDealView(deal, lead, crmUser('u3', { role: 'MANAGER', actions: ['deals.work'] }), policy).value).toBeNull();
    expect(canViewDealMoney(lead, undefined)).toBe(false);
  });

  it('Pre-Sales sees no deal value on their own lead: not in the deal, not in the dashboard figures', async () => {
    const summaryFor = async (actions: readonly string[]) => {
      const user = crmUser('u1', { actions: [...actions] });
      const prisma: any = {
        lead: { findMany: jest.fn(async () => [{ id: 'l1', ownerId: 'u1', owner: null, company: 'Acme', poc: 'Asha', leadStage: 'Level 4', createdAt: new Date() }]) },
        deal: { findMany: jest.fn(async () => ['Won', 'Negotiation'].map((stage) => ({ id: stage, leadId: 'l1', stage, valueNext: new Prisma.Decimal(12500), wonAt: new Date(), lead: { ownerId: 'u1' } }))) },
        requirement: { findMany: jest.fn(async () => []) },
      };
      const summary = await new DashboardService(prisma, { buildLeadWhereForUser: async () => ({ ownerId: 'u1' }) } as any).summary({ mode: 'personal', dateRange: 'all' } as any, user);
      return JSON.stringify([summary, toDealView(deal, lead, user, policy)]);
    };
    expect(await summaryFor(FUNCTION_ACTIONS.PRE_SALES)).not.toContain('12500');
    expect((await summaryFor(FUNCTION_ACTIONS.SALES)).split('12500').length).toBeGreaterThan(3);
  });

  it('migration columns and the attribution department and team never leave the server; the Float and the Decimal are not exposed', () => {
    const view = toDealView(deal, lead, crmUser('u1', { actions: ['deals.work'] }), policy);
    for (const key of ['valueNext', 'legacyId', 'legacyWonById', 'migrationBatchId', 'wonByDepartmentId', 'wonByTeamId']) expect(view).not.toHaveProperty(key);
    expect(view).toMatchObject({ id: 'd1', stage: 'Won', paymentStatus: 'Paid', status: 'Closed', wonById: 'u9', access: { canEdit: true, canViewMoney: true } });
    expect(JSON.stringify(toDealView(deal, lead, crmUser('u2', { actions: ['deals.work'] }), policy))).not.toMatch(/12500|12\.5/);
  });

  it('a row carries only a small lead summary, and edit rights follow lead ownership', () => {
    const row = toDealRowView({ ...deal, lead: { id: 'l1', company: 'Acme', ownerId: 'u1', leadStage: 'Level 4', owner: { id: 'u1', name: 'Omar' }, poc: 'secret', email: 'a@b.c' } }, crmUser('u2', { actions: ['deals.work'] }), policy);
    expect(row.lead).toEqual({ id: 'l1', company: 'Acme', stage: 'Level 4', ownerId: 'u1', ownerName: 'Omar' });
    expect(row.access).toEqual({ canEdit: false, canViewMoney: false });
  });
});

class AllowJwt implements CanActivate {
  canActivate(context: ExecutionContext): boolean { context.switchToHttp().getRequest().user = { id: 'u1', role: { name: 'EMPLOYEE' } }; return true; }
}

describe('WP-14 deals API wiring', () => {
  let app: INestApplication;
  const deals = { list: jest.fn(async (..._a: any[]) => ({ items: [], total: 0, page: 1, pageSize: 25 })), update: jest.fn(async (..._a: any[]) => ({ id: 'd1' })), create: jest.fn(async (..._a: any[]) => ({ id: 'd1' })) };
  const authz = { snapshot: jest.fn(async () => ({ hasWorkspaceAccess: true, status: 'ACTIVE', functions: [], actions: ['deals.work'] })) };

  beforeAll(async () => {
    const { SalesCrmAuthorizationService } = await import('../../src/modules/business/sales-crm/access/sales-crm-authorization.service');
    const moduleRef = await Test.createTestingModule({
      controllers: [DealsController],
      providers: [{ provide: DealsService, useValue: deals }, { provide: SalesCrmAuthorizationService, useValue: authz }],
    }).overrideGuard(JwtAuthGuard).useClass(AllowJwt).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => { jest.clearAllMocks(); authz.snapshot.mockResolvedValue({ hasWorkspaceAccess: true, status: 'ACTIVE', functions: [], actions: ['deals.work'] }); });
  const http = () => request(app.getHttpServer());

  it('every route needs exactly deals.work, including the lead route that creates a deal', () => {
    const need = (target: any, method: string) => (Reflect.getMetadata(SALES_CRM_REQUIREMENTS, target.prototype[method]) ?? []).flatMap((e: any) => e.actions ?? []);
    expect(need(DealsController, 'list')).toEqual(['deals.work']);
    expect(need(DealsController, 'update')).toEqual(['deals.work']);
    expect(need(LeadsController, 'addDeal')).toEqual(['deals.work']);
  });

  it('a caller without deals.work is 403 and nothing runs', async () => {
    authz.snapshot.mockResolvedValue({ hasWorkspaceAccess: true, status: 'ACTIVE', functions: [], actions: ['leads.view', 'deals.amount.view'] });
    await http().get('/sales-crm/deals').expect(403);
    await http().patch('/sales-crm/deals/d1').send({ expectedUpdatedAt: '2026-11-16T10:00:00.000Z', stage: 'Won' }).expect(403);
    expect(deals.list).not.toHaveBeenCalled();
    expect(deals.update).not.toHaveBeenCalled();
  });

  it('the list passes a validated, bounded query', async () => {
    await http().get('/sales-crm/deals?stage=Won&paymentStatus=Paid&search=acme&page=2&pageSize=10').expect(200);
    expect(deals.list).toHaveBeenCalledWith(expect.objectContaining({ stage: 'Won', paymentStatus: 'Paid', search: 'acme', page: 2, pageSize: 10 }), expect.anything());
    for (const bad of ['stage=Everything', 'pageSize=101', 'page=0', 'unknown=1', 'status=Open']) await http().get(`/sales-crm/deals?${bad}`).expect(400);
  });

  it('update refuses a missing version, a negative amount and fields that are not editable; a valid one reaches the service with the id', async () => {
    const version = '2026-11-16T10:00:00.000Z';
    await http().patch('/sales-crm/deals/d1').send({ stage: 'Won' }).expect(400);
    await http().patch('/sales-crm/deals/d1').send({ expectedUpdatedAt: version, value: -1 }).expect(400);
    await http().patch('/sales-crm/deals/d1').send({ expectedUpdatedAt: version, wonById: 'u2' }).expect(400);
    await http().patch('/sales-crm/deals/d1').send({ expectedUpdatedAt: version, stage: 'Won', value: 1500.5 }).expect(200);
    expect(deals.update).toHaveBeenCalledTimes(1);
    expect(deals.update).toHaveBeenCalledWith('d1', expect.objectContaining({ stage: 'Won', value: 1500.5, expectedUpdatedAt: version }), expect.anything());
  });
});
