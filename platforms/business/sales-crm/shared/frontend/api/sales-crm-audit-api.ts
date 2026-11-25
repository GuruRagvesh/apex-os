// Sales CRM — Audit HTTP API (WP-18): the read-only `/api/sales-crm/audit` routes on the authenticated client.
// The server decides which rows a person sees (their entitlement audit scope) and hides fields they may not see
// (`[HIDDEN]`, secrets `[REDACTED]`); nothing is filtered or hidden here. There is no export (D6).

import { api, unwrap as r } from '@apex/shared-auth';

export type SalesCrmAuditSource = 'apex' | 'legacy';

export interface SalesCrmAuditActor {
  kind: 'apex' | 'legacy' | 'unknown' | 'system';
  id?: string;
  name: string;
}

export interface SalesCrmAuditSummary {
  /** `apex.<id>` or `legacy.<id>`. */
  recordId: string;
  source: SalesCrmAuditSource;
  occurredAt: string;
  action: string;
  actionLabel: string;
  entityType: string;
  entityId: string | null;
  status: string | null;
  actor: SalesCrmAuditActor;
}

export interface SalesCrmAuditDetail extends SalesCrmAuditSummary {
  before: unknown;
  after: unknown;
  metadata: unknown;
  /** Only for COMPANY audit scope; otherwise null. */
  ipAddress: string | null;
  userAgent: string | null;
}

export interface SalesCrmAuditPage {
  items: SalesCrmAuditSummary[];
  /** Opaque; pass it back unchanged for the next page. */
  nextCursor: string | null;
  /** Counted up to 10,000; `totalCapped` says when there are more. */
  total: number;
  totalCapped: boolean;
}

export interface SalesCrmAuditFilters {
  /** ISO date-times; the range may be at most 366 days. */
  from?: string;
  to?: string;
  actorId?: string;
  action?: string;
  entityType?: string;
  entityId?: string;
  source?: 'all' | SalesCrmAuditSource;
  cursor?: string;
  limit?: number;
}

export interface SalesCrmAuditFilterOptions {
  actors: Array<{ kind: 'apex'; id: string; name: string } | { kind: 'legacy'; label: string }>;
  actions: Array<{ action: string; label: string; source: SalesCrmAuditSource; entityType: string }>;
  entityTypes: Array<{ key: string; label: string }>;
  sources: Array<{ key: 'all' | SalesCrmAuditSource; label: string }>;
}

/** Only the filters that have a value travel; `source=all` is the server default and is left out. */
function clean(filters: SalesCrmAuditFilters): Partial<SalesCrmAuditFilters> {
  return Object.fromEntries(
    Object.entries(filters).filter(([key, value]) => value !== undefined && value !== null && !(typeof value === 'string' && value.trim() === '') && !(key === 'source' && value === 'all')),
  ) as Partial<SalesCrmAuditFilters>;
}

const base = '/sales-crm/audit';

export const salesCrmAuditApi = {
  list: (filters: SalesCrmAuditFilters = {}, signal?: AbortSignal) => r<SalesCrmAuditPage>(api.get(base, { params: clean(filters), signal })),
  filterOptions: (signal?: AbortSignal) => r<SalesCrmAuditFilterOptions>(api.get(`${base}/filter-options`, { signal })),
  /** A record outside the caller's scope answers 404 SALES_CRM_AUDIT_NOT_FOUND, the same as a missing one. */
  detail: (recordId: string, signal?: AbortSignal) => r<SalesCrmAuditDetail>(api.get(`${base}/records/${encodeURIComponent(recordId)}`, { signal })),
};

export const SALES_CRM_AUDIT_ERRORS = {
  NOT_FOUND: 'SALES_CRM_AUDIT_NOT_FOUND',
  QUERY_INVALID: 'SALES_CRM_AUDIT_QUERY_INVALID',
} as const;

/** Values the server substitutes, so the UI can say why a value is missing. */
export const SALES_CRM_AUDIT_HIDDEN = '[HIDDEN]';
export const SALES_CRM_AUDIT_REDACTED = '[REDACTED]';
