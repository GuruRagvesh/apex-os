'use client';

// Shared pieces of the People tab, as in the owner's design: the dark tooltip,
// the count-up, and the design's icons. Tooltips are built from React elements
// (never raw HTML), so names coming from the database cannot inject markup.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { pagePoint, pageRect, pageViewport } from '@apex/shared-utilities';
import { createPortal } from 'react-dom';
import { hrFont } from '../hr-font';
import s from './people.module.css';

// ── tooltip ──────────────────────────────────────────────────────────────────
interface TipApi {
  show: (content: ReactNode, x: number, y: number) => void;
  hide: () => void;
}
const TipCtx = createContext<TipApi>({ show: () => undefined, hide: () => undefined });

export function TipProvider({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<{ content: ReactNode; x: number; y: number } | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const ref = useRef<HTMLDivElement>(null);
  const show = useCallback((content: ReactNode, x: number, y: number) => setTip({ content, x, y }), []);
  const hide = useCallback(() => setTip(null), []);

  // Same placement as the design: 14px below-right of the pointer, flipped near the edges.
  useLayoutEffect(() => {
    if (!tip || !ref.current) return;
    const r = pageRect(ref.current);
    const viewport = pageViewport();
    let left = tip.x + 14;
    let top = tip.y + 14;
    if (left + r.width > viewport.width - 8) left = tip.x - r.width - 14;
    if (top + r.height > viewport.height - 8) top = tip.y - r.height - 14;
    setPos({ left, top });
  }, [tip]);

  return (
    <TipCtx.Provider value={{ show, hide }}>
      {children}
      {typeof document !== 'undefined' &&
        createPortal(
          <div ref={ref} role="tooltip" className={`${s.tip} ${tip ? s.on : ''} ${hrFont.variable}`} style={{ ...pos, fontFamily: 'var(--font-sans)' }}>
            {tip?.content}
          </div>,
          document.body,
        )}
    </TipCtx.Provider>
  );
}

/** Props that show `content` as the design's tooltip on hover and keyboard focus. */
export function useTip() {
  const { show, hide } = useContext(TipCtx);
  return useCallback(
    (content: ReactNode) => ({
      onPointerMove: (e: React.PointerEvent) => { const at = pagePoint(e); show(content, at.x, at.y); },
      onPointerLeave: hide,
      onFocus: (e: React.FocusEvent<Element>) => {
        const r = pageRect(e.currentTarget);
        show(content, r.left + r.width / 2, r.bottom - 8);
      },
      onBlur: hide,
    }),
    [show, hide],
  );
}

/** The design's tooltip body: a label, then value rows with an optional colour mark. */
export function TipBody({ label, rows = [], text }: { label: string; rows?: Array<[ReactNode, string, string?]>; text?: ReactNode }) {
  return (
    <>
      <div className={s.tl}>{label}</div>
      {text}
      {rows.map(([v, n, c], i) => (
        <div key={i} className={s.row}>
          {c && <i style={{ ['--c' as string]: c }} />}
          <span className={s.tv}>{v}</span>
          <span className={s.tl}>{n}</span>
        </div>
      ))}
    </>
  );
}

/** A tooltip with a title line and a sentence, as on the KPI cards and the ⓘ marks. */
export const tipText = (title: string, text: ReactNode) => (
  <>
    <span className={s.tl}>{title}</span>
    <br />
    {text}
  </>
);

/** The ⓘ mark (shown on hover of its card, as in the design). */
export function Info({ tip }: { tip: ReactNode }) {
  const tipProps = useTip();
  return (
    <span className={s.info} tabIndex={0} aria-label="More information" {...tipProps(tip)}>
      i
    </span>
  );
}

// ── count-up ─────────────────────────────────────────────────────────────────
/** Counts from the previous value to `to` in 700 ms (eased), as in the design; at once when reduced motion is asked for. */
export function useCountUp(to: number | null): number | null {
  const [value, setValue] = useState<number | null>(to == null ? null : 0);
  const from = useRef(0);
  useEffect(() => {
    if (to == null) return;
    const start = from.current;
    from.current = to;
    if (typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      requestAnimationFrame(() => setValue(to));
      return;
    }
    let frame = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 700);
      setValue(start + (to - start) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return to == null ? null : value;
}

// ── icons (from the design) ──────────────────────────────────────────────────
export const IconCalendar = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
);
export const IconChevron = ({ className, width = 1.8 }: { className?: string; width?: number }) => (
  <svg className={className} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth={width} aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" /></svg>
);
export const IconPrev = () => (
  <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M7.5 2.5 4 6l3.5 3.5" /></svg>
);
export const IconNext = () => (
  <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4.5 2.5 8 6l-3.5 3.5" /></svg>
);
export const IconCheck = () => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="m3 8.5 3 3 7-7" /></svg>
);
export const IconSearch = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
);
export const IconDownload = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5M4 20h16" /></svg>
);
export const IconWoman = () => (
  <svg viewBox="0 0 14 20" aria-hidden="true"><circle cx="7" cy="3.2" r="3" fill="currentColor" /><path d="M7 7c-2.3 0-3.4 1.2-4 3L1.3 16h3.2l.6 4h3.8l.6-4h3.2L11 10c-.6-1.8-1.7-3-4-3z" fill="currentColor" /></svg>
);
export const IconMan = () => (
  <svg viewBox="0 0 14 20" aria-hidden="true"><circle cx="7" cy="3.2" r="3" fill="currentColor" /><path d="M3.5 7.2h7c1.2 0 1.8.7 1.8 1.8v5.6h-2.2V20H7.8v-4.8h-1.6V20H3.9v-5.4H1.7V9c0-1.1.6-1.8 1.8-1.8z" fill="currentColor" /></svg>
);

/** Width of a chart's box (at least 300, as in the design), updated on resize. */
export function useBoxWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number | null] {
  const ref = useRef<T>(null);
  const [w, setW] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setW(Math.max(300, Math.round(el.clientWidth || 500)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}
