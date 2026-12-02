import { formatMoney } from "@apex/sales-crm-shared/lib/crm-format";

/** Which pages the person may open from the Dashboard; decided from their entitlement, never from role names. */
export interface DashboardLinks {
  leads: boolean;
  requirements: boolean;
  deals: boolean;
  trainers: boolean;
}

export function linksFor(actions: readonly string[]): DashboardLinks {
  return {
    leads: actions.includes("leads.view"),
    requirements: actions.some((action) => ["requirements.manage", "sourcing.work", "delivery.work"].includes(action)),
    deals: actions.includes("deals.work"),
    trainers: actions.includes("trainers.view"),
  };
}

/** A lead the person may open, as the Leads screen takes it (`?leadId=`). */
export function leadHref(leadId: string): string {
  return `/sales-crm/leads?leadId=${encodeURIComponent(leadId)}`;
}

/** Opens the Leads list with the exact stages represented by one dashboard funnel row. */
export function funnelHref(stages?: readonly string[] | null): string {
  const safeStages = Array.isArray(stages) ? stages.filter((stage) => typeof stage === "string" && stage.length > 0) : [];
  const params = new URLSearchParams();
  if (safeStages.length === 1) params.set("stage", safeStages[0]);
  else if (safeStages.length > 1) params.set("stages", safeStages.join(","));
  const query = params.toString();
  return query ? `/sales-crm/leads?${query}` : "/sales-crm/leads";
}

/** Hidden money reads "Hidden", never ₹0. */
export function moneyText(value: number | null | undefined): string {
  return value === null || value === undefined ? "Hidden" : formatMoney(value);
}
