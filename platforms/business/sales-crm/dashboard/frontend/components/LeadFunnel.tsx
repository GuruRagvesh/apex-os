"use client";

import type { DashboardFunnelGroup } from "@apex/sales-crm-shared";
import Link from "next/link";
import styles from "@apex/sales-crm-shared/styles/dashboard.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import { AlertTriangle } from "lucide-react";
import { funnelHref } from "../lib/dashboard-view";

export default function LeadFunnel({ data, canOpenLeads }: { data: DashboardFunnelGroup[]; canOpenLeads: boolean }) {
  const maxCount = Math.max(...data.map((d) => d.count), 1); // avoid division by zero

  const rowContents = (row: DashboardFunnelGroup) => (
    <>
      <div className={styles["dash-funnel-label"]}>
        <span className={styles["dash-funnel-name"]}>{row.groupName}</span>
        <span className={styles["dash-funnel-meaning"]}>{row.meaning}</span>
      </div>
      <div className={styles["dash-funnel-bar-col"]} aria-hidden="true">
        <div className={styles["dash-funnel-bar"]} style={{ width: `${(row.count / maxCount) * 100}%`, backgroundColor: row.color }} />
      </div>
      <div className={styles["dash-funnel-count-col"]}>
        <span className={styles["dash-funnel-count"]} style={{ color: row.color }}>{row.count}</span>
      </div>
      {row.isBottleneck && (
        <div className={styles["dash-funnel-indicator"]} title="Highest stuck count">
          <AlertTriangle size={16} color="var(--color-warning)" aria-hidden="true" />
          <span className="sr-only">Bottleneck: the open group with the most leads</span>
        </div>
      )}
    </>
  );

  return (
    <div className={ui["ui-card"]}>
      <div className={ui["ui-card-header"]}>
        <div>
          <h3 className={ui["ui-card-title"]}>Lead Funnel</h3>
          <span className={ui["ui-card-subtitle"]}>Distribution across stages</span>
        </div>
      </div>
      <div className={ui["ui-card-body"]}>
        <ul className={styles["dash-funnel"]} aria-label="Lead funnel" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {data.map((row) => (
            <li key={row.groupName}>
              {canOpenLeads ? (
                <Link
                  href={funnelHref(row.stages)}
                  className={`${styles["dash-funnel-row"]} ${styles["dash-funnel-row--link"]} ${row.isBottleneck ? styles["dash-funnel-row--bottleneck"] : ""}`}
                  aria-label={`${row.groupName}: ${row.count} lead${row.count === 1 ? "" : "s"}`}
                >
                  {rowContents(row)}
                </Link>
              ) : (
                <div className={`${styles["dash-funnel-row"]} ${row.isBottleneck ? styles["dash-funnel-row--bottleneck"] : ""}`}>
                  {rowContents(row)}
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
