"use client";

import Link from "next/link";
import type { DashboardActionBoard } from "@apex/sales-crm-shared";
import styles from "@apex/sales-crm-shared/styles/dashboard.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import { DashboardLinks, leadHref } from "../lib/dashboard-view";

export default function TodayActionBoard({ data, links }: { data: DashboardActionBoard; links: DashboardLinks }) {
  return (
    <div className={`${ui["ui-card"]} ${styles["dash-action-board"]}`}>
      <div className={ui["ui-card-header"]}>
        <div>
          <h3 className={ui["ui-card-title"]}>Today&apos;s Action Board</h3>
          <span className={ui["ui-card-subtitle"]}>Due today and overdue, in your time zone</span>
        </div>
      </div>

      <div className={`${ui["ui-card-body"]} ${styles["dash-action-body"]}`}>
        <div className={styles["dash-action-grid"]}>
          <div className={styles["dash-action-box"]}><span className={styles["dash-action-count"]}>{data.summary.callsDue}</span><span className={styles["dash-action-label"]}>Calls Due</span></div>
          <div className={styles["dash-action-box"]}><span className={styles["dash-action-count"]}>{data.summary.followupsDue}</span><span className={styles["dash-action-label"]}>Follow-ups</span></div>
          <div className={styles["dash-action-box"]}><span className={styles["dash-action-count"]}>{data.summary.meetingsToday}</span><span className={styles["dash-action-label"]}>Meetings</span></div>
          <div className={styles["dash-action-box"]}><span className={styles["dash-action-count"]}>{data.summary.requirementsPending}</span><span className={styles["dash-action-label"]}>Reqs Pending</span></div>
        </div>
        {data.summary.followupsOverdue > 0 && <p role="status" className={styles["dash-hidden"]}>{data.summary.followupsOverdue} overdue on leads you own</p>}

        <div className={styles["dash-action-scroll"]} tabIndex={data.workList.length > 0 ? 0 : undefined} aria-label={data.workList.length > 0 ? "Today action list" : undefined}>
          {data.workList.length === 0 ? (
            <div className={`${ui["ui-empty-state"]} ${styles["dash-action-empty"]}`}><p>No scheduled actions for today.</p></div>
          ) : (
            <ul className={styles["dash-work-list"]} aria-label="Work list">
              {data.workList.map((item) => {
                const body = (
                  <>
                    <div className={styles["dash-work-time"]}>{item.time}</div>
                    <div className={styles["dash-work-details"]}>
                      <span className={styles["dash-work-type"]}>{item.type}{item.status === "Overdue" ? " · Overdue" : ""}</span>
                      <span className={styles["dash-work-company"]}>{item.leadCompany}</span>
                      <span className={styles["dash-work-action"]}>{item.action}</span>
                    </div>
                    <div className={styles["dash-work-owner"]} title={item.owner} aria-hidden="true">{item.owner.slice(0, 1).toUpperCase()}</div>
                  </>
                );
                return (
                  <li key={item.id} className={`${styles["dash-work-item"]} ${links.leads ? ui["ui-card-interactive"] : ""}`}>
                    {links.leads
                      ? <Link href={leadHref(item.leadId)} className={styles["dash-work-link"]} aria-label={`Open lead: ${item.leadCompany}, ${item.type}, ${item.action}`}>{body}</Link>
                      : body}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
