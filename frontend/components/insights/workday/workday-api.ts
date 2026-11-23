// Typed client for the workday dashboard (insights dashboard 03). One GET per filter choice.
import { api, unwrap as r } from '@apex/shared-auth';
import type { InsightsEnvelope } from '../insights-types';
import type { WorkdayDashboardData, WorkdayDashboardQuery } from './workday-types';

/** Only the parameters that are set; never an empty one. */
function params(query: WorkdayDashboardQuery): { params: Record<string, string> } | undefined {
  const entries = Object.entries(query).filter(([, v]) => typeof v === 'string' && v !== '');
  return entries.length ? { params: Object.fromEntries(entries) } : undefined;
}

export const getWorkdayDashboard = (query: WorkdayDashboardQuery) =>
  r<InsightsEnvelope<WorkdayDashboardData>>(api.get('/insights/workday/dashboard', params(query)));

export const workdayDashboardKey = (query: WorkdayDashboardQuery) => ['insights', 'workday', 'dashboard', query] as const;
