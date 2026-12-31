// Sales CRM Shared — HTTP API surface.
//
// Published separately from the component's root barrel, and reached only as
// '@apex/sales-crm-shared/api'.
//
// WHY THIS IS NOT IN THE ROOT BARREL
// ----------------------------------
// salesCrmLeadsApi pulls in the authenticated client, and therefore axios.
// Most Sales CRM screens need only types, constants, permissions, mock data or
// styles from this component — re-exporting the API from the root barrel made
// all of them load axios and evaluate the authenticated-client module, adding
// ~23 kB of First Load JS to five routes that never call the Leads API.
//
// So the rule is: the root barrel stays free of HTTP infrastructure, and
// anything that needs the API asks for it explicitly through this subpath.
//
// The subpath is declared as an EXACT public entry in
// architecture-boundaries.json — '@apex/sales-crm-shared/api' resolves here and
// is public; any deeper path into this folder is private and rejected.

export { salesCrmLeadsApi, normalizeLeadPage, leadSummaryParams, LEAD_PAGE_SIZE } from './sales-crm-leads-api';
export type { SalesCrmLeadPage, SalesCrmLeadListOptions, SalesCrmLeadSummary, SalesCrmLeadSummaryFilters } from './sales-crm-leads-api';
export { salesCrmFollowupsApi } from './sales-crm-followups-api';
export type { SalesCrmFollowupCreateInput, SalesCrmFollowupUpdateInput } from './sales-crm-followups-api';
export { salesCrmClientsApi } from './sales-crm-clients-api';
export { salesCrmTrainersApi } from './sales-crm-trainers-api';
export { salesCrmRequirementsApi } from './sales-crm-requirements-api';
export { salesCrmDealsApi } from './sales-crm-deals-api';
export { salesCrmJourneyApi } from './sales-crm-journey-api';
export { salesCrmDashboardApi } from './sales-crm-dashboard-api';
export { salesCrmTeamDashboardApi } from './sales-crm-team-dashboard-api';
export type { TeamFilterParams, TeamPanelId, ResolvedRange, TeamFilterOptions, PersonRow as TeamPersonRow, KpiCard as TeamKpiCard, TeamDashboardResponse, TeamRecordsResponse, TeamRecordsMeasure, ReportDefinition as AnalyticsReportDefinition, ReportResponse as AnalyticsReportResponse, DirectoryItem as AnalyticsDirectoryItem, DirectoryPreferences as AnalyticsDirectoryPreferences, DirectoryResponse as AnalyticsDirectoryResponse, DirectoryPreferenceChange as AnalyticsDirectoryPreferenceChange } from './sales-crm-team-dashboard-api';
export { salesCrmLeadReportsApi, salesCrmReportSharesApi, salesCrmSharedReportApi } from './sales-crm-lead-reports-api';
export type * from './sales-crm-lead-reports-api';
export { salesCrmMasterDataApi } from './sales-crm-master-data-api';
export type { DatabaseLinkedResponse, DatabaseLinkedSummary, SalesCrmLinkedCollectionPath } from './sales-crm-master-data-api';
export type { SalesCrmMasterCollectionPath, SalesCrmMasterPage } from './sales-crm-master-data-api';
export { salesCrmImportExportApi } from './sales-crm-import-export-api';
export type { SalesCrmImportBatch, SalesCrmImportRowResult } from './sales-crm-import-export-api';
export { salesCrmSettingsApi, SALES_CRM_SETTINGS_ERRORS } from './sales-crm-settings-api';
export type {
  SalesCrmPersonRef,
  SalesCrmEditableConfig,
  SalesCrmReadOnlyConfig,
  SalesCrmConfiguration,
  SalesCrmVersionEntry,
  SalesCrmVersionPage,
  SalesCrmConfigurationVersion,
  SalesCrmCompanyProfileValues,
  SalesCrmCompanyProfile,
  SalesCrmCompanyProfileVersion,
  SalesCrmTemplateChannel,
  SalesCrmTemplateStatus,
  SalesCrmTemplateCatalog,
  SalesCrmTemplateSummary,
  SalesCrmTemplate,
  SalesCrmTemplatePage,
  SalesCrmTemplateInput,
  SalesCrmTemplateListOptions,
  SalesCrmTemplateRevision,
  SalesCrmTemplatePreview,
} from './sales-crm-settings-api';
export {
  salesCrmCommunicationsApi,
  newCommunicationIdempotencyKey,
  SALES_CRM_COMMUNICATION_ERRORS,
  SALES_CRM_COMMUNICATION_STATUS_LABEL,
} from './sales-crm-communications-api';
export type {
  SalesCrmCommunicationChannel,
  SalesCrmCommunicationMode,
  SalesCrmCommunicationModeReason,
  SalesCrmCommunicationStatus,
  SalesCrmDestinationClass,
  SalesCrmPlaceholderSensitivity,
  SalesCrmTeamsRecipient,
  SalesCrmCommunicationStatusView,
  SalesCrmCommunicationDestination,
  SalesCrmCommunicationContext,
  SalesCrmComposerTemplate,
  SalesCrmCommunicationMessage,
  SalesCrmCommunicationPreviewInput,
  SalesCrmCommunicationPreview,
  SalesCrmCommunicationFollowupInput,
  SalesCrmCommunicationDispatchInput,
  SalesCrmCommunicationRecord,
  SalesCrmCommunicationDispatchResult,
  SalesCrmCommunicationHistoryOptions,
  SalesCrmCommunicationHistoryPage,
  SalesCrmCommunicationErrorCode,
} from './sales-crm-communications-api';
export { salesCrmAuditApi, SALES_CRM_AUDIT_ERRORS, SALES_CRM_AUDIT_HIDDEN, SALES_CRM_AUDIT_REDACTED } from './sales-crm-audit-api';
export type {
  SalesCrmAuditSource,
  SalesCrmAuditActor,
  SalesCrmAuditSummary,
  SalesCrmAuditDetail,
  SalesCrmAuditPage,
  SalesCrmAuditFilters,
  SalesCrmAuditFilterOptions,
} from './sales-crm-audit-api';
export {
  salesCrmAccessApi,
  useSalesCrmAccess,
  showsSalesCrmWorkspace,
  describeNoAccess,
  functionLabel,
  SALES_CRM_FUNCTION_IDS,
  SALES_CRM_FUNCTION_LABELS,
  SALES_CRM_STATUS_LABEL,
  SALES_CRM_SOURCE_LABEL,
  SALES_CRM_WORKSPACE_CODES,
} from './sales-crm-access-api';
export type {
  SalesCrmEntitlementSummary,
  SalesCrmAccessConfigInput,
  SalesCrmAccessStatus,
  SalesCrmAccessSource,
  SalesCrmScopeLevel,
  SalesCrmFunctionId,
} from './sales-crm-access-api';

// WP-20 S5: realtime refresh. A socket envelope is a refresh hint: this turns it into a refetch of the screens on show.
export {
  createSalesCrmRealtime,
  SALES_CRM_TOPIC_RESOURCES,
  SALES_CRM_COALESCE_MS,
  SALES_CRM_DEDUPE_SIZE,
  SALES_CRM_RECOVERY_COOLDOWN_MS,
  SALES_CRM_DATABASE_CHANGED_EVENT,
  SALES_CRM_COMMUNICATIONS_CHANGED_EVENT,
} from './sales-crm-realtime';
export type { SalesCrmRealtime, SalesCrmRealtimeOptions, SalesCrmRealtimeEnvelope } from './sales-crm-realtime';
export { isSafeCrmTarget, SALES_CRM_SAFE_PATHS, SALES_CRM_HOME } from './sales-crm-realtime';
