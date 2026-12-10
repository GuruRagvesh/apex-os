"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { classifyCrmError, type DashboardDrilldownKind, type DashboardSectionParams } from "@apex/sales-crm-shared";
import { salesCrmDashboardApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import { DataTable, type Column } from "./analytics-ui";
import { leadHref } from "../lib/dashboard-url";
import { leadName } from "../lib/lead-name";
import styles from "../styles/sales-analytics.module.css";

export interface DrillRequest { kind: DashboardDrilldownKind; title: string; previousStage?: string; newStage?: string }

type Row = Record<string, unknown> & { id: string; leadId: string; company: string };
const when = (iso: unknown) => (typeof iso === "string" ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—");

/**
 * The records behind a clicked metric, read from the server under the current filters and the viewer's scope. Each row opens the exact
 * lead (`/sales-crm/leads?leadId=`); the Leads screen authorises it again, and the browser's Back returns to this Dashboard view.
 */
export default function RecordsDialog({ request, params, userId, canOpenLeads, onClose }: { request: DrillRequest; params: DashboardSectionParams; userId: string; canOpenLeads: boolean; onClose: () => void }) {
  const { kind, previousStage, newStage } = request;
  const query = useQuery({
    queryKey: ["sales-crm", "dashboard", userId, "drilldown", kind, previousStage ?? "", newStage ?? "", JSON.stringify(params)],
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => salesCrmDashboardApi.drilldown(kind, { ...params, ...(previousStage ? { previousStage, newStage } : {}) }, signal),
  });
  const lead: Column<Row> = { key: "lead", label: "Lead", render: (row) => (canOpenLeads ? <Link className={styles.link} href={leadHref(row.leadId)}>{leadName(row.poc as string)}</Link> : leadName(row.poc as string)) };
  const company: Column<Row> = { key: "company", label: "Company", render: (row) => String(row.company ?? "—") };
  const columns: Column<Row>[] = kind === "stage-transition"
    ? [lead, company, { key: "from", label: "From", render: (r) => String(r.previousStage) }, { key: "to", label: "To", render: (r) => String(r.newStage) }, { key: "now", label: "Stage now", render: (r) => String(r.currentStage ?? "—") }, { key: "at", label: "Last change", render: (r) => when(r.changedAt) }]
    : kind === "stage-movement"
    ? [lead, company, { key: "from", label: "From", render: (r) => String(r.previousStage) }, { key: "to", label: "To", render: (r) => String(r.newStage) }, { key: "actor", label: "Changed by", render: (r) => String(r.actor) }, { key: "at", label: "When", render: (r) => when(r.changedAt) }]
    : kind === "high-score"
      ? [lead, company, { key: "score", label: "Score", numeric: true, render: (r) => String(r.score ?? "—") }, { key: "stage", label: "Stage", render: (r) => String(r.stage) }, { key: "owner", label: "Owner", render: (r) => String(r.owner) }]
      : kind === "information-added"
        ? [lead, company, { key: "fields", label: "Fields added", render: (r) => (Array.isArray(r.fields) ? r.fields.join(", ") : String(r.fieldsAdded)) }, { key: "actor", label: "Added by", render: (r) => String(r.actor) }, { key: "at", label: "When", render: (r) => when(r.addedAt) }]
        : [lead, company, { key: "type", label: "Type", render: (r) => String(r.type) }, { key: "due", label: "Due", render: (r) => when(r.dueAt) }, { key: "status", label: "Status", render: (r) => String(r.status) }, { key: "who", label: "Responsible", render: (r) => String(r.responsible) }, { key: "late", label: "Days overdue", numeric: true, render: (r) => String(r.daysOverdue ?? 0) }];
  const failure = query.isError ? classifyCrmError(query.error) : null;
  const rows = (query.data?.records ?? []) as Row[];
  return (
    <CrmDialog
      id="dashboard-records"
      title={request.title}
      subtitle={query.data ? (query.data.total > rows.length ? `Showing ${rows.length} of ${query.data.total}` : `${query.data.total} record${query.data.total === 1 ? "" : "s"}`) : "Loading…"}
      onClose={onClose}
      kind="info"
      requiredAction="crm.workspace.open"
      className={styles.recordsDialog}
      footer={<button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose}>Close</button>}
    >
      {query.isPending && <p role="status" className={styles.state}>Loading records…</p>}
      {failure && failure.kind !== "cancelled" && <p role="alert" className={styles.state}>{failure.message || "The records could not be loaded."}</p>}
      {query.data && <DataTable caption={request.title} empty="No records match these filters." rowKey={(row) => row.id} rows={rows} columns={columns} />}
    </CrmDialog>
  );
}
