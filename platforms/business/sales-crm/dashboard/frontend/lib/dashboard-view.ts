import { formatMoney } from "@apex/sales-crm-shared/lib/crm-format";

/** Which pages the person may open from the Dashboard; decided from their entitlement, never from role names. */
export interface DashboardLinks {
  leads: boolean;
  requirements: boolean;
  deals: boolean;
}

export function linksFor(actions: readonly string[]): DashboardLinks {
  return {
    leads: actions.includes("leads.view"),
    requirements: actions.some((action) => ["requirements.manage", "sourcing.work", "delivery.work"].includes(action)),
    deals: actions.includes("deals.work"),
  };
}

/** A lead the person may open, as the Leads screen takes it (`?leadId=`). */
export function leadHref(leadId: string): string {
  return `/sales-crm/leads?leadId=${encodeURIComponent(leadId)}`;
}

/** Hidden money reads "Hidden", never ₹0. */
export function moneyText(value: number | null | undefined): string {
  return value === null || value === undefined ? "Hidden" : formatMoney(value);
}
