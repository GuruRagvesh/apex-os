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

/** Delete: only whoever uploaded it, while the request still waits for HR's decision. */
export function photoDeletable(userId: string | undefined, request: PhotoRequest, uploadedById: string): boolean {
  return Boolean(userId) && uploadedById === userId && !request.decision && !request.cancelledAt && requestOpenForPhotos(request);
}
