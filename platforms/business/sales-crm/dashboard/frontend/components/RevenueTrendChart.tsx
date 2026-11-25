"use client";

import styles from "@apex/sales-crm-shared/styles/dashboard.module.css";
import { moneyText } from "../lib/dashboard-view";

export interface RevenueTrendPoint {
  label: string;
  value: number;
}

interface RevenueTrendChartProps {
  points: RevenueTrendPoint[];
  /** The calendar year the quarters belong to (used in the zero-data message). */
  year: number;
}

/** A "nice" top for the value axis: 1, 2, 5 or 10 times a power of ten that is at least the largest value. */
export function niceAxisMax(max: number): number {
  if (!Number.isFinite(max) || max <= 0) return 0;
  const magnitude = 10 ** Math.floor(Math.log10(max));
  const normalized = max / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

/** Horizontal position of point `index` of `count`, as a percentage of the plot width. One point sits in the middle. */
export function trendX(index: number, count: number): number {
  return count <= 1 ? 50 : (index / (count - 1)) * 100;
}

/**
 * Won revenue by quarter. The plot has a fixed height set in CSS (it never takes its height from the grid or the viewport), the
 * line is drawn in a 0-100 box with non-scaling strokes, and the markers and labels are HTML elements positioned by percentage,
 * so nothing can be stretched or grow the page. With no revenue it shows the empty axes and a plain message, never markers.
 */
export default function RevenueTrendChart({ points, year }: RevenueTrendChartProps) {
  const max = niceAxisMax(Math.max(0, ...points.map((point) => point.value)));
  const empty = points.length === 0 || max === 0;
  const y = (value: number) => (max === 0 ? 0 : Math.min(100, Math.max(0, (value / max) * 100)));
  const polyline = points.map((point, index) => `${trendX(index, points.length)},${100 - y(point.value)}`).join(" ");
  const ticks = empty ? [0] : [0, max / 2, max];

  return (
    <div className={styles["dash-trend"]} role="group" aria-label="Revenue trend by quarter" data-empty={empty ? "true" : "false"}>
      <div className={styles["dash-trend-plot"]}>
        <div className={styles["dash-trend-yaxis"]} aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick} className={styles["dash-trend-ytick"]} style={{ bottom: `${max === 0 ? 0 : (tick / max) * 100}%` }}>{moneyText(tick)}</span>
          ))}
        </div>
        <div className={styles["dash-trend-area"]}>
          <svg className={styles["dash-trend-svg"]} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            {[0, 25, 50, 75, 100].map((line) => (
              <line key={line} x1="0" x2="100" y1={line} y2={line} className={line === 100 ? styles["dash-trend-baseline"] : styles["dash-trend-grid"]} vectorEffect="non-scaling-stroke" />
            ))}
            {!empty && points.length > 1 && <polyline points={polyline} className={styles["dash-trend-line"]} fill="none" vectorEffect="non-scaling-stroke" />}
          </svg>
          {!empty && points.map((point, index) => (
            <span
              key={`${point.label}-${index}`}
              className={styles["dash-trend-dot"]}
              style={{ left: `${trendX(index, points.length)}%`, bottom: `${y(point.value)}%` }}
              title={`${point.label}: ${moneyText(point.value)}`}
            />
          ))}
          {points.map((point, index) => (
            <span key={`x-${point.label}-${index}`} className={styles["dash-trend-xlabel"]} style={{ left: `${trendX(index, points.length)}%` }}>{point.label}</span>
          ))}
          {empty && <p role="note" className={styles["dash-trend-empty"]}>No revenue data for {year}</p>}
        </div>
      </div>
    </div>
  );
}
