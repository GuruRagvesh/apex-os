// Typed client for Analytics -> HR Management (read-only) and the Super Admin
// feature switches. Goes through the app's single authenticated client.
import { api, unwrap as r } from '@apex/shared-auth';

export type HrTab = 'people' | 'attendance' | 'assets';
export type HrScopeKind = 'COMPANY' | 'TEAM' | 'NONE';

/** GET /hr-analytics/access: what the signed-in person may see. */
export interface HrAccess {
  visible: boolean;
  scope: HrScopeKind;
  tabs: Record<HrTab, boolean>;
  selfService: { myAssets: boolean };
  /** analytics.hrManagement is on: the five old pages leave the sidebar and redirect. */
  retireOldPages?: boolean;
  /** analytics.hrManagement AND analytics.hrManagement.assets are on. No longer read here: the old Inventory page is removed. */
  retireInventory?: boolean;
}

/** GET /hr-analytics/tabs/:tab (PR 1 placeholder). */
export interface HrTabInfo {
  tab: HrTab;
  scope: Exclude<HrScopeKind, 'NONE'>;
  peopleInScope: number;
}

export type FeatureFlagKey =
  | 'analytics.hrManagement'
  | 'analytics.hrManagement.people'
  | 'analytics.hrManagement.attendance'
  | 'analytics.hrManagement.assets'
  | 'selfService.myAssets'
  | 'analytics.workProductivity'
  | 'analytics.workProductivity.tickets'
  | 'analytics.workProductivity.workday'
  | 'analytics.workProductivity.productivity'
  | 'analytics.team';

export interface FeatureFlagRow {
  key: FeatureFlagKey;
  on: boolean;
  lastChange: { at: string; byId: string; byName: string | null; reason: string | null } | null;
}

export const hrApi = {
  getAccess: () => r<HrAccess>(api.get('/hr-analytics/access')),
  getTab: (tab: HrTab) => r<HrTabInfo>(api.get(`/hr-analytics/tabs/${tab}`)),
  listFlags: () => r<{ flags: FeatureFlagRow[] }>(api.get('/feature-flags')),
  setFlag: (key: FeatureFlagKey, enabled: boolean, reason: string) =>
    r<{ flags: FeatureFlagRow[] }>(api.patch(`/feature-flags/${encodeURIComponent(key)}`, { enabled, reason })),
};

export const hrKeys = {
  access: ['hr-analytics', 'access'] as const,
  tab: (tab: HrTab) => ['hr-analytics', 'tab', tab] as const,
  flags: ['feature-flags'] as const,
};
