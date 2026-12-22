// Sales CRM — dashboard frontend surface.
//
// SalesCrmDashboard: /sales-crm and /sales-crm/dashboard (the team Dashboard for Team Leads and above, the personal Dashboard for
// everyone else). The Analytics and Reports pages (2026-12-07): AnalyticsCatalogue (/sales-crm/analytics), AnalyticsSectionPage
// (/sales-crm/analytics/<section>, the former Dashboard report sections, unchanged) and ReportPage (/sales-crm/analytics/reports/<slug>).

export { default as SalesCrmDashboard, AnalyticsSectionPage } from './components/SalesCrmDashboard';
export { default as AnalyticsCatalogue } from './components/AnalyticsCatalogue';
export { default as ReportPage } from './components/ReportPage';
export { default as SharedReportPage } from './components/lead-reports/SharedReportPage';
export { ANALYTICS_SECTION_PATHS, isAnalyticsSectionPath } from './lib/dashboard-url';
export { REPORT_CATALOGUE, isReportSlug } from './lib/report-catalogue';
