import { api, unwrap as r } from '@apex/shared-auth';

/**
 * Attendance punch photo transport (PE-3).
 *
 * Uses the shared authenticated client directly rather than adding a group to
 * frontend/lib/api.ts — that façade is being drained, and new code should not
 * grow it.
 */

export interface UploadedPunchPhoto {
  photoAssetId: string;
  expiresAt: string;
}

/**
 * Uploads one camera capture and returns its opaque asset id.
 *
 * Sends BYTES as multipart. The server derives the owner, the storage location
 * and the hash — none of them are sent from here, and there is no code path
 * that submits a photo URL.
 */
export interface PhotoHandoffAuth {
  handoffId: string;
  handoffToken: string;
}

export async function uploadPunchPhoto(
  blob: Blob,
  clientCapturedAt: Date,
  /**
   * Sent only by the phone finishing a QR handoff, which has no session. The
   * server attributes the photo to the employee named on the handoff ROW, not
   * to anything sent from here, and validates the token without consuming it.
   */
  handoff?: PhotoHandoffAuth | null,
): Promise<UploadedPunchPhoto> {
  const form = new FormData();
  // Filename is cosmetic; the server validates the actual bytes.
  form.append('photo', blob, `punch-${Date.now()}.jpg`);
  form.append('clientCapturedAt', clientCapturedAt.toISOString());
  // The capture hook saves the photo as its mirrored preview showed it (owner, 18 Dec 2026).
  form.append('capturedAsShown', 'true');
  if (handoff) {
    form.append('handoffId', handoff.handoffId);
    form.append('handoffToken', handoff.handoffToken);
  }

  return r(api.post('/attendance/punch-photo', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }));
}

/** One punch of a team member's day, as a leader sees it on the Home calendar. */
export interface PersonPunchPhoto {
  at: string;
  /** AVAILABLE: url is set. NONE: no photo was taken. UNAVAILABLE: taken, but this server cannot reach its store. */
  photo: 'AVAILABLE' | 'NONE' | 'UNAVAILABLE';
  url: string | null;
  /** Show it flipped (see punchPhotoMirrorStyle). */
  mirror?: boolean;
}

/**
 * The punch-in and punch-out photos of a team member's day, for a leader.
 * The server checks the same team scope as the Home calendar; the URLs are
 * short-lived and held in memory only.
 */
export async function getPersonPunchPhotos(personId: string, date: string): Promise<{
  punchIn: PersonPunchPhoto | null;
  punchOut: PersonPunchPhoto | null;
}> {
  return r(api.get('/home/team-insights/punch-photos', { params: { personId, date } }));
}

/**
 * A short-lived signed URL for one of the employee's own punch photos.
 *
 * Minted on demand and deliberately not stored: the URL is a temporary
 * presentation artifact, and persisting it would outlive the scoping that
 * makes it safe. The server resolves the storage key from the evidence row and
 * scopes it to the authenticated user, so an id belonging to somebody else
 * simply does not match.
 *
 * Also says whether to show it flipped (see punchPhotoMirrorStyle).
 */
export async function getOwnPunchPhoto(evidenceId: string): Promise<{ url: string; mirror: boolean }> {
  const res = await r<{ url: string; mirror?: boolean }>(
    api.get(`/attendance/punch-evidence/${evidenceId}/photo`),
  );
  return { url: res.url, mirror: res.mirror === true };
}

/**
 * Photos are saved as their mirrored camera preview showed them (owner, 18 Dec 2026). Photos saved
 * before that come with mirror: true and are flipped on screen only, so every photo looks the same way
 * round as it did in the camera. The stored files and the signed URLs are never changed.
 */
export function punchPhotoMirrorStyle(mirror: boolean | undefined): { transform: string } | undefined {
  return mirror ? { transform: 'scaleX(-1)' } : undefined;
}
