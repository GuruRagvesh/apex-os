"use client";

import { useQueries } from "@tanstack/react-query";
import {
  classifyCrmError,
  type DashboardSectionDataMap,
  type DashboardSectionParams,
} from "@apex/sales-crm-shared";
import { KpiStrip, Money, type KpiItem } from "../analytics-ui";
import { InHero } from "../HeroSlot";
import AchievementCards, { type AchievementsState } from "../AchievementCards";
import { sectionQueryOptions } from "../../lib/dashboard-queries";
import { OVERVIEW_SOURCES } from "../../lib/dashboard-url";
import styles from "../../styles/sales-analytics.module.css";

type Source = (typeof OVERVIEW_SOURCES)[number];
type Data<S extends Source> = DashboardSectionDataMap[S];

/**
 * The eight Overview cards, in order (2026-12-01). Each value is read from the detailed section that already calculates it, so the
 * Overview can never disagree with its tab:
 *   Total Leads        Leads & Follow-up → Leads `kpis.totalLeads`
 *   Total Calls        Activity `kpis.calls` (logged calls only)
 *   Total Meetings     Activity `kpis.meetings` (logged as held, never scheduled)
 *   Total Engagements  Activity `kpis.engagements`
 *   Total Requirements Requirements & Clients `kpis.total`
 *   Total Empanelled Trainers  Trainers `kpis.empanelledTrainers` (company-wide, as on the Trainers page)
 *   Won Revenue        Revenue `kpis.wonRevenue` (hidden money reads "Hidden")
 *   Total Overdue      Leads & Follow-up → Follow-up `kpis.overdue`
 */
const OVERVIEW_CARDS: Array<{ key: string; label: string; source: Source; hint?: string; value: (data: never) => KpiItem["value"] }> = [
  { key: "totalLeads", label: "Total Leads", source: "leads-followup", hint: "Every lead in your view", value: (data: Data<"leads-followup">) => data.leads.kpis.totalLeads },
  { key: "calls", label: "Total Calls", source: "activity", hint: "Logged calls only", value: (data: Data<"activity">) => data.kpis.calls },
  { key: "meetings", label: "Total Meetings", source: "activity", hint: "Logged as held, not scheduled", value: (data: Data<"activity">) => data.kpis.meetings },
  { key: "engagements", label: "Total Engagements", source: "activity", hint: "Calls, emails, meetings, messages", value: (data: Data<"activity">) => data.kpis.engagements },
  { key: "requirements", label: "Total Requirements", source: "requirements-clients", hint: "Requirements in your view", value: (data: Data<"requirements-clients">) => data.kpis.total },
  { key: "empanelledTrainers", label: "Total Empanelled Trainers", source: "trainers", hint: "Active, company-wide", value: (data: Data<"trainers">) => data.kpis.empanelledTrainers },
  { key: "wonRevenue", label: "Won Revenue", source: "revenue", hint: "Won deals by won date", value: (data: Data<"revenue">) => <Money value={data.kpis.wonRevenue} /> },
  { key: "overdue", label: "Total Overdue", source: "leads-followup", hint: "Overdue follow-ups", value: (data: Data<"leads-followup">) => data.followup.kpis.overdue },
] as Array<{ key: string; label: string; source: Source; hint?: string; value: (data: never) => KpiItem["value"] }>;

/**
 * Overview (Team Lead and above): the eight headline figures in one strip inside the hero. Plain figures only: no links, drilldowns,
 * Open buttons or charts (visuals come later). The values arrive through the detailed sections' own queries, one per section and
 * shared with the tabs' cache, with the same filters and server scope. A section the person may not open (Revenue, Trainers) is
 * never requested; its card says it is not part of their access instead of showing a number.
 */
export default function ReportOverview({ sources, userId, params }: {
  sources: Source[];
  userId: string;
  params: DashboardSectionParams;
}) {
  const results = useQueries({ queries: sources.map((source) => sectionQueryOptions(userId, source, params)) });
  const bySource = new Map(sources.map((source, index) => [source, results[index]] as const));
  const failed = sources.filter((source) => {
    const result = bySource.get(source);
    return result?.isError && classifyCrmError(result.error).kind !== "cancelled";
  });

  const items: KpiItem[] = OVERVIEW_CARDS.map((card) => {
    if (!sources.includes(card.source)) return { key: card.key, label: card.label, value: "—", hint: "Not part of your access" };
    const result = bySource.get(card.source);
    const data = result?.data && result.data.section === card.source ? result.data.data : null;
    if (failed.includes(card.source)) return { key: card.key, label: card.label, value: "—", hint: "Could not be loaded" };
    if (!data) return { key: card.key, label: card.label, value: "…", hint: "Loading" };
    return { key: card.key, label: card.label, value: (card.value as (value: unknown) => KpiItem["value"])(data), hint: card.hint };
  });

  // The eight achievement cards ride on the Activity payload (`achievements`): no extra request, same filters and scope.
  const activity = bySource.get("activity");
  const activityData = activity?.data && activity.data.section === "activity" ? (activity.data.data as Data<"activity">) : null;
  const achievementsState: AchievementsState = !sources.includes("activity")
    ? { kind: "no-access" }
    : failed.includes("activity")
      ? { kind: "failed" }
      : activityData
        ? { kind: "ready", data: activityData.achievements }
        : { kind: "loading" };

  return (
    <InHero>
      <div className={styles.overviewKpis} data-testid="overview-summary">
        <KpiStrip label="Overview headline figures" layout="eight" items={items} />
        <AchievementCards state={achievementsState} />
        {failed.length > 0 && (
          <p className={styles.summaryState} role="alert">
            Some figures could not be loaded.
            <button type="button" className={styles.summaryRetry} onClick={() => failed.forEach((source) => void bySource.get(source)?.refetch())}>Retry</button>
          </p>
        )}
      </div>
    </InHero>
  );
}
