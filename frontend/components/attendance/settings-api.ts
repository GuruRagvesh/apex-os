import { api, unwrap as r } from '@apex/shared-auth';
import type { ClassifiedField, VersionSummary } from './settings-presentation';
import type { PolicyActions } from './policy-presentation';

/**
 * Attendance Settings transport.
 *
 * The overview is ONE read. Finance recipients are read from it for display and
 * written through the payroll module's own endpoint -- the settings module
 * deliberately does not own that storage, and neither does this file.
 */

export interface SettingsOperator {
  id: string;
  name: string;
  email: string;
  employeeId: string | null;
  role: string;
  isHR: boolean;
}

export interface PolicyView extends VersionSummary {
  policyKey: string;
  fields: ClassifiedField[];
}

export interface SettingsOverview {
  policy: {
    active: PolicyView | null;
    shift: PolicyView | null;
    scheduled: VersionSummary[];
    history: VersionSummary[];
  };
  calendar: {
    weeklyOff: {
      name: string;
      everySunday: boolean;
      secondSaturday: boolean;
      fourthSaturday: boolean;
      effectiveFrom: string;
      versioned: boolean;
      warning: string;
    } | null;
  };
  dataOperators: SettingsOperator[];
  finance: {
    recipients: { to: string; cc: string[] } | null;
    managedAt: string;
  };
  protectedState: {
    automaticEvaluationEnabled: boolean;
    shadowEnabled: boolean;
    officialWriteEnabled: boolean;
    note: string;
  };
  invariants: { label: string; state: string; note: string }[];
  capabilities: {
    mayAdministerSettings: boolean;
    mayManageDataOperators: boolean;
    mayManageFinanceRecipients: boolean;
    mayGrantHrAuthority: boolean;
    mayEditPolicyInPlace: boolean;
  };
}

export interface AuthoritySummary {
  administrators: {
    id: string; name: string; email: string; role: string;
    isHR: boolean; grantedHere: boolean;
  }[];
  operators: SettingsOperator[];
  note: string;
}

const BASE = '/attendance/settings';
const POLICY = `${BASE}/policy`;

/**
 * CACHE KEYS CARRY THE VIEWER'S IDENTITY.
 *
 * These responses now include `actions` -- what THIS person may do to this
 * policy. The policy itself is identical for everybody; the capabilities are
 * not. A key of ['attendance-settings-overview'] would hand one user's
 * capabilities to the next person in the same tab after a re-login, and the
 * failure is silent: the screen would render an Activate button the server
 * then refuses, or hide one it would have allowed.
 *
 * Every key below is a function of the viewer for that reason. Passing an
 * absent id still yields a distinct key rather than a shared one.
 */
export const settingsKeys = {
  overview: (userId: string | null | undefined) =>
    ['attendance-settings-overview', userId ?? 'anonymous'] as const,
  currentPolicy: (userId: string | null | undefined, businessDate?: string) =>
    ['attendance-policy-current', userId ?? 'anonymous', businessDate ?? 'today'] as const,
  policyVersions: (userId: string | null | undefined) =>
    ['attendance-policy-versions', userId ?? 'anonymous'] as const,
};

// ── Policy lifecycle ────────────────────────────────────────────────────────

export interface PolicyVersionRow extends VersionSummary {
  createdById?: string | null;
  actions: PolicyActions;
}

export interface CurrentPolicyResponse {
  policy: Record<string, any> | null;
  resolvedRequiredPresenceMinutes: number | null;
  requiredPresenceSource: string | null;
  requiredPresenceReadOnly: boolean;
  requiredPresenceNote: string;
  requiredPresenceDiverges: boolean;
  stacking: { situation: string; outcome: string }[];
  actions: PolicyActions;
}

export async function getCurrentPolicy(businessDate?: string): Promise<CurrentPolicyResponse> {
  return r<CurrentPolicyResponse>(
    api.get(`${POLICY}/current`, businessDate ? { params: { businessDate } } : undefined),
  );
}

export async function getPolicyVersions(): Promise<PolicyVersionRow[]> {
  return r<PolicyVersionRow[]>(api.get(`${POLICY}/versions`));
}

export async function getPolicyPreview(from: string, to: string) {
  return r<{ changes: { field: string; label: string; from: string; to: string }[] }>(
    api.get(`${POLICY}/preview`, { params: { from, to } }),
  );
}

/**
 * Draft creation. The body carries business fields only.
 *
 * The server rejects anything else -- including a misspelt field name -- rather
 * than dropping it, so a typo surfaces as an error instead of a save that
 * silently changed nothing.
 */
export async function createPolicyDraft(input: {
  fromVersionId: string;
  effectiveFrom: string;
  reason?: string;
} & Record<string, any>) {
  return r(api.post(`${POLICY}/drafts`, input));
}

export async function updatePolicyDraft(id: string, patch: Record<string, any>) {
  return r(api.patch(`${POLICY}/drafts/${id}`, patch));
}

export async function approvePolicyDraft(id: string) {
  return r(api.post(`${POLICY}/drafts/${id}/approve`, {}));
}

export async function activatePolicyDraft(id: string) {
  return r(api.post(`${POLICY}/drafts/${id}/activate`, {}));
}

export async function getOverview(): Promise<SettingsOverview> {
  return r<SettingsOverview>(api.get(`${BASE}/overview`));
}

export async function getAuthority(): Promise<AuthoritySummary> {
  return r<AuthoritySummary>(api.get(`${BASE}/authority`));
}

export async function addDataOperator(userId: string) {
  return r<{ changed: boolean; operators: SettingsOperator[] }>(
    api.post(`${BASE}/data-operators`, { userId }),
  );
}

export async function removeDataOperator(userId: string) {
  return r<{ changed: boolean; operators: SettingsOperator[] }>(
    api.delete(`${BASE}/data-operators/${userId}`),
  );
}

/**
 * Finance recipients go to the PAYROLL endpoint, not a settings one.
 *
 * That module owns the AppSetting and the validation; routing the write
 * anywhere else would create a second writer for one value, and the two would
 * eventually disagree about what a valid recipient list is.
 */
export interface FinanceRecipients {
  to: string;
  cc: string[];
}

export async function getFinanceRecipients(): Promise<{ recipients: FinanceRecipients | null }> {
  return r(api.get('/attendance/payroll/recipient'));
}

export async function setFinanceRecipients(input: FinanceRecipients): Promise<FinanceRecipients> {
  return r<FinanceRecipients>(api.post('/attendance/payroll/recipient', input));
}

/**
 * Candidate users for the operator picker. Reuses the existing directory
 * endpoint, which takes `search` and no limit -- so the caller trims.
 */
export async function searchUsers(query: string) {
  return r<{ id: string; name: string; email: string; employeeId?: string | null }[]>(
    api.get('/users', { params: { search: query } }),
  );
}
