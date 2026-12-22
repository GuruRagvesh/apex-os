"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import styles from "../styles/sales-analytics.module.css";

/**
 * The blue header every report page opens with (owner 2026-12-09): the "Analytics and Reports" link back to the directory, the report's
 * title, and whatever the report puts under it (filters, a view switch). Every report route renders through ReportPage, so a report
 * added later gets this header without further work.
 */
export default function ReportHero({ title, aside, children, eyebrow }: { title: string; aside?: ReactNode; children?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <header className={styles.hero} data-testid="report-hero">
      <div className={styles.heroTop}>
        <div className={styles.heroTitle}>
          <p className={styles.eyebrow}>{eyebrow ?? <Link href="/sales-crm/analytics" className={styles.link}>Sales Reports</Link>}</p>
          <h1 className={styles.title}>{title}</h1>
        </div>
        {aside}
      </div>
      {children}
    </header>
  );
}
