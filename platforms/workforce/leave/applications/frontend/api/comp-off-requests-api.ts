import { api, unwrap as r } from '@apex/shared-auth';
import type { CompOffCreditView, CompOffRequestView } from '../lib/comp-off-presentation';

/** Comp off claim transport. Cache keys are defined once, below. */

const BASE = '/leave/comp-off';
const REQUESTS = `${BASE}/requests`;

/**
 * THE ONLY PLACE COMP OFF CACHE KEYS ARE SPELLED.
 *
 * Every one of these reads is authenticated and personal, so every one carries
 * the viewer. Nothing here may be called with the viewer omitted -- an unscoped
 * key hands the previous viewer's comp off to the next person in the same tab
 * after a logout, and the failure is silent: a plausible list of somebody
 * else's credits, and a balance that can wrongly block or allow a leave
 * application.
 *
 * They live in one factory because the same endpoint was previously read under
 * three different unscoped spellings across three screens, which also meant
 * granting a credit refreshed one of them and left the other two showing a
 * stale count. One endpoint, one key.
 */
export const compOffKeys = {
  /**
   * Workflow switch AND the viewer's own validity rule, which is why it is
   * viewer-scoped despite sounding like a global setting.
   */
  enabled: (userId: string | null | undefined) =>
    ['comp-off-enabled', userId ?? 'anonymous'] as const,
  /** GET /leave/comp-off/me -- the viewer's own credits. */
  credits: (userId: string | null | undefined) =>
    ['comp-off-credits', userId ?? 'anonymous'] as const,
  myRequests: (userId: string | null | undefined) =>
    ['comp-off-requests-mine', userId ?? 'anonymous'] as const,
  awaitingMe: (userId: string | null | undefined) =>
    ['comp-off-requests-awaiting', userId ?? 'anonymous'] as const,
  /**
   * GET /leave/comp-off/employee/:id -- HR reading somebody else's.
   *
   * Keyed by BOTH, not just the subject. The server refuses a non-HR caller
   * with 403, so a key holding only the subject lets an HR viewer's result be
   * served from cache to a non-HR viewer who asks for the same employee.
   */
  forEmployee: (userId: string | null | undefined, employeeId: string) =>
    ['comp-off-employee', userId ?? 'anonymous', employeeId] as const,
};

/** What the viewer's leave policy says about comp off validity, as configured. */
export interface CompOffValidityConfig {
  defaultValidityMonths?: number | null;
  maximumTotalValidityMonths?: number | null;
  defaultValidityDays?: number | null;
}

export interface CompOffWorkflowContext {
  enabled: boolean;
  /** Null when no policy is assigned. Absent configuration, not a default. */
  validity: CompOffValidityConfig | null;
  /** The server's own words when the policy is incoherent. */
  problem: string | null;
}

export async function getWorkflowEnabled(): Promise<CompOffWorkflowContext> {
  return r<CompOffWorkflowContext>(api.get(`${REQUESTS}/enabled`));
}

export async function getMyCredits(): Promise<CompOffCreditView[]> {
  return r<CompOffCreditView[]>(api.get(`${BASE}/me`));
}

export async function getMyRequests(): Promise<CompOffRequestView[]> {
  return r<CompOffRequestView[]>(api.get(`${REQUESTS}/mine`));
}

export async function getRequestsAwaitingMe(): Promise<CompOffRequestView[]> {
  return r<CompOffRequestView[]>(api.get(`${REQUESTS}/awaiting-me`));
}

export async function submitClaim(body: { workedDate: string; reason: string }) {
  return r<CompOffRequestView>(api.post(REQUESTS, body));
}

export async function decideClaim(
  id: string,
  body: { decision: 'APPROVE' | 'REJECT'; note?: string | null },
) {
  return r<CompOffRequestView>(api.post(`${REQUESTS}/${id}/decide`, body));
}

export async function askForExtension(
  creditId: string,
  body: { requestedExpiry: string; reason: string },
) {
  return r<{ id: string }>(api.post(`${REQUESTS}/credits/${creditId}/extension`, body));
}

export async function decideExtension(
  id: string,
  body: { decision: 'APPROVE' | 'REJECT'; note?: string | null },
) {
  return r<{ id: string }>(api.post(`${REQUESTS}/extensions/${id}/decide`, body));
}
