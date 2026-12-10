// Typed client for Analytics -> Work and Productivity and Team (read-only).
// Goes through the app's single authenticated client.
import { api, unwrap as r } from '@apex/shared-auth';
import type { HrScopeKind } from '@/components/hr-management/hr-api';

export type WpTab = 'tickets' | 'workday' | 'productivity';

/** GET /work-analytics/access: what the signed-in person may see. */
export interface WorkAccess {
  workProductivity: { visible: boolean; scope: HrScopeKind; tabs: Record<WpTab, boolean> };
  team: { visible: boolean; scope: HrScopeKind };
}

/** Every view's response. PR 1 sends the frame only (state "not_built"). */
export interface WorkView {
  page: string;
  view: string;
  scope: { kind: 'COMPANY' | 'TEAM'; description: string; peopleInScope: number };
  timeZone: string;
  snapshotAt: string;
  definitionsVersion: string;
  state: 'not_built';
  kpis: unknown[];
  charts: unknown[];
  rows: unknown[];
}

export const workApi = {
  getAccess: () => r<WorkAccess>(api.get('/work-analytics/access')),
  getWpView: (tab: WpTab, view: string) => r<WorkView>(api.get(`/work-analytics/${tab}/${view}`)),
  getTeamView: (view: string) => r<WorkView>(api.get(`/team-analytics/${view}`)),
};

export const workKeys = {
  access: ['work-analytics', 'access'] as const,
  wpView: (tab: WpTab, view: string) => ['work-analytics', tab, view] as const,
  teamView: (view: string) => ['team-analytics', view] as const,
};
