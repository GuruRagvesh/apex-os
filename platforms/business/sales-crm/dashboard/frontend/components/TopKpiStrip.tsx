"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { DashboardSummary } from "@apex/sales-crm-shared";
import styles from "@apex/sales-crm-shared/styles/dashboard.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import { Users, Target, ClipboardList, Handshake, Plus, Percent, Briefcase, DollarSign } from "lucide-react";
import { DashboardLinks, moneyText } from "../lib/dashboard-view";

/** A KPI card is a link only where the person may open the page it leads to; otherwise it is a plain card. */
function Card({ href, className, children, label }: { href: string | null; className: string; children: ReactNode; label: string }) {
  if (!href) return <div className={className}>{children}</div>;
  return <Link href={href} className={`${className} ${styles["dash-kpi-link"]}`} aria-label={label}>{children}</Link>;
}

export default function TopKpiStrip({ data, links }: { data: DashboardSummary; links: DashboardLinks }) {
  const card = `${styles["dash-kpi-card"]} ${ui["ui-card"]}`;
  const interactive = `${card} ${ui["ui-card-interactive"]}`;
  return (
    <>
      <div className={styles["dash-kpi-strip"]}>
        <Card href={links.leads ? "/sales-crm/leads" : null} className={interactive} label={`Total leads: ${data.totalLeads}. Open Leads`}>
          <div className={styles["dash-kpi-header"]}>
            <span className={styles["dash-kpi-title"]}>Total Leads</span>
            <span className={`${styles["dash-kpi-icon"]} ${styles["dash-kpi-icon-primary"]}`}><Users size={20} aria-hidden="true" /></span>
          </div>
          <div className={styles["dash-kpi-body"]}>
            <span className={styles["dash-kpi-value"]}>{data.totalLeads}</span>
          </div>
        </Card>

        <Card href={links.leads ? "/sales-crm/leads" : null} className={interactive} label={`Active leads: ${data.activeLeads}, ${data.activeLeadsPercentage} percent. Open Leads`}>
          <div className={styles["dash-kpi-header"]}>
            <span className={styles["dash-kpi-title"]}>Active Leads</span>
            <span className={`${styles["dash-kpi-icon"]} ${styles["dash-kpi-icon-success"]}`}><Target size={20} aria-hidden="true" /></span>
          </div>
          <div className={`${styles["dash-kpi-body"]} ${styles["dash-kpi-body--row"]}`}>
            <span className={styles["dash-kpi-value"]}>{data.activeLeads}</span>
            <div className={styles["dash-kpi-ring-container"]}>
              <div className={styles["dash-kpi-ring"]} style={Object.assign({}, { background: `conic-gradient(var(--color-success) ${data.activeLeadsPercentage}%, var(--color-border) 0)` })}>
                <div className={styles["dash-kpi-ring-inner"]}>{data.activeLeadsPercentage}%</div>
              </div>
            </div>
          </div>
        </Card>

        <Card href={links.requirements ? "/sales-crm/requirements-sourcing" : null} className={interactive} label={`Requirements: ${data.requirementsCaptured.total}. Open Requirements`}>
          <div className={styles["dash-kpi-header"]}>
            <span className={styles["dash-kpi-title"]}>Requirements</span>
            <span className={`${styles["dash-kpi-icon"]} ${styles["dash-kpi-icon-warning"]}`}><ClipboardList size={20} aria-hidden="true" /></span>
          </div>
          <div className={styles["dash-kpi-body"]}>
            <span className={styles["dash-kpi-value"]}>{data.requirementsCaptured.total}</span>
            <div className={styles["dash-kpi-split"]}>
              <span className={`${ui["ui-badge"]} ${ui["ui-badge-primary"]}`} title="New">{data.requirementsCaptured.new}</span>
              <span className={`${ui["ui-badge"]} ${ui["ui-badge-warning"]}`} title="In Progress">{data.requirementsCaptured.inProgress}</span>
              <span className={`${ui["ui-badge"]} ${ui["ui-badge-success"]}`} title="Converted">{data.requirementsCaptured.converted}</span>
            </div>
          </div>
        </Card>

        <Card href={links.deals ? "/sales-crm/deals" : null} className={interactive} label={`Active deals: ${data.activeDeals.count}. Open Deals`}>
          <div className={styles["dash-kpi-header"]}>
            <span className={styles["dash-kpi-title"]}>Active Deals</span>
            <span className={`${styles["dash-kpi-icon"]} ${styles["dash-kpi-icon-success-soft"]}`}><Handshake size={20} aria-hidden="true" /></span>
          </div>
          <div className={styles["dash-kpi-body"]}>
            <span className={styles["dash-kpi-value"]}>{data.activeDeals.count}</span>
            <span className={styles["dash-kpi-subvalue"]}>{moneyText(data.activeDeals.value)}</span>
          </div>
        </Card>
      </div>

      <div className={`${styles["dash-kpi-strip"]} ${styles["dash-kpi-strip-secondary"]}`}>
        <div className={card}>
          <div className={styles["dash-kpi-header"]}>
            <span className={styles["dash-kpi-title"]}>New Leads</span>
            <span className={`${styles["dash-kpi-icon"]} ${styles["dash-kpi-icon-primary-soft"]}`}><Plus size={20} aria-hidden="true" /></span>
          </div>
          <div className={styles["dash-kpi-body"]}>
            <span className={styles["dash-kpi-value"]}>{data.newLeads}</span>
            <span className={styles["dash-kpi-subvalue"]}>last 7 days</span>
          </div>
        </div>

        <div className={card}>
          <div className={styles["dash-kpi-header"]}>
            <span className={styles["dash-kpi-title"]}>Conversion Rate</span>
            <span className={`${styles["dash-kpi-icon"]} ${styles["dash-kpi-icon-success-soft"]}`}><Percent size={20} aria-hidden="true" /></span>
          </div>
          <div className={styles["dash-kpi-body"]}>
            <span className={styles["dash-kpi-value"]}>{data.conversionRate}%</span>
          </div>
        </div>

        <div className={card}>
          <div className={styles["dash-kpi-header"]}>
            <span className={styles["dash-kpi-title"]}>Pipeline Value</span>
            <span className={`${styles["dash-kpi-icon"]} ${styles["dash-kpi-icon-warning-soft"]}`}><Briefcase size={20} aria-hidden="true" /></span>
          </div>
          <div className={styles["dash-kpi-body"]}>
            <span className={`${styles["dash-kpi-value"]} ${data.opportunityValue === null ? styles["dash-hidden"] : ""}`}>{moneyText(data.opportunityValue)}</span>
            <span className={styles["dash-kpi-subvalue"]}>{data.opportunityPipeline} active opps</span>
          </div>
        </div>

        <div className={card}>
          <div className={styles["dash-kpi-header"]}>
            <span className={styles["dash-kpi-title"]}>Revenue</span>
            <span className={`${styles["dash-kpi-icon"]} ${styles["dash-kpi-icon-success-soft"]}`}><DollarSign size={20} aria-hidden="true" /></span>
          </div>
          <div className={styles["dash-kpi-body"]}>
            <span className={`${styles["dash-kpi-value"]} ${data.revenue === null ? styles["dash-hidden"] : ""}`}>{moneyText(data.revenue)}</span>
          </div>
        </div>
      </div>
    </>
  );
}
