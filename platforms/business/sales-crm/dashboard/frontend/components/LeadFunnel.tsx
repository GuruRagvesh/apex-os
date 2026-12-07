"use client";

import type { DashboardFunnelGroup } from "@apex/sales-crm-shared";
import Link from "next/link";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import { AlertTriangle } from "lucide-react";
import { funnelHref } from "../lib/dashboard-view";
import styles from "../styles/sales-analytics.module.css";

/** Blue shades, pale at the wide top to deep at the tip (2026-12-02). Longer funnels reuse the deepest shade. */
const FUNNEL_BLUES = ["#BFD3F7", "#9DBAF2", "#7AA0EA", "#5F8BE3", "#4A78DA", "#3461C8", "#2447B8"];

const share = (count: number, total: number) => (total > 0 ? Math.round((count / total) * 1000) / 10 : 0);

/**
 * The Lead Funnel as an inverted triangle (2026-12-02): one band per stage group, every band the same height and narrowing evenly to a
 * point, so the shape stays a funnel whatever the counts are. The numbers sit beside each band: the group, its meaning, the count and
 * its share of all leads in the funnel. A band opens Leads filtered to its stages; the open group with the most leads is flagged.
 */
export default function LeadFunnel({ data, canOpenLeads }: { data: DashboardFunnelGroup[]; canOpenLeads: boolean }) {
  const total = data.reduce((sum, row) => sum + row.count, 0);
  const steps = Math.max(data.length, 1);
  const inset = (index: number) => (index / steps) * 50; // % inset on each side at a band edge; the last band ends at a point

  const rowContents = (row: DashboardFunnelGroup, index: number) => {
    const top = inset(index);
    const bottom = inset(index + 1);
    return (
      <>
        <span className={styles.funnelBandCol} aria-hidden="true">
          <span
            className={styles.funnelBand}
            style={{
              background: FUNNEL_BLUES[Math.min(index, FUNNEL_BLUES.length - 1)],
              clipPath: `polygon(${top}% 0, ${100 - top}% 0, ${100 - bottom}% 100%, ${bottom}% 100%)`,
            }}
          />
        </span>
        <span className={styles.funnelLabel}>
          <span className={styles.funnelName}>
            {row.groupName}
            {row.isBottleneck && (
              <span className={styles.funnelFlag} title="Highest stuck count">
                <AlertTriangle size={14} color="var(--color-warning)" aria-hidden="true" />
                <span className="sr-only">Bottleneck: the open group with the most leads</span>
              </span>
            )}
          </span>
          <span className={styles.funnelMeaning}>{row.meaning}</span>
        </span>
        <span className={styles.funnelFigures}>
          <span className={styles.funnelCount}>{row.count.toLocaleString("en-IN")}</span>
          <span className={styles.funnelShare}>{share(row.count, total)}%</span>
        </span>
      </>
    );
  };

  return (
    <div className={ui["ui-card"]}>
      <div className={ui["ui-card-header"]}>
        <div>
          <h3 className={ui["ui-card-title"]}>Lead Funnel</h3>
          <span className={ui["ui-card-subtitle"]}>Distribution across stages</span>
        </div>
      </div>
      <div className={ui["ui-card-body"]}>
        <ul className={styles.funnel} aria-label="Lead funnel">
          {data.map((row, index) => {
            const label = `${row.groupName}: ${row.count} lead${row.count === 1 ? "" : "s"}, ${share(row.count, total)}% of the funnel`;
            return (
              <li key={row.groupName} data-testid="funnel-row">
                {canOpenLeads ? (
                  <Link href={funnelHref(row.stages)} className={`${styles.funnelRow} ${styles.funnelRowLink}`} aria-label={label}>
                    {rowContents(row, index)}
                  </Link>
                ) : (
                  <div className={styles.funnelRow} aria-label={label}>
                    {rowContents(row, index)}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
