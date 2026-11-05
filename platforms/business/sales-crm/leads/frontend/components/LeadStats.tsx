import { LeadsStatsData } from "../api/lead-calculations";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import { Users, UserCheck, Clock, Award } from "lucide-react";

export type LeadKpiCardKey = "total" | "active" | "pendingFollowups" | "qualified";

interface LeadStatsProps {
  stats: LeadsStatsData;
  /** Which card is the current filter ("total" = none). */
  active?: LeadKpiCardKey;
  /** Clicking a card filters the list to it (source behaviour). */
  onSelect?: (key: LeadKpiCardKey) => void;
}

const CARDS: Array<{ key: LeadKpiCardKey; label: string; tone: string; value: (s: LeadsStatsData) => number; Icon: typeof Users }> = [
  { key: "total", label: "Total Leads", tone: "lead-stat-primary", value: (s) => s.totalLeads, Icon: Users },
  { key: "active", label: "Active Leads", tone: "lead-stat-success", value: (s) => s.activeLeads, Icon: UserCheck },
  { key: "pendingFollowups", label: "Pending Follow-ups", tone: "lead-stat-warning", value: (s) => s.pendingFollowups, Icon: Clock },
  { key: "qualified", label: "Qualified Leads", tone: "lead-stat-info", value: (s) => s.qualifiedLeads, Icon: Award },
];

export default function LeadStats({ stats, active = "total", onSelect }: LeadStatsProps) {
  return (
    <div className={styles["lead-stats-strip"]}>
      {CARDS.map(({ key, label, tone, value, Icon }) => {
        const selected = active === key;
        const body = (
          <div className={ui["ui-card-body"]}>
            <div className={styles["lead-stat-header"]}>
              <h3 className={ui["ui-card-subtitle"]}>{label}</h3>
              <Icon className={styles["lead-stat-icon"]} size={20} aria-hidden="true" />
            </div>
            <p className={styles["lead-stat-value"]}>{value(stats)}</p>
          </div>
        );
        const className = `${ui["ui-card"]} ${styles["lead-stat-card"]} ${styles[tone]} ${selected && key !== "total" ? styles["lead-stat-selected"] : ""}`;
        return onSelect ? (
          <button key={key} type="button" className={`${className} ${styles["lead-stat-button"]}`} aria-pressed={selected} onClick={() => onSelect(key)}>
            {body}
          </button>
        ) : (
          <div key={key} className={className}>{body}</div>
        );
      })}
    </div>
  );
}
