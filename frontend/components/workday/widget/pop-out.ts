'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * The widget in its own small window that floats above every other app, using
 * Document Picture-in-Picture (Chrome and Edge on computers). The browser opens
 * it only after a click, gives it its own title bar, and closes it with the Apex
 * tab. It is never opened on its own.
 */
type PictureInPicture = { window: Window | null; requestWindow(options: { width: number; height: number }): Promise<Window> };
const api = () => (typeof window === 'undefined' ? undefined : (window as Window & { documentPictureInPicture?: PictureInPicture }).documentPictureInPicture);

export const canPopOut = () => Boolean(api());

/** Copies the page's styles and theme into the floating window, and keeps them current. */
function mirror(target: Window): () => void {
  const doc = target.document;
  // Rules are copied as text: a stylesheet link moved into the window does not load there.
  const copied = new WeakSet<CSSStyleSheet>();
  const copy = () => {
    for (const sheet of Array.from(document.styleSheets)) {
      if (copied.has(sheet)) continue;
      copied.add(sheet);
      const style = doc.createElement('style');
      // Font and image addresses are made absolute: they were relative to the stylesheet's own file.
      const base = sheet.href ?? document.baseURI;
      const absolute = (css: string) => css.replace(/url\((['"]?)([^'")]+)\1\)/g, (whole, _quote, address: string) =>
        (address.startsWith('data:') ? whole : `url("${new URL(address, base).href}")`));
      try { style.textContent = Array.from(sheet.cssRules, (rule) => absolute(rule.cssText)).join('\n'); } catch { continue; }
      doc.head.append(style);
    }
  };
  copy();
  const theme = () => {
    for (const { name, value } of Array.from(document.documentElement.attributes)) doc.documentElement.setAttribute(name, value);
    doc.body.className = document.body.className;
  };
  theme();
  doc.title = 'Apex OS workday';
  doc.body.style.margin = '0';
  // Styles the page loads later (a newly opened screen) follow once they have loaded.
  document.addEventListener('load', copy, true);
  const styles = new MutationObserver(copy);
  styles.observe(document.head, { childList: true });
  const attributes = new MutationObserver(theme);
  attributes.observe(document.documentElement, { attributes: true });
  return () => { document.removeEventListener('load', copy, true); styles.disconnect(); attributes.disconnect(); };
}

/**
 * The open floating window, or null. `open` must run inside a click. Closing
 * the window (its own close button, or the Apex tab closing) brings the widget
 * back into the page.
 */
export function usePopOut() {
  const [popped, setPopped] = useState<Window | null>(null);

  const open = useCallback(async (width: number, height: number) => {
    const pip = api();
    if (!pip) return;
    try {
      setPopped(await pip.requestWindow({ width: Math.round(width), height: Math.round(height) }));
    } catch {
      setPopped(null); // refused by the browser: the widget simply stays in the page
    }
  }, []);

  const close = useCallback(() => { popped?.close(); setPopped(null); }, [popped]);

  useEffect(() => {
    if (!popped) return;
    const stop = mirror(popped);
    // The window has no close event of its own that the app listens for; it is checked each second.
    const watch = window.setInterval(() => { if (popped.closed) setPopped(null); }, 1000);
    return () => { stop(); window.clearInterval(watch); };
  }, [popped]);

  // Leaving Apex OS (logging out, or this widget going away) closes the window too.
  useEffect(() => () => { popped?.close(); }, [popped]);

  return { popped, open, close };
}
