// Sales CRM — realtime refresh (WP-20 S5).
//
// A `sales-crm:changed` socket event is a refresh HINT, never data. It names which cached screens may be stale
// (the fixed topic vocabulary) and nothing else; this module turns that hint into a refetch of the screens that are on
// screen, through the same authorized API calls they always make. It never renders anything from an envelope, never
// fetches a record from an id, never creates a bell row, and starts no timer except one 250 ms debounce.
//
// Rules (plan 8.4 and 10):
//   1. Dropped unless the signed-in account is the account this controller was made for, the entitlement is ready for
//      that account and still grants workspace access. Checked again when the batch is applied.
//   2. A repeated envelope id (last 200) is ignored.
//   3. Topics are collected for 250 ms, then each affected query-key prefix is invalidated once, active queries only.
//      Unknown topics are ignored. Only keys that start with ["sales-crm"] and carry the signed-in user id are touched.
//   4. `n` (the person is a recipient) refreshes the two bell queries; `p` asks for one generic toast.
//   5. Two screens keep their data in component state, so they are told through a window event with no detail.
//   6. Reconnect recovery: at most one CRM-wide refetch of active reads plus one entitlement refresh per 30 seconds.
//   7. A resource this tab has just reconciled from its own mutation (see ../lib/local-echo) is left alone for a few
//      seconds, so the echo of that mutation does not re-download every loaded lead. Every other resource still refreshes.

import type { QueryClient } from '@tanstack/react-query';
import { salesCrmLocalEchoCovers } from '../lib/local-echo';

/** The five-field envelope the server sends and `useSocket` has already validated. */
export interface SalesCrmRealtimeEnvelope {
  v: 1;
  id: string;
  n: string | null;
  t: readonly string[];
  p: 0 | 1;
}

/** Window events for screens whose data is component state. They carry no detail on purpose. */
export const SALES_CRM_DATABASE_CHANGED_EVENT = 'salescrm:database-changed';
export const SALES_CRM_COMMUNICATIONS_CHANGED_EVENT = 'salescrm:communications-changed';

export const SALES_CRM_COALESCE_MS = 250;
export const SALES_CRM_DEDUPE_SIZE = 200;
export const SALES_CRM_RECOVERY_COOLDOWN_MS = 30_000;

/**
 * Topic -> the second element of the query keys it makes stale (keys are ["sales-crm", resource, userId, ...]).
 * Topics that map to no resource are handled separately (`database`, `communications`, `access`).
 */
export const SALES_CRM_TOPIC_RESOURCES: Readonly<Record<string, readonly string[]>> = {
  leads: ['leads', 'lead', 'journey'],
  'lead-owners': ['lead-owners'],
  followups: ['followups', 'journey'],
  requirements: ['requirements', 'client-requirements', 'trainer-requirements', 'journey'],
  deals: ['deals', 'journey'],
  clients: ['clients', 'client', 'client-contacts'],
  trainers: ['trainers', 'trainer'],
  dashboard: ['dashboard', 'team-dashboard'],
  analytics: ['analytics'],
  settings: ['settings', 'lead-columns'],
  audit: ['audit'],
};
const LOCAL_TOPICS: Readonly<Record<string, string>> = {
  database: SALES_CRM_DATABASE_CHANGED_EVENT,
  communications: SALES_CRM_COMMUNICATIONS_CHANGED_EVENT,
};

const own = (table: object, key: string): boolean => Object.prototype.hasOwnProperty.call(table, key);

type AccessSnapshot = { state: string; userId: string | null; entitlement: { hasWorkspaceAccess?: boolean } | null };

export interface SalesCrmRealtimeOptions {
  queryClient: Pick<QueryClient, 'invalidateQueries'>;
  /** The account this controller serves. Events are dropped for any other account. */
  userId: string;
  /** The account signed in right now. */
  getAuthUserId: () => string | null | undefined;
  /** The evaluated entitlement store. */
  getAccess: () => AccessSnapshot;
  /** Re-reads the signed-in person's entitlement (the `access` topic and reconnect recovery). */
  refreshAccess: (userId: string) => Promise<unknown>;
  /** One generic, data-free message when the server asked for a popup. */
  notify?: () => void;
  now?: () => number;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
  dispatchWindowEvent?: (name: string) => void;
  /** Rule 7: of these resources, the ones this tab has already reconciled for `userId`. Defaults to the local-echo registry. */
  locallyReconciled?: (userId: string, resources: ReadonlySet<string>) => ReadonlySet<string>;
}

export interface SalesCrmRealtime {
  applySalesCrmRealtime: (envelope: SalesCrmRealtimeEnvelope) => void;
  /** After a socket reconnect: one CRM-wide refetch of active reads and one entitlement refresh, at most every 30 s. */
  recoverAfterReconnect: () => boolean;
  /** Drops pending work and ignores everything afterwards (account change, unmount). */
  dispose: () => void;
}

const defaultDispatch = (name: string) => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(name));
};

export function createSalesCrmRealtime(options: SalesCrmRealtimeOptions): SalesCrmRealtime {
  const { queryClient, userId, getAuthUserId, getAccess, refreshAccess } = options;
  const now = options.now ?? (() => Date.now());
  const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const dispatch = options.dispatchWindowEvent ?? defaultDispatch;
  const locallyReconciled = options.locallyReconciled ?? ((id: string, resources: ReadonlySet<string>) => salesCrmLocalEchoCovers(id, resources));

  let disposed = false;
  let timer: unknown = null;
  let lastRecovery = -Infinity;
  const seen = new Set<string>(); // insertion order = recency of first sight; oldest dropped first
  let pending = { resources: new Set<string>(), local: new Set<string>(), access: false, bell: false, popup: false };
  const fresh = () => ({ resources: new Set<string>(), local: new Set<string>(), access: false, bell: false, popup: false });

  /** Rule 1: this account is signed in, its entitlement is ready and grants the workspace. */
  const allowed = () => {
    if (disposed) return false;
    if (getAuthUserId() !== userId) return false;
    const access = getAccess();
    return access.state === 'ready' && access.userId === userId && access.entitlement?.hasWorkspaceAccess === true;
  };

  const invalidateResource = (resources: ReadonlySet<string>) => {
    void queryClient.invalidateQueries({
      queryKey: ['sales-crm'],
      predicate: (query) => {
        const key = query.queryKey;
        return key[0] === 'sales-crm' && typeof key[1] === 'string' && resources.has(key[1]) && key.includes(userId);
      },
      refetchType: 'active',
    });
  };

  const flush = () => {
    timer = null;
    const batch = pending;
    pending = fresh();
    if (!allowed()) return; // the person or their access changed while the batch waited
    // One invalidation per affected query-key prefix, whichever topics named it, except what this tab just reconciled (rule 7).
    const reconciled: ReadonlySet<string> = batch.resources.size ? locallyReconciled(userId, batch.resources) : new Set<string>();
    for (const resource of batch.resources) if (!reconciled.has(resource)) invalidateResource(new Set([resource]));
    for (const name of batch.local) dispatch(name);
    if (batch.bell) {
      void queryClient.invalidateQueries({ queryKey: ['notifications-count'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    }
    if (batch.popup) options.notify?.();
    if (batch.access) void refreshAccess(userId);
  };

  return {
    applySalesCrmRealtime(envelope) {
      if (!allowed()) return;
      if (!envelope || typeof envelope.id !== 'string' || !Array.isArray(envelope.t)) return;
      if (seen.has(envelope.id)) return;
      seen.add(envelope.id);
      if (seen.size > SALES_CRM_DEDUPE_SIZE) seen.delete(seen.values().next().value as string);

      for (const topic of envelope.t) {
        // Own properties only: a topic such as "constructor" or "__proto__" must not resolve to something inherited.
        if (typeof topic !== 'string') continue;
        if (own(SALES_CRM_TOPIC_RESOURCES, topic)) SALES_CRM_TOPIC_RESOURCES[topic].forEach((resource) => pending.resources.add(resource));
        else if (own(LOCAL_TOPICS, topic)) pending.local.add(LOCAL_TOPICS[topic]);
        else if (topic === 'access') pending.access = true;
        // anything else is not in the vocabulary and is ignored
      }
      if (envelope.n) pending.bell = true;
      if (envelope.p === 1) pending.popup = true;
      if (timer === null) timer = setTimer(flush, SALES_CRM_COALESCE_MS);
    },

    recoverAfterReconnect() {
      if (!allowed()) return false;
      const t = now();
      if (t - lastRecovery < SALES_CRM_RECOVERY_COOLDOWN_MS) return false;
      lastRecovery = t;
      void queryClient.invalidateQueries({ queryKey: ['sales-crm'], refetchType: 'active' });
      void refreshAccess(userId);
      return true;
    },

    dispose() {
      disposed = true;
      if (timer !== null) clearTimer(timer);
      timer = null;
      pending = fresh();
      seen.clear();
    },
  };
}

// ── Safe navigation targets for Sales CRM bell rows (WP-20 S6) ───────────────

/**
 * The pages a CRM notification may open. This mirrors the shell's CRM_ROUTES (the shared package cannot import the
 * shell, so a shell test asserts the two stay equal) plus the workspace home, which is where an unsafe or missing
 * target falls back to.
 */
export const SALES_CRM_SAFE_PATHS: readonly string[] = [
  '/sales-crm',
  '/sales-crm/dashboard',
  '/sales-crm/analytics',
  '/sales-crm/leads',
  '/sales-crm/journey',
  '/sales-crm/requirements-sourcing',
  '/sales-crm/deals',
  '/sales-crm/clients',
  '/sales-crm/trainers',
  '/sales-crm/database',
  '/sales-crm/settings',
];
/** Detail pages that take one opaque id: `/sales-crm/<segment>/<id>`. */
const DETAIL_SEGMENTS = new Set(['requirements-sourcing', 'clients', 'trainers']);
// `overdue` opens Leads on "My overdue follow-ups" (the daily overdue summary, 18 Dec 2026).
const SAFE_QUERY_KEYS = new Set(['leadId', 'tab', 'view', 'overdue']);
/** Record ids and tab/view names are opaque tokens; anything else (spaces, dots, slashes, percent escapes) is rejected. */
const SAFE_TOKEN = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_TARGET_LENGTH = 300;

/** Where a row with an unsafe or missing target goes. The destination page still does its own authorized read. */
export const SALES_CRM_HOME = '/sales-crm';

/**
 * True only for a same-origin Sales CRM path the server's catalogue can produce:
 *   - a known page, or `/sales-crm/{requirements-sourcing|clients|trainers}/<id>`;
 *   - optionally followed by a query using only `leadId`, `tab`, `view` and `overdue`, each at most once, with opaque values;
 *   - no scheme, host, backslash, percent escape, dot segment, double slash, fragment or control character.
 * It never throws.
 */
export function isSafeCrmTarget(link: unknown): link is string {
  if (typeof link !== 'string' || link.length === 0 || link.length > MAX_TARGET_LENGTH) return false;
  if (!link.startsWith('/sales-crm')) return false; // also rejects "//host", "http:", "javascript:", relative paths
  if (/[\%#\u0000-\u001f\u007f\s]/.test(link) || link.includes('//')) return false;

  const queryAt = link.indexOf('?');
  const path = queryAt === -1 ? link : link.slice(0, queryAt);
  const query = queryAt === -1 ? null : link.slice(queryAt + 1);

  if (!SALES_CRM_SAFE_PATHS.includes(path)) {
    const parts = path.split('/'); // ["", "sales-crm", segment, id]
    const isDetail = parts.length === 4 && parts[1] === 'sales-crm' && DETAIL_SEGMENTS.has(parts[2]) && SAFE_TOKEN.test(parts[3]);
    if (!isDetail) return false;
  }
  if (query === null) return true;
  if (query.length === 0) return false;

  const seen = new Set<string>();
  for (const pair of query.split('&')) {
    const pieces = pair.split('=');
    if (pieces.length !== 2) return false;
    const [key, value] = pieces;
    if (!SAFE_QUERY_KEYS.has(key) || seen.has(key) || !SAFE_TOKEN.test(value)) return false;
    seen.add(key);
  }
  return true;
}
