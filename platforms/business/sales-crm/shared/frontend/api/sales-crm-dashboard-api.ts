// Sales CRM — Dashboard HTTP API: the read-only `/api/sales-crm/dashboard/*` routes on the authenticated client.
// The server decides the sections, scope, filter choices and money visibility; nothing is filtered or widened here.

import { api, unwrap as r } from '@apex/shared-auth';
import type { DashboardActionBoard, DashboardAttentionItem, DashboardOwnerRow, DashboardQueryParams, DashboardSummary } from '../../shared/types/dashboard';
import type {
  ActionBoardPage,
  ActionCategory,
  DashboardCapabilities,
  DashboardDrilldownKind,
  DashboardDrilldownResponse,
  DashboardExportPayload,
  DashboardFilterOptions,
  DashboardSectionDataMap,
  DashboardSectionEnvelope,
  DashboardSectionId,
  DashboardSectionParams,
} from '../../shared/types/dashboard-sections';

const base = '/sales-crm/dashboard';

/** Only the keys that hold a value are sent, so an empty filter never reaches the server. */
function clean(params: DashboardSectionParams): Record<string, string> {
  return Object.fromEntries(Object.entries(params).filter(([, value]) => typeof value === 'string' && value !== '')) as Record<string, string>;
}

export const salesCrmDashboardApi = {
  summary: (params: DashboardQueryParams, signal?: AbortSignal) => r<DashboardSummary>(api.get(`${base}/summary`, { params, signal })),
  actionBoard: (params: DashboardQueryParams, signal?: AbortSignal) => r<DashboardActionBoard>(api.get(`${base}/action-board`, { params, signal })),
  ownerPerformance: (params: DashboardQueryParams, signal?: AbortSignal) => r<DashboardOwnerRow[]>(api.get(`${base}/owner-performance`, { params, signal })),
  needsAttention: (params: DashboardQueryParams, signal?: AbortSignal) => r<DashboardAttentionItem[]>(api.get(`${base}/needs-attention`, { params, signal })),
  capabilities: (signal?: AbortSignal) => r<DashboardCapabilities>(api.get(`${base}/capabilities`, { signal })),
  filterOptions: (signal?: AbortSignal) => r<DashboardFilterOptions>(api.get(`${base}/filter-options`, { signal })),
  section: <S extends DashboardSectionId>(section: S, params: DashboardSectionParams, signal?: AbortSignal) =>
    r<DashboardSectionEnvelope<DashboardSectionDataMap[S]>>(api.get(`${base}/sections/${encodeURIComponent(section)}`, { params: clean(params), signal })),
  /** The active section's report for a PDF the browser draws: authorised and logged by the server. */
  exportSection: (section: DashboardSectionId, params: DashboardSectionParams, format: 'pdf') =>
    r<DashboardExportPayload>(api.get(`${base}/export/${encodeURIComponent(section)}`, { params: { ...clean(params), format } })),
  /** The active section as a CSV file written and logged by the server; the file name comes from the server. */
  exportSectionCsv: (section: DashboardSectionId, params: DashboardSectionParams) =>
    r<{ blob: Blob; fileName: string }>(api.get(`${base}/export/${encodeURIComponent(section)}`, {
      params: { ...clean(params), format: 'csv' },
      responseType: 'blob',
      transformResponse: [(data: Blob, headers?: any) => {
        const disposition = String(headers?.['content-disposition'] ?? headers?.get?.('content-disposition') ?? '');
        const named = disposition.match(/filename="?([^";]+)"?/i)?.[1];
        return { blob: data, fileName: named && /^[A-Za-z0-9._-]+$/.test(named) ? named : `sales-analytics-${section}.csv` };
      }],
    })),
  /** One page of a Today's Action Board category (View all): Person, Business Unit and Company only, continued by cursor. */
  actionBoardPage: (category: ActionCategory, params: { personId?: string; businessUnitId?: string; companyKey?: string; cursor?: string; limit?: number }, signal?: AbortSignal) =>
    r<ActionBoardPage>(api.get(`${base}/action-board/${encodeURIComponent(category)}`, { params: Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== '')), signal })),
  /** A record list behind a metric, under the same filters and scope as the section that shows it. */
  drilldown: (kind: DashboardDrilldownKind, params: DashboardSectionParams & { previousStage?: string; newStage?: string }, signal?: AbortSignal) =>
    r<DashboardDrilldownResponse>(api.get(`${base}/drilldown/${encodeURIComponent(kind)}`, { params: clean(params), signal })),
};
