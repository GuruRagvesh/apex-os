// Sales CRM — follow-up HTTP API (WP-11b).
//
// Every endpoint is a committed Apex route from WP-09 / WP-11a, ridden on the
// application's single authenticated client (see sales-crm-leads-api.ts for the
// rules this file follows). There is no Cancelled status: deletion is the only
// way to remove a follow-up (D11-8). Client follow-ups belong to WP-13.

import { api, unwrap as r } from '@apex/shared-auth';

export interface SalesCrmFollowupCreateInput {
  type?: string;
  nextAction?: string;
  note?: string;
  /** A zoned instant, or the legacy followupDate + followupTime pair (read as Asia/Kolkata time). */
  dueAt?: string;
  followupDate?: string;
  followupTime?: string;
  /** One value per opened form: a retried save is one follow-up. */
  creationRequestId?: string;
}

export interface SalesCrmFollowupUpdateInput {
  status?: 'Pending' | 'Completed';
  dueAt?: string;
  nextAction?: string;
  note?: string;
}

export const salesCrmFollowupsApi = {
  /** GET /sales-crm/leads/:id/followups: oldest due first; 404 when the lead is hidden. */
  list: (leadId: string, signal?: AbortSignal) => r<any[]>(api.get(`/sales-crm/leads/${leadId}/followups`, { signal })),
  /** POST /sales-crm/leads/:id/followups (followups.manage; owner or admin). */
  create: (leadId: string, data: SalesCrmFollowupCreateInput) => r(api.post(`/sales-crm/leads/${leadId}/followups`, data)),
  /** PATCH /sales-crm/leads/:id/followups/:followupId (leads.sensitive.edit; admin only). */
  update: (leadId: string, followupId: string, data: SalesCrmFollowupUpdateInput) => r(api.patch(`/sales-crm/leads/${leadId}/followups/${followupId}`, data)),
  /** DELETE /sales-crm/leads/:id/followups/:followupId (leads.sensitive.edit; admin only). */
  remove: (leadId: string, followupId: string) => r(api.delete(`/sales-crm/leads/${leadId}/followups/${followupId}`)),
  /**
   * POST /sales-crm/leads/:id/followups/:followupId/complete (followups.manage); the note is required. `occurredAt` (zoned ISO,
   * now or later, never earlier) dates the "Follow-up Done" activity; omitted, the server uses its own clock.
   */
  complete: (leadId: string, followupId: string, completionNote: string, occurredAt?: string) =>
    r(api.post(`/sales-crm/leads/${leadId}/followups/${followupId}/complete`, occurredAt ? { completionNote, occurredAt } : { completionNote })),
  /** PATCH /sales-crm/followups/:id: the same edit when only the follow-up's id is known. */
  updateById: (followupId: string, data: SalesCrmFollowupUpdateInput) => r(api.patch(`/sales-crm/followups/${followupId}`, data)),
  uploadVoiceNote: (leadId: string, followupId: string, file: File, durationSeconds: number) => {
    const body = new FormData();
    body.append('file', file);
    body.append('durationSeconds', String(Math.ceil(durationSeconds)));
    return r(api.post(`/sales-crm/leads/${leadId}/followups/${followupId}/voice-note`, body, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 }));
  },
  downloadVoiceNote: (leadId: string, followupId: string) => r<Blob>(api.get(`/sales-crm/leads/${leadId}/followups/${followupId}/voice-note`, { responseType: 'blob' })),
  removeVoiceNote: (leadId: string, followupId: string) => r(api.delete(`/sales-crm/leads/${leadId}/followups/${followupId}/voice-note`)),
};
