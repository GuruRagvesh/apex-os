"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ErrorPanel, ForbiddenPanel, LoadingSkeleton, NotFoundPanel, classifyCrmError, useAuth } from "@apex/sales-crm-shared";
import { salesCrmTeamDashboardApi, useSalesCrmAccess, type AnalyticsReportResponse, type TeamFilterParams } from "@apex/sales-crm-shared/api";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import { BarList, Card, DataTable, KpiCards, type Column } from "./analytics-ui";
import TeamFilterBar from "./TeamFilterBar";
import { when } from "./TeamRecordsDialog";
import { dashboardAccess } from "../lib/dashboard-access";
import { linksFor } from "../lib/dashboard-view";
import { leadHref } from "../lib/dashboard-url";
import { REPORT_CATALOGUE, SNAPSHOT_REPORTS, isReportSlug } from "../lib/report-catalogue";
import { REPORT_DEFAULT_PRESET, hasTeamFilters, parseTeamFilters, writeTeamFilters } from "../lib/team-filters";
import { teamQueryBase } from "./TeamDashboard";
import LeadReportPage from "./lead-reports/LeadReportPage";
import OwnWorkNote from "./OwnWorkNote";
import ReportHero from "./ReportHero";
import { isLeadReportSlug } from "../lib/lead-reports";
import styles from "../styles/sales-analytics.module.css";
import team from "../styles/team-dashboard.module.css";

type Row = Record<string, string | number | null>;
const text = (value: unknown) => (value === null || value === undefined || value === "" ? "—" : String(value));
const BASES = [{ key: "scheduled", label: "Scheduled date" }, { key: "completed", label: "Completion date" }, { key: "overdue", label: "Overdue" }] as const;

/** `/sales-crm/analytics/reports/[reportSlug]` (2026-12-07). Remounted per account and per report. */
export default function ReportPage({ slug }: { slug: string }) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  if (slug === "lead-stages") return <RetiredReport />;
  if (isLeadReportSlug(slug)) {
    const entry = REPORT_CATALOGUE.find((report) => report.slug === slug)!;
    return <LeadReportPage key={`${userId}:${slug}`} slug={slug} title={entry.title} userId={userId} />;
  }
  return <ReportView key={`${userId}:${slug}`} slug={slug} userId={userId} />;
}

/** The former Lead Stage Analysis now lives in the Lead Stage Change Report (By Stage); old links move there. */
function RetiredReport() {
  const router = useRouter();
  useEffect(() => { router.replace("/sales-crm/analytics/reports/stage-changes"); }, [router]);
  return <main className={styles.workspace}><LoadingSkeleton rows={2} label="Opening Lead Stage Change Report" /></main>;
}

function ReportView({ slug, userId }: { slug: string; userId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const entitlement = useSalesCrmAccess((state) => state.entitlement);
  const access = useMemo(() => dashboardAccess(entitlement), [entitlement]);
  const links = useMemo(() => linksFor(entitlement?.actions ?? []), [entitlement]);
  const filters = useMemo(() => parseTeamFilters(params, REPORT_DEFAULT_PRESET), [params]);
  const basisParam = params.get("basis");
  const basis = BASES.some((b) => b.key === basisParam) ? (basisParam as (typeof BASES)[number]["key"]) : "scheduled";
  const [offset, setOffset] = useState(0);
  const known = isReportSlug(slug);
  const snapshot = SNAPSHOT_REPORTS.has(slug);
  const [draft, setDraft] = useState<TeamFilterParams>(filters);
  const appliedKey = JSON.stringify(filters);
  // Back and Forward change the applied filters: the form follows them.
  useEffect(() => { setDraft(JSON.parse(appliedKey) as TeamFilterParams); }, [appliedKey]);
  const dirty = JSON.stringify(draft) !== appliedKey;
  const navigate = useCallback((next: URLSearchParams) => { setOffset(0); router.push(next.toString() ? `${pathname}?${next.toString()}` : pathname, { scroll: false }); }, [router, pathname]);
  // No Date choice in the address means All time here (owner 2026-12-10), so it is sent explicitly: the server default is Today.
  const requestFilters: TeamFilterParams = snapshot ? { personId: filters.personId, stage: filters.stage, source: filters.source } : { ...filters, datePreset: filters.datePreset ?? REPORT_DEFAULT_PRESET };

  const optionsQuery = useQuery({
    queryKey: [...teamQueryBase(userId), "report-options"],
    enabled: Boolean(userId) && access.reports && known,
    retry: false, refetchOnWindowFocus: false, staleTime: 60_000,
    queryFn: ({ signal }) => salesCrmTeamDashboardApi.reportOptions(signal),
  });
  const reportQuery = useQuery({
    queryKey: [...teamQueryBase(userId), "report", slug, basis, offset, JSON.stringify(requestFilters)],
    enabled: Boolean(userId) && access.reports && known,
    retry: false, refetchOnWindowFocus: false, placeholderData: keepPreviousData,
    queryFn: ({ signal }) => salesCrmTeamDashboardApi.report(slug, { ...requestFilters, ...(slug === "follow-ups" ? { basis } : {}), offset }, signal),
  });

  if (!access.reports) return <main className={styles.workspace}><ForbiddenPanel title="This report is not part of your Sales CRM access" message="Ask an administrator if you need Sales Reports." /></main>;
  if (!known) return <main className={styles.workspace}><NotFoundPanel title="Report not found" message="This report does not exist. Open Sales Reports to choose one." /></main>;

  const entry = REPORT_CATALOGUE.find((report) => report.slug === slug)!;
  const data = reportQuery.data && reportQuery.data.report.slug === slug ? reportQuery.data : null;
  const failure = reportQuery.isError ? classifyCrmError(reportQuery.error) : null;
  const setBasis = (next: string) => { const out = new URLSearchParams(params.toString()); if (next === "scheduled") out.delete("basis"); else out.set("basis", next); navigate(out); };

  return (
    <main className={styles.workspace}>
      <ReportHero title={entry.title}>
        <TeamFilterBar
          filters={draft}
          options={optionsQuery.data ?? null}
          range={dirty ? null : data?.range ?? null}
          onChange={setDraft}
          onReset={() => setDraft({})}
          showReset={false}
          hideDate={snapshot}
          defaultPreset={REPORT_DEFAULT_PRESET}
        />
        <div className={styles.reportActions}>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => navigate(writeTeamFilters(new URLSearchParams(params.toString()), draft))}>Build Report</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} disabled={!dirty && !hasTeamFilters(filters)} onClick={() => { setDraft({}); navigate(writeTeamFilters(new URLSearchParams(params.toString()), {})); }}>Reset</button>
          {dirty && <p className={styles.reportDirty} role="status">Filters changed. Select Build Report to update.</p>}
        </div>
        {slug === "follow-ups" && (
          <div role="group" aria-label="Date basis" className={`${styles.segment} ${team.basisToggle}`}>
            {BASES.map((option) => <button key={option.key} type="button" aria-pressed={basis === option.key} onClick={() => setBasis(option.key)}>{option.label}</button>)}
          </div>
        )}
        <OwnWorkNote people={optionsQuery.data?.people} userId={userId} />
      </ReportHero>

      {failure && failure.kind !== "cancelled" && (failure.kind === "forbidden"
        ? <ForbiddenPanel message={failure.message} />
        : <ErrorPanel title="This report could not be loaded" message={failure.message} onRetry={() => void reportQuery.refetch()} />)}
      {!data && !failure && <LoadingSkeleton rows={8} label={`Loading ${entry.title}`} />}
      {data && <ReportBody data={data} canOpenLeads={links.leads} offset={offset} onOffset={setOffset} />}
    </main>
  );
}

function ReportBody({ data, canOpenLeads, offset, onOffset }: { data: AnalyticsReportResponse; canOpenLeads: boolean; offset: number; onOffset: (offset: number) => void }) {
  if (data.status === "pending") {
    return (
      <div className={team.pendingPanel} role="status" data-testid="report-pending">
        <h3>Definition pending owner confirmation</h3>
        <p>This report is not calculated yet, so no figures are shown. It needs these answers first:</p>
        <ul>{data.report.openQuestions.map((question) => <li key={question}>{question}</li>)}</ul>
      </div>
    );
  }
  if (data.status === "date-pending") {
    return <div className={team.pendingPanel} role="status"><h3>{data.range.label}: definition pending owner confirmation</h3><p>Choose another period.</p></div>;
  }
  const lead: Column<Row> = { key: "lead", label: "Lead", render: (row) => (canOpenLeads && row.leadId ? <Link className={styles.link} href={leadHref(String(row.leadId))}>{text(row.lead)}</Link> : text(row.lead)) };
  const recordColumns: Record<string, Column<Row>[]> = {
    activity: [lead, { key: "company", label: "Company", render: (r) => text(r.company) }, { key: "type", label: "Type", render: (r) => text(r.type) }, { key: "actor", label: "By", render: (r) => text(r.actor) }, { key: "at", label: "When", render: (r) => when(r.occurredAt) }],
    "stage-changes": [lead, { key: "company", label: "Company", render: (r) => text(r.company) }, { key: "from", label: "From", render: (r) => text(r.previousStage) }, { key: "to", label: "To", render: (r) => text(r.newStage) }, { key: "now", label: "Current stage", render: (r) => text(r.currentStage) }, { key: "actor", label: "Changed by", render: (r) => text(r.actor) }, { key: "at", label: "When", render: (r) => when(r.changedAt) }],
    "new-leads": [lead, { key: "company", label: "Company", render: (r) => text(r.company) }, { key: "created", label: "Created", render: (r) => when(r.createdAt) }, { key: "creator", label: "Created by", render: (r) => text(r.creator) }, { key: "owner", label: "Current owner", render: (r) => text(r.owner) }, { key: "stage", label: "Stage", render: (r) => text(r.stage) }, { key: "source", label: "Source", render: (r) => text(r.source) }],
    "leads-no-task": [lead, { key: "company", label: "Company", render: (r) => text(r.company) }, { key: "stage", label: "Stage", render: (r) => text(r.stage) }, { key: "owner", label: "Owner", render: (r) => text(r.owner) }, { key: "created", label: "Created", render: (r) => when(r.createdAt) }],
    "follow-ups": [lead, { key: "company", label: "Company", render: (r) => text(r.company) }, { key: "type", label: "Type", render: (r) => text(r.type) }, { key: "due", label: "Scheduled", render: (r) => when(r.dueAt) }, { key: "done", label: "Completed", render: (r) => when(r.completedAt) }, { key: "state", label: "State", render: (r) => text(r.state) }, { key: "who", label: "Assignee", render: (r) => text(r.assignee) }],
  };
  const slug = data.report.slug;
  const summaryItems = Object.entries(data.summary ?? {}).filter(([key]) => key !== "label").map(([key, value]) => ({ key, label: key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()), value }));
  const rows = (data.records ?? []) as Row[];
  const total = data.total ?? 0;
  const pageSize = data.pageSize ?? 100;
  return (
    <>
      {summaryItems.length > 0 && slug !== "leads-no-task" && <div className={styles.heroKpis}><KpiCards label="Report totals" layout="default" items={summaryItems} /></div>}
      {typeof data.summary?.label === "string" && <p className={styles.blocksFor} role="status">{data.summary.label}</p>}
      <div className={styles.grid}>
        {data.byPerson && <Card title="By person"><div className={team.scroll}><BarList label="By person" empty="Nothing in this period." rows={data.byPerson.map((row) => ({ key: row.personId ?? "unassigned", label: row.personName, value: row.count }))} /></div></Card>}
        {data.byType && <Card title="By type"><BarList label="By type" empty="Nothing in this period." rows={data.byType.map((row) => ({ key: row.type, label: `${row.type} (${row.leads} leads)`, value: row.count }))} /></Card>}
        {data.byTransition && <Card title="By transition"><div className={team.scroll}><BarList label="By transition" empty="No stage changes in this period." rows={data.byTransition.map((row) => ({ key: row.transition, label: row.transition, value: row.count }))} /></div></Card>}
        {data.byCreator && <Card title="By creator"><BarList label="By creator" empty="No leads were added in this period." rows={data.byCreator.map((row) => ({ key: row.personId ?? "none", label: row.personName, value: row.count }))} /></Card>}
        {data.byStage && <Card title="Leads by current stage" wide><DataTable caption="Leads by current stage" empty="No leads." rowKey={(row) => row.stage} rows={data.byStage} columns={[{ key: "stage", label: "Stage", render: (row) => row.stage }, { key: "leads", label: "Leads", numeric: true, render: (row) => row.leads }, { key: "pct", label: "Share", numeric: true, render: (row) => `${row.percent}%` }]} /></Card>}
        {data.byGroup && <Card title="Pipeline by stage group" wide><DataTable caption="Pipeline by stage group" empty="No leads." rowKey={(row) => row.group} rows={data.byGroup} columns={[{ key: "group", label: "Stage group", render: (row) => row.group }, { key: "stages", label: "Stages", render: (row) => row.stages.join(", ") }, { key: "meaning", label: "Meaning", render: (row) => row.meaning }, { key: "leads", label: "Leads", numeric: true, render: (row) => row.leads }]} /></Card>}
        {data.bySource && <Card title="Leads by source" wide><BarList label="Leads by source" empty="No leads were created in this period." rows={data.bySource.map((row) => ({ key: row.source, label: row.source, value: row.leads }))} /></Card>}
      </div>
      {data.pendingMeasures && data.pendingMeasures.length > 0 && (
        <div className={team.pendingPanel} role="note"><h3>More measures: definition pending owner confirmation</h3><ul>{data.pendingMeasures.map((q) => <li key={q}>{q}</li>)}</ul></div>
      )}
      {recordColumns[slug] && (
        <Card title="Records" wide note={total > pageSize ? `Showing ${offset + 1}–${Math.min(offset + pageSize, total)} of ${total}` : `${total} record${total === 1 ? "" : "s"}`}
          actions={total > pageSize ? (
            <span>
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} disabled={offset === 0} onClick={() => onOffset(Math.max(0, offset - pageSize))}>Previous</button>{" "}
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} disabled={offset + pageSize >= total} onClick={() => onOffset(offset + pageSize)}>Next</button>
            </span>
          ) : undefined}>
          <DataTable caption={`${data.report.title} records`} empty="No records match these filters." rowKey={(row, index) => String(row.id ?? row.leadId ?? index)} rows={rows} columns={recordColumns[slug]} />
        </Card>
      )}
    </>
  );
}
