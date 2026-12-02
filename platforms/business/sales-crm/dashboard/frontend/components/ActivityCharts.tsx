"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { ActivitySectionData } from "@apex/sales-crm-shared";
import { axisTicks } from "./DashboardCharts";
import { useSize } from "./LeadsFollowupCharts";
import styles from "../styles/sales-analytics.module.css";

/**
 * Activity charts (2026-12-01): the stage-change participation donut with its per-person detail, and the completed calls vs meetings
 * lollipop. Presentation only: every count arrives aggregated from the server.
 */

type StageRow = ActivitySectionData["stageChangeRate"][number];

/** Distinguishable Night Blue shades for donut slices (defined on the workspace for both themes); they repeat past ten people. */
export const DONUT_COLORS = Array.from({ length: 10 }, (_, i) => `var(--nb-donut-${i + 1})`);

/**
 * Stage-change participation: each person's distinct stage-changed leads over the sum of those counts across the people in view.
 * Individual stage-change rates are independent of each other and never add up to 100%, so they are not used here. People with no
 * stage-changed leads are left out (no zero-sized or minimum-size slices). `share` is unrounded; round only for display.
 */
export function participationShares(rows: readonly StageRow[]): Array<StageRow & { share: number }> {
  const participating = rows.filter((row) => row.numerator > 0);
  const total = participating.reduce((sum, row) => sum + row.numerator, 0);
  return participating.map((row) => ({ ...row, share: total > 0 ? (row.numerator / total) * 100 : 0 }));
}

/** A share for display: one decimal, and never "0%" for a positive share. */
export function formatShare(value: number): string {
  if (value <= 0) return "0%";
  if (value < 0.1) return "<0.1%";
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`;
}

/** The SVG path of one annulus segment between two angles (radians, 0 = 12 o'clock, clockwise). */
function arcPath(cx: number, cy: number, outer: number, inner: number, start: number, end: number): string {
  const point = (r: number, a: number) => `${cx + r * Math.sin(a)},${cy - r * Math.cos(a)}`;
  const large = end - start > Math.PI ? 1 : 0;
  return `M${point(outer, start)} A${outer},${outer} 0 ${large} 1 ${point(outer, end)} L${point(inner, end)} A${inner},${inner} 0 ${large} 0 ${point(inner, start)} Z`;
}

/** A donut of parts (unrounded values). One part that fills the whole ring is drawn as a ring, not a degenerate arc. */
function DonutRing({ parts, size = 200, thickness = 34, center, centerNote, onPart, partLabel }: {
  parts: Array<{ key: string; value: number; color: string; tip: string }>;
  size?: number; thickness?: number; center: string; centerNote?: string;
  onPart?: (key: string, target: Element) => void; partLabel?: (key: string) => string;
}) {
  const c = size / 2, outer = c - 4, inner = outer - thickness;
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  const drawn = parts.filter((part) => part.value > 0);
  const activate = (key: string) => (event: KeyboardEvent<SVGElement>) => {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onPart?.(key, event.currentTarget); }
  };
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className={styles.donutSvg} aria-hidden={onPart ? undefined : true}>
      <g className={styles.donutShadow}>
        {drawn.map((part, i) => {
          const before = drawn.slice(0, i).reduce((sum, prev) => sum + prev.value, 0);
          const start = (before / total) * Math.PI * 2, end = ((before + part.value) / total) * Math.PI * 2;
          const interactive = onPart ? { role: "button", tabIndex: 0, "aria-label": partLabel?.(part.key), onClick: (event: MouseEvent<SVGElement>) => onPart(part.key, event.currentTarget), onKeyDown: activate(part.key) } : {};
          return drawn.length === 1
            ? <circle key={part.key} cx={c} cy={c} r={(outer + inner) / 2} fill="none" stroke={part.color} strokeWidth={thickness} className={`${styles.donutSlice} ${onPart ? styles.donutButton : ""}`} {...interactive}><title>{part.tip}</title></circle>
            : <path key={part.key} d={arcPath(c, c, outer, inner, start, end)} fill={part.color} className={`${styles.donutSlice} ${onPart ? styles.donutButton : ""}`} {...interactive}><title>{part.tip}</title></path>;
        })}
      </g>
      <text x={c} y={centerNote ? c + 2 : c + 7} textAnchor="middle" className={styles.donutCenter}>{center}</text>
      {centerNote && <text x={c} y={c + 20} textAnchor="middle" className={styles.donutCenterNote}>{centerNote}</text>}
    </svg>
  );
}

/**
 * Stage-change participation by person: a donut whose slices are each person's share of all stage-change participation in view, and a
 * legend with the same shares. Selecting a slice or legend entry opens that person's own stage-change rate; it never changes the filters.
 */
export function ParticipationDonut({ rows }: { rows: readonly StageRow[] }) {
  const shares = participationShares(rows);
  const [open, setOpen] = useState<{ personId: string; from: Element | null } | null>(null);
  if (!shares.length) return <p className={styles.state} role="status">No stage changes by anyone in this view.</p>;
  const total = shares.reduce((sum, row) => sum + row.numerator, 0);
  const colorOf = (i: number) => DONUT_COLORS[i % DONUT_COLORS.length];
  const tip = (row: (typeof shares)[number]) => `${row.personName}: ${formatShare(row.share)} of stage-change participation (${row.numerator} of ${total} lead stage changes credited)`;
  const selected = open ? rows.find((row) => row.personId === open.personId) ?? null : null;
  const show = (personId: string, from: Element | null) => setOpen({ personId, from });
  return (
    <div className={styles.donutWrap}>
      <div className={styles.donutFigure} role="group" aria-label={`Stage-change participation by person: ${shares.map((row) => `${row.personName} ${formatShare(row.share)}`).join(", ")}`}>
        <DonutRing
          parts={shares.map((row, i) => ({ key: row.personId, value: row.numerator, color: colorOf(i), tip: tip(row) }))}
          center={String(total)} centerNote="participations"
          onPart={show} partLabel={(key) => { const row = shares.find((r) => r.personId === key)!; return `${row.personName}: ${formatShare(row.share)} participation. Open stage-change rate`; }}
        />
      </div>
      <ul className={styles.donutLegend} aria-label="Stage-change participation share by person">
        {shares.map((row, i) => (
          <li key={row.personId}>
            <button type="button" className={styles.donutLegendButton} title={tip(row)} onClick={(event) => show(row.personId, event.currentTarget)}
              aria-label={`${row.personName}: ${formatShare(row.share)} participation share. Open stage-change rate`}>
              <span className={styles.legendSwatch} style={{ background: colorOf(i) }} aria-hidden="true" />
              <span className={styles.donutLegendName}>{row.personName}</span>
              <span className={styles.donutLegendValue}>{formatShare(row.share)}</span>
            </button>
          </li>
        ))}
      </ul>
      {selected && open && (
        <StageRateDialog row={selected} share={shares.find((row) => row.personId === selected.personId)?.share ?? 0}
          onClose={() => { const from = open.from; setOpen(null); if (from instanceof HTMLElement || from instanceof SVGElement) from.focus(); }} />
      )}
    </div>
  );
}

/**
 * One person's own stage-change rate: distinct leads whose stage they changed over distinct leads they worked on, with a second donut of
 * stage-changed vs other worked leads. A modal dialog: Escape or Close shuts it and focus returns to what opened it.
 */
export function StageRateDialog({ row, share, onClose }: { row: StageRow; share: number; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = `stage-rate-${row.personId}`;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (typeof dialog.showModal === "function" && !dialog.open) dialog.showModal();
    else dialog.setAttribute("open", "");
    dialog.querySelector<HTMLButtonElement>("button")?.focus();
    return () => { if (typeof dialog.close === "function" && dialog.open) dialog.close(); };
  }, []);
  const other = Math.max(0, row.denominator - row.numerator);
  return (
    <dialog ref={ref} className={styles.rateDialog} aria-labelledby={titleId} aria-modal="true"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); } }}
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={styles.rateDialogBody}>
        <div className={styles.rateDialogHead}>
          <h2 id={titleId} className={styles.rateDialogTitle}>{row.personName}</h2>
          <button type="button" className={styles.rateDialogClose} onClick={onClose}>Close</button>
        </div>
        {row.denominator > 0 ? (
          <>
            <p className={styles.rateDialogRate}>Stage-change rate: <strong>{row.rate}%</strong></p>
            <p className={styles.rateDialogDetail}>{row.numerator} of {row.denominator} lead{row.denominator === 1 ? "" : "s"} worked</p>
            <div className={styles.rateDialogChart}>
              <DonutRing size={180} thickness={28} center={`${row.rate}%`} centerNote="stage-change rate" parts={[
                { key: "changed", value: row.numerator, color: "var(--nb-donut-1)", tip: `Stage-changed leads: ${row.numerator}` },
                { key: "other", value: other, color: "var(--nb-donut-muted)", tip: `Other worked leads: ${other}` },
              ]} />
              <dl className={styles.rateDialogFigures}>
                <div><dt><span className={styles.legendSwatch} style={{ background: "var(--nb-donut-1)" }} aria-hidden="true" />Stage-changed leads</dt><dd>{row.numerator}</dd></div>
                <div><dt><span className={styles.legendSwatch} style={{ background: "var(--nb-donut-muted)" }} aria-hidden="true" />Other worked leads</dt><dd>{other}</dd></div>
                <div><dt>Total worked leads</dt><dd>{row.denominator}</dd></div>
              </dl>
            </div>
          </>
        ) : (
          <p className={styles.state} role="status">No worked leads in this period, so there is no stage-change rate.</p>
        )}
        <p className={styles.rateDialogShare}>Share of team stage-change participation: <strong>{formatShare(share)}</strong></p>
      </div>
    </dialog>
  );
}

export interface LollipopSeries { key: "calls" | "meetings"; name: string; color: string }

/**
 * Completed calls vs meetings held over time: for each interval, one stem and marker per series from zero to its count, set slightly
 * apart so equal and zero values stay distinguishable. Never joined across time. Every interval keeps its markers; only axis labels thin
 * out, and the chart scrolls inside its card when the intervals cannot fit at a readable spacing.
 */
export function LollipopChart({ label, buckets, series, height = 268 }: { label: string; buckets: ActivitySectionData["callsMeetingsOverTime"]; series: LollipopSeries[]; height?: number }) {
  const [frame, size] = useSize<HTMLDivElement>({ width: 560, height });
  if (!buckets.length) return <p className={styles.state} role="status">No intervals in this range.</p>;
  const margin = { left: 40, right: 18, top: 24, bottom: 34 };
  const minStep = 24;
  const width = Math.max(size.width, margin.left + margin.right + minStep * buckets.length);
  const plotW = width - margin.left - margin.right, plotH = height - margin.top - margin.bottom;
  const ticks = axisTicks(Math.max(1, ...buckets.flatMap((b) => [b.calls, b.meetings])));
  const max = ticks.at(-1) ?? 1;
  const step = plotW / buckets.length;
  const x = (i: number) => margin.left + step * (i + 0.5);
  const y = (v: number) => margin.top + (1 - v / max) * plotH;
  const offset = Math.min(6, step / 4);
  const widest = Math.max(...buckets.map((b) => b.label.length)) * 6.4 + 10;
  const every = Math.max(1, Math.ceil(widest / step));
  const showCounts = step >= 30;
  return (
    <div className={styles.chartFrame}>
      <ul className={styles.legend} aria-label={`${label}, series`}>
        {series.map((s) => <li key={s.key}><span className={styles.legendSwatch} style={{ background: s.color, borderRadius: 999 }} aria-hidden="true" />{s.name}</li>)}
      </ul>
      <div ref={frame} className={styles.areaFrame} tabIndex={0} role="region" aria-label={label}>
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className={styles.areaSvg}>
          {ticks.map((tick) => (
            <g key={tick}>
              <line className={styles.gridLine} x1={margin.left} x2={width - margin.right} y1={y(tick)} y2={y(tick)} />
              <text className={styles.axisText} x={margin.left - 6} y={y(tick) + 4} textAnchor="end">{tick}</text>
            </g>
          ))}
          {buckets.map((bucket, i) => (i % every === 0
            ? <text key={`label-${bucket.key}`} className={styles.axisText} x={x(i)} y={height - 10} textAnchor="middle">{bucket.label}</text>
            : null))}
          {buckets.map((bucket, i) => (
            <g key={bucket.key} data-bucket={bucket.key}>
              {series.map((s, j) => {
                const value = bucket[s.key];
                const cx = x(i) + (j === 0 ? -offset : offset);
                return (
                  <g key={s.key} className={styles.lollipop} data-series={s.key}>
                    <line x1={cx} x2={cx} y1={y(0)} y2={y(value)} stroke={s.color} strokeWidth={2} />
                    <circle cx={cx} cy={y(value)} r={4.5} fill={s.color} stroke="var(--nb-card)" strokeWidth={1.5}>
                      <title>{`${s.name}, ${bucket.label}: ${value}`}</title>
                    </circle>
                    {showCounts && value > 0 && <text className={styles.pointText} x={cx} y={y(value) - 9} textAnchor="middle">{value}</text>}
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
      </div>
      <ul className="sr-only" aria-label={`${label}, values`}>
        {buckets.map((bucket) => <li key={bucket.key}>{`${bucket.label}: ${series.map((s) => `${s.name} ${bucket[s.key]}`).join(", ")}`}</li>)}
      </ul>
    </div>
  );
}
