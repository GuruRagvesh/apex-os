"use client";

import { Select } from "@apex/shared-ui";
import { useMemo, useState } from "react";
import type { LifecycleAnalytics } from "@apex/sales-crm-shared";
import styles from "../styles/analytics-production.module.css";
import { ANALYTICS_STAGES } from "../lib/analytics-view";
import { HEATMAP_CELL_WIDTH, HEATMAP_LABEL_COLUMN, HEATMAP_STRONG_FROM, heatmapIntensity, heatmapTableWidth } from "../lib/heatmap-geometry";
import { CardState } from "./AnalyticsCommon";

export function LifecycleGrid({
  data,
  onCell,
  hideZeros = false,
}: {
  data: LifecycleAnalytics;
  /** Opens a movement's details; without it the grid is read-only (each cell still announces its count). */
  onCell?: (previous: string, next: string) => void;
  hideZeros?: boolean;
}) {
  const stages = data.stages.length ? data.stages : [...ANALYTICS_STAGES];
  const lookup = new Map(
    data.transitions.reduce<
      Array<[string, { count: number; forward: number; backward: number }]>
    >((rows, row) => {
      const key = `${row.previousStage}|${row.newStage}`;
      const current = rows.find(([candidate]) => candidate === key);
      if (current) {
        current[1].count += row.movementCount;
        current[1][row.direction] += row.movementCount;
      } else {
        rows.push([
          key,
          {
            count: row.movementCount,
            forward: row.direction === "forward" ? row.movementCount : 0,
            backward: row.direction === "backward" ? row.movementCount : 0,
          },
        ]);
      }
      return rows;
    }, []),
  );
  const rowTotals = new Map(
    stages.map((stage) => [
      stage,
      stages.reduce(
        (sum, next) => sum + (lookup.get(`${stage}|${next}`)?.count ?? 0),
        0,
      ),
    ]),
  );
  const columnTotals = new Map(
    stages.map((stage) => [
      stage,
      stages.reduce(
        (sum, previous) =>
          sum + (lookup.get(`${previous}|${stage}`)?.count ?? 0),
        0,
      ),
    ]),
  );
  const grandTotal = Array.from(rowTotals.values()).reduce(
    (sum, count) => sum + count,
    0,
  );
  const max = Math.max(
    ...Array.from(lookup.values()).map((movement) => movement.count),
    1,
  );
  const tableWidth = heatmapTableWidth(stages.length);
  return (
    <div className={styles.heatmapScroll} role="region" aria-label="Stage movement heatmap" tabIndex={0}>
      <table className={`${styles.heatmap} ${styles.numericHeatmap}`} style={{ width: tableWidth }}>
        <caption className={styles.srOnly}>
          Stage movements. Each row is the previous stage and each column is the new stage; a cell holds the number of movements and its share of that row&apos;s outgoing movements. The table scrolls sideways inside this region when it is wider than the page.
        </caption>
        <colgroup>
          <col style={{ width: HEATMAP_LABEL_COLUMN }} />
          {stages.map((stage) => (
            <col key={stage} style={{ width: HEATMAP_CELL_WIDTH }} />
          ))}
          <col style={{ width: HEATMAP_CELL_WIDTH }} />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">
              Previous stage ↓<br />
              New stage →
            </th>
            {stages.map((stage) => (
              <th key={stage} scope="col">{stage}</th>
            ))}
            <th scope="col" className={styles.heatmapTotalHeading}>Total out</th>
          </tr>
        </thead>
        <tbody>
          {stages.map((previous) => (
            <tr key={previous}>
              <th scope="row">{previous}</th>
              {stages.map((next) => {
                const movement = lookup.get(`${previous}|${next}`);
                const count = movement?.count ?? 0;
                const rowTotal = rowTotals.get(previous) ?? 0;
                const share = rowTotal ? (count / rowTotal) * 100 : 0;
                const intensity = heatmapIntensity(count, max);
                const direction = movement
                  ? movement.backward > movement.forward
                    ? "backward"
                    : "forward"
                  : "none";
                return (
                  <td key={next}>
                    <button
                      disabled={!count}
                      className={[
                        count ? styles.heatmapHot : styles.heatmapZero,
                        count && intensity >= HEATMAP_STRONG_FROM ? styles.heatmapStrong : "",
                        count
                          ? direction === "backward"
                            ? styles.heatmapBackward
                            : next === "Closed" ||
                                next === "Invalid" ||
                                next === "Hold"
                              ? styles.heatmapExit
                              : next === "Level 5" || next === "Level 6"
                                ? styles.heatmapConversion
                                : ""
                          : "",
                      ].filter(Boolean).join(" ")}
                      style={count ? ({ "--hm-intensity": `${intensity}%` } as React.CSSProperties) : undefined}
                      onClick={onCell ? () => onCell(previous, next) : undefined}
                      aria-disabled={onCell ? undefined : true}
                      aria-label={`${previous} to ${next}: ${count} movements, ${share.toFixed(1)} percent of outgoing movements`}
                    >
                      {count || !hideZeros ? <strong>{count}</strong> : null}
                      {count ? <small>{share.toFixed(1)}%</small> : null}
                    </button>
                  </td>
                );
              })}
              <td className={styles.heatmapTotalCell}>
                <strong>{rowTotals.get(previous) ?? 0}</strong>
                <small>out</small>
              </td>
            </tr>
          ))}
          <tr className={styles.heatmapTotalsRow}>
            <th scope="row">Total in</th>
            {stages.map((stage) => (
              <td key={stage} className={styles.heatmapTotalCell}>
                <strong>{columnTotals.get(stage) ?? 0}</strong>
                <small>in</small>
              </td>
            ))}
            <td
              className={`${styles.heatmapTotalCell} ${styles.grandTotalCell}`}
            >
              <strong>{grandTotal}</strong>
              <small>total</small>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
/** `onPerson` (optional) turns each employee name into a control that narrows the report to that person. */
export function PersonTransitionMatrix({ data, onPerson }: { data: LifecycleAnalytics; onPerson?: (personId: string) => void }) {
  const movements = Array.from(
    new Set(
      data.transitions.map((row) => `${row.previousStage} → ${row.newStage}`),
    ),
  );
  const people = Array.from(
    new Map(
      data.transitions.map((row) => [
        row.employeeId,
        {
          id: row.employeeId,
          name: row.employeeName,
          department: row.departmentName,
        },
      ]),
    ).values(),
  );
  const counts = new Map(
    data.transitions.map((row) => [
      `${row.employeeId}|${row.previousStage} → ${row.newStage}`,
      row.movementCount,
    ]),
  );
  if (!people.length)
    return (
      <CardState message="No employee stage movements match the filters." />
    );
  return (
    <div className={styles.tableScroll}>
      <table>
        <thead>
          <tr>
            <th>Employee</th>
            <th>Department</th>
            {movements.map((movement) => (
              <th key={movement}>{movement}</th>
            ))}
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {people.map((person) => {
            const values = movements.map(
              (movement) => counts.get(`${person.id}|${movement}`) ?? 0,
            );
            return (
              <tr key={person.id}>
                <td>{onPerson ? <button type="button" className={styles.linkButton} onClick={() => onPerson(person.id)} aria-label={`Show only ${person.name}`}>{person.name}</button> : person.name}</td>
                <td>{person.department || "—"}</td>
                {values.map((value, index) => (
                  <td key={movements[index]}>{value}</td>
                ))}
                <td>{values.reduce((sum, value) => sum + value, 0)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

type LifecycleSort = "count" | "share" | "from" | "to";

export function LifecycleNumbers({
  data,
  onTransition,
}: {
  data: LifecycleAnalytics;
  onTransition: (previous: string, next: string) => void;
}) {
  const [sortBy, setSortBy] = useState<LifecycleSort>("count");
  const [viewAll, setViewAll] = useState(false);
  const [showNumericHeatmap] = useState(true);
  const [hideZeros, setHideZeros] = useState(false);
  const derived = useMemo(() => {
    const transitionMap = new Map<
      string,
      {
        previousStage: string;
        newStage: string;
        movementCount: number;
        forward: number;
        backward: number;
      }
    >();
    const employeeMap = new Map<
      string,
      {
        id: string;
        name: string;
        department: string;
        total: number;
        forward: number;
        backward: number;
        level5: number;
        level6: number;
        paths: Map<string, number>;
      }
    >();

    for (const row of data.transitions) {
      const key = `${row.previousStage}|${row.newStage}`;
      const transition = transitionMap.get(key) ?? {
        previousStage: row.previousStage,
        newStage: row.newStage,
        movementCount: 0,
        forward: 0,
        backward: 0,
      };
      transition.movementCount += row.movementCount;
      transition[row.direction] += row.movementCount;
      transitionMap.set(key, transition);

      const employee = employeeMap.get(row.employeeId) ?? {
        id: row.employeeId,
        name: row.employeeName,
        department: row.departmentName,
        total: 0,
        forward: 0,
        backward: 0,
        level5: 0,
        level6: 0,
        paths: new Map<string, number>(),
      };
      employee.total += row.movementCount;
      employee[row.direction] += row.movementCount;
      if (row.newStage === "Level 5") employee.level5 += row.movementCount;
      if (row.newStage === "Level 6") employee.level6 += row.movementCount;
      employee.paths.set(
        key,
        (employee.paths.get(key) ?? 0) + row.movementCount,
      );
      employeeMap.set(row.employeeId, employee);
    }

    const transitions = Array.from(transitionMap.values());
    const total = transitions.reduce((sum, row) => sum + row.movementCount, 0);
    const stageFlow = data.stages.map((stage) => {
      const inbound = transitions
        .filter((row) => row.newStage === stage)
        .reduce((sum, row) => sum + row.movementCount, 0);
      const outboundRows = transitions.filter(
        (row) => row.previousStage === stage,
      );
      const outbound = outboundRows.reduce(
        (sum, row) => sum + row.movementCount,
        0,
      );
      const top = [...outboundRows].sort(
        (a, b) => b.movementCount - a.movementCount,
      )[0];
      return { stage, inbound, outbound, net: inbound - outbound, top };
    });
    const employees = Array.from(employeeMap.values())
      .map((employee) => {
        const topPath = Array.from(employee.paths.entries()).sort(
          (a, b) => b[1] - a[1],
        )[0];
        return { ...employee, topPath };
      })
      .sort((a, b) => b.total - a.total);

    return {
      transitions,
      total,
      forward: transitions.reduce((sum, row) => sum + row.forward, 0),
      backward: transitions.reduce((sum, row) => sum + row.backward, 0),
      level5: transitions
        .filter((row) => row.newStage === "Level 5")
        .reduce((sum, row) => sum + row.movementCount, 0),
      level6: transitions
        .filter((row) => row.newStage === "Level 6")
        .reduce((sum, row) => sum + row.movementCount, 0),
      stageFlow,
      employees,
    };
  }, [data]);

  const orderedTransitions = useMemo(() => {
    const rows = [...derived.transitions];
    rows.sort((a, b) => {
      if (sortBy === "from")
        return a.previousStage.localeCompare(b.previousStage);
      if (sortBy === "to") return a.newStage.localeCompare(b.newStage);
      if (sortBy === "share")
        return (
          b.movementCount / Math.max(derived.total, 1) -
          a.movementCount / Math.max(derived.total, 1)
        );
      return b.movementCount - a.movementCount;
    });
    return viewAll ? rows : rows.slice(0, 10);
  }, [derived, sortBy, viewAll]);
  const largest = [...derived.transitions].sort(
    (a, b) => b.movementCount - a.movementCount,
  )[0];

  if (showNumericHeatmap) {
    return (
      <section className={`${styles.chartCard} ${styles.numericHeatmapCard}`}>
        <div className={styles.cardHeader}>
          <div>
            <h3>Stage movement numerical heatmap</h3>
          </div>
          <div className={styles.heatmapHeaderActions}>
            <span className={styles.badge}>{derived.total} movements</span>
            <label className={styles.hideZeroToggle}>
              <input
                type="checkbox"
                checked={hideZeros}
                onChange={(event) => setHideZeros(event.target.checked)}
              />
              Hide zero values
            </label>
          </div>
        </div>
        <div className={styles.gridGuide}>
          <strong>How to read:</strong>
          <span>Rows = previous stage</span>
          <span>Columns = new stage</span>
          <span>Large number = movements</span>
          <span>Small number = share of row</span>
          <span>Total out →</span>
          <span>Total in ↓</span>
        </div>
        <LifecycleGrid
          data={data}
          hideZeros={hideZeros}
          onCell={onTransition}
        />
      </section>
    );
  }

  return (
    <>
      <section className={styles.chartCard}>
        <div className={styles.cardHeader}>
          <div>
            <h3>Lifecycle movement summary</h3>
          </div>
          <span className={styles.badge}>{derived.total} movements</span>
        </div>
        <div
          className={`${styles.numericCardGrid} ${styles.lifecycleSummaryGrid}`}
        >
          {[
            ["Total movements", derived.total],
            ["Forward movements", derived.forward],
            ["Backward movements", derived.backward],
            ["Reached Level 5", derived.level5],
            ["Reached Level 6", derived.level6],
            ["Employees changing stages", derived.employees.length],
            ["Distinct transitions", derived.transitions.length],
            ["Largest transition", largest?.movementCount ?? 0],
          ].map(([label, value]) => (
            <article key={label}>
              <span>{label}</span>
              <strong>{value}</strong>
              {label === "Largest transition" && largest ? (
                <small>
                  {largest.previousStage} → {largest.newStage}
                </small>
              ) : null}
            </article>
          ))}
        </div>
      </section>

      <section className={styles.chartCard}>
        <div className={styles.cardHeader}>
          <div>
            <h3>Stage movement numbers</h3>
          </div>
          <div className={styles.tableControls}>
            <label>
              Sort by
              <Select
                value={sortBy}
                triggerClassName="!min-h-[34px] !rounded-[8px] !border !border-solid !border-[color:var(--an-border)] !bg-[var(--an-panel)] !px-[10px] !py-[7px] !text-[10px] !font-bold !text-[color:var(--an-text)]"
                onChange={(event) =>
                  setSortBy(event.target.value as LifecycleSort)
                }
              >
                <option value="count">Highest count</option>
                <option value="share">Highest share</option>
                <option value="from">Previous stage</option>
                <option value="to">New stage</option>
              </Select>
            </label>
            {derived.transitions.length > 10 ? (
              <button
                type="button"
                onClick={() => setViewAll((current) => !current)}
              >
                {viewAll ? "Show top 10" : "View all"}
              </button>
            ) : null}
          </div>
        </div>
        {orderedTransitions.length ? (
          <div className={styles.tableScroll}>
            <table className={styles.numberTable}>
              <thead>
                <tr>
                  <th>Previous stage</th>
                  <th>New stage</th>
                  <th>Count</th>
                  <th>Share</th>
                  <th>Direction</th>
                </tr>
              </thead>
              <tbody>
                {orderedTransitions.map((row) => (
                  <tr key={`${row.previousStage}|${row.newStage}`}>
                    <td>{row.previousStage}</td>
                    <td>
                      <button
                        className={styles.textButton}
                        onClick={() =>
                          onTransition(row.previousStage, row.newStage)
                        }
                      >
                        {row.newStage}
                      </button>
                    </td>
                    <td>
                      <strong>{row.movementCount}</strong>
                    </td>
                    <td>
                      {derived.total
                        ? ((row.movementCount / derived.total) * 100).toFixed(1)
                        : "0.0"}
                      %
                    </td>
                    <td>
                      <span
                        className={
                          row.forward >= row.backward
                            ? styles.forwardBadge
                            : styles.backwardBadge
                        }
                      >
                        {row.forward >= row.backward ? "Forward" : "Backward"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <CardState message="No stage movements match the selected filters." />
        )}
      </section>

      <section className={styles.chartCard}>
        <div className={styles.cardHeader}>
          <div>
            <h3>Stage flow summary</h3>
          </div>
        </div>
        <div className={styles.tableScroll}>
          <table className={styles.numberTable}>
            <thead>
              <tr>
                <th>Stage</th>
                <th>Moved in</th>
                <th>Moved out</th>
                <th>Net movement</th>
                <th>Top destination</th>
              </tr>
            </thead>
            <tbody>
              {derived.stageFlow.map((row) => (
                <tr key={row.stage}>
                  <td>
                    <strong>{row.stage}</strong>
                  </td>
                  <td>{row.inbound}</td>
                  <td>{row.outbound}</td>
                  <td
                    className={
                      row.net > 0
                        ? styles.positiveNumber
                        : row.net < 0
                          ? styles.negativeNumber
                          : undefined
                    }
                  >
                    {row.net > 0 ? "+" : ""}
                    {row.net}
                  </td>
                  <td>
                    {row.top
                      ? `${row.top.newStage} (${row.top.movementCount})`
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={styles.chartCard}>
        <div className={styles.cardHeader}>
          <div>
            <h3>Employee lifecycle performance</h3>
          </div>
          <span className={styles.badge}>
            {derived.employees.length} employees
          </span>
        </div>
        {derived.employees.length ? (
          <div className={styles.tableScroll}>
            <table className={styles.numberTable}>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Department</th>
                  <th>Total changes</th>
                  <th>Forward</th>
                  <th>Backward</th>
                  <th>Reached L5</th>
                  <th>Reached L6</th>
                  <th>Top transition</th>
                </tr>
              </thead>
              <tbody>
                {derived.employees.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.name}</strong>
                    </td>
                    <td>{row.department || "—"}</td>
                    <td>{row.total}</td>
                    <td>{row.forward}</td>
                    <td>{row.backward}</td>
                    <td>{row.level5}</td>
                    <td>{row.level6}</td>
                    <td>
                      {row.topPath
                        ? `${row.topPath[0].replace("|", " → ")} (${row.topPath[1]})`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <CardState message="No employee stage movements match the filters." />
        )}
      </section>
    </>
  );
}
