"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Select } from "@apex/shared-ui";
import { ErrorPanel, ForbiddenPanel, classifyCrmError } from "@apex/sales-crm-shared";
import {
  salesCrmLeadReportsApi,
  useSalesCrmAccess,
  type ActivityReportResult,
  type NewLeadRecord,
  type NewLeadsResult,
  type ActivityReportRow,
  type DuplicatesResult,
  type FollowUpAnalysisResult,
  type FollowUpAnalysisRow,
  type ContactRecord,
  type ContactOwnerRow as ContactRecordOwner,
  type ContactResult,
  type NoTaskRecord,
  type NoTaskResult,
  type IncompleteRecord,
  type IncompleteResult,
  type LeadReportFilters,
  type LeadReportResult,
  type LeadReportSlug,
  type NoContactRecord,
  type NoContactResult,
  type SourceResult,
  type SourceRow,
  type StageChangeResult,
  type StageChangeRow,
  type DuplicateRow,
} from "@apex/sales-crm-shared/api";
import { dashboardAccess } from "../../lib/dashboard-access";
import { linksFor } from "../../lib/dashboard-view";
import {
  DUPLICATE_FIELD_OPTIONS,
  REPORT_FILTERS,
  STAGE_CHANGE_CREATED_PRESETS,
  STAGE_ORDER,
  LEAD_DATA_FIELD_OPTIONS,
  activityTypeFilters,
  activityTypeOptions,
  activityTypeSelection,
  createdLabel,
  defaultFilters,
  filterErrors,
  formatDateTime,
  requestFilters,
  sameFilters,
} from "../../lib/lead-reports";
import DateField from "./DateField";
import StageRangePicker from "./StageRangePicker";
import MultiSelect, { type MultiOption } from "./MultiSelect";
import ShareReportButton from "./ShareReportButton";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { DownloadReportButton } from "../DownloadReportButton";
import { tableFromElement, type ExportTable } from "../../lib/table-export";
import { useLeadReportSource } from "../../lib/lead-report-source";
import RecordsDialog, { LeadDetailTable, type RecordsRequest } from "./RecordsDialog";
import DuplicateGroupDialog, { type DuplicateMode } from "./DuplicateGroupDialog";
import { CountButton, LeadName, Pager, ReportTable } from "./ReportTable";
import OwnWorkNote from "../OwnWorkNote";
import ReportHero from "../ReportHero";
import { KpiCards } from "../analytics-ui";
import styles from "../../styles/lead-reports.module.css";
import analytics from "../../styles/sales-analytics.module.css";

const n = (value: number) => value.toLocaleString("en-IN");

/**
 * One of the six lead reports: its filters (a draft until Build Report), the result of the last build and the popups behind every
 * count. The result is keyed by the exact filters that were built and by a build counter, so a slower earlier response is never
 * shown for later filters; while filters differ from the built ones the page says so.
 */
export default function LeadReportPage({ slug, title, userId, sharedBy }: { slug: LeadReportSlug; title: string; userId: string; sharedBy?: string }) {
  // A shared link's page (22 Dec 2026) reads through the link: every filter and Build Report, nothing that opens or changes CRM data.
  const source = useLeadReportSource();
  const entitlement = useSalesCrmAccess((state) => state.entitlement);
  const signedInAccess = useMemo(() => dashboardAccess(entitlement), [entitlement]);
  const access = source.shared ? { ...signedInAccess, reports: true } : signedInAccess;
  // Downloading and sharing take data out of the CRM: people who hold the export action only (Team Lead and above).
  const canShare = !source.shared && access.export;
  const links = useMemo(() => linksFor(source.shared ? [] : entitlement?.actions ?? []), [entitlement, source.shared]);

  const [draft, setDraft] = useState<LeadReportFilters>(() => defaultFilters(slug));
  const [applied, setApplied] = useState<LeadReportFilters | null>(null);
  const [buildId, setBuildId] = useState(0);
  const [offset, setOffset] = useState(0);
  const [showErrors, setShowErrors] = useState(false);
  const [popup, setPopup] = useState<RecordsRequest | null>(null);
  const [group, setGroup] = useState<{ groupId: string; mode: DuplicateMode } | null>(null);
  const [message, setMessage] = useState("");
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState("");
  const returnFocus = useRef<HTMLElement | null>(null);

  const optionsQuery = useQuery({
    queryKey: ["sales-crm", "lead-reports", userId, source.shared ? "shared" : "own", "options"],
    enabled: Boolean(userId) && access.reports,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
    queryFn: ({ signal }) => source.options(signal),
  });
  const buildQuery = useQuery({
    queryKey: ["sales-crm", "lead-reports", userId, source.shared ? "shared" : "own", slug, "build", JSON.stringify(applied), offset, buildId],
    enabled: Boolean(userId) && access.reports && applied !== null,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => source.build<LeadReportResult>(slug, { ...applied!, offset }, signal),
  });

  if (!access.reports) return <main className={analytics.workspace}><ForbiddenPanel title="This report is not part of your Sales CRM access" message="Ask an administrator if you need Sales Reports." /></main>;

  const options = optionsQuery.data;
  const keys = REPORT_FILTERS[slug];
  const errors = filterErrors(slug, draft);
  const hasErrors = Object.keys(errors).length > 0;
  const shownErrors = showErrors ? errors : {};
  const changed = applied !== null && !sameFilters(slug, draft, applied);
  const result = buildQuery.data && buildQuery.data.report === slug ? buildQuery.data : null;
  const failure = buildQuery.isError ? classifyCrmError(buildQuery.error) : null;
  const timeZone = result?.applied.timezone ?? "Asia/Kolkata";

  const set = (patch: Partial<LeadReportFilters>) => setDraft((current) => ({ ...current, ...patch }));
  const build = (event?: FormEvent) => {
    event?.preventDefault();
    setShowErrors(true);
    if (hasErrors) return;
    setMessage(""); setNotice("");
    setApplied(requestFilters(slug, draft));
    setOffset(0);
    setBuildId((id) => id + 1);
  };
  const reset = () => { setDraft(defaultFilters(slug)); setShowErrors(false); };
  // Contact Report: First Contact / Last Contact switch. It changes the view at once: a built report is rebuilt with its filters.
  const contactView = draft.contact === "last" ? "last" : "first";
  const switchContact = (contact: "first" | "last") => {
    setDraft((current) => ({ ...current, contact }));
    if (applied) { setApplied({ ...applied, contact }); setOffset(0); setBuildId((id) => id + 1); }
  };
  const contactSwitch = slug === "first-contact" ? (
    <div className={styles.switch} role="group" aria-label="Contact view">
      <button type="button" aria-pressed={contactView === "first"} onClick={() => switchContact("first")}>First Contact</button>
      <button type="button" aria-pressed={contactView === "last"} onClick={() => switchContact("last")}>Last Contact</button>
    </div>
  ) : undefined;
  const open = (request: RecordsRequest) => { returnFocus.current = document.activeElement as HTMLElement | null; setPopup(request); };
  const openGroup = (groupId: string, mode: DuplicateMode) => { returnFocus.current = document.activeElement as HTMLElement | null; setGroup({ groupId, mode }); };
  const restoreFocus = () => { const target = returnFocus.current; returnFocus.current = null; if (target && document.contains(target)) target.focus(); };

  const people: MultiOption[] = (options?.people ?? []).map((p) => ({ value: p.id, label: p.name }));
  const owners: MultiOption[] = [...people, { value: "none", label: "Unassigned" }];
  // Contact Report: every stage in the system order (the defaults leave Hold, Closed and Invalid unticked), then any other stage in use.
  // Leads with No Task: only a lead still at Created can have no task, so Created is the one stage offered.
  const stages: MultiOption[] = (slug === "leads-no-task" ? ["Created"] : slug === "first-contact"
    ? [...STAGE_ORDER, ...(options?.stages ?? []).filter((s) => !(STAGE_ORDER as readonly string[]).includes(s))]
    : options?.stages ?? []).map((s) => ({ value: s, label: s }));
  const types: MultiOption[] = activityTypeOptions(slug, options?.activityTypes ?? [], options?.otherActivityTypes ?? []);
  const sources: MultiOption[] = (options?.sources ?? []).map((s) => ({ value: s, label: s }));
  const loadingOptions = !options;

  const exportDuplicates = async () => {
    if (!applied?.field) return;
    setExporting(true); setMessage("");
    try {
      const file = await salesCrmLeadReportsApi.exportDuplicates(applied.field);
      const url = URL.createObjectURL(new Blob([file.csv], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = file.fileName;
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      const e = classifyCrmError(err);
      if (e.kind !== "cancelled") setMessage(e.message || "The export could not be created.");
    } finally { setExporting(false); }
  };

  // Download (owner, 22 Dec 2026): Excel or CSV of the built report with its filters, every page of it. Each page is drawn the way
  // the screen draws it and read back as a table, so the file has the same columns and values as the report.
  const reportTable = async (): Promise<ExportTable | null> => {
    if (!result || !applied) return null;
    const pageOf = (data: LeadReportResult) => {
      // Drawn off screen in its own root (lead names as plain text, no buttons that act), then read and let go.
      const box = document.createElement("div");
      const root = createRoot(box);
      flushSync(() => root.render(<Result slug={slug} result={data} timeZone={timeZone} canOpenLeads={false} canMerge={false} canDelete={false} offset={0} onOffset={() => {}} onOpen={() => {}} onGroup={() => {}} />));
      const copy = box.cloneNode(true) as HTMLElement;
      root.unmount();
      return copy;
    };
    const paged = result as LeadReportResult & { total?: number; pageSize?: number };
    const total = typeof paged.total === "number" ? paged.total : 0;
    const size = typeof paged.pageSize === "number" && paged.pageSize > 0 ? paged.pageSize : 0;
    const first = size && offset !== 0 ? await source.build<LeadReportResult>(slug, { ...applied, offset: 0 }) : result;
    const firstPage = pageOf(first);
    const table = tableFromElement(firstPage, title);
    if (!table) return null;
    // A Total row (the table's footer) goes last, after every page.
    const totals = (tableFromElement(firstPage, title, { footer: true })?.rows ?? []).slice(table.rows.length);
    for (let at = size; size && at < total && at < size * 100; at += size) {
      const more = tableFromElement(pageOf(await source.build<LeadReportResult>(slug, { ...applied, offset: at })), title);
      if (more) table.rows.push(...more.rows);
    }
    table.rows.push(...totals);
    return table;
  };

  return (
    <main className={`${analytics.workspace} ${styles.page}`}>
      <ReportHero
        title={title}
        eyebrow={source.shared ? <span>Shared Sales CRM report{sharedBy ? ` · from ${sharedBy}` : ""}</span> : undefined}
        aside={(contactSwitch || canShare) ? <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>{contactSwitch}{canShare && <ShareReportButton slug={slug} title={title} userId={userId} />}</div> : undefined}
      >
      <form className={styles.heroFilters} onSubmit={build} noValidate aria-label={`${title} filters`}>
        <div className={styles.filterGrid}>
          {keys.map((key) => {
            switch (key) {
              case "created":
                return slug === "leads-no-information" || slug === "first-contact" || slug === "leads-no-task" || slug === "activity" || slug === "new-leads"
                  ? <DateField key={key} label="Created At" presets={STAGE_CHANGE_CREATED_PRESETS} calendar value={draft.created} onChange={(created) => set({ created })} error={shownErrors.created} />
                  : slug === "stage-changes"
                  ? <DateField key={key} label="Lead Created" presets={STAGE_CHANGE_CREATED_PRESETS} calendar value={draft.created} onChange={(created) => set({ created })} error={shownErrors.created} />
                  : <DateField key={key} label={createdLabel(slug)} value={draft.created} onChange={(created) => set({ created })} error={shownErrors.created} />;
              case "activity":
                return slug === "leads-no-information" || slug === "first-contact" || slug === "leads-no-task" || slug === "activity"
                  ? <DateField key={key} label="Date Range" presets={STAGE_CHANGE_CREATED_PRESETS} calendar value={draft.activity} onChange={(activity) => set({ activity })} error={shownErrors.activity} />
                  : slug === "stage-changes"
                  ? <DateField key={key} label="Date Range" presets={STAGE_CHANGE_CREATED_PRESETS} calendar value={draft.activity} onChange={(activity) => set({ activity })} error={shownErrors.activity} />
                  : <DateField key={key} label="Activity Time" value={draft.activity} onChange={(activity) => set({ activity })} error={shownErrors.activity} />;
              case "stageRange": {
                // Stage From → To (owner 2026-12-09): one pop-up with both lists; every stage between the lowest From and the highest To.
                return (
                  <div key={key} className={`${styles.field} ${styles.stageRangeField}`}>
                    <span className={styles.fieldLabel} aria-hidden="true">Lead Stage</span>
                    <StageRangePicker stages={STAGE_ORDER} from={draft.stageFrom} to={draft.stageTo} onChange={(next) => set(next)} error={shownErrors.stageRange} />
                    {shownErrors.stageRange && <span className={styles.fieldError} role="alert">{shownErrors.stageRange}</span>}
                  </div>
                );
              }
              case "personIds":
                return <MultiSelect key={key} label="Person" options={people} selected={draft.personIds} onChange={(personIds) => set({ personIds })} disabled={loadingOptions} error={shownErrors.personIds} />;
              case "ownerIds":
                return <MultiSelect key={key} label="Lead Owner" options={owners} selected={draft.ownerIds} onChange={(ownerIds) => set({ ownerIds })} disabled={loadingOptions} error={shownErrors.ownerIds} />;
              case "stages":
                return <MultiSelect key={key} label={slug === "stage-changes" ? "Lead Stage" : "Stage"} options={stages} selected={draft.stages} onChange={(next) => set({ stages: next })} disabled={loadingOptions} error={shownErrors.stages} />;
              case "dataFields":
                return <MultiSelect key={key} label="Data Fields" options={LEAD_DATA_FIELD_OPTIONS} selected={draft.dataFields} onChange={(dataFields) => set({ dataFields })} error={shownErrors.dataFields} />;
              case "activityTypes":
                return <MultiSelect key={key} label="Activity Type" options={types} selected={activityTypeSelection(draft)} onChange={(next) => set(activityTypeFilters(next))} disabled={loadingOptions} error={shownErrors.activityTypes} />;
              case "sources":
                return <MultiSelect key={key} label="Source" options={sources} selected={draft.sources} onChange={(next) => set({ sources: next })} disabled={loadingOptions} error={shownErrors.sources} />;
              case "leadName":
                return (
                  <div key={key} className={styles.field}>
                    <label className={styles.fieldLabel} htmlFor="lead-report-lead-name">Lead Name</label>
                    <input id="lead-report-lead-name" type="search" className={styles.control} value={draft.leadName ?? ""} maxLength={120} onChange={(event) => set({ leadName: event.target.value })} />
                  </div>
                );
              case "status":
                return (
                  <div key={key} className={styles.field}>
                    <label className={styles.fieldLabel} htmlFor="lead-report-status">Status</label>
                    <Select id="lead-report-status" className="min-w-0" triggerClassName={styles.control} value={draft.status ?? "not-contacted"} onChange={(event) => set({ status: event.target.value as LeadReportFilters["status"] })}>
                      <option value="not-contacted">Not Contacted</option>
                      <option value="contacted">Contacted</option>
                      <option value="all">All</option>
                    </Select>
                  </div>
                );
              case "sort":
                return (
                  <div key={key} className={styles.field}>
                    <label className={styles.fieldLabel} htmlFor="lead-report-sort">Sort Order</label>
                    <Select id="lead-report-sort" className="min-w-0" triggerClassName={styles.control} value={draft.sort ?? "asc"} onChange={(event) => set({ sort: event.target.value as "asc" | "desc" })}>
                      {slug === "stage-changes"
                        ? <><option value="asc">Ascending (fewest changes first)</option><option value="desc">Descending (most changes first)</option></>
                        : <><option value="asc">Ascending (A–Z)</option><option value="desc">Descending (Z–A)</option></>}
                    </Select>
                  </div>
                );
              case "field":
                return (
                  <div key={key} className={styles.field}>
                    <label className={styles.fieldLabel} htmlFor="lead-report-field">Select Lead Field</label>
                    <Select id="lead-report-field" className="min-w-0" triggerClassName={styles.control} value={draft.field ?? "poc"} onChange={(event) => set({ field: event.target.value as LeadReportFilters["field"] })}>
                      {DUPLICATE_FIELD_OPTIONS.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
                    </Select>
                  </div>
                );
              default:
                return null;
            }
          })}
          <div className={styles.actions}>
            <button type="submit" className={styles.primary} disabled={buildQuery.isFetching}>{buildQuery.isFetching ? "Building…" : "Build Report"}</button>
            <button type="button" className={styles.secondary} onClick={reset}>Reset</button>
          </div>
        </div>
        {showErrors && hasErrors && <span className={styles.fieldError} role="alert">Check the highlighted filters.</span>}
        {changed && !buildQuery.isFetching && <p className={styles.notice} role="status">Filters changed. Build Report to update.</p>}
      </form>
      {/* Activity Report (owner 2026-12-10): the totals sit inside the header, under the filters. Each card opens its records. */}
      {slug === "activity" && result && <div className={analytics.heroKpis}><ActivityCards data={result as ActivityReportResult} onOpen={open} /></div>}
      {!source.shared && <OwnWorkNote people={options?.people} userId={userId} />}
      </ReportHero>

      {message && <p className={styles.errorBox} role="alert">{message}</p>}
      {notice && <p className={styles.success} role="status">{notice}</p>}
      {applied && (
        <section className={styles.results} aria-label={`${title} results`} aria-busy={buildQuery.isFetching || undefined}>
          {failure && failure.kind !== "cancelled" && (failure.kind === "forbidden"
            ? <ForbiddenPanel message={failure.message} />
            : <ErrorPanel title="This report could not be built" message={failure.message} onRetry={() => void buildQuery.refetch()} />)}
          {!result && !failure && <p className={styles.state} role="status">Building report…</p>}
          {result && (
            <>
              <div className={styles.resultsHead}>
                {canShare && <DownloadReportButton title={title} getTable={reportTable} />}
                {/* Owner 2026-12-09: no summary line of the applied filters and build time above the results. */}
                {slug === "duplicates" && options?.capabilities.export && (
                  <button type="button" className={styles.secondary} onClick={() => void exportDuplicates()} disabled={exporting}>{exporting ? "Exporting…" : "Export CSV"}</button>
                )}
              </div>
              <Result
                slug={slug}
                result={result}
                timeZone={timeZone}
                canOpenLeads={links.leads}
                canMerge={Boolean(options?.capabilities.merge)}
                canDelete={Boolean(options?.capabilities.delete)}
                offset={offset}
                onOffset={setOffset}
                onOpen={open}
                onGroup={openGroup}
              />
            </>
          )}
        </section>
      )}

      {popup && applied && (
        <RecordsDialog slug={slug} filters={applied} request={popup} userId={userId} timeZone={timeZone} canOpenLeads={links.leads}
          onClose={() => { setPopup(null); restoreFocus(); }} />
      )}
      {group && applied?.field && (
        <DuplicateGroupDialog field={applied.field} groupId={group.groupId} initialMode={group.mode} userId={userId} timeZone={timeZone} canOpenLeads={links.leads}
          canMerge={Boolean(options?.capabilities.merge)} canDelete={Boolean(options?.capabilities.delete)}
          onClose={() => { setGroup(null); restoreFocus(); }}
          onChanged={(text) => { setGroup(null); setMessage(""); setBuildId((id) => id + 1); setOffset(0); setNotice(text); restoreFocus(); }} />
      )}
    </main>
  );

}

function ActivityCards({ data, onOpen }: { data: ActivityReportResult; onOpen: (request: RecordsRequest) => void }) {
  return (
    <KpiCards label="Activity totals" layout="default" items={[
      { key: "activities", label: "Activities", value: n(data.totals.activities), onOpen: () => onOpen({ title: "All activities", metric: "all" }) },
      { key: "leads", label: "Leads", value: n(data.totals.leads), onOpen: () => onOpen({ title: "Leads with activity", metric: "leads" }) },
    ]} />
  );
}

function Result({ slug, result, timeZone, canOpenLeads, canMerge, canDelete, offset, onOffset, onOpen, onGroup }: {
  slug: LeadReportSlug;
  result: LeadReportResult;
  timeZone: string;
  canOpenLeads: boolean;
  canMerge: boolean;
  canDelete: boolean;
  offset: number;
  onOffset: (offset: number) => void;
  onOpen: (request: RecordsRequest) => void;
  onGroup: (groupId: string, mode: DuplicateMode) => void;
}) {
  switch (slug) {
    case "follow-up-analysis": {
      const data = result as FollowUpAnalysisResult;
      const cell = (row: FollowUpAnalysisRow | null, metric: string, label: string, value: number | null) => (
        <CountButton value={value} label={`${label}${row ? ` for ${row.name}` : ""}`} onOpen={() => onOpen({ title: `${label}${row ? ` · ${row.name}` : ""}`, metric, row: row?.personId })} />
      );
      const t = data.totals;
      return (
        <ReportTable<FollowUpAnalysisRow>
          caption="Lead follow-up analysis by user"
          rows={data.rows}
          rowKey={(row) => row.personId}
          empty="No leads match these filters."
          columns={[
            { key: "name", label: "Name", render: (r) => r.name },
            { key: "total", label: "Total Leads", numeric: true, render: (r) => cell(r, "totalLeads", "Total Leads", r.totalLeads) },
            { key: "withActivity", label: "Leads with Activity", numeric: true, render: (r) => cell(r, "leadsWithActivity", "Leads with Activity", r.leadsWithActivity) },
            { key: "activities", label: "Activities", numeric: true, render: (r) => cell(r, "activities", "Activities", r.activities) },
            { key: "emailLeads", label: "Leads Contacted by Email", numeric: true, render: (r) => cell(r, "emailLeads", "Leads Contacted by Email", r.leadsContactedByEmail) },
            { key: "emails", label: "Emails", numeric: true, render: (r) => cell(r, "emails", "Emails", r.emails) },
            { key: "notContacted", label: "Total Leads Not Contacted", numeric: true, render: (r) => cell(r, "notContacted", "Total Leads Not Contacted", r.notContacted) },
          ]}
          footer={(
            <tr>
              <td>Total</td>
              <td className={styles.num}>{cell(null, "totalLeads", "Total Leads", t.totalLeads)}</td>
              <td className={styles.num}>{cell(null, "leadsWithActivity", "Leads with Activity", t.leadsWithActivity)}</td>
              <td className={styles.num}>{cell(null, "activities", "Activities", t.activities)}</td>
              <td className={styles.num}>{cell(null, "emailLeads", "Leads Contacted by Email", t.leadsContactedByEmail)}</td>
              <td className={styles.num}>{cell(null, "emails", "Emails", t.emails)}</td>
              <td className={styles.num}>{cell(null, "notContacted", "Total Leads Not Contacted", t.notContacted)}</td>
            </tr>
          )}
        />
      );
    }
    case "leads-no-contact": {
      const data = result as NoContactResult;
      return (
        <>
          <p className={styles.resultsMeta}>
            Not Contacted <CountButton value={data.counts.notContacted} label="leads not contacted" onOpen={() => onOpen({ title: "Not Contacted", metric: "notContacted" })} />
            {" · "}Contacted <CountButton value={data.counts.contacted} label="leads contacted" onOpen={() => onOpen({ title: "Contacted", metric: "contacted" })} />
            {" · "}All <CountButton value={data.counts.all} label="leads" onOpen={() => onOpen({ title: "All leads", metric: "all" })} />
          </p>
          <ReportTable<NoContactRecord>
            caption="Leads with no contact"
            rows={data.records}
            rowKey={(row) => row.leadId}
            empty="No leads match these filters."
            columns={[
              { key: "lead", label: "Lead Name", render: (r) => <LeadName leadId={r.leadId} name={r.lead} canOpen={canOpenLeads} /> },
              { key: "status", label: "Status", render: (r) => r.status },
              { key: "stage", label: "Stage", render: (r) => (
                <span className={styles.stack}>
                  <span>{r.stage}</span>
                  <span className={styles.muted}>Stage changed: {formatDateTime(r.lastStageChangeAt, timeZone)}</span>
                  <span className={styles.muted}>Activity added: {formatDateTime(r.lastActivityAt, timeZone)}</span>
                </span>
              ) },
              { key: "source", label: "Source", render: (r) => r.source || "—" },
            ]}
          />
          <Pager label="Leads" total={data.total} offset={offset} pageSize={data.pageSize} onOffset={onOffset} />
        </>
      );
    }
    case "stage-changes": {
      // Lead Stage Change Report (owner 2026-12-09): one row per lead owner. Stages lists only the stages moved into (count above 0).
      const data = result as StageChangeResult;
      const chips = (list: StageChangeResult["totals"]["stages"], key: string | undefined, who: string) => (list.length
        ? <span className={styles.stageChips}>{list.map((item) => (
            <button key={item.stage} type="button" className={styles.stageChip} aria-label={`${item.count} changes to ${item.stage} for ${who}`}
              onClick={() => onOpen({ title: `Changes to ${item.stage} · ${who}`, metric: "stage", row: key, stage: item.stage })}>
              <span>{item.stage}</span><strong>{n(item.count)}</strong>
            </button>
          ))}</span>
        : <span className={styles.muted}>—</span>);
      return (
        <ReportTable<StageChangeRow>
          caption="Stage changes by lead owner"
          rows={data.rows}
          rowKey={(row) => row.key}
          empty="No lead owners in this view."
          columns={[
            { key: "label", label: "Lead Owner", render: (r) => r.label },
            { key: "leads", label: "Lead", numeric: true, render: (r) => <CountButton value={r.leads} label={`leads with a stage change for ${r.label}`} onOpen={() => onOpen({ title: `Leads · ${r.label}`, metric: "leads", row: r.key })} /> },
            { key: "changes", label: "Total Stage Change", numeric: true, render: (r) => <CountButton value={r.changes} label={`stage changes for ${r.label}`} onOpen={() => onOpen({ title: `Stage changes · ${r.label}`, metric: "changes", row: r.key })} /> },
            { key: "created", label: "Created Action", numeric: true, render: (r) => <CountButton value={r.created} label={`leads at Created for ${r.label}`} onOpen={() => onOpen({ title: `Leads at Created · ${r.label}`, metric: "created", row: r.key })} /> },
            { key: "stages", label: "Stages", render: (r) => chips(r.stages, r.key, r.label) },
          ]}
          footer={(
            <tr>
              <td>Total</td>
              <td className={styles.num}><CountButton value={data.totals.leads} label="leads with a stage change" onOpen={() => onOpen({ title: "All leads with a stage change", metric: "leads" })} /></td>
              <td className={styles.num}><CountButton value={data.totals.changes} label="stage changes" onOpen={() => onOpen({ title: "All stage changes", metric: "changes" })} /></td>
              <td className={styles.num}><CountButton value={data.totals.created} label="leads at Created" onOpen={() => onOpen({ title: "All leads at Created", metric: "created" })} /></td>
              <td>{chips(data.totals.stages, undefined, "everyone")}</td>
            </tr>
          )}
        />
      );
    }
    case "duplicates": {
      const data = result as DuplicatesResult;
      return (
        <>
          <p className={styles.resultsMeta}>{n(data.totals.groups)} groups · {n(data.totals.leads)} leads</p>
          <ReportTable<DuplicateRow>
            caption={`Duplicate leads by ${data.fieldLabel}`}
            rows={data.records}
            rowKey={(row) => row.groupId}
            empty="No duplicates found."
            columns={[
              { key: "value", label: data.fieldLabel, render: (r) => (r.restricted ? <span className={styles.muted}>Restricted</span> : r.value) },
              { key: "count", label: "Number of Duplicates", numeric: true, render: (r) => <CountButton value={r.count} label={`leads with this ${data.fieldLabel}`} onOpen={() => onGroup(r.groupId, "view")} /> },
              ...(canMerge || canDelete ? [{
                key: "actions",
                label: "Actions",
                render: (r: DuplicateRow) => (
                  <span className={styles.rowActions}>
                    {canMerge && <button type="button" className={styles.rowButton} aria-haspopup="dialog" onClick={() => onGroup(r.groupId, "merge")}>Merge</button>}
                    {canDelete && <button type="button" className={styles.rowButton} aria-haspopup="dialog" onClick={() => onGroup(r.groupId, "delete")}>Delete</button>}
                  </span>
                ),
              }] : []),
            ]}
          />
          <Pager label="Groups" total={data.total} offset={offset} pageSize={data.pageSize} onOffset={onOffset} />
        </>
      );
    }
    case "leads-no-information": {
      const data = result as IncompleteResult;
      return (
        <>
          <p className={styles.resultsMeta}>Leads <CountButton value={data.totals.leads} label="leads with incomplete information" onOpen={() => onOpen({ title: "Leads with Incomplete Information", metric: "leads" })} /></p>
          <ReportTable<IncompleteRecord>
            caption="Leads with incomplete information"
            rows={data.records}
            rowKey={(row) => row.leadId}
            empty="No leads match these filters."
            columns={[
              { key: "lead", label: "Lead Name", render: (r) => <LeadName leadId={r.leadId} name={r.lead} canOpen={canOpenLeads} /> },
              // Owner 2026-12-09: Lead Name, Lead Owner, Lead Created At (date and time), Missing Data Fields, Last Activity, Source.
              { key: "owner", label: "Lead Owner", render: (r) => r.owner },
              { key: "created", label: "Lead Created At", render: (r) => formatDateTime(r.createdAt, timeZone) },
              { key: "missing", label: "Missing Data Fields", render: (r) => <span className={styles.chips}>{r.missing.map((field) => <span key={field} className={styles.chip}>{field}</span>)}</span> },
              { key: "last", label: "Last Activity", render: (r) => (r.lastActivity ? <span className={styles.stack}><span>{r.lastActivity.type}</span><span className={styles.muted}>{formatDateTime(r.lastActivity.at, timeZone)}</span></span> : "—") },
              { key: "source", label: "Source", render: (r) => r.source || "—" },
            ]}
          />
          <Pager label="Leads" total={data.total} offset={offset} pageSize={data.pageSize} onOffset={onOffset} />
        </>
      );
    }
    case "leads-no-task": {
      const data = result as NoTaskResult;
      return (
        <>
          <p className={styles.resultsMeta}>Leads <CountButton value={data.totals.leads} label="leads with no task" onOpen={() => onOpen({ title: "Leads with No Task", metric: "leads" })} /></p>
          <ReportTable<NoTaskRecord>
            caption="Leads with No Task"
            rows={data.records}
            rowKey={(row) => row.key}
            empty="Every lead in this view has been worked on."
            columns={[
              // Owner 2026-12-17: only Person and Number of Leads with No Task (unique leads, opens the list). One date per person said nothing about many leads.
              { key: "person", label: "Person", render: (r) => r.label },
              { key: "leads", label: "Number of Leads with No Task", render: (r) => <CountButton value={r.leads} label={`leads with no task for ${r.label}`} onOpen={() => onOpen({ title: `${r.label} · Leads with No Task`, metric: "leads", row: r.key })} /> },
            ]}
          />
          <Pager label="People" total={data.total} offset={offset} pageSize={data.pageSize} onOffset={onOffset} />
        </>
      );
    }
    case "activity": {
      // Owner 2026-12-10: User, Leads (unique leads, opens the list), Total Activity (every kind of work, opens the list), Created (work done
      // while the lead was still at Created, opens the list) and Last Activity (name, date and time). No Created At (owner 2026-12-10).
      const data = result as ActivityReportResult;
      // Stages (owner 2026-12-10): each user's unique leads by current stage, Created left out; a chip opens those leads.
      const stageChips = (list: ActivityReportResult["totals"]["stages"], key: string | undefined, who: string) => (list?.length
        ? <span className={styles.stageChips}>{list.map((item) => (
            <button key={item.stage} type="button" className={styles.stageChip} aria-label={`${item.count} leads at ${item.stage} for ${who}`}
              onClick={() => onOpen({ title: `${who} · Leads at ${item.stage}`, metric: "stage", row: key, stage: item.stage })}>
              <span>{item.stage}</span><strong>{n(item.count)}</strong>
            </button>
          ))}</span>
        : <span className={styles.muted}>—</span>);
      return (
        <>
          <ReportTable<ActivityReportRow>
            caption="Activities by user"
            rows={data.records}
            rowKey={(row) => row.key}
            empty="No activity matches these filters."
            wide
            columns={[
              { key: "user", label: "User", render: (r) => r.label },
              { key: "leads", label: "Unique Lead", numeric: true, render: (r) => <CountButton value={r.leads} label={`leads for ${r.label}`} onOpen={() => onOpen({ title: `${r.label} · Leads`, metric: "leads", row: r.key })} /> },
              { key: "activities", label: "Total Activity", numeric: true, render: (r) => <CountButton value={r.activities} label={`activities for ${r.label}`} onOpen={() => onOpen({ title: `${r.label} · Activities`, metric: "all", row: r.key })} /> },
              { key: "created", label: "Created Actions", numeric: true, render: (r) => <CountButton value={r.created} label={`activities at Created for ${r.label}`} onOpen={() => onOpen({ title: `${r.label} · Activities at Created`, metric: "created", row: r.key })} /> },
              { key: "last", label: "Last Activity", render: (r) => <span className={styles.stack}><span>{r.lastActivity.type}</span><span className={styles.muted}>{formatDateTime(r.lastActivity.at, timeZone)}</span></span> },
              { key: "stages", label: "Stages", className: styles.stagesCol, render: (r) => stageChips(r.stages, r.key, r.label) },
            ]}
            footer={(
              <tr>
                <td>Total</td>
                <td className={styles.num}><CountButton value={data.totals.leads} label="leads for everyone" onOpen={() => onOpen({ title: "All leads", metric: "leads" })} /></td>
                <td className={styles.num}><CountButton value={data.totals.activities} label="activities for everyone" onOpen={() => onOpen({ title: "All activities", metric: "all" })} /></td>
                <td className={styles.num}><CountButton value={data.totals.created} label="activities at Created for everyone" onOpen={() => onOpen({ title: "All activities at Created", metric: "created" })} /></td>
                <td />
                <td className={styles.stagesCol}>{stageChips(data.totals.stages, undefined, "Everyone")}</td>
              </tr>
            )}
          />
          <Pager label="Users" total={data.total} offset={offset} pageSize={data.pageSize} onOffset={onOffset} />
        </>
      );
    }
    case "new-leads": {
      // Owner 2026-12-10: Lead (POC), Company, Created At (date and time), Created By, Stage, Source; newest first.
      const data = result as NewLeadsResult;
      return (
        <>
          <p className={styles.resultsMeta}>Leads <CountButton value={data.totals.leads} label="leads added" onOpen={() => onOpen({ title: "New leads", metric: "leads" })} /></p>
          <ReportTable<NewLeadRecord>
            caption="New leads"
            rows={data.records}
            rowKey={(row) => row.leadId}
            empty="No leads were added in this period."
            columns={[
              { key: "lead", label: "Lead", render: (r) => <LeadName leadId={r.leadId} name={r.lead} canOpen={canOpenLeads} /> },
              { key: "company", label: "Company", render: (r) => r.company || "—" },
              { key: "created", label: "Created At", render: (r) => formatDateTime(r.createdAt, timeZone) },
              { key: "by", label: "Created By", render: (r) => r.createdBy },
              { key: "stage", label: "Stage", render: (r) => r.stage || "—" },
              { key: "source", label: "Source", render: (r) => r.source || "—" },
            ]}
          />
          <Pager label="Leads" total={data.total} offset={offset} pageSize={data.pageSize} onOffset={onOffset} />
        </>
      );
    }
    case "first-contact": {
      const data = result as ContactResult;
      // Owner 2026-12-09: First Contact = Lead, Lead Owner, Created, Level, Last Activity, Last Activity Date & Time;
      // Last Contact = Lead, Created At, Last Activity Date & Time, Last Activity, Level, Lead Owner.
      const lead = { key: "lead", label: "Lead", render: (r: ContactRecord) => <LeadName leadId={r.leadId} name={r.lead} canOpen={canOpenLeads} /> };
      const owner = { key: "owner", label: "Lead Owner", render: (r: ContactRecord) => r.owner };
      const created = { key: "created", label: data.view === "last" ? "Created At" : "Created", render: (r: ContactRecord) => formatDateTime(r.createdAt, timeZone) };
      const level = { key: "level", label: "Level", render: (r: ContactRecord) => r.stage || "—" };
      const activity = { key: "activity", label: "Last Activity", render: (r: ContactRecord) => r.lastActivity.type };
      const activityAt = { key: "activity-at", label: "Last Activity Date & Time", render: (r: ContactRecord) => formatDateTime(r.lastActivity.at, timeZone) };
      // First Contact (owner 2026-12-10): the first real work on the lead after it was created, its date and time, and how long it took.
      const firstActivity = { key: "first", label: "First Activity", render: (r: ContactRecord) => r.firstActivity?.type ?? "—" };
      const firstAt = { key: "first-at", label: "First Activity Date & Time", render: (r: ContactRecord) => formatDateTime(r.firstActivity?.at ?? null, timeZone) };
      const took = { key: "took", label: "Time to First Contact", render: (r: ContactRecord) => r.timeToFirstContact ?? "—" };
      const title = data.view === "last" ? "Last Contact" : "First Contact";
      return (
        <>
          <p className={styles.resultsMeta}>Leads <CountButton value={data.totals.leads} label={`leads in ${title}`} onOpen={() => onOpen({ title: `${title} · Leads`, metric: "leads" })} /></p>
          <ReportTable<ContactRecord>
            caption={title}
            rows={data.records}
            rowKey={(row) => row.leadId}
            empty={data.view === "last" ? "No leads match these filters." : "No lead had a first contact in this period."}
            columns={data.view === "last" ? [lead, created, activityAt, activity, level, owner] : [lead, owner, created, level, firstActivity, firstAt, took]}
          />
          <Pager label="Leads" total={data.total} offset={offset} pageSize={data.pageSize} onOffset={onOffset} />
          {/* Owner 2026-12-11: each lead owner's average time to first contact, below the lead list. */}
          {data.view === "first" && (
            <ReportTable<ContactRecordOwner>
              caption="Average time to first contact by lead owner"
              rows={data.owners ?? []}
              rowKey={(row) => row.key}
              empty="No lead had a first contact in this period."
              columns={[
                { key: "owner", label: "Lead Owner", render: (r) => r.label },
                { key: "leads", label: "Leads", numeric: true, render: (r) => <CountButton value={r.leads} label={`leads for ${r.label}`} onOpen={() => onOpen({ title: `First Contact · ${r.label}`, metric: "leads", row: r.key })} /> },
                { key: "average", label: "Average Time to First Contact", render: (r) => r.average },
              ]}
              footer={(
                <tr>
                  <td>Total</td>
                  <td className={styles.num}><CountButton value={data.totals.leads} label="leads for everyone" onOpen={() => onOpen({ title: "First Contact · Leads", metric: "leads" })} /></td>
                  <td>{data.totals.average}</td>
                </tr>
              )}
            />
          )}
        </>
      );
    }
    case "sources": {
      const data = result as SourceResult;
      return (
        <>
          <ReportTable<SourceRow>
            caption="Leads by source"
            rows={data.rows}
            rowKey={(row) => row.key}
            empty="No leads match these filters."
            columns={[
              { key: "source", label: "Lead Source", render: (r) => r.source },
              { key: "total", label: "Total Leads", numeric: true, render: (r) => <CountButton value={r.totalLeads} label={`leads from ${r.source}`} onOpen={() => onOpen({ title: `Leads · ${r.source}`, metric: "source", row: r.key })} /> },
              ...(data.stageApplied ? [{
                key: "stage",
                label: "Stage",
                render: (r: SourceRow) => (
                  <span className={styles.chips}>
                    {(r.stages ?? []).map((s) => (
                      <span key={s.stage} className={styles.chip}>
                        {s.stage}: <CountButton value={s.leads} label={`${s.stage} leads from ${r.source}`} onOpen={() => onOpen({ title: `${r.source} · ${s.stage}`, metric: "source-stage", row: r.key, stage: s.stage })} />
                      </span>
                    ))}
                  </span>
                ),
              }] : []),
            ]}
            footer={(
              <tr>
                <td>Distinct leads</td>
                <td className={styles.num}><CountButton value={data.totals.distinctLeads} label="distinct leads" onOpen={() => onOpen({ title: "All leads", metric: "source" })} /></td>
                {data.stageApplied && <td />}
              </tr>
            )}
          />
          {data.totals.multiSourceLeads > 0 && <p className={styles.resultsMeta}>{n(data.totals.multiSourceLeads)} leads have more than one source and appear in each of them.</p>}
          {data.detail && (
            <>
              <LeadDetailTable caption="Matching leads" rows={data.detail.records} canOpenLeads={canOpenLeads} timeZone={timeZone} />
              <Pager label="Leads" total={data.detail.total} offset={offset} pageSize={data.detail.pageSize} onOffset={onOffset} />
            </>
          )}
        </>
      );
    }
  }
}
