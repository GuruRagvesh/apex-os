'use client';

// Small shared pieces of the Assets tab: number and date formats, item states,
// the dialog frame and the design's chart shapes (rows of bars, columns by
// month). Looks come from the Assets design itself (assets.module.css, a port
// of hr-assets.html); People pieces are reused for logic only (width, tips).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { pageRect, pageViewport } from '@apex/shared-utilities';
import { Chart } from '../people/people-charts';
import { TipBody, useTip } from '../people/people-ui';
import s from './assets.module.css';
import type { AssetCondition, AssetSpecs, AssetState } from './assets-types';

/** Class names from the Assets design module; unknown names are dropped. */
export function cx(...names: Array<string | false | null | undefined>): string {
  return names
    .filter((n): n is string => !!n)
    .map((n) => s[n])
    .filter(Boolean)
    .join(' ');
}
/** The scope class every Assets rule hangs from (.as). */
export const AS_ROOT = s.as;

export const DASH = '—';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const IN = (v: number) => Math.round(v).toLocaleString('en-IN');
/** ₹ with Indian grouping; "—" for no value. */
export const inr = (v: number | null | undefined) => (v === null || v === undefined ? DASH : `₹${Math.round(v).toLocaleString('en-IN')}`);
/** ₹4.31L / ₹12.1k, as the design's card values. */
export function inrShort(v: number | null | undefined): string {
  if (v === null || v === undefined) return DASH;
  if (Math.abs(v) >= 1e5) return `₹${(v / 1e5).toFixed(2)}L`;
  if (Math.abs(v) >= 1e3) return `₹${(v / 1e3).toFixed(1)}k`;
  return `₹${Math.round(v)}`;
}
/** 'yyyy-MM-dd' -> "02 Dec 2026". */
export const day = (d: string | null | undefined) => (d ? `${d.slice(8, 10)} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : DASH);
/** 'yyyy-MM-dd' or 'yyyy-MM' -> "Nov 2026". */
export const monthOf = (d: string | null | undefined) => (d ? `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : DASH);
export const todayIso = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

/** A labelled detail with nothing saved (the item's story); table cells use DASH. */
export const NOT_RECORDED = 'Not recorded';

/** The item's condition, in the design's words. */
export const CONDITIONS: Array<[AssetCondition, string]> = [['NEW', 'New'], ['GOOD', 'Good'], ['FAIR', 'Fair'], ['DAMAGED', 'Damaged']];
/** The company / entity on an item: the same three labels asset forms use. The label is stored. */
export const ENTITIES = ['Company', 'VRN', 'Dot & Dash'] as const;
export const entityLabel = (e: string | null | undefined) => ENTITIES.find((x) => x === e) ?? null;
export const conditionLabel = (c: AssetCondition | null | undefined) => CONDITIONS.find(([k]) => k === c)?.[1] ?? null;

/** The specs on one line, "Intel i5 · 16 GB RAM · 512 GB"; null when none is recorded. */
export function specsLine(specs: AssetSpecs | null | undefined): string | null {
  if (!specs) return null;
  const gb = (v: string | undefined, suffix: string) => (v ? (/^\d+(\.\d+)?$/.test(v) ? `${v} GB${suffix}` : v) : null);
  const parts = [specs.cpu || null, gb(specs.ramGb, ' RAM'), gb(specs.storageGb, ''), specs.other || null].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

/** Item states with the design's names and colours (With people, Spare, In repair, With leavers). */
export const STATE: Record<AssetState, [string, string]> = {
  IN_USE: ['With people', 'var(--s2)'],
  SPARE: ['Spare', 'var(--s5)'],
  RESERVED: ['Reserved for a form', 'var(--s3)'],
  IN_REPAIR: ['In repair', 'var(--s3)'],
  WITH_LEAVER: ['With leavers', 'var(--s4)'],
  LEFT: ['Left the company', '#E07A7E'],
};

/** Why a retired item left (the status it carries); an unknown status is shown as written, never dropped. */
export const LEFT_LABEL: Record<string, string> = { SCRAPPED: 'Scrapped', SOLD: 'Sold', LOST: 'Lost', RETURNED_TO_VENDOR: 'Returned to the vendor' };
export function leftLabel(status: string | null | undefined): string {
  const s = String(status ?? '').trim().toUpperCase();
  if (!s) return NOT_RECORDED;
  return LEFT_LABEL[s] ?? s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
}

/** The ways to retire an item, in the Retire dialog. */
export const RETIRE_CHOICES: Array<['SCRAPPED' | 'SOLD' | 'LOST' | 'RETURNED_TO_VENDOR', string, string]> = [
  ['SCRAPPED', 'Scrapped', 'Broken beyond repair, thrown away or recycled.'],
  ['SOLD', 'Sold', 'Sold to an employee, a buyer or back to a dealer.'],
  ['LOST', 'Lost', 'Confirmed lost or stolen; not coming back.'],
  ['RETURNED_TO_VENDOR', 'Returned to the vendor', 'A rented or faulty item that went back to the vendor.'],
];

/** Free text kept to this length (missing note, retire reason), as the server checks. */
export const STATUS_TEXT_MAX = 500;

export function StatePill({ state, unclear, status }: { state: AssetState; unclear?: boolean; status?: string }) {
  const [base, c] = STATE[state] ?? [leftLabel(status ?? state), 'var(--muted)'];
  // A retired item says why it left (Sold, Lost ...), not only "Left the company".
  const label = state === 'LEFT' && status ? leftLabel(status) : base;
  return (
    <>
      <span className={cx('pill', 'st')} style={{ ['--c' as string]: c }}>{label}</span>
      {unclear ? <> <span className={cx('why', 'r')}>Unclear record</span></> : null}
    </>
  );
}

/** The HR dialog frame: Escape and a click outside close it (not while saving). */
export function Dialog({ title, id, busy, onClose, children, foot, wide, form }: { title: string; id: string; busy?: boolean; onClose: () => void; children: ReactNode; foot: ReactNode; wide?: boolean; form?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);
  return (
    <div className={cx('mdl', 'on')} role="dialog" aria-modal="true" aria-labelledby={id} onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      {/* form: the design's wide form dialog (Add / Edit asset), its own width and spacing in the CSS. */}
      <div className={cx('mbox', form && 'mform')} ref={box} style={wide && !form ? { width: 'min(720px, calc(96vw / var(--apex-zoom, 1)))' } : undefined}>
        <div className={cx('ch')}><h3 id={id}>{title}</h3></div>
        <div className={cx('bd')} style={{ maxHeight: 'calc(70vh / var(--apex-zoom, 1))', overflowY: 'auto' }}>{children}</div>
        <div className={cx('mfoot')}>{foot}</div>
      </div>
    </div>
  );
}

export function Foot({ err, busy, onClose, label, onGo, red, disabled }: { err: string; busy: boolean; onClose: () => void; label: string; onGo: () => void; red?: boolean; disabled?: boolean }) {
  return (
    <>
      <span role="alert" style={{ color: 'var(--alert)', fontSize: 12.5, fontWeight: 600 }}>{err}</span>
      <span style={{ display: 'flex', gap: 8 }}>
        <button type="button" className={cx('btn')} disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className={cx('btn', 'p', red && 'red')} disabled={busy || disabled} onClick={onGo}>{busy ? 'Saving…' : label}</button>
      </span>
    </>
  );
}

export function Field({ label, required, hint, children }: { label: string; required?: boolean; hint?: string; children: ReactNode }) {
  return (
    <label className={cx('fl')} style={{ marginBottom: 10 }}>
      {label}{required && <span style={{ color: 'var(--alert)' }}> *</span>}
      {children}
      {hint && <small style={{ display: 'block', color: 'var(--muted)', fontWeight: 400, marginTop: 3 }}>{hint}</small>}
    </label>
  );
}

/** A greyed-out action (the design's small .afb button) with the reason in its tooltip. */
export function Locked({ label, why, del }: { label: string; why: string; del?: boolean }) {
  return <button type="button" className={cx('afb', del && 'del', 'locked')} disabled title={why} aria-label={`${label} (${why})`}>{label}</button>;
}

export type MenuAction = { key: string; label: string; onPick: () => void; locked?: string; red?: boolean; busy?: boolean };

/**
 * A row's actions behind one "⋯" button (owner, 17 Dec 2026): the list opens
 * under the button, greyed-out actions keep their reason on hover, and it
 * closes on a pick, Escape or a click outside. Drawn inside the Assets root so
 * its styles apply, with a fixed position so a scrolling table never clips it.
 */
export function ActionsMenu({ label, actions }: { label: string; actions: MenuAction[] }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const close = (focus = true) => { setOpen(false); if (focus) btn.current?.focus(); };

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    // Page pixels, not screen pixels: on a computer Apex is shown at 90%, and screen pixels put the list 10% up and to the left.
    const r = pageRect(btn.current);
    const height = actions.length * 34 + 12;
    const up = r.bottom + height > pageViewport().height - 8 && r.top > height;
    setAt({ top: up ? r.top - 4 : r.bottom + 4, left: r.right, up });
  }, [open, actions.length]);

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const outside = (e: MouseEvent) => { if (!list.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) close(false); };
    const gone = () => close(false);
    document.addEventListener('mousedown', outside);
    window.addEventListener('scroll', gone, true);
    window.addEventListener('resize', gone);
    return () => { document.removeEventListener('mousedown', outside); window.removeEventListener('scroll', gone, true); window.removeEventListener('resize', gone); };
  }, [open]);

  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
  };

  const root = btn.current?.closest(`.${AS_ROOT}`) ?? (typeof document === 'undefined' ? null : document.body);
  return (
    <>
      <button ref={btn} type="button" className={cx('afb', 'dots', open && 'on')} aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
      </button>
      {open && at && root && createPortal(
        <div ref={list} role="menu" aria-label={label} className={cx('amenu')} onKeyDown={keys}
          style={{ top: at.top, left: at.left, transform: at.up ? 'translate(-100%, -100%)' : 'translateX(-100%)' }}>
          {actions.map((a) => (
            <button key={a.key} type="button" role="menuitem" className={cx(a.red && 'del', a.locked && 'locked')} disabled={!!a.locked || a.busy}
              title={a.locked} aria-label={a.locked ? `${a.label} (${a.locked})` : undefined}
              onClick={() => { close(); a.onPick(); }}>
              {a.label}
            </button>
          ))}
        </div>,
        root,
      )}
    </>
  );
}

/** The design's dashed empty box. */
export function Empty({ text, h = 150 }: { text: ReactNode; h?: number }) {
  return <div className={cx('empty')} style={{ minHeight: h }}>{text}</div>;
}

/** The design's pill legend. */
/** Damaged and Missing in charts: two ambers, never red. Red is only for owner thresholds (owner, 9 Dec 2026, as in #303). */
export const AMBER = { damaged: '#E8B04B', missing: '#B7791F' } as const;

export function Lg({ items, style }: { items: Array<[string, string]>; style?: React.CSSProperties }) {
  return <div className={cx('lg')} style={style}>{items.map(([n, c]) => <span key={n} style={{ ['--c' as string]: c }}>{n}</span>)}</div>;
}

/** A design card: green-tinted head with a title, the right-hand part, then the body. */
export function Card({ title, right, className, children, label }: { title: string; right?: ReactNode; className?: string; children: ReactNode; label?: string }) {
  return (
    <section className={[cx('card'), className].filter(Boolean).join(' ')} aria-label={label ?? title}>
      <div className={cx('ch')}><h3>{title}</h3>{right}</div>
      {children}
    </section>
  );
}

const lwf = (W: number) => Math.round(Math.min(170, Math.max(110, W * 0.3)));
const LIGHT = /s5|A9DC|F2A0|BFE6|C9D3/;

export interface HRow { key: string; name: string; parts: number[]; colors?: string[]; right?: string; /** Text instead of bars (a figure that is withheld). */ note?: string }

/** The design's horizontal bars (hbars): one row per label, parts stacked, total at the end. */
export function HBars({ label, rows, colors, names, fmt = (v: number) => String(v), tot = true, totFmt, right, onPick }: {
  label: string; rows: HRow[]; colors: string[]; names: string[]; fmt?: (v: number) => string; tot?: boolean; totFmt?: (v: number) => string; right?: boolean; onPick?: (key: string) => void;
}) {
  const tipProps = useTip();
  return (
    <Chart label={label}>
      {(W0) => {
        const W = Math.max(300, Math.round(W0 || 500));
        const lw = lwf(W);
        const rh = 38;
        const T = rows.map((r) => r.parts.reduce((a, b) => a + b, 0));
        const mx = Math.max(1e-9, ...T) * 1.15;
        const u = (W - lw - (right ? 110 : 56)) / mx;
        return (
          <svg className={cx('c')} viewBox={`0 0 ${W} ${rows.length * rh + 6}`}>
            {rows.map((r, i) => {
              const y = i * rh + 8;
              const cs = r.colors ?? colors;
              const tip = <TipBody label={r.name} rows={r.note ? [[r.note, '']] : r.parts.map((v, j) => [fmt(v), names[j], cs[j]] as [string, string, string])} />;
              let x = lw;
              const pick = onPick ? { className: cx('flt'), onClick: () => onPick(r.key) } : {};
              return (
                <g key={r.key}>
                  <text x={lw - 12} y={y + 14} textAnchor="end" style={{ fontSize: 12, fontWeight: 600, fill: 'var(--text)' }}>{r.name}</text>
                  <rect x={0} y={y - 6} width={W} height={rh - 4} fill="transparent" {...tipProps(tip)} {...pick} />
                  {r.parts.map((v, j) => {
                    if (!v) return null;
                    const w = v * u;
                    const x0 = x;
                    x += w;
                    return (
                      <g key={j}>
                        <rect className={cx('bar', 'growx', onPick && 'flt')} style={{ animationDelay: `${i * 50}ms` }} x={x0} y={y} width={Math.max(2, w - 2)} height={20} rx={4} fill={cs[j]} {...tipProps(tip)} onClick={onPick ? () => onPick(r.key) : undefined} />
                        {r.parts.length > 1 && w > 26 && <text x={x0 + w / 2 - 1} y={y + 14} textAnchor="middle" style={{ fontSize: 10.5, fontWeight: 700, fill: LIGHT.test(cs[j]) ? 'var(--s1)' : '#fff', pointerEvents: 'none' }}>{fmt(v)}</text>}
                      </g>
                    );
                  })}
                  {r.note && <text className={cx('hid')} x={lw} y={y + 14}>{r.note}</text>}
                  {tot && !r.note && <text className={cx('vl')} x={x + 8} y={y + 15}>{(totFmt ?? fmt)(T[i])}{right && r.right ? <tspan style={{ fill: 'var(--muted)', fontWeight: 500 }}> {r.right}</tspan> : null}</text>}
                </g>
              );
            })}
          </svg>
        );
      }}
    </Chart>
  );
}

const nice = (v: number) => {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
};

/** The design's columns by month or year (colsC): side by side, or stacked. */
export function Cols({ label, cols, series, colors, names, fmt = (v: number) => String(v), H = 200, stack = false }: {
  label: string; cols: Array<{ key: string; label: string; prov?: boolean }>; series: number[][]; colors: string[]; names: string[]; fmt?: (v: number) => string; H?: number; stack?: boolean;
}) {
  const tipProps = useTip();
  return (
    <Chart label={label}>
      {(W0) => {
        const W = Math.max(300, Math.round(W0 || 500));
        const pl = 44, pb = 24, pt = 20, n = Math.max(1, cols.length), gw = (W - pl) / n, k = series.length;
        const tot = cols.map((_, i) => series.reduce((a, x) => a + (x[i] ?? 0), 0));
        const mx = nice(Math.max(1, ...(stack ? tot : series.flat())) * 1.15);
        const sc = (v: number) => ((H - pb - pt) * v) / mx;
        const bw = stack ? Math.min(30, gw * 0.5) : Math.min(18, gw * 0.32);
        return (
          <svg className={cx('c')} viewBox={`0 0 ${W} ${H}`}>
            {[0, mx / 2, mx].map((v) => {
              const y = H - pb - sc(v);
              return (
                <g key={v}>
                  <line x1={pl} x2={W} y1={y} y2={y} stroke="var(--line2)" />
                  <text className={cx('ax')} x={pl - 6} y={y + 4} textAnchor="end">{fmt(v)}</text>
                </g>
              );
            })}
            {cols.map((b, i) => {
              const cxm = pl + gw * i + gw / 2;
              const tip = <TipBody label={b.label + (b.prov ? ' · month not over' : '')} rows={series.map((x, j) => [fmt(x[i] ?? 0), names[j], colors[j]] as [string, string, string])} />;
              let yb = H - pb;
              return (
                <g key={b.key}>
                  <rect x={cxm - gw / 2} y={pt} width={gw} height={H - pb - pt} fill="transparent" {...tipProps(tip)} />
                  {series.map((x, j) => {
                    const v = x[i] ?? 0;
                    if (!v) return null;
                    const h = sc(v);
                    if (stack) {
                      const el = <rect key={j} className={cx('bar', 'grow')} style={{ animationDelay: `${i * 25}ms`, opacity: b.prov ? 0.55 : 1 }} x={cxm - bw / 2} y={yb - h} width={bw} height={Math.max(0, h - 1.5)} rx={3} fill={colors[j]} {...tipProps(tip)} />;
                      yb -= h;
                      return el;
                    }
                    const x0 = cxm - (k * bw + (k - 1) * 3) / 2 + j * (bw + 3);
                    const y = H - pb - h;
                    return (
                      <g key={j}>
                        <path className={cx('bar', 'grow')} style={{ animationDelay: `${i * 25}ms`, opacity: b.prov ? 0.55 : 1 }} d={`M${x0},${H - pb}V${y + 3}q0-3 3-3h${bw - 6}q3 0 3 3V${H - pb}z`} fill={colors[j]} {...tipProps(tip)} />
                        {n <= 12 && <text className={cx('vl')} x={x0 + bw / 2} y={y - 4} textAnchor="middle" style={{ fontSize: 10.5 }}>{fmt(v)}</text>}
                      </g>
                    );
                  })}
                  {stack && n <= 14 && tot[i] ? <text className={cx('vl')} x={cxm} y={yb - 5} textAnchor="middle" style={{ fontSize: 10.5 }}>{fmt(tot[i])}</text> : null}
                  {(gw >= 46 || i % 2 === 0) && <text className={cx('ax')} x={cxm} y={H - 6} textAnchor="middle">{b.label}</text>}
                </g>
              );
            })}
          </svg>
        );
      }}
    </Chart>
  );
}
