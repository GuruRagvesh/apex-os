/**
 * Mutation cache sync, realtime rule 7: the echo of a mutation this tab already reconciled does not re-download the
 * reconciled resources ('leads', 'lead'); every other resource of the same envelope still refreshes, other accounts and
 * other tabs are unaffected, and the window closes after a few seconds.
 */
import { QueryClient } from '@tanstack/react-query';
import { SALES_CRM_COALESCE_MS, createSalesCrmRealtime, type SalesCrmRealtimeEnvelope } from '../sales-crm-realtime';
import {
  SALES_CRM_LOCAL_ECHO_WINDOW_MS,
  cancelSalesCrmLocalEcho,
  clearSalesCrmLocalEchoes,
  expectSalesCrmLocalEcho,
  salesCrmLocalEchoCovers,
  setSalesCrmLocalEchoClock,
} from '../../lib/local-echo';

const UID = 'u1';
let counter = 0;
const envelope = (topics: string[]): SalesCrmRealtimeEnvelope => ({ v: 1, id: `echo-${++counter}`, n: null, t: topics, p: 0 });

let now = 1_000_000;
function setup() {
  const queryClient = new QueryClient();
  const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
  const realtime = createSalesCrmRealtime({
    queryClient,
    userId: UID,
    getAuthUserId: () => UID,
    getAccess: () => ({ state: 'ready', userId: UID, entitlement: { hasWorkspaceAccess: true } }),
    refreshAccess: jest.fn(async () => null),
    dispatchWindowEvent: jest.fn(),
  });
  /** The resources (second key element) each invalidation call would touch, read through its predicate. */
  const touched = () => invalidate.mock.calls.map((call) => {
    const filters = call[0] as any;
    return ['leads', 'lead', 'lead-owners', 'followups', 'dashboard', 'analytics'].filter((resource) => filters.predicate?.({ queryKey: ['sales-crm', resource, UID] }));
  }).flat().sort();
  return { realtime, invalidate, touched, stop: () => { realtime.dispose(); queryClient.clear(); } };
}

beforeEach(() => {
  jest.useFakeTimers();
  now = 1_000_000;
  setSalesCrmLocalEchoClock(() => now);
  clearSalesCrmLocalEchoes();
});
afterEach(() => {
  jest.useRealTimers();
  setSalesCrmLocalEchoClock();
  clearSalesCrmLocalEchoes();
});

describe('rule 7: a reconciled mutation is not downloaded again by its own echo', () => {
  it('skips leads and lead, still refreshes the dashboard and analytics of the same envelope', () => {
    const h = setup();
    expectSalesCrmLocalEcho(UID, ['leads', 'lead']);
    h.realtime.applySalesCrmRealtime(envelope(['leads', 'dashboard', 'analytics']));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(h.touched()).toEqual(['analytics', 'dashboard']);
    h.stop();
  });

  it('covers several echoes of one mutation (stage change emits more than one event) inside the window', () => {
    const h = setup();
    expectSalesCrmLocalEcho(UID, ['leads', 'lead']);
    h.realtime.applySalesCrmRealtime(envelope(['leads', 'dashboard']));
    h.realtime.applySalesCrmRealtime(envelope(['followups', 'leads', 'dashboard']));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(h.touched()).toEqual(['dashboard', 'followups']);
    h.stop();
  });

  it('refreshes normally once the window has passed, and when the expectation was withdrawn', () => {
    const h = setup();
    expectSalesCrmLocalEcho(UID, ['leads', 'lead']);
    now += SALES_CRM_LOCAL_ECHO_WINDOW_MS + 1;
    h.realtime.applySalesCrmRealtime(envelope(['leads']));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(h.touched()).toEqual(['lead', 'leads']);
    h.invalidate.mockClear();
    const id = expectSalesCrmLocalEcho(UID, ['leads', 'lead']);
    cancelSalesCrmLocalEcho(id);
    h.realtime.applySalesCrmRealtime(envelope(['leads']));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(h.touched()).toEqual(['lead', 'leads']);
    h.stop();
  });

  it('belongs to one account: an expectation for another person never suppresses this one', () => {
    const h = setup();
    expectSalesCrmLocalEcho('someone-else', ['leads', 'lead']);
    h.realtime.applySalesCrmRealtime(envelope(['leads']));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(h.touched()).toEqual(['lead', 'leads']);
    expect(salesCrmLocalEchoCovers('someone-else', ['leads'])).toEqual(new Set(['leads']));
    clearSalesCrmLocalEchoes();
    expect(salesCrmLocalEchoCovers('someone-else', ['leads'])).toEqual(new Set());
    h.stop();
  });

  it('without any expectation the controller behaves exactly as before (every named resource refreshes)', () => {
    const h = setup();
    h.realtime.applySalesCrmRealtime(envelope(['leads', 'lead-owners']));
    jest.advanceTimersByTime(SALES_CRM_COALESCE_MS);
    expect(h.touched()).toEqual(['lead', 'lead-owners', 'leads']);
    h.stop();
  });
});
