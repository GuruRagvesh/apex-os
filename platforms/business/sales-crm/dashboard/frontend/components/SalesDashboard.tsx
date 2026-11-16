"use client";

import type { DashboardData } from "@apex/sales-crm-shared";
import Chart, { ChartDataPoint } from "@apex/sales-crm-shared/components/Chart";
import styles from "@apex/sales-crm-shared/styles/dashboard.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import TopKpiStrip from "./TopKpiStrip";
import LeadFunnel from "./LeadFunnel";
import TodayActionBoard from "./TodayActionBoard";
import OwnerPerformance from "./OwnerPerformance";
import NeedsAttention from "./NeedsAttention";
import { DashboardLinks, moneyText } from "../lib/dashboard-view";

interface SalesDashboardProps {
  data: DashboardData;
  dashboardType: string;
  links: DashboardLinks;
}

/** The four dashboards are views of the same server payload. Nothing is invented: no quarterly split, no trend. */
export default function SalesDashboard({ data, dashboardType, links }: SalesDashboardProps) {
  const { summary, actionBoard } = data;
  const card = `${ui["ui-card"]} ${styles["analytics-card-sm"]}`;

  const renderSalesDashboard = () => (
    <>
      <TopKpiStrip data={summary} links={links} />
      <div className={`${styles["dash-row"]} ${styles["analytics-tabs-container"]}`}>
        <LeadFunnel data={summary.leadFunnel} />
        <TodayActionBoard data={actionBoard} links={links} />
      </div>
      <div className={styles["dash-row"]}>
        <OwnerPerformance data={data.ownerPerformance} />
        <NeedsAttention data={data.needsAttention} links={links} />
      </div>
    </>
  );

  const renderLeadDashboard = () => {
    const leadData: ChartDataPoint[] = summary.leadFunnel.map((f) => ({ label: f.groupName, value: f.count }));
    const conversionData: ChartDataPoint[] = [
      { label: "New", value: summary.newLeads },
      { label: "Active", value: summary.activeLeads },
      { label: "Converted", value: summary.convertedLeads },
    ];
    return (
      <>
        <div className={`${styles["analytics-flex-gap"]} ${styles["analytics-mb-md"]}`}>
          <div className={card}><h4 className={ui["ui-label"]}>Total Leads</h4><h2 className={styles["dash-kpi-value"]}>{summary.totalLeads}</h2></div>
          <div className={card}><h4 className={ui["ui-label"]}>Active Leads</h4><h2 className={styles["dash-kpi-value"]}>{summary.activeLeads}</h2></div>
          <div className={card}><h4 className={ui["ui-label"]}>New Leads</h4><h2 className={styles["dash-kpi-value"]}>{summary.newLeads}</h2></div>
          <div className={card}><h4 className={ui["ui-label"]}>Conversion</h4><h2 className={styles["dash-kpi-value"]}>{summary.conversionRate}%</h2></div>
        </div>
        <div className={styles["dash-row"]}>
          <div className={`${card} ${styles["analytics-h-350"]}`}><Chart type="column" data={leadData} title="Lead Pipeline" /></div>
          <div className={`${card} ${styles["analytics-h-350"]}`}><Chart type="donut" data={conversionData} title="Lead Status Breakdown" /></div>
        </div>
      </>
    );
  };

  const renderDealsDashboard = () => (
    <div className={`${styles["analytics-flex-gap"]} ${styles["analytics-mb-md"]}`}>
      <div className={card}><h4 className={ui["ui-label"]}>Active Deals</h4><h2 className={styles["dash-kpi-value"]}>{summary.activeDeals.count}</h2></div>
      <div className={card}><h4 className={ui["ui-label"]}>Pipeline Value</h4><h2 className={`${styles["dash-kpi-value"]} ${summary.opportunityValue === null ? styles["dash-hidden"] : ""}`}>{moneyText(summary.opportunityValue)}</h2><span className={styles["dash-kpi-subvalue"]}>{summary.opportunityPipeline} active opps</span></div>
      <div className={card}><h4 className={ui["ui-label"]}>Revenue</h4><h2 className={`${styles["dash-kpi-value"]} ${summary.revenue === null ? styles["dash-hidden"] : ""}`}>{moneyText(summary.revenue)}</h2></div>
      {summary.moneyHidden && <p role="note" className={styles["dash-hidden"]}>Amounts that include deals you do not own are hidden for your access.</p>}
    </div>
  );

  const renderActivityDashboard = () => {
    const activityData: ChartDataPoint[] = [
      { label: "Calls", value: actionBoard.summary.callsDue },
      { label: "Meetings", value: actionBoard.summary.meetingsToday },
      { label: "Follow-ups", value: actionBoard.summary.followupsDue },
    ];
    return (
      <>
        <div className={`${styles["analytics-flex-gap"]} ${styles["analytics-mb-md"]}`}>
          <div className={card}><h4 className={ui["ui-label"]}>Calls Due</h4><h2 className={styles["dash-kpi-value"]}>{actionBoard.summary.callsDue}</h2></div>
          <div className={card}><h4 className={ui["ui-label"]}>Meetings</h4><h2 className={styles["dash-kpi-value"]}>{actionBoard.summary.meetingsToday}</h2></div>
          <div className={card}><h4 className={ui["ui-label"]}>Total Follow-ups</h4><h2 className={styles["dash-kpi-value"]}>{actionBoard.summary.followupsDue}</h2></div>
        </div>
        <div className={styles["dash-row"]}>
          <div className={`${card} ${styles["analytics-h-350"]}`}><Chart type="bar" data={activityData} title="Today's Activity Breakdown" /></div>
          <div className={`${card} ${styles["analytics-h-350"]} ${styles["analytics-overflow-hidden"]}`}><TodayActionBoard data={actionBoard} links={links} /></div>
        </div>
      </>
    );
  };

  return (
    <div className={styles["analytics-view-container"]}>
      {dashboardType === "Sales" && renderSalesDashboard()}
      {dashboardType === "Lead" && renderLeadDashboard()}
      {dashboardType === "Deals" && renderDealsDashboard()}
      {dashboardType === "Activity" && renderActivityDashboard()}
    </div>
  );
}
