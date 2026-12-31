/**
 * WP-20 S5: the Sales CRM realtime refresh helper.
 *   F-U3  a duplicate envelope id invalidates once and adds no notification row
 *   F-U7  ten events inside 250 ms make one invalidation per prefix; only active queries refetch
 *   F-U13 reconnect recovery is one CRM-wide refetch plus one entitlement refresh per 30 s, with no interval timer
 * plus: topic map, unknown topics, the account/entitlement gate, local events, bell and popup flags, dedupe memory.
 */
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import {
  SALES_CRM_COALESCE_MS,
  SALES_CRM_COMMUNICATIONS_CHANGED_EVENT,
  SALES_CRM_DATABASE_CHANGED_EVENT,
  SALES_CRM_DEDUPE_SIZE,
  SALES_CRM_RECOVERY_COOLDOWN_MS,
  SALES_CRM_TOPIC_RESOURCES,
  createSalesCrmRealtime,
  type SalesCrmRealtimeEnvelope,
} from '../sales-crm-realtime';

const UID = 'u1';
let envelopeCounter = 0;
const envelope = (topics: string[], over: Partial<SalesCrmRealtimeEnvelope> = {}): SalesCrmRealtimeEnvelope => ({ v: 1, id: `evt-${++envelopeCounter}`, n: null, t: topics, p: 0, ...over });

function setup(options: { authUser?: string | null; access?: Record<string, any>; now?: () => number } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: 60_000 } } });
  const state = {
    authUser: options.authUser === undefined ? UID : options.authUser,
    access: { state: 'ready', userId: UID, entitlement: { hasWorkspaceAccess: true }, ...options.access },
  };
  const refreshAccess = jest.fn(async () => null);
  const notify = jest.fn();
  const dispatchWindowEvent = jest.fn();
  const realtime = createSalesCrmRealtime({
    queryClient, userId: UID, getAuthUserId: () => state.authUser, getAccess: () => state.access as any, refreshAccess, notify, dispatchWindowEvent, now: options.now,
  });
  const reads: Record<string, jest.Mock> = {};
  const observers: Array<() => void> = [];
  /** Registers a query. `active` keeps an observer subscribed (a screen on show); otherwise it is only cached. */
  const query = async (key: unknown[], active: boolean) => {
    const name = JSON.stringify(key);
    reads[name] = jest.fn(async () => ({ at: Date.now() }));
    if (active) {
      const observer = new QueryObserver(queryClient, { queryKey: key, queryFn: reads[name] });
      observers.push(observer.subscribe(() => undefined));
      await queryClient.fetchQuery({ queryKey: key, queryFn: reads[name] });
      reads[name].mockClear();
    } else {
      await queryClient.fetchQuery({ queryKey: key, queryFn: reads[name] });
      reads[name].mockClear();
    }
    return reads[name];
  };
  return { queryClient, state, realtime, refreshAccess, notify, dispatchWindowEvent, query, reads, stop: () => { observers.forEach((unsubscribe) => unsubscribe()); realtime.dispose(); queryClient.clear(); } };
}

const settle = async () => { await Promise.resolve(); await Promise.resolve(); };

beforeEach(() => { jest.useFakeTimers(); envelopeCounter = 0; });
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe('F-U3 duplicates', () => {
  it('a repeated envelope id invalidates once and never adds a notification row', async () => {
    const h = setup();
    const spy = jest.spyOn(h.queryClient, 'invalidateQueries');
    h.queryClient.setQueryData(['notifications'], [{ id: 'keep' }]);
    h.queryClient.setQueryData(['notifications-count'], { count: 2 });
    const same = envelope(['dashboard']);
    h.realtime.applySalesCrmRealtime(same);
    h.realtime.applySalesCrmRealtime({ ...same });
    h.realtime.applySalesCrmRealtime({ ...same, n: 'notif-9' });
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(spy).toHaveBeenCalledTimes(2); // dashboard and team-dashboard
    expect(h.queryClient.getQueryData(['notifications'])).toEqual([{ id: 'keep' }]);
    expect(h.queryClient.getQueryData(['notifications-count'])).toEqual({ count: 2 });
    h.stop();
  });

  it('remembers only the last 200 ids: an old id is accepted again, a recent one is still a duplicate', () => {
    const h = setup();
    const spy = jest.spyOn(h.queryClient, 'invalidateQueries');
    const first = envelope(['dashboard']);
    h.realtime.applySalesCrmRealtime(first);
    const ids: SalesCrmRealtimeEnvelope[] = [];
    for (let i = 0; i < SALES_CRM_DEDUPE_SIZE; i++) { const next = envelope(['dashboard']); ids.push(next); h.realtime.applySalesCrmRealtime(next); }
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    spy.mockClear();
    h.realtime.applySalesCrmRealtime(ids[ids.length - 1]); // still remembered
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(spy).not.toHaveBeenCalled();
    h.realtime.applySalesCrmRealtime(first); // evicted
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(spy).toHaveBeenCalledTimes(2);
    h.stop();
  });
});

describe('F-U7 coalescing and active-only refetch', () => {
  it('refreshes the visible team dashboard and open drilldown once per save burst, never on an idle interval', async () => {
    const h = setup();
    const dashboard = await h.query(['sales-crm', 'team-dashboard', UID, 'dashboard', '{}'], true);
    const popup = await h.query(['sales-crm', 'team-dashboard', UID, 'records', 'activities'], true);
    const otherAccount = await h.query(['sales-crm', 'team-dashboard', 'u2', 'dashboard'], true);
    jest.advanceTimersByTime(60_000);
    await settle();
    expect(dashboard).not.toHaveBeenCalled();
    const saved = envelope(['leads', 'dashboard']);
    h.realtime.applySalesCrmRealtime(saved);
    h.realtime.applySalesCrmRealtime(saved);
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    await settle();
    expect(dashboard).toHaveBeenCalledTimes(1);
    expect(popup).toHaveBeenCalledTimes(1);
    expect(otherAccount).not.toHaveBeenCalled();
    h.stop();
  });
  it('ten events inside 250 ms make one invalidation per affected prefix, after the window and not before', () => {
    const h = setup();
    const spy = jest.spyOn(h.queryClient, 'invalidateQueries');
    for (let i = 0; i < 10; i++) h.realtime.applySalesCrmRealtime(envelope(['leads', 'dashboard']));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS - 1);
    expect(spy).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(spy).toHaveBeenCalledTimes(5); // leads, lead, journey, dashboard, team-dashboard
    for (const [filters] of spy.mock.calls) expect(filters).toMatchObject({ queryKey: ['sales-crm'], refetchType: 'active' });
    // a later burst is a new window
    h.realtime.applySalesCrmRealtime(envelope(['dashboard']));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(spy).toHaveBeenCalledTimes(7);
    h.stop();
  });

  it('only active queries refetch; inactive ones are marked stale and left alone', async () => {
    const h = setup();
    const activeLeads = await h.query(['sales-crm', 'leads', UID, false], true);
    const inactiveLeads = await h.query(['sales-crm', 'lead', UID, 'l1'], false);
    const dashboard = await h.query(['sales-crm', 'dashboard', UID, 'month'], true);
    h.realtime.applySalesCrmRealtime(envelope(['leads']));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    await settle();
    expect(activeLeads).toHaveBeenCalledTimes(1);
    expect(inactiveLeads).not.toHaveBeenCalled();
    expect(h.queryClient.getQueryState(['sales-crm', 'lead', UID, 'l1'])?.isInvalidated).toBe(true);
    expect(dashboard).not.toHaveBeenCalled(); // a topic that did not name it
    h.stop();
  });

  it('touches only keys that start with "sales-crm" and carry the signed-in user id', async () => {
    const h = setup();
    const mine = await h.query(['sales-crm', 'leads', UID], true);
    const someoneElses = await h.query(['sales-crm', 'leads', 'u2'], true);
    const notCrm = await h.query(['leads', UID], true);
    const bell = await h.query(['notifications'], true);
    h.realtime.applySalesCrmRealtime(envelope(['leads']));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    await settle();
    expect(mine).toHaveBeenCalledTimes(1);
    for (const read of [someoneElses, notCrm, bell]) expect(read).not.toHaveBeenCalled();
    h.stop();
  });

  it('every mapped topic names only CRM resources, and requirement keys that carry the user id deeper are found', async () => {
    for (const resources of Object.values(SALES_CRM_TOPIC_RESOURCES)) for (const resource of resources) expect(resource).toMatch(/^[a-z-]+$/);
    const h = setup();
    const detail = await h.query(['sales-crm', 'requirements', 'detail', UID, 'r1'], true);
    const clientReqs = await h.query(['sales-crm', 'client-requirements', UID, 'c1', '', 1], true);
    h.realtime.applySalesCrmRealtime(envelope(['requirements']));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    await settle();
    expect(detail).toHaveBeenCalledTimes(1);
    expect(clientReqs).toHaveBeenCalledTimes(1);
    h.stop();
  });
});

describe('owner lists', () => {
  it('one lead-owners event refreshes both the assignment list and the Owner filter list through the shared prefix, and nothing else', async () => {
    const h = setup();
    const assignment = await h.query(['sales-crm', 'lead-owners', UID], true);
    const filter = await h.query(['sales-crm', 'lead-owners', UID, 'filter'], true);
    const leads = await h.query(['sales-crm', 'leads', UID], true);
    h.realtime.applySalesCrmRealtime(envelope(['lead-owners']));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    await settle();
    expect(assignment).toHaveBeenCalledTimes(1);
    expect(filter).toHaveBeenCalledTimes(1);
    expect(leads).not.toHaveBeenCalled();
    h.stop();
  });
});

describe('topics', () => {
  it.each([['nonsense'], ['constructor'], ['__proto__'], ['toString'], ['hasOwnProperty'], ['']])('an unknown topic (%p) does nothing', (topic) => {
    const h = setup();
    const spy = jest.spyOn(h.queryClient, 'invalidateQueries');
    expect(() => h.realtime.applySalesCrmRealtime(envelope([topic]))).not.toThrow();
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(spy).not.toHaveBeenCalled();
    expect(h.dispatchWindowEvent).not.toHaveBeenCalled();
    expect(h.refreshAccess).not.toHaveBeenCalled();
    h.stop();
  });

  it('a non-string topic or a malformed envelope is ignored safely', () => {
    const h = setup();
    const spy = jest.spyOn(h.queryClient, 'invalidateQueries');
    h.realtime.applySalesCrmRealtime({ v: 1, id: 'x', n: null, t: [1, null, {}] as any, p: 0 });
    h.realtime.applySalesCrmRealtime(null as any);
    h.realtime.applySalesCrmRealtime({ v: 1, id: 5, n: null, t: ['leads'], p: 0 } as any);
    h.realtime.applySalesCrmRealtime({ v: 1, id: 'y', n: null, t: 'leads', p: 0 } as any);
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(spy).not.toHaveBeenCalled();
    h.stop();
  });

  it('known topics map as the plan says', () => {
    expect(SALES_CRM_TOPIC_RESOURCES).toMatchObject({
      leads: ['leads', 'lead', 'journey'], 'lead-owners': ['lead-owners'], followups: ['followups', 'journey'],
      deals: ['deals', 'journey'], clients: ['clients', 'client', 'client-contacts'], trainers: ['trainers', 'trainer'], dashboard: ['dashboard', 'team-dashboard'],
      analytics: ['analytics'], settings: ['settings', 'lead-columns'], audit: ['audit'],
    });
    expect(SALES_CRM_TOPIC_RESOURCES.requirements).toEqual(['requirements', 'client-requirements', 'trainer-requirements', 'journey']);
  });

  it('database and communications tell the screens through a window event with no detail; access re-reads the entitlement once', () => {
    const h = setup();
    h.realtime.applySalesCrmRealtime(envelope(['database', 'communications', 'access']));
    h.realtime.applySalesCrmRealtime(envelope(['database', 'access']));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(h.dispatchWindowEvent.mock.calls).toEqual([[SALES_CRM_DATABASE_CHANGED_EVENT], [SALES_CRM_COMMUNICATIONS_CHANGED_EVENT]]);
    expect(h.refreshAccess).toHaveBeenCalledTimes(1);
    expect(h.refreshAccess).toHaveBeenCalledWith(UID);
    h.stop();
  });

  it('the real window events carry no detail and no data', () => {
    const received: Event[] = [];
    const listen = (name: string) => window.addEventListener(name, (event) => received.push(event));
    listen(SALES_CRM_DATABASE_CHANGED_EVENT); listen(SALES_CRM_COMMUNICATIONS_CHANGED_EVENT);
    const queryClient = new QueryClient();
    const realtime = createSalesCrmRealtime({ queryClient, userId: UID, getAuthUserId: () => UID, getAccess: () => ({ state: 'ready', userId: UID, entitlement: { hasWorkspaceAccess: true } }), refreshAccess: async () => null });
    realtime.applySalesCrmRealtime(envelope(['database', 'communications'], { n: 'secret-notification-id' }));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(received.map((event) => event.type).sort()).toEqual([SALES_CRM_COMMUNICATIONS_CHANGED_EVENT, SALES_CRM_DATABASE_CHANGED_EVENT].sort());
    for (const event of received) {
      expect(event instanceof CustomEvent).toBe(false);
      expect((event as any).detail).toBeUndefined();
    }
    realtime.dispose();
  });
});

describe('the account and entitlement gate (plan 8.4 rule 1)', () => {
  const fires = (h: ReturnType<typeof setup>) => {
    const spy = jest.spyOn(h.queryClient, 'invalidateQueries');
    h.realtime.applySalesCrmRealtime(envelope(['dashboard']));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    const called = spy.mock.calls.length > 0;
    h.stop();
    return called;
  };

  it('acts for the signed-in account with a ready entitlement that grants the workspace', () => {
    expect(fires(setup())).toBe(true);
  });

  it.each([
    ['another account is signed in', { authUser: 'u2' }],
    ['nobody is signed in', { authUser: null }],
    ['the entitlement belongs to another account', { access: { userId: 'u2' } }],
    ['the entitlement is still loading', { access: { state: 'loading' } }],
    ['the entitlement check failed', { access: { state: 'error', entitlement: null } }],
    ['the workspace is not granted', { access: { entitlement: { hasWorkspaceAccess: false } } }],
    ['there is no entitlement', { access: { entitlement: null } }],
  ])('drops the event when %s', (_label, options) => {
    expect(fires(setup(options as any))).toBe(false);
  });

  it('checks again when the batch is applied: an account change inside the 250 ms window drops it', () => {
    const h = setup();
    const spy = jest.spyOn(h.queryClient, 'invalidateQueries');
    h.realtime.applySalesCrmRealtime(envelope(['dashboard', 'database'], { p: 1, n: 'n1' }));
    h.state.authUser = 'u2';
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(spy).not.toHaveBeenCalled();
    expect(h.dispatchWindowEvent).not.toHaveBeenCalled();
    expect(h.notify).not.toHaveBeenCalled();
    h.stop();
  });

  it('after dispose nothing runs, including work that was already waiting', () => {
    const h = setup();
    const spy = jest.spyOn(h.queryClient, 'invalidateQueries');
    h.realtime.applySalesCrmRealtime(envelope(['dashboard']));
    h.realtime.dispose();
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS * 4);
    h.realtime.applySalesCrmRealtime(envelope(['dashboard']));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS * 4);
    expect(spy).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
    h.queryClient.clear();
  });
});

describe('bell and popup flags', () => {
  it('a recipient envelope (n) refreshes the two bell queries once and adds no row; no n means no bell work', () => {
    const h = setup();
    const spy = jest.spyOn(h.queryClient, 'invalidateQueries');
    h.queryClient.setQueryData(['notifications'], [{ id: 'one' }]);
    h.realtime.applySalesCrmRealtime(envelope(['leads'], { n: 'apex-1' }));
    h.realtime.applySalesCrmRealtime(envelope(['leads'], { n: 'apex-2' }));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    const bellCalls = spy.mock.calls.filter(([filters]) => (filters as any).queryKey?.[0]?.startsWith('notifications'));
    expect(bellCalls.map(([filters]) => (filters as any).queryKey)).toEqual([['notifications-count'], ['notifications']]);
    expect(h.queryClient.getQueryData(['notifications'])).toEqual([{ id: 'one' }]);
    spy.mockClear();
    h.realtime.applySalesCrmRealtime(envelope(['leads'], { n: null }));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(spy.mock.calls.some(([filters]) => (filters as any).queryKey?.[0]?.startsWith('notifications'))).toBe(false);
    h.stop();
  });

  it('p = 1 shows one generic message per batch; p = 0 shows none', () => {
    const h = setup();
    h.realtime.applySalesCrmRealtime(envelope(['leads'], { p: 1 }));
    h.realtime.applySalesCrmRealtime(envelope(['leads'], { p: 1 }));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.notify).toHaveBeenCalledWith(); // no argument: the message is fixed by the caller, never taken from the payload
    h.realtime.applySalesCrmRealtime(envelope(['leads'], { p: 0 }));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(h.notify).toHaveBeenCalledTimes(1);
    h.stop();
  });
});

describe('F-U13 reconnect recovery', () => {
  it('is one CRM-wide refetch of active reads plus one entitlement refresh, at most every 30 s', async () => {
    let clock = 1_000_000;
    const h = setup({ now: () => clock });
    const spy = jest.spyOn(h.queryClient, 'invalidateQueries');
    const active = await h.query(['sales-crm', 'leads', UID], true);
    const inactive = await h.query(['sales-crm', 'clients', UID], false);
    expect(h.realtime.recoverAfterReconnect()).toBe(true);
    await settle();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith({ queryKey: ['sales-crm'], refetchType: 'active' });
    expect(h.refreshAccess).toHaveBeenCalledTimes(1);
    expect(active).toHaveBeenCalledTimes(1);
    expect(inactive).not.toHaveBeenCalled();

    clock += SALES_CRM_RECOVERY_COOLDOWN_MS - 1; // a storm of reconnects inside the window
    expect(h.realtime.recoverAfterReconnect()).toBe(false);
    expect(h.realtime.recoverAfterReconnect()).toBe(false);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(h.refreshAccess).toHaveBeenCalledTimes(1);

    clock += 1;
    expect(h.realtime.recoverAfterReconnect()).toBe(true);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(h.refreshAccess).toHaveBeenCalledTimes(2);
    h.stop();
  });

  it('does nothing for the wrong account or without workspace access, and does not spend the cooldown', () => {
    let clock = 5;
    const h = setup({ authUser: 'u2', now: () => clock });
    expect(h.realtime.recoverAfterReconnect()).toBe(false);
    expect(h.refreshAccess).not.toHaveBeenCalled();
    h.state.authUser = UID;
    expect(h.realtime.recoverAfterReconnect()).toBe(true); // the refused attempt did not start the cooldown
    h.stop();
  });

  it('uses no interval timer anywhere (a single setTimeout debounce is the only timer)', () => {
    const intervalSpy = jest.spyOn(globalThis, 'setInterval');
    const h = setup();
    h.realtime.applySalesCrmRealtime(envelope(['leads', 'dashboard']));
    expect(jest.getTimerCount()).toBe(1);
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    h.realtime.recoverAfterReconnect();
    expect(intervalSpy).not.toHaveBeenCalled();
    h.stop();
  });
});
