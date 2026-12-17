/**
 * Apex shows its signed-in pages at 90% on computers (`zoom` on <html>, see globals.css; owner, 17 Dec 2026).
 *
 * The browser then measures in screen pixels (getBoundingClientRect, clientX / clientY, window.innerWidth / innerHeight) but reads
 * left / top / width / height in page pixels. Anything placed from a measurement must be converted first, or it lands 15% off.
 * These helpers do that; at normal size they change nothing.
 */

/** Screen pixels per page pixel, measured rather than assumed: 0.9 on computers, 1 on phones and on the public pages. */
export function pageScale(): number {
  if (typeof document === 'undefined') return 1;
  const html = document.documentElement;
  const laidOut = html.offsetWidth;
  const shown = html.getBoundingClientRect().width;
  if (!laidOut || !shown) return 1;
  const scale = shown / laidOut;
  return Math.abs(scale - 1) < 0.01 ? 1 : scale;
}

/** An element's box in page pixels. */
export function pageRect(element: Element): DOMRect {
  const rect = element.getBoundingClientRect();
  const scale = pageScale();
  return scale === 1 ? rect : new DOMRect(rect.x / scale, rect.y / scale, rect.width / scale, rect.height / scale);
}

/** A pointer position in page pixels. */
export function pagePoint(event: { clientX: number; clientY: number }): { x: number; y: number } {
  const scale = pageScale();
  return { x: event.clientX / scale, y: event.clientY / scale };
}

/** The window's inner size in page pixels. */
export function pageViewport(): { width: number; height: number } {
  const scale = pageScale();
  return { width: window.innerWidth / scale, height: window.innerHeight / scale };
}
