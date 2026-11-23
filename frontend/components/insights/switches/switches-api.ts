// Client for the insights switches (Super Admin only):
//   GET   /insights/switches
//   PATCH /insights/switches/:dashboard  { enabled, reason }
// One PATCH per dashboard, never the whole map.
import { api, unwrap as r } from '@apex/shared-auth';
import type { DashboardKeyName } from '../insights-types';

/** SELF = employees and interns; TEAM = team leads and managers; COMPANY = HR flag and admins; ADMIN = admins only. */
export type ReaderKind = 'SELF' | 'TEAM' | 'COMPANY' | 'ADMIN';

export interface SwitchLastChange {
  at: string;
  byId: string;
  byName: string | null;
  reason: string | null;
}

export interface SwitchRow {
  key: DashboardKeyName;
  on: boolean;
  readers: ReaderKind[];
  lastChange: SwitchLastChange | null;
}

export interface SwitchesView {
  canChange: boolean;
  dashboards: SwitchRow[];
}

export const REASON_MIN = 3;
export const REASON_MAX = 500;

export const switchesApi = {
  list: () => r<SwitchesView>(api.get('/insights/switches')),
  set: (dashboard: DashboardKeyName, enabled: boolean, reason: string) =>
    r<SwitchesView>(api.patch(`/insights/switches/${dashboard}`, { enabled, reason })),
};

export const switchesKey = ['insights', 'switches'] as const;

/** Who can open a dashboard when it is on, in plain words (one line per group). */
export function readersInWords(readers: ReaderKind[]): string[] {
  const words: string[] = [];
  if (readers.includes('SELF')) words.push('Employees and interns (themselves only)');
  if (readers.includes('TEAM')) words.push('Team leads and managers (their team)');
  if (readers.includes('COMPANY')) words.push('HR (flag) and admins (whole company)');
  else if (readers.includes('ADMIN')) words.push('Admins only');
  return words;
}
