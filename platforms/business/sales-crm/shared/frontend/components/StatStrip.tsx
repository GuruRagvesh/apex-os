import type { ComponentType, ReactNode } from "react";
import styles from "../styles/stat-strip.module.css";
import ui from "../styles/primitives.module.css";

export type StatTone = "primary" | "success" | "warning" | "info";

export interface StatItem {
  key: string;
  label: string;
  /** A figure, or `null` while it is unknown (shown as an en dash). */
  value: number | string | null;
  tone?: StatTone;
  Icon?: ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
}

interface StatStripProps {
  items: StatItem[];
  /** Accessible name of the group. */
  label: string;
  /** Which card is the current filter. */
  active?: string;
  /** Clicking a card selects it (a real button, so it is reachable by keyboard). Omit for a read-only strip. */
  onSelect?: (key: string) => void;
}

/**
 * The stat strip the Clients and Trainers screens share (the same look as the Leads KPI cards). Cards are written
 * as text first: label and figure are always rendered, the icon and colour only decorate.
 */
export default function StatStrip({ items, label, active, onSelect }: StatStripProps): ReactNode {
  return (
    <div className={styles["crm-stat-strip"]} role="group" aria-label={label}>
      {items.map(({ key, label: itemLabel, value, tone = "primary", Icon }) => {
        const selected = active === key;
        const body = (
          <div className={ui["ui-card-body"]}>
            <div className={styles["crm-stat-header"]}>
              <h3 className={styles["crm-stat-label"]}>{itemLabel}</h3>
              {Icon && <Icon className={styles["crm-stat-icon"]} size={20} aria-hidden="true" />}
            </div>
            <p className={styles["crm-stat-value"]}>{value === null || value === undefined ? "–" : value}</p>
          </div>
        );
        const className = `${ui["ui-card"]} ${styles["crm-stat-card"]} ${styles[`crm-stat-${tone}`]} ${selected ? styles["crm-stat-selected"] : ""}`;
        return onSelect ? (
          <button key={key} type="button" className={`${className} ${styles["crm-stat-button"]}`} aria-pressed={selected} onClick={() => onSelect(key)}>
            {body}
          </button>
        ) : (
          <div key={key} className={className}>{body}</div>
        );
      })}
    </div>
  );
}
