// Sales CRM — Dashboard HTTP API (WP-16): four read-only `/api/sales-crm/dashboard/*` routes on the authenticated client.
// The server decides which leads count (the caller's entitlement scope) and redacts deal money; nothing is filtered here.

import { api, unwrap as r } from '@apex/shared-auth';
import type { DashboardActionBoard, DashboardAttentionItem, DashboardOwnerRow, DashboardQueryParams, DashboardSummary } from '../../shared/types/dashboard';

const base = '/sales-crm/dashboard';

export const salesCrmDashboardApi = {
  summary: (params: DashboardQueryParams, signal?: AbortSignal) => r<DashboardSummary>(api.get(`${base}/summary`, { params, signal })),
  actionBoard: (params: DashboardQueryParams, signal?: AbortSignal) => r<DashboardActionBoard>(api.get(`${base}/action-board`, { params, signal })),
  ownerPerformance: (params: DashboardQueryParams, signal?: AbortSignal) => r<DashboardOwnerRow[]>(api.get(`${base}/owner-performance`, { params, signal })),
  needsAttention: (params: DashboardQueryParams, signal?: AbortSignal) => r<DashboardAttentionItem[]>(api.get(`${base}/needs-attention`, { params, signal })),
};
