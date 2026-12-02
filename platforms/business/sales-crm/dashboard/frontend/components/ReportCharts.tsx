"use client";

import type { CSSProperties, ReactNode } from "react";
import { axisTicks } from "./DashboardCharts";
import styles from "../styles/sales-analytics.module.css";

/**
 * Chart primitives for the Leads & Follow-up and Activity reports (2026-12-01). Presentation only: every number arrives aggregated
 * from the server. Each chart has an accessible name, keeps zero values visible, gives the exact value of every mark in a tooltip and in
 * text (never colour alone), and scrolls inside its card (never the page) when it needs more room than the card has.
 */

export interface Series { name: string; values: number[]; color: string }
type Bucket = { key: string; label: string };

const fmt = (value: number, percent?: boolean) => (percent ? `${Number.isInteger(value) ? value : value.toFixed(1)}%` : String(value));

/**
 * A line chart over the buckets. One series shows its exact value at every point; several series show a legend. The Y axis starts at
 * zero (0–100% for percentages). Points carry their values in a tooltip and in the hidden data list.
 */
export function LineChart({ label, buckets, series, percent = false, pointLabels = series.length === 1 }: { label: string; buckets: Bucket[]; series: Series[]; percent?: boolean; pointLabels?: boolean }) {
  if (!buckets.length) return <p className={styles.state} role="status">No intervals in this range.</p>;
  const max = percent ? 100 : axisTicks(Math.max(1, ...series.flatMap((s) => s.values))).at(-1) ?? 1;
  const step = 64, padX = 32, height = 220, top = 24, bottom = 34;
  const width = padX * 2 + step * Math.max(buckets.length - 1, 1);
  const x = (i: number) => padX + (buckets.length === 1 ? step / 2 : i * step);
  const y = (v: number) => top + (1 - v / max) * (height - top - bottom);
  const ticks = percent ? [0, 25, 50, 75, 100] : axisTicks(max);
  return (
    <div className={styles.chartFrame}>
      {series.length > 1 && <Legend items={series.map((s) => ({ label: s.name, color: s.color }))} />}
      <div className={styles.chartScroll} tabIndex={0} role="region" aria-label={label}>
        <svg className={styles.lineSvg} width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
          {ticks.map((tick) => <g key={tick}><line className={styles.gridLine} x1={0} x2={width} y1={y(tick)} y2={y(tick)} /><text className={styles.axisText} x={2} y={y(tick) - 3}>{fmt(tick, percent)}</text></g>)}
          {buckets.map((bucket, i) => <text key={bucket.key} className={styles.axisText} x={x(i)} y={height - 12} textAnchor="middle">{bucket.label}</text>)}
          {series.map((s) => (
            <g key={s.name}>
              <polyline fill="none" stroke={s.color} strokeWidth={2.5} points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
              {s.values.map((v, i) => (
                <g key={i}>
                  <circle cx={x(i)} cy={y(v)} r={4} fill={s.color}><title>{`${s.name}, ${buckets[i].label}: ${fmt(v, percent)}`}</title></circle>
                  {pointLabels && <text className={styles.pointText} x={x(i)} y={y(v) - 8} textAnchor="middle">{fmt(v, percent)}</text>}
                </g>
              ))}
            </g>
          ))}
        </svg>
      </div>
      <DataList label={label} rows={buckets.map((bucket, i) => `${bucket.label}: ${series.map((s) => `${series.length > 1 ? `${s.name} ` : ""}${fmt(s.values[i] ?? 0, percent)}`).join(", ")}`)} />
    </div>
  );
}

/** Columns over the buckets, the exact count above each one (one person's series). */
export function ColumnChart({ label, buckets, values }: { label: string; buckets: Bucket[]; values: number[] }) {
  if (!buckets.length) return <p className={styles.state} role="status">No intervals in this range.</p>;
  const top = axisTicks(Math.max(1, ...values)).at(-1) ?? 1;
  return (
    <div className={styles.chartScroll} tabIndex={0} role="region" aria-label={label}>
      <ol className={styles.columns} style={{ gridTemplateColumns: `repeat(${buckets.length}, minmax(56px, 1fr))` }} aria-label={label}>
        {buckets.map((bucket, i) => (
          <li key={bucket.key} className={styles.column} title={`${bucket.label}: ${values[i] ?? 0}`} aria-label={`${bucket.label}: ${values[i] ?? 0}`}>
            <span className={styles.columnValue} aria-hidden="true">{values[i] ?? 0}</span>
            <span className={styles.columnTrack} aria-hidden="true"><span className={styles.columnFill} style={{ height: `${((values[i] ?? 0) / top) * 100}%` }} /></span>
            <span className={styles.columnLabel} aria-hidden="true">{bucket.label}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export interface BarRow { key: string; label: string; value: number; display?: string; detail?: string }

/**
 * Horizontal bars on a zero-based axis, every row shown (zeros too), the exact value at the end of each bar. With `onSelect` each row is a
 * button (it applies that row, for example as the Owner filter); `percent` draws a 0–100% axis.
 */
export function HorizontalBars({ label, rows, onSelect, percent = false, selectLabel }: { label: string; rows: BarRow[]; onSelect?: (key: string) => void; percent?: boolean; selectLabel?: (row: BarRow) => string }) {
  if (!rows.length) return <p className={styles.state} role="status">No people in this view.</p>;
  const top = percent ? 100 : axisTicks(Math.max(1, ...rows.map((row) => row.value))).at(-1) ?? 1;
  return (
    <ul className={styles.hbars} aria-label={label}>
      {rows.map((row) => {
        const text = row.display ?? fmt(row.value, percent);
        const tip = `${row.label}: ${text}${row.detail ? ` (${row.detail})` : ""}`;
        const body = (
          <>
            <span className={styles.hbarLabel}>{row.label}</span>
            <span className={styles.barTrack} aria-hidden="true"><span className={styles.barFill} style={{ width: `${(row.value / top) * 100}%` }} /></span>
            <span className={styles.hbarValue}>{text}{row.detail ? <small>{row.detail}</small> : null}</span>
          </>
        );
        return (
          <li key={row.key} title={tip}>
            {onSelect
              ? <button type="button" className={styles.hbarRow} onClick={() => onSelect(row.key)} aria-label={selectLabel ? selectLabel(row) : tip}>{body}</button>
              : <div className={styles.hbarRow} aria-label={tip}>{body}</div>}
          </li>
        );
      })}
    </ul>
  );
}

export interface HeatRow { id: string; label: string; counts: number[] }

/**
 * A person-by-column heatmap: every cell shows its exact value (zeros included); a darker shade means more. `warning` uses the
 * neutral / light amber / orange / red scale for work that is due. Wide maps scroll inside their card.
 */
export function Heatmap({ label, rows, columns, tone = "brand", percent = false, onCell, cellLabel }: {
  label: string; rows: HeatRow[]; columns: Bucket[]; tone?: "brand" | "warning"; percent?: boolean;
  onCell?: (row: HeatRow, columnIndex: number) => void; cellLabel?: (row: HeatRow, columnIndex: number) => string;
}) {
  if (!rows.length) return <p className={styles.state} role="status">No people in this view.</p>;
  const max = percent ? 100 : Math.max(0, ...rows.flatMap((row) => row.counts));
  return (
    <div className={styles.tableWrap} tabIndex={0} role="region" aria-label={label}>
      <table className={`${styles.table} ${styles.heatmap}`}>
        <caption className="sr-only">{label}</caption>
        <thead><tr><th scope="col">Person</th>{columns.map((column) => <th key={column.key} scope="col" className={styles.num}>{column.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <th scope="row">{row.label}</th>
              {columns.map((column, index) => {
                const value = row.counts[index] ?? 0;
                const tip = cellLabel ? cellLabel(row, index) : `${row.label}, ${column.label}: ${fmt(value, percent)}`;
                const cls = `${styles.heatCell} ${heatClass(tone, value, max)}`;
                return (
                  <td key={column.key} className={styles.num} title={tip}>
                    {onCell && value > 0
                      ? <button type="button" className={cls} onClick={() => onCell(row, index)} aria-label={tip} style={heatStyle(tone, value, max)}>{fmt(value, percent)}</button>
                      : <span className={cls} aria-label={tip} style={heatStyle(tone, value, max)}>{fmt(value, percent)}</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function heatClass(tone: "brand" | "warning", value: number, max: number) {
  if (value <= 0 || max <= 0) return styles.heatZero;
  if (tone === "brand") return value / max > 0.55 ? styles.heatStrong : "";
  const share = value / max;
  return share <= 1 / 3 ? styles.heatLow : share <= 2 / 3 ? styles.heatMedium : styles.heatHigh;
}

function heatStyle(tone: "brand" | "warning", value: number, max: number): CSSProperties | undefined {
  if (tone !== "brand" || value <= 0 || max <= 0) return undefined;
  return { background: `color-mix(in srgb, var(--nb-series-1) ${Math.round(15 + 75 * (value / max))}%, transparent)` };
}

/** Stacked columns over the buckets: one segment per category, the total above each column, the breakdown in the tooltip. */
export function StackedColumns({ label, buckets, categories, colors }: { label: string; buckets: Array<Bucket & { counts: number[]; total: number }>; categories: Array<{ key: string; label: string }>; colors: string[] }) {
  if (!buckets.length) return <p className={styles.state} role="status">No intervals in this range.</p>;
  const top = axisTicks(Math.max(1, ...buckets.map((b) => b.total))).at(-1) ?? 1;
  return (
    <div className={styles.chartFrame}>
      <Legend items={categories.map((category, i) => ({ label: category.label, color: colors[i] }))} />
      <div className={styles.chartScroll} tabIndex={0} role="region" aria-label={label}>
        <ol className={styles.columns} style={{ gridTemplateColumns: `repeat(${buckets.length}, minmax(56px, 1fr))` }} aria-label={label}>
          {buckets.map((bucket) => {
            const breakdown = categories.map((category, i) => `${category.label} ${bucket.counts[i] ?? 0}`).join(", ");
            return (
              <li key={bucket.key} className={styles.column} title={`${bucket.label}: ${bucket.total} (${breakdown})`} aria-label={`${bucket.label}: ${bucket.total} activities. ${breakdown}`}>
                <span className={styles.columnValue} aria-hidden="true">{bucket.total}</span>
                <span className={`${styles.columnTrack} ${styles.stackTrack}`} aria-hidden="true">
                  {categories.map((category, i) => (bucket.counts[i] ? <span key={category.key} style={{ height: `${(bucket.counts[i] / top) * 100}%`, background: colors[i] }} /> : null))}
                </span>
                <span className={styles.columnLabel} aria-hidden="true">{bucket.label}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

/**
 * 100% stacked vertical bars, one column per person (2026-12-02): six people in view, the rest reached with the sideways scroller
 * inside the card. Each segment is a share of that person's work; the total sits above the column; tooltips give share and raw count.
 */
export function PercentStackedBars({ label, rows, parts, colors }: { label: string; rows: Array<{ id: string; label: string; counts: number[]; total: number }>; parts: Array<{ key: string; label: string }>; colors: string[] }) {
  if (!rows.length) return <p className={styles.state} role="status">No people in this view.</p>;
  return (
    <div className={styles.chartFrame}>
      <Legend items={parts.map((part, i) => ({ label: part.label, color: colors[i] }))} />
      <div className={styles.sixScroll} tabIndex={rows.length > 6 ? 0 : undefined} role="region" aria-label={`${label}, scrollable`}>
        <ul className={styles.sixColumns} aria-label={label}>
          {rows.map((row) => {
            const share = (count: number) => (row.total ? Math.round((count / row.total) * 1000) / 10 : 0);
            const text = row.total ? parts.map((part, i) => `${part.label} ${share(row.counts[i] ?? 0)}% (${row.counts[i] ?? 0})`).join(", ") : "No activity";
            return (
              <li key={row.id} className={styles.column} title={`${row.label}: ${text}`} aria-label={`${row.label}: ${row.total} activities. ${text}`}>
                <span className={styles.columnValue} aria-hidden="true">{row.total}</span>
                <span className={`${styles.columnTrack} ${styles.stackTrack} ${styles.sixTrack}`} aria-hidden="true">
                  {parts.map((part, i) => (row.counts[i] ? <span key={part.key} title={`${part.label}: ${share(row.counts[i])}% (${row.counts[i]})`} style={{ height: `${share(row.counts[i])}%`, background: colors[i] }} /> : null))}
                </span>
                <span className={`${styles.columnLabel} ${styles.sixLabel}`} aria-hidden="true">{row.label}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function Legend({ items }: { items: Array<{ label: string; color: string }> }) {
  return (
    <ul className={styles.legend} aria-label="Legend">
      {items.map((item) => <li key={item.label}><span className={styles.legendSwatch} style={{ background: item.color }} aria-hidden="true" />{item.label}</li>)}
    </ul>
  );
}

function DataList({ label, rows }: { label: string; rows: string[] }) {
  return <ul className="sr-only" aria-label={`${label}, values`}>{rows.map((row) => <li key={row}>{row}</li>)}</ul>;
}

/** Category and source colours: the Night Blue series, then two report accents (never the only signal: legends and values carry text). */
export const CATEGORY_COLORS = ["var(--nb-series-6)", "var(--nb-series-1)", "var(--nb-series-2)", "var(--nb-series-3)", "var(--nb-series-5)", "var(--nb-series-4)", "var(--nb-report-accent-1)", "var(--nb-report-accent-2)"];
export const SOURCE_COLORS = ["var(--nb-series-1)", "var(--nb-series-3)", "var(--nb-series-2)", "var(--nb-report-accent-1)"];
export const LINE_COLORS = ["var(--nb-series-1)", "var(--nb-series-2)", "var(--nb-report-accent-1)", "var(--nb-report-accent-2)", "var(--nb-series-6)"];

export function ChartNote({ children }: { children: ReactNode }) {
  return <p className={styles.cardNote}>{children}</p>;
}
