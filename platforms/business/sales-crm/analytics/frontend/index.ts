// Sales CRM — analytics frontend surface.
//
// Since the unified Sales Analytics Dashboard (2026-11-25) the analytics experience lives at /sales-crm/dashboard; this package
// publishes the reusable report charts that page composes. Nothing here fetches data: each part renders server-calculated values.

export { StageDistributionChart } from './components/OverviewParts';
export { FollowupChart, RecentPatternChart } from './components/ManagerParts';
export { LifecycleGrid, PersonTransitionMatrix } from './components/LifecycleParts';
export { Legend, CardState } from './components/AnalyticsCommon';
