"use client";

import type { ManagerAnalytics } from "@apex/sales-crm-shared";
import styles from "../styles/analytics-production.module.css";
import { UNASSIGNED_PERSON_ID, compactCurrency } from "../lib/analytics-view";
import { CardState } from "./AnalyticsCommon";

export function FollowupChart({ data }: { data: ManagerAnalytics["followups"] }) {
  if (!data.timeline.length)
    return (
      <CardState message="No follow-up records match the selected filters." />
    );
  const max = Math.max(
    ...data.timeline.flatMap((row) => [
      row.onTime,
      row.completedLate,
      row.overdue,
      row.missed,
      row.pending,
    ]),
    1,
  );
  return (
    <div className={styles.groupedChart}>
      {data.timeline.map((row) => (
        <div className={styles.group} key={row.date}>
          <div className={styles.groupBars}>
            {(
              [
                "onTime",
                "completedLate",
                "overdue",
                "missed",
                "pending",
              ] as const
            ).map((key) => (
              <i
                key={key}
                className={styles[key]}
                style={{ height: `${Math.max(4, (row[key] / max) * 260)}px` }}
              >
                <b>{row[key] || ""}</b>
              </i>
            ))}
          </div>
          <span>
            {new Date(`${row.date}T00:00:00`).toLocaleDateString("en-IN", {
              day: "2-digit",
              month: "short",
            })}
          </span>
        </div>
      ))}
    </div>
  );
}
export function RecentPatternChart({
  data,
}: {
  data: ManagerAnalytics["recentPattern"];
}) {
  if (!data.timeline.length)
    return (
      <CardState message="No recent activity matches the selected filters." />
    );
  const metrics = [
    ["newLeads", "New leads", styles.newLeads],
    ["calls", "Calls", styles.otherCalls],
    ["connectedCalls", "Connected", styles.connectedCalls],
    ["stageChanges", "Stage changes", styles.stageChanges],
    ["informationAdded", "Information", styles.informationAdded],
  ] as const;
  const max = Math.max(
    ...data.timeline.flatMap((row) => metrics.map(([key]) => Number(row[key]))),
    1,
  );
  return (
    <div className={styles.groupedChart}>
      {data.timeline.map((row) => (
        <div className={styles.group} key={row.date}>
          <div className={styles.groupBars}>
            {metrics.map(([key, label, className]) => (
              <i
                key={key}
                className={className}
                title={`${label}: ${row[key]}`}
                style={{
                  height: `${Math.max(4, (Number(row[key]) / max) * 260)}px`,
                }}
              >
                <b>{row[key] || ""}</b>
              </i>
            ))}
          </div>
          <span>
            {new Date(`${row.date}T00:00:00`).toLocaleDateString("en-IN", {
              day: "2-digit",
              month: "short",
            })}
          </span>
        </div>
      ))}
    </div>
  );
}
export function ManagerChart({
  rows,
  onPerson,
}: {
  rows: ManagerAnalytics["personPerformance"];
  onPerson: (id: string) => void;
}) {
  if (!rows.length)
    return <CardState message="No people match the selected filters." />;
  const max = Math.max(...rows.map((row) => row.totalActivity), 1);
  return (
    <div className={styles.managerChart}>
      {rows.map((row) => {
        const otherEngagements = Math.max(
          0,
          row.engagementActivities - row.calls,
        );
        return (
          <button
            className={styles.managerColumn}
            key={row.personId}
            disabled={row.personId === UNASSIGNED_PERSON_ID}
            onClick={() => onPerson(row.personId)}
          >
            <b className={styles.managerTotal}>{row.totalActivity}</b>
            <span className={styles.managerBarArea}>
              <span
                className={styles.managerVerticalStack}
                style={{
                  height: `${Math.max(4, (row.totalActivity / max) * 230)}px`,
                }}
              >
                {[
                  ["newLeads", row.newLeads, "New leads"],
                  ["otherCalls", row.otherCalls, "Other calls"],
                  ["connectedCalls", row.connectedCalls, "Connected calls"],
                  ["otherEngagements", otherEngagements, "Other engagements"],
                  ["stageChanges", row.stageChanges, "Stage changes"],
                  [
                    "informationAdded",
                    row.informationAdded,
                    "Information added",
                  ],
                ].map(
                  ([key, value, label]) =>
                    Number(value) > 0 && (
                      <i
                        key={String(key)}
                        className={styles[String(key)]}
                        style={{ flexGrow: Number(value) }}
                        title={`${label}: ${value}`}
                      >
                        <em>{value}</em>
                      </i>
                    ),
                )}
              </span>
            </span>
            <strong>{row.personName}</strong>
            <small>{row.role ?? "Role unavailable"}</small>
            <small>{row.connectionRate}% connection</small>
          </button>
        );
      })}
    </div>
  );
}


export function ManagerNumbers({
  data,
  onPerson,
}: {
  data: ManagerAnalytics;
  onPerson: (id: string) => void;
}) {
  return (
    <>
      <section className={`${styles.chartCard} ${styles.followupNumberCard}`}>
        <div className={styles.cardHeader}>
          <div>
            <h3>Follow-up performance</h3>
          </div>
          <span className={styles.badge}>
            {data.followups.onTimeRate}% on time
          </span>
        </div>
        <div className={styles.numericCardGrid}>
          {[
            ["On time", data.followups.onTime],
            ["Completed late", data.followups.completedLate],
            ["Pending", data.followups.pending],
            ["Overdue", data.followups.overdue],
            ["Missed", data.followups.missed],
            ["On-time rate", `${data.followups.onTimeRate}%`],
          ].map(([label, value]) => (
            <article key={label}>
              <span>{label}</span>
              <strong>{value}</strong>
            </article>
          ))}
        </div>
      </section>

      <EmployeePerformanceTable data={data} onPerson={onPerson} />
    </>
  );
}

export function EmployeePerformanceTable({
  data,
  onPerson,
}: {
  data: ManagerAnalytics;
  onPerson: (id: string) => void;
}) {
  return (
    <section className={`${styles.chartCard} ${styles.employeeTableCard}`}>
      <div className={styles.cardHeader}>
        <div>
          <h3>Employee performance details</h3>
        </div>
        <span className={styles.badge}>
          {data.personPerformance.length} employee{data.personPerformance.length === 1 ? "" : "s"}
        </span>
      </div>
      {!data.personPerformance.length ? (
        <CardState message="No employee performance matches the selected filters." />
      ) : (
        <div className={styles.tableScroll}>
          <table className={styles.employeeMetricsTable}>
            <thead>
              <tr>
                <th>Employee</th>
                <th>New leads</th>
                <th>Calls</th>
                <th>Connected</th>
                <th>Engagements</th>
                <th>Stage changes</th>
                <th>Information fields</th>
                <th>On time</th>
                <th>Completed late</th>
                <th>Pending</th>
                <th>Overdue</th>
                <th>Missed</th>
                <th>L5/L6 movements</th>
                <th>Portfolio</th>
                <th>Pipeline</th>
                <th>Revenue</th>
              </tr>
            </thead>
            <tbody>
              {data.personPerformance.map((row) => (
                <tr key={row.personId}>
                  <td>
                    {row.personId === UNASSIGNED_PERSON_ID ? (
                      <span title="New leads with no creator on record, or created by someone outside this view">{row.personName}</span>
                    ) : (
                      <button
                        className={styles.textButton}
                        onClick={() => onPerson(row.personId)}
                      >
                        {row.personName}
                      </button>
                    )}
                  </td>
                  <td>{row.newLeads}</td>
                  <td>{row.calls}</td>
                  <td>{row.connectedCalls}</td>
                  <td>{row.engagementActivities}</td>
                  <td>{row.stageChanges}</td>
                  <td>{row.informationAdded}</td>
                  <td>{row.onTimeFollowups}</td>
                  <td>{row.completedLateFollowups}</td>
                  <td>{row.pendingFollowups}</td>
                  <td>{row.overdueFollowups}</td>
                  <td>{row.missedFollowups}</td>
                  <td>{row.conversionsPerformed}</td>
                  <td>{row.currentLeadPortfolio}</td>
                  <td>{compactCurrency(row.pipelineOwned)}</td>
                  <td>{compactCurrency(row.revenueGenerated)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
