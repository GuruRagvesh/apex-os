"use client";

import type { DashboardOwnerRow } from "@apex/sales-crm-shared";
import styles from "@apex/sales-crm-shared/styles/dashboard.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

export default function OwnerPerformance({ data }: { data: DashboardOwnerRow[] }) {
  return (
    <div className={ui["ui-card"]}>
      <div className={ui["ui-card-header"]}>
        <h3 className={ui["ui-card-title"]}>Owner Performance</h3>
      </div>
      <div className={`${ui["ui-card-body"]} ${styles["dash-owner-body"]}`}>
        <div className={styles["dash-owner-scroll"]}>
          <table className={ui["ui-table"]}>
            <caption className="sr-only">Owner performance</caption>
            <thead>
              <tr>
                <th scope="col">Owner</th>
                <th scope="col">Leads</th>
                <th scope="col">Follow-ups</th>
                <th scope="col">Reqs</th>
                <th scope="col">Deals</th>
                <th scope="col">Risk</th>
                <th scope="col">Duplicates</th>
              </tr>
            </thead>
            <tbody>
              {data.length === 0 ? (
                <tr><td colSpan={7} className={styles["dash-owner-empty"]}>No owners to show for this view.</td></tr>
              ) : data.map((owner) => (
                <tr key={owner.ownerId}>
                  <th scope="row" className={`${styles["dash-perf-owner"]} ${styles["dash-owner-name"]}`} title={owner.ownerName}>{owner.ownerName}</th>
                  <td>{owner.leads}</td>
                  <td>{owner.followups}</td>
                  <td>{owner.requirements}</td>
                  <td>{owner.deals}</td>
                  <td><span className={`${ui["ui-badge"]} ${owner.risk > 0 ? ui["ui-badge-danger"] : ui["ui-badge-success"]}`}>{owner.risk}</span></td>
                  <td>{owner.duplicateAttempts}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
