"use client";

import { Select } from "@apex/shared-ui";
import { useId } from "react";
import type { CompanyMetric, RequirementsClientsSectionData } from "@apex/sales-crm-shared";
import { formatMoney } from "@apex/sales-crm-shared/lib/crm-format";
import styles from "../styles/sales-analytics.module.css";

type CompanyRow = RequirementsClientsSectionData["companies"][number];
const LABELS: Record<CompanyMetric, string> = { leads: "Leads", requirements: "Requirements", pipeline: "Open pipeline", revenue: "Won revenue" };

/** The selected measure of one company: a count, an amount, or null for an amount hidden from this viewer. */
export function companyValue(row: CompanyRow, metric: CompanyMetric): number | null {
  if (metric === "leads") return row.leadCount;
  if (metric === "requirements") return row.requirementsCount;
  const money = metric === "pipeline" ? row.pipelineValue : row.revenueAdded;
  return money === undefined ? null : money;
}

/**
 * The companies the table and chart show: with "Include companies with zero activity/value" off, a company whose selected measure is
 * zero is left out. Hidden amounts are never treated as zero, so they never reveal or rank anything. Highest first, then name A-Z.
 */
export function visibleCompanies(rows: CompanyRow[], metric: CompanyMetric, includeZero: boolean): CompanyRow[] {
  return rows
    .filter((row) => includeZero || companyValue(row, metric) !== 0)
    .sort((a, b) => (companyValue(b, metric) ?? -1) - (companyValue(a, metric) ?? -1) || a.companyName.localeCompare(b.companyName));
}

/**
 * Company Analytics (Requirements & Clients). Leads and Requirements for everyone in the section; Open pipeline and Won revenue only
 * when the server included money (people who may open Revenue), so a Team Lead never has a financial measure to choose or draw.
 * Clicking a company applies it as the Dashboard's Company / Lead filter.
 */
export default function CompanyAnalyticsChart({ rows, moneyIncluded, metric, includeZero, onMetric, onIncludeZero, onCompany }: {
  rows: CompanyRow[];
  moneyIncluded: boolean;
  metric: CompanyMetric;
  includeZero: boolean;
  onMetric: (metric: CompanyMetric) => void;
  onIncludeZero: (value: boolean) => void;
  onCompany: (companyKey: string) => void;
}) {
  const switchId = useId();
  const options: CompanyMetric[] = moneyIncluded ? ["leads", "requirements", "pipeline", "revenue"] : ["leads", "requirements"];
  const active = options.includes(metric) ? metric : "leads";
  const shown = visibleCompanies(rows, active, includeZero).slice(0, 15);
  const max = Math.max(1, ...shown.map((row) => companyValue(row, active) ?? 0));
  const money = active === "pipeline" || active === "revenue";
  return (
    <div className={styles.companyChart}>
      <div className={styles.cardHead}>
        <label className={styles.inlineField}>
          Measure
          <Select triggerClassName="min-h-[34px] rounded-[var(--nb-radius-control)] border border-[color:var(--nb-line)] bg-[var(--nb-card)] px-2 py-1 text-[color:var(--nb-text)]" value={active} onChange={(event) => onMetric(event.target.value as CompanyMetric)}>
            {options.map((option) => <option key={option} value={option}>{LABELS[option]}</option>)}
          </Select>
        </label>
        <label className={styles.inlineField} htmlFor={switchId}>
          <input id={switchId} type="checkbox" role="switch" checked={includeZero} aria-checked={includeZero} onChange={(event) => onIncludeZero(event.target.checked)} />
          Include companies with zero activity/value
        </label>
      </div>
      {shown.length === 0 ? (
        <p role="status" className={styles.state}>{includeZero ? "No companies match these filters." : "No company has a non-zero value for this measure. Turn on the zero-value option to list them."}</p>
      ) : (
        <ul className={styles.bars} aria-label={`Companies by ${LABELS[active].toLowerCase()}`} role="list">
          {shown.map((row) => {
            const value = companyValue(row, active);
            const text = value === null ? "Hidden" : money ? formatMoney(value) : String(value);
            return (
              <li key={row.companyKey} className={styles.barRow}>
                <button type="button" className={styles.link} onClick={() => onCompany(row.companyKey)} aria-label={`Show only ${row.companyName}: ${LABELS[active]} ${text}`}>{row.companyName}</button>
                <span className={styles.barTrack} aria-hidden="true"><span className={styles.barFill} style={{ width: `${((value ?? 0) / max) * 100}%` }} /></span>
                <span className={value === null ? styles.hidden : styles.num}>{text}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
