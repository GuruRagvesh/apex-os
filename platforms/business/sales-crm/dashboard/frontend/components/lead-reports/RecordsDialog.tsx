"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { classifyCrmError } from "@apex/sales-crm-shared";
import { type LeadReportFilters, type LeadReportRecords, type LeadReportSlug } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import { useLeadReportSource } from "../../lib/lead-report-source";
import { formatDateTime } from "../../lib/lead-reports";
import { LeadName, Pager, ReportTable, type ReportColumn } from "./ReportTable";
import styles from "../../styles/lead-reports.module.css";

export interface RecordsRequest { title: string; metric: string; row?: string; stage?: string }

type Rec<K extends LeadReportRecords["kind"]> = Extract<LeadReportRecords, { kind: K }> extends { records: Array<infer R> } ? R : never;

/**
 * The records behind one clicked count, read again from the server with the report's applied filters, the clicked row and metric and
 * the viewer's scope (so the list always matches the count), paged on the server. Lead names open the exact lead.
 */
export default function RecordsDialog({ slug, filters, request, userId, timeZone, canOpenLeads, onClose }: {
  slug: LeadReportSlug;
  filters: LeadReportFilters;
  request: RecordsRequest;
  userId: string;
  timeZone: string;
  canOpenLeads: boolean;
  onClose: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const source = useLeadReportSource();
  const query = useQuery({
    queryKey: ["sales-crm", "lead-reports", userId, slug, "records", source.shared ? "shared" : "own", JSON.stringify(filters), request.metric, request.row ?? "", request.stage ?? "", offset],
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => source.records(slug, filters, { metric: request.metric, row: request.row, stage: request.stage, offset }, signal),
  });
  const failure = query.isError ? classifyCrmError(query.error) : null;
  const data = query.data;
  const lead = <T extends { leadId: string; lead: string }>(): ReportColumn<T> => ({ key: "lead", label: "Lead Name", render: (row) => <LeadName leadId={row.leadId} name={row.lead} canOpen={canOpenLeads} /> });
  const when = (value: string | null | undefined) => formatDateTime(value, timeZone);

  const body = () => {
    if (!data || data.kind === "duplicate-group") return null;
    switch (data.kind) {
      case "leads":
        return <ReportTable<Rec<"leads">> caption={request.title} rows={data.records} rowKey={(row) => row.leadId} empty="No leads."
          columns={[lead(), { key: "owner", label: "Lead Owner", render: (r) => r.owner }, { key: "stage", label: "Current Stage", render: (r) => r.stage }, { key: "source", label: "Source", render: (r) => r.source || "—" }, { key: "created", label: "Created On", render: (r) => when(r.createdAt) }]} />;
      case "activities":
        return <ReportTable<Rec<"activities">> caption={request.title} rows={data.records} rowKey={(row) => row.id} empty="No activities."
          columns={[lead(), { key: "type", label: "Activity Type", render: (r) => r.activityType }, { key: "by", label: "Performed By", render: (r) => r.performedBy }, { key: "at", label: "Activity Date/Time", render: (r) => when(r.occurredAt) }]} />;
      case "stage-changes":
        return <ReportTable<Rec<"stage-changes">> caption={request.title} rows={data.records} rowKey={(row) => row.id} empty="No stage changes."
          columns={[lead(), { key: "from", label: "Previous Stage", render: (r) => r.previousStage || "— (lead created)" }, { key: "to", label: "New Stage", render: (r) => r.newStage }, { key: "now", label: "Current Stage", render: (r) => r.currentStage },
            { key: "owner", label: "Owner at Transition", render: (r) => r.ownerAtTransition }, { key: "by", label: "Changed By", render: (r) => r.changedBy }, { key: "at", label: "Change Date/Time", render: (r) => when(r.changedAt) }]} />;
      case "lead-detail":
        return <LeadDetailTable caption={request.title} rows={data.records} canOpenLeads={canOpenLeads} timeZone={timeZone} />;
    }
  };

  const subtitle = !data ? "Loading…" : "total" in data ? `${data.total.toLocaleString("en-IN")} ${data.total === 1 ? "record" : "records"}` : "";
  return (
    <CrmDialog
      id="lead-report-records"
      kind="info"
      title={request.title}
      subtitle={subtitle}
      onClose={onClose}
      requiredAction={source.shared ? undefined : "dashboard.reports.view"}
      className={styles.dialog}
      footer={(
        <>
          {data && "total" in data && <Pager label="Records" total={data.total} offset={offset} pageSize={data.pageSize} onOffset={setOffset} />}
          <button type="button" className={styles.secondary} onClick={onClose}>Close</button>
        </>
      )}
    >
      {query.isPending && <p role="status" className={styles.state}>Loading records…</p>}
      {failure && failure.kind !== "cancelled" && <p role="alert" className={styles.state}>{failure.message || "The records could not be loaded."}</p>}
      {body()}
    </CrmDialog>
  );
}

export function LeadDetailTable({ caption, rows, canOpenLeads, timeZone }: { caption: string; rows: Array<Rec<"lead-detail">>; canOpenLeads: boolean; timeZone: string }) {
  return (
    <ReportTable<Rec<"lead-detail">> caption={caption} rows={rows} rowKey={(row) => row.leadId} empty="No leads match these filters."
      columns={[
        { key: "lead", label: "Lead Name", render: (r) => <LeadName leadId={r.leadId} name={r.lead} canOpen={canOpenLeads} /> },
        { key: "score", label: "Lead Score", numeric: true, render: (r) => (r.score ?? "—") },
        { key: "stage", label: "Lead Stage", render: (r) => r.stage },
        { key: "modified", label: "Modified On", render: (r) => formatDateTime(r.modifiedAt, timeZone) },
        { key: "source", label: "Source", render: (r) => r.source || "—" },
        { key: "created", label: "Created On", render: (r) => formatDateTime(r.createdAt, timeZone) },
        { key: "last", label: "Last Activity", render: (r) => (r.lastActivity ? <span className={styles.stack}><span>{r.lastActivity.type}</span><span className={styles.muted}>{formatDateTime(r.lastActivity.at, timeZone)}</span></span> : "—") },
      ]} />
  );
}
