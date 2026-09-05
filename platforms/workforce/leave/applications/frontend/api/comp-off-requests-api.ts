import { api, unwrap as r } from '@apex/shared-auth';
import type { CompOffCreditView, CompOffRequestView } from '../lib/comp-off-presentation';

/**
 * Comp off claim transport.
 *
 * CACHE KEYS CARRY THE VIEWER'S IDENTITY, for the same reason the settings keys
 * do: these lists are one person's entitlement and one person's queue. A key of
 * ['comp-off-mine'] would serve the previous viewer's credits to the next
 * person in the same tab after a re-login, and the failure is silent -- a
 * plausible-looking list of somebody else's comp off.
 */

const BASE = '/leave/comp-off';
const REQUESTS = `${BASE}/requests`;

export const compOffKeys = {
  enabled: () => ['comp-off-enabled'] as const,
  credits: (userId: string | null | undefined) =>
    ['comp-off-credits', userId ?? 'anonymous'] as const,
  myRequests: (userId: string | null | undefined) =>
    ['comp-off-requests-mine', userId ?? 'anonymous'] as const,
  awaitingMe: (userId: string | null | undefined) =>
    ['comp-off-requests-awaiting', userId ?? 'anonymous'] as const,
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
