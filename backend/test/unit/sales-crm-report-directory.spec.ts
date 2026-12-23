/**
 * Analytics and Reports directory (2026-12-08): per-user likes, pins and hidden items, the authorised item list, built-in delete
 * refusal, and direct API calls through the real SalesCrmAccessGuard. Only the JWT check (a header stub) and the data layer (an
 * in-memory AppSetting table whose CRM tables throw if touched) are replaced.
 */
import { CanActivate, ExecutionContext, INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { PrismaService } from '../../src/prisma/prisma.service';
import { SalesCrmAccessGuard } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { EntitlementProfileInput, EntitlementUserInput, evaluateSalesCrmEntitlement } from '../../src/modules/business/sales-crm/access/sales-crm-entitlement';
import { ReportDirectoryController } from '../../src/modules/business/sales-crm/dashboard/report-directory.controller';
import { ReportDirectoryService } from '../../src/modules/business/sales-crm/dashboard/report-directory.service';
import { ANALYTICS_REPORTS } from '../../src/modules/business/sales-crm/dashboard/analytics-reports';
import {
  ALL_DIRECTORY_IDS,
  DIRECTORY_ANALYTICS_PAGES,
  applyPreferenceChange,
  authorisedDirectoryItems,
  directoryPreferenceKey,
  readPreferences,
  visiblePreferences,
} from '../../src/modules/business/sales-crm/dashboard/report-directory';

const MANAGER_ACTIONS = ['crm.workspace.open', 'dashboard.analytics.view', 'dashboard.reports.view', 'dashboard.revenue.view', 'trainers.view'];

describe('directory rules (pure)', () => {
  it('lists the 13 reports and the analytics pages the actions open, all built in with nothing editable', () => {
    const items = authorisedDirectoryItems(MANAGER_ACTIONS, 'm1');
    expect(items.filter((item) => item.kind === 'report').map((item) => item.key)).toEqual(ANALYTICS_REPORTS.map((report) => report.slug));
    expect(items.filter((item) => item.kind === 'analytics').map((item) => item.key)).toEqual(DIRECTORY_ANALYTICS_PAGES.map((page) => page.section));
    for (const item of items) {
      expect(item).toMatchObject({ builtIn: true, ownerId: null, canEdit: false, canDelete: false, canShare: false, canSchedule: false });
      expect(ALL_DIRECTORY_IDS.has(item.id)).toBe(true);
    }
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
  });

  it('leaves out analytics pages whose own action is missing', () => {
    const ids = authorisedDirectoryItems(['crm.workspace.open', 'dashboard.analytics.view', 'dashboard.reports.view'], 'm1').map((item) => item.id);
    expect(ids).not.toContain('analytics:revenue');
    expect(ids).not.toContain('analytics:trainers');
    expect(ids).toContain('analytics:overview');
  });

  it.each([[[]], [['crm.workspace.open']], [['crm.workspace.open', 'dashboard.analytics.view']]])('gives nothing without the directory actions (%j)', (actions) => {
    expect(authorisedDirectoryItems(actions, 'x')).toEqual([]);
  });

  it('reads stored values defensively: unknown ids, duplicates and malformed values are dropped', () => {
    expect(readPreferences(null)).toEqual({ liked: [], pinned: [], hidden: [] });
    expect(readPreferences('junk')).toEqual({ liked: [], pinned: [], hidden: [] });
    expect(readPreferences({ liked: ['report:activity', 'report:activity', 'report:nope', 7], pinned: 'x', hidden: ['analytics:revenue'] }))
      .toEqual({ liked: ['report:activity'], pinned: [], hidden: ['analytics:revenue'] });
  });

  it('applies set and clear changes only to the named ids', () => {
    const start = { liked: ['report:activity'], pinned: ['report:sources'], hidden: [] };
    expect(applyPreferenceChange(start, ['report:sources', 'report:activity'], { liked: true })).toEqual({ liked: ['report:activity', 'report:sources'], pinned: ['report:sources'], hidden: [] });
    expect(applyPreferenceChange(start, ['report:activity'], { liked: false, pinned: true })).toEqual({ liked: [], pinned: ['report:sources', 'report:activity'], hidden: [] });
    expect(start.liked).toEqual(['report:activity']);
  });

  it('the browser lists the same analytics pages, in the same order, under the same titles and actions', () => {
    const root = require('path').join(__dirname, '../../../platforms/business/sales-crm/dashboard/frontend/lib');
    const read = (file: string) => require('fs').readFileSync(require('path').join(root, file), 'utf8') as string;
    const pages = [...read('report-catalogue.ts').matchAll(/\{ section: "([^"]+)", title: "([^"]+)"/g)].map((m) => [m[1], m[2]]);
    expect(pages).toEqual(DIRECTORY_ANALYTICS_PAGES.map((page) => [page.section, page.title]));
    const access = read('dashboard-access.ts');
    for (const page of DIRECTORY_ANALYTICS_PAGES) expect(access).toContain(`${page.section.includes('-') ? `"${page.section}"` : page.section}: "${page.action}"`);
  });

  it('shows only preferences for items the person may open now', () => {
    const items = authorisedDirectoryItems(['crm.workspace.open', 'dashboard.analytics.view', 'dashboard.reports.view'], 'm1');
    expect(visiblePreferences({ liked: ['analytics:revenue', 'report:activity'], pinned: [], hidden: [] }, items).liked).toEqual(['report:activity']);
  });
});

// ── Direct API calls ────────────────────────────────────────────────────────

const base = (over: Partial<EntitlementUserInput>): EntitlementUserInput => ({
  id: 'x', roleName: 'EMPLOYEE', departmentId: 'dept-sales', isActive: true, employmentState: 'ACTIVE',
  accessEndsAt: null, isSystemAccount: false, crmMember: true, departmentDefaultAccess: true, currentEmploymentPeriodId: 'p1', ...over,
});
const grant = (functions: string[]): EntitlementProfileInput => ({
  mode: 'DERIVED', startsAt: null, expiresAt: null, scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], functions: functions as any,
  actionOverrides: [], reason: 'test', endedAt: null, employmentPeriodId: 'p1', version: 1,
});
const overrides = (actionOverrides: EntitlementProfileInput['actionOverrides']): EntitlementProfileInput => ({ ...grant(['LEADERSHIP']), mode: 'GRANT', actionOverrides });

const people: Record<string, { user: EntitlementUserInput; profile: EntitlementProfileInput | null }> = {
  employee: { user: base({ id: 'employee' }), profile: grant(['SALES']) },
  leader: { user: base({ id: 'leader' }), profile: grant(['LEADERSHIP']) },
  teamLead: { user: base({ id: 'teamLead', roleName: 'TEAM_LEAD' }), profile: grant(['LEADERSHIP']) },
  denied: { user: base({ id: 'denied' }), profile: overrides([{ action: 'dashboard.reports.view', effect: 'DENY' }] as any) },
  outsider: { user: base({ id: 'outsider', crmMember: false }), profile: null },
  sourcing: { user: base({ id: 'sourcing' }), profile: grant(['SOURCING']) },
  manager: { user: base({ id: 'manager', roleName: 'MANAGER' }), profile: grant(['LEADERSHIP']) },
  manager2: { user: base({ id: 'manager2', roleName: 'MANAGER' }), profile: grant(['LEADERSHIP']) },
  admin: { user: base({ id: 'admin', roleName: 'ADMIN' }), profile: null },
  superadmin: { user: base({ id: 'superadmin', roleName: 'SUPER_ADMIN' }), profile: null },
};

class HeaderJwtGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const id = req.headers['x-test-user'];
    if (!id || !people[id]) throw new UnauthorizedException();
    req.user = { id, role: { name: people[id].user.roleName } };
    return true;
  }
}

/** An AppSetting table in memory. Any other model access fails the test: a preference or delete must never reach CRM data. */
function fakePrisma() {
  const rows = new Map<string, { key: string; value: unknown; updatedBy: string | null }>();
  const touched: string[] = [];
  const appSetting = {
    findUnique: jest.fn(async ({ where }: any) => rows.get(where.key) ?? null),
    upsert: jest.fn(async ({ where, create, update }: any) => {
      const existing = rows.get(where.key);
      const row = existing ? { ...existing, ...update } : { ...create };
      rows.set(where.key, row);
      return row;
    }),
  };
  const client: any = new Proxy({ appSetting, $transaction: async (fn: any) => fn(client) }, {
    get(target: any, prop: string) {
      if (prop in target) return target[prop];
      if (typeof prop === 'string' && !prop.startsWith('$') && prop !== 'then') touched.push(prop);
      return new Proxy({}, { get: () => () => { throw new Error(`CRM table ${String(prop)} must not be touched`); } });
    },
  });
  return { client, rows, touched, appSetting };
}

describe('Analytics and Reports directory — direct API', () => {
  let app: INestApplication;
  let db: ReturnType<typeof fakePrisma>;
  const authz = {
    snapshot: jest.fn(async (id: string) => evaluateSalesCrmEntitlement(people[id].user, people[id].profile, { managedDepartmentIds: [], ledTeamIds: [] }, new Date())),
  };

  beforeAll(async () => {
    db = fakePrisma();
    const moduleRef = await Test.createTestingModule({
      controllers: [ReportDirectoryController],
      providers: [ReportDirectoryService, SalesCrmAccessGuard, { provide: PrismaService, useValue: db.client }, { provide: SalesCrmAuthorizationService, useValue: authz }],
    }).overrideGuard(JwtAuthGuard).useClass(HeaderJwtGuard).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => { db.rows.clear(); db.touched.length = 0; jest.clearAllMocks(); });

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({
    get: () => http().get('/sales-crm/analytics/directory').set('x-test-user', who),
    patch: (body: unknown) => http().patch('/sales-crm/analytics/directory/preferences').set('x-test-user', who).send(body as object),
    remove: (body: unknown) => http().post('/sales-crm/analytics/directory/delete').set('x-test-user', who).send(body as object),
  });

  // Sales Reports is for everyone with Sales CRM access; an Admin can still remove it for one person, and non-members stay out.
  it.each(['denied', 'outsider'])('%s is refused on every route, and nothing is written', async (who) => {
    expect((await as(who).get()).status).toBe(403);
    expect((await as(who).patch({ ids: ['report:activity'], liked: true })).status).toBe(403);
    expect((await as(who).remove({ ids: ['report:activity'] })).status).toBe(403);
    expect(db.appSetting.upsert).not.toHaveBeenCalled();
  });

  // The analytics pages need the team Dashboard's action, also for a person whose function reads Trainers.
  it.each(['employee', 'leader', 'sourcing'])('%s sees every report and no analytics page', async (who) => {
    const res = await as(who).get();
    expect(res.status).toBe(200);
    expect(res.body.items.map((item: any) => item.id)).toEqual(ANALYTICS_REPORTS.map((report) => `report:${report.slug}`));
    expect((await as(who).patch({ ids: ['analytics:trainers'], liked: true })).status).toBe(403);
  });

  it.each(['employee', 'teamLead', 'manager', 'admin', 'superadmin'])('%s opens the directory', async (who) => {
    const res = await as(who).get();
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThanOrEqual(ANALYTICS_REPORTS.length);
    expect(res.body.preferences).toEqual({ liked: [], pinned: [], hidden: [] });
  });

  it('likes, pins, hides and restores, persisted under the caller\'s own key only', async () => {
    let res = await as('manager').patch({ ids: ['report:activity', 'analytics:overview'], liked: true });
    expect(res.status).toBe(200);
    expect(res.body.preferences.liked).toEqual(['report:activity', 'analytics:overview']);
    res = await as('manager').patch({ ids: ['report:activity'], pinned: true });
    res = await as('manager').patch({ ids: ['report:sources'], hidden: true });
    expect(res.body.preferences).toEqual({ liked: ['report:activity', 'analytics:overview'], pinned: ['report:activity'], hidden: ['report:sources'] });
    res = await as('manager').patch({ ids: ['analytics:overview'], liked: false });
    res = await as('manager').patch({ ids: ['report:sources'], hidden: false });
    expect(res.body.preferences).toEqual({ liked: ['report:activity'], pinned: ['report:activity'], hidden: [] });

    // A later session reads the same state back.
    expect((await as('manager').get()).body.preferences).toEqual({ liked: ['report:activity'], pinned: ['report:activity'], hidden: [] });
    // Another person's directory is untouched.
    expect((await as('manager2').get()).body.preferences).toEqual({ liked: [], pinned: [], hidden: [] });
    expect([...db.rows.keys()]).toEqual([directoryPreferenceKey('manager')]);
    expect(db.touched).toEqual([]);
  });

  it('refuses unknown or unauthorised ids before writing anything', async () => {
    expect((await as('manager').patch({ ids: ['report:nope'], liked: true })).status).toBe(403);
    expect((await as('manager').patch({ ids: ['report:activity', 'lead:123'], pinned: true })).status).toBe(403);
    expect(db.appSetting.upsert).not.toHaveBeenCalled();
  });

  it('validates the body: ids required, a state required, no extra fields', async () => {
    expect((await as('manager').patch({ liked: true })).status).toBe(400);
    expect((await as('manager').patch({ ids: [], liked: true })).status).toBe(400);
    expect((await as('manager').patch({ ids: ['report:activity'] })).status).toBe(400);
    expect((await as('manager').patch({ ids: ['report:activity'], liked: 'yes' })).status).toBe(400);
    expect((await as('manager').patch({ ids: ['report:activity'], liked: true, userId: 'manager2' })).status).toBe(400);
    expect(db.appSetting.upsert).not.toHaveBeenCalled();
  });

  it('never deletes a built-in report or analytics page and never touches CRM records', async () => {
    for (const who of ['manager', 'admin', 'superadmin']) {
      const res = await as(who).remove({ ids: ['report:activity', 'analytics:overview'] });
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/Built-in reports and analytics pages cannot be deleted/);
    }
    expect((await as('manager').remove({ ids: ['lead:abc'] })).status).toBe(403);
    expect(db.appSetting.upsert).not.toHaveBeenCalled();
    expect(db.touched).toEqual([]);
  });
});
