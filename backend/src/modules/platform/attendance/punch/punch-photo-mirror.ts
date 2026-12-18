/**
 * Punch photos are saved as their mirrored camera preview showed them (owner, 18 Dec 2026). Photos saved
 * before that are the unmirrored frame; screens show them flipped, so every photo looks the same way round
 * as it did in the camera. The stored bytes are never changed.
 */
export function punchPhotoNeedsMirror(asset: { capturedAsShown?: boolean | null } | null | undefined): boolean {
  return asset?.capturedAsShown !== true;
}
