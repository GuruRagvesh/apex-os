// Sales CRM — company lookup for the lead form, on the WP-08 company endpoints.
//
// Replaces the browser-only company store (and the sample companies it was
// seeded from). Companies are the CRM's client master records: the lead form
// searches them and may add a new one, and the lead is then saved with that
// client's id (the server requires an active client).

import { salesCrmMasterDataApi } from "@apex/sales-crm-shared/api";

export interface CompanyChoice {
  /** The client master id, or null when the name only appears in older leads and still has to be added as a client. */
  id: string | null;
  displayName: string;
  domain?: string;
}

export async function searchCompanyChoices(query: string, limit = 10): Promise<CompanyChoice[]> {
  const term = query.trim();
  if (term.length < 2) return [];
  const response = await salesCrmMasterDataApi.searchCompanies(term, limit);
  return (response?.items ?? []).map((item) => ({
    id: typeof item.id === "string" && item.id ? item.id : null,
    displayName: String(item.company_name ?? ""),
    domain: typeof item.website === "string" && item.website ? item.website : undefined,
  })).filter((choice) => choice.displayName);
}

/** Makes sure the company exists as a client master record and returns its id (creates it when needed). */
export async function resolveCompanyId(choice: Pick<CompanyChoice, "id" | "displayName" | "domain">): Promise<string> {
  if (choice.id) return choice.id;
  const row = await salesCrmMasterDataApi.cacheCompany(choice.displayName, choice.domain);
  const id = (row as { id?: unknown })?.id;
  if (typeof id !== "string" || !id) throw new Error("The company could not be added.");
  return id;
}
