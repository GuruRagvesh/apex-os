/**
 * Insights switches against real PostgreSQL: InsightsSwitchesService.set.
 *
 * Throwaway database only (db-guard). Switches are turned on and off here as
 * part of the test; every switch is off again when the suite ends.
 *
 * Proves:
 *  - the audit entry's content (actor = user.id with no `sub`, entity,
 *    action, from/to, full before/after maps, metadata), no-op writes
 *    nothing, other switches and unknown stored keys are kept;
 *  - atomic: a failure in the audit insert leaves the setting unchanged; a
 *    failure after the setting and the audit entry were both written rolls
 *    both back (nothing half-saved);
 *  - availability (the dashboards' own 404 check) reflects a change on the
 *    next read;
 *  - concurrency: ten parallel toggles of different dashboards all survive
 *    with ten audit entries; two parallel opposite toggles of the same
 *    dashboard from two separate connections end consistent with the newest
 *    audit entry.
 */
import { PrismaService } from '../../src/prisma/prisma.service';
import { InsightsSwitchesService } from '../../src/modules/platform/insights/switches/insights-switches.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { SettingsService } from '../../src/modules/platform/settings/settings.service';
import { DASHBOARD_KEYS } from '../../src/modules/platform/insights/insights-dashboards';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const SUPER_ID = 'u-i11-super';
const ROLE_ID = 'r-i11-super';
const ALL_OFF = Object.fromEntries(DASHBOARD_KEYS.map((k) => [k, false]));
const ACTION = 'INSIGHTS_SWITCH_CHANGED';
// No `sub`: the JWT strategy returns the user row, which has `id`.
const actor = { id: SUPER_ID, role: { id: ROLE_ID, name: 'SUPER_ADMIN' }, isHR: false };

/** A Prisma stand-in whose transactions hand the service a wrapped `tx`. */
function withTx(prisma: PrismaService, wrap: (tx: any) => any): PrismaService {
  return new Proxy(prisma, {
    get(target, prop, receiver) {
      if (prop === '$transaction') {
        return (fn: (tx: any) => Promise<unknown>, opts: unknown) => target.$transaction((tx) => fn(wrap(tx)), opts as any);
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

describe('I11 insights switches (PostgreSQL)', () => {
  let prisma: PrismaService;
  let second: PrismaService;
  let service: InsightsSwitchesService;
  let availability: InsightsAvailabilityService;

  const stored = async () => (await prisma.appSetting.findUnique({ where: { key: 'insights' } }))?.value ?? null;
  const events = () => prisma.operationalEvent.findMany({ where: { action: ACTION }, orderBy: [{ timestamp: 'asc' }, { id: 'asc' }] });
  const reset = async (value: Record<string, unknown> | null) => {
    await prisma.operationalEvent.deleteMany({ where: { action: ACTION } });
    await prisma.appSetting.deleteMany({ where: { key: 'insights' } });
    if (value) await prisma.appSetting.create({ data: { key: 'insights', value: value as any } });
  };

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    second = new PrismaService();
    await second.$connect();
    const role = await prisma.role.upsert({ where: { name: 'SUPER_ADMIN' }, update: {}, create: { id: ROLE_ID, name: 'SUPER_ADMIN', level: 0 } });
    actor.role.id = role.id;
    await prisma.user.upsert({
      where: { id: SUPER_ID },
      update: {},
      create: { id: SUPER_ID, email: 'i11-super@integration.invalid', name: 'Synthetic Super Admin', password: 'not-a-login-i11', roleId: role.id, isActive: true } as any,
    });
    service = new InsightsSwitchesService(prisma);
    availability = new InsightsAvailabilityService(new SettingsService(prisma, { log: async () => undefined } as any), { mode: async () => ({ mode: 'OFF' }) } as any);
  });

  afterAll(async () => {
    await prisma.operationalEvent.deleteMany({ where: { action: ACTION } });
    await prisma.appSetting.upsert({ where: { key: 'insights' }, update: { value: ALL_OFF }, create: { key: 'insights', value: ALL_OFF } });
    await prisma.user.deleteMany({ where: { id: SUPER_ID } });
    await second.$disconnect();
    await prisma.$disconnect();
  });

  describe('the audit entry', () => {
    beforeEach(() => reset({ ...ALL_OFF, sales: true, legacyKey: 'kept' }));

    it('is written with the change and carries actor, entity, from/to, maps and metadata', async () => {
      const view = await service.set(actor, 'people', true, '  People pilot  ');
      expect(view.dashboards.find((d) => d.key === 'people')).toMatchObject({ on: true, lastChange: { byId: SUPER_ID, byName: 'Synthetic Super Admin', reason: 'People pilot' } });
      expect(await stored()).toEqual({ ...ALL_OFF, sales: true, people: true, legacyKey: 'kept' });
      const [event, ...rest] = await events();
      expect(rest).toHaveLength(0);
      expect(event).toMatchObject({
        actorId: SUPER_ID,
        entityType: 'AppSetting',
        entityId: 'insights.people',
        action: ACTION,
        fromState: 'false',
        toState: 'true',
        beforeValue: { ...ALL_OFF, sales: true },
        afterValue: { ...ALL_OFF, sales: true, people: true },
        metadata: { dashboard: 'people', reason: 'People pilot', readers: ['COMPANY', 'ADMIN'] },
      });
      expect((await prisma.appSetting.findUniqueOrThrow({ where: { key: 'insights' } })).updatedBy).toBe(SUPER_ID);
    });

    it('a no-op writes nothing', async () => {
      const before = await prisma.appSetting.findUniqueOrThrow({ where: { key: 'insights' } });
      await service.set(actor, 'sales', true, 'already on');
      await service.set(actor, 'leave', false, 'already off');
      expect(await events()).toHaveLength(0);
      const after = await prisma.appSetting.findUniqueOrThrow({ where: { key: 'insights' } });
      expect(after.updatedAt).toEqual(before.updatedAt);
    });

    it('creates the row from the all-off defaults when there is none', async () => {
      await reset(null);
      await service.set(actor, 'company', true, 'first change');
      expect(await stored()).toEqual({ ...ALL_OFF, company: true });
      expect((await events())[0].beforeValue).toEqual(ALL_OFF);
    });
  });

  describe('atomic: the change and its audit entry are saved together or not at all', () => {
    beforeEach(() => reset({ ...ALL_OFF }));

    it('a failure in the audit insert leaves the setting unchanged (rolled back)', async () => {
      const failing = new InsightsSwitchesService(withTx(prisma, (tx) => new Proxy(tx, {
        get(target, prop) {
          if (prop === 'operationalEvent') return { create: async () => { throw new Error('injected audit failure'); } };
          return Reflect.get(target, prop);
        },
      })));
      await expect(failing.set(actor, 'people', true, 'will fail')).rejects.toThrow('injected audit failure');
      expect(await stored()).toEqual(ALL_OFF);
      expect(await events()).toHaveLength(0);
    });

    it('a failure after both writes rolls both back', async () => {
      const failing = new InsightsSwitchesService(withTx(prisma, (tx) => new Proxy(tx, {
        get(target, prop) {
          if (prop === 'operationalEvent') {
            return { create: async (args: any) => { await target.operationalEvent.create(args); throw new Error('injected failure after the writes'); } };
          }
          return Reflect.get(target, prop);
        },
      })));
      await expect(failing.set(actor, 'people', true, 'will fail late')).rejects.toThrow('injected failure after the writes');
      expect(await stored()).toEqual(ALL_OFF);
      expect(await events()).toHaveLength(0);
    });

    it('a row that did not exist is not created when the audit insert fails', async () => {
      await reset(null);
      const failing = new InsightsSwitchesService(withTx(prisma, (tx) => new Proxy(tx, {
        get(target, prop) {
          if (prop === 'operationalEvent') return { create: async () => { throw new Error('injected audit failure'); } };
          return Reflect.get(target, prop);
        },
      })));
      await expect(failing.set(actor, 'people', true, 'will fail')).rejects.toThrow();
      expect(await stored()).toBeNull();
    });
  });

  describe('takes effect on the next read', () => {
    beforeEach(() => reset(null));

    it.each(DASHBOARD_KEYS)('%s: on, then off', async (key) => {
      expect(await availability.isOn(key)).toBe(false);
      await service.set(actor, key, true, `on for ${key}`);
      expect(await availability.isOn(key)).toBe(true);
      await service.set(actor, key, false, `off for ${key}`);
      expect(await availability.isOn(key)).toBe(false);
    });
  });

  describe('concurrent changes', () => {
    beforeEach(() => reset(null));

    it('ten parallel toggles of different dashboards all survive, with ten audit entries', async () => {
      const results = await Promise.allSettled(DASHBOARD_KEYS.map((key) => service.set(actor, key, true, `parallel ${key}`)));
      expect(results.filter((r) => r.status === 'rejected')).toEqual([]);
      expect(await stored()).toEqual(Object.fromEntries(DASHBOARD_KEYS.map((k) => [k, true])));
      const all = await events();
      expect(all).toHaveLength(10);
      expect(all.map((e) => e.entityId).sort()).toEqual(DASHBOARD_KEYS.map((k) => `insights.${k}`).sort());
      // Every entry's "after" includes every change made before it: no lost update.
      const last = all[all.length - 1];
      expect(last.afterValue).toEqual(Object.fromEntries(DASHBOARD_KEYS.map((k) => [k, true])));
    });

    it('ten parallel toggles from two separate connections all survive', async () => {
      const other = new InsightsSwitchesService(second);
      const results = await Promise.allSettled(DASHBOARD_KEYS.map((key, i) => (i % 2 ? other : service).set(actor, key, true, `two connections ${key}`)));
      expect(results.filter((r) => r.status === 'rejected')).toEqual([]);
      expect(await stored()).toEqual(Object.fromEntries(DASHBOARD_KEYS.map((k) => [k, true])));
      expect(await events()).toHaveLength(10);
    });

    it('two parallel opposite toggles of the same dashboard end consistent with the newest audit entry', async () => {
      await reset({ ...ALL_OFF, tickets: true });
      for (let round = 0; round < 5; round++) {
        const other = new InsightsSwitchesService(second);
        const results = await Promise.allSettled([
          service.set(actor, 'tickets', false, `round ${round} off`),
          other.set(actor, 'tickets', true, `round ${round} on`),
        ]);
        expect(results.filter((r) => r.status === 'rejected')).toEqual([]);
        const value = (await stored()) as Record<string, boolean>;
        const newest = (await events()).at(-1)!;
        expect(String(value.tickets)).toBe(newest.toState);
        expect((newest.afterValue as any).tickets).toBe(value.tickets);
        expect(Object.entries(value).filter(([k, v]) => k !== 'tickets' && v).length).toBe(0);
      }
      const view = await service.list(actor);
      const latest = (await events()).at(-1)!;
      expect(view.dashboards.find((d) => d.key === 'tickets')!.lastChange!.reason).toBe((latest.metadata as any).reason);
    });
  });
});
