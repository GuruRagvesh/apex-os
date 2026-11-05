// Sales CRM — ownership-transfer HTTP API (WP-11b).
//
// Committed Apex routes from WP-11a on the application's single authenticated
// client. There is no cancel call (D11-2) and no new direct-change route
// (D11-3): the existing PATCH /sales-crm/leads/:id/owner stays in
// sales-crm-leads-api.ts as `reassignOwner`.

import { api, unwrap as r } from '@apex/shared-auth';
import type { OwnershipTransferRequest } from '../../shared/types';

export interface SalesCrmOwnershipListOptions {
  status?: 'PENDING' | 'APPROVED' | 'REJECTED';
  leadId?: string;
  signal?: AbortSignal;
}

export const salesCrmOwnershipApi = {
  /** POST /sales-crm/leads/:id/ownership-requests (leads.reassign; the lead's current owner only). */
  createRequest: (leadId: string, data: { newOwnerId: string; reason: string }) =>
    r<OwnershipTransferRequest>(api.post(`/sales-crm/leads/${leadId}/ownership-requests`, data)),
  /** GET /sales-crm/ownership-requests: the requests this person may see (server scope). */
  list: ({ status, leadId, signal }: SalesCrmOwnershipListOptions = {}) =>
    r<OwnershipTransferRequest[]>(api.get('/sales-crm/ownership-requests', { params: { ...(status ? { status } : {}), ...(leadId ? { leadId } : {}) }, signal })),
  /** POST /sales-crm/ownership-requests/:id/approve (leads.owner.approve); the comment is optional. */
  approve: (requestId: string, comment?: string) =>
    r<OwnershipTransferRequest>(api.post(`/sales-crm/ownership-requests/${requestId}/approve`, comment ? { comment } : {})),
  /** POST /sales-crm/ownership-requests/:id/reject (leads.owner.approve); the comment is optional. */
  reject: (requestId: string, comment?: string) =>
    r<OwnershipTransferRequest>(api.post(`/sales-crm/ownership-requests/${requestId}/reject`, comment ? { comment } : {})),
};
