/**
 * WP-20 slice S1: safe realtime envelope.
 *   B-U1  deliverAfterCommit runs only after the transaction resolves; a throwing gateway does not reject
 *   B-U2  notification / realtime / push failure never rolls back the CRM transaction
 *   B-U3  every catalogue code: payload holds only v,id,n,t,p, at most 256 bytes, topics in the vocabulary
 *   B-U4  sentinel record values never reach any envelope or socket payload
 *   B-U11 preferences and quiet hours set p=0 while the bell row is still written
 */
jest.mock('web-push', () => ({ setVapidDetails: jest.fn(), sendNotification: jest.fn() }));

import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { LeadsService } from '../../src/modules/business/sales-crm/leads.service';
import { SalesCrmAuditService } from '../../src/modules/business/sales-crm/common/sales-crm-audit.service';
import { SalesCrmEventsService } from '../../src/modules/business/sales-crm/common/sales-crm-events.service';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { SALES_CRM_LIFECYCLE_EVENTS, SalesCrmLifecycleEventCode } from '../../src/modules/business/sales-crm/common/sales-crm-lifecycle-events';
import { copyFor } from '../../src/modules/business/sales-crm/common/sales-crm-notification-copy';
import { SalesCrmNotificationService } from '../../src/modules/business/sales-crm/common/sales-crm-notification.service';
import { SalesCrmRealtimeService } from '../../src/modules/business/sales-crm/common/sales-crm-realtime.service';
import { SALES_CRM_TOPICS, topicsForEvent } from '../../src/modules/business/sales-crm/common/sales-crm-realtime-topics';
import { SalesCrmRecipientResolverService } from '../../src/modules/business/sales-crm/common/sales-crm-recipient-resolver.service';
import { LeadOwnershipRecorder } from '../../src/modules/business/sales-crm/leads/lead-ownership.recorder';
import { NotificationEventService } from '../../src/modules/operations/notifications/notification-event.service';
import { PushNotificationService } from '../../src/modules/operations/notifications/push-notification.service';
import { EventsGateway } from '../../src/modules/platform/gateway/events.gateway';
import { admin, leadPolicy, leadRow } from '../helpers/sales-crm-wp09-fixtures';

const CODES = Object.keys(SALES_CRM_LIFECYCLE_EVENTS) as SalesCrmLifecycleEventCode[];
const isAuditOnly = (code: SalesCrmLifecycleEventCode) => {
  const config = SALES_CRM_LIFECYCLE_EVENTS[code];
  return !config.notifyAdmins && !config.notifyStakeholders && !('explicitOnly' in config && config.explicitOnly);
};

/** Values that must never leave the durable rows. */
const SENTINEL = {
  title: 'SENTINEL-TITLE-7Q1',
  message: 'SENTINEL-MESSAGE-7Q1',
  name: 'Sentinel Person Zoltan',
  company: 'Sentinel Company Qxv',
  email: 'sentinel.zoltan@sentinel.test',
  phone: '+91 98765 43210',
  amount: '9876543.21',
  budget: 'SENTINEL-BUDGET-4410',
  rate: 'SENTINEL-RATE-5520',
  fileName: 'sentinel-secret-proposal.pdf',
  url: 'https://sentinel.test/sales-crm/secret',
  entityId: 'sentinel-entity-id-31',
  actorId: 'sentinel-actor-id-41',
};
const SENTINEL_VALUES = Object.values(SENTINEL);

/** Real events → notification → realtime chain, with only the database and gateway faked. */
function chain(options: { recipients?: string[]; popup?: boolean | Error; gatewayThrows?: boolean } = {}) {
  const emitted: Array<{ userId: string; payload: any }> = [];
  const gateway = {
    emitSalesCrmChanged: jest.fn((userId: string, payload: any) => {
      if (options.gatewayThrows) throw new Error('socket down');
      emitted.push({ userId, payload });
    }),
  };
  const notificationEvents = {
    popupAllowed: jest.fn(async () => {
      if (options.popup instanceof Error) throw options.popup;
      return options.popup ?? true;
    }),
  };
  const audits: any[] = [];
  const audit = { record: jest.fn(async (input: any) => { audits.push(input); return { id: `audit-${audits.length}` }; }) };
  const recipients = { dashboardObservers: jest.fn(async () => []), resolve: jest.fn(async () => options.recipients ?? ['recipient-1', 'recipient-2']) };
  const notifications = new SalesCrmNotificationService(new SalesCrmRealtimeService(gateway as any), notificationEvents as any);
  const prisma = {}; // The observer lookup itself is mocked; this only enables the after-commit refresh.
  const events = new SalesCrmEventsService(audit as any, recipients as any, notifications, prisma as any);
  const tx: any = {
    salesCrmNotification: { upsert: jest.fn(async ({ create }: any) => ({ id: `crm-${create.targetUserId}`, ...create })), findFirst: jest.fn(async () => null) },
    notification: { upsert: jest.fn(async ({ create }: any) => ({ id: `apex-${create.userId}`, ...create })) },
  };
  return { events, notifications, gateway, notificationEvents, audit, audits, recipients, tx, emitted };
}

function sentinelInput(code: SalesCrmLifecycleEventCode) {
  return {
    eventType: code,
    aggregateId: SENTINEL.entityId,
    actorId: SENTINEL.actorId,
    leadId: SENTINEL.entityId,
    requirementId: SENTINEL.entityId,
    title: SENTINEL.title,
    message: `${SENTINEL.name} at ${SENTINEL.company} (${SENTINEL.email}, ${SENTINEL.phone}) ${SENTINEL.fileName}`,
    actionUrl: SENTINEL.url,
    metadata: { ...SENTINEL },
  } as any;
}

describe('WP-20 S1 safe realtime envelope', () => {
  describe('B-U3 catalogue envelopes', () => {
    it.each(CODES)('%s yields only v,id,n,t,p within 256 bytes and the topic vocabulary', async (code) => {
      const c = chain();
      const envelopes = await c.events.record(c.tx, sentinelInput(code));
      expect(c.gateway.emitSalesCrmChanged).not.toHaveBeenCalled();
      c.events.deliverAfterCommit(envelopes);

      const sourceEventId = c.audits[0].metadata.sourceEventId;
      expect(c.emitted.length).toBeGreaterThan(0);
      for (const { payload } of c.emitted) {
        expect(Object.keys(payload).sort()).toEqual(['id', 'n', 'p', 't', 'v']);
        expect(payload.v).toBe(1);
        expect(payload.id).toBe(sourceEventId);
        expect([0, 1]).toContain(payload.p);
        expect(payload.n === null || typeof payload.n === 'string').toBe(true);
        expect(payload.t.length).toBeGreaterThan(0);
        for (const topic of payload.t) expect(SALES_CRM_TOPICS).toContain(topic);
        expect(Buffer.byteLength(JSON.stringify(payload), 'utf8')).toBeLessThanOrEqual(256);
      }
      for (const envelope of envelopes) {
        expect(Object.keys(envelope).sort()).toEqual(['eventId', 'notificationId', 'popup', 'topics', 'userId']);
      }

      const echo = c.emitted.filter((e) => e.userId === SENTINEL.actorId);
      expect(echo).toHaveLength(1);
      expect(echo[0].payload).toMatchObject({ n: null, p: 0 });
      if (isAuditOnly(code)) {
        // Audit-only codes notify nobody: no bell rows and only the actor echo.
        expect(c.recipients.resolve).not.toHaveBeenCalled();
        expect(c.tx.notification.upsert).not.toHaveBeenCalled();
        expect(c.emitted).toHaveLength(1);
      } else {
        expect(c.emitted.map((e) => e.userId).sort()).toEqual(['recipient-1', 'recipient-2', SENTINEL.actorId].sort());
        for (const recipient of c.emitted.filter((e) => e.userId !== SENTINEL.actorId)) {
          expect(recipient.payload).toMatchObject({ n: `apex-${recipient.userId}`, p: 1 });
        }
      }
    });

    it('every catalogue code maps to a non-empty topic list inside the vocabulary', () => {
      for (const code of CODES) {
        const topics = topicsForEvent(code);
        expect(topics.length).toBeGreaterThan(0);
        for (const topic of topics) expect(SALES_CRM_TOPICS).toContain(topic);
      }
      expect(topicsForEvent('not.a.code')).toEqual([]);
    });

    it('sends no separate echo when the actor is already a recipient (its own envelope refreshes the tabs)', async () => {
      const c = chain({ recipients: [SENTINEL.actorId, 'recipient-1'] });
      const envelopes = await c.events.record(c.tx, sentinelInput('requirement.matched'));
      expect(envelopes.filter((e) => e.userId === SENTINEL.actorId)).toEqual([expect.objectContaining({ notificationId: `apex-${SENTINEL.actorId}` })]);
      expect(envelopes).toHaveLength(2);
    });
  });

  describe('B-U4 no sensitive values', () => {
    it('adds a single silent observer refresh after commit without making a notification row', async () => {
      const c = chain();
      c.recipients.dashboardObservers.mockResolvedValue(['manager', 'manager', SENTINEL.actorId] as never);
      const envelopes = await c.events.record(c.tx, sentinelInput('lead.activity_added'));
      // Nothing is looked up inside the write transaction (s19: the lookup held the connection past Prisma's 5 s limit).
      expect(c.recipients.dashboardObservers).not.toHaveBeenCalled();
      expect(envelopes.filter(e => e.userId === 'manager')).toEqual([]);
      expect(c.tx.notification.upsert).not.toHaveBeenCalled();
      expect(c.gateway.emitSalesCrmChanged).not.toHaveBeenCalled();
      await c.events.deliverAfterCommit(envelopes);
      expect(c.recipients.dashboardObservers).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ eventType: 'lead.activity_added' }));
      expect((c.recipients.dashboardObservers.mock.calls as unknown as unknown[][])[0][0]).not.toBe(c.tx);
      const managers = c.emitted.filter(e => e.userId === 'manager');
      expect(managers).toHaveLength(1);
      // The actor already has an envelope for this event, so no second refresh.
      expect(c.emitted.filter(e => e.userId === SENTINEL.actorId)).toHaveLength(1);
    });

    it('a failing observer lookup after commit is logged, never thrown', async () => {
      const c = chain();
      c.recipients.dashboardObservers.mockRejectedValue(new Error('pool exhausted') as never);
      const envelopes = await c.events.record(c.tx, sentinelInput('lead.activity_added'));
      await expect(c.events.deliverAfterCommit(envelopes)).resolves.toBeUndefined();
    });
    it('no sentinel title, message, name, company, contact, money, file name, URL, entity or actor id reaches any payload', async () => {
      const payloads: any[] = [];
      const allEnvelopes: any[] = [];
      for (const code of CODES) {
        const c = chain();
        const envelopes = await c.events.record(c.tx, sentinelInput(code));
        allEnvelopes.push(...envelopes);
        c.events.deliverAfterCommit(envelopes);
        payloads.push(...c.emitted.map((e) => e.payload));
        // The durable bell row still holds the real copy.
        // WP-20 S2 (D3): the bell row holds the fixed catalogue copy; producer free text is ignored, only the opaque record id may appear in the link.
        if (!isAuditOnly(code)) { const row = c.tx.notification.upsert.mock.calls[0][0].create; expect(row).toMatchObject({ title: copyFor(code).title, message: copyFor(code).message }); expect(`${row.title}|${row.message}`).not.toContain(SENTINEL.company); expect(row.link).not.toContain(SENTINEL.url); }
      }
      const socketText = JSON.stringify(payloads);
      for (const value of SENTINEL_VALUES) expect(socketText).not.toContain(value);
      // Envelopes keep the room (userId) and ids only: no record data.
      const envelopeText = JSON.stringify(allEnvelopes.map(({ userId: _room, ...rest }) => rest));
      for (const value of SENTINEL_VALUES) expect(envelopeText).not.toContain(value);
    });

    it('the payload builder drops any extra field and any topic outside the vocabulary', () => {
      const gateway = { emitSalesCrmChanged: jest.fn() };
      const contaminated: any = {
        userId: 'u1', eventId: 'evt-1', notificationId: 'n1', popup: true,
        topics: ['leads', SENTINEL.company, 'dashboard', 'leads'],
        title: SENTINEL.title, message: SENTINEL.message, link: SENTINEL.url, entityId: SENTINEL.entityId, actorId: SENTINEL.actorId,
        notification: { title: SENTINEL.title },
      };
      new SalesCrmRealtimeService(gateway as any).deliver(contaminated);
      expect(gateway.emitSalesCrmChanged).toHaveBeenCalledWith('u1', { v: 1, id: 'evt-1', n: 'n1', t: ['leads', 'dashboard'], p: 1 });
    });
  });

  describe('B-U1 / B-U2 after-commit delivery through LeadsService.create', () => {
    function leadsHarness(options: { gatewayThrows?: boolean; popupThrows?: boolean; failCommit?: boolean } = {}) {
      const order: string[] = [];
      const pending: string[] = [];
      const committed: string[] = [];
      const write = (name: string, result: any) => jest.fn(async (args: any) => { pending.push(name); return typeof result === 'function' ? result(args) : result; });
      const tx: any = {
        lead: {
          create: write('lead', ({ data }: any) => ({ id: 'new1', company: data.company, poc: data.poc, email: data.email, ownerId: data.ownerId })),
          findMany: jest.fn(async () => []),
          findUnique: jest.fn(async () => ({ ownerId: 'u2' })),
          count: jest.fn(async () => 1),
        },
        salesCrmLeadPhone: { createMany: write('phones', {}) },
        salesCrmLeadNote: { create: write('note', {}) },
        salesCrmDuplicateCandidate: { findFirst: jest.fn(async () => null), create: write('duplicate', {}) },
        activityLog: { create: write('audit', { id: 'audit-1' }) },
        salesCrmNotification: { upsert: write('crm-notification', ({ create }: any) => ({ id: 'crm-1', ...create })) },
        notification: { upsert: write('apex-notification', ({ create }: any) => ({ id: `apex-${create.userId}`, ...create })) },
        $executeRaw: jest.fn(async () => 0),
        user: { findMany: jest.fn(async ({ where }: any) => (where.id?.in ?? []).map((id: string) => ({ id }))) },
      };
      const prisma: any = {
        $queryRaw: jest.fn(async () => []),
        lead: { findFirst: jest.fn(async () => null), findUniqueOrThrow: jest.fn(async () => leadRow({ id: 'new1', ownerId: 'u2', owner: { id: 'u2', name: 'U2' } })) },
        salesCrmLeadPhone: { findFirst: jest.fn(async () => null) },
        user: { findUnique: jest.fn(async ({ where }: any) => ({ id: where.id, isActive: true, departmentId: 'd9' })) },
        $transaction: jest.fn(async (callback: any) => {
          order.push('begin');
          const result = await callback(tx);
          if (options.failCommit) { pending.length = 0; order.push('rollback'); throw new Error('commit failed'); }
          committed.push(...pending);
          order.push('commit');
          return result;
        }),
      };
      const gateway = {
        emitSalesCrmChanged: jest.fn((userId: string) => { order.push(`emit:${userId}`); if (options.gatewayThrows) throw new Error('socket down'); }),
      };
      const popup = { popupAllowed: jest.fn(async () => { if (options.popupThrows) throw new Error('prefs down'); return true; }) };
      const authorization = { snapshot: jest.fn(async () => ({ hasWorkspaceAccess: true })) };
      const notifications = new SalesCrmNotificationService(new SalesCrmRealtimeService(gateway as any), popup as any);
      const events = new SalesCrmEventsService(new SalesCrmAuditService(prisma), new SalesCrmRecipientResolverService(authorization as any, { buildLeadWhereForUser: jest.fn(async () => ({})), buildRequirementWhere: jest.fn(async () => ({})) } as any), notifications);
      const access: any = { buildLeadWhereForUser: jest.fn(async () => ({ deletedAt: null })) };
      const service = new LeadsService(prisma, access, new AccessPolicyService(prisma), { log: jest.fn(async () => undefined) } as any, leadPolicy(), events, new LeadOwnershipRecorder(), { assertEligible: jest.fn(async () => undefined) } as any, new SalesCrmIdempotencyService(prisma as any));
      return { service, order, committed, gateway, tx };
    }
    const dto: any = { company: 'Acme', poc: 'Asha', email: 'asha@acme.test', phone: '+91 90000 00001', ownerId: 'u2' };

    it('B-U1 emits only after the transaction committed', async () => {
      const h = leadsHarness();
      await h.service.create(dto, admin('a1'));
      expect(h.order).toEqual(['begin', 'commit', 'emit:u2', 'emit:a1']);
    });

    it('B-U1 a transaction that fails to commit emits nothing', async () => {
      const h = leadsHarness({ failCommit: true });
      await expect(h.service.create(dto, admin('a1'))).rejects.toThrow('commit failed');
      expect(h.gateway.emitSalesCrmChanged).not.toHaveBeenCalled();
      expect(h.committed).toEqual([]);
    });

    it('B-U1 / B-U2 a throwing gateway and popup check neither reject the call nor roll back the rows', async () => {
      const h = leadsHarness({ gatewayThrows: true, popupThrows: true });
      await expect(h.service.create(dto, admin('a1'))).resolves.toMatchObject({ id: 'new1' });
      expect(h.order.slice(0, 2)).toEqual(['begin', 'commit']);
      expect(h.committed).toEqual(expect.arrayContaining(['lead', 'audit', 'crm-notification', 'apex-notification']));
      // A failed popup check means no popup, never a missing bell row.
      // One bell row for the owner and (19 Dec 2026) one for the admin who created the lead.
      expect(h.tx.notification.upsert).toHaveBeenCalledTimes(2);
    });

    it('B-U2 the push path for the committed CRM row is gated off and cannot fail the call', async () => {
      const h = leadsHarness({ gatewayThrows: true });
      await h.service.create(dto, admin('a1'));
      const pushPrisma: any = { notification: { update: jest.fn() }, pushSubscription: { findMany: jest.fn() }, appSetting: { findUnique: jest.fn() } };
      const push = new PushNotificationService(pushPrisma, { get: jest.fn((key: string) => ({ VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv' } as any)[key]) } as any, { now: () => new Date(), companyTimezone: () => 'Asia/Kolkata' } as any);
      const row = { id: 'apex-u2', userId: 'u2', entityType: 'sales_crm', isRead: false, pushDeliveredAt: null };
      await expect(push.deliver(row)).resolves.toBe(false);
      expect(pushPrisma.notification.update).not.toHaveBeenCalled();
    });

    it('imported leads (suppressEvents) write no bell row and emit nothing', async () => {
      const h = leadsHarness();
      await h.service.create(dto, admin('a1'), undefined, { suppressEvents: true });
      expect(h.tx.notification.upsert).not.toHaveBeenCalled();
      expect(h.gateway.emitSalesCrmChanged).not.toHaveBeenCalled();
    });
  });

  describe('historical path', () => {
    it('persistHistorical writes CRM history only: no Apex row, no emit', async () => {
      const gateway = { emitSalesCrmChanged: jest.fn() };
      const service = new SalesCrmNotificationService(new SalesCrmRealtimeService(gateway as any));
      const tx: any = { salesCrmNotification: { create: jest.fn(async () => ({ id: 'h1' })) }, notification: { upsert: jest.fn(), create: jest.fn() } };
      await service.persistHistorical(tx, { targetUserId: 'u1', eventType: 'lead.created', entityType: 'lead', entityId: 'l1', title: 't', message: 'm', legacyId: 'x', migrationBatchId: 'b' });
      expect(tx.notification.upsert).not.toHaveBeenCalled();
      expect(tx.notification.create).not.toHaveBeenCalled();
      expect(gateway.emitSalesCrmChanged).not.toHaveBeenCalled();
    });
  });

  describe('B-U11 preferences and quiet hours', () => {
    const NOON_IST = new Date('2026-11-18T06:30:00.000Z');
    const NIGHT_IST = new Date('2026-11-18T18:00:00.000Z'); // 23:30 Asia/Kolkata

    function withPrefs(prefs: any, now = NOON_IST) {
      const users = { getPreferences: jest.fn(async () => prefs) };
      const notificationEvents = new NotificationEventService({} as any, { emitNotificationToUser: jest.fn() } as any, users as any, { now: () => now } as any);
      const gateway = { emitSalesCrmChanged: jest.fn() };
      const service = new SalesCrmNotificationService(new SalesCrmRealtimeService(gateway as any), notificationEvents);
      const tx: any = {
        salesCrmNotification: { upsert: jest.fn(async () => ({ id: 'crm-1' })) },
        notification: { upsert: jest.fn(async ({ create }: any) => ({ id: 'apex-1', ...create })) },
      };
      const input: any = { sourceEventId: 'evt-1', actorId: 'a1', targetUserId: 'u1', eventType: 'lead.created', entityType: 'lead', entityId: 'l1', title: 'New lead', message: 'A lead was assigned to you.' };
      return { service, tx, input, users, gateway };
    }

    it('defaults allow a popup (p=1) outside quiet hours', async () => {
      const h = withPrefs({});
      const envelope = await h.service.persistNew(h.tx, h.input);
      expect(envelope.popup).toBe(true);
      expect(h.users.getPreferences).toHaveBeenCalledWith('u1');
    });

    it.each([
      ['quiet hours', {}, NIGHT_IST],
      ['the event popup channel switched off', { channels: { 'salesCrm.lead.created': { popup: false } } }, NOON_IST],
      ['the legacy per-event switch', { 'salesCrm.lead.created': false }, NOON_IST],
      ['in-app popups switched off', { inApp: false }, NOON_IST],
    ])('%s set p=0 and the bell row is still written', async (_label, prefs, now) => {
      const h = withPrefs(prefs, now as Date);
      const envelope = await h.service.persistNew(h.tx, h.input);
      expect(envelope.popup).toBe(false);
      expect(h.tx.notification.upsert).toHaveBeenCalledTimes(1);
      h.service.deliverAfterCommit(envelope);
      expect(h.gateway.emitSalesCrmChanged).toHaveBeenCalledWith('u1', { v: 1, id: 'evt-1', n: 'apex-1', t: ['leads', 'dashboard', 'analytics'], p: 0 });
    });

    it('quiet hours off keeps the popup at night', async () => {
      const h = withPrefs({ quietHoursEnabled: false }, NIGHT_IST);
      await expect(h.service.persistNew(h.tx, h.input)).resolves.toMatchObject({ popup: true });
    });

    it('popupAllowed is read-only: it creates and emits nothing', async () => {
      const prisma: any = { notification: { create: jest.fn() } };
      const gateway = { emitNotificationToUser: jest.fn() };
      const service = new NotificationEventService(prisma, gateway as any, { getPreferences: jest.fn(async () => ({})) } as any, { now: () => NOON_IST } as any);
      await expect(service.popupAllowed('u1', 'salesCrm.lead.created')).resolves.toBe(true);
      expect(prisma.notification.create).not.toHaveBeenCalled();
      expect(gateway.emitNotificationToUser).not.toHaveBeenCalled();
    });
  });

  describe('gateway', () => {
    function gatewayWithServer() {
      const emit = jest.fn();
      const to = jest.fn(() => ({ emit }));
      const gateway = new EventsGateway({} as any, {} as any);
      gateway.server = { to } as any;
      return { gateway, to, emit };
    }

    it('emits sales-crm:changed and sales-crm:access-changed to the user room only', () => {
      const { gateway, to, emit } = gatewayWithServer();
      gateway.emitSalesCrmChanged('u1', { v: 1, id: 'e1', n: null, t: ['leads'], p: 0 });
      gateway.emitSalesCrmAccessChanged('u1');
      expect(to).toHaveBeenNthCalledWith(1, 'user:u1');
      expect(to).toHaveBeenNthCalledWith(2, 'user:u1');
      expect(emit).toHaveBeenNthCalledWith(1, 'sales-crm:changed', { v: 1, id: 'e1', n: null, t: ['leads'], p: 0 });
      expect(emit).toHaveBeenNthCalledWith(2, 'sales-crm:access-changed', { v: 1 });
    });

    it('the legacy sales-crm:notification helper is gone', () => {
      expect((EventsGateway.prototype as any).emitSalesCrmNotificationToUser).toBeUndefined();
    });
  });
});
