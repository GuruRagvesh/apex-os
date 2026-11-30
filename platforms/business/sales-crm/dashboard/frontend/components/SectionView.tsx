"use client";

import type { DashboardGroupBy, DashboardSectionDataMap, DashboardSectionId } from "@apex/sales-crm-shared";
import OverviewSection from "./sections/OverviewSection";
import { ActivitySection, DataHealthSection, FollowupSection, LeadsSection, RequirementsClientsSection, RevenueSection } from "./sections/ReportSections";
import type { DashboardLinks } from "../lib/dashboard-view";
import type { DashboardView } from "../lib/dashboard-url";
import type { DrillRequest } from "./RecordsDialog";
import type { BoardFilters } from "./ActionBoard";

/** Draws the one section the server returned. Presentation only: every value arrives calculated. */
export default function SectionView({ section, data, links, groupBy, onGroupBy, onPerson, onCompany, onDrill, view, onView, canFilter, overview }: {
  section: DashboardSectionId;
  data: DashboardSectionDataMap[DashboardSectionId];
  links: DashboardLinks;
  groupBy: DashboardGroupBy;
  onGroupBy: (value: DashboardGroupBy) => void;
  onPerson?: (personId: string) => void;
  onCompany?: (companyKey: string) => void;
  onDrill: (request: DrillRequest) => void;
  view: DashboardView;
  onView: (view: Partial<DashboardView>) => void;
  canFilter: boolean;
  /** What only the main Dashboard section needs: the Action Board's filters, who is signed in, the shown person's name, completion rights. */
  overview: { boardFilters: BoardFilters; userId: string; personName: string; canComplete: boolean };
}) {
  const common = { links, groupBy, onGroupBy, onPerson, onCompany, onDrill, view, onView };
  switch (section) {
    case "dashboard": return <OverviewSection data={data as DashboardSectionDataMap["dashboard"]} links={links} groupBy={groupBy} onGroupBy={onGroupBy} canFilter={canFilter} onDrill={onDrill} {...overview} />;
    case "leads": return <LeadsSection {...common} {...overview} data={data as DashboardSectionDataMap["leads"]} />;
    case "activity": return <ActivitySection {...common} data={data as DashboardSectionDataMap["activity"]} />;
    case "follow-up": return <FollowupSection {...common} data={data as DashboardSectionDataMap["follow-up"]} />;
    case "requirements-clients": return <RequirementsClientsSection {...common} data={data as DashboardSectionDataMap["requirements-clients"]} />;
    case "data-health": return <DataHealthSection {...common} data={data as DashboardSectionDataMap["data-health"]} />;
    case "revenue": return <RevenueSection {...common} data={data as DashboardSectionDataMap["revenue"]} />;
  }
}
