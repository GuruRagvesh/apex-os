"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { leadRecordHref } from "../../lib/lead-reports";
import styles from "../../styles/lead-reports.module.css";

export interface ReportColumn<T> { key: string; label: string; numeric?: boolean; render: (row: T) => ReactNode }

/**
 * One table: aligned headers, numeric columns right-aligned, a single horizontal scroll container when it is wider than the page
 * (never its own vertical scroll), and an optional totals row. With no rows the headers still show, with the empty message under them
 * (owner 2026-12-10: the table's columns are visible even when the period has nothing).
 */
export function ReportTable<T>({ caption, columns, rows, rowKey, empty, footer }: {
  caption: string;
  columns: ReportColumn<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string;
  empty: string;
  footer?: ReactNode;
}) {
  return (
    <div className={styles.tableScroll} role="region" aria-label={caption} tabIndex={0}>
      <table className={styles.table}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>{columns.map((column) => <th key={column.key} scope="col" className={column.numeric ? styles.num : undefined}>{column.label}</th>)}</tr>
        </thead>
        <tbody>
          {!rows.length && (
            <tr><td colSpan={columns.length} className={styles.state} role="status">{empty}</td></tr>
          )}
          {rows.map((row, index) => (
            <tr key={rowKey(row, index)}>
              {columns.map((column) => <td key={column.key} className={column.numeric ? styles.num : undefined}>{column.render(row)}</td>)}
            </tr>
          ))}
        </tbody>
        {footer && rows.length ? <tfoot>{footer}</tfoot> : null}
      </table>
    </div>
  );
}

/** A count that opens its records. Zero has no records behind it, so it is plain text. */
export function CountButton({ value, label, onOpen }: { value: number | null | undefined; label: string; onOpen: () => void }) {
  if (value === null || value === undefined) return <span className={styles.unavailable}>Unavailable</span>;
  if (!value) return <span className={styles.zero}>0</span>;
  return (
    <button type="button" className={styles.count} onClick={onOpen} aria-label={`${value} ${label}`} aria-haspopup="dialog">
      {value.toLocaleString("en-IN")}
    </button>
  );
}

/** The POC name, linked to that exact lead when the viewer may open Leads. */
export function LeadName({ leadId, name, canOpen }: { leadId: string; name: string; canOpen: boolean }) {
  return canOpen ? <Link className={styles.leadLink} href={leadRecordHref(leadId)}>{name}</Link> : <span>{name}</span>;
}

export function Pager({ total, offset, pageSize, onOffset, label }: { total: number; offset: number; pageSize: number; onOffset: (offset: number) => void; label: string }) {
  if (total <= pageSize) return null;
  return (
    <nav className={styles.pager} aria-label={`${label} pages`}>
      <span>{offset + 1}–{Math.min(offset + pageSize, total)} of {total.toLocaleString("en-IN")}</span>
      <button type="button" className={styles.secondary} disabled={offset === 0} onClick={() => onOffset(Math.max(0, offset - pageSize))}>Previous</button>
      <button type="button" className={styles.secondary} disabled={offset + pageSize >= total} onClick={() => onOffset(offset + pageSize)}>Next</button>
    </nav>
  );
}
