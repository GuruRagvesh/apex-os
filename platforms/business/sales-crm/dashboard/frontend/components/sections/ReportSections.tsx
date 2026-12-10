"use client";

import Link from "next/link";
import type {
  ActivitySectionData,
  DashboardGroupBy,
  DashboardSectionDataMap,
  DashboardSectionParams,
  DataHealthSectionData,
  FollowupSectionData,
  LeadsFollowupSectionData,
  LeadsSectionData,
  RequirementsClientsSectionData,
  RevenueSectionData,
  TrainersSectionData,
} from "@apex/sales-crm-shared";
import Chart from "@apex/sales-crm-shared/components/Chart";
import { FollowupChart, LifecycleGrid, StageDistributionChart } from "@apex/sales-crm-analytics";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Heatmap, HorizontalBars, PercentStackedBars, SOURCE_COLORS } from "../ReportCharts";
import { ParticipationDonut, LollipopChart } from "../ActivityCharts";
import { AreaChart, ConversionChart, DepartmentPie, PersonColumns, StageBars, StickyHeatmap, bucketLabels } from "../LeadsFollowupCharts";
import { BarList, Card, CompanyCell, DataTable, GroupByControl, KpiStrip, Money, PersonCell, SectionGrid, percent, type KpiItem } from "../analytics-ui";
import CompanyAnalyticsChart, { visibleCompanies } from "../CompanyAnalyticsChart";
import ActionBoard, { type BoardFilters } from "../ActionBoard";
import { NewLeadsChart, StageTransitionsChart } from "../DashboardCharts";
import type { DrillRequest } from "../RecordsDialog";
import type { DashboardView, GroupedVisual, VisualGroupings } from "../../lib/dashboard-url";
import { sectionQueryOptions } from "../../lib/dashboard-queries";
import { DashboardLinks } from "../../lib/dashboard-view";
import { REQUIREMENTS_HREF, leadHref, leadsHref, ownerHref } from "../../lib/dashboard-url";
import { leadName } from "../../lib/lead-name";
import styles from "../../styles/sales-analytics.module.css";

/**
 * What every report section receives. `onPerson` and `onCompany` apply the Person or Company / Lead filter (present only for people with
 * the filter bar); `onDrill` opens the records behind a metric; `view` holds the Company Analytics options kept in the address.
 */
interface Common {
  links: DashboardLinks;
  groupBy: DashboardGroupBy;
  onGroupBy: (value: DashboardGroupBy) => void;
  onPerson?: (personId: string) => void;
  onCompany?: (companyKey: string) => void;
  onDrill: (request: DrillRequest) => void;
  view: DashboardView;
  onView: (view: Partial<DashboardView>) => void;
}

const dayLabel = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

/*
 * Each report section's KPI cards, defined once. The section draws all of them; Overview draws a few of the same cards (same values,
 * same links and drilldowns) from the same server payload, so its numbers can never differ from the section's.
 */
export function leadsKpis(data: LeadsSectionData, links: DashboardLinks, onDrill: (request: DrillRequest) => void): KpiItem[] {
  const { kpis } = data;
  return [
    { key: "totalLeads", label: "Total Leads", value: kpis.totalLeads, hint: "Every lead in your view", href: links.leads ? leadsHref() : undefined },
    { key: "activeLeads", label: "Active Leads", value: kpis.activeLeads, hint: "Not closed, invalid or on hold", href: links.leads ? leadsHref({ kpi: "active" }) : undefined },
    { key: "newLeads", label: "New Leads", value: kpis.newLeads, hint: "Selected period" },
    { key: "requirements", label: "Requirements", value: kpis.requirements, hint: "Requirements on these leads", href: links.requirements ? REQUIREMENTS_HREF : undefined },
    { key: "overdueFollowups", label: "Overdue Follow-ups", value: kpis.overdueFollowups, hint: kpis.overdueFollowups ? "Past due, needs action" : "Nothing overdue", onOpen: () => onDrill({ kind: "followups-overdue", title: "Overdue follow-ups" }), alert: kpis.overdueFollowups > 0 },
    { key: "leadsWithNoTask", label: "Leads with No Task", value: kpis.leadsWithNoTask, hint: "No work after creation", alert: kpis.leadsWithNoTask > 0 },
    { key: "conversionRate", label: "Reached Level 5/6", value: percent(kpis.conversionRate), hint: "Lifetime share of leads" },
  ];
}

export function followupKpis(data: FollowupSectionData, onDrill: (request: DrillRequest) => void): KpiItem[] {
  const { kpis } = data;
  return [
    { key: "pending", label: "Pending", value: kpis.pending, hint: "Not yet due", onOpen: () => onDrill({ kind: "followups-pending", title: "Pending follow-ups" }) },
    { key: "dueToday", label: "Due Today", value: kpis.dueToday },
    { key: "overdue", label: "Overdue", value: kpis.overdue, alert: kpis.overdue > 0, onOpen: () => onDrill({ kind: "followups-overdue", title: "Overdue follow-ups" }) },
    { key: "missed", label: "Missed", value: kpis.missed, hint: "More than a day late", alert: kpis.missed > 0, onOpen: () => onDrill({ kind: "followups-missed", title: "Missed follow-ups" }) },
    { key: "onTime", label: "Completed On Time", value: kpis.completedOnTime },
    { key: "late", label: "Completed Late", value: kpis.completedLate, hint: `${kpis.onTimeRate}% on time` },
  ];
}

export function requirementsKpis(data: RequirementsClientsSectionData, links: DashboardLinks): KpiItem[] {
  const { kpis } = data;
  const req = links.requirements ? REQUIREMENTS_HREF : undefined;
  return [
    { key: "total", label: "Requirements", value: kpis.total, href: req },
    { key: "added", label: "Added in Period", value: kpis.addedInPeriod },
    { key: "pending", label: "Pending", value: kpis.pending, href: req },
    { key: "converted", label: "Converted to Deal", value: kpis.converted },
    { key: "fulfilled", label: "Fulfilled", value: kpis.fulfilled, href: links.requirements ? `${REQUIREMENTS_HREF}?view=fulfilled` : undefined },
    { key: "cancelled", label: "Cancelled", value: kpis.cancelled },
  ];
}

export function revenueKpis(data: RevenueSectionData, links: DashboardLinks): KpiItem[] {
  const { kpis } = data;
  return [
    { key: "pipeline", label: "Pipeline Value", value: <Money value={kpis.pipelineValue} />, hint: "Open Level 5 and Level 6 deals", href: links.deals ? "/sales-crm/deals" : undefined },
    { key: "won", label: "Won Revenue", value: <Money value={kpis.wonRevenue} />, hint: "Won deals by won date" },
    { key: "newBusiness", label: "New Business Pipeline", value: <Money value={kpis.newBusinessPipeline} /> },
    { key: "repeat", label: "Repeat Revenue", value: <Money value={kpis.repeatRevenue} /> },
  ];
}

export function LeadsSection({ data, links, groupBy, onGroupBy, onCompany, onDrill, boardFilters, userId, personName, canComplete }: Common & {
  data: LeadsSectionData;
  boardFilters: BoardFilters;
  userId: string;
  personName: string;
  canComplete: boolean;
}) {
  return (
    <>
      <KpiStrip label="Leads headline figures" layout="seven" items={leadsKpis(data, links, onDrill)} />
      <LeadsBlocks data={data} links={links} groupBy={groupBy} onGroupBy={onGroupBy} onCompany={onCompany} onDrill={onDrill} boardFilters={boardFilters} userId={userId} personName={personName} canComplete={canComplete} />
    </>
  );
}

/** The Leads report's blocks (everything below its KPI cards): Action Board, New Leads, Company Breakdown, Stage Changes, Pipeline, Stage Change grid. */
function LeadsBlocks({ data, links, groupBy, onGroupBy, onCompany, onDrill, boardFilters, userId, personName, canComplete }: Pick<Common, "links" | "groupBy" | "onGroupBy" | "onCompany" | "onDrill"> & {
  data: LeadsSectionData;
  boardFilters: BoardFilters;
  userId: string;
  personName: string;
  canComplete: boolean;
}) {
  const who = data.person.isSelf ? "You" : personName;
  return (
    <>
      <p className={styles.blocksFor} role="status">Details for <strong>{who}</strong>.</p>
      <div className={styles.overviewGrid} data-testid="leads-overview-grid">
        <ActionBoard data={data.actionBoard} filters={boardFilters} userId={userId} canComplete={canComplete} canOpenRequirements={links.requirements} />
        <NewLeadsCard data={data} who={who} groupBy={groupBy} onGroupBy={onGroupBy} />
        <CompanyBreakdownCard rows={data.companies} onCompany={onCompany} />
        <Card title="Stage Changes by Person" note={`${who} · unique leads per stage change, ${data.window.from} to ${data.window.to}`}>
          <StageTransitionsChart rows={data.stageTransitions} onSelect={(row) => onDrill({ kind: "stage-transition", title: `${row.label} (${who})`, previousStage: row.previousStage, newStage: row.newStage })} />
        </Card>
        <PipelineSnapshotCard data={data.pipelineSnapshot} wide />
        <StageChangeCard lifecycle={data.lifecycle} onDrill={onDrill} />
      </div>
    </>
  );
}

/**
 * Activity's eight KPI cards (final, 2026-12-01), all from the server's canonical activity model: unique user-performed CRM events, each
 * counted once. Information Fields Added is a field count; Lead Activities is a domain total, not a part of the others.
 */
export const ACTIVITY_MEASURES = [
  { key: "totalActivities", label: "Total Activities", hint: "Unique CRM actions by people" },
  { key: "leadActivities", label: "Lead Activities", hint: "Done directly on leads" },
  { key: "completedCalls", label: "Completed Calls", hint: "Logged calls only" },
  { key: "meetingsHeld", label: "Meetings Held", hint: "Logged as held, not scheduled" },
  { key: "requirementActivities", label: "Requirement Activities", hint: "Deliberate requirement work" },
  { key: "followupsCompleted", label: "Follow-ups Completed", hint: "Each follow-up once" },
  { key: "informationFieldsAdded", label: "Information Fields Added", hint: "Empty lead fields filled" },
  { key: "stageChanges", label: "Stage Changes", hint: "Stage moves made by people" },
] as const satisfies ReadonlyArray<{ key: keyof ActivitySectionData["summary"]; label: string; hint: string }>;

export function activityKpis(data: ActivitySectionData): KpiItem[] {
  return ACTIVITY_MEASURES.map((measure) => ({ key: measure.key, label: measure.label, value: data.summary[measure.key], hint: measure.hint }));
}

/**
 * Activity (final layout, 2026-12-01): eight cards in the hero, then five visuals in rows. Row 1: Stage-change Participation by Person
 * (donut) and Completed Calls vs Meetings Over Time (lollipop, with its own Day / Week / Month). Row 2: CRM Work Distribution by Person and
 * Information-added Rate by Person. Row 3: Activity Type by Person, full width. The per-person table and Activity Type over Time are no
 * longer drawn here; their payload fields stay. A single person in view switches the person-by-category map to plain bars.
 */
export function ActivitySection({ data, groupBy, onPerson, visualGrouping }: Common & { data: ActivitySectionData; visualGrouping?: VisualGrouping }) {
  const single = data.typeByPerson.length === 1;
  const categoryColumns = data.categories.map(({ key, label }) => ({ key, label }));
  const calls = useOwnGrouping(visualGrouping, "callsMeetings", "activity", data.callsMeetingsOverTime, groupBy, (own) => ({ data: own.callsMeetingsOverTime, granularity: own.granularity }));
  const infoRows = data.informationAddedRate.map((row) => ({ key: row.personId, label: row.personName, value: row.rate, detail: `${row.numerator} of ${row.denominator} leads · ${row.fieldsAdded} fields` }));
  return (
    <>
      <KpiStrip label="Activity headline figures" layout="eight" items={activityKpis(data)} />
      <div className={`${styles.grid} ${styles.lfGrid}`} data-testid="activity-grid">
        <Card title="Stage-change Participation by Person" description="Each person's share of all stage-change participation in view: their distinct leads with a stage change, out of the sum of those counts across everyone shown. Select a person for their own stage-change rate.">
          <ParticipationDonut rows={data.stageChangeRate} />
        </Card>
        <Card title="Completed Calls vs Meetings Over Time" description="Logged completed calls and meetings logged as held, in each interval." actions={
          <GroupByControl value={calls.groupBy} onChange={(next) => visualGrouping?.onChange("callsMeetings", next)} label="Group calls and meetings" />
        }>
          {calls.data
            ? <LollipopChart label="Completed calls and meetings held over time" buckets={calls.data} series={[
                { key: "calls", name: "Completed Calls", color: "var(--nb-series-1)" },
                { key: "meetings", name: "Meetings Held", color: "var(--nb-series-2)" },
              ]} />
            : <GroupedState loading={calls.loading} failed={calls.failed} />}
        </Card>
        <Card title="CRM Work Distribution by Person" description="Each bar is 100% of the person's work, split by where it was done.">
          <PercentStackedBars label="CRM work distribution by person" rows={data.workDistribution.map((row) => ({ id: row.personId, label: row.personName, counts: row.counts, total: row.total }))} parts={data.sources} colors={SOURCE_COLORS} />
        </Card>
        <Card title="Information-added Rate by Person" description="Leads where the person filled at least one empty field, out of the leads they worked on.">
          <HorizontalBars label="Information-added rate by person" percent rows={infoRows} onSelect={onPerson} selectLabel={(row) => `Show only ${row.label}: ${row.value}% (${row.detail})`} />
        </Card>
        <Card title="Activity Type by Person" wide description="Unique activities, each counted once under its main category.">
          {single
            ? <HorizontalBars label={`Activity types for ${data.typeByPerson[0].personName}`} rows={data.categories.map((category, i) => ({ key: category.key, label: category.label, value: data.typeByPerson[0].counts[i] ?? 0 }))} />
            : <Heatmap label="Activity types by person" columns={categoryColumns} rows={data.typeByPerson.map((row) => ({ id: row.personId, label: row.personName, counts: row.counts }))} />}
        </Card>
      </div>
    </>
  );
}
/** Activity by person in the legacy Follow-up report (the earlier activity analysis; the Activity tab has its own table). */
function ActivityByPersonTable({ rows, onPerson }: { rows: FollowupSectionData["activityPeople"]; onPerson?: (personId: string) => void }) {
  return (
    <DataTable caption="Activity by person" empty="No activity in this period." rowKey={(row) => row.personId} rows={rows} columns={[
      { key: "person", label: "Person", render: (row) => <PersonCell id={row.personId} name={row.personName} onPerson={onPerson} /> },
      { key: "calls", label: "Calls", numeric: true, render: (row) => row.calls },
      { key: "connected", label: "Connected", numeric: true, render: (row) => row.connectedCalls },
      { key: "other", label: "Other", numeric: true, render: (row) => row.otherCalls },
      { key: "rate", label: "Connect rate", numeric: true, render: (row) => percent(row.connectionRate) },
      { key: "meetings", label: "Meetings", numeric: true, render: (row) => row.meetings },
      { key: "engagements", label: "Engagements", numeric: true, render: (row) => row.engagements },
      { key: "info", label: "Info added", numeric: true, render: (row) => row.informationAdded },
      { key: "stage", label: "Stage changes", numeric: true, render: (row) => row.stageChanges },
    ]} />
  );
}

export function FollowupSection({ data, onPerson, onDrill }: Common & { data: FollowupSectionData }) {
  return (
    <>
      <KpiStrip label="Follow-up headline figures" items={followupKpis(data, onDrill)} />
      <FollowupBlocks data={data} onPerson={onPerson} />
    </>
  );
}

/** The Follow-up report's blocks (everything below its KPI cards). */
function FollowupBlocks({ data, onPerson }: { data: FollowupSectionData; onPerson?: (personId: string) => void }) {
  return (
    <SectionGrid>
      <FollowupTrendCard followups={data.followups} wide />
      <Card title="Activity by person" wide note="Credited to the person who did the work.">
        <ActivityByPersonTable rows={data.activityPeople} onPerson={onPerson} />
      </Card>
    </SectionGrid>
  );
}

// ── report blocks shared by the Leads, Follow-up and Leads & Follow-up compositions (one definition each) ──────────────

function NewLeadsCard({ data, who, groupBy, onGroupBy }: { data: LeadsSectionData; who: string; groupBy: DashboardGroupBy; onGroupBy: (value: DashboardGroupBy) => void }) {
  const newLeadsWindow = data.newLeadsWindow ?? data.window;
  return (
    <Card title="New Leads over time" note={`${newLeadsWindow.from} to ${newLeadsWindow.to} · leads ${data.person.isSelf ? "you" : who} created`} actions={<GroupByControl value={groupBy} onChange={onGroupBy} label="Group new leads" />}>
      <NewLeadsChart buckets={data.newLeadsOverTime} />
    </Card>
  );
}

function CompanyBreakdownCard({ rows, onCompany, wide }: { rows: LeadsSectionData["companies"]; onCompany?: (companyKey: string) => void; wide?: boolean }) {
  return (
    <Card title="Company Breakdown" wide={wide}>
      <DataTable caption="Leads by company" empty="No companies in this view." rowKey={(row) => row.companyKey} rows={rows} columns={[
        { key: "company", label: "Company", render: (row) => <CompanyCell companyKey={row.companyKey} name={row.companyName} onCompany={onCompany} /> },
        { key: "leads", label: "Leads", numeric: true, render: (row) => row.leadCount },
        { key: "owners", label: "Owners", render: (row) => row.owners.join(", ") },
        { key: "score", label: "Avg score", numeric: true, render: (row) => row.averageLeadScore },
      ]} />
    </Card>
  );
}

function PipelineSnapshotCard({ data, wide }: { data: LeadsSectionData["pipelineSnapshot"]; wide?: boolean }) {
  return (
    <Card title="Pipeline Snapshot" wide={wide} note="Where every lead stands today, by stage.">
      <StageDistributionChart data={data} />
    </Card>
  );
}

function StageChangeCard({ lifecycle, onDrill }: { lifecycle: LeadsSectionData["lifecycle"]; onDrill: (request: DrillRequest) => void }) {
  return (
    <Card title="Stage Change" wide note="Previous stage down, new stage across. Credited to the person who made the change. Select a number to list those changes.">
      <LifecycleGrid data={{ filters: { from: "", to: "" }, ...lifecycle }} hideZeros onCell={(previousStage, newStage) => onDrill({ kind: "stage-movement", title: `${previousStage} to ${newStage}`, previousStage, newStage })} />
    </Card>
  );
}

function FollowupTrendCard({ followups, wide }: { followups: FollowupSectionData["followups"]; wide?: boolean }) {
  return (
    <Card title="Follow-up trend" wide={wide} note="By due date in the period. Scheduled follow-ups are never counted as calls or meetings.">
      <FollowupChart data={followups} />
    </Card>
  );
}

/**
 * The approved eight Leads & Follow-up cards, in order (2026-11-30): Total Leads, New Leads, Active Leads, Leads with No Task, Due Today,
 * Overdue, Missed, Completed On Time. Each is the existing card object from its own report (same value, link and drilldown); Completed On
 * Time carries the on-time percentage as its hint. Not shown here: Requirements (Requirements & Clients), Overdue Follow-ups (Overdue +
 * Missed), Pending, Completed Late and Reached Level 5/6. Their values stay in the payload and exports.
 */
export const LEADS_FOLLOWUP_KPI_KEYS = ["totalLeads", "newLeads", "activeLeads", "leadsWithNoTask", "dueToday", "overdue", "missed", "onTime"] as const;

export function leadsFollowupKpis(data: LeadsFollowupSectionData, links: DashboardLinks, onDrill: (request: DrillRequest) => void): KpiItem[] {
  const cards = new Map([...leadsKpis(data.leads, links, onDrill), ...followupKpis(data.followup, onDrill)].map((item) => [item.key, item] as const));
  return LEADS_FOLLOWUP_KPI_KEYS.flatMap((key) => {
    const card = cards.get(key);
    if (!card) return [];
    return key === "onTime" ? [{ ...card, hint: `${data.followup.kpis.onTimeRate}% on time` }] : [card];
  });
}

/**
 * Each Leads & Follow-up time-based visual's own Day / Week / Month (2026-12-01). `params` are the page's main filters (with the page
 * grouping, if any); `pageGroupBy` is the grouping the page's response was built with. A visual whose grouping matches it draws from that
 * response; any other grouping asks for the same section with the same filters and that grouping, through the shared section cache, so
 * two visuals on the same grouping share one request and a filter change refreshes each one under its own grouping.
 */
export interface VisualGrouping {
  userId: string;
  params: DashboardSectionParams;
  pageGroupBy: DashboardGroupBy;
  chosen: VisualGroupings;
  onChange: (visual: GroupedVisual, value: DashboardGroupBy) => void;
}
type Visuals = LeadsFollowupSectionData["visuals"];

/**
 * A visual's own grouping: the page response when it matches, otherwise the same section with the same filters and that grouping (shared
 * section cache). `pick` takes the visual's part of a response and its granularity; a response is drawn only once it matches the chosen
 * grouping, so data kept from an earlier grouping is never shown under this grouping's label.
 */
function useOwnGrouping<S extends "leads-followup" | "activity", T>(
  grouping: VisualGrouping | undefined, visual: GroupedVisual, section: S, pageData: T, fallbackGroupBy: DashboardGroupBy,
  pick: (data: DashboardSectionDataMap[S]) => { data: T; granularity: DashboardGroupBy },
) {
  const pageGroupBy = grouping?.pageGroupBy ?? fallbackGroupBy;
  const groupBy = grouping?.chosen[visual] ?? pageGroupBy;
  const own = Boolean(grouping) && groupBy !== pageGroupBy;
  const query = useQuery({
    ...sectionQueryOptions(grouping?.userId ?? "", own ? section : null, { ...(grouping?.params ?? {}), groupBy }),
  });
  const ownPart = query.data?.section === section ? pick(query.data.data as DashboardSectionDataMap[S]) : null;
  const current = own ? (ownPart && ownPart.granularity === groupBy ? ownPart.data : null) : pageData;
  return { groupBy, data: current, loading: own && !current && !query.isError, failed: own && query.isError && !current };
}

function useGroupedVisuals(grouping: VisualGrouping | undefined, visual: GroupedVisual, pageVisuals: Visuals, fallbackGroupBy: DashboardGroupBy) {
  const result = useOwnGrouping(grouping, visual, "leads-followup", pageVisuals, fallbackGroupBy, (data) => ({ data: data.visuals, granularity: data.visuals.granularity }));
  return { ...result, visuals: result.data };
}

function GroupedState({ loading, failed }: { loading: boolean; failed: boolean }) {
  if (failed) return <p className={styles.state} role="alert">This chart could not be loaded with that grouping. Choose another or try again.</p>;
  if (loading) return <p className={styles.state} role="status">Loading…</p>;
  return null;
}

/**
 * Leads & Follow-up (visual redesign, 2026-12-01): the eight approved cards in the hero, then six visuals in two-column rows, all
 * aggregated on the server: Leads Over Time, Leads by Person, Leads by Stage, the Follow-up Heatmap (created / due switch), Leads by
 * Department, Conversion Rate by Person Over Time. Titles sit left on a light blue banner with each chart's own controls on the right.
 * Leads Over Time keeps its own Day / Week / Month; the other visuals follow the page grouping. The main filters apply to all of them.
 */
export function LeadsFollowupSection({ data, links, groupBy, onPerson, onDrill, visualGrouping }: Common & {
  data: LeadsFollowupSectionData;
  boardFilters: BoardFilters;
  userId: string;
  personName: string;
  canComplete: boolean;
  visualGrouping?: VisualGrouping;
}) {
  const v = data.visuals;
  const departments = v.leadsByDepartment ?? [];
  const leadsOverTime = useGroupedVisuals(visualGrouping, "leadsOverTime", v, groupBy);

  const control = (visual: GroupedVisual, value: DashboardGroupBy, label: string) => (
    <GroupByControl value={value} onChange={(next) => visualGrouping?.onChange(visual, next)} label={label} />
  );
  const leadsLabels = leadsOverTime.visuals ? bucketLabels(leadsOverTime.visuals.buckets, leadsOverTime.visuals.granularity) : null;
  const pageLabels = bucketLabels(v.buckets, v.granularity);
  return (
    <>
      <KpiStrip label="Leads and follow-up headline figures" layout="eight" items={leadsFollowupKpis(data, links, onDrill)} />
      <div className={`${styles.grid} ${styles.lfGrid}`} data-testid="leads-followup-grid">
        <Card title="Leads Over Time" description={`Distinct leads created in each interval${leadsLabels?.years ? `, ${leadsLabels.years}` : ""}.`} actions={control("leadsOverTime", leadsOverTime.groupBy, "Group leads over time")}>
          {leadsOverTime.visuals && leadsLabels
            ? <AreaChart label="Leads created over time" buckets={leadsOverTime.visuals.buckets} labels={leadsLabels.labels} series={[{ id: "leads", name: "Leads", values: leadsOverTime.visuals.leadsOverTime, color: "var(--nb-series-1)" }]} />
            : <GroupedState loading={leadsOverTime.loading} failed={leadsOverTime.failed} />}
        </Card>
        <Card title="Leads by Person" description="Leads each person owns now.">
          <PersonColumns label="Leads by current owner" rows={v.leadsByPerson.map((row) => ({ key: row.personId, label: row.personName, value: row.leads }))} onSelect={onPerson} />
        </Card>
        <Card title="Leads by Stage" description={`Current stage, in CRM order. Shares are of ${v.stageTotal} lead${v.stageTotal === 1 ? "" : "s"}.`}>
          <StageBars label="Leads by current stage" rows={v.leadsByStage} />
        </Card>
        <FollowupHeatmapCard visuals={v} onPerson={onPerson} />
        <Card title="Leads by Department" description="Leads created in the period by the current owner's department: Sales & Delivery and Corporate Training.">
          <DepartmentPie rows={departments} outside={v.leadsOutsideSalesDepartments ?? 0} />
        </Card>
        <Card title="Conversion Rate by Person Over Time" description="Leads the person moved into Level 5, Level 6 or Closed, out of the leads they worked on in the interval.">
          <ConversionChart buckets={v.buckets} labels={pageLabels.labels} rows={v.conversion} />
        </Card>
      </div>
    </>
  );
}

/**
 * One card for both follow-up heatmaps (2026-12-01): a two-option switch chooses created follow-ups or open follow-ups due, next to the
 * heatmap. It follows the page grouping. Both datasets come in the same response, so switching never asks the server again.
 */
function FollowupHeatmapCard({ visuals, onPerson }: { visuals: Visuals; onPerson?: (personId: string) => void }) {
  const [view, setView] = useState<"created" | "due">("created");
  const { labels, years } = bucketLabels(visuals.buckets, visuals.granularity);
  const rows = (view === "created" ? visuals.followupsCreated : visuals.followupsDue).map((row) => ({ id: row.personId, label: row.personName, counts: row.counts }));
  const title = view === "created" ? "Follow-ups Over Time by Person" : "Follow-ups Due Over Time by Person";
  const note = view === "created"
    ? `Follow-ups created in each interval, credited to the person who created them${years ? ` (${years})` : ""}.`
    : `Open follow-ups by due date, credited to the responsible person${years ? ` (${years})` : ""}. Darker means more work due.`;
  const unit = (n: number) => (view === "created" ? `follow-up${n === 1 ? "" : "s"} created` : `open follow-up${n === 1 ? "" : "s"} due`);
  return (
    <Card id="card-followup-heatmap" title={title} description={note} actions={
      <div role="group" aria-label="Follow-up view" className={styles.segment}>
        <button type="button" aria-pressed={view === "created"} onClick={() => setView("created")}>Follow-ups</button>
        <button type="button" aria-pressed={view === "due"} onClick={() => setView("due")}>Due Follow-ups</button>
      </div>
    }>
      <StickyHeatmap
            key={view}
            label={view === "created" ? "Follow-ups created by person and interval" : "Open follow-ups due by person and interval"}
            tone={view} rows={rows} columns={labels}
            onCell={view === "due" && onPerson ? (row) => onPerson(row.id) : undefined}
            cellTip={(row, i) => `${row.label}, ${visuals.buckets[i].label}: ${row.counts[i]} ${unit(row.counts[i])}`}
          />
    </Card>
  );
}
/** Trainers' KPI cards: the Trainers page's own pool figures (company-wide for `trainers.view`). */
export function trainersKpis(data: TrainersSectionData, canOpenTrainers: boolean): KpiItem[] {
  const href = canOpenTrainers ? "/sales-crm/trainers" : undefined;
  const { kpis } = data;
  return [
    { key: "empanelledTrainers", label: "Empanelled Trainers", value: kpis.empanelledTrainers, hint: "Active, company-wide", href },
    { key: "readyAvailable", label: "Ready & Available", value: kpis.readyAvailable, hint: "Availability: available" },
    { key: "assignedOnRole", label: "Assigned on Role", value: kpis.assignedOnRole, hint: "Availability: assigned / busy" },
    { key: "averageRating", label: "Average Rating", value: kpis.averageRating === null ? "—" : kpis.averageRating.toFixed(1), hint: kpis.averageRating === null ? "No feedback yet" : "From trainer feedback" },
  ];
}

/**
 * Trainers (tab added 2026-11-30, needs `trainers.view`): the trainer pool figures the Trainers page shows and Trainer selection on
 * requirements, from the scoped requirements report. Trainer-performance measures are an open decision and are not invented here.
 */
export function TrainersSection({ data, canOpenTrainers }: { data: TrainersSectionData; canOpenTrainers: boolean }) {
  return (
    <>
      <KpiStrip label="Trainer headline figures" items={trainersKpis(data, canOpenTrainers)} />
      <p className={styles.cardNote}>Trainer pool figures cover every trainer, as on the Trainers page, so the report filters do not change them. Trainer selection follows the filters.</p>
      <SectionGrid>
        <Card title="Trainer selection on requirements" wide note="Requirements in this view, by trainer selection status.">
          <BarList label="Trainer selection" empty="No requirements in this view." rows={data.trainerSelection.map((row) => ({ key: row.status, label: row.label, value: row.count }))} />
        </Card>
      </SectionGrid>
    </>
  );
}

export function RequirementsClientsSection({ data, links, onPerson, onCompany, view, onView }: Common & { data: RequirementsClientsSectionData }) {
  const metric = data.moneyIncluded || view.companyMetric === "leads" || view.companyMetric === "requirements" ? view.companyMetric : "leads";
  const companies = visibleCompanies(data.companies, metric, view.includeZero);
  return (
    <>
      <KpiStrip label="Requirements headline figures" items={requirementsKpis(data, links)} />
      <SectionGrid>
        <Card title="Requirements by status">
          <BarList label="Requirements by status" empty="No requirements in this view." rows={data.byStatus.map((row) => ({ key: row.status, label: row.status, value: row.count }))} />
        </Card>
        <Card title="Trainer selection">
          <BarList label="Trainer selection" empty="No requirements in this view." rows={data.trainerSelection.map((row) => ({ key: row.status, label: row.label, value: row.count }))} />
        </Card>
        <Card title="Requirements by client" note="From the client record on each requirement.">
          <DataTable caption="Requirements by client" empty="No requirements in this view." rowKey={(row) => row.clientName} rows={data.byClient} columns={[
            { key: "client", label: "Client", render: (row) => row.clientName },
            { key: "total", label: "Total", numeric: true, render: (row) => row.requirements },
            { key: "pending", label: "Pending", numeric: true, render: (row) => row.pending },
            { key: "converted", label: "Converted", numeric: true, render: (row) => row.converted },
            { key: "fulfilled", label: "Fulfilled", numeric: true, render: (row) => row.fulfilled },
          ]} />
        </Card>
        <Card title="Requirements by owner" note="The requirement owner, or its creator when it has none.">
          <DataTable caption="Requirements by owner" empty="No requirements in this view." rowKey={(row) => row.personId} rows={data.byOwner} columns={[
            { key: "owner", label: "Owner", render: (row) => <PersonCell id={row.personId} name={row.personName} onPerson={onPerson} /> },
            { key: "total", label: "Total", numeric: true, render: (row) => row.requirements },
            { key: "pending", label: "Pending", numeric: true, render: (row) => row.pending },
            { key: "converted", label: "Converted", numeric: true, render: (row) => row.converted },
            { key: "fulfilled", label: "Fulfilled", numeric: true, render: (row) => row.fulfilled },
          ]} />
        </Card>
        <Card title="Company Analytics" wide note={data.moneyIncluded ? "Select a company to apply it as the Company / Lead filter." : "Select a company to apply it as the Company / Lead filter. Pipeline and revenue are in the Revenue section."}>
          <CompanyAnalyticsChart rows={data.companies} moneyIncluded={data.moneyIncluded} metric={metric} includeZero={view.includeZero} onMetric={(companyMetric) => onView({ companyMetric })} onIncludeZero={(includeZero) => onView({ includeZero })} onCompany={(key) => onCompany?.(key)} />
          <DataTable caption="Company analysis" empty={view.includeZero ? "No companies in this view." : "No company has a non-zero value for this measure."} rowKey={(row) => row.companyKey} rows={companies} columns={[
            { key: "company", label: "Company", render: (row) => <CompanyCell companyKey={row.companyKey} name={row.companyName} onCompany={onCompany} /> },
            { key: "leads", label: "Leads", numeric: true, render: (row) => row.leadCount },
            { key: "reqs", label: "Requirements", numeric: true, render: (row) => row.requirementsCount },
            { key: "info", label: "Completeness", numeric: true, render: (row) => percent(row.informationCompleteness) },
            ...(data.moneyIncluded ? [
              { key: "pipeline", label: "Open pipeline", numeric: true, render: (row: RequirementsClientsSectionData["companies"][number]) => <Money value={row.pipelineValue} /> },
              { key: "won", label: "Won revenue", numeric: true, render: (row: RequirementsClientsSectionData["companies"][number]) => <Money value={row.revenueAdded} /> },
            ] : []),
          ]} />
        </Card>
        <Card title="Client activity" wide>
          <DataTable caption="Client activity" empty="No client requirements in this view." rowKey={(row) => row.companyKey} rows={data.clientActivity} columns={[
            { key: "company", label: "Client", render: (row) => <CompanyCell companyKey={row.companyKey} name={row.companyName} onCompany={onCompany} /> },
            { key: "reqs", label: "Requirements", numeric: true, render: (row) => row.requirementCount },
            { key: "owner", label: "Requirement owner", render: (row) => row.requirementOwner ?? "—" },
            { key: "leadOwners", label: "Lead owners", render: (row) => row.currentLeadOwners.join(", ") },
            { key: "last", label: "Last requirement", render: (row) => (row.lastRequirementAt ? dayLabel(row.lastRequirementAt) : "—") },
          ]} />
        </Card>
        <Card title="Client pipeline" wide note="Each client's leads by current stage.">
          <DataTable caption="Client pipeline" empty="No clients in this view." rowKey={(row) => row.companyKey} rows={data.clientPipeline} columns={[
            { key: "company", label: "Client", render: (row) => <CompanyCell companyKey={row.companyKey} name={row.companyName} onCompany={onCompany} /> },
            { key: "leads", label: "Leads", numeric: true, render: (row) => row.leadCount },
            { key: "stages", label: "Stages", render: (row) => Object.entries(row.currentStageDistribution).map(([stage, count]) => `${stage}: ${count}`).join(", ") },
          ]} />
        </Card>
      </SectionGrid>
    </>
  );
}

export function DataHealthSection({ data, links, onPerson, onCompany }: Common & { data: DataHealthSectionData }) {
  const { kpis } = data;
  return (
    <>
      <KpiStrip label="Data health headline figures" items={[
        { key: "completeness", label: "Information Completeness", value: percent(kpis.informationCompleteness), hint: "Average across leads" },
        { key: "complete", label: "Complete Leads", value: kpis.completeLeads, hint: `of ${kpis.totalLeads}` },
        { key: "noTask", label: "Leads with No Task", value: kpis.leadsWithNoTask, alert: kpis.leadsWithNoTask > 0, hint: "No work after creation" },
        { key: "duplicates", label: "Duplicate Attempts", value: kpis.duplicateAttempts, alert: kpis.duplicateAttempts > 0 },
      ]} />
      <SectionGrid>
        <Card title="Missing fields" note="Leads missing each field. Contact details are not checked here.">
          <BarList label="Missing fields" empty="No missing fields." rows={data.missingFields.map((row) => ({ key: row.field, label: `${row.label} (${row.percentageMissing}%)`, value: row.missing }))} />
        </Card>
        <Card title="Duplicate attempts" note="Attempts to create a lead that already existed, by person.">
          <BarList label="Duplicate attempts" empty="No duplicate attempts recorded." rows={data.duplicates.map((row) => ({ key: row.personId, label: row.personName, value: row.duplicateAttempts }))} onSelect={onPerson} />
        </Card>
        <Card title="Owner quality" wide>
          <DataTable caption="Owner quality" empty="No leads in this view." rowKey={(row) => row.personId} rows={data.ownerQuality} columns={[
            { key: "owner", label: "Owner", render: (row) => <PersonCell id={row.personId} name={row.personName} onPerson={onPerson} /> },
            { key: "leads", label: "Leads", numeric: true, render: (row) => (links.leads && !row.personId.startsWith("__") ? <Link className={styles.link} href={ownerHref(row.personId)}>{row.leads}</Link> : row.leads) },
            { key: "avg", label: "Avg completeness", numeric: true, render: (row) => percent(row.averageCompleteness) },
            { key: "complete", label: "Complete leads", numeric: true, render: (row) => row.completeLeads },
          ]} />
        </Card>
        <Card title="Leads with no task" wide note="Active leads with only the automatic creation event: no follow-up and no other activity yet.">
          <DataTable caption="Leads with no task" empty="Every active lead has work planned or done." rowKey={(row) => row.leadId} rows={data.leadsWithNoTask} columns={[
            { key: "lead", label: "Lead", render: (row) => (links.leads ? <Link className={styles.link} href={leadHref(row.leadId)}>{leadName(row.poc)}</Link> : leadName(row.poc)) },
            { key: "company", label: "Company", render: (row) => row.company },
            { key: "owner", label: "Owner", render: (row) => row.owner },
            { key: "stage", label: "Stage", render: (row) => row.stage },
          ]} />
        </Card>
        <Card title="Company quality" wide note="Least complete first.">
          <DataTable caption="Company quality" empty="No companies in this view." rowKey={(row) => row.companyKey} rows={data.companyQuality} columns={[
            { key: "company", label: "Company", render: (row) => <CompanyCell companyKey={row.companyKey} name={row.companyName} onCompany={onCompany} /> },
            { key: "leads", label: "Leads", numeric: true, render: (row) => row.leadCount },
            { key: "info", label: "Completeness", numeric: true, render: (row) => percent(row.informationCompleteness) },
          ]} />
        </Card>
      </SectionGrid>
    </>
  );
}

export function RevenueSection({ data, links, groupBy, onGroupBy, onPerson, onCompany }: Common & { data: RevenueSectionData }) {
  const trendVisible = data.trend.every((point) => point.value !== null);
  return (
    <>
      <KpiStrip label="Revenue headline figures" items={revenueKpis(data, links)} />
      <SectionGrid>
        <Card title="Revenue trend" wide note="Won revenue by the deal's won date." actions={<GroupByControl value={groupBy} onChange={onGroupBy} label="Group revenue" />}>
          {trendVisible
            ? <div className={styles.chartBox}><Chart type="column" data={data.trend.map((point) => ({ label: point.date, value: point.value as number }))} /></div>
            : <p className={styles.state} role="note">Some won amounts in this period are hidden for your access, so the trend is not drawn.</p>}
        </Card>
        <Card title="Deal and company performance" wide>
          <DataTable caption="New and repeat business" empty="No Level 5 or Level 6 business in this view." rowKey={(row) => row.companyKey} rows={data.business} columns={[
            { key: "company", label: "Company", render: (row) => <CompanyCell companyKey={row.companyKey} name={row.companyName} onCompany={onCompany} /> },
            { key: "lead", label: "Lead", render: (row) => (links.leads ? <Link className={styles.link} href={leadHref(row.leadId)}>Open lead</Link> : "—") },
            { key: "owner", label: "Owner", render: (row) => row.ownerName },
            { key: "type", label: "Client type", render: (row) => row.clientType },
            { key: "new", label: "New business", numeric: true, render: (row) => <Money value={row.newBusinessPipeline} /> },
            { key: "repeat", label: "Repeat revenue", numeric: true, render: (row) => <Money value={row.repeatRevenue} /> },
            { key: "total", label: "Business value", numeric: true, render: (row) => <Money value={row.businessValue} /> },
          ]} />
        </Card>
        <Card title="Owner performance" wide note="Pipeline is the open deals each person owns; revenue is credited to whoever won the deal.">
          <DataTable caption="Revenue by person" empty="No people in this view." rowKey={(row) => row.personId} rows={data.people} columns={[
            { key: "person", label: "Person", render: (row) => <PersonCell id={row.personId} name={row.personName} onPerson={onPerson} /> },
            { key: "pipeline", label: "Pipeline owned", numeric: true, render: (row) => <Money value={row.pipelineOwned} /> },
            { key: "revenue", label: "Revenue won", numeric: true, render: (row) => <Money value={row.revenueGenerated} /> },
          ]} />
        </Card>
        <Card title="Company revenue" wide>
          <DataTable caption="Company revenue" empty="No company revenue in this view." rowKey={(row) => row.companyKey} rows={data.companies} columns={[
            { key: "company", label: "Company", render: (row) => <CompanyCell companyKey={row.companyKey} name={row.companyName} onCompany={onCompany} /> },
            { key: "leads", label: "Leads", numeric: true, render: (row) => row.leadCount },
            { key: "pipeline", label: "Pipeline", numeric: true, render: (row) => <Money value={row.pipelineValue} /> },
            { key: "won", label: "Won revenue", numeric: true, render: (row) => <Money value={row.revenueAdded} /> },
          ]} />
        </Card>
      </SectionGrid>
    </>
  );
}
