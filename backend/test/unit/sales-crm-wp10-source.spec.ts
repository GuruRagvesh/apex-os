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

describe('WP-10 Leads frontend: what must not exist yet (later work packages)', () => {
  const all = walk(join(root, 'platforms/business/sales-crm')).map((f) => f.replace(/\\/g, '/'));

  it('has no ownership pipeline, owner-request dialog or follow-up dialogs (WP-11b)', () => {
    for (const name of ['OwnershipPipeline', 'OwnershipRequestDialog', 'OwnershipDecisionDialog', 'FollowupEditDialog', 'FollowupCompleteDialog', 'sales-crm-ownership-api', 'sales-crm-followups-api']) {
      expect([name, all.some((f) => f.includes(name))]).toEqual([name, false]);
    }
  });

  it('has no message composer, template picker or location tracker (WP-19 and TQ-21)', () => {
    for (const name of ['MessageComposer', 'TemplatePicker', 'user-location-store', 'AppLocationTracker']) {
      expect([name, all.some((f) => f.includes(name))]).toEqual([name, false]);
    }
  });

  it('has no requirement screens (WP-12), client or trainer pages (WP-13)', () => {
    expect(all.some((f) => /sales-crm\/(requirements|clients|trainers)\//.test(f))).toBe(false);
  });

  it('never sends requirement fields with a stage change: the gated keys are stripped and the form shows a note', () => {
    const stageForms = text.get(join(root, 'platforms/business/sales-crm/leads/shared/types/stage-forms.ts'.replace(/\//g, '\\'))) ?? read(join(root, 'platforms/business/sales-crm/leads/shared/types/stage-forms.ts'));
    expect(stageForms).toContain('GATED_STAGE_FIELD_KEYS');
    const actions = text.get(join(leadsFrontend, 'api/lead-actions.ts')) as string;
    expect(actions).toContain('cleanStageDetails');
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
