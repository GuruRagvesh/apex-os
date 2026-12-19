/**
 * WP-20 S3: Sales CRM notifications against real PostgreSQL (disposable local database only).
 *   B-PG1 concurrent identical lead creates: one lead and one notification per recipient
 *   B-PG2 reassignment out of the recipient's scope hides the row from list and count
 *   B-PG3 removing workspace access hides every CRM row; restoring it brings eligible rows back
 *   B-PG4 pending-push selection excludes CRM rows; historical and import rows never create Apex notifications
 *   B-PG5 a forced rollback after the notification is persisted leaves neither table with a row
 *   B-PG6 visibility filtering is bounded for 50 rows
 * Each protection also has a control that shows what happens without it.
 */
jest.mock('web-push', () => ({ setVapidDetails: jest.fn(), sendNotification: jest.fn() }));

import { Test } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { PrismaService, excludeSystemAccounts, retryReadOnDroppedConnection } from '../../src/prisma/prisma.service';
import { CommonModule } from '../../src/common/common.module';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { SalesAccessService } from '../../src/common/services/sales-access.service';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { SalesCrmAuditService } from '../../src/modules/business/sales-crm/common/sales-crm-audit.service';
import { SalesCrmEventsService } from '../../src/modules/business/sales-crm/common/sales-crm-events.service';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { SalesCrmNotificationService } from '../../src/modules/business/sales-crm/common/sales-crm-notification.service';
import { SalesCrmNotificationVisibilityProvider } from '../../src/modules/business/sales-crm/common/sales-crm-notification-visibility.provider';
import { SalesCrmRealtimeService } from '../../src/modules/business/sales-crm/common/sales-crm-realtime.service';
import { SalesCrmRecipientResolverService } from '../../src/modules/business/sales-crm/common/sales-crm-recipient-resolver.service';
import { LeadsService } from '../../src/modules/business/sales-crm/leads.service';
import { LeadAccessPolicy } from '../../src/modules/business/sales-crm/leads/lead-access.policy';
import { LeadOwnershipRecorder } from '../../src/modules/business/sales-crm/leads/lead-ownership.recorder';
import { NotificationsModule } from '../../src/modules/operations/notifications/notifications.module';
import { NotificationsService } from '../../src/modules/operations/notifications/notifications.service';
import { PushNotificationService } from '../../src/modules/operations/notifications/push-notification.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const ADMIN = 'u-s20-admin';
const OWNER = 'u-s20-owner';
const OTHER = 'u-s20-other';
const DEPT = 'd-s20';

async function requestUser(prisma: PrismaService, authz: SalesCrmAuthorizationService, id: string) {
  const row = await prisma.user.findUniqueOrThrow({ where: { id }, select: { id: true, name: true, departmentId: true, role: { select: { name: true } } } });
  return { ...row, salesCrmEntitlement: await authz.snapshot(id) };
}

describe('S20 Sales CRM notification visibility (PostgreSQL)', () => {
  let prismaA: PrismaService;
  let prismaB: PrismaService;
  let prismaC: PrismaService;
  const gateway = { emitSalesCrmChanged: jest.fn() };
  let capturing = false;
  let sql: string[] = [];
  // Prisma reports query events asynchronously, so an event can arrive after the work that sent it has
  // finished. A marker query is sent and its own event awaited before a window opens and before it closes;
  // events arrive in order, so every statement of the work is then counted in its own window.
  let markerSeen: (() => void) | null = null;
  const flushQueryEvents = async () => {
    const seen = new Promise<void>((resolve) => { markerSeen = resolve; });
    await (prismaC as any).$queryRawUnsafe(`SELECT 'S20-MARK' AS marker`);
    await seen;
    markerSeen = null;
  };

  const build = (prisma: PrismaService) => {
    const policyAccess = new AccessPolicyService(prisma);
    const salesAccess = new SalesAccessService(prisma, policyAccess);
    const authz = new SalesCrmAuthorizationService(prisma, { now: () => new Date(), companyTimezone: () => 'Asia/Kolkata' } as any, { create: jest.fn() } as any, { sendEmail: jest.fn() } as any);
    const notifications = new SalesCrmNotificationService(new SalesCrmRealtimeService(gateway as any));
    const events = new SalesCrmEventsService(new SalesCrmAuditService(prisma), new SalesCrmRecipientResolverService(authz, salesAccess), notifications);
    const leads = new LeadsService(prisma, salesAccess, policyAccess, { log: jest.fn(async () => undefined) } as any, new LeadAccessPolicy(policyAccess), events, new LeadOwnershipRecorder(), { assertEligible: jest.fn(async () => undefined) } as any, new SalesCrmIdempotencyService(prisma));
    const provider = new SalesCrmNotificationVisibilityProvider(prisma, authz, salesAccess);
    const registry: any[] = [provider];
    const bell = new NotificationsService(prisma, {} as any, registry as any);
    const control = new NotificationsService(prisma, {} as any); // the same service with no filter registered
    return { policyAccess, salesAccess, authz, notifications, events, leads, provider, bell, control };
  };
  let A: ReturnType<typeof build>;
  let B: ReturnType<typeof build>;
  let C: ReturnType<typeof build>;

  const n = async (sql: string) => Number((await prismaA.$queryRawUnsafe<Array<{ n: bigint }>>(sql))[0].n);
  const crmApex = (userId = OWNER) => n(`SELECT count(*) AS n FROM notifications WHERE "userId" = '${userId}' AND "entityType" = 'sales_crm'`);
  const crmRows = (userId = OWNER) => n(`SELECT count(*) AS n FROM sales_crm_notifications WHERE "targetUserId" = '${userId}'`);
  const clearNotifications = async () => { await prismaA.$executeRawUnsafe(`DELETE FROM notifications`); await prismaA.$executeRawUnsafe(`DELETE FROM sales_crm_notifications`); };
  let phone = 20000;
  const dto = (over: Record<string, any> = {}) => ({ company: `S20 Co ${++phone}`, poc: 'Asha', email: `a${phone}@s20.invalid`, phone: `+91 9${phone}0000`.slice(0, 15), ownerId: OWNER, ...over });
  const asAdmin = (a = A, prisma = prismaA) => requestUser(prisma, a.authz, ADMIN);
  const createLead = async (over: Record<string, any> = {}) => (await A.leads.create(dto(over) as any, await asAdmin())) as any;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prismaA = new PrismaService();
    prismaB = new PrismaService();
    await prismaA.$connect();
    await prismaB.$connect();
    await assertServerIdentity(prismaA as any);
    A = build(prismaA);
    B = build(prismaB);
    // A client that reports every SQL statement it sends, with the same middleware PrismaService installs.
    prismaC = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] }) as any;
    (prismaC as any).$on('query', (event: { query: string }) => {
      if (event.query.includes('S20-MARK')) { markerSeen?.(); return; }
      if (capturing) sql.push(event.query);
    });
    (prismaC as any).$use(retryReadOnDroppedConnection);
    (prismaC as any).$use(excludeSystemAccounts);
    C = build(prismaC);

    await prismaA.$executeRawUnsafe(`TRUNCATE TABLE users, roles, departments, sales_crm_idempotency_keys RESTART IDENTITY CASCADE`);
    await prismaA.role.createMany({ data: [{ id: 'r-s20-admin', name: 'ADMIN', level: 1 }, { id: 'r-s20-emp', name: 'EMPLOYEE', level: 4 }] as any });
    await prismaA.department.create({ data: { id: DEPT, name: 'S20 Sales' } });
    for (const [id, roleId] of [[ADMIN, 'r-s20-admin'], [OWNER, 'r-s20-emp'], [OTHER, 'r-s20-emp']]) {
      await prismaA.user.create({ data: { id, roleId, name: id, email: `${id}@integration.invalid`, password: 'x', currentStatus: 'OFFLINE', departmentId: DEPT } as any });
    }
    await prismaA.salesCrmMember.createMany({
      data: [ADMIN, OWNER, OTHER].map((userId) => ({ userId, state: 'ACTIVE' as const, departmentId: DEPT })),
    });
    for (const id of [OWNER, OTHER]) {
      await prismaA.salesCrmAccessProfile.create({ data: { userId: id, mode: 'GRANT', createdById: ADMIN, updatedById: ADMIN, functions: { create: [{ function: 'PRE_SALES' }] } } as any });
    }
  });

  afterAll(async () => {
    delete process.env.SALES_CRM_PUSH_ENABLED;
    await prismaA?.$disconnect();
    await prismaB?.$disconnect();
    await prismaC?.$disconnect();
  });

  beforeEach(async () => {
    await clearNotifications();
    await prismaA.salesCrmAccessProfile.update({ where: { userId: OWNER }, data: { mode: 'GRANT' } });
  });

  it('B-PG1 concurrent identical creates on two connections: one lead, one notification per recipient', async () => {
    const body = dto({ company: 'S20 Concurrent Co' });
    const [first, second] = await Promise.all([
      A.leads.create(body as any, await asAdmin(), 's20-concurrent-key-1') as Promise<any>,
      B.leads.create(body as any, await asAdmin(B, prismaB), 's20-concurrent-key-1') as Promise<any>,
    ]);
    expect(second.id).toBe(first.id);
    expect(await n(`SELECT count(*) AS n FROM sales_leads WHERE company = 'S20 Concurrent Co'`)).toBe(1);
    expect(await crmRows(OWNER)).toBe(1);
    expect(await crmApex(OWNER)).toBe(1);
    // 18 Dec 2026 (owner): an administrator who made a lead change also gets one copy in their bell (no popup).
    expect(await crmRows(ADMIN)).toBe(1);
    expect(await n(`SELECT count(*) AS n FROM sales_crm_notifications WHERE "eventType" = 'lead.created'`)).toBe(2);
  });

  it('B-PG1 control: the unique indexes are what stops a second row for the same event and recipient', async () => {
    const lead = await createLead();
    const row = await prismaA.salesCrmNotification.findFirstOrThrow({ where: { targetUserId: OWNER } });
    await expect(prismaA.salesCrmNotification.create({ data: { sourceEventId: row.sourceEventId, targetUserId: OWNER, eventType: 'lead.created', entityType: 'lead', entityId: lead.id, title: 'x', message: 'y' } })).rejects.toMatchObject({ code: 'P2002' });
    await expect(prismaA.notification.create({ data: { userId: OWNER, title: 'x', message: 'y', dedupeKey: row.sourceEventId } })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('B-PG2 reassigning the lead out of the recipient scope hides the row from list and count; it returns when the scope does', async () => {
    const lead = await createLead();
    expect((await A.bell.findByUser(OWNER)).map((r) => r.entityType)).toEqual(['sales_crm']);
    expect(await A.bell.getUnreadCount(OWNER)).toEqual({ count: 1 });

    await prismaA.lead.update({ where: { id: lead.id }, data: { ownerId: OTHER } });
    expect(await A.bell.findByUser(OWNER)).toEqual([]);
    expect(await A.bell.getUnreadCount(OWNER)).toEqual({ count: 0 });
    // Control: without a registered filter the same row is still listed, so the filter is what hides it.
    expect(await A.control.findByUser(OWNER)).toHaveLength(1);
    expect(await A.control.getUnreadCount(OWNER)).toEqual({ count: 1 });
    // The row itself is untouched.
    expect(await crmApex(OWNER)).toBe(1);

    await prismaA.lead.update({ where: { id: lead.id }, data: { ownerId: OWNER } });
    expect(await A.bell.findByUser(OWNER)).toHaveLength(1);
    // An archived lead is gone for everyone.
    await prismaA.lead.update({ where: { id: lead.id }, data: { deletedAt: new Date() } });
    expect(await A.bell.getUnreadCount(OWNER)).toEqual({ count: 0 });
  });

  it('B-PG3 removing workspace access hides all CRM rows and keeps non-CRM rows; restoring access shows eligible rows again', async () => {
    await createLead(); await createLead();
    await prismaA.notification.create({ data: { userId: OWNER, title: 'Plain', message: 'Not CRM' } });
    expect(await A.bell.getUnreadCount(OWNER)).toEqual({ count: 3 });

    await prismaA.salesCrmAccessProfile.update({ where: { userId: OWNER }, data: { mode: 'DENY' } });
    expect((await A.bell.findByUser(OWNER)).map((r) => r.title)).toEqual(['Plain']);
    expect(await A.bell.getUnreadCount(OWNER)).toEqual({ count: 1 });
    expect(await A.control.getUnreadCount(OWNER)).toEqual({ count: 3 }); // control

    await prismaA.salesCrmAccessProfile.update({ where: { userId: OWNER }, data: { mode: 'GRANT' } });
    expect(await A.bell.findByUser(OWNER)).toHaveLength(3);
    expect(await A.bell.getUnreadCount(OWNER)).toEqual({ count: 3 });
  });

  it('B-PG4 pending push skips CRM rows (control: the flag admits them); historical and import paths create no Apex notification', async () => {
    await createLead();
    const plain = await prismaA.notification.create({ data: { userId: OWNER, title: 'Plain', message: 'Not CRM' } });
    const crm = await prismaA.notification.findFirstOrThrow({ where: { entityType: 'sales_crm', userId: OWNER } });
    // The administrator who created the lead has their own copy too (18 Dec 2026).
    const own = await prismaA.notification.findFirstOrThrow({ where: { entityType: 'sales_crm', userId: ADMIN } });
    const push = new PushNotificationService(prismaA, { get: (key: string) => ({ VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv' } as any)[key] } as any, { now: () => new Date(), companyTimezone: () => 'Asia/Kolkata' } as any);
    const deliver = jest.spyOn(push, 'deliver').mockResolvedValue(true as any);
    delete process.env.SALES_CRM_PUSH_ENABLED;
    await push.deliverPending();
    expect(deliver.mock.calls.map(([row]: any) => row.id)).toEqual([plain.id]);
    deliver.mockClear();
    try {
      process.env.SALES_CRM_PUSH_ENABLED = 'true';
      await push.deliverPending();
      expect(deliver.mock.calls.map(([row]: any) => row.id).sort()).toEqual([plain.id, crm.id, own.id].sort());
    } finally { delete process.env.SALES_CRM_PUSH_ENABLED; }

    const before = await crmApex(OWNER);
    const batch = await prismaA.salesCrmMigrationBatch.create({ data: { mode: 'DRY_RUN', sourceSnapshotLabel: 's20', sourceManifest: {}, operatorId: ADMIN } });
    await A.notifications.persistHistorical(prismaA as any, { targetUserId: OWNER, eventType: 'lead.created', entityType: 'lead', entityId: 'old-lead', title: 'Old', message: 'Old', legacyId: 'legacy-s20-1', migrationBatchId: batch.id } as any);
    await A.leads.create(dto({ company: 'S20 Imported Co' }) as any, await asAdmin(), undefined, { suppressEvents: true });
    expect(await crmApex(OWNER)).toBe(before);
    expect(await n(`SELECT count(*) AS n FROM sales_crm_notifications WHERE "legacyId" = 'legacy-s20-1' AND "sourceEventId" IS NULL`)).toBe(1);
    expect(await n(`SELECT count(*) AS n FROM sales_crm_notifications WHERE "targetUserId" = '${OWNER}'`)).toBe(2); // the live one and the historical one
    // The historical CRM row has no bell row, so it can never be listed or counted.
    expect(await A.bell.getUnreadCount(OWNER)).toEqual({ count: 2 }); // lead.created live row + Plain
  });

  it('B-PG5 a forced failure after the notification is persisted rolls back the audit, CRM and Apex rows together', async () => {
    const lead = await prismaA.lead.create({ data: { ownerId: OWNER, departmentId: DEPT, company: 'S20 Rollback Co', poc: 'Ravi', email: 'r@s20.invalid', phone: '+91 97000 00001', createdById: OWNER } as any });
    const audits = () => n(`SELECT count(*) AS n FROM activity_logs WHERE action = 'crm.lead.created'`);
    const auditsBefore = await audits();
    await expect(prismaA.$transaction(async (tx) => {
      const envelopes = await A.events.record(tx, { eventType: 'lead.created', aggregateId: lead.id, actorId: ADMIN, leadId: lead.id });
      expect(envelopes.some((e) => e.notificationId)).toBe(true); // it really was persisted inside the transaction
      throw new Error('forced failure after persistence');
    })).rejects.toThrow('forced failure');
    expect(await crmRows(OWNER)).toBe(0);
    expect(await crmApex(OWNER)).toBe(0);
    expect(await audits()).toBe(auditsBefore);
    // Control: the same transaction without the failure does leave all three.
    await prismaA.$transaction((tx) => A.events.record(tx, { eventType: 'lead.created', aggregateId: lead.id, actorId: ADMIN, leadId: lead.id }));
    expect(await crmRows(OWNER)).toBe(1);
    expect(await crmApex(OWNER)).toBe(1);
    expect(await audits()).toBe(auditsBefore + 1);
  });

  it('B-PG6 real SQL: the filter costs a fixed number of statements, flat from 50 to 100 rows, and never one per row', async () => {
    const seed = async (from: number, to: number) => {
      for (let i = from; i < to; i++) {
        const lead = await prismaA.lead.create({ data: { ownerId: OWNER, departmentId: DEPT, company: `S20 Bulk ${i}`, poc: 'P', email: `b${i}@s20.invalid`, phone: `+91 96000 ${String(10000 + i)}`, createdById: OWNER } as any });
        await prismaA.$transaction((tx) => A.events.record(tx, { eventType: 'lead.created', aggregateId: lead.id, actorId: ADMIN, leadId: lead.id }));
      }
    };
    // Every statement the application sends, as Prisma reports it. Only the marker queries are excluded.
    const sqlOf = async (work: () => Promise<unknown>) => {
      await flushQueryEvents();
      sql = [];
      capturing = true;
      try { await work(); await flushQueryEvents(); } finally { capturing = false; }
      return [...sql];
    };
    const SNAPSHOT_TABLES = ['"users"', '"roles"', '"departments"', '"sales_crm_access_profiles"', '"sales_crm_access_functions"', '"sales_crm_scope_departments"', '"sales_crm_scope_teams"', '"sales_crm_action_overrides"', '"employment_periods"', '"sales_crm_members"'];
    const table = (statement: string) => (statement.match(/FROM "public"\.("[a-z_]+")/) ?? [])[1] ?? statement.slice(0, 40);
    const split = (statements: string[]) => ({
      snapshot: statements.filter((q) => SNAPSHOT_TABLES.includes(table(q))),
      visibility: statements.filter((q) => ['"sales_crm_notifications"', '"sales_crm_lead_access_grants"', '"sales_leads"'].includes(table(q))),
      base: statements.filter((q) => table(q) === '"notifications"'),
    });
    const measure = async (rowCount: number) => {
      const rows = await prismaA.notification.findMany({ where: { userId: OWNER }, select: { id: true, entityType: true, entityId: true, dedupeKey: true }, orderBy: { createdAt: 'desc' }, take: rowCount });
      expect(rows).toHaveLength(rowCount);
      const snapshotAlone = await sqlOf(() => C.authz.snapshot(OWNER));
      const filter = await sqlOf(() => C.provider.filter(OWNER, rows));
      const spy = jest.spyOn(C.authz, 'snapshot');
      spy.mockClear();
      const list = await sqlOf(() => C.bell.findByUser(OWNER));
      const listSnapshots = spy.mock.calls.length;
      spy.mockClear();
      const count = await sqlOf(() => C.bell.getUnreadCount(OWNER));
      const countSnapshots = spy.mock.calls.length;
      spy.mockRestore();
      const baseList = await sqlOf(() => C.control.findByUser(OWNER));
      const baseCount = await sqlOf(() => C.control.getUnreadCount(OWNER));
      return { rowCount, snapshotAlone, filter, list, count, baseList, baseCount, snapshotCalls: { list: listSnapshots, count: countSnapshots } };
    };

    await seed(0, 50);
    const fifty = await measure(50);
    await seed(50, 100);
    const hundred = await measure(50); // one page is 50 rows; the filter itself is also run over all 100 below
    const hundredRows = await prismaA.notification.findMany({ where: { userId: OWNER }, select: { id: true, entityType: true, entityId: true, dedupeKey: true } });
    expect(hundredRows).toHaveLength(100);
    const filter100 = await sqlOf(() => C.provider.filter(OWNER, hundredRows));

    const f = split(fifty.filter);
    const snapshotCalls = fifty.snapshotCalls;
    const row = (label: string, n: number | string) => `  ${label.padEnd(58)} ${n}`;
    // eslint-disable-next-line no-console
    console.log(['B-PG6 application SQL statements (Prisma query events, markers excluded)',
      row('base list SQL, no filter registered (GET /notifications)', fifty.baseList.length),
      row('base unread-count SQL, no filter registered', fifty.baseCount.length),
      row('entitlement snapshot SQL (one per request)', fifty.snapshotAlone.length),
      row('visibility filter SQL excluding snapshot, 50 rows', f.visibility.length),
      row('visibility filter SQL excluding snapshot, 100 rows', split(filter100).visibility.length),
      row('TOTAL GET /notifications (50 rows)', fifty.list.length),
      row('TOTAL GET /notifications/unread-count (50 CRM rows)', fifty.count.length),
      row('  extra over base, list', fifty.list.length - fifty.baseList.length),
      row('  extra over base, unread count', fifty.count.length - fifty.baseCount.length)].join('\n'));

    // Revised S3 acceptance criteria (decision C): the existing evaluated entitlement is measured, not redesigned here.
    // 1. Base queries.
    expect(fifty.baseList.length).toBe(1);
    expect(fifty.baseCount.length).toBe(1);
    // 2. Exactly one evaluated snapshot per request, including the active-membership lookup, at the recorded 10 statements.
    expect(fifty.snapshotAlone.length).toBeLessThanOrEqual(10);
    expect(split(fifty.list).snapshot.length).toBe(fifty.snapshotAlone.length);
    expect(split(fifty.count).snapshot.length).toBe(fifty.snapshotAlone.length);
    expect(snapshotCalls).toEqual({ list: 1, count: 1 });
    // 3. Filter-owned SQL: at most 5 (3 today), flat from 50 to 100 rows, no per-row or repeated-shape query, one lookup per entity type.
    expect(f.visibility.length).toBeLessThanOrEqual(5);
    expect(split(filter100).visibility.length).toBe(f.visibility.length);
    expect(filter100.length).toBe(fifty.filter.length);
    expect(hundred.list.length).toBe(fifty.list.length);
    expect(hundred.count.length).toBe(fifty.count.length);
    expect(fifty.filter.filter((q) => table(q) === '"sales_leads"')).toHaveLength(1);
    expect(fifty.filter.some((q) => /WHERE "public"."sales_leads"."id" = $1/.test(q))).toBe(false);
    const shapes = fifty.filter.map((q) => q.replace(/$d+/g, '?'));
    expect(new Set(shapes).size).toBe(shapes.length);
    expect(f.base).toHaveLength(0);
    // 4. Regression ceilings for the current totals (not long-term targets), and no statement that is not accounted for.
    expect(fifty.list.length).toBeLessThanOrEqual(14);
    expect(fifty.count.length).toBeLessThanOrEqual(15);
    expect(fifty.list.length).toBe(fifty.baseList.length + fifty.snapshotAlone.length + f.visibility.length);
    expect(fifty.count.length).toBe(fifty.baseCount.length + 1 + fifty.snapshotAlone.length + f.visibility.length); // +1: the CRM unread rows the count inspects
  });

  it('p95 latency of the list and unread count with 50 CRM rows, against the same requests with no filter registered', async () => {
    for (let i = 0; i < 50; i++) {
      const lead = await prismaA.lead.create({ data: { ownerId: OWNER, departmentId: DEPT, company: `S20 Perf ${i}`, poc: 'P', email: `p${i}@s20.invalid`, phone: `+91 95000 ${String(10000 + i)}`, createdById: OWNER } as any });
      await prismaA.$transaction((tx) => A.events.record(tx, { eventType: 'lead.created', aggregateId: lead.id, actorId: ADMIN, leadId: lead.id }));
    }
    const ITERATIONS = 200;
    const timeIt = async (work: () => Promise<unknown>) => {
      for (let i = 0; i < 20; i++) await work(); // warm-up: connection pool and query plans
      const samples: number[] = [];
      for (let i = 0; i < ITERATIONS; i++) { const t0 = performance.now(); await work(); samples.push(performance.now() - t0); }
      samples.sort((x, y) => x - y);
      const at = (q: number) => samples[Math.min(samples.length - 1, Math.ceil(q * samples.length) - 1)];
      return { p50: at(0.5), p95: at(0.95), max: samples[samples.length - 1] };
    };
    const result = {
      listFiltered: await timeIt(() => A.bell.findByUser(OWNER)),
      listBase: await timeIt(() => A.control.findByUser(OWNER)),
      countFiltered: await timeIt(() => A.bell.getUnreadCount(OWNER)),
      countBase: await timeIt(() => A.control.getUnreadCount(OWNER)),
    };
    const fmt = (r: { p50: number; p95: number; max: number }) => `p50 ${r.p50.toFixed(1)} ms, p95 ${r.p95.toFixed(1)} ms, max ${r.max.toFixed(1)} ms`;
    // eslint-disable-next-line no-console
    console.log(`B-PG6 latency over ${ITERATIONS} sequential requests, 50 CRM rows, local PostgreSQL
  list   filtered: ${fmt(result.listFiltered)}
  list   no filter: ${fmt(result.listBase)}
  count  filtered: ${fmt(result.countFiltered)}
  count  no filter: ${fmt(result.countBase)}`);
    // A generous safety bound that catches a regression to per-row work or an unstable path, not a benchmark target.
    expect(result.listFiltered.p95).toBeLessThan(500);
    expect(result.countFiltered.p95).toBeLessThan(500);
  });

  it('the real Nest container hands NotificationsService the registered filter (optional multi-provider injection)', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true }), CommonModule, NotificationsModule],
      providers: [{ provide: SalesCrmAuthorizationService, useValue: A.authz }, SalesCrmNotificationVisibilityProvider],
    }).compile();
    await moduleRef.init();
    const service = moduleRef.get(NotificationsService);
    expect((service as any).visibilityFilters).toHaveLength(1);
    await createLead();
    await prismaA.salesCrmAccessProfile.update({ where: { userId: OWNER }, data: { mode: 'DENY' } });
    expect(await service.getUnreadCount(OWNER)).toEqual({ count: 0 });
    await moduleRef.close();
  });
});
