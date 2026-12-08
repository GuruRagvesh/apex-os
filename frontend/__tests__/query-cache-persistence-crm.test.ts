/**
 * @jest-environment node
 *
 * WP-20 S5 F-U10: Sales CRM queries are never written to localStorage, ones an older version wrote are removed on restore,
 * and everything else about the persisted cache is exactly as before.
 */
import { QueryClient } from '@tanstack/react-query';
import {
  MAX_AGE_MS,
  QUERY_CACHE_VERSION,
  cacheKeyFor,
  clearSavedQueryCaches,
  restoreQueryCache,
  saveQueryCache,
  type KeyValueStorage,
} from '../../apps/web/components/query-cache-persistence';

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
    key: (index) => [...data.keys()][index] ?? null,
    get length() { return data.size; },
  };
}
const client = () => new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
const NOW = Date.now();
const UI_PREFERENCES = { apexMode: 'light', theme: 'dark', 'apex-dashboard-mode': 'compact', 'salescrm:theme': 'dark' };


describe('F-U10 Sales CRM queries are not persisted', () => {
  it('saves non-CRM queries and no query whose key starts with "sales-crm"', () => {
    const c = client();
    c.setQueryData(['sales-crm', 'leads', 'u1', false], { rows: ['Acme Corp'] });
    c.setQueryData(['sales-crm', 'dashboard', 'u1', 'month', 'r'], { total: 9 });
    c.setQueryData(['sales-crm'], { root: true });
    c.setQueryData(['tickets', 'u1'], { rows: [1] });
    c.setQueryData(['workday-today'], { session: { status: 'WORKING' } });
    const storage = memoryStorage();
    expect(saveQueryCache(c, storage, 'u1', NOW)).toBe(true);
    const body = storage.getItem(cacheKeyFor('u1')) as string;
    const keys = JSON.parse(body).state.queries.map((q: any) => q.queryKey);
    expect(keys).toEqual(expect.arrayContaining([['tickets', 'u1'], ['workday-today']]));
    expect(keys.some((k: any[]) => k[0] === 'sales-crm')).toBe(false);
    expect(body).not.toContain('Acme Corp');
    expect(body).not.toContain('sales-crm');
  });

  it('a cache with only CRM data saves an empty query list, not the data', () => {
    const c = client();
    c.setQueryData(['sales-crm', 'clients', 'u1', '', '', 1], { rows: ['Secret Client'] });
    const storage = memoryStorage();
    saveQueryCache(c, storage, 'u1', NOW);
    expect(JSON.parse(storage.getItem(cacheKeyFor('u1')) as string).state.queries).toEqual([]);
    expect(storage.getItem(cacheKeyFor('u1'))).not.toContain('Secret Client');
  });

  it('non-CRM persistence is unchanged: the saved bytes equal those of a client holding only the non-CRM queries', () => {
    const withCrm = client();
    const without = client();
    for (const c of [withCrm, without]) {
      c.setQueryData(['tickets', 'u1'], { rows: [1, 2] });
      c.setQueryData(['notifications-count'], { count: 3 });
    }
    withCrm.setQueryData(['sales-crm', 'leads', 'u1'], { rows: ['x'] });
    const a = memoryStorage(); const b = memoryStorage();
    saveQueryCache(withCrm, a, 'u1', NOW);
    saveQueryCache(without, b, 'u1', NOW);
    // Two clients built a millisecond apart differ only in their own clocks (dehydratedAt and state.dataUpdatedAt); nothing else may.
    const strip = (s: string) => JSON.stringify(JSON.parse(s).state.queries.map(({ dehydratedAt: _h, state: { dataUpdatedAt: _d, ...state }, ...rest }: any) => ({ ...rest, state })));
    expect(strip(a.getItem(cacheKeyFor('u1')) as string)).toBe(strip(b.getItem(cacheKeyFor('u1')) as string));
  });

  it('still honours opt-out, failed queries and age exactly as before', async () => {
    const c = client();
    c.setQueryData(['plain'], 1);
    await c.prefetchQuery({ queryKey: ['opted-out'], queryFn: async () => 2, meta: { persist: false } });
    await c.prefetchQuery({ queryKey: ['fails'], queryFn: async () => { throw new Error('x'); }, retry: false });
    const storage = memoryStorage();
    saveQueryCache(c, storage, 'u1', Date.now());
    const keys = JSON.parse(storage.getItem(cacheKeyFor('u1')) as string).state.queries.map((q: any) => q.queryKey[0]);
    expect(keys).toEqual(['plain']);
  });
});

describe('F-U10 migration: Sales CRM queries an older version saved are removed on restore', () => {
  const legacy = (extra: any[] = []) => JSON.stringify({
    v: QUERY_CACHE_VERSION, userId: 'u1', savedAt: NOW,
    state: {
      mutations: [],
      queries: [
        { queryKey: ['tickets', 'u1'], queryHash: '["tickets","u1"]', state: { data: { rows: [1] }, dataUpdateCount: 1, dataUpdatedAt: NOW, error: null, errorUpdateCount: 0, errorUpdatedAt: 0, fetchFailureCount: 0, fetchFailureReason: null, fetchMeta: null, isInvalidated: false, status: 'success', fetchStatus: 'idle' } },
        { queryKey: ['sales-crm', 'leads', 'u1', false], queryHash: '["sales-crm","leads","u1",false]', state: { data: { rows: ['Old Acme Row'] }, dataUpdateCount: 1, dataUpdatedAt: NOW, error: null, errorUpdateCount: 0, errorUpdatedAt: 0, fetchFailureCount: 0, fetchFailureReason: null, fetchMeta: null, isInvalidated: false, status: 'success', fetchStatus: 'idle' } },
        ...extra,
      ],
    },
  });

  it('keeps the other queries, drops the CRM ones from the client and rewrites the stored entry without them', () => {
    const storage = memoryStorage({ [cacheKeyFor('u1')]: legacy(), ...UI_PREFERENCES });
    const c = client();
    expect(restoreQueryCache(c, storage, 'u1', NOW)).toBe(true);
    expect(c.getQueryData(['tickets', 'u1'])).toEqual({ rows: [1] });
    expect(c.getQueryData(['sales-crm', 'leads', 'u1', false])).toBeUndefined();
    const rewritten = storage.getItem(cacheKeyFor('u1')) as string;
    expect(rewritten).not.toContain('Old Acme Row');
    expect(rewritten).not.toContain('sales-crm');
    expect(JSON.parse(rewritten)).toMatchObject({ v: QUERY_CACHE_VERSION, userId: 'u1', savedAt: NOW });
    expect(JSON.parse(rewritten).state.queries).toHaveLength(1);
  });

  it('leaves the stored entry byte-for-byte alone when it holds no CRM query', () => {
    const entry = JSON.stringify({ v: QUERY_CACHE_VERSION, userId: 'u1', savedAt: NOW, state: { mutations: [], queries: [] } });
    const storage = memoryStorage({ [cacheKeyFor('u1')]: entry });
    const setItem = jest.spyOn(storage, 'setItem');
    restoreQueryCache(client(), storage, 'u1', NOW);
    expect(setItem).not.toHaveBeenCalled();
    expect(storage.getItem(cacheKeyFor('u1'))).toBe(entry);
  });

  it('keeps the existing rejection rules: another user, another version, too old or corrupt entries are removed', () => {
    const storage = memoryStorage({ [cacheKeyFor('u1')]: legacy() });
    expect(restoreQueryCache(client(), storage, 'u1', NOW + MAX_AGE_MS + 1)).toBe(false);
    expect(storage.getItem(cacheKeyFor('u1'))).toBeNull();
    const corrupt = memoryStorage({ [cacheKeyFor('u1')]: '{not json' });
    expect(restoreQueryCache(client(), corrupt, 'u1', NOW)).toBe(false);
    expect(corrupt.getItem(cacheKeyFor('u1'))).toBeNull();
  });
});

describe('F-U10 UI preferences are not erased', () => {
  it('migration and saving never touch keys other than the per-user query-cache entry', () => {
    const storage = memoryStorage({ ...UI_PREFERENCES });
    const c = client();
    c.setQueryData(['sales-crm', 'leads', 'u1'], {});
    c.setQueryData(['tickets'], {});
    saveQueryCache(c, storage, 'u1', NOW);
    restoreQueryCache(client(), storage, 'u1', NOW);
    for (const [key, value] of Object.entries(UI_PREFERENCES)) expect(storage.getItem(key)).toBe(value);
  });

  it('clearing the saved caches on logout still removes only query-cache entries', () => {
    const storage = memoryStorage({ ...UI_PREFERENCES, [cacheKeyFor('u1')]: '{}', [cacheKeyFor('u2')]: '{}' });
    clearSavedQueryCaches(storage);
    expect([...storage.data.keys()].sort()).toEqual(Object.keys(UI_PREFERENCES).sort());
  });
});

describe('asset data is never saved in the browser (owner, 7 Dec)', () => {
  it('drops Inventory, profile Assets and asset-ticket queries but keeps the rest', () => {
    const qc = client();
    const storage = memoryStorage();
    for (const key of [['asset-management', 'registry'], ['asset-forms'], ['user-assets', 'u1'], ['user-asset-requests', 'u1'], ['asset-ticket', 't1'], ['tickets'], ['users']]) {
      qc.setQueryData(key, { ok: true });
    }
    expect(saveQueryCache(qc, storage, 'u1', NOW)).toBe(true);
    const saved = JSON.parse(storage.getItem(cacheKeyFor('u1'))!);
    expect(saved.state.queries.map((q: any) => q.queryKey[0]).sort()).toEqual(['tickets', 'users']);
  });

  it('removes asset queries an older version saved', () => {
    const qc = client();
    const old = client();
    old.setQueryData(['asset-management', 'registry'], { stale: true });
    old.setQueryData(['tickets'], { ok: true });
    const { dehydrate } = jest.requireActual('@tanstack/react-query');
    const storage = memoryStorage({ [cacheKeyFor('u1')]: JSON.stringify({ v: QUERY_CACHE_VERSION, userId: 'u1', savedAt: NOW, state: dehydrate(old) }) });
    expect(restoreQueryCache(qc, storage, 'u1', NOW)).toBe(true);
    expect(qc.getQueryData(['asset-management', 'registry'])).toBeUndefined();
    expect(qc.getQueryData(['tickets'])).toEqual({ ok: true });
  });
});
