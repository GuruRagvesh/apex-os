import 'reflect-metadata';
import { CanActivate, ExecutionContext, ForbiddenException, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { SalesAccessService } from '../../src/common/services/sales-access.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { SalesCrmAccessGuard, SALES_CRM_REQUIREMENTS } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { LeadsController } from '../../src/modules/business/sales-crm/leads.controller';
import { LeadsService } from '../../src/modules/business/sales-crm/leads.service';
import { LeadStageService } from '../../src/modules/business/sales-crm/leads/lead-stage.service';
import { LeadActivityService } from '../../src/modules/business/sales-crm/leads/lead-activity.service';
import { LeadCallLogService } from '../../src/modules/business/sales-crm/leads/lead-call-log.service';
import { LeadNotesService } from '../../src/modules/business/sales-crm/leads/lead-notes.service';
import { LeadColumnsService } from '../../src/modules/business/sales-crm/leads/lead-columns.service';
import { LeadOwnershipRecorder } from '../../src/modules/business/sales-crm/leads/lead-ownership.recorder';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { admin, crmUser, leadPolicy } from '../helpers/sales-crm-wp09-fixtures';

// ── The where builder: archived is an explicit, separate mode ─────────────────────────────────────────────────────────────
describe('SalesAccessService.buildLeadWhereForUser: archived mode', () => {
  const prisma: any = { salesCrmLeadAccessGrant: { findMany: jest.fn(async () => []) }, teamMember: { findMany: jest.fn(async () => []) }, team: { findMany: jest.fn(async () => []) }, user: { findMany: jest.fn(async () => []) } };
  const service = new SalesAccessService(prisma, { isAdmin: () => true, roleName: () => 'ADMIN' } as any);
  const company = { id: 'a', salesCrmEntitlement: { userId: 'a', hasWorkspaceAccess: true, scope: { level: 'COMPANY', departmentIds: [], teamIds: [] } } };
  const own = { id: 'u1', salesCrmEntitlement: { userId: 'u1', hasWorkspaceAccess: true, scope: { level: 'OWN', departmentIds: [], teamIds: [] } } };

  it('the default is active leads only', async () => {
    expect(await service.buildLeadWhereForUser({}, company)).toEqual({ deletedAt: null });
  });
  it('archived mode asks for archived rows only and never for active ones', async () => {
    const where = await service.buildLeadWhereForUser({}, company, { archived: true });
    expect(where).toEqual({ deletedAt: { not: null } });
    expect(JSON.stringify(where)).not.toContain('"deletedAt":null');
  });
  it('archived mode still applies the caller scope and the search', async () => {
    const where = await service.buildLeadWhereForUser({ search: 'acme' }, own, { archived: true, includeGrants: false });
    const text = JSON.stringify(where);
    expect(text).toContain('"deletedAt":{"not":null}');
    expect(text).toContain('"ownerId":"u1"');
    expect(text).toContain('acme');
  });
  it('a caller without an entitlement matches nothing', async () => {
    const where = await service.buildLeadWhereForUser({}, { id: 'x' }, { archived: true });
    expect(JSON.stringify(where)).toContain('"in":[]');
  });
});

// ── The service ───────────────────────────────────────────────────────────────────────────────────────────────────────────
function build(rows: any[] = [], total = rows.length) {
  const prisma: any = { lead: { findMany: jest.fn(async () => rows), count: jest.fn(async () => total) } };
  const access: any = {
    assertCanDeleteLead: jest.fn(async (user: any) => { if (!['ADMIN', 'SUPER_ADMIN'].includes(user.role.name)) throw new ForbiddenException('Only admins can delete leads'); }),
    buildLeadWhereForUser: jest.fn(async () => ({ deletedAt: { not: null } })),
  };
  const service = new LeadsService(prisma, access, new AccessPolicyService(prisma), { log: jest.fn() } as any, leadPolicy(), {} as any, new LeadOwnershipRecorder(), {} as any, new SalesCrmIdempotencyService(prisma));
  return { service, prisma, access };
}
const archivedRow = (over: Record<string, any> = {}) => ({
  id: 'l1', company: 'Acme', poc: 'Asha', leadStage: 'Cold', deletedAt: new Date('2026-11-01T10:00:00Z'),
  owner: { id: 'u1', name: 'Apex Name', salesCrmMember: { displayName: 'Crm Name' } }, email: 'secret@x.test', phone: '+9100', ...over,
});

describe('LeadsService.listArchived', () => {
  it('lists archived leads for an administrator with only the table fields, the CRM owner name and status Archived', async () => {
    const ctx = build([archivedRow()], 1);
    const result: any = await ctx.service.listArchived({}, admin());
    expect(result).toEqual({
      items: [{ id: 'l1', company: 'Acme', poc: 'Asha', formerOwner: 'Crm Name', leadStage: 'Cold', archivedAt: new Date('2026-11-01T10:00:00Z'), status: 'Archived' }],
      total: 1, page: 1, pageSize: 25,
    });
  });
  it('never returns contact details, children, lifecycle, idempotency or audit ids', async () => {
    const ctx = build([archivedRow({ idempotencyKey: 'k', lifecycleEventId: 'e', auditId: 'a', activities: [{}] })]);
    const item = ((await ctx.service.listArchived({}, admin())) as any).items[0];
    expect(Object.keys(item).sort()).toEqual(['archivedAt', 'company', 'formerOwner', 'id', 'leadStage', 'poc', 'status']);
    const select = ctx.prisma.lead.findMany.mock.calls[0][0].select;
    expect(select).not.toHaveProperty('email');
    expect(select).not.toHaveProperty('phone');
    expect(select).not.toHaveProperty('idempotencyKey');
  });
  it('falls back to the Apex name when no CRM display name is set, and tolerates a missing owner', async () => {
    const a = build([archivedRow({ owner: { id: 'u1', name: 'Apex Name', salesCrmMember: null } }), archivedRow({ id: 'l2', owner: null })]);
    const items = ((await a.service.listArchived({}, admin())) as any).items;
    expect(items.map((i: any) => i.formerOwner)).toEqual(['Apex Name', null]);
  });
  it('a caller without the archive-administration rule gets 403 and nothing is queried', async () => {
    const ctx = build([archivedRow()]);
    await expect(ctx.service.listArchived({}, crmUser('u1', { actions: ['leads.view'] }))).rejects.toBeInstanceOf(ForbiddenException);
    expect(ctx.prisma.lead.findMany).not.toHaveBeenCalled();
    expect(ctx.prisma.lead.count).not.toHaveBeenCalled();
  });
  it('applies the canonical scope in archived mode without former-owner grants, and passes the search', async () => {
    const ctx = build([]);
    const user = admin();
    await ctx.service.listArchived({ search: '  Acme ' }, user);
    expect(ctx.access.buildLeadWhereForUser).toHaveBeenCalledWith({ search: 'Acme' }, user, { includeGrants: false, archived: true });
  });
  it('pages with skip/take and a stable order (newest archive first, id tie-break), and counts with the same where', async () => {
    const ctx = build([], 61);
    const result: any = await ctx.service.listArchived({ page: 3, pageSize: 10 }, admin());
    const args = ctx.prisma.lead.findMany.mock.calls[0][0];
    expect(args).toMatchObject({ skip: 20, take: 10, orderBy: [{ deletedAt: 'desc' }, { id: 'desc' }] });
    expect(ctx.prisma.lead.count).toHaveBeenCalledWith({ where: args.where });
    expect(result).toMatchObject({ total: 61, page: 3, pageSize: 10 });
  });
  it('an empty archive is a normal empty page, not an error', async () => {
    const result: any = await build([], 0).service.listArchived({}, admin());
    expect(result).toEqual({ items: [], total: 0, page: 1, pageSize: 25 });
  });
  it('is read-only: it never writes', async () => {
    const ctx = build([archivedRow()]);
    (ctx.prisma.lead as any).update = jest.fn(); (ctx.prisma.lead as any).updateMany = jest.fn(); (ctx.prisma.lead as any).delete = jest.fn();
    await ctx.service.listArchived({}, admin());
    expect((ctx.prisma.lead as any).update).not.toHaveBeenCalled();
    expect((ctx.prisma.lead as any).updateMany).not.toHaveBeenCalled();
    expect((ctx.prisma.lead as any).delete).not.toHaveBeenCalled();
  });
});

// ── The active list never includes archived leads (the existing rule, pinned here) ─────────────────────────────────────────
describe('active list vs archived list', () => {
  it('the active where clause excludes archived rows and the archived one excludes active rows', async () => {
    const prisma: any = { salesCrmLeadAccessGrant: { findMany: jest.fn(async () => []) }, teamMember: { findMany: jest.fn(async () => []) }, team: { findMany: jest.fn(async () => []) }, user: { findMany: jest.fn(async () => []) } };
    const service = new SalesAccessService(prisma, { isAdmin: () => true, roleName: () => 'ADMIN' } as any);
    const user = { id: 'a', salesCrmEntitlement: { userId: 'a', hasWorkspaceAccess: true, scope: { level: 'COMPANY', departmentIds: [], teamIds: [] } } };
    expect(await service.buildLeadWhereForUser({}, user)).toEqual({ deletedAt: null });
    expect(await service.buildLeadWhereForUser({}, user, { archived: true })).toEqual({ deletedAt: { not: null } });
  });
});

// ── The route ────────────────────────────────────────────────────────────────────────────────────────────────────────────
class AllowGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean { context.switchToHttp().getRequest().user = { id: 'u1', role: { name: 'ADMIN' } }; return true; }
}

describe('GET /sales-crm/leads/archived routing', () => {
  let app: INestApplication;
  const leads = { listArchived: jest.fn(async (..._a: any[]) => ({ items: [], total: 0, page: 1, pageSize: 25 })), findOne: jest.fn(async (..._a: any[]) => ({ id: 'x' })) };
  const noop = {};
  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [LeadsController],
      providers: [{ provide: LeadsService, useValue: leads }, { provide: LeadStageService, useValue: noop }, { provide: LeadActivityService, useValue: noop }, { provide: LeadCallLogService, useValue: noop }, { provide: LeadNotesService, useValue: noop }, { provide: LeadColumnsService, useValue: noop }],
    }).overrideGuard(JwtAuthGuard).useClass(AllowGuard).overrideGuard(SalesCrmAccessGuard).useClass(AllowGuard).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => jest.clearAllMocks());

  it('/archived is routed to the archived list and is not consumed as /:id', async () => {
    await request(app.getHttpServer()).get('/sales-crm/leads/archived').expect(200);
    expect(leads.listArchived).toHaveBeenCalledTimes(1);
    expect(leads.findOne).not.toHaveBeenCalled();
  });
  it('a real id still reaches the detail route', async () => {
    await request(app.getHttpServer()).get('/sales-crm/leads/abc123').expect(200);
    expect(leads.findOne).toHaveBeenCalledTimes(1);
    expect(leads.listArchived).not.toHaveBeenCalled();
  });
  it('requires leads.view and the archive-administration action (leads.delete)', () => {
    const entries = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, (LeadsController.prototype as any).listArchived) ?? [];
    expect(entries.flatMap((e: any) => e.actions ?? []).sort()).toEqual(['leads.delete', 'leads.view']);
  });
  it('validates pagination and search length', async () => {
    await request(app.getHttpServer()).get('/sales-crm/leads/archived?page=0').expect(400);
    await request(app.getHttpServer()).get('/sales-crm/leads/archived?pageSize=101').expect(400);
    await request(app.getHttpServer()).get('/sales-crm/leads/archived?bogus=1').expect(400);
    await request(app.getHttpServer()).get('/sales-crm/leads/archived?page=2&pageSize=10&search=acme').expect(200);
    expect(leads.listArchived.mock.calls[0][0]).toMatchObject({ page: 2, pageSize: 10, search: 'acme' });
  });
  it('declares exactly one handler for the static "archived" path, and it is a GET (no restore, no delete route)', () => {
    const proto: any = LeadsController.prototype;
    const handlers = Object.getOwnPropertyNames(proto).filter((name) => name !== 'constructor' && Reflect.getMetadata('path', proto[name]) === 'archived');
    expect(handlers).toEqual(['listArchived']);
    expect(Reflect.getMetadata('method', proto.listArchived)).toBe(0); // RequestMethod.GET
    expect(proto.restore).toBeUndefined();
    expect(proto.unarchive).toBeUndefined();
  });
  it('registers the static archived route before the :id routes', () => {
    const proto: any = LeadsController.prototype;
    const order = Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor');
    const paths = order.map((n) => Reflect.getMetadata('path', proto[n]));
    expect(paths.indexOf('archived')).toBeGreaterThan(-1);
    expect(paths.indexOf('archived')).toBeLessThan(paths.indexOf(':id'));
  });
});
