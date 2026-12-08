// Workforce Leave Applications — leave HTTP API.
//
// Moved verbatim from frontend/lib/api.ts. Every method name, argument,
// endpoint, verb, payload, query param, unwrap and return value is unchanged:
// this is a transport relocation, not a refactor.
//
// WHY THIS COMPONENT OWNS IT
// --------------------------
// LeaveScreen, which lives in this component, is the heaviest consumer by a
// wide margin: it calls 7 of the 9 methods, including every mutation --
// create, approve, reject -- plus getAll, getBalance, getDuration and
// getStats. The remaining consumers read one thing each: CalendarScreen calls
// getAll, the two user screens call getBalance, and the HRMS workspace calls
// getStats and getAll. Leave administration is the authority here; everything
// else is a cross-component read through a public boundary.
//
// Published as '@apex/workforce-leave/api', never through the component root
// barrel: that barrel exports the screen and its approver component, and
// routing an HTTP module through it would drag the authenticated client into
// every consumer that only wants presentation.
//
// cancel() backs "Cancel request" on the employee's own Pending request (Leave
// page redesign, 3 Dec). reject() now carries the approver's optional reason.

import { api, unwrap as r } from '@apex/shared-auth';

export const leaveApi = {
  getAll: (params?: any) => r(api.get('/leave', { params })),
  getOne: (id: string) => r(api.get(`/leave/${id}`)),
  create: (data: any) => r(api.post('/leave', data)),
  approve: (id: string) => r(api.patch(`/leave/${id}/approve`)),
  // The reason is optional; with none the body is empty, exactly as before.
  reject: (id: string, reason?: string) => r(api.patch(`/leave/${id}/reject`, reason?.trim() ? { reason: reason.trim() } : undefined)),
  cancel: (id: string) => r(api.patch(`/leave/${id}/cancel`)),
  getStats: () => r(api.get('/leave/stats')),
  getBalance: (userId?: string, type?: string) => r(api.get(userId ? `/leave/balance/${userId}` : '/leave/balance', { params: type ? { type } : undefined })),
  getDuration: (startDate: string, endDate: string, isHalfDay: boolean) =>
    r(api.get('/leave/duration', { params: { startDate, endDate, isHalfDay } })),
  submitEvidence: (id: string, file: File, note?: string) => {
    const body = new FormData();
    body.append('file', file);
    if (note?.trim()) body.append('note', note.trim());
    return r(api.post(`/leave/${id}/evidence`, body, { headers: { 'Content-Type': 'multipart/form-data' } }));
  },
  listEvidence: (id: string) => r(api.get(`/leave/${id}/evidence`)),
};

export interface CompOffCredit {
  id: string;
  earnedFromBusinessDate: string;
  earnedAt: string;
  expiresAt: string;
  status: string;
  reason?: string | null;
}

/**
 * Comp off credits.
 *
 * A COMP_OFF leave request is funded by these and nothing else -- there is no
 * fallback into the Casual or Emergency pools -- so the employee has to be able
 * to see how many unexpired credits they actually hold before requesting one.
 *
 * Grant is HR/Admin only, enforced by the server.
 */
export const compOffApi = {
  mine: () => r(api.get('/leave/comp-off/me')),
  forEmployee: (employeeId: string) => r(api.get(`/leave/comp-off/employee/${employeeId}`)),
  grant: (data: {
    employeeId: string;
    earnedFromBusinessDate: string;
    reason: string;
    earnedFromWorkSessionId?: string | null;
  }) => r(api.post('/leave/comp-off/grant', data)),
};
