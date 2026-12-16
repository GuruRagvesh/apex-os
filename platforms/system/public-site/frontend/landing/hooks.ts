'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

function subscribeReduced(callback: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mql = window.matchMedia(REDUCED_QUERY);
  mql.addEventListener?.('change', callback);
  return () => mql.removeEventListener?.('change', callback);
}

function readReduced() {
  if (typeof window === 'undefined') return false;
  const attr = document.documentElement.getAttribute('data-motion') === 'reduce';
  return attr || (window.matchMedia ? window.matchMedia(REDUCED_QUERY).matches : false);
}

/** True when the visitor (or their Apex appearance setting) asks for less motion. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, readReduced, () => false);
}

/** Tracks whether an element is on screen, so loops can pause when it is not. */
export function useInView<T extends Element>(rootMargin = '0px', once = false) {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      const id = window.setTimeout(() => setInView(true), 0);
      return () => window.clearTimeout(id);
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true);
          if (once) io.disconnect();
        } else if (!once) {
          setInView(false);
        }
      },
      { rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [rootMargin, once]);
  return [ref, inView] as const;
}
