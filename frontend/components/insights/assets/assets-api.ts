// Typed client for the assets dashboard (insights dashboard 07). One request per filter choice.
import { api, unwrap as r } from '@apex/shared-auth';
import type { InsightsEnvelope } from '../insights-types';
import type { AssetsDashboardData, AssetsDashboardQuery } from './assets-types';

/** Empty filters are left out of the request. */
function params(query: AssetsDashboardQuery): Record<string, string> {
  return Object.fromEntries(Object.entries(query).filter(([, v]) => typeof v === 'string' && v !== '')) as Record<string, string>;
}

export const getAssetsDashboard = (query: AssetsDashboardQuery) =>
  r<InsightsEnvelope<AssetsDashboardData>>(api.get('/insights/assets/dashboard', { params: params(query) }));

export const assetsDashboardKey = (query: AssetsDashboardQuery) =>
  ['insights', 'assets', 'dashboard', query.month ?? '', query.departmentId ?? '', query.personId ?? ''] as const;
