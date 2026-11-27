"use client";

import Link from "next/link";
import type {
  ActivitySectionData,
  DashboardGroupBy,
  DataHealthSectionData,
  FollowupSectionData,
  LeadsSectionData,
  RequirementsClientsSectionData,
  RevenueSectionData,
} from "@apex/sales-crm-shared";
import Chart from "@apex/sales-crm-shared/components/Chart";
import { FollowupChart, LifecycleGrid, PersonTransitionMatrix, RecentPatternChart, StageDistributionChart } from "@apex/sales-crm-analytics";
import { BarList, Card, CompanyCell, DataTable, GroupByControl, KpiStrip, Money, PersonCell, SectionGrid, percent } from "../analytics-ui";
import CompanyAnalyticsChart, { visibleCompanies } from "../CompanyAnalyticsChart";
import type { DrillRequest } from "../RecordsDialog";
import type { DashboardView } from "../../lib/dashboard-url";
import { DashboardLinks } from "../../lib/dashboard-view";
import { REQUIREMENTS_HREF, leadHref, leadsHref, ownerHref, stagesHref } from "../../lib/dashboard-url";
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

export function LeadsSection({ data, links, groupBy, onGroupBy, onPerson, onCompany, onDrill }: Common & { data: LeadsSectionData }) {
  const { kpis } = data;
  return (
    <>
      <KpiStrip label="Leads headline figures" items={[
        { key: "leadsAdded", label: "Leads Added", value: kpis.leadsAdded, hint: "Credited to the creator" },
        { key: "totalLeads", label: "Total Leads", value: kpis.totalLeads, hint: "Current portfolio", href: links.leads ? leadsHref() : undefined },
        { key: "activeLeads", label: "Active Leads", value: kpis.activeLeads, href: links.leads ? leadsHref({ kpi: "active" }) : undefined },
        { key: "stageChanges", label: "Stage Changes", value: kpis.stageChanges, hint: "Credited to who changed it" },
        { key: "conversionRate", label: "Reached Level 5/6", value: percent(kpis.conversionRate), hint: "Lifetime share of leads" },
      ]} />
      <SectionGrid>
        <Card title="Leads Added" wide actions={<GroupByControl value={groupBy} onChange={onGroupBy} label="Group leads added" />}>
          <div className={styles.chartBox}><Chart type="column" data={data.leadsAddedOverTime.map((point) => ({ label: point.date, value: point.value }))} /></div>
        </Card>
        <Card title="Pipeline Snapshot" wide note="Where every lead stands today, by stage.">
          <StageDistributionChart data={data.pipelineSnapshot} />
        </Card>
        <Card title="Lead Progression" note="Leads per stage group; the marked group holds the most open leads.">
          <BarList label="Lead progression" empty="No leads match these filters." rows={data.progression.map((group) => ({ key: group.groupName, label: group.groupName, value: group.count, href: links.leads ? stagesHref(group.stages) : undefined }))} />
        </Card>
        <Card title="Lead Source" note="A lead naming several sources counts once for each.">
          <DataTable caption="Lead source" empty="No sources recorded." rowKey={(row) => row.source} rows={data.sources} columns={[
            { key: "source", label: "Source", render: (row) => (links.leads ? <Link className={styles.link} href={leadsHref({ source: row.source })}>{row.source}</Link> : row.source) },
            { key: "leads", label: "Leads", numeric: true, render: (row) => row.leads },
            { key: "active", label: "Active", numeric: true, render: (row) => row.active },
            { key: "advanced", label: "Level 3+", numeric: true, render: (row) => row.advanced },
            { key: "converted", label: "Level 5/6", numeric: true, render: (row) => row.converted },
          ]} />
        </Card>
        <Card title="Stage Change" wide note="Previous stage down, new stage across. Credited to the person who made the change. Select a number to list those changes.">
          <LifecycleGrid data={{ filters: { from: "", to: "" }, ...data.lifecycle }} hideZeros onCell={(previousStage, newStage) => onDrill({ kind: "stage-movement", title: `${previousStage} to ${newStage}`, previousStage, newStage })} />
        </Card>
        <Card title="Stage changes by person" wide>
          <PersonTransitionMatrix data={{ filters: { from: "", to: "" }, ...data.lifecycle }} onPerson={onPerson} />
        </Card>
        <Card title="People" wide note="Leads added are credited to the creator; the portfolio is the leads each person owns now.">
          <DataTable caption="Lead work by person" empty="No people in this view." rowKey={(row) => row.personId} rows={data.people} columns={[
            { key: "person", label: "Person", render: (row) => <PersonCell id={row.personId} name={row.personName} onPerson={onPerson} /> },
            { key: "newLeads", label: "Leads added", numeric: true, render: (row) => row.newLeads },
            { key: "stageChanges", label: "Stage changes", numeric: true, render: (row) => row.stageChanges },
            { key: "conversions", label: "Moved to Level 5/6", numeric: true, render: (row) => row.conversionsPerformed },
            { key: "portfolio", label: "Portfolio", numeric: true, render: (row) => (links.leads && !row.personId.startsWith("__") ? <Link className={styles.link} href={ownerHref(row.personId)}>{row.currentLeadPortfolio}</Link> : row.currentLeadPortfolio) },
          ]} />
        </Card>
        <Card title="Company breakdown" wide>
          <DataTable caption="Leads by company" empty="No companies in this view." rowKey={(row) => row.companyKey} rows={data.companies} columns={[
            { key: "company", label: "Company", render: (row) => <CompanyCell companyKey={row.companyKey} name={row.companyName} onCompany={onCompany} /> },
            { key: "leads", label: "Leads", numeric: true, render: (row) => row.leadCount },
            { key: "owners", label: "Owners", render: (row) => row.owners.join(", ") },
            { key: "score", label: "Avg score", numeric: true, render: (row) => row.averageLeadScore },
          ]} />
        </Card>
      </SectionGrid>
    </>
  );
}

export function ActivitySection({ data, groupBy, onGroupBy, onPerson, onDrill }: Common & { data: ActivitySectionData }) {
  const { kpis } = data;
  return (
    <>
      <KpiStrip label="Activity headline figures" items={[
        { key: "calls", label: "Calls", value: kpis.calls, hint: "Logged calls only" },
        { key: "connectedCalls", label: "Connected Calls", value: kpis.connectedCalls, hint: "Two-way conversations" },
        { key: "otherCalls", label: "Other Calls", value: kpis.otherCalls, hint: "Not answered, busy, callback…" },
        { key: "meetings", label: "Meetings", value: kpis.meetings, hint: "Logged as held, not scheduled" },
        { key: "engagements", label: "Engagements", value: kpis.engagements, hint: "Calls, emails, meetings, messages" },
        { key: "informationAdded", label: "Information Added", value: kpis.informationAdded, hint: "Empty fields filled in", onOpen: () => onDrill({ kind: "information-added", title: "Information added" }) },
        { key: "highScore", label: "High-score Engagements", value: kpis.highScoreEngagements, hint: "Leads scored 80+ with an engagement", onOpen: () => onDrill({ kind: "high-score", title: "High-score engagements" }) },
      ]} />
      <ActivityLeaders leaders={data.leaders} onPerson={onPerson} />
      <p className={styles.cardNote}>Actual completed work only. No daily target is configured, so no target comparison is shown. {kpis.stageChanges} stage changes in this period.</p>
      <SectionGrid>
        <Card title="Activity pattern" wide actions={<GroupByControl value={groupBy} onChange={onGroupBy} label="Group activity" />}>
          <RecentPatternChart data={data.pattern} />
        </Card>
        <Card title="Activity by person" wide note="Credited to the person who did the work.">
          <DataTable caption="Activity by person" empty="No activity in this period." rowKey={(row) => row.personId} rows={data.people} columns={[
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
        </Card>
      </SectionGrid>
    </>
  );
}

export function FollowupSection({ data, links, onPerson, onDrill }: Common & { data: FollowupSectionData }) {
  const { kpis } = data;
  return (
    <>
      <KpiStrip label="Follow-up headline figures" items={[
        { key: "pending", label: "Pending", value: kpis.pending, hint: "Not yet due", onOpen: () => onDrill({ kind: "followups-pending", title: "Pending follow-ups" }) },
        { key: "dueToday", label: "Due Today", value: kpis.dueToday },
        { key: "overdue", label: "Overdue", value: kpis.overdue, alert: kpis.overdue > 0, onOpen: () => onDrill({ kind: "followups-overdue", title: "Overdue follow-ups" }) },
        { key: "missed", label: "Missed", value: kpis.missed, hint: "More than a day late", alert: kpis.missed > 0, onOpen: () => onDrill({ kind: "followups-missed", title: "Missed follow-ups" }) },
        { key: "onTime", label: "Completed On Time", value: kpis.completedOnTime },
        { key: "late", label: "Completed Late", value: kpis.completedLate, hint: `${kpis.onTimeRate}% on time` },
      ]} />
      <SectionGrid>
        <Card title="Follow-up trend" wide note="By due date in the period. Scheduled follow-ups are never counted as calls or meetings.">
          <FollowupChart data={data.followups} />
        </Card>
        <Card title="Follow-up performance by person" wide note="Credited to the follow-up's creator; on-time and late to whoever completed it.">
          <DataTable caption="Follow-ups by person" empty="No follow-ups in this view." rowKey={(row) => row.personId} rows={data.people} columns={[
            { key: "person", label: "Person", render: (row) => <PersonCell id={row.personId} name={row.personName} onPerson={onPerson} /> },
            { key: "onTime", label: "On time", numeric: true, render: (row) => row.onTime },
            { key: "late", label: "Late", numeric: true, render: (row) => row.completedLate },
            { key: "pending", label: "Pending", numeric: true, render: (row) => row.pending },
            { key: "overdue", label: "Overdue", numeric: true, render: (row) => row.overdue },
            { key: "missed", label: "Missed", numeric: true, render: (row) => row.missed },
          ]} />
        </Card>
        <Card title="Overdue follow-ups" wide note={data.overdueTotal > data.overdueList.length ? `Oldest ${data.overdueList.length} of ${data.overdueTotal}.` : undefined}>
          <DataTable caption="Overdue follow-ups" empty="Nothing is overdue." rowKey={(row) => row.followupId} rows={data.overdueList} columns={[
            { key: "company", label: "Lead", render: (row) => (links.leads ? <Link className={styles.link} href={leadHref(row.leadId)}>{row.company}</Link> : row.company) },
            { key: "type", label: "Type", render: (row) => row.type },
            { key: "next", label: "Next action", render: (row) => row.nextAction || "—" },
            { key: "due", label: "Due", render: (row) => dayLabel(row.dueAt) },
            { key: "who", label: "Responsible", render: (row) => row.responsible },
            { key: "status", label: "Status", render: (row) => (row.status === "missed" ? "Missed" : "Overdue") },
          ]} />
        </Card>
      </SectionGrid>
    </>
  );
}

export function RequirementsClientsSection({ data, links, onPerson, onCompany, view, onView }: Common & { data: RequirementsClientsSectionData }) {
  const { kpis } = data;
  const metric = data.moneyIncluded || view.companyMetric === "leads" || view.companyMetric === "requirements" ? view.companyMetric : "leads";
  const companies = visibleCompanies(data.companies, metric, view.includeZero);
  const req = links.requirements ? REQUIREMENTS_HREF : undefined;
  return (
    <>
      <KpiStrip label="Requirements headline figures" items={[
        { key: "total", label: "Requirements", value: kpis.total, href: req },
        { key: "added", label: "Added in Period", value: kpis.addedInPeriod },
        { key: "pending", label: "Pending", value: kpis.pending, href: req },
        { key: "converted", label: "Converted to Deal", value: kpis.converted },
        { key: "fulfilled", label: "Fulfilled", value: kpis.fulfilled, href: links.requirements ? `${REQUIREMENTS_HREF}?view=fulfilled` : undefined },
        { key: "cancelled", label: "Cancelled", value: kpis.cancelled },
      ]} />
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
            { key: "company", label: "Lead", render: (row) => (links.leads ? <Link className={styles.link} href={leadHref(row.leadId)}>{row.company}</Link> : row.company) },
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
  const { kpis } = data;
  const trendVisible = data.trend.every((point) => point.value !== null);
  return (
    <>
      <KpiStrip label="Revenue headline figures" items={[
        { key: "pipeline", label: "Pipeline Value", value: <Money value={kpis.pipelineValue} />, hint: "Open Level 5 and Level 6 deals", href: links.deals ? "/sales-crm/deals" : undefined },
        { key: "won", label: "Won Revenue", value: <Money value={kpis.wonRevenue} />, hint: "Won deals by won date" },
        { key: "newBusiness", label: "New Business Pipeline", value: <Money value={kpis.newBusinessPipeline} /> },
        { key: "repeat", label: "Repeat Revenue", value: <Money value={kpis.repeatRevenue} /> },
      ]} />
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

const LEADER_LABELS: Array<[string, string]> = [
  ["calling", "Completed calls"],
  ["connectedCalls", "Connected calls"],
  ["meetings", "Completed meetings"],
  ["followups", "Follow-ups completed"],
  ["engagements", "Engagements"],
  ["stageMovement", "Stage changes"],
  ["information", "Information added"],
  ["leadGeneration", "Leads added"],
];

/**
 * Activity Leaders: the person with the most of each explicit, completed kind of work in the current filters and scope (ties: name
 * A-Z, then id, decided on the server). Scheduled calls or meetings never count, and a stage reaching Level 3 is not a meeting. Selecting
 * a leader applies them as the Person filter.
 */
export function ActivityLeaders({ leaders, onPerson }: { leaders: ActivitySectionData["leaders"]; onPerson?: (personId: string) => void }) {
  return (
    <section className={styles.leaders} aria-label="Activity leaders">
      {LEADER_LABELS.map(([key, label]) => {
        const leader = leaders[key];
        return (
          <article key={key} className={styles.leader}>
            <span className={styles.leaderLabel}>{label}</span>
            {leader && leader.value > 0 ? (
              <>
                <strong><PersonCell id={leader.personId} name={leader.personName} onPerson={onPerson} /></strong>
                <span className={styles.leaderValue}>{leader.value}</span>
              </>
            ) : (
              <span className={styles.kpiHint}>No activity in this view yet</span>
            )}
          </article>
        );
      })}
    </section>
  );
}
