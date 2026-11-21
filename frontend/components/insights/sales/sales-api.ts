// Typed client for the sales dashboard (insights dashboard 08). One request per filter choice.
import { api, unwrap as r } from '@apex/shared-auth';
import type { InsightsEnvelope } from '../insights-types';
import type { SalesDashboardData, SalesDashboardQuery } from './sales-types';

/** Only the parameters that are set; never an empty one. */
function params(query: SalesDashboardQuery): { params: Record<string, string> } {
  return { params: Object.fromEntries(Object.entries(query).filter(([, v]) => typeof v === 'string' && v !== '')) };
}

export const getSalesDashboard = (query: SalesDashboardQuery) =>
  r<InsightsEnvelope<SalesDashboardData>>(api.get('/insights/sales/dashboard', params(query)));

export const salesDashboardKey = (query: SalesDashboardQuery) => ['insights', 'sales', 'dashboard', query] as const;
