"use client";

import Link from "next/link";
import { useRef, type ReactNode } from "react";
import { formatMoney } from "@apex/sales-crm-shared/lib/crm-format";
import { InHero } from "./HeroSlot";
import { DownloadReportButton } from "./DownloadReportButton";
import { tableFromElement, type ExportTable } from "../lib/table-export";
import styles from "../styles/sales-analytics.module.css";

/** Presentation-only building blocks of the unified Dashboard. Every number arrives calculated from the server. */

export interface KpiItem {
  key: string;
  label: string;
  value: ReactNode;
  hint?: string;
  /** An operational page that lists exactly these records (the destination applies the person's scope again). */
  href?: string;
  /** Opens the records behind the figure in place (a record list), when there is no operational page for them. */
  onOpen?: () => void;
  alert?: boolean;
}

/** A section's KPI cards. On the report viewers' Dashboard they are drawn inside the hero (see HeroSlot); elsewhere in place. */
/** `seven` / `eight`: that many equal columns on a wide container (one row), wrapping below the container breakpoint. */
type KpiLayout = "default" | "seven" | "eight";
const LAYOUT_CLASS: Record<KpiLayout, string> = { default: "", seven: styles.kpisSeven, eight: styles.kpisEight };

export function KpiStrip({ items, label, layout = "default" }: { items: KpiItem[]; label: string; layout?: KpiLayout }) {
  return <InHero><KpiCards items={items} label={label} layout={layout} /></InHero>;
}

export function KpiCards({ items, label, layout }: { items: KpiItem[]; label: string; layout: KpiLayout }) {
  return (
    <section className={`${styles.kpis} ${LAYOUT_CLASS[layout] ?? ""}`} aria-label={label}>
      {items.map((item) => {
        const body = (
          <>
            <span className={styles.kpiLabel}>{item.label}</span>
            <strong className={styles.kpiValue}>{item.value}</strong>
            {item.hint ? <span className={styles.kpiHint}>{item.hint}</span> : null}
          </>
        );
        const className = `${styles.kpi} ${item.alert ? styles.kpiAlert : ""}`;
        if (item.onOpen) return <button key={item.key} type="button" className={className} data-kpi={item.key} onClick={item.onOpen} aria-label={`${item.label}: ${typeof item.value === "string" || typeof item.value === "number" ? item.value : ""}. Show the records`}>{body}</button>;
        return item.href ? (
          <Link key={item.key} href={item.href} className={className} data-kpi={item.key} aria-label={typeof item.value === "string" || typeof item.value === "number" ? `${item.label}: ${item.value}. Open the records` : `${item.label}. Open the records`}>{body}</Link>
        ) : (
          <div key={item.key} className={className} data-kpi={item.key}>{body}</div>
        );
      })}
    </section>
  );
}

/**
 * A report card. `note` is a visible sentence under the heading; `description` is the same kind of definition kept out of sight: it is
 * the heading's hover tooltip and the card's accessible description, for cards that keep their face clean (Leads & Follow-up).
 */
/**
 * `download` (owner, 22 Dec 2026): adds a Download button (Excel or CSV). "table" reads the card's table as shown, so the
 * filters on screen apply; a function builds the rows itself (charts, or lists that load every row).
 */
export type CardDownload = "table" | (() => ExportTable | null | Promise<ExportTable | null>);
export function Card({ title, note, description, actions, wide, children, id, download }: { title: string; note?: string; description?: string; actions?: ReactNode; wide?: boolean; children: ReactNode; id?: string; download?: CardDownload }) {
  const sectionRef = useRef<HTMLElement>(null);
  const headingId = id ?? `card-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const descriptionId = description ? `${headingId}-description` : undefined;
  return (
    <section ref={sectionRef} className={`${styles.card} ${wide ? styles.wide : ""}`} aria-labelledby={headingId} aria-describedby={descriptionId}>
      <div className={styles.cardHead}>
        <h3 id={headingId} title={description}>{title}</h3>
        {actions}
        {download && <DownloadReportButton title={title} getTable={download === "table" ? () => tableFromElement(sectionRef.current, title) : download} />}
      </div>
      {description ? <p id={descriptionId} className="sr-only">{description}</p> : null}
      {note ? <p className={styles.cardNote}>{note}</p> : null}
      {children}
    </section>
  );
}

export interface Column<T> {
  key: string;
  label: string;
  numeric?: boolean;
  render: (row: T) => ReactNode;
}

export function DataTable<T>({ rows, columns, empty, caption, rowKey }: { rows: T[]; columns: Column<T>[]; empty: string; caption: string; rowKey: (row: T, index: number) => string }) {
  if (!rows.length) return <p className={styles.state} role="status">{empty}</p>;
  return (
    <div className={styles.tableWrap} tabIndex={0} role="region" aria-label={caption}>
      <table className={styles.table}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>{columns.map((column) => <th key={column.key} scope="col" className={column.numeric ? styles.num : undefined}>{column.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={rowKey(row, index)}>
              {columns.map((column) => <td key={column.key} className={column.numeric ? styles.num : undefined}>{column.render(row)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Horizontal bars for a ranked list; the widest value fills the track. Each row may open its records. */
export function BarList({ rows, empty, label, onSelect }: { rows: Array<{ key: string; label: string; value: number; href?: string }>; empty: string; label: string; onSelect?: (key: string) => void }) {
  if (!rows.length || rows.every((row) => row.value === 0)) return <p className={styles.state} role="status">{empty}</p>;
  const max = Math.max(...rows.map((row) => row.value), 1);
  return (
    <ul className={styles.bars} aria-label={label} role="list">
      {rows.map((row) => (
        <li key={row.key} className={styles.barRow}>
          {onSelect ? <button type="button" className={styles.link} onClick={() => onSelect(row.key)} aria-label={`Show only ${row.label}`}>{row.label}</button> : row.href ? <Link href={row.href} className={styles.link}>{row.label}</Link> : <span>{row.label}</span>}
          <span className={styles.barTrack} aria-hidden="true"><span className={styles.barFill} style={{ width: `${(row.value / max) * 100}%` }} /></span>
          <span className={styles.num}>{row.value}</span>
        </li>
      ))}
    </ul>
  );
}

/** Money as the server sent it: `null` is an amount this person may not see and reads "Hidden", never ₹0. */
export function Money({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined) return <span className={styles.hidden}>Hidden</span>;
  return <>{formatMoney(value)}</>;
}

export function GroupByControl({ value, onChange, label }: { value: "day" | "week" | "month"; onChange: (value: "day" | "week" | "month") => void; label: string }) {
  return (
    <div role="group" aria-label={label} className={styles.segment}>
      {(["day", "week", "month"] as const).map((option) => (
        <button key={option} type="button" aria-pressed={value === option} onClick={() => onChange(option)}>By {option[0].toUpperCase()}{option.slice(1)}</button>
      ))}
    </div>
  );
}

export function SectionGrid({ children }: { children: ReactNode }) {
  return <div className={styles.grid}>{children}</div>;
}

export const percent = (value: number) => `${value}%`;

/** A person's name that narrows the whole Dashboard to them (filter bar holders only); plain text otherwise or for "Unassigned". */
export function PersonCell({ id, name, onPerson }: { id: string; name: string; onPerson?: (personId: string) => void }) {
  if (!onPerson || id.startsWith("__") || id === "unassigned") return <>{name}</>;
  return <button type="button" className={styles.link} onClick={() => onPerson(id)} aria-label={`Show only ${name}`}>{name}</button>;
}

/** A company name that applies it as the Company / Lead filter (filter bar holders only). The key is the canonical company key. */
export function CompanyCell({ companyKey, name, onCompany }: { companyKey: string; name: string; onCompany?: (companyKey: string) => void }) {
  if (!onCompany || !companyKey) return <>{name}</>;
  return <button type="button" className={styles.link} onClick={() => onCompany(companyKey)} aria-label={`Show only ${name}`}>{name}</button>;
}
