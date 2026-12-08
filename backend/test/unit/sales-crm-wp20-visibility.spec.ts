/**
 * WP-20 slice S3: read-time notification visibility.
 *   B-U14 with no CRM rows (or no filter registered) list and unread count are exactly what they were before S3
 *   plus: hidden CRM rows leave list and count, a failing filter fails closed for CRM rows only, one entitlement snapshot
 *   per request, grouped queries (never one per row), unknown or malformed CRM rows stay hidden, mark-read is untouched.
 */
import * as fs from 'fs';
import * as path from 'path';
import { NotificationsService } from '../../src/modules/operations/notifications/notifications.service';
import { NotificationVisibilityFilter } from '../../src/modules/operations/notifications/notification-visibility.port';
import { SalesCrmNotificationVisibilityProvider } from '../../src/modules/business/sales-crm/common/sales-crm-notification-visibility.provider';

const COMMON = path.join(__dirname, '../../src/modules/business/sales-crm/common');
const row = (id: string, over: Record<string, any> = {}) => ({ id, userId: 'u1', title: `t-${id}`, message: `m-${id}`, isRead: false, entityType: null, entityId: null, dedupeKey: null, createdAt: new Date(), ...over });
const crmRow = (id: string, over: Record<string, any> = {}) => row(id, { entityType: 'sales_crm', entityId: `e-${id}`, dedupeKey: `evt-${id}`, ...over });

function notifications(rows: any[], filters?: NotificationVisibilityFilter[], total = rows.filter((r) => !r.isRead).length) {
  const prisma: any = {
    notification: {
      findMany: jest.fn(async (args: any) => {
        let list = rows.filter((r) => (args.where.entityType ? r.entityType === args.where.entityType : true) && (args.where.isRead === false ? !r.isRead : true));
        list = list.slice(args.skip ?? 0, (args.skip ?? 0) + (args.take ?? list.length));
        return args.select ? list.map((r) => Object.fromEntries(Object.keys(args.select).map((k) => [k, r[k]]))) : list;
      }),
      count: jest.fn(async () => total),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
  };
  return { service: new NotificationsService(prisma, {} as any, filters), prisma };
}

describe('WP-20 S3 NotificationsService visibility', () => {
  it('B-U14 without any filter the queries are exactly the pre-S3 ones', async () => {
    const rows = [row('a'), row('b', { isRead: true })];
    for (const filters of [undefined, []] as const) {
      const { service, prisma } = notifications(rows, filters as any);
      await expect(service.findByUser('u1')).resolves.toEqual(rows.map((r) => expect.objectContaining(r))) /* rows also carry their notification category */;
      expect(prisma.notification.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.notification.findMany).toHaveBeenCalledWith({ where: { userId: 'u1' }, orderBy: { createdAt: 'desc' }, take: 50 });
      await service.findByUser('u1', true);
      expect(prisma.notification.findMany).toHaveBeenLastCalledWith({ where: { userId: 'u1', isRead: false }, orderBy: { createdAt: 'desc' }, take: 50 });
      await expect(service.getUnreadCount('u1')).resolves.toEqual({ count: 1 });
      expect(prisma.notification.count).toHaveBeenCalledWith({ where: { userId: 'u1', isRead: false } });
      expect(prisma.notification.findMany).toHaveBeenCalledTimes(2); // no extra CRM query
    }
  });

  it('B-U14 a registered filter that matches nothing leaves list and count unchanged', async () => {
    const rows = [row('a'), row('b'), crmRow('c')];
    const filter = { filter: jest.fn(async () => new Set<string>()) };
    const { service } = notifications(rows, [filter]);
    await expect(service.findByUser('u1')).resolves.toEqual(rows.map((r) => expect.objectContaining(r))) /* rows also carry their notification category */;
    await expect(service.getUnreadCount('u1')).resolves.toEqual({ count: 3 });
  });

  it('hidden CRM rows leave the list and the unread count; visible CRM and non-CRM rows stay', async () => {
    const rows = [row('plain'), crmRow('seen'), crmRow('gone'), crmRow('gone2', { isRead: true })];
    const filter = { filter: jest.fn(async (_u: string, input: any[]) => new Set(input.filter((r) => r.id.startsWith('gone')).map((r) => r.id))) };
    const { service } = notifications(rows, [filter]);
    expect((await service.findByUser('u1')).map((r: any) => r.id)).toEqual(['plain', 'seen']);
    await expect(service.getUnreadCount('u1')).resolves.toEqual({ count: 2 }); // 3 unread - 1 hidden unread
  });

  it('the filter is handed ids and link keys only, never the title or message', async () => {
    const filter = { filter: jest.fn(async () => new Set<string>()) };
    const { service } = notifications([crmRow('c')], [filter]);
    await service.findByUser('u1');
    expect(Object.keys((filter.filter.mock.calls as any)[0][1][0]).sort()).toEqual(['dedupeKey', 'entityId', 'entityType', 'id']);
  });

  it('a filter cannot hide ids it was not given', async () => {
    const { service } = notifications([row('a')], [{ filter: async () => new Set(['not-a-row']) }]);
    await expect(service.getUnreadCount('u1')).resolves.toEqual({ count: 1 });
    expect((await service.findByUser('u1')).map((r: any) => r.id)).toEqual(['a']);
  });

  it('a failing filter hides the CRM rows only and never breaks or hides non-CRM rows (list and count)', async () => {
    const rows = [row('plain1'), crmRow('c1'), row('plain2'), crmRow('c2')];
    const { service } = notifications(rows, [{ filter: async () => { throw new Error('SECRET-RECORD-NAME exploded'); } }]);
    expect((await service.findByUser('u1')).map((r: any) => r.id)).toEqual(['plain1', 'plain2']);
    await expect(service.getUnreadCount('u1')).resolves.toEqual({ count: 2 });
  });

  it('one failing filter does not stop a healthy one from hiding its rows', async () => {
    const rows = [row('p'), crmRow('c'), row('x')];
    const { service } = notifications(rows, [{ filter: async () => { throw new Error('boom'); } }, { filter: async () => new Set(['x']) }]);
    expect((await service.findByUser('u1')).map((r: any) => r.id)).toEqual(['p']);
  });

  it('a failing filter writes no record data to the log', async () => {
    const { service } = notifications([crmRow('c')], [{ filter: async () => { throw new Error('Acme Corp secret'); } }]);
    const warn = jest.spyOn((service as any).logger, 'warn').mockImplementation(() => undefined);
    await service.findByUser('u1');
    for (const call of warn.mock.calls) expect(JSON.stringify(call)).not.toMatch(/Acme|secret|c\b.*e-c/);
  });

  it('the list is refilled (bounded) when hidden rows shorten the first page', async () => {
    const rows = Array.from({ length: 120 }, (_, i) => (i < 10 ? crmRow(`h${i}`) : row(`v${i}`)));
    const filter = { filter: async (_u: string, input: any[]) => new Set(input.filter((r) => r.id.startsWith('h')).map((r) => r.id)) };
    const { service, prisma } = notifications(rows, [filter]);
    const out = await service.findByUser('u1');
    expect(out).toHaveLength(50);
    expect(out.some((r: any) => r.id.startsWith('h'))).toBe(false);
    expect(prisma.notification.findMany.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it('the count inspects at most 200 CRM rows and never goes below zero', async () => {
    const rows = Array.from({ length: 260 }, (_, i) => crmRow(`c${i}`));
    const seen: number[] = [];
    const filter = { filter: async (_u: string, input: any[]) => { seen.push(input.length); return new Set(input.map((r) => r.id)); } };
    const { service, prisma } = notifications(rows, [filter], 260);
    await expect(service.getUnreadCount('u1')).resolves.toEqual({ count: 60 });
    expect(seen).toEqual([200]);
    expect(prisma.notification.findMany.mock.calls[0][0].take).toBe(200);
    const { service: s2 } = notifications([crmRow('only')], [{ filter: async () => new Set(['only']) }], 0);
    await expect(s2.getUnreadCount('u1')).resolves.toEqual({ count: 0 });
  });

  it('mark-one-read and mark-all-read are unchanged and ignore filters', async () => {
    const filter = { filter: jest.fn(async () => new Set<string>()) };
    const { service, prisma } = notifications([], [filter]);
    await service.markRead('n1', 'u1');
    await service.markAllRead('u1');
    expect(prisma.notification.updateMany).toHaveBeenNthCalledWith(1, { where: { id: 'n1', userId: 'u1' }, data: { isRead: true } });
    expect(prisma.notification.updateMany).toHaveBeenNthCalledWith(2, { where: { userId: 'u1', isRead: false }, data: { isRead: true } });
    expect(filter.filter).not.toHaveBeenCalled();
  });
});

type Entitlement = { userId: string; hasWorkspaceAccess: boolean; actions: string[] };
function provider(options: { entitlement?: Partial<Entitlement>; links?: any[]; leads?: string[]; requirements?: string[]; followups?: Array<{ id: string; leadId: string }>; clients?: string[]; trainers?: string[]; fail?: string } = {}) {
  const entitlement: Entitlement = { userId: 'u1', hasWorkspaceAccess: true, actions: ['clients.view', 'trainers.view'], ...options.entitlement };
  const pick = (name: string, ids: string[] | undefined, args: any) => (options.fail === name ? Promise.reject(new Error(`${name} down: SECRET`)) : Promise.resolve((ids ?? []).filter((id) => args.where.AND ? args.where.AND[0].id.in.includes(id) : args.where.id.in.includes(id)).map((id) => ({ id }))));
  const prisma: any = {
    salesCrmNotification: { findMany: jest.fn(async () => { if (options.fail === 'links') throw new Error('links down'); return options.links ?? []; }) },
    followUp: { findMany: jest.fn(async () => options.followups ?? []) },
    lead: { findMany: jest.fn(async (a: any) => pick('lead', options.leads, a)) },
    requirement: { findMany: jest.fn(async (a: any) => pick('requirement', options.requirements, a)) },
    salesCrmClient: { findMany: jest.fn(async (a: any) => pick('client', options.clients, a)) },
    salesCrmTrainer: { findMany: jest.fn(async (a: any) => pick('trainer', options.trainers, a)) },
    user: { findMany: jest.fn(), findUnique: jest.fn() },
  };
  const authorization = { snapshot: jest.fn(async () => entitlement) };
  const access = { buildLeadWhereForUser: jest.fn(async () => ({ deletedAt: null })), buildRequirementWhere: jest.fn(async () => ({})) };
  const registry: any[] = [];
  const instance = new SalesCrmNotificationVisibilityProvider(prisma, authorization as any, access as any, registry);
  return { instance, prisma, authorization, access, registry };
}
const link = (id: string, over: Record<string, any> = {}) => ({ sourceEventId: `evt-${id}`, entityType: 'lead', entityId: `e-${id}`, leadId: null, requirementId: null, followupId: null, ...over });
const rowsFor = (ids: string[]) => ids.map((id) => ({ id, entityType: 'sales_crm', entityId: `e-${id}`, dedupeKey: `evt-${id}` }));

describe('WP-20 S3 Sales CRM visibility provider', () => {
  it('registers itself once on module init', () => {
    const { instance, registry } = provider();
    instance.onModuleInit(); instance.onModuleInit();
    expect(registry).toEqual([instance]);
  });

  it('with no CRM rows it does nothing: no snapshot, no query', async () => {
    const { instance, authorization, prisma } = provider();
    const hidden = await instance.filter('u1', [{ id: 'p', entityType: null, entityId: null, dedupeKey: null }, { id: 'q', entityType: 'ticket', entityId: 'x', dedupeKey: null }]);
    expect(hidden.size).toBe(0);
    expect(authorization.snapshot).not.toHaveBeenCalled();
    expect(prisma.salesCrmNotification.findMany).not.toHaveBeenCalled();
  });

  it('no workspace access hides every CRM row and leaves non-CRM rows alone, with no record query', async () => {
    const { instance, prisma } = provider({ entitlement: { hasWorkspaceAccess: false }, links: [link('a')], leads: ['e-a'] });
    const hidden = await instance.filter('u1', [...rowsFor(['a', 'b']), { id: 'plain', entityType: null, entityId: null, dedupeKey: null }]);
    expect([...hidden].sort()).toEqual(['a', 'b']);
    expect(prisma.lead.findMany).not.toHaveBeenCalled();
    expect(prisma.salesCrmNotification.findMany).not.toHaveBeenCalled();
  });

  it('a snapshot for a different user hides everything', async () => {
    const { instance } = provider({ entitlement: { userId: 'someone-else' }, links: [link('a')], leads: ['e-a'] });
    expect([...(await instance.filter('u1', rowsFor(['a'])))]).toEqual(['a']);
  });

  it('B-U14 one snapshot and grouped queries for 50 rows of every type: never a query per row', async () => {
    const ids = Array.from({ length: 50 }, (_, i) => `r${i}`);
    const types = ['lead', 'requirement', 'followup', 'client', 'trainer'];
    const links = ids.map((id, i) => link(id, { entityType: types[i % 5], entityId: `e-${id}`, leadId: types[i % 5] === 'lead' ? `L-${id}` : null, requirementId: types[i % 5] === 'requirement' ? `R-${id}` : null, followupId: types[i % 5] === 'followup' ? `F-${id}` : null }));
    const followups = links.filter((l) => l.followupId).map((l) => ({ id: l.followupId, leadId: `FL-${l.followupId}` }));
    const { instance, prisma, authorization, access } = provider({
      links, followups,
      leads: [...links.filter((l) => l.leadId).map((l) => l.leadId as string), ...followups.map((f) => f.leadId)],
      requirements: links.filter((l) => l.requirementId).map((l) => l.requirementId as string),
      clients: links.filter((l) => l.entityType === 'client').map((l) => l.entityId),
      trainers: links.filter((l) => l.entityType === 'trainer').map((l) => l.entityId),
    });
    const hidden = await instance.filter('u1', rowsFor(ids));
    expect(hidden.size).toBe(0);
    expect(authorization.snapshot).toHaveBeenCalledTimes(1);
    for (const model of [prisma.salesCrmNotification, prisma.followUp, prisma.lead, prisma.requirement, prisma.salesCrmClient, prisma.salesCrmTrainer]) expect(model.findMany).toHaveBeenCalledTimes(1);
    expect(access.buildLeadWhereForUser).toHaveBeenCalledTimes(1);
    expect(access.buildRequirementWhere).toHaveBeenCalledTimes(1);
    const calls = Object.values(prisma).flatMap((m: any) => Object.values(m)).reduce((n: number, fn: any) => n + (fn.mock?.calls.length ?? 0), 0);
    expect(calls).toBe(6); // links + followups + leads + requirements + clients + trainers
    // follow-up leads and direct leads are checked together
    expect(prisma.lead.findMany.mock.calls[0][0].where.AND[0].id.in).toHaveLength(20);
  });

  it('hides only the rows whose record is out of scope, per type', async () => {
    const { instance } = provider({
      links: [link('l1', { leadId: 'L1' }), link('l2', { leadId: 'L2' }), link('q1', { entityType: 'requirement', requirementId: 'Q1' }), link('q2', { entityType: 'requirement', requirementId: 'Q2' }), link('f1', { entityType: 'followup', followupId: 'F1' }), link('f2', { entityType: 'followup', followupId: 'F2' })],
      followups: [{ id: 'F1', leadId: 'L1' }, { id: 'F2', leadId: 'L9' }],
      leads: ['L1'], requirements: ['Q1'],
    });
    expect([...(await instance.filter('u1', rowsFor(['l1', 'l2', 'q1', 'q2', 'f1', 'f2'])))].sort()).toEqual(['f2', 'l2', 'q2']);
  });

  it('client and trainer rows need their view action and an unarchived record', async () => {
    const links = [link('c', { entityType: 'client', entityId: 'C1' }), link('t', { entityType: 'trainer', entityId: 'T1' })];
    const withActions = provider({ links, clients: ['C1'], trainers: ['T1'] });
    expect((await withActions.instance.filter('u1', rowsFor(['c', 't']))).size).toBe(0);
    expect(withActions.prisma.salesCrmClient.findMany.mock.calls[0][0].where).toMatchObject({ archivedAt: null });
    const without = provider({ entitlement: { actions: [] }, links, clients: ['C1'], trainers: ['T1'] });
    expect([...(await without.instance.filter('u1', rowsFor(['c', 't'])))].sort()).toEqual(['c', 't']);
    expect(without.prisma.salesCrmClient.findMany).not.toHaveBeenCalled();
  });

  it('system rows stay visible only while the person has workspace access and need no record query', async () => {
    const { instance, prisma } = provider({ links: [link('s', { entityType: 'system', entityId: 'sys' })] });
    expect((await instance.filter('u1', rowsFor(['s']))).size).toBe(0);
    expect(prisma.lead.findMany).not.toHaveBeenCalled();
  });

  it('unknown entity types, missing links, malformed ids and a missing dedupe key all fail closed', async () => {
    const { instance } = provider({
      links: [link('deal', { entityType: 'deal' }), link('weird', { entityType: 'something_new' }), link('long', { leadId: 'x'.repeat(101) }), link('empty', { entityType: 'lead', leadId: null, entityId: '' }), link('num', { leadId: 42 as any }), link('ok', { leadId: 'L1' })],
      leads: ['L1'],
    });
    const rows = [...rowsFor(['deal', 'weird', 'long', 'empty', 'num', 'ok', 'nolink']), { id: 'nokey', entityType: 'sales_crm', entityId: 'x', dedupeKey: null }];
    expect([...(await instance.filter('u1', rows))].sort()).toEqual(['deal', 'empty', 'long', 'nokey', 'nolink', 'num', 'weird']);
  });

  it.each(['links', 'lead', 'requirement', 'client', 'trainer'])('a failing %s lookup hides every CRM row and leaks nothing', async (fail) => {
    const { instance } = provider({
      fail, links: [link('a', { leadId: 'L1' }), link('b', { entityType: 'requirement', requirementId: 'Q1' }), link('c', { entityType: 'client', entityId: 'C1' }), link('d', { entityType: 'trainer', entityId: 'T1' })],
      leads: ['L1'], requirements: ['Q1'], clients: ['C1'], trainers: ['T1'],
    });
    const hidden = await instance.filter('u1', [...rowsFor(['a', 'b', 'c', 'd']), { id: 'plain', entityType: null, entityId: null, dedupeKey: null }]);
    expect([...hidden].sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('a snapshot failure hides every CRM row', async () => {
    const { instance, authorization } = provider({ links: [link('a', { leadId: 'L1' })], leads: ['L1'] });
    authorization.snapshot.mockRejectedValueOnce(new Error('db down'));
    expect([...(await instance.filter('u1', rowsFor(['a'])))]).toEqual(['a']);
  });

  it('the source reads no role name, runs no per-row query and does not log', () => {
    const source = fs.readFileSync(path.join(COMMON, 'sales-crm-notification-visibility.provider.ts'), 'utf8');
    expect(source).not.toMatch(/SUPER_ADMIN|'ADMIN'|roleName|role:\s*\{\s*name/);
    expect(source).not.toMatch(/findUnique|findFirst|\.count\(/);
    expect(source).not.toMatch(/Logger|console\./);
    // no database call sits inside a per-row loop
    for (const match of source.matchAll(/for \(const \w+ of (?:crm|rows)\) \{([\s\S]*?)\n      \}/g)) expect(match[1]).not.toMatch(/await|prisma/);
  });
});
