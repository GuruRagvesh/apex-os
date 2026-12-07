'use client';

import { useEffect, useRef, useState } from 'react';
import { createSmokeRenderer, SMOKE_STYLE, type SmokeAppearance, type SmokeRenderer } from './smoke-renderer';
import styles from './workday-widget.module.css';


/**
 * The time as smoke, filling the width of its parent. Decorative: the parent
 * gives the time to assistive technology. Falls back to plain soft digits when
 * the browser cannot draw it.
 */
export function SmokeTimer({ text, appearance }: { text: string; appearance: SmokeAppearance }) {
  const host = useRef<HTMLSpanElement>(null);
  const renderer = useRef<SmokeRenderer | null>(null);
  const latest = useRef(text);
  const [plain, setPlain] = useState(false);

  useEffect(() => {
    const box = host.current;
    if (!box) return;
    // A fresh canvas each time: a graphics context cannot be reused once released.
    // Made by the document it shows in, which may be the floating window.
    const view = box.ownerDocument.defaultView ?? window;
    const canvas = box.ownerDocument.createElement('canvas');
    const smoke = createSmokeRenderer(canvas, appearance);
    setPlain(!smoke);
    if (!smoke) return;
    renderer.current = smoke;
    box.append(canvas);
    smoke.setText(latest.current);

    const lost = () => setPlain(true);
    canvas.addEventListener('webglcontextlost', lost);
    const fit = () => { if (box.clientWidth) smoke.resize(box.clientWidth, box.clientWidth / SMOKE_STYLE[appearance].aspect); };
    const sizes = new view.ResizeObserver(fit);
    sizes.observe(box);
    fit();

    // Still for reduced motion (device or Apex setting) and while scrolled out of sight.
    let visible = true;
    const device = view.matchMedia('(prefers-reduced-motion: reduce)');
    const reduced = () => device.matches || document.documentElement.getAttribute('data-motion') === 'reduce';
    const still = () => smoke.setStill(reduced() || !visible);
    const sight = new view.IntersectionObserver(([entry]) => { visible = entry.isIntersecting; still(); });
    sight.observe(box);
    const setting = new MutationObserver(still);
    setting.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
    device.addEventListener('change', still);
    still();

    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      device.removeEventListener('change', still);
      sizes.disconnect();
      sight.disconnect();
      setting.disconnect();
      smoke.destroy();
      canvas.remove();
      renderer.current = null;
    };
  }, [appearance]);

  useEffect(() => {
    latest.current = text;
    renderer.current?.setText(text);
  }, [text]);

  return (
    <span ref={host} aria-hidden="true" className={styles.smoke} data-appearance={appearance} data-plain={plain}
      style={{ aspectRatio: SMOKE_STYLE[appearance].aspect }}>
      {plain && <span>{text}</span>}
    </span>
  );
}
