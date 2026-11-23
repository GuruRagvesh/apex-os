// Typed client for dashboard 04 (Work and Output): one GET per filter choice.
import { api, unwrap as r } from '@apex/shared-auth';
import type { InsightsEnvelope } from '../insights-types';
import type { WorkDashboardData, WorkDashboardQuery } from './tickets-types';

/** Only the parameters that are set; never an empty one. */
function params(query: WorkDashboardQuery): { params: Record<string, string> } | undefined {
  const entries = Object.entries(query).filter(([, v]) => typeof v === 'string' && v !== '');
  return entries.length ? { params: Object.fromEntries(entries) } : undefined;
}

export const getWorkDashboard = (query: WorkDashboardQuery) =>
  r<InsightsEnvelope<WorkDashboardData>>(api.get('/insights/tickets/dashboard', params(query)));

export const workDashboardKey = (query: WorkDashboardQuery) => ['insights', 'tickets', 'dashboard', query] as const;
