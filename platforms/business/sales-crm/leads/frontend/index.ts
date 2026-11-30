// Sales CRM Leads — frontend surface.
//
// The screen is the only view intended for outside consumption; the individual
// components below it are internal to this component and are deliberately not
// re-exported. The calculation and adapter helpers are published because the
// screen's contract with the backend is expressed through them.

export { default as SalesCrmLeads } from './screens/SalesCrmLeads';
export { default as FollowupCompleteDialog } from './components/FollowupCompleteDialog';

export { getLeadsStats, filterAndSearchLeads, filterLeadsByDropdowns, matchesLeadKpiFilter, DEFAULT_LEAD_SORT } from './api/lead-calculations';
export type { LeadsStatsData, LeadFilterState, LeadSortState, LeadKpiFilter } from './api/lead-calculations';

export {
  mapBackendLead,
  mapBackendActivity,
  mapBackendFollowUp,
  mapBackendRequirement,
  mapBackendDeal,
  buildCreatePayload,
  buildUpdatePayload,
} from './api/lead-adapter';

export { istInstant, cleanStageDetails, buildStageChangeBody, buildActivityBody, buildCallLogBody } from './api/lead-actions';
export type { StageChangeBody, CallLogInput } from './api/lead-actions';
export { syncLeadAfterMutation } from './api/lead-cache';
