"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2 } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ErrorPanel,
  ForbiddenPanel,
  LoadingSkeleton,
  classifyCrmError,
  useAuth,
  type DashboardGroupBy,
  type DashboardSectionDataMap,
  type DashboardSectionFilters,
} from "@apex/sales-crm-shared";
import { salesCrmDashboardApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import FilterBar from "./FilterBar";
import { defaultCalendarRange } from "./DateRangePicker";
import SectionView from "./SectionView";
import SectionTabs from "./SectionTabs";
import ReportOverview from "./sections/ReportOverview";
import { HeroSlotProvider } from "./HeroSlot";
import RecordsDialog, { type DrillRequest } from "./RecordsDialog";
import { dashboardAccess } from "../lib/dashboard-access";
import { dashboardQueryBase, sectionQueryOptions } from "../lib/dashboard-queries";
import TeamDashboard, { welcomeHeading } from "./TeamDashboard";
import { analyticsSectionHref, isAnalyticsSectionPath, legacyDashboardSectionTarget, OVERVIEW_SOURCES, SECTION_LABELS, hasExplicitFilters, isReportSection, parseFilters, parseGroupBy, parseView, parseVisualGroupings, resetFilters, resolveSection, shareUrl, writeDashboardParams, writeView, writeVisualGrouping, type DashboardTab, type DashboardView, type GroupedVisual } from "../lib/dashboard-url";
import { linksFor } from "../lib/dashboard-view";
import { useCardsRowWidth, useGreetingWraps } from "../lib/use-cards-row-width";
import styles from "../styles/sales-analytics.module.css";

/**
 * The unified Sales Analytics Dashboard (`/sales-crm`, `/sales-crm/dashboard`; `/sales-crm/analytics` redirects here). One page,
 * role-aware through the entitlement's typed actions: Employees see their own lifetime Dashboard; Team Leads and above get Overview,
 * the report sections they may open and the filter bar, with each section's KPI cards drawn inside the hero. The section and filters live
 * in the address. The server re-checks every section and filter, and every figure is calculated there. Account switches remount it.
 *
 * 2026-11-30: the hero holds only the title, the tabs, Share, the filters and the KPI cards. Quick Add lives in the Sales CRM top bar;
 * Refresh, Import and Export are not offered here (data loads and refreshes through the query cache; Import / Export stay on their pages).
 */
/**
 * `heroActions` (19 Dec 2026): the app passes the Meeting and Call buttons, drawn in place of Share on the Dashboard (not on Sales Reports pages).
 * `timeline` (21 Dec 2026): the app passes the Productivity Timeline, drawn below the Dashboard's reports (not on Sales Reports pages).
 */
export default function SalesCrmDashboard({ heroActions, timeline }: { heroActions?: ReactNode; timeline?: ReactNode } = {}) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  return <DashboardRoute key={userId} userId={userId} userName={user?.name ?? ""} heroActions={heroActions} timeline={timeline} />;
}

/**
 * `/sales-crm` and `/sales-crm/dashboard` (2026-12-07). Team Leads and above (`dashboard.analytics.view`) get the team Dashboard; an old
 * link that named an analytics section (`?section=activity`…) moves to the matching Analytics page with its valid filters. Everyone else
 * keeps the personal Dashboard, unchanged apart from its heading.
 */
function DashboardRoute({ userId, userName, heroActions, timeline }: { userId: string; userName: string; heroActions?: ReactNode; timeline?: ReactNode }) {
  const router = useRouter();
  const params = useSearchParams();
  const entitlement = useSalesCrmAccess((state) => state.entitlement);
  const access = useMemo(() => dashboardAccess(entitlement), [entitlement]);
  const legacyTarget = access.filters ? legacyDashboardSectionTarget(params) : null;
  useEffect(() => {
    if (legacyTarget) router.replace(legacyTarget);
  }, [legacyTarget, router]);
  if (legacyTarget) return <div role="status" aria-live="polite" className="p-6 text-sm">This report has moved to Sales Reports. Opening it…</div>;
  if (access.filters) return <TeamDashboard userId={userId} userName={userName} heroActions={heroActions} timeline={timeline} />;
  return <DashboardWorkspace userId={userId} userName={userName} heroActions={heroActions} timeline={timeline} />;
}

/** One Analytics and Reports section page (`/sales-crm/analytics/<section>`): the existing report, unchanged, at its own address. */
export function AnalyticsSectionPage({ section }: { section: string }) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  return <DashboardWorkspace key={`${userId}:${section}`} userId={userId} userName={user?.name ?? ""} routeSection={section} />;
}

function DashboardWorkspace({ userId, userName, routeSection, heroActions, timeline }: { userId: string; userName: string; routeSection?: string; heroActions?: ReactNode; timeline?: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const qc = useQueryClient();
  const entitlement = useSalesCrmAccess((state) => state.entitlement);
  const access = useMemo(() => dashboardAccess(entitlement), [entitlement]);
  const links = useMemo(() => linksFor(entitlement?.actions ?? []), [entitlement]);
  const allowed = access.sections.length > 0;

  // An unknown, retired (Data Health) or refused section never renders or loads: the first allowed one is used and the address corrected.
  // An Analytics page shows its own section or, when it is not part of the person's access, the forbidden notice (never a redirect).
  const section: DashboardTab | null = routeSection !== undefined
    ? (isAnalyticsSectionPath(routeSection) && access.sections.includes(routeSection) ? routeSection : null)
    : resolveSection(params, access.sections);
  const reportSection = isReportSection(section) ? section : null;
  const overviewSources = useMemo(() => OVERVIEW_SOURCES.filter((source) => access.sections.includes(source)), [access.sections]);
  const filters = useMemo(() => {
    const parsed = parseFilters(params, access.filters);
    if (access.filters && !parsed.ranges && !parsed.period && !parsed.month && !parsed.from && !parsed.to) parsed.ranges = defaultCalendarRange();
    return parsed;
  }, [params, access.filters]);
  const chosenGroupBy = parseGroupBy(params);
  const view = useMemo(() => parseView(params), [params]);
  const visualGroupings = useMemo(() => parseVisualGroupings(params), [params]);
  // Reset exists only for filters the person applied; the default date range the page fills in never counts.
  const showReset = hasExplicitFilters(params, defaultCalendarRange());
  useEffect(() => {
    if (routeSection === undefined && section && params.get("section") !== section) router.replace(`${pathname}?${writeDashboardParams(new URLSearchParams(params.toString()), { section }).toString()}`, { scroll: false });
  }, [routeSection, section, params, pathname, router]);

  const navigate = useCallback((next: URLSearchParams) => router.push(`${pathname}?${next.toString()}`, { scroll: false }), [router, pathname]);
  const current = () => new URLSearchParams(params.toString());
  const setSection = (next: DashboardTab) => {
    if (routeSection === undefined) return navigate(writeDashboardParams(current(), { section: next }));
    // Analytics pages: each section has its own address; the filters travel with the person.
    const keep = current();
    keep.delete("section");
    if (isAnalyticsSectionPath(next)) router.push(analyticsSectionHref(next, keep.toString()), { scroll: false });
  };
  const setFilters = (next: DashboardSectionFilters) => navigate(writeDashboardParams(current(), { filters: next }));
  const setGroupBy = (next: DashboardGroupBy) => navigate(writeDashboardParams(current(), { groupBy: next }));
  const setView = (next: Partial<DashboardView>) => navigate(writeView(current(), next));
  // One visual's Day / Week / Month: only its own address key changes, so the main section request (and its cache entry) stays put.
  const setVisualGroupBy = (visual: GroupedVisual, next: DashboardGroupBy) => navigate(writeVisualGrouping(current(), visual, next));
  // Drilldowns apply a filter and stay on the current section; the server revalidates the person or company for this viewer.
  const onPerson = access.filters ? (personId: string) => setFilters({ ...filters, personId }) : undefined;
  const onCompany = access.filters ? (companyKey: string) => setFilters({ ...filters, companyKey }) : undefined;
  const [drill, setDrill] = useState<DrillRequest | null>(null);
  const [shareMessage, setShareMessage] = useState<{ ok: boolean; text: string } | null>(null);
  // Report viewers' KPI cards are drawn into this element inside the hero, below the filters.
  const [heroKpis, setHeroKpis] = useState<HTMLDivElement | null>(null);
  // Meeting and Call sit on the greeting line, ending where the last KPI card ends (19 Dec 2026).
  const greetingActions = routeSection === undefined ? heroActions : undefined;
  const cardsRowWidth = useCardsRowWidth(greetingActions ? heroKpis : null);
  const [greetingRow, setGreetingRow] = useState<HTMLDivElement | null>(null);
  const [greetingInline, setGreetingInline] = useState(false);
  const greetingWraps = useGreetingWraps(greetingActions ? greetingRow : null, greetingInline);
  // Side by side until the name wraps; inline until name and buttons fit on one line again.
  useEffect(() => { setGreetingInline(greetingWraps); }, [greetingWraps]);

  const requestParams = { ...filters, ...(chosenGroupBy ? { groupBy: chosenGroupBy } : {}) };
  const sectionQuery = useQuery(sectionQueryOptions(userId, reportSection, requestParams));
  const optionsQuery = useQuery({
    queryKey: [...dashboardQueryBase(userId), "filter-options"],
    enabled: Boolean(userId) && access.filters,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
    queryFn: ({ signal }) => salesCrmDashboardApi.filterOptions(signal),
  });

  /** Share: copy a link to exactly this view (section, validated filters, grouping, Company Analytics options); nothing else. */
  const copyLink = async () => {
    if (!section) return;
    const options = optionsQuery.data;
    const url = shareUrl(window.location.origin, pathname, {
      section, filters, groupBy: chosenGroupBy, view, visualGroupings,
      allowedPeople: new Set(options?.people.map((p) => p.id) ?? []),
    });
    try {
      if (navigator.clipboard?.writeText) {
        try { await navigator.clipboard.writeText(url); } catch { copyWithSelection(url); }
      } else {
        copyWithSelection(url);
      }
      setShareMessage({ ok: true, text: "Link copied. Whoever opens it sees only what their own access allows." });
    } catch {
      setShareMessage({ ok: false, text: "The link could not be copied. Copy it from the address bar instead." });
    }
  };

  // Other screens (a lead import, the account menu's "My Dashboards") ask for fresh figures with this event: only this person's
  // Dashboard queries are invalidated, and only the ones on screen refetch.
  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: dashboardQueryBase(userId) });
  }, [qc, userId]);
  useEffect(() => {
    window.addEventListener("salescrm:refresh-dashboard", refresh);
    return () => window.removeEventListener("salescrm:refresh-dashboard", refresh);
  }, [refresh]);

  if (routeSection !== undefined && !section) {
    return <main className={styles.workspace}><ForbiddenPanel title="This report is not part of your Sales CRM access" message="Ask an administrator if you need access to this report." /></main>;
  }
  if (!allowed || !section) {
    return <main className={styles.workspace}><ForbiddenPanel title="Dashboard is not part of your Sales CRM access" message="Ask an administrator if you need access to the Sales CRM." /></main>;
  }

  // Data that belongs to another section (kept while the next one loads) is never drawn under the wrong tab.
  const envelope = reportSection && sectionQuery.data && sectionQuery.data.section === reportSection ? sectionQuery.data : null;
  const failure = reportSection && sectionQuery.isError ? classifyCrmError(sectionQuery.error) : null;
  const groupBy = envelope?.groupBy ?? chosenGroupBy ?? "day";
  const asOf = envelope ? new Date(envelope.snapshotAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : null;
  const tabs = access.sections.length > 1;

  const body = (
    <>
      {failure && failure.kind !== "cancelled" && (
        failure.kind === "forbidden"
          ? <ForbiddenPanel message={failure.message} />
          : <ErrorPanel title="This report could not be loaded" message={failure.message} onRetry={() => void sectionQuery.refetch()} />
      )}
      {section === "overview" && (
        <ReportOverview sources={overviewSources} userId={userId} params={requestParams} />
      )}
      {reportSection && !envelope && !failure && <LoadingSkeleton rows={8} label={`Loading ${SECTION_LABELS[reportSection]}`} />}
      {reportSection && envelope && !failure && (
        <SectionView
          section={reportSection}
          data={envelope.data as DashboardSectionDataMap[typeof reportSection]}
          links={links}
          groupBy={groupBy}
          onGroupBy={setGroupBy}
          onPerson={onPerson}
          onCompany={onCompany}
          onDrill={setDrill}
          view={view}
          onView={setView}
          canFilter={access.filters}
          visualGrouping={reportSection === "leads-followup" || reportSection === "activity" ? { userId, params: requestParams, pageGroupBy: groupBy, chosen: visualGroupings, onChange: setVisualGroupBy } : undefined}
          overview={{
            boardFilters: { departmentId: filters.departmentId, personId: filters.personId, companyKey: filters.companyKey },
            userId,
            personName: optionsQuery.data?.people.find((person) => person.id === filters.personId)?.name
              ?? optionsQuery.data?.departments.find((department) => department.id === filters.departmentId)?.name
              ?? "your scope",
            canComplete: (entitlement?.actions ?? []).includes("followups.manage"),
          }}
        />
      )}
    </>
  );

  return (
    <main className={styles.workspace}>
      <header className={styles.hero}>
        <div className={styles.heroTop}>
          <div className={`${styles.heroTitle} ${greetingActions ? styles.heroTitleWide : ""}`}>
            <p className={styles.eyebrow}>{routeSection !== undefined ? "Sales Reports" : "Sales CRM"}</p>
            {greetingActions ? (
              <div ref={setGreetingRow} className={`${styles.greetingRow} ${greetingInline ? styles.greetingRowInline : ""}`} style={cardsRowWidth ? { minWidth: `min(${cardsRowWidth}px, 100%)` } : undefined}>
                <h1 className={`${styles.title} ${styles.greeting}`}>{todaysDashboardHeading(userName)}</h1>
                {greetingActions}
              </div>
            ) : (
              <h1 className={`${styles.title} ${routeSection === undefined ? styles.greeting : ""}`}>{routeSection !== undefined ? SECTION_LABELS[section] : todaysDashboardHeading(userName)}</h1>
            )}
            <p className={styles.shareStatus} role={shareMessage && !shareMessage.ok ? "alert" : "status"}>{shareMessage?.text ?? ""}</p>
            <p className={styles.asOf} aria-live="polite">
              {section === "overview" ? "Each summary uses the same scope and filters as its report" : asOf ? `Data as of ${asOf}` : "Loading the latest data…"}
              {access.filters ? "" : " · Your own leads and work, all time"}
            </p>
          </div>
          {/* The tabs, then Share immediately after the last tab. On the Dashboard itself (19 Dec 2026) Meeting and Call replace Share, on the greeting line. */}
          {!greetingActions && (
            <div className={`${styles.heroNav} ${tabs ? "" : styles.heroNavSolo}`}>
              {tabs && <SectionTabs sections={access.sections} active={section} onSelect={setSection} />}
              <button type="button" className={`${styles.heroButton} ${styles.heroShare}`} onClick={() => void copyLink()}><Link2 size={16} aria-hidden="true" /> Share</button>
            </div>
          )}
        </div>
        {access.filters && (
          <FilterBar filters={filters} options={optionsQuery.data ?? null} loading={optionsQuery.isPending} onChange={setFilters} onReset={() => navigate(resetFilters(current()))} showReset={showReset} self={section === "dashboard" || section === "leads-followup" ? { id: userId, name: userName } : undefined} />
        )}
        {/* The KPI cards are drawn here for everyone (2026-12-02: the personal Dashboard too, not only the report viewers). */}
        <div ref={setHeroKpis} className={styles.heroKpis} data-testid="hero-kpis" />
      </header>

      <HeroSlotProvider target={heroKpis}>{body}</HeroSlotProvider>

      {routeSection === undefined && timeline && <section className={styles.timelineSlot} aria-label="Productivity Timeline">{timeline}</section>}

      {drill && allowed && <RecordsDialog request={drill} params={filters} userId={userId} canOpenLeads={links.leads} onClose={() => setDrill(null)} />}
    </main>
  );
}

/** The personal Dashboard's heading: the same greeting as the team Dashboard (owner 2026-12-09). */
export function todaysDashboardHeading(name: string): string {
  return welcomeHeading(name);
}

/** Fallback copy for browsers or embedded views that refuse the async clipboard: select the text and copy it. Throws if that fails too. */
function copyWithSelection(text: string) {
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.appendChild(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  if (!copied) throw new Error("copy refused");
}
