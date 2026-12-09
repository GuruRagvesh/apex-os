/**
 * Sales CRM Phase 0B — direct API calls. Boots the real LeadsController and
 * admin controller with the real SalesCrmAccessGuard over HTTP; only the
 * JWT check (replaced by a header stub) and the data layer are mocked.
 */
import { CanActivate, ExecutionContext, INestApplication, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { LeadsController } from '../../src/modules/business/sales-crm/leads.controller';
import { LeadsService } from '../../src/modules/business/sales-crm/leads.service';
import { LeadStageService } from '../../src/modules/business/sales-crm/leads/lead-stage.service';
import { LeadActivityService } from '../../src/modules/business/sales-crm/leads/lead-activity.service';
import { LeadCallLogService } from '../../src/modules/business/sales-crm/leads/lead-call-log.service';
import { LeadNotesService } from '../../src/modules/business/sales-crm/leads/lead-notes.service';
import { LeadColumnsService } from '../../src/modules/business/sales-crm/leads/lead-columns.service';
import { LeadOwnersController } from '../../src/modules/business/sales-crm/leads/lead-owners.controller';
import { ClientsController } from '../../src/modules/business/sales-crm/clients/clients.controller';
import { ClientsService } from '../../src/modules/business/sales-crm/clients/clients.service';
import { ClientChildrenService } from '../../src/modules/business/sales-crm/clients/client-children.service';
import { TrainersController } from '../../src/modules/business/sales-crm/trainers/trainers.controller';
import { TrainerChildrenService } from '../../src/modules/business/sales-crm/trainers/trainer-children.service';
import { TrainersService } from '../../src/modules/business/sales-crm/trainers/trainers.service';
import { LeadOwnerEligibilityService } from '../../src/modules/business/sales-crm/leads/lead-owner-eligibility.service';
import { FollowupsController } from '../../src/modules/business/sales-crm/followups/followups.controller';
import { FollowupsService } from '../../src/modules/business/sales-crm/followups/followups.service';
import { FollowupVoiceNotesService } from '../../src/modules/business/sales-crm/followups/followup-voice-notes.service';
import { SalesCrmAccessGuard, SALES_CRM_REQUIREMENTS } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { SalesCrmAccessAdminController, SalesCrmAccessUsersController, SalesCrmMyAccessController } from '../../src/modules/business/sales-crm/access/sales-crm-access.controller';
import { SalesCrmAccessRequestsService } from '../../src/modules/business/sales-crm/access/sales-crm-access-requests.service';
import { SalesCrmDepartmentAccessService } from '../../src/modules/business/sales-crm/access/sales-crm-department-access.service';
import { SalesCrmMembershipService } from '../../src/modules/business/sales-crm/access/sales-crm-membership.service';
import { evaluateSalesCrmEntitlement, EntitlementUserInput, EntitlementProfileInput } from '../../src/modules/business/sales-crm/access/sales-crm-entitlement';
import { SalesAccessService } from '../../src/common/services/sales-access.service';

type Person = { user: EntitlementUserInput; profile?: EntitlementProfileInput | null; ctx?: { managedDepartmentIds: string[]; ledTeamIds: string[] } };

const base = (over: Partial<EntitlementUserInput>): EntitlementUserInput => ({
  id: 'x', roleName: 'EMPLOYEE', departmentId: 'dept-ops', isActive: true, employmentState: 'ACTIVE',
  accessEndsAt: null, isSystemAccount: false, crmMember: true, departmentDefaultAccess: false, currentEmploymentPeriodId: 'p1', ...over,
});
const grant = (functions: string[], over: Partial<EntitlementProfileInput> = {}): EntitlementProfileInput => ({
  mode: 'GRANT', startsAt: null, expiresAt: null, scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], functions,
  actionOverrides: [], reason: 'test', endedAt: null, employmentPeriodId: 'p1', version: 1, ...over,
});

// The mutable "database": an admin change is visible on the very next request.
const people: Record<string, Person> = {};
function reset() {
  for (const key of Object.keys(people)) delete people[key];
  Object.assign(people, {
    admin: { user: base({ id: 'admin', roleName: 'ADMIN' }) },
    superadmin: { user: base({ id: 'superadmin', roleName: 'SUPER_ADMIN' }) },
    outsider: { user: base({ id: 'outsider' }) },
    nonMemberAdmin: { user: base({ id: 'nonMemberAdmin', roleName: 'ADMIN', crmMember: false, departmentDefaultAccess: true }) },
    nonMemberSuper: { user: base({ id: 'nonMemberSuper', roleName: 'SUPER_ADMIN', crmMember: false, departmentDefaultAccess: true }) },
    removedMember: { user: base({ id: 'removedMember', roleName: 'ADMIN', crmMember: false, departmentDefaultAccess: true }) },
    workspaceOnly: { user: base({ id: 'workspaceOnly', crmMember: true, departmentDefaultAccess: true }) },
    presales: { user: base({ id: 'presales', crmMember: true, departmentDefaultAccess: true }), profile: grant(['PRE_SALES'], { mode: 'DERIVED' }) },
    sourcing: { user: base({ id: 'sourcing' }), profile: grant(['SOURCING']) },
    sysadmin: { user: base({ id: 'sysadmin' }), profile: grant(['SYSTEM_ADMINISTRATION']) },
    denied: { user: base({ id: 'denied', crmMember: true, departmentDefaultAccess: true }), profile: grant([], { mode: 'DENY' }) },
    scheduled: { user: base({ id: 'scheduled' }), profile: grant(['SALES'], { startsAt: new Date(Date.now() + 86400000) }) },
    expired: { user: base({ id: 'expired' }), profile: grant(['SALES'], { expiresAt: new Date(Date.now() - 1000) }) },
    manager: { user: base({ id: 'manager', roleName: 'MANAGER', crmMember: true, departmentDefaultAccess: true }), profile: grant(['LEADERSHIP'], { mode: 'DERIVED' }) },
  });
}

class HeaderJwtGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const id = req.headers['x-test-user'];
    if (!id || !people[id]) throw new UnauthorizedException();
    req.user = { id, role: { name: people[id].user.roleName } };
    return true;
  }
}

describe('Sales CRM — direct API authorization', () => {
  let app: INestApplication;
  const leads = {
    findAll: jest.fn(async () => []), findOne: jest.fn(async () => ({})), create: jest.fn(async () => ({})),
    update: jest.fn(async () => ({})), bulkUpdate: jest.fn(async () => ({})), reassignOwner: jest.fn(async () => ({})),
    addActivity: jest.fn(async () => ({})), addRequirement: jest.fn(async () => ({})),
    addDeal: jest.fn(async () => ({})), remove: jest.fn(async () => ({})), checkIdentity: jest.fn(async () => ({ duplicate: false })),
  };
  const stage = { changeStage: jest.fn(async () => ({})) };
  const activities = { list: jest.fn(async () => []), add: jest.fn(async () => ({})), update: jest.fn(async () => ({})), remove: jest.fn(async () => undefined) };
  const callLogs = { add: jest.fn(async () => ({})) };
  const notes = { add: jest.fn(async () => ({})) };
  const columns = { get: jest.fn(async () => ({ columns: [] })), update: jest.fn(async () => ({ columns: [] })) };
  const followups = { list: jest.fn(async () => []), create: jest.fn(async () => ({})), update: jest.fn(async () => ({})), remove: jest.fn(async () => ({ success: true })), complete: jest.fn(async () => ({})), updateById: jest.fn(async () => ({})) };
  const clients = { list: jest.fn(async () => ({})), options: jest.fn(async () => []), create: jest.fn(async () => ({})), detail: jest.fn(async () => ({})), update: jest.fn(async () => ({})), contacts: jest.fn(async () => []), listRequirements: jest.fn(async () => ({})) };
  const clientChildren = { addActivity: jest.fn(async () => ({})), addNote: jest.fn(async () => ({})), addFollowup: jest.fn(async () => ({})), completeFollowup: jest.fn(async () => ({})) };
  const trainers = { list: jest.fn(async () => ({})), options: jest.fn(async () => ({})), create: jest.fn(async () => ({})), detail: jest.fn(async () => ({})), update: jest.fn(async () => ({})), listRequirements: jest.fn(async () => ({})) };
  const trainerChildren = { addActivity: jest.fn(async () => ({})), addFeedback: jest.fn(async () => ({})), registerDocumentLink: jest.fn(async () => ({})) };
  const eligibleOwners = { listEligible: jest.fn(async () => []), assertEligible: jest.fn(async () => undefined), isEligible: jest.fn(async () => true) };
  const allServiceCalls = () => [leads, stage, activities, callLogs, notes, columns, followups, eligibleOwners, clients, clientChildren, trainers, trainerChildren].flatMap((group) => Object.values(group)) as jest.Mock[];
  const authz = {
    snapshot: jest.fn(async (id: string) => {
      const p = people[id];
      return evaluateSalesCrmEntitlement(p.user, p.profile ?? null, p.ctx ?? { managedDepartmentIds: [], ledTeamIds: [] }, new Date());
    }),
    adminView: jest.fn(async () => ({ ok: true })),
    auditHistory: jest.fn(async () => []),
    update: jest.fn(async () => ({ ok: true })),
    remove: jest.fn(async () => ({ ok: true })),
    previewForUser: jest.fn(async () => evaluateSalesCrmEntitlement(base({ id: 'u1' }), null, { managedDepartmentIds: [], ledTeamIds: [] }, new Date())),
    previewForNewUser: jest.fn(async () => evaluateSalesCrmEntitlement(base({ id: 'new' }), null, { managedDepartmentIds: [], ledTeamIds: [] }, new Date())),
  };
  const requests = {
    create: jest.fn(async () => ({ id: 'r1' })), mine: jest.fn(async () => []), cancel: jest.fn(async () => ({ ok: true })),
    requestContext: jest.fn(async () => ({})), forTarget: jest.fn(async () => []),
  };
  const departments = {
    list: jest.fn(async () => []), preview: jest.fn(async () => ({})), set: jest.fn(async () => ({ ok: true })),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [LeadsController, LeadOwnersController, FollowupsController, ClientsController, TrainersController, SalesCrmMyAccessController, SalesCrmAccessAdminController, SalesCrmAccessUsersController],
      providers: [
        { provide: LeadsService, useValue: leads },
        { provide: LeadStageService, useValue: stage },
        { provide: LeadActivityService, useValue: activities },
        { provide: LeadCallLogService, useValue: callLogs },
        { provide: LeadNotesService, useValue: notes },
        { provide: LeadColumnsService, useValue: columns },
        { provide: FollowupsService, useValue: followups },
        { provide: FollowupVoiceNotesService, useValue: { upload: jest.fn(async () => ({})), remove: jest.fn(async () => ({ success: true })), read: jest.fn(async () => ({ buffer: Buffer.from('a'), fileName: 'v.webm', mimeType: 'audio/webm', sizeBytes: 1 })) } },
        { provide: LeadOwnerEligibilityService, useValue: eligibleOwners },
        { provide: ClientsService, useValue: clients },
        { provide: ClientChildrenService, useValue: clientChildren },
        { provide: TrainersService, useValue: trainers },
        { provide: TrainerChildrenService, useValue: trainerChildren },
        { provide: SalesCrmAuthorizationService, useValue: authz },
        { provide: SalesCrmAccessRequestsService, useValue: requests },
        { provide: SalesCrmDepartmentAccessService, useValue: departments },
        { provide: SalesCrmMembershipService, useValue: { list: jest.fn(), upsert: jest.fn(), remove: jest.fn() } },
        SalesCrmAccessGuard,
      ],
    }).overrideGuard(JwtAuthGuard).useClass(HeaderJwtGuard).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => { reset(); jest.clearAllMocks(); });

  const http = () => request(app.getHttpServer());
  const ROUTES: Array<[string, string, string]> = [
    ['get', '/sales-crm/leads', 'leads.view'],
    ['get', '/sales-crm/leads/l1', 'leads.view'],
    ['post', '/sales-crm/leads', 'leads.create'],
    ['put', '/sales-crm/leads/l1', 'leads.update'],
    ['patch', '/sales-crm/leads/bulk', 'leads.bulk'],
    ['patch', '/sales-crm/leads/l1/owner', 'leads.reassign'],
    ['post', '/sales-crm/leads/l1/activities', 'leads.activity.create'],
    ['post', '/sales-crm/leads/l1/followups', 'followups.manage'],
    ['post', '/sales-crm/leads/l1/requirements', 'requirements.manage'],
    ['post', '/sales-crm/leads/l1/deals', 'deals.work'],
    ['delete', '/sales-crm/leads/l1', 'leads.delete'],
    // WP-09 additions
    ['get', '/sales-crm/leads/columns', 'leads.view'],
    ['put', '/sales-crm/leads/columns', 'leads.view'],
    ['post', '/sales-crm/leads/identity-check', 'leads.create'],
    ['patch', '/sales-crm/leads/l1', 'leads.update'],
    ['post', '/sales-crm/leads/l1/stage-change', 'leads.update'],
    ['get', '/sales-crm/leads/l1/activities', 'leads.view'],
    ['post', '/sales-crm/leads/l1/call-logs', 'leads.activity.create'],
    ['patch', '/sales-crm/leads/l1/activities/a1', 'leads.sensitive.edit'],
    ['delete', '/sales-crm/leads/l1/activities/a1', 'leads.sensitive.edit'],
    ['post', '/sales-crm/leads/l1/notes', 'leads.activity.create'],
    // WP-10a addition
    ['get', '/sales-crm/lead-owners', 'leads.reassign'],
    // WP-11 additions
    ['get', '/sales-crm/leads/l1/followups', 'leads.view'],
    ['post', '/sales-crm/leads/l1/followups/f1/voice-note', 'followups.manage'],
    ['get', '/sales-crm/leads/l1/followups/f1/voice-note', 'leads.view'],
    ['delete', '/sales-crm/leads/l1/followups/f1/voice-note', 'followups.manage'],
    ['patch', '/sales-crm/leads/l1/followups/f1', 'leads.sensitive.edit'],
    ['delete', '/sales-crm/leads/l1/followups/f1', 'leads.sensitive.edit'],
    ['post', '/sales-crm/leads/l1/followups/f1/complete', 'followups.manage'],
    ['patch', '/sales-crm/followups/f1', 'leads.sensitive.edit'],
    // WP-13 additions: clients
    ['get', '/sales-crm/clients', 'clients.view'],
    ['get', '/sales-crm/clients/options', 'clients.view'],
    ['post', '/sales-crm/clients', 'clients.manage'],
    ['get', '/sales-crm/clients/c1', 'clients.view'],
    ['patch', '/sales-crm/clients/c1', 'clients.manage'],
    ['get', '/sales-crm/clients/c1/contacts', 'clients.view'],
    ['get', '/sales-crm/clients/c1/requirements', 'clients.view'],
    ['post', '/sales-crm/clients/c1/activities', 'leads.activity.create'],
    ['post', '/sales-crm/clients/c1/notes', 'leads.activity.create'],
    ['post', '/sales-crm/clients/c1/followups', 'followups.manage'],
    ['post', '/sales-crm/clients/c1/followups/f1/complete', 'followups.manage'],
    ['get', '/sales-crm/trainers', 'trainers.view'],
    ['get', '/sales-crm/trainers/options', 'trainers.view'],
    ['post', '/sales-crm/trainers', 'trainers.manage'],
    ['get', '/sales-crm/trainers/t1', 'trainers.view'],
    ['patch', '/sales-crm/trainers/t1', 'trainers.manage'],
    ['get', '/sales-crm/trainers/t1/requirements', 'trainers.view'],
    ['post', '/sales-crm/trainers/t1/activities', 'leads.activity.create'],
    ['post', '/sales-crm/trainers/t1/feedback', 'requirements.manage'],
    ['post', '/sales-crm/trainers/t1/document-links', 'trainers.manage'],
  ];
  const SHARED_COLLABORATION_ROUTES = new Set([
    'post /sales-crm/leads/l1/activities',
    'post /sales-crm/leads/l1/followups',
    'post /sales-crm/leads/l1/requirements',
    'post /sales-crm/leads/l1/followups/f1/complete',
  ]);

  it.each(ROUTES)('%s %s without a session is 401', async (method, url) => {
    await (http() as any)[method](url).expect(401);
  });

  it.each(ROUTES)('%s %s from a user without CRM access is 403 and never reaches the service', async (method, url) => {
    const res = await (http() as any)[method](url).set('x-test-user', 'outsider').expect(403);
    expect(res.body.code).toBe('SALES_CRM_ACCESS_DENIED');
    expect(allServiceCalls().every((fn) => fn.mock.calls.length === 0)).toBe(true);
  });

  it.each(['nonMemberAdmin', 'nonMemberSuper', 'removedMember'])('%s (a global admin / removed member without an ACTIVE CRM membership) is 403 on every CRM route and never reaches a service', async (who) => {
    for (const [method, url] of ROUTES) {
      const res = await (http() as any)[method](url).set('x-test-user', who).expect(403);
      expect(res.body.code).toBe('SALES_CRM_ACCESS_DENIED');
    }
    expect(allServiceCalls().every((fn) => fn.mock.calls.length === 0)).toBe(true);
  });

  it.each(['nonMemberAdmin', 'nonMemberSuper'])('%s cannot use the membership administration routes either', async (who) => {
    await http().get('/sales-crm/access/admin/members').set('x-test-user', who).expect(403);
    await http().put('/sales-crm/access/admin/members/u1').set('x-test-user', who).send({ reason: 'self add' }).expect(403);
    await http().delete('/sales-crm/access/admin/members/u1').set('x-test-user', who).send({ reason: 'remove' }).expect(403);
  });

  it.each(ROUTES.filter(([method, url]) => !SHARED_COLLABORATION_ROUTES.has(`${method} ${url}`)))('%s %s from a workspace-only user (no functions) is 403', async (method, url) => {
    const res = await (http() as any)[method](url).set('x-test-user', 'workspaceOnly').expect(403);
    expect(res.body.code).toBe('SALES_CRM_ACTION_REQUIRED');
  });

  it.each(ROUTES.filter(([method, url]) => SHARED_COLLABORATION_ROUTES.has(`${method} ${url}`)))('%s %s reaches the service for an ordinary workspace member; the service policy remains authoritative', async (method, url) => {
    const res = await (http() as any)[method](url).set('x-test-user', 'workspaceOnly');
    expect([200, 201]).toContain(res.status);
  });

  it.each(ROUTES)('%s %s is allowed for ADMIN', async (method, url) => {
    const res = await (http() as any)[method](url).set('x-test-user', 'admin');
    expect([200, 201]).toContain(res.status);
  });

  it('explicitly denied, scheduled and expired users get distinct codes', async () => {
    expect((await http().get('/sales-crm/leads').set('x-test-user', 'denied').expect(403)).body.code).toBe('SALES_CRM_ACCESS_DENIED');
    expect((await http().get('/sales-crm/leads').set('x-test-user', 'scheduled').expect(403)).body.code).toBe('SALES_CRM_ACCESS_SCHEDULED');
    expect((await http().get('/sales-crm/leads').set('x-test-user', 'expired').expect(403)).body.code).toBe('SALES_CRM_ACCESS_EXPIRED');
  });

  it('Pre-Sales can view, create and update but not delete, bulk or post deals', async () => {
    await http().get('/sales-crm/leads').set('x-test-user', 'presales').expect(200);
    await http().post('/sales-crm/leads').set('x-test-user', 'presales').expect(201);
    await http().put('/sales-crm/leads/l1').set('x-test-user', 'presales').expect(200);
    await http().delete('/sales-crm/leads/l1').set('x-test-user', 'presales').expect(403);
    await http().patch('/sales-crm/leads/bulk').set('x-test-user', 'presales').expect(403);
    await http().post('/sales-crm/leads/l1/deals').set('x-test-user', 'presales').expect(403);
  });

  it('the guard hands the evaluated entitlement to the service for record scope', async () => {
    await http().get('/sales-crm/leads').set('x-test-user', 'presales').expect(200);
    const user = (leads.findAll.mock.calls[0] as any[])[1];
    expect(user.salesCrmEntitlement.userId).toBe('presales');
    expect(user.salesCrmEntitlement.scope.level).toBe('OWN');
  });

  it('Sourcing alone cannot list leads', async () => {
    await http().get('/sales-crm/leads').set('x-test-user', 'sourcing').expect(403);
  });

  it('Manager with Leadership may bulk-manage but not delete', async () => {
    await http().patch('/sales-crm/leads/bulk').set('x-test-user', 'manager').expect(200);
    await http().delete('/sales-crm/leads/l1').set('x-test-user', 'manager').expect(403);
  });

  it('admin changes take effect on the very next request', async () => {
    await http().get('/sales-crm/leads').set('x-test-user', 'presales').expect(200);
    people.presales.profile = grant([], { mode: 'DENY' });
    await http().get('/sales-crm/leads').set('x-test-user', 'presales').expect(403);
    people.presales.profile = grant(['PRE_SALES'], { mode: 'DERIVED' });
    await http().get('/sales-crm/leads').set('x-test-user', 'presales').expect(200);
  });

  describe('access administration', () => {
    const ADMIN_ROUTES: Array<[string, string]> = [
      ['get', '/sales-crm/access/users/u1'],
      ['get', '/sales-crm/access/users/u1/audit'],
      ['put', '/sales-crm/access/users/u1'],
      ['delete', '/sales-crm/access/users/u1'],
      ['get', '/sales-crm/access/users/u1/requests'],
      ['post', '/sales-crm/access/users/u1/preview'],
      ['post', '/sales-crm/access/admin/preview'],
      ['get', '/sales-crm/access/admin/departments'],
      ['get', '/sales-crm/access/admin/departments/d1/preview'],
      ['put', '/sales-crm/access/admin/departments/d1'],
    ];
    it.each(['outsider', 'presales', 'manager', 'sysadmin', 'workspaceOnly'])('%s cannot use any admin route', async (who) => {
      for (const [method, url] of ADMIN_ROUTES) {
        const res = await (http() as any)[method](url).set('x-test-user', who).expect(403);
        expect(res.body.code).toBe('SALES_CRM_ADMIN_REQUIRED');
      }
      expect(authz.update).not.toHaveBeenCalled();
      expect(authz.remove).not.toHaveBeenCalled();
      expect(departments.set).not.toHaveBeenCalled();
    });
    it.each(['admin', 'superadmin'])('%s can use every admin route', async (who) => {
      for (const [method, url] of ADMIN_ROUTES) {
        const res = await (http() as any)[method](url).set('x-test-user', who).send({ mode: 'GRANT', reason: 'ok' });
        expect([200, 201]).toContain(res.status);
      }
      expect(authz.update).toHaveBeenCalledWith(who, 'u1', expect.objectContaining({ mode: 'GRANT' }));
    });
    it('any signed-in user reaches the request routes; the service decides role and scope', async () => {
      await http().post('/sales-crm/access/requests').set('x-test-user', 'outsider').send({ targetUserId: 'u1' }).expect(201);
      expect(requests.create).toHaveBeenCalledWith('outsider', expect.objectContaining({ targetUserId: 'u1' }));
      await http().get('/sales-crm/access/requests/mine').set('x-test-user', 'outsider').expect(200);
      await http().post('/sales-crm/access/requests/r1/cancel').set('x-test-user', 'outsider').send({ reason: 'no' }).expect(201);
      expect(requests.cancel).toHaveBeenCalledWith('outsider', 'r1', 'no');
      await http().post('/sales-crm/access/requests').expect(401);
    });
    it('the catalog lists the nine functions and no user data', async () => {
      const res = await http().get('/sales-crm/access/catalog').set('x-test-user', 'outsider').expect(200);
      expect(res.body.functions).toHaveLength(9);
      expect(res.body.functions.map((f: any) => f.id)).not.toContain('POST_SALES');
    });
    it('a self-service entitlement read works for any signed-in user and is the safe summary', async () => {
      const res = await http().get('/sales-crm/access/me').set('x-test-user', 'outsider').expect(200);
      expect(res.body.hasWorkspaceAccess).toBe(false);
      expect(res.body).not.toHaveProperty('userId');
    });
  });

  it('every LeadsController route is action-guarded except the two narrow workspace collaboration routes', () => {
    const proto = LeadsController.prototype as any;
    const methods = Object.getOwnPropertyNames(proto).filter((m) => m !== 'constructor');
    const workspaceCollaborationMethods = new Set(['addActivity', 'addRequirement']);
    for (const m of methods) {
      const reqs = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, proto[m]) ?? [];
      expect(reqs.some((r: any) => r.actions?.length)).toBe(!workspaceCollaborationMethods.has(m));
    }
    expect((Reflect.getMetadata(SALES_CRM_REQUIREMENTS, LeadsController) ?? []).some((r: any) => r.workspace)).toBe(true);
  });
});

describe('SalesAccessService — record scope from the entitlement', () => {
  const prisma: any = {
    salesCrmLeadAccessGrant: { findMany: jest.fn(async () => []) },
    teamMember: { findMany: jest.fn(async () => [{ userId: 'member-1' }, { userId: 'member-2' }]) },
    team: { findMany: jest.fn(async () => [{ teamLeadId: 'tl' }]) },
    // Only ACTIVE CRM members survive team expansion: member-2 is not (or no longer) a member.
    user: { findMany: jest.fn(async () => [{ id: 'member-1' }]) },
  };
  const service = new SalesAccessService(prisma, { isAdmin: () => false, roleName: () => 'EMPLOYEE' } as any);
  const scope = (user: any) => (service as any).buildScope(user);
  const ent = (userId: string, s: any) => ({ userId, hasWorkspaceAccess: true, scope: s });

  it('fails closed with no entitlement on the request', async () => {
    expect(await scope({ id: 'u' })).toEqual({ id: { in: [] } });
  });
  it('fails closed when the entitlement belongs to someone else', async () => {
    expect(await scope({ id: 'u', salesCrmEntitlement: ent('other', { level: 'COMPANY' }) })).toEqual({ id: { in: [] } });
  });
  it('fails closed without workspace access', async () => {
    expect(await scope({ id: 'u', salesCrmEntitlement: { userId: 'u', hasWorkspaceAccess: false, scope: { level: 'COMPANY' } } })).toEqual({ id: { in: [] } });
  });
  it('COMPANY sees everything', async () => {
    expect(await scope({ id: 'u', salesCrmEntitlement: ent('u', { level: 'COMPANY', departmentIds: [], teamIds: [] }) })).toEqual({});
  });
  it('DEPARTMENT sees own plus the scope departments (Tarun override)', async () => {
    expect(await scope({ id: 'tarun', salesCrmEntitlement: ent('tarun', { level: 'DEPARTMENT', departmentIds: ['sales'], teamIds: [] }) }))
      .toEqual({ OR: [{ ownerId: 'tarun' }, { departmentId: { in: ['sales'] } }] });
  });
  it('TEAM sees records owned by team members and the team lead', async () => {
    expect(await scope({ id: 'tl', salesCrmEntitlement: ent('tl', { level: 'TEAM', departmentIds: [], teamIds: ['t1'] }) }))
      .toEqual({ ownerId: { in: ['tl', 'member-1'] } });
  });
  it('TEAM scope drops people who are not ACTIVE CRM members', async () => {
    await scope({ id: 'tl', salesCrmEntitlement: ent('tl', { level: 'TEAM', departmentIds: [], teamIds: ['t1'] }) });
    expect(prisma.user.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ salesCrmMember: { is: { state: 'ACTIVE' } } }) }));
  });
  it('OWN sees only owned records', async () => {
    expect(await scope({ id: 'e', salesCrmEntitlement: ent('e', { level: 'OWN', departmentIds: [], teamIds: [] }) })).toEqual({ ownerId: 'e' });
  });
});
