// Typed client for insights dashboard 05 (Accounts and Projects). One request per filter choice.
import { api, unwrap as r } from '@apex/shared-auth';
import type { InsightsEnvelope } from '../insights-types';
import type { ProjectsDashboardData, ProjectsDashboardQuery } from './projects-types';

/** Only the parameters that are set; never an empty one. */
function params(query: ProjectsDashboardQuery): { params: Record<string, string> } | undefined {
  const entries = Object.entries(query).filter(([, v]) => typeof v === 'string' && v !== '');
  return entries.length ? { params: Object.fromEntries(entries) } : undefined;
}

export const getProjectsDashboard = (query: ProjectsDashboardQuery) =>
  r<InsightsEnvelope<ProjectsDashboardData>>(api.get('/insights/projects/dashboard', params(query)));

export const projectsDashboardKey = (query: ProjectsDashboardQuery) => ['insights', 'projects', 'dashboard', query] as const;
