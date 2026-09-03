import { api, unwrap as r } from '@apex/shared-auth';
import type { ClassifiedField, VersionSummary } from './settings-presentation';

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
