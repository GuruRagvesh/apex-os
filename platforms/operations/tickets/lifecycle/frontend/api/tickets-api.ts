// Operations Tickets Lifecycle — ticket HTTP API.
//
// Moved verbatim from frontend/lib/api.ts. Every method name, argument,
// default, endpoint, verb, query parameter, payload, unwrap and return value
// is unchanged: this is a transport relocation, not a refactor.
//
// Published only as '@apex/operations-tickets-lifecycle/api', never through the
// component root barrel. The barrel is presentation-only (ticket visibility and
// vocabulary); re-exporting this module from it would drag the authenticated
// client — and therefore axios — into every consumer that wants only a label or
// a status helper. That is the regression recorded for the Sales CRM API.
//
// TRANSPORT EXCEPTIONS CARRIED OVER, NOT INTRODUCED
// -------------------------------------------------
// Three methods bypass the JSON axios instance because they return binary
// bodies: fetchAttachmentBlob, exportCsv and downloadImportTemplate. They use
// raw fetch() and read apex_token from localStorage to build the Authorization
// header themselves. exportCsv additionally recomputes its own base URL from
// process.env.NEXT_PUBLIC_API_URL rather than using API_URL.
//
// (Phase 6A: exportCsv now refuses a non-2xx response and omits unset filters;
// its transport is otherwise unchanged.)
//
// All of that predates this move and is preserved byte-for-byte. It is NOT the
// pattern to copy: new API code rides the shared client and touches neither
// localStorage nor the base URL. Retiring these exceptions is a behaviour
// change and belongs to its own phase.

import { api, unwrap as r, API_BASE_URL as API_URL } from '@apex/shared-auth';

export const ticketsApi = {
  getAll: (params?: any) => r(api.get('/tickets', { params })),
  getOne: (id: string) => r(api.get(`/tickets/${id}`)),
  create: (data: any) => r(api.post('/tickets', data)),
  update: (id: string, data: any) => r(api.put(`/tickets/${id}`, data)),
  /** The projects the caller may move tickets into. */
  getMoveProjects: () => r(api.get('/tickets/move-projects')),
  /** Moves several tickets into one project; answers what moved and what did not, with the reason. */
  moveToProject: (ticketIds: string[], projectId: string) => r(api.post('/tickets/move-to-project', { ticketIds, projectId })),
  /** Every ticket the same filters list, on all pages: ids and projects only. */
  getSelectIds: (params?: any) => r(api.get('/tickets/select-ids', { params })),
  /** Which of these tickets can move to a status, whose they are, and why the others cannot. Changes nothing. */
  checkStatusMove: (ticketIds: string[], status: string) => r(api.post('/tickets/move-to-status/check', { ticketIds, status })),
  moveToStatus: (ticketIds: string[], status: string, note?: string) => r(api.post('/tickets/move-to-status', { ticketIds, status, note })),
  updateStatus: (id: string, status: string) => r(api.patch(`/tickets/${id}/status`, { status })),
  assign: (id: string, assignedToId: string) => r(api.patch(`/tickets/${id}/assign`, { assignedToId })),
  approve: (id: string, ratings?: any) => r(api.patch(`/tickets/${id}/approve`, ratings)),
  // Reviewer active-work clock (separate from the review SLA clock).
  startReview: (id: string) => r(api.post(`/tickets/${id}/review/start`, {})),
  pauseReview: (id: string) => r(api.post(`/tickets/${id}/review/pause`, {})),
  // The caller's own running clock (employee work or review) and its ticket.
  getActiveTimer: () => r(api.get('/tickets/active-timer')),
  // Submit for review with optional proof of completion, in one request.
  // No file is the plain submission ("Skip for now").
  submitForReview: (id: string, file?: File | null) => {
    const form = new FormData();
    if (file) form.append('file', file);
    return r(api.post(`/tickets/${id}/submit-review`, form, { headers: { 'Content-Type': 'multipart/form-data' } }));
  },
  // The assignee pulls their own submission back from review (not rework).
  withdraw: (id: string, reason?: string) => r(api.post(`/tickets/${id}/withdraw`, { reason: reason ?? undefined })),
  reject: (id: string, comment: string, reworkEstimatedMinutes?: number | null) =>
    r(api.patch(`/tickets/${id}/reject`, { comment, reworkEstimatedMinutes: reworkEstimatedMinutes ?? null })),
  getPendingApprovals: () => r(api.get('/tickets/pending-approvals')),
  approveTicketCreation: (id: string) => r(api.post(`/tickets/${id}/approval`, { action: 'APPROVE' })),
  rejectTicketCreation: (id: string, reason: string) => r(api.post(`/tickets/${id}/approval`, { action: 'REJECT', reason })),
  getHistory: (id: string) => r(api.get(`/tickets/${id}/history`)),
  // The backend records the authenticated user as the uploader; `purpose`
  // only says what the file is for (and is re-checked there).
  uploadAttachment: (id: string, file: File, isPoc = false, purpose?: string) => {
    const form = new FormData();
    form.append('file', file);
    if (isPoc) form.append('isPoc', 'true');
    if (purpose) form.append('purpose', purpose);
    return r(api.post(`/tickets/${id}/attachments`, form, { headers: { 'Content-Type': 'multipart/form-data' } }));
  },
  fetchAttachmentBlob: async (ticketId: string, attachmentId: string, mode: 'inline' | 'download' = 'inline') => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('apex_token') : '';
    const res = await fetch(
      `${API_URL}/tickets/${ticketId}/attachments/${attachmentId}/download?mode=${mode}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    );
    if (!res.ok) {
      const message = res.status === 403
        ? 'You do not have permission to view this attachment.'
        : 'Attachment could not be loaded.';
      throw new Error(message);
    }
    return res.blob();
  },
  deleteAttachment: (ticketId: string, attachmentId: string) => r(api.delete(`/tickets/${ticketId}/attachments/${attachmentId}`)),
  exportCsv: async (params?: any) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('apex_token') : '';
    // Only the filters that are set (an empty value means "no filter").
    const set = Object.entries(params ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '');
    const query = set.length ? '?' + new URLSearchParams(set.map(([k, v]) => [k, String(v)])).toString() : '';
    const baseUrl = process.env.NEXT_PUBLIC_API_URL
      ? `${process.env.NEXT_PUBLIC_API_URL.replace(/\/api\/?$/, '')}/api`
      : 'http://localhost:3001/api';
    const res = await fetch(
      `${baseUrl}/tickets/export${query}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    // Never save an error response as tickets.csv.
    if (!res.ok) {
      throw new Error(res.status === 401 || res.status === 403
        ? 'You do not have permission to export these tickets.'
        : 'Export failed. Please try again.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tickets-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  },
  remove: (id: string) => r(api.delete(`/tickets/${id}`)),
  getStats: () => r(api.get('/tickets/stats')),
  getSlaRisk: () => r(api.get('/tickets/sla-risk')),
  // Cross-department recipients for QUERY/HELP routing — separate from the TASK
  // creation-assignee directory below.
  // _ts busts the cache: Express auto-generates an ETag for this JSON response, and
  // when the browser revalidates with a matching If-None-Match it gets back a bare
  // 304 with no body. Axios's default validateStatus only accepts 2xx, so a 304
  // is routed to the error interceptor instead of the success path — the caller's
  // .catch() then silently resolves to an empty list, which is exactly what left
  // the Target Department / Ask-Route-To dropdowns empty in production.
  getRoutingOptions: (type: 'QUERY' | 'HELP', targetDepartmentId: string) =>
    r(api.get('/tickets/routing-options', { params: { type, targetDepartmentId, _ts: Date.now() } })),
  // Selectable TARGET departments for QUERY/HELP — unscoped (every department in
  // the company), unlike departmentsApi.getAll() which is limited to the caller's
  // own/managed department(s) for every non-admin role. Same 304 cache-bust as
  // getRoutingOptions above — see that comment for why _ts is required here.
  getRoutingDepartments: (type: 'QUERY' | 'HELP') =>
    r(api.get('/tickets/routing-departments', { params: { type, _ts: Date.now() } })),
  getCreationAssignees: () =>
    r(api.get('/tickets/creation-assignees', { params: { _ts: Date.now() } })),
  /** Everyone the ticket page's Change assignee may offer: active people in the caller's scope, no page limit. */
  getAssignablePeople: () =>
    r(api.get('/tickets/assignable-people', { params: { _ts: Date.now() } })),
  getKanban: (params?: any) => r(api.get('/tickets/kanban', { params })),
  blockTicket: (id: string, reason: string) => r(api.post(`/tickets/${id}/block`, { reason })),
  unblockTicket: (id: string) => r(api.post(`/tickets/${id}/unblock`)),
  unassignPrimary: (id: string) => r(api.post(`/tickets/${id}/unassign`)),
  removeAssignee: (id: string, userId: string) => r(api.delete(`/tickets/${id}/assignees/${userId}`)),
  // Bulk create — all-or-nothing. On validation failure the rejected error carries
  // { message, errors: [{ row, error }] } so the caller can show row-level messages.
  createBulk: (tickets: any[]) => r(api.post('/tickets/bulk', { tickets })),
  // Upload an Excel, CSV or JSON file and get a per-row preview back (creates nothing).
  previewImport: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return r(api.post('/tickets/import-preview', form, { headers: { 'Content-Type': 'multipart/form-data' } }));
  },
  // The AI prompt for each import format (Excel, CSV, JSON).
  importPrompts: () => r<Record<'xlsx' | 'csv' | 'json', string>>(api.get('/tickets/import-prompts')),
  // The import template in one format, through the shared client.
  downloadTemplate: async (format: 'xlsx' | 'csv' | 'json') => {
    const blob = await r<Blob>(api.get(`/tickets/import-template.${format}`, { responseType: 'blob' }));
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = `apex-ticket-import-template.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      URL.revokeObjectURL(url);
    }
  },
  // Download the .xlsx import template (binary; bypasses the JSON axios instance).
  downloadImportTemplate: async () => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('apex_token') : '';
    const res = await fetch(`${API_URL}/tickets/import-template`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error('Could not download the import template.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'apex-ticket-import-template.xlsx';
    a.click();
    URL.revokeObjectURL(url);
  },
};

/** What an assignee can ask the team lead: hand over, cancel, or move a late date. */
export type TicketRequestKind = 'REASSIGN' | 'CANCEL' | 'DUE_DATE';
export interface TicketRequestToDecide {
  id: string; kind: TicketRequestKind; reason: string; createdAt: string;
  /** yyyy-MM-dd, for DUE_DATE. */
  proposedDay: string | null;
  requestedBy: { id: string; name: string };
  ticket: { id: string; ticketId: string; title: string; priority: string; dueDay: string | null };
}
export type MyWorkBox = 'DO_NOW' | 'PLAN' | 'HAND_OVER' | 'DROP' | 'WAITING';
export interface MyWorkDue {
  state: 'NOT_APPLICABLE' | 'NO_DUE_DATE' | 'ON_TIME' | 'LATE' | 'STALE';
  blocked: boolean;
  /** yyyy-MM-dd in company time. */
  dueDay: string | null;
}
export interface MyWorkTicket {
  id: string; ticketId: string; title: string; status: string; priority: string; reworkCount: number;
  project: { id: string; projectId: string; name: string } | null;
  due: MyWorkDue;
  canDrop: boolean;
  /** What the caller has asked for and is still waiting on. */
  requests: Array<{ id: string; kind: TicketRequestKind }>;
}
export interface MyWork {
  today: string;
  boxes: Record<MyWorkBox, MyWorkTicket[]>;
  counts: { late: number; stale: number; noDueDate: number; dueThisWeek: number };
}
export interface CompanyStale {
  count: number;
  limitDays: number;
  tickets: Array<Omit<MyWorkTicket, 'status' | 'reworkCount' | 'canDrop' | 'requests'> & { waitingDays: number; assignee: { id: string; name: string } | null }>;
}

/** My work: the caller's own open tickets in four boxes, and the admins' one company figure. */
export const myWorkApi = {
  mine: () => r<MyWork>(api.get('/my-work')),
  companyStale: () => r<CompanyStale>(api.get('/my-work/company-stale')),
  planDate: (id: string, dueDate: string) => r(api.patch(`/tickets/${id}/plan-date`, { dueDate })),
  drop: (id: string, reason: string) => r(api.post(`/tickets/${id}/drop`, { reason })),
  ask: (id: string, body: { kind: TicketRequestKind; reason: string; dueDate?: string }) => r(api.post(`/tickets/${id}/requests`, body)),
  withdraw: (requestId: string) => r(api.post(`/ticket-requests/${requestId}/withdraw`)),
  toDecide: () => r<{ requests: TicketRequestToDecide[] }>(api.get('/ticket-requests')),
  decide: (requestId: string, body: { approve: boolean; note?: string; assigneeId?: string }) => r(api.post(`/ticket-requests/${requestId}/decide`, body)),
};

/** A person's own to-do, in the My work box its date and their own mark give it. */
export interface MyTodo {
  id: string; title: string; notes: string | null; important: boolean;
  box: Exclude<MyWorkBox, 'WAITING'>;
  due: MyWorkDue;
}
export interface TodoInput { title: string; notes: string | null; dueDate: string | null; important: boolean }

/** Personal to-dos. Only their owner can read or change them. */
export const todosApi = {
  mine: () => r<{ todos: MyTodo[] }>(api.get('/todos')),
  create: (body: TodoInput) => r<{ id: string }>(api.post('/todos', body)),
  update: (id: string, body: Partial<TodoInput> & { status?: 'OPEN' | 'DONE' | 'CANCELLED' }) => r<{ id: string }>(api.patch(`/todos/${id}`, body)),
  toTicket: (id: string) => r<{ id: string; ticketId: string }>(api.post(`/todos/${id}/to-ticket`)),
};

/** Personal reusable Create Ticket presets. Ownership always comes from JWT. */
export const ticketTemplatesApi = {
  list: () => r(api.get('/ticket-templates')),
  get: (id: string) => r(api.get(`/ticket-templates/${id}`)),
  create: (data: any) => r(api.post('/ticket-templates', data)),
  update: (id: string, data: any) => r(api.patch(`/ticket-templates/${id}`, data)),
  remove: (id: string) => r(api.delete(`/ticket-templates/${id}`)),
  duplicate: (id: string) => r(api.post(`/ticket-templates/${id}/duplicate`, {})),
  setVisibility: (id: string, isVisible: boolean) =>
    r(api.patch(`/ticket-templates/${id}/visibility`, { isVisible })),
  setPin: (id: string, isPinned: boolean) =>
    r(api.patch(`/ticket-templates/${id}/pin`, { isPinned })),
  reorder: (ids: string[]) => r(api.patch('/ticket-templates/reorder', { ids })),
  updatePreference: (visibleCount: number) =>
    r(api.patch('/ticket-templates/preference', { visibleCount })),
};
