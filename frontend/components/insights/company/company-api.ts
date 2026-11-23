// Typed client for 09 Business Overview (insights dashboard 09). One GET per filter choice.
import { api, unwrap as r } from '@apex/shared-auth';
import type { InsightsEnvelope } from '../insights-types';
import type { CompanyDashboardData, CompanyDashboardQuery } from './company-types';

/** Only the parameters that are set; never an empty one. */
function params(query: CompanyDashboardQuery): { params: Record<string, string> } | undefined {
  const entries = Object.entries(query).filter(([, v]) => typeof v === 'string' && v !== '');
  return entries.length ? { params: Object.fromEntries(entries) } : undefined;
}

export const getCompanyDashboard = (query: CompanyDashboardQuery) =>
  r<InsightsEnvelope<CompanyDashboardData>>(api.get('/insights/company/dashboard', params(query)));

export const companyDashboardKey = (query: CompanyDashboardQuery) => ['insights', 'company', 'dashboard', query] as const;
