// Typed client for the data health dashboard (insights dashboard 10). One request per filter choice.
import { api, unwrap as r } from '@apex/shared-auth';
import type { InsightsEnvelope } from '../insights-types';
import type { DataHealthDashboardData, DataHealthDashboardQuery } from './data-health-types';

/** Only the parameters that are set; never an empty one. */
function params(query: DataHealthDashboardQuery): { params: Record<string, string> } | undefined {
  const entries = Object.entries(query).filter(([, v]) => typeof v === 'string' && v !== '');
  return entries.length ? { params: Object.fromEntries(entries) } : undefined;
}

export const getDataHealthDashboard = (query: DataHealthDashboardQuery) =>
  r<InsightsEnvelope<DataHealthDashboardData>>(api.get('/insights/data-health/dashboard', params(query)));

export const dataHealthDashboardKey = (query: DataHealthDashboardQuery) => ['insights', 'data-health', 'dashboard', query] as const;
