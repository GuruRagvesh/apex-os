import type { DashboardExportPayload } from "@apex/sales-crm-shared";
import type { ReportArtifact } from "@apex/sales-crm-shared/lib/report-output";

const SCOPE_LABEL: Record<string, string> = { OWN: "Your own records", TEAM: "Your team", DEPARTMENT: "Your department(s)", COMPANY: "Whole company" };

/**
 * The server's export payload as a report the shared Excel / PDF writer draws. The tables, filters, scope and snapshot time come from
 * the server unchanged (it already removed internal ids and wrote hidden money as "Hidden"); nothing is recalculated here.
 */
export function exportArtifact(payload: DashboardExportPayload, sectionLabel: string): ReportArtifact {
  const filters: Record<string, unknown> = {
    Period: payload.range.basis === "lifetime" ? "All time" : `${payload.range.from} to ${payload.range.to}`,
  };
  for (const [key, value] of Object.entries(payload.filters)) if (value) filters[key[0].toUpperCase() + key.slice(1)] = value;
  return {
    title: `Sales Analytics: ${sectionLabel}`,
    subtitle: `Data as of ${new Date(payload.snapshotAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}`,
    generatedAt: payload.snapshotAt,
    context: { Scope: SCOPE_LABEL[payload.scopeLevel] ?? payload.scopeLevel, Section: sectionLabel },
    filters,
    metadataFirst: true,
    sections: payload.tables.map((table) => ({ title: table.title, rows: table.rows, emptyMessage: "Nothing to show for these filters." })),
  };
}
