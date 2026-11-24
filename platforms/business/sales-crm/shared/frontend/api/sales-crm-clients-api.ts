// Sales CRM — Clients HTTP API (WP-13).
//
// Every endpoint is a committed Apex route (`/api/sales-crm/clients/...`), ridden on the application's single
// authenticated client (see sales-crm-leads-api.ts for the rules this file follows). Saving an edit always sends
// `expectedUpdatedAt`, the version the editor loaded, so a change made by someone else is a 409 instead of being
// overwritten. There is no delete or archive call: archive and restore stay in the Database page.

import { api, unwrap as r } from '@apex/shared-auth';
import type {
  ClientActivity,
  ClientActivityInput,
  ClientContact,
  ClientDetail,
  ClientFollowup,
  ClientFollowupInput,
  ClientListOptions,
  ClientListPage,
  ClientNote,
  ClientNoteInput,
  ClientOption,
  ClientRecord,
  CreateClientInput,
  CrmPage,
  RequirementSummary,
  UpdateClientInput,
} from '../../shared/types/clients-trainers';

const withKey = (key?: string) => (key ? { headers: { 'X-Idempotency-Key': key } } : undefined);

/** Only the filters that have a value travel; blank or whitespace-only text never becomes `?search=`. */
function clean<T extends object>(params: T): Partial<T> {
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && !(typeof value === 'string' && value.trim() === ''))) as Partial<T>;
}

/** The server rejects a picker request for more than this many clients (CLIENT_OPTIONS_MAX): never ask for more. */
export const CLIENT_OPTIONS_MAX_LIMIT = 50;

export const salesCrmClientsApi = {
  /** GET /sales-crm/clients (clients.view): paged, filtered, stat strip included. */
  list: (options: ClientListOptions = {}, signal?: AbortSignal) => r<ClientListPage>(api.get('/sales-crm/clients', { params: clean(options), signal })),
  /** GET /sales-crm/clients/options (clients.view): the light picker list, active clients only. */
  options: (params: { search?: string; limit?: number } = {}, signal?: AbortSignal) => r<ClientOption[]>(api.get('/sales-crm/clients/options', { params: clean({ ...params, ...(params.limit === undefined ? {} : { limit: Math.min(Math.max(Math.trunc(params.limit) || 1, 1), CLIENT_OPTIONS_MAX_LIMIT) }) }), signal })),
  /** GET /sales-crm/clients/:id (clients.view). `paymentTerms` and `logisticsValue` are `null` when hidden from this person. */
  get: (id: string, signal?: AbortSignal) => r<ClientDetail>(api.get(`/sales-crm/clients/${id}`, { signal })),
  /** GET /sales-crm/clients/:id/contacts (clients.view). */
  contacts: (id: string, signal?: AbortSignal) => r<ClientContact[]>(api.get(`/sales-crm/clients/${id}/contacts`, { signal })),
  /** GET /sales-crm/clients/:id/requirements (clients.view): only the requirements this person may see. */
  requirements: (id: string, params: { page?: number; pageSize?: number; search?: string } = {}, signal?: AbortSignal) =>
    r<CrmPage<RequirementSummary>>(api.get(`/sales-crm/clients/${id}/requirements`, { params: clean(params), signal })),
  /** POST /sales-crm/clients (clients.manage): the creator becomes the owner. */
  create: (data: CreateClientInput) => r<ClientRecord>(api.post('/sales-crm/clients', data)),
  /** PATCH /sales-crm/clients/:id (clients.manage): `expectedUpdatedAt` is required; a stale one is 409 SALES_CRM_STALE_RECORD. */
  update: (id: string, data: UpdateClientInput) => r<ClientRecord>(api.patch(`/sales-crm/clients/${id}`, data)),
  /** POST /sales-crm/clients/:id/activities (leads.activity.create + clients.view). One key per opened form: a retry is one record. */
  addActivity: (id: string, data: ClientActivityInput, idempotencyKey?: string) => r<ClientActivity>(api.post(`/sales-crm/clients/${id}/activities`, data, withKey(idempotencyKey))),
  /** POST /sales-crm/clients/:id/notes (leads.activity.create + clients.view). */
  addNote: (id: string, data: ClientNoteInput) => r<ClientNote>(api.post(`/sales-crm/clients/${id}/notes`, data)),
  /** POST /sales-crm/clients/:id/followups (followups.manage + clients.view). `dueAt` must be in the future. */
  addFollowup: (id: string, data: ClientFollowupInput, idempotencyKey?: string) => r<ClientFollowup>(api.post(`/sales-crm/clients/${id}/followups`, data, withKey(idempotencyKey))),
  /** POST /sales-crm/clients/:id/followups/:followupId/complete (followups.manage + clients.view); the note is required. */
  completeFollowup: (id: string, followupId: string, completionNote: string) =>
    r<ClientFollowup>(api.post(`/sales-crm/clients/${id}/followups/${followupId}/complete`, { completionNote })),
};
