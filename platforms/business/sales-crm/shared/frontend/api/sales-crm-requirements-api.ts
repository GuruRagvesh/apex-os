// Sales CRM — Requirements and Sourcing HTTP API (WP-12).
//
// Every endpoint is a committed Apex route (`/api/sales-crm/requirements/...`), ridden on the application's single
// authenticated client. Saving an edit always sends `expectedUpdatedAt`; approving a trainer sends the approval the
// reviewer saw. There is no delete-requirement call, and no upload or download call (files are a later slice): documents
// are registered as links.

import { api, unwrap as r } from '@apex/shared-auth';
import type { CrmPage } from '../../shared/types/clients-trainers';
import type {
  CreateRequirementInput,
  RequirementActivity,
  UploadRequirementDocumentInput,
  RequirementDetail,
  RequirementDocument,
  RequirementListOptions,
  RequirementMatch,
  RequirementNote,
  RequirementQueuePage,
  RequirementRecord,
  RequirementTrainerMapping,
  ReviewTrainerInput,
  SourcingOwnerOption,
  UpdateRequirementInput,
} from '../../shared/types/requirements';

/** Only the filters that have a value travel; blank or whitespace-only text never becomes `?search=`. */
function clean<T extends object>(params: T): Partial<T> {
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && !(typeof value === 'string' && value.trim() === ''))) as Partial<T>;
}

const base = '/sales-crm/requirements';

export const salesCrmRequirementsApi = {
  /** GET /requirements/sourcing (sourcing.work): the queue, by view; `legacy` shows pre-migration rows. */
  queue: (options: RequirementListOptions = {}, signal?: AbortSignal) => r<RequirementQueuePage>(api.get(`${base}/sourcing`, { params: clean(options), signal })),
  /** GET /requirements/sourcing-owners (requirements.manage): who may be named fulfilment owner, evaluated by the server right now. */
  sourcingOwners: (options: { search?: string; limit?: number } = {}, signal?: AbortSignal) => r<SourcingOwnerOption[]>(api.get(`${base}/sourcing-owners`, { params: clean(options), signal })),
  /** GET /requirements/fulfilled (delivery.work or requirements.manage). */
  listFulfilled: (options: RequirementListOptions = {}, signal?: AbortSignal) => r<CrmPage<RequirementRecord>>(api.get(`${base}/fulfilled`, { params: clean(options), signal })),
  /** GET /requirements/:id: budgets and rates are `null` when hidden; `access` says what the person may do. */
  get: (id: string, signal?: AbortSignal) => r<RequirementDetail>(api.get(`${base}/${id}`, { signal })),
  /** POST /requirements/fulfilled (requirements.manage): direct entry; the client and its contact are required. */
  createDirect: (data: CreateRequirementInput) => r<RequirementDetail>(api.post(`${base}/fulfilled`, data)),
  /** PATCH /requirements/:id: `expectedUpdatedAt` is required; a stale one is 409 SALES_CRM_STALE_RECORD. */
  update: (id: string, data: UpdateRequirementInput) => r<RequirementDetail>(api.patch(`${base}/${id}`, data)),
  /** PATCH /requirements/fulfilled/:id/status (delivery.work). */
  setFulfilledStatus: (id: string, status: string) => r<RequirementDetail>(api.patch(`${base}/fulfilled/${id}/status`, { status })),
  addActivity: (id: string, data: { activityType: string; comment: string; occurredAt?: string }) => r<RequirementActivity>(api.post(`${base}/${id}/activities`, data)),
  addNote: (id: string, data: { body: string; category?: string; visibility?: 'OWNER' | 'ALL_AUTHORIZED_USERS' }) => r<RequirementNote>(api.post(`${base}/${id}/notes`, data)),
  /** GET /requirements/:id/trainer-matches (sourcing.work): the stored top 10. */
  matches: (id: string, signal?: AbortSignal) => r<RequirementMatch[]>(api.get(`${base}/${id}/trainer-matches`, { signal })),
  /** POST /requirements/:id/trainer-matches/recalculate (sourcing.work): replaces the stored top 10; safe to repeat. */
  recalculate: (id: string) => r<RequirementMatch[]>(api.post(`${base}/${id}/trainer-matches/recalculate`, {})),
  selectTrainer: (id: string, data: { trainerId: string; proposedRate?: number }) => r<RequirementTrainerMapping>(api.post(`${base}/${id}/trainers`, data)),
  bulkSelect: (id: string, trainerIds: string[]) => r<{ count: number; skipped: number }>(api.post(`${base}/${id}/trainers/bulk`, { trainerIds })),
  /** PATCH /requirements/:id/trainers/:mappingId: approving also needs `expectedApprovedMappingId` (409 if someone approved meanwhile). */
  review: (id: string, mappingId: string, data: ReviewTrainerInput) => r<RequirementTrainerMapping>(api.patch(`${base}/${id}/trainers/${mappingId}`, data)),
  /** POST /requirements/:id/document-links (sourcing.work): an http(s) link, registered as the next version of its category. */
  /** POST /requirements/:id/transfer (sourcing.work): moves a ready requirement into fulfilment, once. 409 SALES_CRM_TRANSFER_NOT_READY lists `missing`. No screen calls this until activation. */
  transfer: (id: string, transferIdempotencyKey: string) => r<RequirementDetail>(api.post(`${base}/${id}/transfer`, { transferIdempotencyKey })),
  addDocumentLink: (id: string, data: { category: string; fileName: string; url: string }) => r<RequirementDocument>(api.post(`${base}/${id}/document-links`, data)),
  /** GET /requirements/:id/documents: links and stored files with safe metadata (never a storage address). */
  listDocuments: (id: string, signal?: AbortSignal) => r<RequirementDocument[]>(api.get(`${base}/${id}/documents`, { signal })),
  /**
   * POST /requirements/:id/documents (sourcing.work): a multipart upload. The declared size travels with the file and must match the
   * bytes received; the server checks type, size and content before it touches storage. `onProgress` receives 0 to 100.
   */
  uploadDocument: (id: string, input: UploadRequirementDocumentInput, options: { onProgress?: (percent: number) => void; signal?: AbortSignal } = {}) => {
    const body = new FormData();
    body.append('category', input.category);
    body.append('declaredSize', String(input.file.size));
    if (input.uploadRequestId) body.append('uploadRequestId', input.uploadRequestId);
    body.append('file', input.file, input.file.name);
    return r<RequirementDocument>(api.post(`${base}/${id}/documents`, body, {
      headers: { 'Content-Type': 'multipart/form-data' },
      signal: options.signal,
      onUploadProgress: (event: { loaded: number; total?: number }) => { if (options.onProgress && event.total) options.onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100))); },
    }));
  },
  /** GET /requirements/:id/documents/:documentId/content: the stored bytes, after the server rechecks scope and category. */
  downloadDocument: (id: string, documentId: string, signal?: AbortSignal) => r<Blob>(api.get(`${base}/${id}/documents/${documentId}/content`, { responseType: 'blob', signal })),
  /** DELETE /requirements/:id/documents/:documentId/file (sourcing.work): removes a stored file; links use deleteDocument. */
  deleteStoredFile: (id: string, documentId: string) => r<{ id: string; removed: boolean }>(api.delete(`${base}/${id}/documents/${documentId}/file`)),
  deleteDocument: (id: string, documentId: string) => r<{ id: string; removed: boolean }>(api.delete(`${base}/${id}/documents/${documentId}`)),
};
