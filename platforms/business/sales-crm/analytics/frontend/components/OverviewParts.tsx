"use client";

import { Select } from "@apex/shared-ui";
import { useMemo, useState } from "react";
import type { ManagerAnalytics, OverviewAnalytics } from "@apex/sales-crm-shared";
import styles from "../styles/analytics-production.module.css";
import { compactCurrency, moneyValue } from "../lib/analytics-view";
import { CardState } from "./AnalyticsCommon";

export function TeamActivityLeaders({ data }: { data: ManagerAnalytics }) {
  return (
    <section className={`${styles.chartCard} ${styles.managerLeadersCard}`}>
      <div className={styles.cardHeader}>
        <div>
          <h3>Team activity leaders</h3>
        </div>
        <span className={styles.badge}>Top performers</span>
      </div>
      <div className={styles.leaderStrip}>
        {Object.entries(data.leaders).map(([key, leader]) => (
          <article key={key}>
            <span>{key.replace(/([A-Z])/g, " $1")}</span>
            <strong>
              {leader && leader.value > 0 ? leader.personName : "No activity"}
            </strong>
            <b>{leader?.value ?? 0}</b>
          </article>
        ))}
      </div>
    </section>
  );
}
export function StageDistributionChart({
  data,
}: {
  data: OverviewAnalytics["stageDistribution"];
}) {
  const rows = data.filter((row) => row.leadCount > 0);
  if (!rows.length)
    return <CardState message="No stage data matches the selected filters." />;
  const width = Math.max(900, rows.length * 72);
  const height = 340;
  const top = 24;
  const bottom = 70;
  const plotHeight = height - top - bottom;
  const maxCount = Math.max(...rows.map((row) => row.leadCount), 1);
  const step = (width - 80) / rows.length;
  const points = rows
    .map((row, index) => {
      const x = 50 + index * step + step / 2;
      const y = top + plotHeight - (row.percentageOfTotal / 100) * plotHeight;
      return `${x},${y}`;
    })
    .join(" ");
  return (
    <div className={styles.chartScroll}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={styles.chartSvg}
        role="img"
        aria-label="Current lead count and percentage by stage"
      >
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => (
          <line
            key={ratio}
            x1="44"
            x2={width - 20}
            y1={top + plotHeight * ratio}
            y2={top + plotHeight * ratio}
            className={styles.gridLine}
          />
        ))}
        {rows.map((row, index) => {
          const barHeight = (row.leadCount / maxCount) * plotHeight;
          const x = 50 + index * step + step * 0.18;
          return (
            <g key={row.stage}>
              <title>{`${row.stage}: ${row.leadCount} leads (${row.percentageOfTotal}%), ${row.requirementsCount} requirements, ${row.averageStageAgeDays} average days`}</title>
              <rect
                x={x}
                y={top + plotHeight - barHeight}
                width={step * 0.64}
                height={barHeight}
                rx="5"
                fill="var(--nb-series-2)"
              />
              <text
                x={x + step * 0.32}
                y={top + plotHeight - barHeight - 7}
                textAnchor="middle"
                className={styles.valueLabel}
              >
                {row.leadCount}
              </text>
              <text
                x={x + step * 0.32}
                y={height - 42}
                textAnchor="middle"
                className={styles.axisLabel}
              >
                {row.stage}
              </text>
            </g>
          );
        })}
        <polyline
          points={points}
          fill="none"
          stroke="var(--nb-series-1)"
          strokeWidth="3"
        />
        {rows.map((row, index) => {
          const x = 50 + index * step + step / 2;
          const y =
            top + plotHeight - (row.percentageOfTotal / 100) * plotHeight;
          return (
            <circle key={row.stage} cx={x} cy={y} r="5" fill="var(--nb-series-1)">
              <title>{`${row.percentageOfTotal}% of total`}</title>
            </circle>
          );
        })}
      </svg>
    </div>
  );
}

export function BusinessChart({
  rows,
  includeZero,
  viewAll,
  onOpenLead,
}: {
  rows: OverviewAnalytics["newBusinessVsRepeatBusiness"];
  includeZero: boolean;
  viewAll: boolean;
  onOpenLead: (leadId: string) => void;
}) {
  const filtered = rows.filter((row) => includeZero || row.businessValue === null || row.businessValue > 0);
  const visible = viewAll ? filtered : filtered.slice(0, 15);
  if (!visible.length)
    return (
      <CardState message="No Level 5 or Level 6 business matches the selected filters." />
    );
  const max = Math.max(
    ...visible.flatMap((row) => [moneyValue(row.newBusinessPipeline), moneyValue(row.repeatRevenue)]),
    1,
  );
  const maxActivity = Math.max(...visible.map((row) => row.activityCount), 1);
  return (
    <div className={styles.businessChart}>
      {visible.map((row) => (
        <button
          key={`${row.companyId}-${row.stage}`}
          className={styles.businessColumn}
          onClick={() => onOpenLead(row.leadId)}
          aria-label={`Open ${row.companyName} lead`}
        >
          <span className={styles.businessPlot}>
            <i
              className={styles.newBusinessBar}
              style={{
                height: `${Math.max(4, (moneyValue(row.newBusinessPipeline) / max) * 180)}px`,
              }}
              title={`New business pipeline: ${compactCurrency(row.newBusinessPipeline)}`}
            />
            <i
              className={styles.repeatBusinessBar}
              style={{
                height: `${Math.max(4, (moneyValue(row.repeatRevenue) / max) * 180)}px`,
              }}
              title={`Repeat revenue: ${compactCurrency(row.repeatRevenue)}`}
            />
            <b
              className={styles.activityMarker}
              style={{ bottom: `${(row.activityCount / maxActivity) * 150}px` }}
            >
              {row.activityCount}
            </b>
          </span>
          <strong>{row.companyName}</strong>
          <small>
            {row.stage} · {compactCurrency(row.businessValue)}
          </small>
          <span className={styles.richTooltip} role="tooltip">
            {row.clientType} · {row.businessType}
            <br />
            Owner: {row.ownerName}
            <br />
            Requirements: {row.requirementsCount}
            <br />
            Connected calls: {row.connectedCallCount}
            <br />
            Latest: {row.latestActivityType ?? "No activity"}
            {row.latestActivityBy ? ` by ${row.latestActivityBy}` : ""}
          </span>
        </button>
      ))}
    </div>
  );
}

type CompanyChartSort = "leads" | "requirements" | "completeness" | "name";

export function CompanyPowerBiChart({
  rows,
  onCompany,
}: {
  rows: OverviewAnalytics["companyAnalysis"];
  onCompany: (id: string) => void;
}) {
  const [sortBy, setSortBy] = useState<CompanyChartSort>("leads");
  const [page, setPage] = useState(0);
  const sortedRows = useMemo(() => {
    const sorted = [...rows];
    sorted.sort((a, b) => {
      let difference = 0;
      if (sortBy === "requirements")
        difference = b.requirementsCount - a.requirementsCount;
      else if (sortBy === "completeness")
        difference = b.informationCompleteness - a.informationCompleteness;
      if (sortBy === "name") return a.companyName.localeCompare(b.companyName);
      if (sortBy === "leads") difference = b.leadCount - a.leadCount;
      return difference || a.companyName.localeCompare(b.companyName);
    });
    return sorted;
  }, [rows, sortBy]);
  const pageCount = Math.max(1, Math.ceil(sortedRows.length / 5));
  const activePage = Math.min(page, pageCount - 1);
  const start = activePage * 5;
  const visibleRows = sortedRows.slice(start, start + 5);
  const rawMaximum = Math.max(
    ...sortedRows.flatMap((row) => [row.leadCount, row.requirementsCount]),
    1,
  );
  const axisMaximum = Math.max(5, Math.ceil(rawMaximum / 5) * 5);
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  if (!rows.length)
    return (
      <section className={`${styles.chartCard} ${styles.companyBiCard}`}>
        <div className={styles.cardHeader}>
          <div><h3>Company-based analysis</h3></div>
        </div>
        <CardState message="No companies match the selected filters." />
      </section>
    );

  return (
    <section className={`${styles.chartCard} ${styles.companyBiCard}`}>
      <div className={styles.cardHeader}>
        <div>
          <h3>Company-based analysis</h3>
        </div>
        <label className={styles.companyBiSort}>
          Sort by
          <Select
            className="min-w-[185px] max-[760px]:w-full"
            triggerClassName="min-h-[35px] rounded-[8px] border border-[color:var(--an-border)] bg-[var(--an-panel)] px-[9px] text-[11px] text-[color:var(--an-text)]"
            value={sortBy}
            aria-label="Sort company analysis"
            onChange={(event) => {
              setSortBy(event.target.value as CompanyChartSort);
              setPage(0);
            }}
          >
            <option value="leads">Most leads</option>
            <option value="requirements">Most requirements</option>
            <option value="completeness">
              Highest information completeness
            </option>
            <option value="name">Company name</option>
          </Select>
        </label>
      </div>
      <div className={styles.companyBiLegend}>
        <span>
          <i className={styles.companyLeadLegend} /> Leads
        </span>
        <span>
          <i className={styles.companyRequirementLegend} /> Requirements
        </span>
        <small>Shared scale: 0–{axisMaximum}</small>
      </div>
      <div className={styles.companyBiAxis} aria-hidden="true">
        <span />
        <div>
          {ticks.map((tick) => (
            <i key={tick} style={{ left: `${tick * 100}%` }}>
              {Math.round(axisMaximum * tick)}
            </i>
          ))}
        </div>
      </div>
      <div className={styles.companyBiRows}>
        {visibleRows.map((row, index) => (
          <button
            key={row.companyId}
            className={styles.companyBiRow}
            onClick={() => onCompany(row.companyId)}
            aria-label={`${row.companyName}, rank ${start + index + 1}, ${row.leadCount} leads, ${row.requirementsCount} requirements`}
          >
            <span className={styles.companyBiIdentity}>
              <b>#{start + index + 1}</b>
              <span>
                <strong>{row.companyName}</strong>
                <small>
                  {row.informationCompleteness}% information complete
                </small>
              </span>
            </span>
            <span className={styles.companyBiSeries}>
              <span>
                <small>Leads</small>
                <i>
                  <b
                    className={styles.companyLeadBar}
                    style={{ width: `${(row.leadCount / axisMaximum) * 100}%` }}
                  />
                </i>
                <strong>{row.leadCount}</strong>
              </span>
              <span>
                <small>Requirements</small>
                <i
                  className={
                    row.requirementsCount ? undefined : styles.zeroTrack
                  }
                >
                  <b
                    className={styles.companyRequirementBar}
                    style={{
                      width: `${(row.requirementsCount / axisMaximum) * 100}%`,
                    }}
                  />
                </i>
                <strong>{row.requirementsCount}</strong>
              </span>
            </span>
          </button>
        ))}
      </div>
      <footer className={styles.companyBiFooter}>
        <span>
          Showing {start + 1}–{Math.min(start + 5, sortedRows.length)} of{" "}
          {sortedRows.length} companies
        </span>
        <div>
          <button
            type="button"
            disabled={activePage === 0}
            onClick={() => setPage(Math.max(0, activePage - 1))}
          >
            Previous
          </button>
          <b>
            {activePage + 1} / {pageCount}
          </b>
          <button
            type="button"
            disabled={activePage >= pageCount - 1}
            onClick={() => setPage(Math.min(pageCount - 1, activePage + 1))}
          >
            Next
          </button>
        </div>
      </footer>
    </section>
  );
}

export function CompanyTables({
  data,
  mode,
  onMode,
  onCompany,
}: {
  data: OverviewAnalytics;
  mode: "requirements" | "leads";
  onMode: (mode: "requirements" | "leads") => void;
  onCompany: (id: string) => void;
}) {
  const [viewAll, setViewAll] = useState(false);
  const [sortBy, setSortBy] = useState<"requirements" | "pipeline" | "revenue">(
    "requirements",
  );
  const requirementRows = [...data.requirementContributors].sort((a, b) => {
    if (sortBy === "pipeline") return moneyValue(b.openPipeline) - moneyValue(a.openPipeline);
    if (sortBy === "revenue") return moneyValue(b.wonRevenue) - moneyValue(a.wonRevenue);
    return b.requirementCount - a.requirementCount;
  });
  const visibleRequirements = viewAll
    ? requirementRows
    : requirementRows.slice(0, 15);
  const visibleCompanies = viewAll
    ? data.companyWiseLeads
    : data.companyWiseLeads.slice(0, 15);
  return (
    <section className={`${styles.tableCard} ${styles.companyTableCard}`}>
      <div className={styles.cardHeader}>
        <div
          className={styles.companyViewControl}
          role="group"
          aria-label="Company table view"
        >
          <span>Table view</span>
          <div className={styles.companyViewToggle}>
            <button
              type="button"
              className={mode === "requirements" ? styles.toggleActive : ""}
              aria-pressed={mode === "requirements"}
              onClick={() => onMode("requirements")}
            >
              Requirement contributors
            </button>
            <button
              type="button"
              className={mode === "leads" ? styles.toggleActive : ""}
              aria-pressed={mode === "leads"}
              onClick={() => onMode("leads")}
            >
              Company-wise leads
            </button>
          </div>
        </div>
        <div className={styles.companyTableHeading}>
          <h3>
            {mode === "requirements"
              ? "Requirement contributors"
              : "Company-wise leads"}
          </h3>
          <p>
            {mode === "requirements"
              ? "Companies ranked by requirements, pipeline, or won revenue"
              : "Lead volume, ownership, stage mix, and information quality by company"}
          </p>
        </div>
        <div className={styles.companyTableControls}>
          {mode === "requirements" && (
            <label>
              Sort by
              <Select
                className="min-w-[190px] max-[520px]:w-full"
                triggerClassName="min-h-[36px] rounded-[8px] border border-[color:var(--an-border)] bg-[var(--an-panel)] px-[10px] text-[12px] text-[color:var(--an-text)]"
                value={sortBy}
                onChange={(event) =>
                  setSortBy(
                    event.target.value as
                      "requirements" | "pipeline" | "revenue",
                  )
                }
                aria-label="Sort companies"
              >
                <option value="requirements">Most requirements</option>
                <option value="pipeline">Highest pipeline</option>
                <option value="revenue">Highest revenue</option>
              </Select>
            </label>
          )}
          <button
            className={styles.secondaryButton}
            onClick={() => setViewAll((value) => !value)}
          >
            {viewAll ? "Show top 15" : "View all"}
          </button>
        </div>
      </div>
      {mode === "requirements" ? (
        <div className={styles.tableScroll}>
          <table>
                <thead>
                  <tr>
                    <th>Company</th>
                    <th>Requirements</th>
                    <th>Status distribution</th>
                    <th>Owner</th>
                    <th>Current lead owner</th>
                    <th>Open pipeline</th>
                    <th>Won revenue</th>
                    <th>Last requirement</th>
                  </tr>
                </thead>
                <tbody>
                  {!data.requirementContributors.length && (
                    <tr><td colSpan={8}><CardState message="No requirements match the selected filters." /></td></tr>
                  )}
                  {visibleRequirements.map((row) => (
                    <tr key={row.companyId}>
                      <td>
                        <button
                          className={styles.textButton}
                          onClick={() => onCompany(row.companyId)}
                        >
                          {row.companyName}
                        </button>
                      </td>
                      <td>{row.requirementCount}</td>
                      <td>
                        {Object.entries(row.requirementStatusDistribution)
                          .map(([status, count]) => `${status}: ${count}`)
                          .join(", ")}
                      </td>
                      <td>{row.requirementOwner ?? "—"}</td>
                      <td>{row.currentLeadOwners.join(", ") || "—"}</td>
                      <td>{compactCurrency(row.openPipeline)}</td>
                      <td>{compactCurrency(row.wonRevenue)}</td>
                      <td>
                        {row.lastRequirementAt
                          ? new Date(row.lastRequirementAt).toLocaleDateString(
                              "en-IN",
                            )
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
          </table>
        </div>
      ) : (
        <div className={styles.tableScroll}>
          <table>
                <thead>
                  <tr>
                    <th>Company</th>
                    <th>Leads</th>
                    <th>Owners</th>
                    <th>Current stages</th>
                    <th>Average score</th>
                    <th>Completeness</th>
                  </tr>
                </thead>
                <tbody>
                  {!data.companyWiseLeads.length && (
                    <tr><td colSpan={6}><CardState message="No companies match the selected filters." /></td></tr>
                  )}
                  {visibleCompanies.map((row) => (
                    <tr key={row.companyId}>
                      <td>
                        <button
                          className={styles.textButton}
                          onClick={() => onCompany(row.companyId)}
                        >
                          {row.companyName}
                        </button>
                      </td>
                      <td>{row.leadCount}</td>
                      <td>{row.owners.join(", ")}</td>
                      <td>
                        {Object.entries(row.currentStageDistribution)
                          .map(([stage, count]) => `${stage}: ${count}`)
                          .join(", ")}
                      </td>
                      <td>{row.averageLeadScore}</td>
                      <td>{row.informationCompleteness}%</td>
                    </tr>
                  ))}
                </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
