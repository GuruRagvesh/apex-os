/**
 * WP-10 source-level contract for the Leads frontend. These checks read the files, because what they
 * assert (no flag, no sample data, no browser-side authority, nothing from later packages) is about
 * what is absent from the markup and imports.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { join, resolve } from 'path';

const root = resolve(__dirname, '../../..');
const leadsFrontend = join(root, 'platforms/business/sales-crm/leads/frontend');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}
const sources = walk(leadsFrontend).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes('__tests__'));
const read = (path: string) => readFileSync(path, 'utf8');
const text = new Map(sources.map((f) => [f, read(f)]));

describe('WP-10 Leads frontend: what must be gone', () => {
  it('has the Leads files it is supposed to inspect', () => {
    expect(sources.length).toBeGreaterThan(20);
  });

  it('no Leads file reads the backend feature flag, and the flag helper no longer exists', () => {
    for (const [file, source] of text) {
      expect([file, /LEADS_BACKEND_ENABLED|isSalesLeadsBackendEnabled|leadsBackendEnabled|backendEnabled/.test(source)]).toEqual([file, false]);
    }
    expect(read(join(root, 'platforms/business/sales-crm/shared/frontend/api/api-connector.ts'))).not.toMatch(/isSalesLeadsBackendEnabled/);
    expect(read(join(root, 'platforms/business/sales-crm/shell/frontend/lib/crm-routes.ts'))).not.toMatch(/LEADS_BACKEND_ENABLED|leadsBackendEnabled/);
    expect(read(join(root, 'frontend/app/(workspaces)/sales-crm/layout.tsx'))).not.toMatch(/leadsBackendEnabled/);
  });

  it('no Leads file uses sample data', () => {
    for (const [file, source] of text) expect([file, /MOCK_LEADS|MOCK_USERS|MOCK_CLIENTS|database-data/.test(source)]).toEqual([file, false]);
  });

  it('no Leads file decides authority from the role: the server\'s lead.access and the entitlement decide', () => {
    for (const [file, source] of text) {
      expect([file, /canEditRecord|canDeleteRecord|canChangeLeadOwner|isContactFieldVisible/.test(source)]).toEqual([file, false]);
      expect([file, /Role\.(SUPERADMIN|ADMIN|MANAGER)/.test(source)]).toEqual([file, false]);
    }
  });

  it('no Leads file writes the browser audit store (the server audits)', () => {
    for (const [file, source] of text) expect([file, /\blogAction\s*\(|useAuditLogs/.test(source)]).toEqual([file, false]);
  });

  it('column preferences and companies are on the server, not in localStorage', () => {
    for (const [file, source] of text) {
      expect([file, /salescrm_lead_columns|salescrm_company_master/.test(source)]).toEqual([file, false]);
    }
    expect(existsSync(join(leadsFrontend, 'lib/company/company-repository.ts'))).toBe(false);
  });

  it('browser-kept activity-tab preferences are keyed by the signed-in person', () => {
    const tab = text.get(join(leadsFrontend, 'components/ActivityTab.tsx')) as string;
    const keys = tab.match(/localStorage\.(get|set)Item\(\s*[`"']salescrm_[a-z_]+[^,)]*/g) ?? [];
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) expect(key).toMatch(/user\?\.id/);
  });
});

describe('WP-10 Leads frontend: later work-package contracts', () => {
  const all = walk(join(root, 'platforms/business/sales-crm')).map((f) => f.replace(/\\/g, '/'));

  it('has the approved WP-19 message composer and template picker', () => {
    for (const name of ['MessageComposer.tsx', 'CommunicationTemplatePicker.tsx']) {
      expect([name, all.some((f) => f.endsWith(name))]).toEqual([name, true]);
    }
  });

  it('still has no location tracker (TQ-21)', () => {
    for (const name of ['user-location-store', 'AppLocationTracker']) {
      expect([name, all.some((f) => f.includes(name))]).toEqual([name, false]);
    }
  });

  it('requirement screens are active (WP-12): the Requirements and Sourcing route mounts the package, not the planned pane', () => {
    expect(all.some((f) => f.includes('sales-crm/requirements/frontend/screens/'))).toBe(true);
    const page = read(join(root, 'frontend/app/(workspaces)/sales-crm/requirements-sourcing/page.tsx'));
    expect(page).toContain('@apex/sales-crm-requirements');
    expect(page).not.toContain('PlannedPane');
    const detail = read(join(root, 'frontend/app/(workspaces)/sales-crm/requirements-sourcing/[id]/page.tsx'));
    expect(detail).toContain('RequirementDetailPage');
  });

  it('requirement capture is active (WP-12): the stage form captures a requirement only with a title, and the stage-details cleaner keeps those keys only then', () => {
    const stageForms = read(join(root, 'platforms/business/sales-crm/leads/shared/types/stage-forms.ts'));
    expect(stageForms).toContain('REQUIREMENT_CAPTURE_FIELD_KEYS');
    expect(stageForms).not.toContain('GATED_STAGE_FIELD_KEYS');
    const actions = text.get(join(leadsFrontend, 'api/lead-actions.ts')) as string;
    expect(actions).toContain('cleanStageDetails');
    expect(actions).toContain('hasTitle');
    expect(actions).not.toMatch(/requirementTitle\s*:/);
  });
});

describe('WP-10 shared client', () => {
  const client = read(join(root, 'platforms/business/sales-crm/shared/frontend/api/sales-crm-leads-api.ts'));
  it('walks pages with the paged envelope and has no unpaged list call', () => {
    expect(client).toContain('pageSize: LEAD_PAGE_SIZE');
    expect(client).not.toMatch(/api\.get\('\/sales-crm\/leads',\s*\{\s*params\s*\}\)/);
  });
  it('uses only routes that exist on the backend', () => {
    const controller = read(join(root, 'backend/src/modules/business/sales-crm/leads.controller.ts'));
    const owners = read(join(root, 'backend/src/modules/business/sales-crm/leads/lead-owners.controller.ts'));
    expect(owners).toContain("@Controller('sales-crm/lead-owners')");
    for (const route of ['stage-change', 'identity-check', 'call-logs', 'notes', 'columns', 'activities']) {
      expect([route, controller.includes(route)]).toEqual([route, true]);
    }
  });
});
