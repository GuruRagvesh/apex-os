/**
 * Insights switches over HTTP: GET /api/insights/switches and
 * PATCH /api/insights/switches/:dashboard.
 *
 * The whole AppModule, real JwtAuthGuard and RolesGuard, real logins, and the
 * same global ValidationPipe options as main.ts (whitelist, transform,
 * forbidNonWhitelisted). Runs only against the dedicated isolated integration
 * database (throwaway); switches are turned on here only as part of the test
 * and every switch is off again when the suite ends.
 *
 * Proves:
 *  - Super Admin only: ADMIN, MANAGER, TEAM_LEAD, EMPLOYEE, INTERN, each with
 *    and without the HR flag, get 403 on GET and PATCH; no token gets 401;
 *  - 400 for an unknown dashboard, a non-boolean `enabled`, a missing, short
 *    or long reason, and an extra body field;
 *  - the audit actor is the signed-in user's id;
 *  - off makes each of the ten dashboards answer 404 on the next request, on
 *    makes it answer 200 for a permitted reader.
 */
import * as request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { assertIsolatedDatabase } from '../integration-pg/db-guard';
import { INTEGRATION_DEPARTMENT, INTEGRATION_PASSWORD, INTEGRATION_USERS } from '../helpers/integration-users';

const DASHBOARDS: Array<[key: string, path: string]> = [
  ['attendance', 'attendance/dashboard'],
  ['leave', 'leave/dashboard'],
  ['workday', 'workday/dashboard'],
  ['tickets', 'tickets/dashboard'],
  ['projects', 'projects/dashboard'],
  ['people', 'people/dashboard'],
  ['assets', 'assets/dashboard'],
  ['sales', 'sales/dashboard'],
  ['company', 'company/dashboard'],
  ['dataHealth', 'data-health/dashboard'],
];
const ALL_OFF = Object.fromEntries(DASHBOARDS.map(([k]) => [k, false]));
const REFUSED = ['ADMIN', 'MANAGER', 'TEAM_LEAD', 'EMPLOYEE', 'INTERN'] as const;
const hrEmail = (role: string) => `hr-${role.toLowerCase()}-switches@integration.invalid`;

describe('Insights switches over HTTP (Super Admin only)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const tokens = new Map<string, string>();
  let superId: string;

  const login = async (email: string) => {
    if (tokens.has(email)) return tokens.get(email)!;
    const res = await request(app.getHttpServer()).post('/api/auth/login').send({ email, password: INTEGRATION_PASSWORD }).expect(201);
    tokens.set(email, res.body.accessToken);
    return res.body.accessToken as string;
  };
  const emailFor = (role: string, hr: boolean) =>
    hr ? hrEmail(role) : Object.values(INTEGRATION_USERS).find((u) => u.role === role)!.email;
  const asSuper = async () => `Bearer ${await login(INTEGRATION_USERS.superadmin.email)}`;
  const patch = async (dashboard: string, body: unknown, auth?: string) =>
    request(app.getHttpServer()).patch(`/api/insights/switches/${dashboard}`).set('Authorization', auth ?? (await asSuper())).send(body as object);

  beforeAll(async () => {
    assertIsolatedDatabase(process.env.DATABASE_URL);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    // The same options as main.ts.
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
    prisma = app.get(PrismaService);

    const department = await prisma.department.findUniqueOrThrow({ where: { name: INTEGRATION_DEPARTMENT } });
    const password = await bcrypt.hash(INTEGRATION_PASSWORD, 10);
    for (const role of [...REFUSED, 'SUPER_ADMIN']) {
      const roleRow = await prisma.role.findUniqueOrThrow({ where: { name: role } });
      const data = { name: `Synthetic HR ${role}`, roleId: roleRow.id, departmentId: department.id, password, isActive: true, mustChangePassword: false, isHR: true };
      await prisma.user.upsert({ where: { email: hrEmail(role) }, update: data, create: { email: hrEmail(role), ...data } as any });
    }
    superId = (await prisma.user.findUniqueOrThrow({ where: { email: INTEGRATION_USERS.superadmin.email } })).id;
    await prisma.appSetting.deleteMany({ where: { key: 'insights' } });
    await prisma.operationalEvent.deleteMany({ where: { action: 'INSIGHTS_SWITCH_CHANGED' } });
  });

  afterAll(async () => {
    // Leave every switch off.
    await prisma.appSetting.upsert({ where: { key: 'insights' }, update: { value: ALL_OFF }, create: { key: 'insights', value: ALL_OFF } });
    // Their sign-ins are in the audit trail (RESTRICT), so they are deactivated, not deleted.
    await prisma.user.updateMany({ where: { email: { in: [...REFUSED, 'SUPER_ADMIN'].map(hrEmail) } }, data: { isActive: false } });
    await app.close();
  });

  describe('refusal', () => {
    it('no token: 401 on GET and PATCH', async () => {
      await request(app.getHttpServer()).get('/api/insights/switches').expect(401);
      await request(app.getHttpServer()).patch('/api/insights/switches/people').send({ enabled: true, reason: 'abc' }).expect(401);
    });

    it('a bad token: 401', async () => {
      await request(app.getHttpServer()).get('/api/insights/switches').set('Authorization', 'Bearer not-a-token').expect(401);
    });

    for (const role of REFUSED) {
      for (const hr of [false, true]) {
        it(`${role}${hr ? ' with the HR flag' : ''}: 403 on GET and PATCH, nothing written`, async () => {
          const auth = `Bearer ${await login(emailFor(role, hr))}`;
          const get = await request(app.getHttpServer()).get('/api/insights/switches').set('Authorization', auth);
          expect(get.status).toBe(403);
          expect(get.body.dashboards).toBeUndefined();
          const res = await patch('people', { enabled: true, reason: 'should be refused' }, auth);
          expect(res.status).toBe(403);
          // Refused before validation: an invalid body is still 403, not 400.
          expect((await patch('foo', { enabled: 'x' }, auth)).status).toBe(403);
          expect(await prisma.appSetting.findUnique({ where: { key: 'insights' } })).toBeNull();
          expect(await prisma.operationalEvent.count({ where: { action: 'INSIGHTS_SWITCH_CHANGED' } })).toBe(0);
        });
      }
    }

    it('SUPER_ADMIN (with or without HR): 200 on GET, ten rows all off, no-store', async () => {
      for (const email of [INTEGRATION_USERS.superadmin.email, hrEmail('SUPER_ADMIN')]) {
        const res = await request(app.getHttpServer()).get('/api/insights/switches').set('Authorization', `Bearer ${await login(email)}`).expect(200);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.body.canChange).toBe(true);
        expect(res.body.dashboards.map((d: any) => d.key).sort()).toEqual(DASHBOARDS.map(([k]) => k).sort());
        expect(res.body.dashboards.every((d: any) => d.on === false && d.lastChange === null)).toBe(true);
      }
    });
  });

  describe('validation (400, nothing written)', () => {
    it.each(['foo', '__proto__', 'Attendance', 'data-health'])('unknown dashboard %p', async (dashboard) => {
      expect((await patch(dashboard, { enabled: true, reason: 'valid reason' })).status).toBe(400);
    });

    it.each([
      ['enabled "true"', { enabled: 'true', reason: 'valid reason' }],
      ['enabled 1', { enabled: 1, reason: 'valid reason' }],
      ['reason missing', { enabled: true }],
      ['reason too short', { enabled: true, reason: ' ab ' }],
      ['reason too long', { enabled: true, reason: 'x'.repeat(501) }],
      ['an extra field', { enabled: true, reason: 'valid reason', people: true }],
    ])('body with %s', async (_label, body) => {
      expect((await patch('people', body)).status).toBe(400);
    });

    afterAll(async () => {
      expect(await prisma.appSetting.findUnique({ where: { key: 'insights' } })).toBeNull();
      expect(await prisma.operationalEvent.count({ where: { action: 'INSIGHTS_SWITCH_CHANGED' } })).toBe(0);
    });
  });

  describe('a change', () => {
    it('saves, records the signed-in user as actor, and the GET shows who, when and why', async () => {
      const res = await patch('sales', { enabled: true, reason: '  Sales review  ' });
      expect(res.status).toBe(200);
      expect(res.body.dashboards.find((d: any) => d.key === 'sales')).toMatchObject({ on: true, lastChange: { byId: superId, byName: INTEGRATION_USERS.superadmin.name, reason: 'Sales review' } });
      const event = await prisma.operationalEvent.findFirstOrThrow({ where: { action: 'INSIGHTS_SWITCH_CHANGED', entityId: 'insights.sales' } });
      expect(event).toMatchObject({ actorId: superId, entityType: 'AppSetting', fromState: 'false', toState: 'true' });
      expect((await patch('sales', { enabled: false, reason: 'Sales review done' })).status).toBe(200);
      const setting = await prisma.appSetting.findUniqueOrThrow({ where: { key: 'insights' } });
      expect(setting.value).toEqual(ALL_OFF);
      expect(setting.updatedBy).toBe(superId);
    });
  });

  describe('off is 404 on the next request, on is 200, for all ten dashboards', () => {
    for (const [key, path] of DASHBOARDS) {
      it(key, async () => {
        const auth = await asSuper();
        const read = () => request(app.getHttpServer()).get(`/api/insights/${path}`).set('Authorization', auth);
        expect((await read()).status).toBe(404);
        expect((await patch(key, { enabled: true, reason: `turn ${key} on for the test` })).status).toBe(200);
        const on = await read();
        expect(on.status).toBe(200);
        expect((await patch(key, { enabled: false, reason: `turn ${key} off again` })).status).toBe(200);
        expect((await read()).status).toBe(404);
      });
    }

    afterAll(async () => {
      const setting = await prisma.appSetting.findUniqueOrThrow({ where: { key: 'insights' } });
      expect(setting.value).toEqual(ALL_OFF);
    });
  });
});
