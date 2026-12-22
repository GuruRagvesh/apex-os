"use client";

import { createContext, useContext } from "react";
import { salesCrmLeadReportsApi } from "@apex/sales-crm-shared/api";

/**
 * Where a lead report reads its data (22 Dec 2026). Signed in: the Sales CRM report API. On a shared link's page: the public API
 * with the link's token, `shared` true, which hides everything but reading (no links into the CRM, no merge, delete or export).
 */
export interface LeadReportSource {
  shared: boolean;
  options: typeof salesCrmLeadReportsApi.options;
  build: typeof salesCrmLeadReportsApi.build;
  records: typeof salesCrmLeadReportsApi.records;
}

export const SIGNED_IN_SOURCE: LeadReportSource = {
  shared: false,
  // Read at call time, so importing this file never needs the API object yet.
  options: (...a) => salesCrmLeadReportsApi.options(...a),
  build: (...a) => salesCrmLeadReportsApi.build(...a),
  records: (...a) => salesCrmLeadReportsApi.records(...a),
};

const LeadReportSourceContext = createContext<LeadReportSource>(SIGNED_IN_SOURCE);
export const LeadReportSourceProvider = LeadReportSourceContext.Provider;
export const useLeadReportSource = () => useContext(LeadReportSourceContext);
