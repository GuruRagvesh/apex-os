"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ErrorPanel, LoadingSkeleton, classifyCrmError } from "@apex/sales-crm-shared";
import { salesCrmSharedReportApi } from "@apex/sales-crm-shared/api";
import LeadReportPage from "./LeadReportPage";
import { LeadReportSourceProvider, type LeadReportSource } from "../../lib/lead-report-source";
import { isLeadReportSlug } from "../../lib/lead-reports";
import analytics from "../../styles/sales-analytics.module.css";

/**
 * A lead report opened from a share link (22 Dec 2026), by anyone, without signing in: the same page, filters and Build Report,
 * reading through the link. When the link has expired or was turned off, says so.
 */
export default function SharedReportPage({ token }: { token: string }) {
  const api = useMemo(() => salesCrmSharedReportApi(token), [token]);
  const source = useMemo<LeadReportSource>(() => ({ shared: true, options: api.options, build: api.build, records: api.records }), [api]);
  const meta = useQuery({ queryKey: ["sales-crm", "shared-report", token, "meta"], retry: false, refetchOnWindowFocus: false, queryFn: ({ signal }) => api.meta(signal) });
  if (meta.isPending) return <main className={analytics.workspace}><LoadingSkeleton rows={6} label="Opening the shared report" /></main>;
  if (meta.isError || !meta.data || !isLeadReportSlug(meta.data.slug)) {
    const failure = meta.isError ? classifyCrmError(meta.error) : null;
    // A closed link (404, 410, or the sharer lost report access) reads the same; only a network failure says something else.
    const message = failure?.kind === "network" ? failure.message : "";
    return <main className={analytics.workspace}><ErrorPanel title="This shared report can't be opened" message={message || "The link has expired or was turned off. Ask the person who shared it for a new link."} /></main>;
  }
  return (
    <LeadReportSourceProvider value={source}>
      <LeadReportPage slug={meta.data.slug} title={meta.data.title} userId={`shared:${token.slice(0, 8)}`} sharedBy={meta.data.sharedBy} />
    </LeadReportSourceProvider>
  );
}
