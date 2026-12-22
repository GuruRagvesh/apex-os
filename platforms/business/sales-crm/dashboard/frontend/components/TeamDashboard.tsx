"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ErrorPanel, ForbiddenPanel, LoadingSkeleton, classifyCrmError } from "@apex/sales-crm-shared";
import { salesCrmTeamDashboardApi, useSalesCrmAccess, type TeamFilterParams, type TeamKpiCard, type TeamPersonRow } from "@apex/sales-crm-shared/api";
import { Card, DataTable, KpiCards, type KpiItem } from "./analytics-ui";
import type { ExportTable } from "../lib/table-export";
import TeamFilterBar from "./TeamFilterBar";
import TeamRecordsDialog, { when, type TeamRecordsRequest } from "./TeamRecordsDialog";
import { hasTeamFilters, leadsDrillHref, parseTeamFilters, writeTeamFilters } from "../lib/team-filters";
import { linksFor } from "../lib/dashboard-view";
import { leadHref } from "../lib/dashboard-url";
import { useCardsRowWidth, useGreetingWraps } from "../lib/use-cards-row-width";
import styles from "../styles/sales-analytics.module.css";
import team from "../styles/team-dashboard.module.css";

/** Every Dashboard's greeting (owner 2026-12-09, every role): "Welcome back, <the person's full name in Apex>". */
export function welcomeHeading(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, " ");
  return trimmed ? `Welcome back, ${trimmed}` : "Welcome back";
}

export const teamDashboardHeading = welcomeHeading;

export const teamQueryBase = (userId: string) => ["sales-crm", "team-dashboard", userId] as const;

/**
 * The team Dashboard (Team Lead, Manager, Admin, Super Admin; 2026-12-07), top to bottom:
 *   1. four KPI cards: Total Leads, Active Leads, New Leads, Overdue Follow-ups. The filter bar does NOT change Total, Active or
 *      Overdue; New Leads follows only the Date filter (owner decision). Each card opens the Leads page with the parameters the
 *      server returned for it, so the list reproduces the count;
 *   2. the shared filter bar (Date, Person, Stage, Activity Type, Source; Date defaults to Today);
 *   3. Leads by Person, Lead Funnel, Calls by Person;
 *   4. Newly Added Leads, Stage Changes by Person, Activities by Person.
 * Every figure and record is calculated on the server inside the viewer's scope. Account switches remount it (keyed by user).
 */
export default function TeamDashboard({ userId, userName = "", heroActions, timeline }: { userId: string; userName?: string; heroActions?: ReactNode; timeline?: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const entitlement = useSalesCrmAccess((state) => state.entitlement);
  const links = useMemo(() => linksFor(entitlement?.actions ?? []), [entitlement]);
  const filters = useMemo(() => parseTeamFilters(params), [params]);
  const [records, setRecords] = useState<TeamRecordsRequest | null>(null);
  // Meeting and Call sit on the greeting line, ending where the last KPI card ends (19 Dec 2026).
  const [kpiArea, setKpiArea] = useState<HTMLDivElement | null>(null);
  const cardsRowWidth = useCardsRowWidth(heroActions ? kpiArea : null);
  const [greetingRow, setGreetingRow] = useState<HTMLDivElement | null>(null);
  const [greetingInline, setGreetingInline] = useState(false);
  const greetingWraps = useGreetingWraps(heroActions ? greetingRow : null, greetingInline);
  // Side by side until the name wraps; inline until name and buttons fit on one line again.
  useEffect(() => { setGreetingInline(greetingWraps); }, [greetingWraps]);

  const navigate = useCallback((next: URLSearchParams) => router.push(next.toString() ? `${pathname}?${next.toString()}` : pathname, { scroll: false }), [router, pathname]);
  const setFilters = (next: TeamFilterParams) => navigate(writeTeamFilters(new URLSearchParams(params.toString()), next));

  const optionsQuery = useQuery({
    queryKey: [...teamQueryBase(userId), "options"],
    enabled: Boolean(userId),
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
    queryFn: ({ signal }) => salesCrmTeamDashboardApi.options(signal),
  });
  const dashboardQuery = useQuery({
    queryKey: [...teamQueryBase(userId), "dashboard", JSON.stringify(filters)],
    enabled: Boolean(userId),
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => salesCrmTeamDashboardApi.dashboard(filters, signal),
  });
  const data = dashboardQuery.data;
  const failure = dashboardQuery.isError ? classifyCrmError(dashboardQuery.error) : null;
  const heading = teamDashboardHeading(userName);

  const kpi = (key: string, label: string, card: TeamKpiCard | undefined): KpiItem => {
    if (!card) return { key, label, value: "…" };
    if (card.pending || card.value === null) return { key, label, value: "—" };
    return { key, label, value: card.value, href: links.leads ? leadsDrillHref(card.drill) : undefined, alert: key === "overdueFollowups" && card.value > 0 };
  };
  const open = (request: TeamRecordsRequest) => setRecords(request);
  // Download (22 Dec 2026): the card shows the latest few; the file has every lead added in the period, with the same filters.
  const newLeadsTable = async (): Promise<ExportTable> => {
    const rows: ExportTable["rows"] = [];
    for (let offset = 0, guard = 0; guard < 200; guard++) {
      const page = await salesCrmTeamDashboardApi.records("new-leads", { ...filters, offset });
      for (const r of (page?.records ?? []) as Array<Record<string, unknown>>) rows.push([String(r.lead ?? ""), String(r.company ?? ""), when(r.createdAt), String(r.creator ?? "")]);
      const size = page?.pageSize ?? 100;
      if (!page || !page.records?.length || offset + size >= page.total) break;
      offset += size;
    }
    return { title: "Newly Added Leads", columns: ["Lead", "Company", "Created", "Created by"], rows };
  };
  const personTable = (rows: TeamPersonRow[], panel: TeamRecordsRequest["panel"], panelTitle: string, valueLabel: string, extra?: { label: string; measure: TeamRecordsRequest["measure"]; count: (row: TeamPersonRow) => number }, measure?: TeamRecordsRequest["measure"]) => (
    <div className={team.scroll}>
      <DataTable
        caption={panelTitle}
        empty="Nobody in your view yet."
        rowKey={(row) => row.personId ?? "unassigned"}
        rows={rows}
        columns={[
          // Clicking a name sets the Dashboard's Person filter to that person (owner 2026-12-11). "Unassigned" is not a person.
          { key: "person", label: "Person", render: (row) => (row.personId
            ? <button type="button" className={`${styles.link} ${row.inScopeDirectory ? "" : team.former}`} onClick={() => setFilters({ ...filters, personId: row.personId! })} aria-label={`Show the Dashboard for ${row.personName}`}>{row.personName}</button>
            : <span className={row.inScopeDirectory ? undefined : team.former}>{row.personName}</span>) },
          {
            key: "value", label: valueLabel, numeric: true,
            render: (row) => (
              <button type="button" className={styles.link} onClick={() => open({ panel, title: `${panelTitle}: ${row.personName}`, subjectId: row.personId ?? "unassigned", measure })} aria-label={`${row.personName}: ${row.count}. Show the records`}>{row.count}</button>
            ),
          },
          // The second column opens its own list too (owner 2026-12-19): Planned calls, or the leads behind the changes / activities.
          ...(extra ? [{
            key: "extra", label: extra.label, numeric: true,
            render: (row: TeamPersonRow) => (
              <button type="button" className={styles.link} onClick={() => open({ panel, title: `${panelTitle}: ${row.personName} (${extra.label})`, subjectId: row.personId ?? "unassigned", measure: extra.measure })} aria-label={`${row.personName}: ${extra.count(row)} ${extra.label.toLowerCase()}. Show the records`}>{extra.count(row)}</button>
            ),
          }] : []),
        ]}
      />
    </div>
  );

  const panels = data?.panels;
  const pendingRange = data?.range.status === "pending";

  return (
    <main className={styles.workspace}>
      <header className={styles.hero}>
        <div className={styles.heroTop}>
          <div className={`${styles.heroTitle} ${heroActions ? styles.heroTitleWide : ""}`}>
            <p className={styles.eyebrow}>Sales CRM</p>
            {heroActions ? (
              <div ref={setGreetingRow} className={`${styles.greetingRow} ${greetingInline ? styles.greetingRowInline : ""}`} style={cardsRowWidth ? { minWidth: `min(${cardsRowWidth}px, 100%)` } : undefined}>
                <h1 className={`${styles.title} ${styles.greeting}`}>{heading}</h1>
                {heroActions}
              </div>
            ) : <h1 className={`${styles.title} ${styles.greeting}`}>{heading}</h1>}
            <p className={styles.asOf} aria-live="polite">{data ? `Data as of ${new Date(data.snapshotAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : "Loading the latest data…"}</p>
          </div>
        </div>
        <div ref={setKpiArea} className={styles.heroKpis} data-testid="team-kpis">
          <KpiCards
            label="Team headline figures"
            layout="default"
            items={[
              kpi("totalLeads", "Total Leads", data?.kpis.totalLeads),
              kpi("activeLeads", "Active Leads", data?.kpis.activeLeads),
              kpi("newLeads", "New Leads", data?.kpis.newLeads),
              kpi("overdueFollowups", "Overdue Follow-ups", data?.kpis.overdueFollowups),
            ]}
          />
        </div>
        <TeamFilterBar
          filters={filters}
          options={optionsQuery.data ?? null}
          range={data?.range ?? null}
          onChange={setFilters}
          onReset={() => navigate(writeTeamFilters(new URLSearchParams(params.toString()), {}))}
          showReset={hasTeamFilters(filters)}
          showRangeSummary={false}
          showActivity
        />
      </header>

      {failure && failure.kind !== "cancelled" && (failure.kind === "forbidden"
        ? <ForbiddenPanel message={failure.message} />
        : <ErrorPanel title="The Dashboard could not be loaded" message={failure.message} onRetry={() => void dashboardQuery.refetch()} />)}
      {!data && !failure && <LoadingSkeleton rows={8} label="Loading the Dashboard" />}
      {data && pendingRange && (
        <div className={team.pendingPanel} role="status">
          <h3>{data.range.label}: definition pending owner confirmation</h3>
          <p>This date choice has not been defined yet, so no figures are shown for it. Choose another period.</p>
        </div>
      )}
      {panels && (
        <>
          <div className={team.row} data-testid="team-row-1">
            <Card title="Leads by Person" download="table">
              {personTable(panels.leadsByPerson.rows, "leads-by-person", "Leads by Person", "Leads")}
            </Card>
            <Card title="Lead Funnel" download="table">
              <div className={team.scroll}>
                <DataTable
                  caption="Lead Funnel"
                  empty="No leads."
                  rowKey={(row) => row.stage}
                  rows={panels.funnel.rows}
                  columns={[
                    { key: "stage", label: "Stage", render: (row) => row.stage },
                    { key: "leads", label: "Leads", numeric: true, render: (row) => (row.leads ? <button type="button" className={styles.link} onClick={() => open({ panel: "funnel", title: `Lead Funnel: ${row.stage}`, subjectStage: row.stage })} aria-label={`${row.stage}: ${row.leads}. Show the leads`}>{row.leads}</button> : "0") },
                  ]}
                />
              </div>
            </Card>
            <Card title="Calls by Person" download="table">
              {personTable(panels.callsByPerson.rows, "calls-by-person", "Calls by Person", "Done", { label: "Planned", measure: "planned", count: (row) => row.extra?.planned ?? 0 }, "done")}
            </Card>
          </div>
          <div className={team.row} data-testid="team-row-2">
            <Card title="Newly Added Leads" download={newLeadsTable} actions={panels.newLeads.total ? <button type="button" className={styles.link} onClick={() => open({ panel: "new-leads", title: "Newly Added Leads" })}>View all</button> : undefined}>
              <div className={team.scroll}>
                <DataTable
                  caption="Newly Added Leads"
                  empty="No leads were added in this period."
                  rowKey={(row) => String(row.leadId)}
                  rows={panels.newLeads.rows}
                  columns={[
                    { key: "lead", label: "Lead", render: (row) => (links.leads && row.leadId ? <Link className={styles.link} href={leadHref(String(row.leadId))}>{row.lead}</Link> : row.lead) },
                    { key: "company", label: "Company", render: (row) => row.company },
                    { key: "created", label: "Created", render: (row) => when(row.createdAt) },
                    { key: "creator", label: "Created by", render: (row) => row.creator },
                  ]}
                />
              </div>
            </Card>
            <Card title="Stage Changes by Person" download="table">
              {personTable(panels.stageChanges.rows, "stage-changes", "Stage Changes by Person", "Changes", { label: "Leads", measure: "leads", count: (row) => row.leads ?? 0 })}
            </Card>
            <Card title="Activities by Person" download="table">
              {personTable(panels.activities.rows, "activities", "Activities by Person", "Activities", { label: "Leads", measure: "leads", count: (row) => row.leads ?? 0 })}
            </Card>
          </div>
        </>
      )}

      {timeline && <section className={styles.timelineSlot} aria-label="Productivity Timeline">{timeline}</section>}

      {records && <TeamRecordsDialog request={records} filters={filters} userId={userId} canOpenLeads={links.leads} onClose={() => setRecords(null)} />}
    </main>
  );
}
