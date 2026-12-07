"use client";

import Link from "next/link";
import { useEffect, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ForbiddenPanel } from "@apex/sales-crm-shared";
import { useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import { dashboardAccess } from "../lib/dashboard-access";
import { analyticsSectionHref, isAnalyticsSectionPath, legacyAnalyticsTarget } from "../lib/dashboard-url";
import { ANALYTICS_SECTION_CATALOGUE, REPORT_CATALOGUE } from "../lib/report-catalogue";
import styles from "../styles/sales-analytics.module.css";
import team from "../styles/team-dashboard.module.css";

const STATUS_NOTE: Record<string, string> = { ready: "", partial: "Partly available", pending: "Definition pending" };

/**
 * `/sales-crm/analytics` (2026-12-07): the Analytics and Reports catalogue. It lists the analytic pages the person may open (from their
 * entitlement, as the server decides) and the 13 reports. An old `?view=` address moves to the matching page. People without
 * `dashboard.analytics.view` see the forbidden notice (the shell already hides the menu entry from them).
 */
export default function AnalyticsCatalogue() {
  const router = useRouter();
  const params = useSearchParams();
  const entitlement = useSalesCrmAccess((state) => state.entitlement);
  const access = useMemo(() => dashboardAccess(entitlement && { ...entitlement, actions: entitlement.actions.includes("dashboard.reports.view") ? entitlement.actions : [] }), [entitlement]);
  const legacy = access.filters ? legacyAnalyticsTarget(params) : null;
  useEffect(() => { if (legacy) router.replace(legacy); }, [legacy, router]);

  if (!access.filters) {
    return <main className={styles.workspace}><ForbiddenPanel title="Analytics and Reports is not part of your Sales CRM access" message="Your Dashboard shows your own work. Ask an administrator if you need the team reports." /></main>;
  }
  if (legacy) return <div role="status" aria-live="polite" className="p-6 text-sm">Opening the report…</div>;
  const sections = ANALYTICS_SECTION_CATALOGUE.filter((item) => isAnalyticsSectionPath(item.section) && access.sections.includes(item.section));

  return (
    <main className={styles.workspace}>
      <header className={styles.hero}>
        <div className={styles.heroTop}>
          <div className={styles.heroTitle}>
            <p className={styles.eyebrow}>Sales CRM</p>
            <h1 className={styles.title}>Analytics and Reports</h1>
            <p className={styles.asOf}>Every figure is limited to the people and leads your access covers.</p>
          </div>
        </div>
      </header>
      <h2 className={team.groupTitle}>Analytics</h2>
      <nav aria-label="Analytics pages" className={team.catalogue}>
        {sections.map((item) => (
          <Link key={item.section} className={team.tile} href={analyticsSectionHref(item.section as Parameters<typeof analyticsSectionHref>[0])}>
            <strong>{item.title}</strong>
            <span>{item.summary}</span>
          </Link>
        ))}
      </nav>
      <h2 className={team.groupTitle}>Reports</h2>
      <nav aria-label="Reports" className={team.catalogue}>
        {REPORT_CATALOGUE.map((report) => (
          <Link key={report.slug} className={team.tile} href={`/sales-crm/analytics/reports/${report.slug}`}>
            <strong>{report.title}</strong>
            <span>{report.summary}</span>
            {STATUS_NOTE[report.status] ? <span className={team.pending}>{STATUS_NOTE[report.status]}</span> : null}
          </Link>
        ))}
      </nav>
    </main>
  );
}
