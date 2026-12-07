// Sales CRM — local echo expectations (mutation cache sync).
//
// After its own mutation, a screen reconciles the affected record into the query cache from the server's answer (one
// lead, not the whole list). The server then sends this tab the `sales-crm:changed` echo of that same mutation (WP-20:
// one actor echo per event). Without this module the realtime controller would answer that echo by invalidating every
// cached lead list, which re-downloads every loaded lead page and, if a refetch is already running, cancels and restarts
// the whole chain.
//
// A screen that has reconciled a mutation registers an expectation naming the query-key resources it already brought up
// to date (for example 'leads' and 'lead'). For a short window the realtime controller leaves those resources alone and
// still applies every other resource of the envelope (dashboard, analytics, follow-ups, ...). Nothing else changes:
//   - other tabs of the same person have no expectation, so they refresh exactly as before;
//   - an expectation belongs to one signed-in account and is ignored for any other;
//   - the window is short (a few seconds), and an expectation recorded for one account never applies to another.
// The trade-off is deliberate and bounded: a change by someone else to the same resource that arrives inside the window
// is not auto-refreshed in this tab; the next realtime hint, reconnect recovery or the Refresh button still covers it.

export const SALES_CRM_LOCAL_ECHO_WINDOW_MS = 3_000;

interface Expectation {
  readonly id: number;
  readonly userId: string;
  readonly resources: ReadonlySet<string>;
  readonly expiresAt: number;
}

let expectations: Expectation[] = [];
let nextId = 1;
let clock: () => number = () => Date.now();

const live = (now: number) => {
  expectations = expectations.filter((entry) => entry.expiresAt > now);
  return expectations;
};

/**
 * Called after this tab reconciled its own mutation into the cache. For `windowMs` the realtime controller does not
 * invalidate these resources (the second element of ["sales-crm", resource, userId, ...] keys) for `userId`.
 */
export function expectSalesCrmLocalEcho(userId: string, resources: readonly string[], windowMs = SALES_CRM_LOCAL_ECHO_WINDOW_MS): number {
  if (!userId || resources.length === 0) return 0;
  const id = nextId++;
  live(clock()).push({ id, userId, resources: new Set(resources), expiresAt: clock() + Math.max(0, windowMs) });
  return id;
}

/** Withdraws one expectation (for example when the reconciliation itself failed and a normal refresh is wanted). */
export function cancelSalesCrmLocalEcho(id: number): void {
  expectations = expectations.filter((entry) => entry.id !== id);
}

/** Of these resources, the ones this tab has just reconciled for `userId` and that a realtime echo must not invalidate. */
export function salesCrmLocalEchoCovers(userId: string, resources: Iterable<string>): Set<string> {
  const covered = new Set<string>();
  const active = live(clock()).filter((entry) => entry.userId === userId);
  if (active.length === 0) return covered;
  for (const resource of resources) {
    if (active.some((entry) => entry.resources.has(resource))) covered.add(resource);
  }
  return covered;
}

/** Drops every expectation (sign-out, account switch, workspace exit). */
export function clearSalesCrmLocalEchoes(): void {
  expectations = [];
}

/** Tests only: replaces the clock. Pass nothing to restore Date.now. */
export function setSalesCrmLocalEchoClock(next?: () => number): void {
  clock = next ?? (() => Date.now());
}
