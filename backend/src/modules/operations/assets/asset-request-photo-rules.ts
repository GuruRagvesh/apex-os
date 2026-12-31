/**
 * Photos on asset requests (Block 7 item 3b; schema proposal 2.3): images only,
 * at most 5 MB each and 5 per request. Pure rules, shared by the photo service
 * and the ticket panel's flags.
 */
export const ASSET_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const ASSET_PHOTO_MAX_COUNT = 5;
export const ASSET_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

/** Request statuses after which nothing more is added. */
const CLOSED_STATUSES = ['CANCELLED', 'COMPLETED', 'REJECTED', 'CLOSED', 'FULFILLED'];

export interface PhotoRequest {
  employeeId: string | null;
  status: string;
  decision: string | null;
  cancelledAt: Date | null;
}

/** Still open: not cancelled, completed or rejected. An approved request still being fulfilled is open. */
export function requestOpenForPhotos(request: PhotoRequest): boolean {
  return !request.cancelledAt && request.decision !== 'REJECTED' && !CLOSED_STATUSES.includes(String(request.status ?? '').toUpperCase());
}

/**
 * Who may see and add photos. `decider` is the asset-ticket decision right
 * (HR asset-ticket handlers and admins), worked out on the server.
 * View: the requester and deciders. Add: the same people, while the request is open.
 */
export function photoRights(userId: string | undefined, request: PhotoRequest, decider: boolean) {
  const own = Boolean(userId) && request.employeeId === userId;
  const canView = own || decider;
  return { canView, canAdd: canView && requestOpenForPhotos(request) };
}

/** Delete: only whoever uploaded it, until the request is finished (owner, 29 Dec 2026). The removal stays in the history. */
export function photoDeletable(userId: string | undefined, request: PhotoRequest, uploadedById: string): boolean {
  return Boolean(userId) && uploadedById === userId && requestOpenForPhotos(request);
}

/**
 * "Report damage" (owner, 28 Dec 2026): office supplies the person has received. The one time a
 * photo is added after a request is complete; it always comes with a note.
 */
export function canReportDamage(userId: string | undefined, request: { requestType: string; employeeId: string | null; handedOverAt?: Date | null; cancelledAt: Date | null }): boolean {
  return request.requestType === 'OFFICE_SUPPLY' && Boolean(userId) && request.employeeId === userId && Boolean(request.handedOverAt) && !request.cancelledAt;
}
