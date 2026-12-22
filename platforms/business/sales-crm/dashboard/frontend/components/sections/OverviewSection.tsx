"use client";

import type { DashboardGroupBy, DashboardOverviewData } from "@apex/sales-crm-shared";
import ActionBoard, { type BoardFilters } from "../ActionBoard";
import LeadFunnel from "../LeadFunnel";
import { NewLeadsChart, StageTransitionsChart } from "../DashboardCharts";
import { Card, GroupByControl, KpiStrip } from "../analytics-ui";
import { DashboardLinks } from "../../lib/dashboard-view";
import { REQUIREMENTS_HREF, leadsHref } from "../../lib/dashboard-url";
import type { DrillRequest } from "../RecordsDialog";
import styles from "../../styles/sales-analytics.module.css";

/**
 * The main Dashboard section: the six headline KPIs (unchanged), then two fixed 50/50 rows for ONE person (the Person filter, else the
 * signed-in user): Today's Action Board | Lead Funnel, then New Leads over time | Stage Changes. On narrower screens they stack in that
 * order. Every number is calculated on the server.
 */
export default function OverviewSection({ data, links, groupBy, onGroupBy, canFilter, onDrill, boardFilters, userId, personName, canComplete }: {
  data: DashboardOverviewData;
  links: DashboardLinks;
  groupBy: DashboardGroupBy;
  onGroupBy: (value: DashboardGroupBy) => void;
  canFilter: boolean;
  onDrill: (request: DrillRequest) => void;
  boardFilters: BoardFilters;
  userId: string;
  personName: string;
  canComplete: boolean;
}) {
  const { kpis } = data;
  const leads = (params: Record<string, string> = {}) => (links.leads ? leadsHref(params) : undefined);
  const who = data.person.isSelf ? "You" : personName;
  const newLeadsWindow = data.newLeadsWindow ?? data.window;
  // Personal cards (owner 2026-12-11): each opens the Leads page with Lead Owner = this person plus the card's own filter.
  const drill = data.cardsDrill;
  const own = (params: Record<string, string> = {}) => leads(drill ? { owner: drill.ownerId, ...params } : params);
  return (
    <>
      <KpiStrip
        label="Dashboard headline figures"
        items={[
          { key: "totalLeads", label: "Total Leads", value: kpis.totalLeads, hint: drill ? "All time" : "Every lead in your view", href: own() },
          { key: "activeLeads", label: "Active Leads", value: kpis.activeLeads, hint: "Not closed, invalid or on hold", href: own({ kpi: "active" }) },
          { key: "newLeads", label: "New Leads", value: kpis.newLeads, hint: drill ? "Last 7 days" : canFilter ? "Selected period" : "All time",
            href: drill ? own({ createdFrom: drill.newLeadsFrom, createdTo: drill.newLeadsTo }) : undefined },
          { key: "requirements", label: "Requirements", value: kpis.requirements, hint: drill ? "Added by this person, all time" : "Requirements on these leads", href: links.requirements ? REQUIREMENTS_HREF : undefined },
          { key: "overdueFollowups", label: "Overdue Follow-ups", value: kpis.overdueFollowups, hint: kpis.overdueFollowups ? "Past due, needs action" : "Nothing overdue", ...(drill ? { href: own({ overdueFollowups: "1" }) } : { onOpen: () => onDrill({ kind: "followups-overdue", title: "Overdue follow-ups" }) }), alert: kpis.overdueFollowups > 0 },
          { key: "leadsWithNoTask", label: "Leads with No Task", value: kpis.leadsWithNoTask, hint: "No work after creation", href: drill ? own({ kpi: "noTask" }) : undefined, alert: kpis.leadsWithNoTask > 0 },
        ]}
      />
      <p className={styles.blocksFor} role="status">Details for <strong>{who}</strong>.</p>
      <div className={styles.overviewGrid} data-testid="overview-grid">
        <ActionBoard data={data.actionBoard} filters={boardFilters} userId={userId} canComplete={canComplete} canOpenRequirements={links.requirements} />
        <div className={styles.gridCell}><LeadFunnel data={data.funnel} canOpenLeads={links.leads} /></div>
        <Card title="New Leads over time" download={() => ({ title: `New Leads over time (${who})`, columns: ["Interval", "New leads"], rows: data.newLeadsOverTime.map((b) => [b.label, b.count]) })} note={`${newLeadsWindow.from} to ${newLeadsWindow.to} · leads ${data.person.isSelf ? "you" : who} created`} actions={<GroupByControl value={groupBy} onChange={onGroupBy} label="Group new leads" />}>
          <NewLeadsChart buckets={data.newLeadsOverTime} />
        </Card>
        <Card title="Stage Changes by Person" download={() => ({ title: `Stage Changes (${who})`, columns: ["Previous stage", "New stage", "Unique leads"], rows: data.stageTransitions.map((r) => [r.previousStage, r.newStage, r.leads]) })} note={`${who} · unique leads per stage change, ${data.window.from} to ${data.window.to}`}>
          <StageTransitionsChart rows={data.stageTransitions} onSelect={(row) => onDrill({ kind: "stage-transition", title: `${row.label} (${who})`, previousStage: row.previousStage, newStage: row.newStage })} />
        </Card>
      </div>
    </>
  );
}
