// Sales CRM — Leads HTTP API.
//
// Every endpoint string and method below is a real Apex route (WP-09, WP-10a,
// WP-11a). It rides the application's single authenticated client from
// shared/auth, so the Bearer-token header, the 401 redirect, the
// SALES_CRM_* forbidden event and the response.data unwrapping are exactly the
// ones every other Apex OS request already uses.
//
// This file must NOT: call axios.create, register an interceptor, read a token
// or localStorage, import a store, or import frontend/lib/api.ts.

import { api, unwrap as r } from '@apex/shared-auth';
import type { LeadRequirementInput } from '../../shared/types/requirements';

export interface SalesCrmLeadPage<T = any> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface SalesCrmLeadListOptions {
  overdueOnly?: boolean;
  signal?: AbortSignal;
  /** Called after each page lands, so the screen can render page 1 while the rest load. */
  onPage?: (rows: any[], loaded: number, total: number) => void;
}

export const LEAD_PAGE_SIZE = 50;

/** The Leads-page KPI cards, computed by the server for the given filters inside the caller's scope. */
export interface SalesCrmLeadSummary {
  totalLeads: number;
  activeLeads: number;
  pendingFollowups: number;
  qualifiedLeads: number;
}

/** The table filters the server applies to the KPI cards (the same names GET /sales-crm/leads understands). */
export interface SalesCrmLeadSummaryFilters {
  search?: string;
  ownerId?: string;
  /** Several owners (the Owner multi-select). */
  ownerIds?: string[];
  leadStage?: string;
  leadStages?: string[];
  leadSource?: string;
  /** Several exact sources (the Source multi-select). */
  leadSources?: string[];
  leadId?: string;
  /** Leads with any activity on these Asia/Kolkata days: "from..to" or one day, several separated by ";". */
  activityDates?: string;
  /** Leads the chosen owners handed over, or were given (no owner chosen: the signed-in person; administrators: everyone). */
  transfer?: 'transferred' | 'received';
  /** One Asia/Kolkata calendar day, YYYY-MM-DD. */
  createdOn?: string;
  overdueOnly?: boolean;
  /** Team Dashboard drill-through (2026-12-07): the caller's operational scope only, a created-day range, and leads with an overdue follow-up (any owner in scope). */
  inScope?: boolean;
  createdFrom?: string;
  createdTo?: string;
  overdueFollowups?: boolean;
  /** Narrows the table only; summary callers deliberately omit it so all four cards remain comparable. */
  kpi?: 'active' | 'pendingFollowups' | 'qualified' | 'noTask';
}

/** Query params for the summary: empty values are left out, a stage group travels comma separated. */
export function leadSummaryParams(filters: SalesCrmLeadSummaryFilters): Record<string, string | boolean> {
  const params: Record<string, string | boolean> = {};
  if (filters.search) params.search = filters.search;
  if (filters.ownerId) params.ownerId = filters.ownerId;
  if (filters.ownerIds?.length) params.ownerIds = filters.ownerIds.join(',');
  if (filters.leadStage) params.leadStage = filters.leadStage;
  else if (filters.leadStages?.length) params.leadStages = filters.leadStages.join(',');
  if (filters.leadSource) params.leadSource = filters.leadSource;
  if (filters.leadSources?.length) params.leadSources = JSON.stringify(filters.leadSources);
  if (filters.leadId) params.leadId = filters.leadId;
  if (filters.activityDates) params.activityDates = filters.activityDates;
  if (filters.transfer) params.transfer = filters.transfer;
  if (filters.createdOn) params.createdOn = filters.createdOn;
  if (filters.overdueOnly) params.overdueOnly = true;
  if (filters.inScope) params.inScope = true;
  if (!filters.createdOn && filters.createdFrom && filters.createdTo) { params.createdFrom = filters.createdFrom; params.createdTo = filters.createdTo; }
  if (filters.overdueFollowups) params.overdueFollowups = true;
  if (filters.kpi) params.kpi = filters.kpi;
  return params;
}

/**
 * Until every client sends page/pageSize the server still answers the legacy
 * bare array. This accepts either shape (D10-10), so a rollout in either
 * order cannot break the screen.
 */
export function normalizeLeadPage<T = any>(response: unknown): SalesCrmLeadPage<T> {
  if (Array.isArray(response)) return { items: response as T[], total: response.length, page: 1, pageSize: response.length || LEAD_PAGE_SIZE };
  const page = response as Partial<SalesCrmLeadPage<T>> | null | undefined;
  return {
    items: Array.isArray(page?.items) ? (page!.items as T[]) : [],
    total: Number.isFinite(page?.total) ? Number(page!.total) : 0,
    page: Number.isFinite(page?.page) ? Number(page!.page) : 1,
    pageSize: Number.isFinite(page?.pageSize) && Number(page!.pageSize) > 0 ? Number(page!.pageSize) : LEAD_PAGE_SIZE,
  };
}

export const salesCrmLeadsApi = {
  // ── list and read ───────────────────────────────────────────────────────
  getPage: (page: number, options: SalesCrmLeadSummaryFilters & Pick<SalesCrmLeadListOptions, 'signal'> & { sortDirection?: 'asc' | 'desc' } = {}) =>
    r(api.get('/sales-crm/leads', {
      params: { page, pageSize: LEAD_PAGE_SIZE, sortBy: 'lastActivityDate', sortDirection: options.sortDirection === 'asc' ? 'asc' : 'desc', ...leadSummaryParams(options) },
      signal: options.signal,
    })).then((response) => normalizeLeadPage(response)),
  /** Every visible lead, fetched page by page, one after another (D10-2). */
  async getAll(options: SalesCrmLeadListOptions = {}): Promise<any[]> {
    const first = await salesCrmLeadsApi.getPage(1, options);
    const pages = Math.max(1, Math.ceil(first.total / (first.pageSize || LEAD_PAGE_SIZE)));
    const rows = [...first.items];
    options.onPage?.(rows, rows.length, first.total);
    for (let page = 2; page <= pages; page += 1) {
      const next = await salesCrmLeadsApi.getPage(page, options);
      rows.push(...next.items);
      options.onPage?.(rows, rows.length, first.total);
    }
    return rows;
  },
  /** GET /sales-crm/leads/summary: the four KPI counts for these filters, same scope and filter rules as the list. */
  getSummary: (filters: SalesCrmLeadSummaryFilters = {}, signal?: AbortSignal) =>
    r<SalesCrmLeadSummary>(api.get('/sales-crm/leads/summary', { params: leadSummaryParams(filters), signal })),
  getOne: (id: string, signal?: AbortSignal) => r(api.get(`/sales-crm/leads/${id}`, { signal })),
  /** Is the value already on a lead? One value at a time: phone (the default), email or LinkedIn URL. */
  checkIdentity: (value: string, signal?: AbortSignal, field: 'phone' | 'email' | 'linkedin' = 'phone') => r<{ duplicate: boolean; matches: Array<{ leadId: string; leadName: string; ownerName: string; stage: string }> }>(api.post('/sales-crm/leads/identity-check', { [field]: value }, { signal })),

  // ── lead record ─────────────────────────────────────────────────────────
  /** The key makes a retried create one lead (the server replays the first result). */
  create: (data: any, idempotencyKey?: string) =>
    r(api.post('/sales-crm/leads', data, idempotencyKey ? { headers: { 'X-Idempotency-Key': idempotencyKey } } : undefined)),
  update: (id: string, data: any) => r(api.patch(`/sales-crm/leads/${id}`, data)),
  /** Archives the lead (administrators). There is no restore. */
  remove: (id: string) => r(api.delete(`/sales-crm/leads/${id}`)),
  /** The read-only Archived Leads list (administrators: leads.view + leads.delete). Paged and searchable. */
  listArchived: (params: { search?: string; page?: number; pageSize?: number } = {}, signal?: AbortSignal) =>
    r(api.get('/sales-crm/leads/archived', { params, signal })).then((response) => normalizeLeadPage(response)),
  reassignOwner: (id: string, ownerId: string, reason?: string) => r(api.patch(`/sales-crm/leads/${id}/owner`, { ownerId, ...(reason ? { reason } : {}) })),
  bulkUpdate: (data: { leadIds: string[]; ownerId?: string; leadStage?: string; reason?: string }) => r(api.patch('/sales-crm/leads/bulk', data)),
  /** People a lead can be handed to right now (id and name only). Needs leads.reassign. */
  getEligibleOwners: () => r<Array<{ id: string; name: string }>>(api.get('/sales-crm/lead-owners')),
  /** The Owner filter's choices: the same eligible people, narrowed to the caller's scope (needs leads.view, not leads.reassign). */
  getOwnerFilterOptions: () => r<Array<{ id: string; name: string }>>(api.get('/sales-crm/lead-owners/filter-options')),

  // ── stage, activities, calls, notes ─────────────────────────────────────
  changeStage: (id: string, data: { stage: string; comment: string; stageDetails?: Record<string, string>; followupDueAt?: string; followupType?: string; followupAction?: string; followupNote?: string; completedFollowupId?: string; stageChangeRequestId: string; expectedStage?: string; requirements?: LeadRequirementInput[] }) =>
    r(api.post(`/sales-crm/leads/${id}/stage-change`, data)),
  addActivity: (id: string, data: any) => r(api.post(`/sales-crm/leads/${id}/activities`, data)),
  updateActivity: (id: string, activityId: string, data: any) => r(api.patch(`/sales-crm/leads/${id}/activities/${activityId}`, data)),
  deleteActivity: (id: string, activityId: string) => r(api.delete(`/sales-crm/leads/${id}/activities/${activityId}`)),
  logCall: (id: string, data: any, idempotencyKey: string) => r(api.post(`/sales-crm/leads/${id}/call-logs`, data, { headers: { 'X-Idempotency-Key': idempotencyKey } })),
  addNote: (id: string, body: string) => r(api.post(`/sales-crm/leads/${id}/notes`, { body })),

  // ── column preferences ──────────────────────────────────────────────────
  getColumns: () => r<{ columns?: any[] }>(api.get('/sales-crm/leads/columns')),
  saveColumns: (columns: any[]) => r(api.put('/sales-crm/leads/columns', { columns })),

  // ── children owned by later packages (routes already exist) ─────────────
  addFollowup: (id: string, data: any) => r(api.post(`/sales-crm/leads/${id}/followups`, data)),
  addRequirement: (id: string, data: any) => r(api.post(`/sales-crm/leads/${id}/requirements`, data)),
  addDeal: (id: string, data: any) => r(api.post(`/sales-crm/leads/${id}/deals`, data)),
};
