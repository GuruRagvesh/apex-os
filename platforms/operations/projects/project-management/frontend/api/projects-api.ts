// Operations Projects — project HTTP API.
//
// Moved verbatim from frontend/lib/api.ts. Every method name, argument,
// endpoint, verb, payload, unwrap and return value is unchanged: this is a
// transport relocation, not a refactor.
//
// Published as '@apex/operations-projects/api', never through the component
// root barrel — that barrel exports screens, and routing an HTTP module
// through it would drag the authenticated client into every consumer that
// only wants a screen.
//
// Four consumers sit outside this component: ticket creation, the command
// palette, core/users administration and core/users profiles. Cross-component
// consumption through a public boundary is exactly what that boundary is for;
// it does not make project data generic.

import { api, unwrap as r } from '@apex/shared-auth';

interface Person { id: string; name: string }
export interface ProjectSpace {
  client: { id: string | null; name: string } | null;
  /** Null for everyone who may not see the deal, whether or not there is one. `paymentStatus` is absent when hidden, null when nobody recorded one. */
  deal: { id: string; leadId: string; stage: string; wonAt: string | null; paymentStatus?: string | null; value: number | null } | null;
  canEdit: boolean;
  canLink: boolean;
  numbers: Record<'dueThisWeek' | 'late' | 'stale' | 'noDueDate' | 'sentBack' | 'waitingForDecision' | 'accepted', number>;
}
export interface LinkOptions {
  clients: Array<{ id: string; name: string }>;
  deals: Array<{ id: string; company: string; requirement: string | null; wonAt: string | null }>;
}
export interface TimelineItem { id: string; kind: 'EVENT' | 'NOTE' | 'FILE' | 'SALES' | 'PROJECT'; at: string; actor: string | null; text?: string; event?: any }
export interface TimelinePage { items: TimelineItem[]; next: string | null }
export interface ProjectNote {
  id: string; kind: 'NOTE' | 'DECISION'; body: string; pinned: boolean; createdAt: string; updatedAt: string; author: Person;
  canEdit: boolean; canPin: boolean; canDelete: boolean;
}
export interface ProjectFile {
  id: string; source: 'PROJECT' | 'TICKET'; filename: string; size: number | null; createdAt: string; uploadedBy: Person | null;
  ticket: { id: string; ticketId: string; title: string } | null; canDelete: boolean;
}
export interface ProjectStage { id: string; name: string; _count: { tickets: number } }

export const projectsApi = {
  getAll: (params?: any) => r(api.get('/projects', { params })),
  getOne: (id: string) => r(api.get(`/projects/${id}`)),
  create: (data: any) => r(api.post('/projects', data)),
  update: (id: string, data: any) => r(api.put(`/projects/${id}`, data)),
  addMember: (id: string, userId: string, role?: string) => r(api.post(`/projects/${id}/members`, { userId, role })),
  removeMember: (id: string, userId: string) => r(api.delete(`/projects/${id}/members/${userId}`)),
  // Phase 6E: endpoints the API already had but no screen called.
  updateMemberRole: (id: string, userId: string, role: string) => r(api.patch(`/projects/${id}/members/${userId}`, { role })),
  getActivity: (id: string, limit = 50) => r(api.get(`/projects/${id}/activity`, { params: { limit } })),
  archive: (id: string) => r(api.patch(`/projects/${id}/archive`)),
  restore: (id: string) => r(api.patch(`/projects/${id}/restore`)),
  remove: (id: string) => r(api.delete(`/projects/${id}`)),
  // One project's own page (the project space).
  getSpace: (id: string) => r<ProjectSpace>(api.get(`/projects/${id}/space`)),
  linkOptions: (id: string, search: string) => r<LinkOptions>(api.get(`/projects/${id}/link-options`, { params: { search } })),
  setLinks: (id: string, data: { clientId: string | null; dealId: string | null }) => r(api.put(`/projects/${id}/links`, data)),
  timeline: (id: string, before?: string) => r<TimelinePage>(api.get(`/projects/${id}/timeline`, { params: { before } })),
  notes: (id: string) => r<ProjectNote[]>(api.get(`/projects/${id}/notes`)),
  addNote: (id: string, data: { body: string; kind: ProjectNote['kind'] }) => r<ProjectNote>(api.post(`/projects/${id}/notes`, data)),
  updateNote: (id: string, noteId: string, data: { body?: string; pinned?: boolean }) => r<ProjectNote>(api.patch(`/projects/${id}/notes/${noteId}`, data)),
  deleteNote: (id: string, noteId: string) => r(api.delete(`/projects/${id}/notes/${noteId}`)),
  files: (id: string) => r<{ files: ProjectFile[]; hidden: number }>(api.get(`/projects/${id}/files`)),
  addFile: (id: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return r(api.post(`/projects/${id}/files`, form, { headers: { 'Content-Type': 'multipart/form-data' } }));
  },
  downloadFile: (id: string, fileId: string) => r<Blob>(api.get(`/projects/${id}/files/${fileId}/download`, { responseType: 'blob' })),
  deleteFile: (id: string, fileId: string) => r(api.delete(`/projects/${id}/files/${fileId}`)),
  stages: (id: string) => r<ProjectStage[]>(api.get(`/projects/${id}/stages`)),
  addStage: (id: string, name: string) => r(api.post(`/projects/${id}/stages`, { name })),
  renameStage: (id: string, stageId: string, name: string) => r(api.patch(`/projects/${id}/stages/${stageId}`, { name })),
  deleteStage: (id: string, stageId: string) => r(api.delete(`/projects/${id}/stages/${stageId}`)),
  setTicketStage: (id: string, ticketId: string, stageId: string | null) => r(api.patch(`/projects/${id}/tickets/${ticketId}/stage`, { stageId })),
  getStats: () => r(api.get('/projects/stats')),
};
