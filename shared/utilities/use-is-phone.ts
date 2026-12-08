'use client';

import { useSyncExternalStore } from 'react';

/**
 * "Is this a phone?" — one answer for the whole app.
 *
 * A phone is a narrow screen AND a touch pointer. Both come from media
 * queries; the browser's name is never consulted. A narrow desktop window
 * (fine pointer) is not a phone, and neither is a touch laptop at full width.
 *
 * Safe during server rendering (answers false there and on the first client
 * render, so hydration matches) and updates live when the window changes:
 * rotating, resizing, or docking a keyboard and mouse.
 */
export const PHONE_MEDIA_QUERY = '(max-width: 767.98px) and (pointer: coarse)';

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const media = window.matchMedia(PHONE_MEDIA_QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function snapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(PHONE_MEDIA_QUERY).matches;
}

export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
