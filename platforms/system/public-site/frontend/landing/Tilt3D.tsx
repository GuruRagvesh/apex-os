'use client';

import { useRef, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useReducedMotion } from './hooks';

// Pointer-driven 3D tilt. Writes CSS variables straight onto the element, so
// moving the mouse never re-renders React. Children that sit in the
// preserve-3d space can use translateZ to float above the surface.
export function Tilt3D({
  children,
  max = 8,
  className,
  style,
  glare = true,
  perspective = 1100,
}: {
  children: ReactNode;
  max?: number;
  className?: string;
  style?: CSSProperties;
  glare?: boolean;
  perspective?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  const set = (rx: number, ry: number, gx = 50, gy = 50, go = 0) => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--rx', `${rx}deg`);
    el.style.setProperty('--ry', `${ry}deg`);
    el.style.setProperty('--gx', `${gx}%`);
    el.style.setProperty('--gy', `${gy}%`);
    el.style.setProperty('--go', `${go}`);
  };

  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (reduced || e.pointerType === 'touch') return;
    const r = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    set((0.5 - py) * max * 2, (px - 0.5) * max * 2, px * 100, py * 100, 1);
  };

  return (
    <div className={className} style={{ perspective, ...style }} onPointerMove={onMove} onPointerLeave={() => set(0, 0)}>
      <div
        ref={ref}
        className="relative h-full"
        style={{
          transformStyle: 'preserve-3d',
          transform: 'rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg))',
          transition: 'transform 380ms cubic-bezier(0.2, 0.8, 0.2, 1)',
        }}
      >
        {children}
        {glare && !reduced && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-[inherit]"
            style={{
              background: 'radial-gradient(420px circle at var(--gx, 50%) var(--gy, 50%), rgba(255,255,255,0.10), transparent 55%)',
              opacity: 'var(--go, 0)' as unknown as number,
              transition: 'opacity 300ms',
            }}
          />
        )}
      </div>
    </div>
  );
}

/** Lifts a child off a Tilt3D surface. */
export function Float({ z = 40, children, className, style }: { z?: number; children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={className} style={{ transform: `translateZ(${z}px)`, transformStyle: 'preserve-3d', ...style }}>
      {children}
    </div>
  );
}
