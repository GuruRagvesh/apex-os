/**
 * WP-21A slice 1: source-level contract for the 18 supplied existing-CRM screenshots.
 *
 * This suite deliberately records both preserved surfaces and named gaps. Later slices replace a gap assertion with the
 * completed behaviour assertion. It never reads the dirty standalone checkout or an external screenshot path, so CI is
 * deterministic and the source CRM stays read-only.
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';

const root = resolve(__dirname, '../../..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

const PATH = {
  contract: 'docs/sales-crm-migration/phase-2/WP-21A-EXISTING-USER-PARITY-CONTRACT.md',
  routes: 'platforms/business/sales-crm/shell/frontend/lib/crm-routes.ts',
  sidebar: 'platforms/business/sales-crm/shell/frontend/components/Sidebar.tsx',
  topbar: 'platforms/business/sales-crm/shell/frontend/components/Topbar.tsx',
  // Since the unified Sales Analytics Dashboard (2026-11-25) the header lives in SalesCrmDashboard and the KPIs in the sections.
  dashboardHeader: 'platforms/business/sales-crm/dashboard/frontend/components/SalesCrmDashboard.tsx',
  dashboardKpis: 'platforms/business/sales-crm/dashboard/frontend/components/sections/OverviewSection.tsx',
  dashboardReports: 'platforms/business/sales-crm/dashboard/frontend/components/sections/ReportSections.tsx',
  dashboardFunnel: 'platforms/business/sales-crm/dashboard/frontend/components/LeadFunnel.tsx',
  dashboardActions: 'platforms/business/sales-crm/dashboard/frontend/components/ActionBoard.tsx',
  leads: 'platforms/business/sales-crm/leads/frontend/screens/SalesCrmLeads.tsx',
  leadStats: 'platforms/business/sales-crm/leads/frontend/components/LeadStats.tsx',
  requirements: 'platforms/business/sales-crm/requirements/frontend/screens/SourcingQueue.tsx',
  requirementDialogs: 'platforms/business/sales-crm/requirements/frontend/components/RequirementDialogs.tsx',
  clients: 'platforms/business/sales-crm/clients/frontend/screens/ClientList.tsx',
  trainers: 'platforms/business/sales-crm/trainers/frontend/screens/TrainerList.tsx',
  // The interactive Analytics page became the unified Dashboard's report sections (2026-11-25).
  analytics: 'platforms/business/sales-crm/dashboard/frontend/components/sections/ReportSections.tsx',
  analyticsOverview: 'platforms/business/sales-crm/analytics/frontend/components/OverviewParts.tsx',
  analyticsManagers: 'platforms/business/sales-crm/analytics/frontend/components/ManagerParts.tsx',
  analyticsLifecycle: 'platforms/business/sales-crm/analytics/frontend/components/LifecycleParts.tsx',
  settings: 'platforms/business/sales-crm/settings/frontend/components/SalesCrmSettings.tsx',
  company: 'platforms/business/sales-crm/settings/frontend/components/company/CompanyProfileTab.tsx',
  audit: 'platforms/business/sales-crm/settings/frontend/components/audit/AuditTab.tsx',
  integrations: 'platforms/business/sales-crm/settings/frontend/components/Integrations.tsx',
  templates: 'platforms/business/sales-crm/settings/frontend/components/templates/TemplatesTab.tsx',
  templateContinuity: 'backend/src/modules/business/sales-crm/templates/template-continuity.ts',
  apexSettings: 'frontend/components/settings/SettingsCenter.tsx',
  users: 'platforms/core/users/administration/frontend/screens/UsersScreen.tsx',
  deals: 'platforms/business/sales-crm/deals/frontend/screens/DealsPage.tsx',
  composer: 'platforms/business/sales-crm/leads/frontend/components/MessageComposer.tsx',
  leadInfo: 'platforms/business/sales-crm/leads/frontend/components/LeadInfoPanel.tsx',
} as const;

const source = Object.fromEntries(Object.entries(PATH).map(([key, path]) => [key, read(path)])) as Record<keyof typeof PATH, string>;

const SCREENSHOTS = [
  [1, 'Dashboard: Personal/Team, KPI cards, funnel, action board'],
  [2, 'Leads: ownership approvals, KPIs, filters, columns, LinkedIn lead'],
  [3, 'Requirement Sourcing KPI strip and inline decision table'],
  [4, 'Pipeline parent with Clients child and client directory'],
  [5, 'Trainer directory, KPIs, list/grid, domain filtering'],
  [6, 'Analytics overview'], [7, 'Manager analysis numbers'], [8, 'Manager analysis graphs'], [9, 'Lead lifecycle heatmap'],
  [10, 'Settings Profile / My Profile'], [11, 'Company Profile'], [12, 'My Password'], [13, 'User Management list'], [14, 'Add User'],
  [15, 'Role Permissions matrix'], [16, 'Activity Logs'], [17, 'Integrations'], [18, 'Communication Templates'],
] as const;

describe('WP-21A evidence is complete and explicit', () => {
  it('maps every supplied screenshot exactly once', () => {
    expect(SCREENSHOTS.map(([id]) => id)).toEqual(Array.from({ length: 18 }, (_, index) => index + 1));
    for (const [id, name] of SCREENSHOTS) {
      expect(source.contract).toContain(`| ${id} | ${name}`);
    }
  });

  it('names every open parity gap and keeps delivery outside the UI claim', () => {
    for (let gap = 1; gap <= 8; gap += 1) expect(source.contract).toContain(`**G${gap} —`);
    expect(source.contract).toContain('WP-22 apply/reconciliation/files/rollback');
    expect(source.contract).toContain('WP-23 contract');
    expect(source.contract).toContain('WP-24 staging acceptance');
  });
});
describe('WP-21A preserved operational surfaces', () => {
  it('keeps the familiar Dashboard controls and content', () => {
    for (const marker of ['Sales Analytics', 'Data as of', 'Export', 'Import', 'Quick Add', 'SectionTabs']) expect(source.dashboardHeader).toContain(marker);
    for (const marker of ['Total Leads', 'Active Leads', 'New Leads', 'Requirements', 'Overdue Follow-ups', 'Leads with No Task']) expect(source.dashboardKpis).toContain(marker);
    // 2026-12-01: the approved Activity structure replaced Connected Calls with Completed Calls (canonical activity model).
    for (const marker of ['Pipeline Value', 'Won Revenue', 'Completed Calls', 'Meetings']) expect(source.dashboardReports).toContain(marker);
    expect(source.dashboardFunnel).toContain('Lead funnel');
    expect(source.dashboardActions).toContain("Today&apos;s Action Board");
  });

  it('keeps Leads figures, filters, LinkedIn creation and columns without the retired approval pipeline', () => {
    for (const marker of ['Total Leads', 'Active Leads', 'Overdue Follow-ups', 'Qualified Leads']) expect(source.leadStats).toContain(marker);
    for (const marker of ['Add LinkedIn Lead', 'Add Lead']) expect(source.topbar).toContain(marker);
    for (const marker of ['Columns', '<LeadFilters', '<LeadList']) expect(source.leads).toContain(marker);
    expect(source.leads).not.toContain('OwnershipPipeline');
    expect(source.topbar).toContain("entitlement.actions.includes('leads.create')");
  });

  it('keeps Clients and Trainers directories with the familiar figures and views', () => {
    for (const marker of ['Total clients', 'Repeat clients', 'Total requirements', 'Empanelled', 'Client directory', 'Add client', 'List view', 'Grid view']) expect(source.clients).toContain(marker);
    for (const marker of ['Empanelled trainers', 'Ready / available', 'Assigned / on role', 'Average rating', 'Trainer directory', 'Add trainer', 'List view', 'Grid view']) expect(source.trainers).toContain(marker);
  });

  it('keeps the Analytics content inside the Dashboard sections, with its familiar sub-surfaces', () => {
    for (const marker of ['Pipeline Snapshot', 'Stage Change', 'Activity by person', 'Follow-up trend', 'Requirements by client', 'Missing fields', 'Revenue trend']) expect(source.analytics).toContain(marker);
    // 2026-12-02: the approved Activity cards replaced Activity Type over Time (StackedColumns) with the participation donut and lollipop.
    for (const marker of ['StageDistributionChart', 'LifecycleGrid', 'ParticipationDonut', 'LollipopChart', 'FollowupChart']) expect(source.analytics).toContain(marker);
    expect(source.analyticsOverview).toContain('Company-based analysis');
    for (const marker of ['Follow-up performance', 'Employee performance details']) expect(source.analyticsManagers).toContain(marker);
    for (const marker of ['Stage movement numerical heatmap', 'Hide zero values']) expect(source.analyticsLifecycle).toContain(marker);
  });

  it('keeps the sourcing operations with the restored familiar summary and default table', () => {
    for (const marker of ['Sourcing summary', 'Sourcing queue', 'Unsourced Requirements', 'Profiles Under Review', 'Approved Profiles', 'Delayed Requirements', 'trainerCounts']) expect(source.requirements).toContain(marker);
    expect(source.requirements).toContain('useState<"table" | "cards">("table")');
    expect(source.requirements).toContain('<th>Trainer selection</th><th>PO</th><th>Status</th><th>Decision</th>');
    for (const marker of ['Select trainers', 'Approve trainer', 'Reject trainer']) expect(source.requirementDialogs).toContain(marker);
  });
});

describe('WP-21A secure adaptations and additions', () => {
  it('keeps identity, password and user administration with Apex instead of remounting legacy stores', () => {
    // Owner 2026-12-17: the four tabs Apex OS already covers, and Integrations, are gone from CRM Settings.
    for (const label of ['Profile', 'User Management', 'Role Permissions', 'Activity Logs', 'Integrations']) expect(source.settings).not.toContain(`label: "${label}"`);
    for (const marker of ['Import Data', 'Advanced Configuration', 'Communication Templates']) expect(source.settings).toContain(marker);
    expect(source.settings).toContain('Search settings');
    expect(source.settings).not.toMatch(/<UserManagement|<RolePermissions|<ProfileSettings/);
    expect(source.apexSettings).toContain('Change password');
    expect(source.users).toContain('createMutation');
  });

  it('keeps CRM company profile, scoped audit and server templates', () => {
    expect(source.company).toContain('Company profile');
    expect(source.audit).toContain('Activity log');
    for (const marker of ['Communication templates', 'New template', 'Edit', 'Deactivate', 'History']) expect(source.templates).toContain(marker);
    expect(source.templates).not.toMatch(/deleteTemplate|Delete template|\.delete\(/);
  });

  it('keeps integrations honest and outbound delivery unavailable', () => {
    expect(source.integrations).toContain('Messages are logged in CRM and are not sent');
    expect(source.integrations).toContain('Live delivery');
    expect(source.integrations).toContain('Not available in this build');
    expect(source.integrations).not.toMatch(/process\.env|Connect Outlook|webhook|provider secret/i);
  });

  it('protects additional Apex work from parity regressions', () => {
    expect(source.deals).toContain('Deals');
    expect(source.composer).toContain('CommunicationTemplatePicker');
    expect(source.leadInfo).toContain('CommunicationHistory');
  });
});

describe('WP-21A slice completion matches the current implementation', () => {
  it('keeps the direct Pipeline compatibility redirect while restoring the familiar scoped navigation group', () => {
    expect(source.routes).toContain("PIPELINE_TARGET = '/sales-crm/requirements-sourcing?view=fulfilled'");
    expect(source.routes).toContain('Kept out of CRM_ROUTES so the sidebar never links to it');
    expect(source.sidebar).toContain('sales-crm-pipeline-children');
    expect(source.sidebar).toContain("item.href === '/sales-crm/clients'");
    expect(source.sidebar).toContain('aria-expanded={pipelineOpen}');
  });

  it('wires every visible shell search to a real filter and hides unsupported controls', () => {
    expect(source.topbar).toContain('shellSearchTarget(pathname)');
    expect(source.topbar).toContain('dispatchSalesCrmShellSearch(searchTarget, query)');
    expect(source.topbar).not.toContain('search not wired yet');
    for (const screen of [source.clients, source.trainers, source.requirements]) {
      expect(screen).toContain('useSalesCrmShellSearch');
    }
  });

  it('uses an accurate live-workspace footer and records G1 and G4 as complete', () => {
    expect(source.sidebar).toContain('All workspace pages live on Apex OS');
    expect(source.sidebar).not.toContain('other pages pending migration');
    expect(source.contract).toMatch(/G1 — Pipeline navigation \(Slice 2\)/);
    expect(source.contract).toMatch(/G4 — Search honesty \(Slice 2\)/);
  });

  it('records the scoped sourcing summary and familiar table as complete', () => {
    expect(source.contract).toMatch(/G2 — Requirement Sourcing \(Slice 4\)/);
    expect(source.contract).toContain('Delayed is derived from no progress for three days');
    expect(source.contract).not.toMatch(/Open parity gaps[\s\S]*G2 — Requirement Sourcing:/);
  });

  it('records searchable familiar Settings labels over canonical Apex owners as complete', () => {
    expect(source.contract).toMatch(/G5 — Settings familiarity \(Slice 5\)/);
    expect(source.contract).toContain('No legacy browser-only identity, role, password or settings store is mounted');
    expect(source.contract).not.toMatch(/Open parity gaps[\s\S]*G5 — Settings familiarity:/);
  });

  it('records deterministic template and honest integration continuity as complete', () => {
    expect(source.contract).toMatch(/G6 — Template continuity \(Slice 6\)/);
    expect(source.contract).toMatch(/G7 — Integration continuity \(Slice 6\)/);
    for (const name of ['Lead Handoff', 'Payment Escalation', 'Follow-up Reminder', 'Proposal Submission', 'Quick Follow-up', 'Payment Reminder']) {
      expect(source.templateContinuity).toContain(name);
    }
    for (const heading of ['Outlook Email Integration', 'WhatsApp Business', 'Teams Internal Messaging']) {
      expect(source.integrations).toContain(heading);
    }
    expect(source.contract).not.toMatch(/Open parity gaps[\s\S]*G[67] —/);
  });
});
