// Sales CRM — workspace access (Phase 0C/0D/0E).
//
// The backend's central evaluator is the only authority on who may open the
// Sales CRM workspace and what they may do there. This module carries its
// answer to the browser: the HTTP calls for access administration and
// requests, and a small in-memory store of the signed-in person's own
// entitlement.
//
// The entitlement is deliberately NOT persisted to localStorage: a cached
// "yes" from yesterday must never render protected screens before the backend
// has been asked again. Hiding a menu item is a convenience; every CRM API
// call is authorized again on the server.

import { create } from 'zustand';
import { api, unwrap as r } from '@apex/shared-auth';
import { useAuthStore } from '@apex/core-identity';

export const SALES_CRM_FUNCTION_IDS = [
  'CLIENT_MEETING',
  'DEAL_CLOSING',
  'DELIVERY_OPERATION',
  'FOLLOW_UP',
  'LEADERSHIP',
  'PRE_SALES',
  'SALES',
  'SOURCING',
  'SYSTEM_ADMINISTRATION',
] as const;
export type SalesCrmFunctionId = (typeof SALES_CRM_FUNCTION_IDS)[number];

export const SALES_CRM_FUNCTION_LABELS: Record<SalesCrmFunctionId, string> = {
  CLIENT_MEETING: 'Client Meeting',
  DEAL_CLOSING: 'Deal Closing',
  DELIVERY_OPERATION: 'Delivery Operation',
  FOLLOW_UP: 'Follow-up',
  LEADERSHIP: 'Leadership',
  PRE_SALES: 'Pre-Sales',
  SALES: 'Sales',
  SOURCING: 'Sourcing',
  SYSTEM_ADMINISTRATION: 'System Administration',
};

export type SalesCrmAccessStatus = 'ACTIVE' | 'NOT_GRANTED' | 'SCHEDULED' | 'EXPIRED' | 'EXPLICIT_DENY' | 'ACCOUNT_INACTIVE';
export type SalesCrmAccessSource = 'ROLE' | 'DEPARTMENT_DEFAULT' | 'EXPLICIT_GRANT' | 'TEMPORARY_GRANT' | 'EXPLICIT_DENY' | 'NONE';
export type SalesCrmScopeLevel = 'COMPANY' | 'DEPARTMENT' | 'TEAM' | 'OWN';

/** The safe summary /auth/me and /sales-crm/access/me return. */
export interface SalesCrmEntitlementSummary {
  hasWorkspaceAccess: boolean;
  status: SalesCrmAccessStatus;
  accessSource: SalesCrmAccessSource;
  startsAt: string | null;
  expiresAt: string | null;
  functions: SalesCrmFunctionId[];
  actions: string[];
  scope: { level: SalesCrmScopeLevel; overridden: boolean };
  evaluatedAt: string;
  /** CRM display name from the membership (presentation only). Absent or null: use the Apex name. */
  displayName?: string | null;
}

export interface SalesCrmAccessConfigInput {
  mode: 'DERIVED' | 'GRANT' | 'DENY';
  functions?: string[];
  startsAt?: string | null;
  expiresAt?: string | null;
  scopeLevel?: SalesCrmScopeLevel | null;
  scopeDepartmentIds?: string[];
  scopeTeamIds?: string[];
  actionOverrides?: Array<{ action: string; effect: 'ALLOW' | 'DENY' }>;
  reason?: string | null;
  expectedVersion?: number | null;
}

export const SALES_CRM_STATUS_LABEL: Record<SalesCrmAccessStatus, string> = {
  ACTIVE: 'Active',
  NOT_GRANTED: 'Not granted',
  SCHEDULED: 'Scheduled',
  EXPIRED: 'Expired',
  EXPLICIT_DENY: 'Denied',
  ACCOUNT_INACTIVE: 'Account inactive',
};

export const SALES_CRM_SOURCE_LABEL: Record<SalesCrmAccessSource, string> = {
  ROLE: 'Admin role',
  DEPARTMENT_DEFAULT: 'Department default',
  EXPLICIT_GRANT: 'Explicit grant',
  TEMPORARY_GRANT: 'Temporary grant',
  EXPLICIT_DENY: 'Explicit denial',
  NONE: 'None',
};

export function functionLabel(id: string): string {
  return (SALES_CRM_FUNCTION_LABELS as Record<string, string>)[id] ?? id;
}

/** Workspace-level refusals: the person can no longer open Sales CRM at all. */
export const SALES_CRM_WORKSPACE_CODES = ['SALES_CRM_ACCESS_DENIED', 'SALES_CRM_ACCESS_SCHEDULED', 'SALES_CRM_ACCESS_EXPIRED'];

export const salesCrmAccessApi = {
  // Own access
  myProfileWithAccess: () => r<any>(api.get('/auth/me')),
  me: () => r<SalesCrmEntitlementSummary>(api.get('/sales-crm/access/me')),
  catalog: () => r<{ functions: Array<{ id: SalesCrmFunctionId; label: string }>; actions: Array<{ id: string; adminOnly: boolean }>; scopeLevels: SalesCrmScopeLevel[] }>(api.get('/sales-crm/access/catalog')),

  // Admin: per user
  adminView: (userId: string) => r<any>(api.get(`/sales-crm/access/users/${userId}`)),
  audit: (userId: string) => r<any[]>(api.get(`/sales-crm/access/users/${userId}/audit`)),
  userRequests: (userId: string) => r<any[]>(api.get(`/sales-crm/access/users/${userId}/requests`)),
  preview: (userId: string, salesCrm: SalesCrmAccessConfigInput | null, removal = false) =>
    r<SalesCrmEntitlementSummary>(api.post(`/sales-crm/access/users/${userId}/preview`, { salesCrm, removal })),
  previewNew: (roleId: string, departmentId: string | null, salesCrm: SalesCrmAccessConfigInput | null) =>
    r<SalesCrmEntitlementSummary>(api.post('/sales-crm/access/admin/preview', { roleId, departmentId, salesCrm })),
  update: (userId: string, input: SalesCrmAccessConfigInput) => r<any>(api.put(`/sales-crm/access/users/${userId}`, input)),
  remove: (userId: string, reason: string, expectedVersion?: number | null) =>
    r<any>(api.delete(`/sales-crm/access/users/${userId}`, { data: { reason, expectedVersion } })),

  // Admin: department defaults (by id)
  departments: () => r<Array<{ id: string; name: string; salesCrmDefaultAccess: boolean; activeUsers: number }>>(api.get('/sales-crm/access/admin/departments')),
  departmentPreview: (departmentId: string, enabled: boolean) => r<any>(api.get(`/sales-crm/access/admin/departments/${departmentId}/preview`, { params: { enabled: String(enabled) } })),
  setDepartment: (departmentId: string, enabled: boolean, reason: string) => r<any>(api.put(`/sales-crm/access/admin/departments/${departmentId}`, { enabled, reason })),

  // Managers / Team Leads: requests
  requestable: (userId: string) => r<any>(api.get(`/sales-crm/access/requestable/${userId}`)),
  createRequest: (input: SalesCrmAccessConfigInput & { targetUserId: string; removal?: boolean; reason: string }) => r<any>(api.post('/sales-crm/access/requests', input)),
  myRequests: () => r<any[]>(api.get('/sales-crm/access/requests/mine')),
  cancelRequest: (id: string, reason?: string) => r<any>(api.post(`/sales-crm/access/requests/${id}/cancel`, { reason })),

  // Invitations (Admin)
  invitationStatus: (userId: string) => r<any>(api.get(`/users/${userId}/invitation`)),
  resendInvitation: (userId: string) => r<any>(api.post(`/users/${userId}/invitation/resend`)),
  revokeInvitation: (userId: string) => r<any>(api.post(`/users/${userId}/invitation/revoke`)),
};

// ── The signed-in person's own entitlement ───────────────────────────────────

type LoadState = 'idle' | 'loading' | 'ready' | 'error';

interface SalesCrmAccessState {
  entitlement: SalesCrmEntitlementSummary | null;
  /** Which user the entitlement belongs to; a different login discards it. */
  userId: string | null;
  state: LoadState;
  /** One-shot message shown on Apex Home after leaving the workspace. */
  notice: string | null;
  refresh: (userId: string | null | undefined) => Promise<SalesCrmEntitlementSummary | null>;
  clear: () => void;
  setNotice: (notice: string | null) => void;
}

// Reads are scoped to one account. Each sign-in or sign-out starts a new
// "generation"; an answer is stored only if it belongs to the account that is
// signed in now, came from the current generation, and /auth/me says it is
// that same user. Anything else is dropped, so one account's answer can never
// show (or hide) Sales CRM for another.
/**
 * /auth/me is already read whenever the workspace opens, on every CRM page change and when access changes. It also carries the
 * person's Apex position, so the same answer keeps the signed-in user's position current (an approved profile change shows up
 * without signing in again). Only the signed-in account's own answer is applied, and only when something changed.
 */
function syncPositionFromProfile(profile: any, userId: string) {
  const state = useAuthStore.getState();
  if (state.user?.id !== userId || profile?.id !== userId) return;
  // Only fields the answer actually carries are applied: a partial or older answer never wipes what the session already holds.
  // A real /auth/me always carries both, with null meaning Apex has none.
  const updates: { designation?: string | null; position?: string | null } = {};
  if ('designation' in profile) updates.designation = typeof profile.designation === 'string' ? profile.designation : null;
  if ('position' in profile) updates.position = typeof profile.position === 'string' ? profile.position : null;
  const changed = (Object.keys(updates) as Array<'designation' | 'position'>).some((key) => (state.user![key] ?? null) !== updates[key]);
  if (changed) state.updateUser(updates);
}

let generation = 0;
let inflight: { userId: string; generation: number; promise: Promise<SalesCrmEntitlementSummary | null> } | null = null;

export const useSalesCrmAccess = create<SalesCrmAccessState>()((set, get) => ({
  entitlement: null,
  userId: null,
  state: 'idle',
  notice: null,
  refresh: async (userId) => {
    if (!userId) {
      get().clear();
      return null;
    }
    if (get().userId !== userId) {
      // A different account: forget everything about the previous one first.
      generation += 1;
      inflight = null;
      set({ entitlement: null, userId, state: 'loading' });
    } else if (!get().entitlement) {
      set({ state: 'loading' });
    }
    if (inflight && inflight.userId === userId && inflight.generation === generation) return inflight.promise;
    const myGeneration = generation;
    const current = () => myGeneration === generation && get().userId === userId;
    const promise = (async () => {
      try {
        // /auth/me carries the same evaluator's summary under `salesCrm`.
        const profile = await salesCrmAccessApi.myProfileWithAccess();
        if (!current()) return null; // signed out or switched account meanwhile
        if (!profile || profile.id !== userId) {
          // The session answering is not the account we asked about: fail closed.
          set({ entitlement: null, state: 'error' });
          return null;
        }
        const entitlement = (profile.salesCrm ?? null) as SalesCrmEntitlementSummary | null;
        syncPositionFromProfile(profile, userId);
        set({ entitlement, state: 'ready' });
        return entitlement;
      } catch {
        // Fail closed: no entitlement means no CRM.
        if (current()) set({ entitlement: null, state: 'error' });
        return null;
      } finally {
        if (inflight?.promise === promise) inflight = null;
      }
    })();
    inflight = { userId, generation: myGeneration, promise };
    return promise;
  },
  clear: () => {
    generation += 1;
    inflight = null;
    set({ entitlement: null, userId: null, state: 'idle', notice: null });
  },
  setNotice: (notice) => set({ notice }),
}));

/**
 * Whether the Apex workspace menu offers Sales CRM to the signed-in person.
 * Only the backend's answer for that same account counts; loading, errors,
 * a stale answer for another account, or no sign-in all say no.
 */
export function showsSalesCrmWorkspace(
  access: Pick<SalesCrmAccessState, 'entitlement' | 'userId' | 'state'>,
  signedInUserId: string | null | undefined,
): boolean {
  if (!signedInUserId || access.userId !== signedInUserId) return false;
  if (access.state !== 'ready') return false;
  return access.entitlement?.hasWorkspaceAccess === true;
}

// Sign-out, or sign-in as someone else, clears the entitlement and any read
// still in flight, the moment the Apex auth store changes account. Signing in
// again as the same person keeps it; the next refresh re-reads it.
useAuthStore.subscribe((auth, previous) => {
  const nowId = auth.user?.id ?? null;
  const wasId = previous.user?.id ?? null;
  if (nowId === wasId) return;
  const access = useSalesCrmAccess.getState();
  if (!nowId || access.userId !== nowId) access.clear();
});

/** Text for a person who cannot open the workspace, from the backend status. */
export function describeNoAccess(e: SalesCrmEntitlementSummary | null): { title: string; body: string } {
  const date = (iso: string | null) => {
    if (!iso) return '';
    try {
      return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(iso));
    } catch {
      return iso.slice(0, 10);
    }
  };
  switch (e?.status) {
    case 'SCHEDULED':
      return { title: 'Sales CRM access is scheduled', body: `Your access starts on ${date(e.startsAt)}. You can open Sales CRM from that date.` };
    case 'EXPIRED':
      return { title: 'Sales CRM access has expired', body: 'Your temporary Sales CRM access has ended. Ask your manager if you still need it.' };
    case 'EXPLICIT_DENY':
      return { title: 'Sales CRM access is turned off', body: 'An administrator has turned off your access to the Sales CRM workspace.' };
    case 'ACCOUNT_INACTIVE':
      return { title: 'Your account is not active', body: 'Sales CRM is available only to active Apex OS accounts.' };
    default:
      return { title: 'You do not have Sales CRM access', body: 'Sales CRM access is given by your department or by an administrator. Ask your manager if you need it.' };
  }
}
