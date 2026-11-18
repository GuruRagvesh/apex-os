/**
 * WP-19 slice 1: log-only communications against real PostgreSQL.
 *
 * What only a real server can prove: simultaneous identical requests on two connections produce exactly one record,
 * the lead row lock really serialises dispatches, a mid-flight ownership or access change committed by another
 * connection is seen inside the dispatch transaction, and a failure really rolls back the key, the activity, the
 * follow-up and the audit row together. Every count below is worked out from the calls made here.
 *
 * Nothing leaves the process: the communications service has no delivery dependency, and the two outbound-capable
 * dependencies of the authorization service (email, Apex notifications) are doubles that fail the test if called.
 */
import { PrismaService } from '../../src/prisma/prisma.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { SalesAccessService } from '../../src/common/services/sales-access.service';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { SalesCrmAuditService } from '../../src/modules/business/sales-crm/common/sales-crm-audit.service';
import { SalesCrmEventsService } from '../../src/modules/business/sales-crm/common/sales-crm-events.service';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { SalesCrmNotificationService } from '../../src/modules/business/sales-crm/common/sales-crm-notification.service';
import { SalesCrmRecipientResolverService } from '../../src/modules/business/sales-crm/common/sales-crm-recipient-resolver.service';
import { SalesCrmRealtimeService } from '../../src/modules/business/sales-crm/common/sales-crm-realtime.service';
import { lockLead } from '../../src/modules/business/sales-crm/common/sales-crm-row-locks';
import { CommunicationModeResolver } from '../../src/modules/business/sales-crm/communications/communication-mode.resolver';
import { CommunicationsService } from '../../src/modules/business/sales-crm/communications/communications.service';
import { COMMUNICATION_AUDIT_METADATA_KEYS } from '../../src/modules/business/sales-crm/communications/communication.constants';
import { LeadAccessPolicy } from '../../src/modules/business/sales-crm/leads/lead-access.policy';
import { LeadActivityService } from '../../src/modules/business/sales-crm/leads/lead-activity.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const OWNER = 'u-s19-owner';
const OTHER = 'u-s19-other';
const FORMER = 'u-s19-former';
const ADMIN = 'u-s19-admin';
const PEER = 'u-s19-peer';
const LEAD = 'lead-s19-main';
const LEAD_B = 'lead-s19-b';
const LEAD_ARCHIVED = 'lead-s19-archived';
const RAW_EMAIL = 'priya.contact@s19-client.invalid';
const RAW_PHONE = '+91 98888 77766';
const SETTING = 'SALES_CRM_COMMS_MODE';

const future = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

async function outcome<T>(p: Promise<T>): Promise<{ status: number; code?: string; value?: T }> {
  try {
    return { status: 200, value: await p };
  } catch (error: any) {
    if (typeof error?.getStatus !== 'function') throw error;
    return { status: error.getStatus(), code: error.getResponse()?.code };
  }
}

/** The Apex request user as the guard leaves it (role from the database, entitlement attached). */
async function requestUser(prisma: PrismaService, authz: SalesCrmAuthorizationService, id: string) {
  const row = await prisma.user.findUniqueOrThrow({ where: { id }, select: { id: true, name: true, departmentId: true, role: { select: { name: true } } } });
  return { ...row, salesCrmEntitlement: await authz.snapshot(id) };
}

describe('S19 Sales CRM communications: log-only dispatch (PostgreSQL)', () => {
  let prismaA: PrismaService;
  let prismaB: PrismaService;
  let commsA: CommunicationsService;
  let commsB: CommunicationsService;
  let activitiesA: LeadActivityService;
  let authzA: SalesCrmAuthorizationService;
  const outbound = { email: jest.fn(), apexNotification: jest.fn(), socket: jest.fn() };
  const gateway = { emitSalesCrmNotificationToUser: jest.fn() };
  const savedMode = process.env[SETTING];

  const build = (prisma: PrismaService, overrides: { events?: SalesCrmEventsService } = {}) => {
    const policyAccess = new AccessPolicyService(prisma);
    const authz = new SalesCrmAuthorizationService(prisma, { now: () => new Date(), companyTimezone: () => 'Asia/Kolkata' } as any, { create: outbound.apexNotification } as any, { sendEmail: outbound.email } as any);
    const events = overrides.events ?? new SalesCrmEventsService(new SalesCrmAuditService(prisma), new SalesCrmRecipientResolverService(authz), new SalesCrmNotificationService(new SalesCrmRealtimeService(gateway as any)));
    const comms = new CommunicationsService(prisma, new SalesAccessService(prisma, policyAccess), new LeadAccessPolicy(policyAccess), events, new SalesCrmIdempotencyService(prisma), authz, new CommunicationModeResolver());
    return { comms, authz, events, policyAccess };
  };

  const count = async (sql: string) => Number((await prismaA.$queryRawUnsafe<Array<{ n: bigint }>>(sql))[0].n);
  const comms = (leadId = LEAD) => count(`SELECT count(*) AS n FROM sales_lead_activities WHERE "leadId" = '${leadId}' AND "activityType" IN ('Email Logged','WhatsApp Logged','Teams Logged')`);
  const followups = (leadId = LEAD) => count(`SELECT count(*) AS n FROM sales_followups WHERE "leadId" = '${leadId}'`);
  const audits = () => count(`SELECT count(*) AS n FROM activity_logs WHERE action = 'crm.lead.communication_logged'`);
  const keys = () => count(`SELECT count(*) AS n FROM sales_crm_idempotency_keys WHERE scope = 'lead-communication'`);
  const totals = async (leadId = LEAD) => ({ comms: await comms(leadId), followups: await followups(leadId), audits: await audits(), keys: await keys() });
  const user = (id: string) => requestUser(prismaA, authzA, id);
  const email = (over: Record<string, any> = {}) => ({ channel: 'email' as const, destinationRef: 'lead.email', subject: 'Workshop dates', body: 'Hello Priya, sharing the proposed dates.', confirm: true, ...over });

  beforeAll(async () => {
    assertIsolatedDatabase();
    prismaA = new PrismaService();
    prismaB = new PrismaService();
    await prismaA.$connect();
    await prismaB.$connect();
    await assertServerIdentity(prismaA as any);
    ({ comms: commsA, authz: authzA } = build(prismaA));
    ({ comms: commsB } = build(prismaB));
    const pa = new AccessPolicyService(prismaA);
    activitiesA = new LeadActivityService(prismaA, new SalesAccessService(prismaA, pa), new LeadAccessPolicy(pa), build(prismaA).events, { log: jest.fn(async () => undefined) } as any);
    delete process.env[SETTING];

    await prismaA.$executeRawUnsafe(`TRUNCATE TABLE users, roles, departments, sales_crm_idempotency_keys RESTART IDENTITY CASCADE`);
    await prismaA.role.createMany({ data: [{ id: 'r-s19-admin', name: 'ADMIN', level: 1 }, { id: 'r-s19-emp', name: 'EMPLOYEE', level: 4 }] as any });
    await prismaA.department.create({ data: { id: 'd-s19', name: 'S19 Sales' } });
    for (const [id, roleId] of [[OWNER, 'r-s19-emp'], [OTHER, 'r-s19-emp'], [FORMER, 'r-s19-emp'], [PEER, 'r-s19-emp'], [ADMIN, 'r-s19-admin']]) {
      await prismaA.user.create({ data: { id, roleId, name: id, email: `${id}@integration.invalid`, password: 'x', currentStatus: 'OFFLINE', departmentId: 'd-s19' } as any });
    }
    for (const id of [OWNER, OTHER, FORMER, PEER]) {
      await prismaA.salesCrmAccessProfile.create({ data: { userId: id, mode: 'GRANT', createdById: ADMIN, updatedById: ADMIN, functions: { create: [{ function: 'PRE_SALES' }] } } as any });
    }
    await prismaA.team.create({ data: { id: 't-s19', name: 'S19 Team', departmentId: 'd-s19' } });
    for (const id of [LEAD, LEAD_B, LEAD_ARCHIVED]) {
      await prismaA.lead.create({ data: { id, ownerId: OWNER, departmentId: 'd-s19', company: `S19 Client ${id}`, poc: 'Priya', email: RAW_EMAIL, phone: RAW_PHONE, createdById: OWNER } as any });
    }
    await prismaA.lead.update({ where: { id: LEAD_ARCHIVED }, data: { deletedAt: new Date() } });
    await prismaA.salesCrmLeadAccessGrant.create({ data: { leadId: LEAD, userId: FORMER, accessType: 'FORMER_OWNER', grantedById: ADMIN } });
  });

  afterAll(async () => {
    if (savedMode === undefined) delete process.env[SETTING]; else process.env[SETTING] = savedMode;
    await prismaA?.$disconnect();
    await prismaB?.$disconnect();
  });

  afterEach(() => {
    expect(outbound.email).not.toHaveBeenCalled();
    expect(outbound.apexNotification).not.toHaveBeenCalled();
  });

  it('owner logs an email: one activity, one audit row with allow-listed metadata, no raw destination anywhere, no notification', async () => {
    const result = await commsA.dispatch(LEAD, email(), await user(OWNER), 's19-key-email-0001');
    expect(result).toMatchObject({ status: 'logged_not_sent', label: 'Logged only — not sent', idempotentReplay: false });
    expect(await totals()).toEqual({ comms: 1, followups: 0, audits: 1, keys: 1 });
    const row = await prismaA.leadActivity.findUniqueOrThrow({ where: { id: result.record.id } });
    expect(row).toMatchObject({ activityType: 'Email Logged', containsSensitiveData: true, createdById: OWNER, actorDepartmentId: 'd-s19', comment: 'Workshop dates' });
    expect((row.stageDetails as any)).toMatchObject({ kind: 'communication', status: 'logged_not_sent', provider: 'none', destination: { class: 'lead_email', ref: 'lead.email', masked: 'p***@s***.invalid' } });
    expect(JSON.stringify(row.stageDetails)).not.toContain(RAW_EMAIL);
    const audit = await prismaA.activityLog.findFirstOrThrow({ where: { action: 'crm.lead.communication_logged' } });
    expect(audit).toMatchObject({ userId: OWNER, entityType: 'sales_crm.lead', entityId: LEAD });
    const metadata = (audit.details as any).metadata;
    expect(Object.keys(metadata).sort()).toEqual([...COMMUNICATION_AUDIT_METADATA_KEYS, 'sourceEventId'].sort());
    expect(JSON.stringify(audit.details)).not.toMatch(/priya\.contact|98888|Workshop dates|Hello Priya/);
    expect(await count(`SELECT count(*) AS n FROM sales_crm_notifications WHERE "eventType" = 'lead.communication_logged'`)).toBe(0);
    expect((await prismaA.lead.findUniqueOrThrow({ where: { id: LEAD } })).lastActivityDate?.getTime()).toBe(row.occurredAt.getTime());
  });

  it('exact replay returns the same record and writes nothing; conflicting replay is 409 and writes nothing', async () => {
    const owner = await user(OWNER);
    const body = email({ followup: { dueAt: future(30), nextAction: 'Call back about dates' } });
    const first = await commsA.dispatch(LEAD, body, owner, 's19-key-replay-0001');
    const before = await totals();
    expect(before).toEqual({ comms: 2, followups: 1, audits: 2, keys: 2 });
    const again = await commsB.dispatch(LEAD, { ...body }, owner, 's19-key-replay-0001');
    expect(again).toMatchObject({ idempotentReplay: true, record: { id: first.record.id }, followup: { id: first.followup!.id } });
    const conflict = await outcome(commsA.dispatch(LEAD, email({ body: 'Different text' }), owner, 's19-key-replay-0001'));
    expect(conflict).toMatchObject({ status: 409, code: 'SALES_CRM_IDEMPOTENCY_CONFLICT' });
    expect(await totals()).toEqual(before);
    const lead = await prismaA.lead.findUniqueOrThrow({ where: { id: LEAD } });
    expect(lead.nextFollowUpAt?.toISOString()).toBe(new Date((body as any).followup.dueAt).toISOString());
  });

  it('ten simultaneous identical requests on two connections: exactly one activity, one follow-up, one audit, one key', async () => {
    const owner = await user(OWNER);
    const before = await totals();
    const body = email({ subject: 'Race', body: 'Same request ten times.', followup: { dueAt: future(20), nextAction: 'Race follow-up' } });
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => outcome((i % 2 ? commsB : commsA).dispatch(LEAD, body, owner, 's19-key-race-identical-01'))));
    expect(results.every((r) => r.status === 200)).toBe(true);
    const ids = new Set(results.map((r) => r.value!.record.id));
    expect(ids.size).toBe(1);
    expect(results.filter((r) => !r.value!.idempotentReplay)).toHaveLength(1);
    expect(await totals()).toEqual({ comms: before.comms + 1, followups: before.followups + 1, audits: before.audits + 1, keys: before.keys + 1 });
  });

  it('same key with different content, simultaneously: one record, the rest 409, nothing extra written', async () => {
    const owner = await user(OWNER);
    const before = await totals();
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => outcome((i % 2 ? commsB : commsA).dispatch(LEAD, email({ body: `Variant ${i}` }), owner, 's19-key-race-variant-01'))));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409 && r.code === 'SALES_CRM_IDEMPOTENCY_CONFLICT')).toHaveLength(5);
    expect(await totals()).toEqual({ ...before, comms: before.comms + 1, audits: before.audits + 1, keys: before.keys + 1 });
  });

  it('ten simultaneous different keys: ten records, ten follow-ups, and nextFollowUpAt is the earliest due date', async () => {
    const owner = await user(OWNER);
    const dues = Array.from({ length: 10 }, (_, i) => future(100 + i * 5));
    const results = await Promise.all(dues.map((dueAt, i) => outcome((i % 2 ? commsB : commsA).dispatch(LEAD_B, email({ body: `Parallel ${i}`, followup: { dueAt, nextAction: `Step ${i}` } }), owner, `s19-key-parallel-${String(i).padStart(2, '0')}`))));
    expect(results.every((r) => r.status === 200 && r.value!.idempotentReplay === false)).toBe(true);
    expect(await comms(LEAD_B)).toBe(10);
    expect(await followups(LEAD_B)).toBe(10);
    const lead = await prismaA.lead.findUniqueOrThrow({ where: { id: LEAD_B } });
    expect(lead.nextFollowUpAt?.toISOString()).toBe(new Date(dues[0]).toISOString());
  });

  it('audit failure rolls back the key, the activity and the follow-up; the same key then succeeds', async () => {
    const owner = await user(OWNER);
    const realEvents = build(prismaA).events;
    const failingAudit = new SalesCrmEventsService({ record: jest.fn(async (input: any, tx: any) => { if (input.action === 'crm.lead.communication_logged') throw new Error('audit store unavailable'); return new SalesCrmAuditService(prismaA).record(input, tx); }) } as any, (realEvents as any).recipients, (realEvents as any).notifications);
    const broken = build(prismaA, { events: failingAudit }).comms;
    const before = await totals();
    await expect(broken.dispatch(LEAD, email({ body: 'Will roll back', followup: { dueAt: future(40), nextAction: 'x' } }), owner, 's19-key-rollback-0001')).rejects.toThrow('audit store unavailable');
    expect(await totals()).toEqual(before);
    expect(await count(`SELECT count(*) AS n FROM activity_logs WHERE action = 'crm.followup.created' AND "entityId" NOT IN (SELECT id FROM sales_followups)`)).toBe(0);
    const retry = await commsA.dispatch(LEAD, email({ body: 'Will roll back', followup: { dueAt: future(40), nextAction: 'x' } }), owner, 's19-key-rollback-0001');
    expect(retry.idempotentReplay).toBe(false);
    expect(await totals()).toEqual({ comms: before.comms + 1, followups: before.followups + 1, audits: before.audits + 1, keys: before.keys + 1 });
  });

  it('a failure after the follow-up insert rolls the follow-up back with everything else', async () => {
    const owner = await user(OWNER);
    const realEvents = build(prismaA).events;
    const failing = new SalesCrmEventsService(new SalesCrmAuditService(prismaA), (realEvents as any).recipients, (realEvents as any).notifications);
    const original = failing.record.bind(failing);
    failing.record = (async (tx: any, input: any) => {
      const envelopes = await original(tx, input);
      if (input.eventType === 'followup.created') throw new Error('follow-up side effect failed');
      return envelopes;
    }) as any;
    const before = await totals();
    await expect(build(prismaA, { events: failing }).comms.dispatch(LEAD, email({ body: 'Follow-up fails', followup: { dueAt: future(50), nextAction: 'x' } }), owner, 's19-key-fu-fail-0001')).rejects.toThrow('follow-up side effect failed');
    expect(await totals()).toEqual(before);
  });

  it('former owner with a live read grant: history readable but redacted; dispatch and context refused (403)', async () => {
    const former = await user(FORMER);
    expect((await outcome(commsA.dispatch(LEAD, email(), former, 's19-key-former-0001'))).status).toBe(403);
    expect((await outcome(commsA.context(LEAD, former))).status).toBe(403);
    const page = await commsA.history(LEAD, former, {});
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.items.every((item) => item.redacted && item.body === null && item.subject === null && item.destination.masked === null)).toBe(true);
    expect(await count(`SELECT count(*) AS n FROM sales_crm_idempotency_keys WHERE key LIKE '%${FORMER}%'`)).toBe(0);
  });

  it('out-of-scope employee: dispatch 403 (write), history and detail 404 (read, no existence leak)', async () => {
    const other = await user(OTHER);
    expect((await outcome(commsA.dispatch(LEAD, email(), other, 's19-key-other-0001'))).status).toBe(403);
    expect((await outcome(commsA.history(LEAD, other, {}))).status).toBe(404);
    const someRecord = await prismaA.leadActivity.findFirstOrThrow({ where: { leadId: LEAD, activityType: 'Email Logged' } });
    expect((await outcome(commsA.detail(LEAD, someRecord.id, other))).status).toBe(404);
  });

  it('archived lead: dispatch, context and history are 404 for owner and admin', async () => {
    for (const id of [OWNER, ADMIN]) {
      const actor = await user(id);
      expect((await outcome(commsA.dispatch(LEAD_ARCHIVED, email(), actor, `s19-key-arch-${id}`))).status).toBe(404);
      expect((await outcome(commsA.context(LEAD_ARCHIVED, actor))).status).toBe(404);
      expect((await outcome(commsA.history(LEAD_ARCHIVED, actor, {}))).status).toBe(404);
    }
  });

  it('admin (not the owner) may log; detail of a record on another lead or a non-communication activity is 404', async () => {
    const adminUser = await user(ADMIN);
    const result = await commsA.dispatch(LEAD, { channel: 'teams', recipients: [{ type: 'user', id: PEER }, { type: 'team', id: 't-s19' }, { type: 'department', id: 'd-s19' }], body: 'Please pick this lead up.', confirm: true }, adminUser, 's19-key-admin-teams-01');
    expect(result.record).toMatchObject({ channel: 'teams', destination: { class: 'internal_recipients', masked: null } });
    expect((await outcome(commsA.detail(LEAD_B, result.record.id, adminUser))).status).toBe(404);
    const call = await prismaA.leadActivity.create({ data: { leadId: LEAD, activityType: 'Call', comment: 'plain', createdById: OWNER } });
    expect((await outcome(commsA.detail(LEAD, call.id, adminUser))).status).toBe(404);
    const inactive = await outcome(commsA.dispatch(LEAD, { channel: 'teams', recipients: [{ type: 'user', id: 'u-s19-missing' }], body: 'x', confirm: true }, adminUser, 's19-key-admin-teams-02'));
    expect(inactive).toMatchObject({ status: 400, code: 'SALES_CRM_COMMUNICATION_DESTINATION_INVALID' });
  });

  describe('mid-session changes committed by another connection are seen inside the dispatch transaction', () => {
    /** Holds the lead row lock on connection B, runs `change` there, and releases when the dispatch on A is waiting. */
    async function withHeldLead(change: (tx: any) => Promise<void>, dispatch: () => Promise<unknown>) {
      let release!: () => void;
      let locked!: () => void;
      const lockedP = new Promise<void>((r) => { locked = r; });
      const holder = prismaB.$transaction(async (tx) => {
        await lockLead(tx, LEAD);
        locked();
        await new Promise<void>((r) => { release = r; });
        await change(tx);
      }, { timeout: 30000 });
      await lockedP;
      const pending = outcome(dispatch() as Promise<any>);
      await new Promise((r) => setTimeout(r, 750));
      release();
      await holder;
      return pending;
    }

    it('ownership moves away while the dispatch waits for the lock: 403 and nothing written', async () => {
      const owner = await user(OWNER);
      const before = await totals();
      const result = await withHeldLead((tx) => tx.lead.update({ where: { id: LEAD }, data: { ownerId: PEER } }), () => commsA.dispatch(LEAD, email({ body: 'Mid-flight owner change' }), owner, 's19-key-mid-owner-01'));
      expect(result.status).toBe(403);
      expect(await totals()).toEqual(before);
      await prismaA.lead.update({ where: { id: LEAD }, data: { ownerId: OWNER } });
    });

    it('the lead is archived while the dispatch waits: 404 and nothing written', async () => {
      const owner = await user(OWNER);
      const before = await totals();
      const result = await withHeldLead((tx) => tx.lead.update({ where: { id: LEAD }, data: { deletedAt: new Date() } }), () => commsA.dispatch(LEAD, email({ body: 'Mid-flight archive' }), owner, 's19-key-mid-archive-1'));
      expect(result.status).toBe(404);
      expect(await totals()).toEqual(before);
      await prismaA.lead.update({ where: { id: LEAD }, data: { deletedAt: null } });
    });

    it('Sales CRM access is revoked (explicit deny) while the dispatch waits: 403 and nothing written', async () => {
      const owner = await user(OWNER);
      const before = await totals();
      const result = await withHeldLead((tx) => tx.salesCrmAccessProfile.update({ where: { userId: OWNER }, data: { mode: 'DENY' } }), () => commsA.dispatch(LEAD, email({ body: 'Mid-flight revoke' }), owner, 's19-key-mid-revoke-01'));
      expect(result).toMatchObject({ status: 403, code: 'SALES_CRM_ACTION_REQUIRED' });
      expect(await totals()).toEqual(before);
      await prismaA.salesCrmAccessProfile.update({ where: { userId: OWNER }, data: { mode: 'GRANT' } });
    });

    it('the account is deactivated while the dispatch waits: 403 and nothing written', async () => {
      const owner = await user(OWNER);
      const before = await totals();
      const result = await withHeldLead((tx) => tx.user.update({ where: { id: OWNER }, data: { isActive: false } }), () => commsA.dispatch(LEAD, email({ body: 'Mid-flight deactivate' }), owner, 's19-key-mid-inactive'));
      expect(result.status).toBe(403);
      expect(await totals()).toEqual(before);
      await prismaA.user.update({ where: { id: OWNER }, data: { isActive: true } });
    });
  });

  it('generic activity routes cannot forge, edit or delete a communication record (even as Admin)', async () => {
    const adminUser = await user(ADMIN);
    const owner = await user(OWNER);
    expect(await outcome(activitiesA.add(LEAD, { activityType: 'Email Sent', comment: 'forged' } as any, owner))).toMatchObject({ status: 400, code: 'SALES_CRM_ACTIVITY_TYPE_RESERVED' });
    expect(await outcome(activitiesA.add(LEAD, { activityType: 'Note', stageDetails: { kind: 'communication' } } as any, owner))).toMatchObject({ status: 400, code: 'SALES_CRM_ACTIVITY_TYPE_RESERVED' });
    const record = await prismaA.leadActivity.findFirstOrThrow({ where: { leadId: LEAD, activityType: 'Email Logged' } });
    expect(await outcome(activitiesA.update(LEAD, record.id, { comment: 'edited' } as any, adminUser))).toMatchObject({ status: 409, code: 'SALES_CRM_COMMUNICATION_IMMUTABLE' });
    expect(await outcome(activitiesA.remove(LEAD, record.id, adminUser))).toMatchObject({ status: 409, code: 'SALES_CRM_COMMUNICATION_IMMUTABLE' });
    const after = await prismaA.leadActivity.findUniqueOrThrow({ where: { id: record.id } });
    expect(after.comment).toBe(record.comment);
    expect(await count(`SELECT count(*) AS n FROM sales_lead_activities WHERE "leadId" = '${LEAD}' AND "activityType" = 'Email Sent'`)).toBe(0);
  });

  it('mode matrix on the real service: missing and live log; disabled and invalid refuse with nothing written', async () => {
    const owner = await user(OWNER);
    const matrix: Array<[string | undefined, number, string | undefined]> = [[undefined, 200, undefined], ['live', 200, undefined], ['disabled', 409, 'SALES_CRM_COMMUNICATION_DISABLED'], ['not-a-mode', 409, 'SALES_CRM_COMMUNICATION_DISABLED']];
    try {
      for (const [value, status, code] of matrix) {
        if (value === undefined) delete process.env[SETTING]; else process.env[SETTING] = value;
        const before = await totals();
        const result = await outcome(commsA.dispatch(LEAD, email({ body: `Mode ${value ?? 'missing'}` }), owner, `s19-key-mode-${value ?? 'missing'}`));
        expect({ value, status: result.status, code: result.code }).toEqual({ value, status, code });
        if (status === 200) {
          expect(result.value).toMatchObject({ status: 'logged_not_sent', record: { mode: 'LOG_ONLY' } });
          expect((await totals()).comms).toBe(before.comms + 1);
        } else {
          expect(await totals()).toEqual(before);
        }
        expect(commsA.status().mode).toBe(status === 200 ? 'LOG_ONLY' : 'DISABLED');
      }
    } finally {
      delete process.env[SETTING];
    }
  });

  it('history pages newest first with a stable cursor and filters by channel', async () => {
    const owner = await user(OWNER);
    const all = await commsA.history(LEAD_B, owner, { limit: 50 });
    expect(all.items).toHaveLength(10);
    const first = await commsA.history(LEAD_B, owner, { limit: 4 });
    const second = await commsA.history(LEAD_B, owner, { limit: 4, cursor: first.nextCursor! });
    const third = await commsA.history(LEAD_B, owner, { limit: 4, cursor: second.nextCursor! });
    expect([...first.items, ...second.items, ...third.items].map((i) => i.id)).toEqual(all.items.map((i) => i.id));
    expect(third.nextCursor).toBeNull();
    expect((await commsA.history(LEAD_B, owner, { channel: 'teams' })).items).toHaveLength(0);
  });
});
