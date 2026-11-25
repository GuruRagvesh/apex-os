"use client";

import Link from "next/link";
import type { DashboardAttentionItem } from "@apex/sales-crm-shared";
import styles from "@apex/sales-crm-shared/styles/dashboard.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import { AlertTriangle, AlertCircle } from "lucide-react";
import { DashboardLinks, leadHref } from "../lib/dashboard-view";

export default function NeedsAttention({ data, links }: { data: DashboardAttentionItem[]; links: DashboardLinks }) {
  return (
    <div className={ui["ui-card"]}>
      <div className={ui["ui-card-header"]}>
        <div>
          <h3 className={ui["ui-card-title"]}>Needs Attention</h3>
          <span className={ui["ui-card-subtitle"]}>Urgent actions required</span>
        </div>
      </div>
      <div className={ui["ui-card-body"]}>
        <div className={styles["dash-attention-list"]}>
          {data.length === 0 ? (
            <div className={ui["ui-empty-state"]}><p>All caught up! No urgent alerts.</p></div>
          ) : (
            data.map((alert) => {
              const body = (
                <>
                  <div className={ui["ui-notice-icon"]}>{alert.type === "error" ? <AlertCircle size={20} aria-hidden="true" /> : <AlertTriangle size={20} aria-hidden="true" />}</div>
                  <div className={styles["dash-attention-text-col"]}>
                    <span className={styles["dash-attention-title"]}>{alert.title}</span>
                    <span className={styles["dash-attention-instruction"]}>{alert.instruction}</span>
                  </div>
                </>
              );
              const className = `${ui["ui-notice"]} ${ui[`ui-notice-${alert.type}`]} ${styles["dash-attention-item"]}`;
              return links.leads
                ? <Link key={alert.id} href={leadHref(alert.leadId)} className={`${className} ${ui["ui-card-interactive"]} ${styles["dash-kpi-link"]}`} aria-label={`${alert.title}: ${alert.instruction}. Open lead`}>{body}</Link>
                : <div key={alert.id} className={className}>{body}</div>;
            })
          )}
        </div>
      </div>
    </div>
  );
}
