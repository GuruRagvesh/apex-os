// Core Users Administration — user HTTP API.
//
// Moved verbatim from frontend/lib/api.ts. Every method name, argument,
// endpoint, verb, payload, unwrap and return value is unchanged: this is a
// transport relocation, not a refactor.
//
// WHY ADMINISTRATION OWNS IT
// --------------------------
// All three core/users components agree in their own docs that administration
// owns /users, /users/[id] and "the user directory"; profiles explicitly
// disclaims it and change-requests is scoped to the approvals queue. 13 of
// these 25 methods are administration operations, including every destructive
// one — permanentDelete, archiveAfterBackup, deactivate, resetPassword and
// adminCorrectEmail.
//
// getDirectory (GET /users/directory) joined on 2026-08-17, using the exact
// transport line teamApi had been issuing. teamApi.getDirectory() still
// exists in frontend/lib/api.ts but now delegates here, so the endpoint has
// exactly one implementation.
//
// Published as '@apex/core-users/api', never through the component root
// barrel: that barrel exports screens, and routing an HTTP module through it
// would drag the authenticated client into every consumer that wants a screen.
//
// TRANSPORT EXCEPTIONS CARRIED OVER, NOT INTRODUCED
// -------------------------------------------------
// downloadBackup, uploadPhoto and uploadDocument bypass the JSON axios
// instance for binary/multipart bodies, reading apex_token from localStorage
// and building their own Authorization header. That predates this move and is
// preserved byte-for-byte, exactly as the ticket API carries the same pattern.
// It is NOT the pattern to copy for new code.

import { api, unwrap as r, API_BASE_URL as API_URL, VIEW_SCOPE_HEADER } from '@apex/shared-auth';

/** Saves a file through the browser's normal download. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * A plain .zip (files stored, not re-compressed: the backup .xlsx files are
 * already compressed) for downloading several people's backups as one file.
 */
export async function zipFiles(files: { name: string; blob: Blob }[]): Promise<Blob> {
  const table = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (bytes: Uint8Array) => {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const enc = new TextEncoder();
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts: BlobPart[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  const used = new Set<string>();
  let offset = 0;
  for (const f of files) {
    // Two people with the same file name get "(2)", "(3)" … instead of overwriting each other.
    let name = f.name;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = f.name.replace(/(\.[^.]*)?$/, ` (${n})$1`);
    used.add(name.toLowerCase());
    const nameBytes = enc.encode(name) as Uint8Array<ArrayBuffer>;
    const data = new Uint8Array(await f.blob.arrayBuffer());
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true); local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true); local.setUint16(28, 0, true);
    parts.push(local.buffer, nameBytes, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true); cd.setUint16(12, dosTime, true); cd.setUint16(14, dosDate, true);
    cd.setUint32(16, crc, true); cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true);
    cd.setUint16(28, nameBytes.length, true); cd.setUint32(42, offset, true);
    const entry = new Uint8Array(46 + nameBytes.length);
    entry.set(new Uint8Array(cd.buffer), 0); entry.set(nameBytes, 46);
    central.push(entry);
    offset += 30 + nameBytes.length + data.length;
  }
  const cdSize = central.reduce((s, e) => s + e.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, central.length, true); end.setUint16(10, central.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

export const usersApi = {
  getAll: (params?: any) => r(api.get('/users', { params })),
  /** Every user, ignoring the admin's top-bar department: for pickers that must reach the whole company. */
  getAllCompany: (params?: any) => r(api.get('/users', { params, headers: { [VIEW_SCOPE_HEADER]: 'company' } })),
  getDirectory: () => r(api.get('/users/directory')),
  getMe: () => r(api.get('/users/me')),
  getMyTeam: () => r(api.get('/users/my-team')),
  updateMe: (data: any) => r(api.patch('/users/me', data)),
  getAvailability: () => r(api.get('/users/me/availability')),
  setAvailability: (status: string, durationMinutes: number | null) =>
    r(api.patch('/users/me/availability', { status, durationMinutes })),
  getPreferences: () => r(api.get('/users/me/preferences')),
  updatePreferences: (data: any) => r(api.patch('/users/me/preferences', data)),
  getOne: (id: string) => r(api.get(`/users/${id}`)),
  create: (data: any) => r(api.post('/users', data)),
  rehire: (id: string, data: any) => r(api.post(`/users/${id}/rehire`, data)),
  reactivate: (id: string, data: { roleId?: string; departmentId?: string | null } = {}) => r(api.post(`/users/${id}/reactivate`, data)),
  update: (id: string, data: any) => r(api.put(`/users/${id}`, data)),
  resetPassword: (id: string, newPassword: string) => r(api.put(`/users/${id}/reset-password`, { newPassword })),
  deactivate: (id: string) => r(api.delete(`/users/${id}`)),
  /** The backup workbook as a file, without saving it (several are zipped together on Users & Roles). */
  fetchBackup: async (id: string, userName?: string): Promise<{ blob: Blob; filename: string }> => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('apex_token') : '';
    const res = await fetch(`${API_URL}/users/${id}/backup`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error(`Backup failed: ${res.status}`);
    const blob = await res.blob();
    // Prefer filename from backend Content-Disposition; fall back to local construction
    const disposition = res.headers.get('Content-Disposition');
    const serverName = disposition?.match(/filename="([^"]+)"/)?.[1];
    const safe = (userName || id).replace(/[^a-z0-9]/gi, '_').toLowerCase();
    return { blob, filename: serverName ?? `backup-${safe}-${new Date().toISOString().split('T')[0]}.xlsx` };
  },
  downloadBackup: async (id: string, userName?: string) => {
    const { blob, filename } = await usersApi.fetchBackup(id, userName);
    saveBlob(blob, filename);
  },
  getStats: () => r(api.get('/users/stats')),
  uploadPhoto: async (file: File) => {
    const formData = new FormData();
    formData.append('photo', file);
    return r(api.post('/users/me/photo', formData, { headers: { 'Content-Type': 'multipart/form-data' } }));
  },
  removePhoto: () => r(api.delete('/users/me/photo')),
  getProfile: (id: string) => r(api.get(`/users/${id}/profile`)),
  updateProfile: (id: string, data: any) => r(api.patch(`/users/${id}/profile`, data)),
  adminCorrectEmail: (id: string, email: string, reason: string) =>
    r(api.patch(`/users/${id}/admin-correction`, { email, reason })),
  uploadDocument: async (id: string, file: File, documentType: string) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('documentType', documentType);
    return r(api.post(`/users/${id}/documents`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }));
  },
  getDocuments: (id: string) => r(api.get(`/users/${id}/documents`)),
  deleteDocument: (userId: string, docId: string) => r(api.delete(`/users/${userId}/documents/${docId}`)),
  verifyDocument: (userId: string, docId: string, status: string, rejectionReason?: string) =>
    r(api.patch(`/users/${userId}/documents/${docId}/verify`, { status, rejectionReason })),
  // Archive User and permanent deletion (UserLifecycleController). The server
  // derives the actor and every state; the client sends only a random
  // idempotency key and, for deletion, the typed confirmation.
  archivePreflight: (id: string) => r(api.get(`/user-lifecycle/${id}/archive/preflight`)),
  archive: (id: string, idempotencyKey: string) => r(api.post(`/user-lifecycle/${id}/archive`, { idempotencyKey })),
  verifiedArchivePreflight: (id: string) => r(api.get(`/user-lifecycle/${id}/verified-archive/preflight`)),
  prepareVerifiedArchive: (id: string, idempotencyKey: string) => r(api.post(`/user-lifecycle/${id}/verified-archive`, { idempotencyKey })),
  archivedStatus: (ids: string[]) => r(api.get('/user-lifecycle/archived-status', { params: { ids: ids.join(',') } })),
  permanentDeletePreflight: (id: string) => r(api.get(`/user-lifecycle/${id}/permanent-delete/preflight`)),
  permanentDelete: (id: string, data: { idempotencyKey: string; confirmation: string }) =>
    r(api.post(`/user-lifecycle/${id}/permanent-delete`, data)),
  lifecycleOperation: (operationId: string) => r(api.get(`/user-lifecycle/operations/${operationId}`)),
  retryArchiveCleanup: (operationId: string) => r(api.post(`/user-lifecycle/operations/${operationId}/archive-cleanup-retry`)),
  retryDeleteCleanup: (operationId: string) => r(api.post(`/user-lifecycle/operations/${operationId}/cleanup-retry`)),
};
