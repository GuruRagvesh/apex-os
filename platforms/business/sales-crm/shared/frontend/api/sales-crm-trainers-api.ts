// Sales CRM — Trainers HTTP API (WP-13).
//
// Every endpoint is a committed Apex route (`/api/sales-crm/trainers/...`), ridden on the application's single
// authenticated client. `dailyRate` is `null` whenever the server hid it from this person. Saving an edit always
// sends `expectedUpdatedAt`. Documents are external links only: there is no upload call. There is no delete or
// archive call: archive and restore stay in the Database page.

import { api, unwrap as r } from '@apex/shared-auth';
import type {
  CreateTrainerInput,
  CrmPage,
  TrainerActivity,
  TrainerActivityInput,
  TrainerDetail,
  TrainerDocument,
  TrainerDocumentLinkInput,
  TrainerFeedback,
  TrainerFeedbackInput,
  TrainerListOptions,
  TrainerListPage,
  TrainerOption,
  TrainerRecord,
  TrainerRequirementSummary,
  TrainerAvailabilityValue,
  UpdateTrainerInput,
} from '../../shared/types/clients-trainers';

const withKey = (key?: string) => (key ? { headers: { 'X-Idempotency-Key': key } } : undefined);

/** Only the filters that have a value travel; blank or whitespace-only text never becomes `?search=`. */
function clean<T extends object>(params: T): Partial<T> {
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && !(typeof value === 'string' && value.trim() === ''))) as Partial<T>;
}

export const salesCrmTrainersApi = {
  /** GET /sales-crm/trainers (trainers.view): paged, filtered, stat strip included. */
  list: (options: TrainerListOptions = {}, signal?: AbortSignal) => r<TrainerListPage>(api.get('/sales-crm/trainers', { params: clean(options), signal })),
  /** GET /sales-crm/trainers/options (trainers.view): the light picker list; never a rate. */
  options: (params: { search?: string; technology?: string; availability?: TrainerAvailabilityValue; limit?: number } = {}, signal?: AbortSignal) =>
    r<TrainerOption[]>(api.get('/sales-crm/trainers/options', { params: clean(params), signal })),
  /** GET /sales-crm/trainers/:id (trainers.view). `dailyRate` is `null` when hidden; restricted document categories are omitted. */
  get: (id: string, signal?: AbortSignal) => r<TrainerDetail>(api.get(`/sales-crm/trainers/${id}`, { signal })),
  /** GET /sales-crm/trainers/:id/requirements (trainers.view): only the requirements this person may see. */
  requirements: (id: string, params: { page?: number; pageSize?: number; search?: string } = {}, signal?: AbortSignal) =>
    r<CrmPage<TrainerRequirementSummary>>(api.get(`/sales-crm/trainers/${id}/requirements`, { params: clean(params), signal })),
  /** POST /sales-crm/trainers (trainers.manage): the creator becomes the owner. */
  create: (data: CreateTrainerInput) => r<TrainerRecord>(api.post('/sales-crm/trainers', data)),
  /** PATCH /sales-crm/trainers/:id (trainers.manage): `expectedUpdatedAt` is required; a stale one is 409 SALES_CRM_STALE_RECORD. */
  update: (id: string, data: UpdateTrainerInput) => r<TrainerRecord>(api.patch(`/sales-crm/trainers/${id}`, data)),
  /** POST /sales-crm/trainers/:id/activities (leads.activity.create + trainers.view). One key per opened form: a retry is one record. */
  addActivity: (id: string, data: TrainerActivityInput, idempotencyKey?: string) => r<TrainerActivity>(api.post(`/sales-crm/trainers/${id}/activities`, data, withKey(idempotencyKey))),
  /** POST /sales-crm/trainers/:id/feedback (requirements.manage + trainers.view); a linked requirement must be visible to the caller. */
  addFeedback: (id: string, data: TrainerFeedbackInput) => r<TrainerFeedback>(api.post(`/sales-crm/trainers/${id}/feedback`, data)),
  /** POST /sales-crm/trainers/:id/document-links (trainers.manage): an external http(s) link, registered as the next version of its category. */
  addDocumentLink: (id: string, data: TrainerDocumentLinkInput) => r<TrainerDocument>(api.post(`/sales-crm/trainers/${id}/document-links`, data)),
};
