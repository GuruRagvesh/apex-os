/**
 * Sales CRM entitlement in the browser: behaviour of the per-account store
 * and of the sign-in/sign-out reset, with the real Zustand stores.
 *
 * Only the HTTP call is replaced. The "backend" answers come from the real
 * evaluator (evaluateSalesCrmEntitlement + publicEntitlement), so these tests
 * also show what the Workspace menu does with what the server really sends.
 */
import { evaluateSalesCrmEntitlement, publicEntitlement, EntitlementUserInput } from '../../src/modules/business/sales-crm/access/sales-crm-entitlement';

// '@apex/shared-auth' and '@apex/core-identity' are frontend path aliases.
// The HTTP client is replaced; the Apex auth store is the real one.
const get = jest.fn();
jest.mock(
  '@apex/shared-auth',
  () => ({ api: { get: (...a: any[]) => get(...a), post: jest.fn(), put: jest.fn(), delete: jest.fn() }, unwrap: (p: any) => p }),
  { virtual: true },
);
jest.mock('@apex/core-identity', () => jest.requireActual('../../../frontend/store/auth.store'), { virtual: true });

// The auth store persists to localStorage; give the node test a small one.
const memory = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (memory.has(k) ? memory.get(k)! : null),
  setItem: (k: string, v: string) => void memory.set(k, String(v)),
  removeItem: (k: string) => void memory.delete(k),
  clear: () => memory.clear(),
};

// Loaded after the localStorage stand-in above, which the auth store needs.
const { useSalesCrmAccess, showsSalesCrmWorkspace } = jest.requireActual('../../../platforms/business/sales-crm/shared/frontend/api/sales-crm-access-api');
const { useAuthStore } = jest.requireActual('../../../frontend/store/auth.store');

const NOW = new Date();
const person = (id: string, over: Partial<EntitlementUserInput> = {}): EntitlementUserInput => ({
  id, roleName: 'EMPLOYEE', departmentId: 'corporate-training', isActive: true, employmentState: 'ACTIVE', accessEndsAt: null,
  isSystemAccount: false, crmMember: true, departmentDefaultAccess: false, currentEmploymentPeriodId: 'p1', ...over,
});
// What GET /auth/me returns for a person: their profile plus the evaluator's summary.
const me = (u: EntitlementUserInput) => ({
  id: u.id,
  role: { name: u.roleName },
  salesCrm: publicEntitlement(evaluateSalesCrmEntitlement(u, null, { managedDepartmentIds: [], ledTeamIds: [] }, NOW)),
});

const SUDHIR = person('sudhir', { roleName: 'SUPER_ADMIN' });
const ADMIN = person('admin', { roleName: 'ADMIN' });
const KUNAL = person('kunal', { roleName: 'MANAGER' }); // Corporate Training default is off, no grant
const EMPLOYEE = person('emp');

const user = (u: EntitlementUserInput) => ({ id: u.id, email: `${u.id}@example.test`, name: u.id, role: { id: u.roleName, name: u.roleName, level: 1 } });
const store = () => useSalesCrmAccess.getState();
const menu = (signedIn: string | null) => showsSalesCrmWorkspace(store(), signedIn);
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
};
const answerFor = (...people: EntitlementUserInput[]) => {
  // Answers /auth/me as whoever is signed in according to the stored token.
  get.mockImplementation(async () => {
    const token = localStorage.getItem('apex_token');
    const u = people.find((p) => `token-${p.id}` === token);
    if (!u) throw Object.assign(new Error('Unauthorized'), { status: 401 });
    return me(u);
  });
};
const signIn = (u: EntitlementUserInput) => useAuthStore.getState().setAuth(user(u), `token-${u.id}`);

beforeEach(() => {
  get.mockReset();
  memory.clear();
  useAuthStore.getState().logout();
  store().clear();
});

describe('Workspace menu follows the backend entitlement', () => {
  it('1. an active SUPER_ADMIN gets role access from the backend and sees Sales CRM', async () => {
    answerFor(SUDHIR);
    signIn(SUDHIR);
    const e = await store().refresh('sudhir');
    expect(e).toMatchObject({ hasWorkspaceAccess: true, accessSource: 'ROLE' });
    expect(menu('sudhir')).toBe(true);
  });

  it('2. an active ADMIN gets role access and sees Sales CRM', async () => {
    answerFor(ADMIN);
    signIn(ADMIN);
    await store().refresh('admin');
    expect(menu('admin')).toBe(true);
  });

  it('3. a person without access does not see it (Kunal: department default off, no grant)', async () => {
    answerFor(KUNAL);
    signIn(KUNAL);
    const e = await store().refresh('kunal');
    expect(e?.hasWorkspaceAccess).toBe(false);
    expect(menu('kunal')).toBe(false);
  });

  it('12. department defaults being off does not affect ADMIN or SUPER_ADMIN role access', () => {
    for (const u of [SUDHIR, ADMIN]) {
      expect(me({ ...u, crmMember: true, departmentDefaultAccess: false }).salesCrm).toMatchObject({ hasWorkspaceAccess: true, accessSource: 'ROLE' });
      expect(me({ ...u, departmentId: null as any }).salesCrm.hasWorkspaceAccess).toBe(true);
    }
    // An inactive Super Admin still gets nothing: the role is not a bypass.
    expect(me({ ...SUDHIR, isActive: false }).salesCrm.hasWorkspaceAccess).toBe(false);
  });

  it('nothing shows while loading, after an error, or for nobody signed in', async () => {
    const pending = deferred<any>();
    get.mockReturnValue(pending.promise);
    signIn(SUDHIR);
    const r = store().refresh('sudhir');
    expect(store().state).toBe('loading');
    expect(menu('sudhir')).toBe(false);
    pending.resolve(me(SUDHIR));
    await r;
    expect(menu('sudhir')).toBe(true);
    expect(menu(null)).toBe(false);
    expect(menu(undefined)).toBe(false);
  });
});

describe('Switching accounts', () => {
  it('4. employee → SUPER_ADMIN loads the Super Admin entitlement', async () => {
    answerFor(EMPLOYEE, SUDHIR);
    signIn(EMPLOYEE);
    await store().refresh('emp');
    expect(menu('emp')).toBe(false);
    useAuthStore.getState().logout();
    signIn(SUDHIR);
    await store().refresh('sudhir');
    expect(menu('sudhir')).toBe(true);
  });

  it('5. SUPER_ADMIN → employee removes Sales CRM at once, before the new answer arrives', async () => {
    answerFor(SUDHIR);
    signIn(SUDHIR);
    await store().refresh('sudhir');
    expect(menu('sudhir')).toBe(true);
    useAuthStore.getState().logout();
    expect(store().entitlement).toBeNull();
    const pending = deferred<any>();
    get.mockReturnValue(pending.promise);
    signIn(EMPLOYEE);
    const r = store().refresh('emp');
    expect(menu('emp')).toBe(false); // nothing carried over while loading
    pending.resolve(me(EMPLOYEE));
    await r;
    expect(menu('emp')).toBe(false);
  });

  it('signing in as someone else without logging out also clears the previous account', async () => {
    answerFor(SUDHIR);
    signIn(SUDHIR);
    await store().refresh('sudhir');
    signIn(EMPLOYEE);
    expect(store().userId).toBeNull();
    expect(store().entitlement).toBeNull();
    expect(menu('emp')).toBe(false);
  });

  it('6. rapid A then B refreshes: A\'s answer is never applied to B, and B gets its own read', async () => {
    const a = deferred<any>();
    const b = deferred<any>();
    get.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const ra = store().refresh('sudhir');
    const rb = store().refresh('emp');
    expect(get).toHaveBeenCalledTimes(2); // B did not reuse A's request
    a.resolve(me(SUDHIR)); // A answers first, late
    expect(await ra).toBeNull();
    expect(store().userId).toBe('emp');
    expect(store().entitlement).toBeNull();
    expect(menu('emp')).toBe(false);
    b.resolve(me(EMPLOYEE));
    await rb;
    expect(store().state).toBe('ready');
    expect(menu('emp')).toBe(false);
  });

  it('7. a late answer for a signed-out account cannot bring back Sales CRM', async () => {
    const late = deferred<any>();
    get.mockReturnValue(late.promise);
    signIn(SUDHIR);
    const r = store().refresh('sudhir');
    useAuthStore.getState().logout();
    late.resolve(me(SUDHIR));
    expect(await r).toBeNull();
    expect(store()).toMatchObject({ entitlement: null, userId: null, state: 'idle' });
    expect(menu('sudhir')).toBe(false);
  });

  it('7b. the same late answer cannot land after signing back in either; the new sign-in reads again', async () => {
    const late = deferred<any>();
    get.mockReturnValueOnce(late.promise);
    signIn(SUDHIR);
    const old = store().refresh('sudhir');
    useAuthStore.getState().logout();
    signIn(SUDHIR);
    const fresh = deferred<any>();
    get.mockReturnValueOnce(fresh.promise);
    const now = store().refresh('sudhir');
    expect(get).toHaveBeenCalledTimes(2);
    late.resolve({ ...me(SUDHIR), salesCrm: { ...me(SUDHIR).salesCrm, hasWorkspaceAccess: false } });
    await old;
    expect(store().state).toBe('loading'); // the old generation's answer was dropped
    fresh.resolve(me(SUDHIR));
    await now;
    expect(menu('sudhir')).toBe(true);
  });
});

describe('Sign-in and sign-out boundaries', () => {
  it('8. logout clears the entitlement, user, loading state and the read in flight', async () => {
    answerFor(SUDHIR);
    signIn(SUDHIR);
    await store().refresh('sudhir');
    const pending = deferred<any>();
    get.mockReturnValue(pending.promise);
    store().setNotice('x');
    // A re-check is in flight when the person logs out.
    const r = store().refresh('sudhir');
    useAuthStore.getState().logout();
    expect(store()).toMatchObject({ entitlement: null, userId: null, state: 'idle', notice: null });
    pending.resolve(me(SUDHIR));
    await r;
    expect(store().entitlement).toBeNull();
    // The cleared read is not reused: the next refresh makes a new request.
    get.mockReset();
    answerFor(SUDHIR);
    signIn(SUDHIR);
    await store().refresh('sudhir');
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('9. signing in again as the same person reads the entitlement afresh', async () => {
    answerFor(SUDHIR);
    signIn(SUDHIR);
    await store().refresh('sudhir');
    useAuthStore.getState().logout();
    signIn(SUDHIR);
    expect(menu('sudhir')).toBe(false);
    await store().refresh('sudhir');
    expect(get).toHaveBeenCalledTimes(2);
    expect(menu('sudhir')).toBe(true);
  });

  it('a password change (same account signing in again) keeps the current answer', async () => {
    answerFor(SUDHIR);
    signIn(SUDHIR);
    await store().refresh('sudhir');
    signIn(SUDHIR);
    expect(menu('sudhir')).toBe(true);
  });

  it('10. an /auth/me error fails closed', async () => {
    get.mockRejectedValue(new Error('network down'));
    signIn(SUDHIR);
    expect(await store().refresh('sudhir')).toBeNull();
    expect(store()).toMatchObject({ entitlement: null, state: 'error' });
    expect(menu('sudhir')).toBe(false);
  });

  it('10b. an error after access was shown removes it', async () => {
    answerFor(SUDHIR);
    signIn(SUDHIR);
    await store().refresh('sudhir');
    get.mockRejectedValue(new Error('403'));
    await store().refresh('sudhir');
    expect(menu('sudhir')).toBe(false);
  });

  it('11. an answer for a different user than the one asked about is discarded', async () => {
    get.mockResolvedValue(me(SUDHIR)); // e.g. another tab switched the token
    signIn(EMPLOYEE);
    expect(await store().refresh('emp')).toBeNull();
    expect(store()).toMatchObject({ entitlement: null, userId: 'emp', state: 'error' });
    expect(menu('emp')).toBe(false);
    expect(menu('sudhir')).toBe(false);
  });

  it('refreshing for no one clears the store', async () => {
    answerFor(SUDHIR);
    signIn(SUDHIR);
    await store().refresh('sudhir');
    expect(await store().refresh(undefined)).toBeNull();
    expect(store()).toMatchObject({ entitlement: null, userId: null, state: 'idle' });
  });
});
