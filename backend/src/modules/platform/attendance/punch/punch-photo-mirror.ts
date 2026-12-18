/**
 * Punch photos are saved as their mirrored camera preview showed them (owner, 18 Dec 2026). Photos saved
 * before that are the unmirrored frame. They are shown the same way round as the camera without changing
 * any stored file:
 *  - Cloudinary photos are delivered flipped by Cloudinary itself (a_hflip in the signed URL), so the image
 *    that leaves Cloudinary is already the right way round and screens do not flip it again;
 *  - local development photos have no transformation service, so screens flip them (mirror: true).
 * Stored bytes, their sha256 and the archive's own unflipped URLs are unchanged.
 */
export function punchPhotoNeedsMirror(asset: { capturedAsShown?: boolean | null } | null | undefined): boolean {
  return asset?.capturedAsShown !== true;
}

/** How one photo is delivered: flipped in the Cloudinary URL, or flipped on screen. */
export function punchPhotoDelivery(objectKey: string, asset: { capturedAsShown?: boolean | null } | null | undefined) {
  const needs = punchPhotoNeedsMirror(asset);
  const cloudinary = objectKey.startsWith('cloudinary:');
  return { flipInUrl: needs && cloudinary, mirror: needs && !cloudinary };
}
