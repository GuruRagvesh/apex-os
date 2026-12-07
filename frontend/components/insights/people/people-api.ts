// Typed client for the People dashboard (insights dashboard 06). One request per filter choice.
import { api, unwrap as r } from '@apex/shared-auth';
import type { InsightsEnvelope } from '../insights-types';
import type { PeopleDashboardData, PeopleDashboardQuery } from './people-types';

/** Empty filters are left out of the request. */
function params(query: PeopleDashboardQuery): Record<string, string> {
  return Object.fromEntries(Object.entries(query).filter(([, v]) => v != null && v !== '')) as Record<string, string>;
}

export const getPeopleDashboard = (query: PeopleDashboardQuery) =>
  r<InsightsEnvelope<PeopleDashboardData>>(api.get('/insights/people/dashboard', { params: params(query) }));

export const peopleDashboardKey = (query: PeopleDashboardQuery) => ['insights', 'people', 'dashboard', params(query)] as const;
