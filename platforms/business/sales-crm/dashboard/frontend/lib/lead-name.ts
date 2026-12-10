/**
 * The name the CRM shows for a lead everywhere in Dashboards, Analytics and Reports (owner 2026-12-09): the lead's POC (contact person),
 * not the company. A lead without a recorded POC reads "POC not recorded"; the company stays visible in its own column or line.
 */
export const POC_MISSING = "POC not recorded";

export function leadName(poc: string | null | undefined): string {
  const trimmed = (poc ?? "").trim().replace(/\s+/g, " ");
  return trimmed || POC_MISSING;
}
