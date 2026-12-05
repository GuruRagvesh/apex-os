'use client';

// Small shared pieces of the Assets tab: number and date formats, item states,
// the dialog frame and two chart shapes (rows of stacked bars, columns by
// month). Styles come from the People and Attendance modules (cx), so the
// cards, tables and dialogs look like the other HR tabs.
import { useEffect, useRef, type ReactNode } from 'react';
import { cx } from '../attendance/attendance-ui';
import { Chart } from '../people/people-charts';
import { TipBody, useTip } from '../people/people-ui';
import type { AssetState } from './assets-types';

export { cx };
export const DASH = '—';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const IN = (v: number) => Math.round(v).toLocaleString('en-IN');
/** ₹ with Indian grouping; "—" for no value. */
export const inr = (v: number | null | undefined) => (v === null || v === undefined ? DASH : `₹${Math.round(v).toLocaleString('en-IN')}`);
/** ₹1.2L / ₹3.4Cr for card values. */
export function inrShort(v: number | null | undefined): string {
  if (v === null || v === undefined) return DASH;
  if (Math.abs(v) >= 1e7) return `₹${(v / 1e7).toFixed(1)}Cr`;
  if (Math.abs(v) >= 1e5) return `₹${(v / 1e5).toFixed(1)}L`;
  return inr(v);
}
/** 'yyyy-MM-dd' -> "02 Dec 2026". */
export const day = (d: string | null | undefined) => (d ? `${d.slice(8, 10)} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : DASH);
export const todayIso = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

export const STATE: Record<AssetState, [string, string]> = {
  IN_USE: ['In use', 'var(--s1)'],
  SPARE: ['Spare', 'var(--s2)'],
  RESERVED: ['Reserved for a form', 'var(--s3)'],
  IN_REPAIR: ['In repair', 'var(--s4)'],
  WITH_LEAVER: ['With a leaver', 'var(--alert)'],
  LEFT: ['Left the company', 'var(--faint)'],
};

export function StatePill({ state, unclear }: { state: AssetState; unclear?: boolean }) {
  const [label, c] = unclear ? ['Unclear record', 'var(--alert)'] : STATE[state];
  return <span className={cx('pill')} style={{ ['--c' as string]: c }}>{label}</span>;
}

/** The HR dialog frame: Escape and a click outside close it (not while saving). */
export function Dialog({ title, id, busy, onClose, children, foot, wide }: { title: string; id: string; busy?: boolean; onClose: () => void; children: ReactNode; foot: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);
  return (
    <div className={cx('mdl')} role="dialog" aria-modal="true" aria-labelledby={id} onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className={cx('mbox')} ref={box} style={wide ? { width: 'min(720px, 96vw)' } : undefined}>
        <div className={cx('ch')}><h3 id={id}>{title}</h3></div>
        <div className={cx('bd')} style={{ maxHeight: '70vh', overflowY: 'auto' }}>{children}</div>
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
    <label className={cx('fl')} style={{ display: 'block', marginBottom: 10 }}>
      {label}{required && <span style={{ color: 'var(--alert)' }}> *</span>}
      {children}
      {hint && <small style={{ display: 'block', color: 'var(--muted)', fontWeight: 400, marginTop: 3 }}>{hint}</small>}
    </label>
  );
}

/** A greyed-out action with the reason in its tooltip. */
/** Outline style for the register's small row buttons (the Attendance .ab has no border of its own). */
export const ROW_BTN = { border: '1px solid var(--line2)', background: '#fff', color: 'var(--text)' } as const;
/** Row buttons sit side by side and wrap, instead of Attendance's one-per-line stack. */
export const ROW_ACTS = { flexDirection: 'row', flexWrap: 'wrap', minWidth: 210, maxWidth: 290 } as const;

export function Locked({ label, why }: { label: string; why: string }) {
  return <button type="button" className={cx('ab')} disabled title={why} aria-label={`${label} (${why})`} style={{ ...ROW_BTN, opacity: 0.45, cursor: 'not-allowed' }}>{label}</button>;
}

export function NeedsSchema({ what }: { what: string }) {
  return (
    <div className={cx('empty')} style={{ minHeight: 110, display: 'grid', placeItems: 'center', textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
      <span><b>Needs the approved schema change</b><br />{what}</span>
    </div>
  );
}

export interface Part { v: number; color: string; name: string }

/** One row per label, its parts stacked left to right. Clicking a row label calls onPick. */
export function StackRows({ label, rows, onPick, unit = 'items' }: { label: string; rows: Array<{ key: string; name: string; parts: Part[] }>; onPick?: (key: string) => void; unit?: string }) {
  const tipProps = useTip();
  return (
    <Chart label={label}>
      {(W) => {
        const lw = Math.round(Math.min(170, Math.max(110, W * 0.3)));
        const rh = 34;
        const mx = Math.max(1, ...rows.map((r) => r.parts.reduce((s, p) => s + p.v, 0))) * 1.1;
        const u = (W - lw - 54) / mx;
        return (
          <svg className={cx('c')} viewBox={`0 0 ${W} ${rows.length * rh + 6}`}>
            {rows.map((r, i) => {
              const y = i * rh + 6;
              let x = lw;
              const total = r.parts.reduce((s, p) => s + p.v, 0);
              const tip = <TipBody label={r.name} rows={r.parts.filter((p) => p.v).map((p) => [String(p.v), p.name, p.color] as [string, string, string])} />;
              return (
                <g key={r.key} style={onPick ? { cursor: 'pointer' } : undefined} onClick={onPick ? () => onPick(r.key) : undefined}>
                  <text x={lw - 10} y={y + 14} textAnchor="end" style={{ fontSize: 12, fontWeight: 600, fill: 'var(--text)' }}>{r.name.length > 22 ? `${r.name.slice(0, 21)}…` : r.name}</text>
                  {r.parts.map((p) => {
                    if (!p.v) return null;
                    const w = p.v * u;
                    const el = <rect key={p.name} className={cx('bar', 'growx')} x={x} y={y} width={Math.max(1, w - 1)} height={20} rx={3} fill={p.color} {...tipProps(tip)} />;
                    x += w;
                    return el;
                  })}
                  <text className={cx('vl')} x={x + 8} y={y + 15}>{total} {total === 1 ? unit.replace(/s$/, '') : unit}</text>
                </g>
              );
            })}
          </svg>
        );
      }}
    </Chart>
  );
}

/** Columns by month (or year), one or two series side by side. */
export function Columns({ label, cols, series, format = (v: number) => String(v) }: { label: string; cols: Array<{ key: string; label: string; values: number[] }>; series: Array<{ name: string; color: string }>; format?: (v: number) => string }) {
  const tipProps = useTip();
  return (
    <Chart label={label}>
      {(W) => {
        const H = 190;
        const top = 14;
        const base = H - 26;
        const mx = Math.max(1, ...cols.flatMap((c) => c.values)) * 1.12;
        const cw = (W - 16) / Math.max(1, cols.length);
        const bw = Math.max(4, Math.min(26, (cw - 8) / series.length));
        return (
          <svg className={cx('c')} viewBox={`0 0 ${W} ${H}`}>
            <line x1={8} x2={W - 8} y1={base} y2={base} stroke="var(--line)" />
            {cols.map((c, i) => {
              const x0 = 8 + i * cw + (cw - bw * series.length) / 2;
              const tip = <TipBody label={c.label} rows={series.map((s, j) => [format(c.values[j] ?? 0), s.name, s.color] as [string, string, string])} />;
              return (
                <g key={c.key}>
                  {series.map((s, j) => {
                    const v = c.values[j] ?? 0;
                    const h = (v / mx) * (base - top);
                    return v > 0 ? <rect key={s.name} className={cx('bar', 'grow')} x={x0 + j * bw} y={base - h} width={bw - 2} height={h} rx={3} fill={s.color} {...tipProps(tip)} /> : null;
                  })}
                  <text className={cx('ax')} x={8 + i * cw + cw / 2} y={H - 8} textAnchor="middle">{c.label}</text>
                </g>
              );
            })}
          </svg>
        );
      }}
    </Chart>
  );
}
