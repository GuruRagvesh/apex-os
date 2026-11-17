"use client";

import styles from "../styles/analytics-production.module.css";
import type { AnalyticsMode } from "../lib/analytics-view";

export function CardState({ message }: { message: string }) {
  return <div className={styles.cardState}>{message}</div>;
}
export function SkeletonGrid() {
  return (
    <div className={styles.skeletonGrid} aria-label="Loading analytics">
      {Array.from({ length: 7 }, (_, index) => (
        <div className={styles.skeleton} key={index} />
      ))}
    </div>
  );
}
export function KpiCard({
  label,
  value,
  description,
}: {
  label: string;
  value: string | number;
  description: string;
}) {
  return (
    <article className={styles.kpiCard}>
      <span>{label}</span>
      <strong>{value}</strong>
      <p>{description}</p>
    </article>
  );
}

export function AnalyticsModeToggle({
  value,
  onChange,
  label,
}: {
  value: AnalyticsMode;
  onChange: (value: AnalyticsMode) => void;
  label: string;
}) {
  return (
    <div className={styles.analyticsModeBar}>
      <div>
        <strong>{label}</strong>
        <span>Switch between decision-ready numbers and visual patterns.</span>
      </div>
      <div className={styles.analyticsModeToggle} aria-label={`${label} view`}>
        {(["numbers", "graphs"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={value === mode}
            onClick={() => onChange(mode)}
          >
            {mode === "numbers" ? "Numbers" : "Graphs"}
          </button>
        ))}
      </div>
    </div>
  );
}


export function Legend({
  items,
}: {
  items: Array<{ label: string; color: string; line?: boolean }>;
}) {
  return (
    <div className={styles.legend} aria-label="Chart legend">
      <span className={styles.legendTitle}>Measure</span>
      {items.map((item) => (
        <span key={item.label} className={styles.legendItem}>
          <i
            className={item.line ? styles.legendLine : styles.legendDot}
            style={{ backgroundColor: item.color }}
          />
          {item.label}
        </span>
      ))}
    </div>
  );
}
