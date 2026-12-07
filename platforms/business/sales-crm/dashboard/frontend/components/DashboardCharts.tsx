"use client";

import type { DashboardOverviewData } from "@apex/sales-crm-shared";
import styles from "../styles/sales-analytics.module.css";

/** Sensible axis steps for any maximum: 0–5 for small counts, round steps (10, 25, 50, 100…) for large ones. Never a fixed ceiling. */
export function axisTicks(max: number): number[] {
  if (max <= 5) return [0, 1, 2, 3, 4, 5];
  const rough = max / 5;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((candidate) => candidate >= rough) ?? 10 * power;
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => Math.round(i * step * 100) / 100);
}

/**
 * New Leads over time: every interval of the range in order (empty ones as 0), the exact count on each bar, and a screen-reader list of
 * the same values. When the intervals need more room than the card has, the chart scrolls sideways inside the card, never the page.
 */
export function NewLeadsChart({ buckets }: { buckets: DashboardOverviewData["newLeadsOverTime"] }) {
  if (!buckets.length) return <p className={styles.state} role="status">No intervals in this range.</p>;
  const max = Math.max(1, ...buckets.map((b) => b.count));
  const top = axisTicks(max).at(-1) ?? max;
  return (
    <div className={styles.chartScroll} tabIndex={0} role="region" aria-label="New leads over time chart">
      <ol className={styles.columns} style={{ gridTemplateColumns: `repeat(${buckets.length}, minmax(${buckets.length === 12 ? 72 : 56}px, 1fr))` }} aria-label="New leads per interval">
        {buckets.map((bucket) => (
          <li key={bucket.key} className={styles.column} aria-label={`${bucket.label}: ${bucket.count} new lead${bucket.count === 1 ? "" : "s"}`}>
            <span className={styles.columnValue} aria-hidden="true">{bucket.count}</span>
            <span className={styles.columnTrack} aria-hidden="true"><span className={styles.columnFill} style={{ height: `${(bucket.count / top) * 100}%` }} /></span>
            <span className={styles.columnLabel} aria-hidden="true">{bucket.label}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Stage Changes for the one person shown: one horizontal bar per "Previous → New" pair with the number of unique leads, on an axis that
 * scales to the largest count. Every count is positive (reverse and reopened moves are ordinary pairs; no success colours). Selecting a
 * bar lists those leads.
 */
export function StageTransitionsChart({ rows, onSelect }: { rows: DashboardOverviewData["stageTransitions"]; onSelect: (row: DashboardOverviewData["stageTransitions"][number]) => void }) {
  if (!rows.length) return <p className={styles.state} role="status">No stage changes in this period.</p>;
  const ticks = axisTicks(Math.max(...rows.map((row) => row.leads)));
  const top = ticks.at(-1) ?? 1;
  return (
    <div className={styles.transitions}>
      <div className={styles.transitionAxis} aria-hidden="true">
        <span />
        <span className={styles.transitionTicks}>{ticks.map((tick) => <i key={tick} style={{ left: `${(tick / top) * 100}%` }}>{tick}</i>)}</span>
      </div>
      <ul className={styles.transitionRows} aria-label="Stage changes, unique leads per transition">
        {rows.map((row) => (
          <li key={row.label} className={styles.transitionRow}>
            <button type="button" className={styles.transitionButton} onClick={() => onSelect(row)} aria-label={`${row.previousStage} to ${row.newStage}: ${row.leads} lead${row.leads === 1 ? "" : "s"}. List them`}>
              <span className={styles.transitionLabel}>{row.label}</span>
              <span className={styles.barTrack} aria-hidden="true"><span className={styles.barFill} style={{ width: `${(row.leads / top) * 100}%` }} /></span>
              <span className={styles.num} aria-hidden="true">{row.leads}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
