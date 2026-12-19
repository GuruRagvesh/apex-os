/**
 * WP-20 slice S1:
 *   B-U6  deliver / deliverPending skip entityType 'sales_crm' unless SALES_CRM_PUSH_ENABLED === 'true';
 *         non-CRM rows (including entityType null) are still pushed; skipped rows are not marked attempted
 *   B-U12 an access change emits sales-crm:access-changed after the message; failures are swallowed
 */
jest.mock('web-push', () => ({ setVapidDetails: jest.fn(), sendNotification: jest.fn() }));

import * as webPush from 'web-push';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { PushNotificationService } from '../../src/modules/operations/notifications/push-notification.service';

describe('WP-20 S1 push gate (B-U6)', () => {
  const now = new Date('2026-11-18T06:30:00.000Z'); // 12:00 Asia/Kolkata, outside quiet hours
  const original = process.env.SALES_CRM_PUSH_ENABLED;
  let prisma: any;

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.SALES_CRM_PUSH_ENABLED;
    prisma = {
      appSetting: { findUnique: jest.fn(async () => null) },
      pushSubscription: {
        findMany: jest.fn(async () => [{ id: 'sub-1', endpoint: 'https://push.example/1', p256dh: 'p', auth: 'a' }]),
        update: jest.fn(async () => ({})),
      },
      notification: { update: jest.fn(async () => ({})), findMany: jest.fn(async () => []) },
    };
    (webPush.sendNotification as jest.Mock).mockResolvedValue({ statusCode: 201 });
  });
  afterAll(() => {
    if (original === undefined) delete process.env.SALES_CRM_PUSH_ENABLED;
    else process.env.SALES_CRM_PUSH_ENABLED = original;
  });

  const service = () => new PushNotificationService(
    prisma,
    { get: jest.fn((key: string) => ({ VAPID_PUBLIC_KEY: 'public-key', VAPID_PRIVATE_KEY: 'private-key' } as any)[key]) } as any,
    { now: () => now, companyTimezone: () => 'Asia/Kolkata' } as any,
  );
  const row = (over: Record<string, any> = {}) => ({ id: 'n1', userId: 'u1', title: 'T', message: 'M', link: '/x', type: 'INFO', isRead: false, pushDeliveredAt: null, entityType: null, ...over });

  it('deliver skips a sales_crm row by default and does not mark it attempted', async () => {
    await expect(service().deliver(row({ entityType: 'sales_crm' }))).resolves.toBe(false);
    expect(prisma.notification.update).not.toHaveBeenCalled();
    expect(prisma.pushSubscription.findMany).not.toHaveBeenCalled();
    expect(webPush.sendNotification).not.toHaveBeenCalled();
  });

  it.each(['false', '1', 'TRUE', ''])('any value other than exactly "true" (%p) keeps CRM push off', async (value) => {
    process.env.SALES_CRM_PUSH_ENABLED = value;
    await expect(service().deliver(row({ entityType: 'sales_crm' }))).resolves.toBe(false);
    expect(webPush.sendNotification).not.toHaveBeenCalled();
  });

  it('a non-CRM row whose entityType is null is still pushed', async () => {
    await expect(service().deliver(row({ entityType: null }))).resolves.toBe(true);
    expect(webPush.sendNotification).toHaveBeenCalledTimes(1);
    expect(prisma.notification.update).toHaveBeenCalledWith({ where: { id: 'n1' }, data: { pushAttemptedAt: now } });
  });

  it('a non-CRM row with another entityType is still pushed', async () => {
    await expect(service().deliver(row({ entityType: 'Ticket' }))).resolves.toBe(true);
    expect(webPush.sendNotification).toHaveBeenCalledTimes(1);
  });

  it('SALES_CRM_PUSH_ENABLED=true restores CRM push', async () => {
    process.env.SALES_CRM_PUSH_ENABLED = 'true';
    await expect(service().deliver(row({ entityType: 'sales_crm' }))).resolves.toBe(true);
    expect(webPush.sendNotification).toHaveBeenCalledTimes(1);
  });

  it('deliverPending excludes sales_crm rows but keeps rows whose entityType is null', async () => {
    await service().deliverPending();
    const where = prisma.notification.findMany.mock.calls[0][0].where;
    // The daily overdue summary (sales_crm_digest) is never pushed, whatever the CRM push switch says.
    expect(where.AND).toEqual([{ OR: [{ entityType: null }, { entityType: { not: 'sales_crm_digest' } }] }, { OR: [{ entityType: null }, { entityType: { not: 'sales_crm' } }] }]);
    // The existing retry window filter is unchanged.
    expect(where.OR).toEqual([{ pushAttemptedAt: null }, { pushAttemptedAt: { lte: new Date(now.getTime() - 5 * 60_000) } }]);
    expect(where).toMatchObject({ isRead: false, pushDeliveredAt: null });
  });

  it('deliverPending pushes the null-entityType rows it finds', async () => {
    prisma.notification.findMany.mockResolvedValueOnce([row({ id: 'n-null', entityType: null }), row({ id: 'n-ticket', entityType: 'Ticket' })]);
    await service().deliverPending();
    expect(webPush.sendNotification).toHaveBeenCalledTimes(2);
  });

  it('deliverPending has no CRM filter when CRM push is enabled (only the overdue summary stays out)', async () => {
    process.env.SALES_CRM_PUSH_ENABLED = 'true';
    await service().deliverPending();
    expect(prisma.notification.findMany.mock.calls[0][0].where.AND).toEqual([{ OR: [{ entityType: null }, { entityType: { not: 'sales_crm_digest' } }] }]);
  });

  it('the daily overdue summary is never pushed, even with CRM push enabled', async () => {
    process.env.SALES_CRM_PUSH_ENABLED = 'true';
    prisma.notification.findMany.mockResolvedValueOnce([row({ id: 'digest', entityType: 'sales_crm_digest' })]);
    await service().deliverPending();
    expect(webPush.sendNotification).not.toHaveBeenCalled();
  });

  it('a sales_crm row returned by the query is still never pushed with the flag off (defence in depth)', async () => {
    prisma.notification.findMany.mockResolvedValueOnce([row({ id: 'crm', entityType: 'sales_crm' })]);
    await service().deliverPending();
    expect(webPush.sendNotification).not.toHaveBeenCalled();
    expect(prisma.notification.update).not.toHaveBeenCalled();
  });
});

describe('WP-20 S1 access-changed emit (B-U12)', () => {
  const change: any = { kind: 'GAINED', title: 'Sales CRM access granted', message: 'You can now use Sales CRM.', type: 'SUCCESS', email: false };

  function build(options: { gatewayThrows?: boolean; notifyThrows?: boolean; noGateway?: boolean } = {}) {
    const order: string[] = [];
    const notifications: any = { create: jest.fn(async () => { order.push('notification'); if (options.notifyThrows) throw new Error('db down'); }) };
    const gateway: any = { emitSalesCrmAccessChanged: jest.fn(() => { order.push('emit'); if (options.gatewayThrows) throw new Error('socket down'); }) };
    const service = new SalesCrmAuthorizationService({} as any, { now: () => new Date() } as any, notifications, { sendEmail: jest.fn() } as any, options.noGateway ? undefined : gateway);
    return { service, gateway, order };
  }

  it('emits access-changed to the affected user after the access message', async () => {
    const h = build();
    await h.service.sendAccessMessage('target', change, { functions: [] });
    expect(h.order).toEqual(['notification', 'emit']);
    expect(h.gateway.emitSalesCrmAccessChanged).toHaveBeenCalledWith('target');
  });

  it('a throwing gateway is swallowed', async () => {
    const h = build({ gatewayThrows: true });
    await expect(h.service.sendAccessMessage('target', change, { functions: [] })).resolves.toBeUndefined();
  });

  it('a failed in-app message still emits, and nothing throws', async () => {
    const h = build({ notifyThrows: true });
    await expect(h.service.sendAccessMessage('target', change, { functions: [] })).resolves.toBeUndefined();
    expect(h.order).toEqual(['notification', 'emit']);
  });

  it('works without a gateway (optional dependency)', async () => {
    const h = build({ noGateway: true });
    await expect(h.service.sendAccessMessage('target', change, { functions: [] })).resolves.toBeUndefined();
  });
});
