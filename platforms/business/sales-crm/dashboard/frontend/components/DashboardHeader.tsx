"use client";

import styles from "@apex/sales-crm-shared/styles/dashboard.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import type { DashboardMode, DashboardRange } from "@apex/sales-crm-shared";
import { RefreshCw, Plus } from "lucide-react";

interface DashboardHeaderProps {
  /** Whether the person's Sales CRM scope reaches beyond their own leads (from the entitlement, never a role name). */
  canSeeTeam: boolean;
  dashboardMode: DashboardMode;
  setDashboardMode: (mode: DashboardMode) => void;
  dateRange: DashboardRange;
  setDateRange: (range: DashboardRange) => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  onQuickAdd: () => void;
  dashboardType: string;
  setDashboardType: (type: string) => void;
  onExport: () => void;
  onShare: () => void;
  canExport: boolean;
}

export default function DashboardHeader({ canSeeTeam, dashboardMode, setDashboardMode, dateRange, setDateRange, onRefresh, isRefreshing, onQuickAdd, dashboardType, setDashboardType, onExport, onShare, canExport }: DashboardHeaderProps) {
  return (
    <div className={styles["dash-header-actions"]}>
      <div className={styles["dash-header-left"]}>
        {canSeeTeam && (
          <div role="group" aria-label="Dashboard scope" className={styles["dash-segmented-switch"]}>
            <button type="button" className={dashboardMode === "personal" ? styles["dash-segmented-active"] : ""} aria-pressed={dashboardMode === "personal"} onClick={() => setDashboardMode("personal")}>Personal</button>
            <button type="button" className={dashboardMode === "team" ? styles["dash-segmented-active"] : ""} aria-pressed={dashboardMode === "team"} onClick={() => setDashboardMode("team")}>Team</button>
          </div>
        )}
      </div>

      <div className={styles["dash-header-right"]}>
        <select aria-label="Dashboard type" className={`${ui["ui-input"]} ${styles["analytics-w-200"]}`} value={dashboardType} onChange={(e) => setDashboardType(e.target.value)}>
          <option value="Sales">Sales Dashboard</option>
          <option value="Lead">Lead Dashboard</option>
          <option value="Deals">Deals Dashboard</option>
          <option value="Activity">Activity Dashboard</option>
        </select>

        <select aria-label="Reporting period" className={`${ui["ui-input"]} ${styles["dash-date-select"]}`} value={dateRange} onChange={(e) => setDateRange(e.target.value as DashboardRange)}>
          <option value="today">Today</option>
          <option value="week">This Week</option>
          <option value="month">This Month</option>
          <option value="all">All Time</option>
        </select>

        <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${ui["ui-btn-sm"]}`} onClick={onExport} disabled={!canExport}>Export</button>
        <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${ui["ui-btn-sm"]}`} onClick={onShare} disabled={!canExport}>Share</button>

        <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${ui["ui-btn-sm"]}`} onClick={onRefresh} disabled={isRefreshing} title="Refresh Data" aria-label="Refresh data">
          <RefreshCw size={16} className={isRefreshing ? "animate-spin" : ""} aria-hidden="true" />
        </button>

        <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${ui["ui-btn-sm"]}`} onClick={onQuickAdd}><Plus size={16} aria-hidden="true" /> Quick Add</button>
      </div>
    </div>
  );
}
