// Sales CRM — Analytics HTTP API (WP-17): the read-only `/api/sales-crm/analytics/*` routes on the authenticated client.
// The server decides which leads and people count (the caller's entitlement scope) and redacts deal money; nothing is filtered here.

import { api, unwrap as r } from '@apex/shared-auth';
import type { AnalyticsFilters, DrilldownResponse, FilterOptions, LifecycleAnalytics, ManagerAnalytics, OverviewAnalytics } from '../../shared/types/analytics';

const base = '/sales-crm/analytics';

function params(filters: AnalyticsFilters, extra: Record<string, string> = {}) {
  const query: Record<string, string> = { from: filters.from, to: filters.to, ...extra };
  if (filters.ownerId) query.ownerId = filters.ownerId;
  if (filters.departmentId) query.departmentId = filters.departmentId;
  if (filters.leadSource) query.leadSource = filters.leadSource;
  if (filters.employeeId) query.employeeId = filters.employeeId;
  if (filters.stages?.length) query.stages = filters.stages.join(',');
  return query;
}

export const salesCrmAnalyticsApi = {
  filterOptions: (filters: AnalyticsFilters, signal?: AbortSignal) => r<FilterOptions>(api.get(`${base}/filter-options`, { params: params(filters), signal })),
  overview: (filters: AnalyticsFilters, signal?: AbortSignal) => r<OverviewAnalytics>(api.get(`${base}/overview`, { params: params(filters), signal })),
  managers: (filters: AnalyticsFilters, signal?: AbortSignal) => r<ManagerAnalytics>(api.get(`${base}/managers`, { params: params(filters), signal })),
  lifecycle: (filters: AnalyticsFilters, signal?: AbortSignal) => r<LifecycleAnalytics>(api.get(`${base}/lifecycle`, { params: params(filters), signal })),
  drilldown: (filters: AnalyticsFilters, kind: string, key = '', signal?: AbortSignal) => r<DrilldownResponse>(api.get(`${base}/drilldown`, { params: params(filters, { kind, key }), signal })),
  /**
   * The download: generated and logged by the server, saved as sent. The shared client returns only the body, so the file name is
   * read from the headers while the response is transformed (the server exposes Content-Disposition for this).
   */
  export: (filters: AnalyticsFilters) =>
    r<{ blob: Blob; fileName: string }>(api.get(`${base}/export`, {
      params: params(filters),
      responseType: 'blob',
      transformResponse: [(data: Blob, headers?: any) => {
        const disposition = String(headers?.['content-disposition'] ?? headers?.get?.('content-disposition') ?? '');
        const named = disposition.match(/filename="?([^";]+)"?/i)?.[1];
        return { blob: data, fileName: named && /^[A-Za-z0-9._-]+$/.test(named) ? named : `crm-analytics-${filters.from}-to-${filters.to}.json` };
      }],
    })),
};
