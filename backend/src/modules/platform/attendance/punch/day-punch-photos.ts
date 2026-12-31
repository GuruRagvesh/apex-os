import type { PrismaService } from '../../../../prisma/prisma.service';
import { punchPhotoDelivery } from './punch-photo-mirror';
import type { PunchPhotoStorage } from './punch-photo.storage';

/** One punch of a person's day, as somebody who may see that day sees it. */
export interface DayPunchPhoto {
  at: Date;
  /** AVAILABLE: url is set. NONE: no photo was taken. UNAVAILABLE: taken, but this server cannot reach its store. */
  photo: 'AVAILABLE' | 'NONE' | 'UNAVAILABLE';
  url: string | null;
  /** Show it flipped on screen, so it looks as it did in the camera (owner, 18 Dec 2026). */
  mirror?: boolean;
}

/**
 * The first punch-in and the last punch-out photo of one person's day, as
 * short-lived signed URLs, minted per call and never stored. Storage keys never
 * leave the server.
 *
 * NO ACCESS CHECK HERE: the caller must have checked that the viewer may see
 * this person (Home calendar: team-insights scope; Daily register: HR scope).
 */
export async function dayPunchPhotos(
  prisma: PrismaService,
  storage: PunchPhotoStorage | undefined,
  userId: string,
  businessDate: Date,
): Promise<{ punchIn: DayPunchPhoto | null; punchOut: DayPunchPhoto | null }> {
  const rows = await prisma.attendancePunchEvidence.findMany({
    where: { userId, businessDate },
    orderBy: { serverOccurredAt: 'asc' },
    select: { id: true, type: true, serverOccurredAt: true, photoObjectKey: true, photoAsset: { select: { capturedAsShown: true, displayObjectKey: true } } },
  });
  const punchIn = rows.find((row) => row.type === 'PUNCH_IN') ?? null;
  const punchOut = [...rows].reverse().find((row) => row.type === 'PUNCH_OUT') ?? null;
  const view = (row: (typeof rows)[number] | null): DayPunchPhoto | null => {
    if (!row) return null;
    if (!row.photoObjectKey) return { at: row.serverOccurredAt, photo: 'NONE', url: null };
    try {
      if (!storage) throw new Error('storage unavailable');
      const delivery = punchPhotoDelivery(row.photoObjectKey, row.photoAsset);
      return { at: row.serverOccurredAt, photo: 'AVAILABLE', url: storage.signedUrl(delivery.key, undefined, { flip: delivery.flipInUrl }), mirror: delivery.mirror };
    } catch {
      // Taken, but this server cannot reach the store it lives in (for example a
      // local copy of production data without the production storage keys).
      return { at: row.serverOccurredAt, photo: 'UNAVAILABLE', url: null };
    }
  };
  return { punchIn: view(punchIn), punchOut: view(punchOut) };
}
