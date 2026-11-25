"use client";

import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, GitBranch, LayoutDashboard, RefreshCw, RotateCcw, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { ForbiddenPanel, classifyCrmError, useAuth, type AnalyticsFilters } from "@apex/sales-crm-shared";
import { salesCrmAnalyticsApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import styles from "../styles/analytics-production.module.css";
import { AnalyticsModeToggle, CardState, KpiCard, Legend, SkeletonGrid } from "./AnalyticsCommon";
import DrilldownDialog from "./DrilldownDialog";
import ExportAnalyticsDialog from "./ExportAnalyticsDialog";
import { LifecycleGrid, LifecycleNumbers, PersonTransitionMatrix } from "./LifecycleParts";
import { EmployeePerformanceTable, FollowupChart, ManagerChart, ManagerNumbers, RecentPatternChart } from "./ManagerParts";
import { BusinessChart, CompanyPowerBiChart, CompanyTables, StageDistributionChart, TeamActivityLeaders } from "./OverviewParts";
import { AnalyticsMode, AnalyticsView, Timeline, compactCurrency, timelineDates } from "../lib/analytics-view";

type View = AnalyticsView;

const ANALYTICS_VIEWS = [
  ["overview", LayoutDashboard, "Overview"],
  ["managers", Users, "Manager analysis"],
  ["lifecycle", GitBranch, "Lead lifecycle"],
] as const;
// With analytics.view every view is available; what each one contains comes from the person's own scope on the server.
const ALL_VIEWS: View[] = ["overview", "managers", "lifecycle"];

const DEFAULT_FILTERS: AnalyticsFilters = { ...timelineDates("month") };

/**
 * Sales CRM Analytics (`/sales-crm/analytics`): the standalone CRM's three views on server data. The server decides which leads and
 * people count (the entitlement scope), removes amounts the person may not see, and logs and generates the export. An account
 * switch remounts this component, so the previous person's results are dropped.
 */
export default function AnalyticsWorkspace() {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  return <AnalyticsContent key={userId} userId={userId} />;
}

function AnalyticsContent({ userId }: { userId: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  const entitlement = useSalesCrmAccess((state) => state.entitlement);
  const allowed = Boolean(entitlement?.hasWorkspaceAccess) && (entitlement?.actions ?? []).includes("analytics.view");
  const allowedViews = ALL_VIEWS;

  const [view, setView] = useState<View>("overview");
  const activeView = view;
  const [timeline, setTimeline] = useState<Timeline>("month");
  const [draft, setDraft] = useState<AnalyticsFilters>(DEFAULT_FILTERS);
  const [filters, setFilters] = useState<AnalyticsFilters>(DEFAULT_FILTERS);
  const [companyMode, setCompanyMode] = useState<"requirements" | "leads">("requirements");
  const [managerMode, setManagerMode] = useState<AnalyticsMode>("numbers");
  const [lifecycleMode, setLifecycleMode] = useState<AnalyticsMode>("numbers");
  const [includeZero, setIncludeZero] = useState(false);
  const [viewAllBusiness, setViewAllBusiness] = useState(false);
  const [drillRequest, setDrill] = useState<{ kind: string; key: string } | null>(null);
  const [exportRequest, setExportOpen] = useState(false);
  // A revocation closes every dialog at once: they only render while the person still has Analytics access.
  const drill = allowed ? drillRequest : null;
  const exportOpen = allowed && exportRequest;

  const base = ["sales-crm", "analytics", userId, JSON.stringify(filters)] as const;
  const common = { retry: false, refetchOnWindowFocus: false, placeholderData: keepPreviousData } as const;
  const on = Boolean(userId) && allowed;
  const optionsQuery = useQuery({ ...common, enabled: on, queryKey: [...base, "options"], queryFn: ({ signal }) => salesCrmAnalyticsApi.filterOptions(filters, signal) });
  const overviewQuery = useQuery({ ...common, enabled: on && view === "overview", queryKey: [...base, "overview"], queryFn: ({ signal }) => salesCrmAnalyticsApi.overview(filters, signal) });
  // The overview also shows the team activity leaders, so it reads the manager analysis too.
  const managersQuery = useQuery({ ...common, enabled: on && (view === "overview" || view === "managers"), queryKey: [...base, "managers"], queryFn: ({ signal }) => salesCrmAnalyticsApi.managers(filters, signal) });
  const lifecycleQuery = useQuery({ ...common, enabled: on && view === "lifecycle", queryKey: [...base, "lifecycle"], queryFn: ({ signal }) => salesCrmAnalyticsApi.lifecycle(filters, signal) });
  const drillQuery = useQuery({
    retry: false,
    refetchOnWindowFocus: false,
    enabled: on && Boolean(drill),
    queryKey: [...base, "drilldown", drill?.kind ?? "", drill?.key ?? ""],
    queryFn: ({ signal }) => salesCrmAnalyticsApi.drilldown(filters, drill?.kind ?? "", drill?.key ?? "", signal),
  });

  const options = optionsQuery.data ?? null;
  const overview = overviewQuery.data ?? null;
  const managers = view === "lifecycle" ? null : (managersQuery.data ?? null);
  const lifecycle = lifecycleQuery.data ?? null;
  const active = view === "overview" ? [overviewQuery, managersQuery] : view === "managers" ? [managersQuery] : [lifecycleQuery];
  const loading = on && active.some((query) => query.isPending && !query.data);
  const failed = active.find((query) => query.isError);
  const error = failed ? classifyCrmError(failed.error).message || "Could not load analytics." : "";

  const refresh = () => { void qc.invalidateQueries({ queryKey: ["sales-crm", "analytics", userId] }); };
  const setPreset = (value: Timeline) => {
    setTimeline(value);
    if (value !== "custom") {
      const dates = timelineDates(value);
      setDraft((current) => ({ ...current, ...dates }));
      setFilters((current) => ({ ...current, ...dates }));
    }
  };
  const reset = () => {
    const defaults = { ...timelineDates("month") };
    setTimeline("month");
    setDraft(defaults);
    setFilters(defaults);
  };
  const openDrilldown = (kind: string, key = "") => setDrill({ kind, key });
  const attention = managers?.attentionCounts;
  const totalVisibleLeads = overview?.stageDistribution.reduce((total, stage) => total + stage.leadCount, 0) ?? 0;

  if (!allowed) {
    return <main className={styles.workspace}><ForbiddenPanel title="Analytics is not part of your Sales CRM access" message="Ask an administrator if you need access to Sales CRM analytics." /></main>;
  }

  return (
    <main className={styles.workspace}>
      <header className={styles.topHeader}>
        <div className={styles.headerIntro}>
          <h1>CRM analytics</h1>
          {(
            <nav className={styles.viewTabs} aria-label="Analytics views">
              {ANALYTICS_VIEWS.filter(([key]) =>
                allowedViews.includes(key),
              ).map(([key, Icon, label]) => (
                <button
                  key={key}
                  className={activeView === key ? styles.navActive : ""}
                  onClick={() => setView(key)}
                >
                  <Icon size={14} />
                  <strong>{label}</strong>
                </button>
              ))}
            </nav>
          )}
        </div>
        <div>
          <button
            className={styles.secondaryButton}
            onClick={() => setExportOpen(true)}
          >
            <Download size={17} /> Export report
          </button>
          <button
            className={styles.primaryButton}
            onClick={refresh}
          >
            <RefreshCw size={17} /> Refresh analytics
          </button>
        </div>
      </header>
      <section className={styles.topControls}>
        <section className={styles.filters} aria-label="Global filters">
          <label>
            Timeline
            <select
              value={timeline}
              onChange={(event) => setPreset(event.target.value as Timeline)}
            >
              <option value="today">Today</option>
              <option value="week">This week</option>
              <option value="month">This month</option>
              <option value="quarter">This quarter</option>
              <option value="custom">Custom</option>
            </select>
          </label>
          {activeView === "managers" ? (
            <AnalyticsModeToggle
              value={managerMode}
              onChange={setManagerMode}
              label="Manager analysis"
            />
          ) : activeView === "lifecycle" ? (
            <AnalyticsModeToggle
              value={lifecycleMode}
              onChange={setLifecycleMode}
              label="Lead lifecycle"
            />
          ) : null}
          <div className={styles.datePair}>
            <label>
              From
              <input
                type="date"
                value={draft.from}
                max={draft.to}
                onChange={(event) => {
                  setTimeline("custom");
                  setDraft((current) => ({
                    ...current,
                    from: event.target.value,
                  }));
                }}
              />
            </label>
            <label>
              To
              <input
                type="date"
                value={draft.to}
                min={draft.from}
                onChange={(event) => {
                  setTimeline("custom");
                  setDraft((current) => ({
                    ...current,
                    to: event.target.value,
                  }));
                }}
              />
            </label>
          </div>
          <label>
            Owner
            <select
              value={draft.ownerId ?? ""}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  ownerId: event.target.value || undefined,
                }))
              }
            >
              <option value="">All authorised owners</option>
              {options?.owners.map((owner) => (
                <option value={owner.id} key={owner.id}>
                  {owner.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Department
            <select
              value={draft.departmentId ?? ""}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  departmentId: event.target.value || undefined,
                }))
              }
            >
              <option value="">All authorised departments</option>
              {options?.departments.map((department) => (
                <option value={department.id} key={department.id}>
                  {department.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Lead source
            <select
              value={draft.leadSource ?? ""}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  leadSource: event.target.value || undefined,
                }))
              }
            >
              <option value="">All actual sources</option>
              {options?.leadSources.map((source) => (
                <option value={source} key={source}>
                  {source}
                </option>
              ))}
            </select>
          </label>
          <div className={styles.filterActions}>
            <button className={styles.secondaryButton} onClick={reset}>
              <RotateCcw size={16} /> Reset
            </button>
            <button
              className={styles.primaryButton}
              disabled={!draft.from || !draft.to || draft.from > draft.to}
              onClick={() => setFilters({ ...draft })}
            >
              Apply filters
            </button>
          </div>
        </section>
      </section>
      <div className={styles.layout}>
        <section className={styles.content}>
          {error && (
            <div className={styles.errorState} role="alert">
              <span>{error}</span>
              <button onClick={refresh}>
                Retry
              </button>
            </div>
          )}
          {loading ? (
            <>
              <SkeletonGrid />
              <div className={styles.skeletonLarge} />
            </>
          ) : activeView === "overview" && overview ? (
            <>
              {managers ? <TeamActivityLeaders data={managers} /> : null}
              <section className={styles.kpiGrid}>
                <KpiCard
                  label="New leads added"
                  value={overview.kpis.newClientsAdded}
                  description="Leads created in the selected timeline"
                />
                <KpiCard
                  label="New-lead approaches"
                  value={overview.kpis.newClientsApproached}
                  description="Engagement activities on newly added leads"
                />
                <KpiCard
                  label="Pipeline value"
                  value={compactCurrency(overview.kpis.pipelineValue)}
                  description="Current open Level 5 and Level 6 business"
                />
                <KpiCard
                  label="Total requirements received"
                  value={overview.kpis.requirementsAdded}
                  description="Lifetime requirements for visible leads"
                />
                <KpiCard
                  label="Lead-to-information ratio"
                  value={`${overview.kpis.leadInformationRatio}%`}
                  description="Additional information field completion"
                />
                <KpiCard
                  label="Revenue won"
                  value={compactCurrency(overview.kpis.revenueAdded)}
                  description="Won revenue with an exact won date"
                />
                <KpiCard
                  label="Lifetime conversion rate"
                  value={`${overview.kpis.conversionRate}%`}
                  description="Leads that have ever reached Level 5 or 6"
                />
                <KpiCard
                  label="Total leads"
                  value={totalVisibleLeads}
                  description="Complete visible lead portfolio across all stages"
                />
              </section>
              <section className={styles.chartCard}>
                <div className={styles.cardHeader}>
                  <div>
                    <h3>Stage distribution</h3>
                  </div>
                  <span className={styles.badge}>
                    {overview.activeLeads} active leads
                  </span>
                </div>
                <Legend
                  items={[
                    { label: "Lead count", color: "#22B8CF" },
                    {
                      label: "Percentage of total",
                      color: "#C0268E",
                      line: true,
                    },
                  ]}
                />
                <StageDistributionChart data={overview.stageDistribution} />
              </section>
              <section className={styles.chartCard}>
                <div className={styles.cardHeader}>
                  <div>
                    <h3>New Business vs Repeat Business</h3>
                  </div>
                  <div className={styles.inlineControls}>
                    <label className={styles.zeroValueSwitch}>
                      <input
                        type="checkbox"
                        role="switch"
                        aria-label="Include zero-value clients"
                        checked={includeZero}
                        onChange={(event) =>
                          setIncludeZero(event.target.checked)
                        }
                      />
                      <span className={styles.switchTrack} aria-hidden="true">
                        <i />
                      </span>
                      <span className={styles.switchCopy}>
                        <strong>Include zero-value clients</strong>
                        <small>
                          {includeZero
                            ? "On — showing all Level 5/6 clients"
                            : "Off — hiding clients with ₹0 business"}
                        </small>
                      </span>
                    </label>
                    <button
                      className={styles.secondaryButton}
                      onClick={() => setViewAllBusiness((value) => !value)}
                    >
                      {viewAllBusiness ? "Top 15" : "View all"}
                    </button>
                  </div>
                </div>
                <Legend
                  items={[
                    { label: "New business pipeline", color: "#2563EB" },
                    { label: "Repeat revenue", color: "#059669" },
                    { label: "Activity count", color: "#C0268E", line: true },
                  ]}
                />
                <BusinessChart
                  rows={overview.newBusinessVsRepeatBusiness}
                  includeZero={includeZero}
                  viewAll={viewAllBusiness}
                  onOpenLead={(id) =>
                    router.push(`/sales-crm/leads?leadId=${encodeURIComponent(id)}`)
                  }
                />
              </section>
              <CompanyPowerBiChart
                rows={overview.companyAnalysis}
                onCompany={(id) => void openDrilldown("company", id)}
              />
              <CompanyTables
                data={overview}
                mode={companyMode}
                onMode={setCompanyMode}
                onCompany={(id) => void openDrilldown("company", id)}
              />
            </>
          ) : activeView === "managers" && managers ? (
            <>
              {managerMode === "numbers" ? (
                <>
                  <TeamActivityLeaders data={managers} />
                  <section
                    className={`${styles.chartCard} ${styles.managerMetricsCard}`}
                  >
                    <div className={styles.cardHeader}>
                      <div>
                        <h3>Manager KPIs and attention</h3>
                      </div>
                      <span className={styles.badge}>10 key measures</span>
                    </div>
                    <div className={styles.managerMetricGrid}>
                      <KpiCard
                        label="New leads added"
                        value={managers.kpis.newLeadsAdded}
                        description="Credited to lead creator"
                      />
                      <KpiCard
                        label="Call count"
                        value={managers.kpis.callCount}
                        description="Calls performed in period"
                      />
                      <KpiCard
                        label="Connected calls"
                        value={managers.kpis.connectedCalls}
                        description="Call outcome quality"
                      />
                      <KpiCard
                        label="Stage changes"
                        value={managers.kpis.stageChanges}
                        description="Credited to change actor"
                      />
                      <KpiCard
                        label="Information added"
                        value={managers.kpis.informationAdded}
                        description="Previously empty fields populated"
                      />
                      <KpiCard
                        label="Engagements"
                        value={managers.kpis.engagements}
                        description="Engagement activities performed in period"
                      />
                      {attention &&
                        (
                          [
                            [
                              "attention.overdue",
                              "Overdue tasks",
                              attention.overdueTasks,
                              "danger",
                            ],
                            [
                              "attention.pending",
                              "Pending tasks",
                              attention.pendingTasks,
                              "blue",
                            ],
                            [
                              "attention.no-task",
                              "Leads with no task",
                              attention.leadsWithNoTask,
                              "orange",
                            ],
                            [
                              "attention.high-score",
                              "High-score engagements",
                              attention.highScoreEngagements,
                              "violet",
                            ],
                          ] as const
                        ).map(([kind, label, value, tone]) => (
                          <button
                            key={kind}
                            className={`${styles.managerMetricAction} ${styles[tone]}`}
                            onClick={() => void openDrilldown(kind)}
                          >
                            <span>{label}</span>
                            <strong>{value}</strong>
                            <small>Open details</small>
                          </button>
                        ))}
                    </div>
                  </section>
                  <ManagerNumbers
                    data={managers}
                    onPerson={(id) => void openDrilldown("manager", id)}
                  />
                </>
              ) : (
                <>
                  <div className={styles.managerTrendGrid}>
                    <section
                      className={`${styles.chartCard} ${styles.trendCard}`}
                    >
                      <div className={styles.cardHeader}>
                        <div>
                          <h3>Follow-up status and recent pattern</h3>
                        </div>
                        <div className={styles.followupSummary}>
                          <span>
                            <b>{managers.followups.onTime}</b> On time
                          </span>
                          <span>
                            <b>{managers.followups.completedLate}</b> Completed
                            late
                          </span>
                          <span>
                            <b>{managers.followups.overdue}</b> Overdue
                          </span>
                          <span>
                            <b>{managers.followups.missed}</b> Missed
                          </span>
                          <span>
                            <b>{managers.followups.pending}</b> Pending
                          </span>
                          <span>
                            <b>{managers.followups.onTimeRate}%</b> On-time rate
                          </span>
                        </div>
                      </div>
                      <Legend
                        items={[
                          { label: "On time", color: "#059669" },
                          { label: "Completed late", color: "#D97706" },
                          { label: "Overdue", color: "#F59E0B" },
                          { label: "Missed", color: "#DC2626" },
                          { label: "Pending", color: "#2563EB" },
                        ]}
                      />
                      <FollowupChart data={managers.followups} />
                    </section>
                    <section
                      className={`${styles.chartCard} ${styles.trendCard}`}
                    >
                      <div className={styles.cardHeader}>
                        <div>
                          <h3>Recent activity pattern</h3>
                        </div>
                        <span className={styles.badge}>
                          Grouped by {managers.recentPattern.granularity}
                        </span>
                      </div>
                      <Legend
                        items={[
                          { label: "New leads", color: "#7C3AED" },
                          { label: "Calls", color: "#93C5FD" },
                          { label: "Connected", color: "#2563EB" },
                          { label: "Stage changes", color: "#D97706" },
                          { label: "Information", color: "#0F766E" },
                        ]}
                      />
                      <RecentPatternChart data={managers.recentPattern} />
                    </section>
                  </div>
                  <section
                    className={`${styles.chartCard} ${styles.managerComparisonCard}`}
                  >
                    <div className={styles.cardHeader}>
                      <div>
                        <h3>Manager activity comparison</h3>
                      </div>
                    </div>
                    <Legend
                      items={[
                        { label: "New leads", color: "#7C3AED" },
                        { label: "Other calls", color: "#93C5FD" },
                        { label: "Connected calls", color: "#2563EB" },
                        { label: "Other engagements", color: "#06B6D4" },
                        { label: "Stage changes", color: "#D97706" },
                        { label: "Information added", color: "#0F766E" },
                      ]}
                    />
                    <ManagerChart
                      rows={managers.personPerformance}
                      onPerson={(id) => void openDrilldown("manager", id)}
                    />
                  </section>
                </>
              )}
            </>
          ) : activeView === "lifecycle" && lifecycle ? (
            <>
              {lifecycleMode === "numbers" ? (
                <LifecycleNumbers
                  data={lifecycle}
                  onTransition={(previous, next) =>
                    void openDrilldown("stage-movement", `${previous}|${next}`)
                  }
                />
              ) : (
                <>
                  <section className={styles.chartCard}>
                    <div className={styles.cardHeader}>
                      <div>
                        <h3>Stage movement grid</h3>
                      </div>
                      <span className={styles.badge}>
                        {lifecycle.totalMovements} movements
                      </span>
                    </div>
                    <div className={styles.gridGuide}>
                      <strong>How to read:</strong>
                      <span>Previous stage ↓</span>
                      <span>New stage →</span>
                      <span>Darker cells = more movements</span>
                      <span>Click a non-zero cell for details</span>
                    </div>
                    <LifecycleGrid
                      data={lifecycle}
                      onCell={(previous, next) =>
                        void openDrilldown(
                          "stage-movement",
                          `${previous}|${next}`,
                        )
                      }
                    />
                  </section>
                  <section className={styles.chartCard}>
                    <div className={styles.cardHeader}>
                      <div>
                        <h3>Employee × transition matrix</h3>
                      </div>
                    </div>
                    <PersonTransitionMatrix data={lifecycle} />
                  </section>
                </>
              )}
            </>
          ) : (
            <CardState message="No analytics data matches the selected filters." />
          )}
        </section>
      </div>
      {drill && (
        <DrilldownDialog
          title={drillQuery.data?.title ?? "Loading details"}
          records={drillQuery.data?.records ?? []}
          loading={drillQuery.isPending}
          error={drillQuery.isError ? "Could not load matching records." : ""}
          onClose={() => setDrill(null)}
          onLead={(id) => router.push(`/sales-crm/leads?leadId=${encodeURIComponent(id)}`)}
        />
      )}
      {exportOpen && <ExportAnalyticsDialog filters={filters} options={options} onClose={() => setExportOpen(false)} />}
    </main>
  );
}
