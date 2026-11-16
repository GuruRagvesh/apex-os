"use client";

import type { DashboardFunnelGroup } from "@apex/sales-crm-shared";
import styles from "@apex/sales-crm-shared/styles/dashboard.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import { AlertTriangle } from "lucide-react";

/** The funnel is a read-only breakdown: the groups span several stages, which the Leads filter cannot express, so rows are not links. */
export default function LeadFunnel({ data }: { data: DashboardFunnelGroup[] }) {
  const maxCount = Math.max(...data.map((d) => d.count), 1); // avoid division by zero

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
            <li key={row.groupName} className={`${styles["dash-funnel-row"]} ${row.isBottleneck ? styles["dash-funnel-row--bottleneck"] : ""}`}>
              <div className={styles["dash-funnel-label"]}>
                <span className={styles["dash-funnel-name"]}>{row.groupName}</span>
                <span className={styles["dash-funnel-meaning"]}>{row.meaning}</span>
              </div>
              <div className={styles["dash-funnel-bar-col"]} aria-hidden="true">
                <div className={styles["dash-funnel-bar"]} style={Object.assign({}, { width: `${(row.count / maxCount) * 100}%`, backgroundColor: row.color })} />
              </div>
              <div className={styles["dash-funnel-count-col"]}>
                <span className={styles["dash-funnel-count"]} style={Object.assign({}, { color: row.color })}>{row.count}</span>
              </div>
              {row.isBottleneck && (
                <div className={styles["dash-funnel-indicator"]} title="Highest stuck count">
                  <AlertTriangle size={16} color="var(--color-warning)" aria-hidden="true" />
                  <span className="sr-only">Bottleneck: the open group with the most leads</span>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
