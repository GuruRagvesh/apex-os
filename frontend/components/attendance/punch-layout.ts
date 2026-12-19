'use client';

import { useSyncExternalStore } from 'react';

/**
 * Which layout the Start Work / End Day photo screen uses. ONE rule, tested
 * against a long list of real devices in __tests__/punch-layout.test.ts.
 *
 * - `laptop`: camera 3/4 and the QR code beside it (scan it with your phone).
 * - `phone`: the camera fills the screen; "Scan QR code" shows the QR on tap.
 *
 * Phones do not report themselves reliably: "Desktop site" makes the window
 * ~980px wide, stylus phones say they can hover, some browsers say the main
 * pointer is fine. So the laptop layout needs ALL of these, and anything
 * else gets the phone layout, which works on every screen:
 *  1. room for it: the window is landscape, at least 1024px wide and 500px tall;
 *  2. a mouse or trackpad that is the main pointer: something that can hover,
 *     and a touch screen is not the main way in;
 *  3. not a phone-sized device: a touch screen whose shorter side is under
 *     600px is a phone, whatever its window says. The device's screen size
 *     does not change with Desktop site or zoom.
 * A tablet in the hand (touch, no trackpad) gets the phone layout; an iPad or
 * touch laptop with a keyboard and trackpad, held like a laptop, gets the
 * laptop layout.
 */
export type PunchLayout = 'phone' | 'laptop';

export interface PunchScreenFacts {
  /** The browser window (CSS px), as media queries see it. */
  viewportWidth: number;
  viewportHeight: number;
  /** The device's whole screen (CSS px); 0 when unknown. */
  screenWidth: number;
  screenHeight: number;
  /** navigator.maxTouchPoints */
  touchPoints: number;
  /** (any-hover: hover): a mouse, trackpad or hovering pen is attached. */
  canHover: boolean;
  /** (any-pointer: coarse): a finger can point. */
  coarsePointer: boolean;
  /** (pointer: coarse): the MAIN pointer is a finger (phones, tablets), not a mouse. */
  mainPointerCoarse: boolean;
}

export const LAPTOP_MIN_WIDTH = 1024;
export const LAPTOP_MIN_HEIGHT = 500;
export const PHONE_MAX_SHORT_SIDE = 600;

export function choosePunchLayout(f: PunchScreenFacts): PunchLayout {
  const touch = f.touchPoints > 0 || f.coarsePointer;
  const roomForLaptop =
    f.viewportWidth > f.viewportHeight &&
    f.viewportWidth >= LAPTOP_MIN_WIDTH &&
    f.viewportHeight >= LAPTOP_MIN_HEIGHT;
  if (!roomForLaptop) return 'phone';
  if (touch && !f.canHover) return 'phone';
  if (touch && f.mainPointerCoarse) return 'phone';
  const shortSide = Math.min(f.screenWidth, f.screenHeight);
  if (touch && shortSide > 0 && shortSide < PHONE_MAX_SHORT_SIDE) return 'phone';
  return 'laptop';
}

/** The facts of the current browser; safe to call during server rendering. */
export function readPunchScreenFacts(): PunchScreenFacts | null {
  if (typeof window === 'undefined') return null;
  const mq = (q: string) => typeof window.matchMedia === 'function' && window.matchMedia(q).matches;
  const vv = window.visualViewport;
  return {
    // innerWidth/innerHeight are what media queries measure, and a CSS zoom
    // on the page (the 90% view) does not change them.
    viewportWidth: window.innerWidth || document.documentElement?.clientWidth || vv?.width || 0,
    viewportHeight: window.innerHeight || document.documentElement?.clientHeight || vv?.height || 0,
    screenWidth: window.screen?.width ?? 0,
    screenHeight: window.screen?.height ?? 0,
    touchPoints: typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0,
    canHover: mq('(any-hover: hover)'),
    coarsePointer: mq('(any-pointer: coarse)'),
    mainPointerCoarse: mq('(pointer: coarse)'),
  };
}

function readLayout(): PunchLayout {
  const facts = readPunchScreenFacts();
  // Until the browser is known, the phone layout: it works everywhere.
  return facts ? choosePunchLayout(facts) : 'phone';
}

const HOVER_QUERY = '(any-hover: hover)';
const COARSE_QUERY = '(any-pointer: coarse)';
const MAIN_COARSE_QUERY = '(pointer: coarse)';

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  // Rotating, resizing, folding a foldable, or plugging in a mouse all re-check.
  window.addEventListener('resize', onChange);
  window.addEventListener('orientationchange', onChange);
  window.visualViewport?.addEventListener('resize', onChange);
  const media = typeof window.matchMedia === 'function'
    ? [HOVER_QUERY, COARSE_QUERY, MAIN_COARSE_QUERY].map((q) => window.matchMedia(q))
    : [];
  media.forEach((m) => m.addEventListener?.('change', onChange));
  return () => {
    window.removeEventListener('resize', onChange);
    window.removeEventListener('orientationchange', onChange);
    window.visualViewport?.removeEventListener('resize', onChange);
    media.forEach((m) => m.removeEventListener?.('change', onChange));
  };
}

/** The punch screen's layout, kept up to date as the window changes. */
export function usePunchLayout(): PunchLayout {
  return useSyncExternalStore(subscribe, readLayout, () => 'phone');
}
