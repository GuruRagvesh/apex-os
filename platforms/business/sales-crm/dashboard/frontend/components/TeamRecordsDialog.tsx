"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { classifyCrmError } from "@apex/sales-crm-shared";
import { salesCrmTeamDashboardApi, type TeamFilterParams, type TeamPanelId, type TeamRecordsMeasure } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import { DataTable, type Column } from "./analytics-ui";
import { leadHref } from "../lib/dashboard-url";
import styles from "../styles/sales-analytics.module.css";

export interface TeamRecordsRequest { panel: TeamPanelId; title: string; subjectId?: string; subjectStage?: string; measure?: TeamRecordsMeasure }

type Row = Record<string, string | number | null>;
export const when = (iso: unknown) => (typeof iso === "string" && iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "—");
const text = (value: unknown) => (value === null || value === undefined || value === "" ? "—" : String(value));

/**
 * The records behind one team Dashboard panel row, read from the server with the panel's own predicate, the same filters and the
 * viewer's scope, so the list always matches the number that was clicked. Lead names open the exact lead when the viewer may open
 * Leads (the Leads screen authorises it again). Paged on the server.
 */
export default function TeamRecordsDialog({ request, filters, userId, canOpenLeads, onClose }: { request: TeamRecordsRequest; filters: TeamFilterParams; userId: string; canOpenLeads: boolean; onClose: () => void }) {
  const [offset, setOffset] = useState(0);
  const { panel, subjectId, subjectStage, measure } = request;
  const query = useQuery({
    queryKey: ["sales-crm", "team-dashboard", userId, "records", panel, subjectId ?? "", subjectStage ?? "", measure ?? "", offset, JSON.stringify(filters)],
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => salesCrmTeamDashboardApi.records(panel, { ...filters, subjectId, subjectStage, measure, offset }, signal),
  });
  const lead: Column<Row> = { key: "lead", label: "Lead", render: (row) => (canOpenLeads && row.leadId ? <Link className={styles.link} href={leadHref(String(row.leadId))}>{text(row.lead)}</Link> : text(row.lead)) };
  const columns: Record<TeamPanelId, Column<Row>[]> = {
    // Source (owner 2026-12-19): the form the lead was added through, Add Lead or Add LinkedIn Lead.
    "leads-by-person": [lead, { key: "company", label: "Company", render: (r) => text(r.company) }, { key: "source", label: "Source", render: (r) => text(r.addedThrough) }, { key: "stage", label: "Current stage", render: (r) => text(r.stage) }, { key: "creator", label: "Created by", render: (r) => text(r.creator) }, { key: "created", label: "Created", render: (r) => when(r.createdAt) }],
    funnel: [lead, { key: "company", label: "Company", render: (r) => text(r.company) }, { key: "stage", label: "Current stage", render: (r) => text(r.stage) }, { key: "owner", label: "Owner", render: (r) => text(r.owner) }, { key: "created", label: "Created", render: (r) => when(r.createdAt) }],
    "calls-by-person": [lead, { key: "company", label: "Company", render: (r) => text(r.company) }, { key: "what", label: "Call / follow-up", render: (r) => text(r.description) }, { key: "at", label: "Scheduled", render: (r) => when(r.scheduledAt) }, { key: "status", label: "Status", render: (r) => text(r.status) }, { key: "done", label: "Completed", render: (r) => when(r.completedAt) }],
    "new-leads": [lead, { key: "company", label: "Company", render: (r) => text(r.company) }, { key: "created", label: "Created", render: (r) => when(r.createdAt) }, { key: "creator", label: "Created by", render: (r) => text(r.creator) }],
    "stage-changes": [lead, { key: "company", label: "Company", render: (r) => text(r.company) }, { key: "from", label: "From", render: (r) => text(r.previousStage) }, { key: "to", label: "To", render: (r) => text(r.newStage) }, { key: "now", label: "Current stage", render: (r) => text(r.currentStage) }, { key: "at", label: "Changed", render: (r) => when(r.changedAt) }],
    activities: [lead, { key: "company", label: "Company", render: (r) => text(r.company) }, { key: "type", label: "Activity", render: (r) => text(r.activityType) }, { key: "at", label: "When", render: (r) => when(r.occurredAt) }],
  };
  const leadColumns: Column<Row>[] = [lead, { key: "company", label: "Company", render: (r) => text(r.company) }, { key: "now", label: "Current stage", render: (r) => text(r.currentStage) }, { key: "entries", label: panel === "activities" ? "Activities" : "Changes", numeric: true, render: (r) => text(r.entries) }, { key: "last", label: panel === "activities" ? "Last activity" : "Last changed", render: (r) => when(r.lastAt) }];
  const failure = query.isError ? classifyCrmError(query.error) : null;
  const data = query.data;
  const rows = (data?.records ?? []) as Row[];
  const pageSize = data?.pageSize ?? 100;
  const subtitle = !data ? "Loading…"
    : data.status === "pending" ? "Date definition pending owner confirmation"
    : measure === "leads" ? `${data.total} lead${data.total === 1 ? "" : "s"}${data.range.status === "ok" ? ` · ${data.range.label}` : ""}`
    : panel === "activities" && data.label ? data.label
    : panel === "calls-by-person" ? `${data.done ?? 0} done · ${data.planned ?? 0} planned · ${data.range.status === "ok" ? data.range.label : ""}`
    : `${data.total} record${data.total === 1 ? "" : "s"}${data.range.status === "ok" ? ` · ${data.range.label}` : ""}`;
  return (
    <CrmDialog
      id="team-dashboard-records"
      title={request.title}
      subtitle={subtitle}
      onClose={onClose}
      requiredAction="dashboard.analytics.view"
      className={styles.recordsDialog}
      footer={(
        <>
          {data && data.total > pageSize && (
            <span className={styles.asOf}>
              Showing {offset + 1}–{Math.min(offset + pageSize, data.total)} of {data.total}{" "}
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - pageSize))}>Previous</button>{" "}
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} disabled={offset + pageSize >= data.total} onClick={() => setOffset(offset + pageSize)}>Next</button>
            </span>
          )}
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose}>Close</button>
        </>
      )}
    >
      {query.isPending && <p role="status" className={styles.state}>Loading records…</p>}
      {failure && failure.kind !== "cancelled" && <p role="alert" className={styles.state}>{failure.message || "The records could not be loaded."}</p>}
      {data && data.status === "ok" && <DataTable caption={request.title} empty="No records match these filters." rowKey={(row, index) => String(row.id ?? row.leadId ?? index)} rows={rows} columns={measure === "leads" ? leadColumns : columns[panel]} />}
    </CrmDialog>
  );
}
