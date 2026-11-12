/**
 * WP-11b source-level contract for the follow-up and ownership UI. Like the WP-10 source spec it reads the files:
 * what it asserts (no role-name authority, nothing from later packages, only committed routes) is about what is
 * absent from the markup and imports.
 */
import { existsSync, readFileSync } from 'fs';
import { join, relative, resolve, sep } from 'path';

const root = resolve(__dirname, '../../..');
const sales = join(root, 'platforms/business/sales-crm');
const components = join(sales, 'leads/frontend/components');
const read = (path: string) => readFileSync(path, 'utf8');

const FILES = [
  join(components, 'OwnershipPipeline.tsx'),
  join(components, 'OwnershipRequestDialog.tsx'),
  join(components, 'OwnershipDecisionDialog.tsx'),
  join(components, 'FollowupEditDialog.tsx'),
  join(components, 'FollowupCompleteDialog.tsx'),
  join(components, 'FollowupTab.tsx'),
  join(sales, 'shared/frontend/components/CrmDialog.tsx'),
  join(sales, 'leads/frontend/api/ownership-logic.ts'),
  join(sales, 'shared/frontend/api/sales-crm-ownership-api.ts'),
  join(sales, 'shared/frontend/api/sales-crm-followups-api.ts'),
];
const text = new Map(FILES.map((f) => [f, existsSync(f) ? read(f) : '']));

describe('WP-11b frontend: the expected files exist', () => {
  it.each(FILES.map((f) => relative(root, f).split(sep).join('/')))('%s', (name) => {
    expect(existsSync(join(root, name))).toBe(true);
  });
});

describe('WP-11b frontend: authority comes from server data, never from a role name', () => {
  it('no new file reads a role, a role enum value or a role string', () => {
    for (const [file, source] of text) {
      expect([file, /\bRole\.[A-Z_]+/.test(source)]).toEqual([file, false]);
      expect([file, /\.role\b/.test(source)]).toEqual([file, false]);
      expect([file, /['"`](SUPER_ADMIN|ADMIN|MANAGER|TEAM_LEAD|EMPLOYEE|INTERN)['"`]/.test(source)]).toEqual([file, false]);
      expect([file, /canEditRecord|canDeleteRecord|canChangeLeadOwner|isContactFieldVisible|isSuperAdmin/.test(source)]).toEqual([file, false]);
    }
  });

  it('the controls are gated on entitlement actions and the server-provided access and request data', () => {
    const pipeline = text.get(join(sales, 'leads/frontend/api/ownership-logic.ts')) as string;
    expect(pipeline).toContain('leads.owner.approve');
    expect(pipeline).toContain('requestedById');
    expect(pipeline).toContain('toOwnerId');
    const tab = text.get(join(components, 'FollowupTab.tsx')) as string;
    expect(tab).toContain('followups.manage');
    expect(tab).toContain('leads.sensitive.edit');
    expect(tab).toContain('lead.access?.canEdit');
  });
});

describe('WP-11b frontend: only committed routes, and nothing that belongs to a later package', () => {
  const followups = text.get(join(sales, 'shared/frontend/api/sales-crm-followups-api.ts')) as string;
  const ownership = text.get(join(sales, 'shared/frontend/api/sales-crm-ownership-api.ts')) as string;
  const controllers = read(join(root, 'backend/src/modules/business/sales-crm/followups/followups.controller.ts')) + read(join(root, 'backend/src/modules/business/sales-crm/ownership/ownership-transfer.controller.ts'));

  it('every route the clients call is a route the backend serves', () => {
    for (const route of ['leads/:id/followups', 'leads/:id/followups/:followupId', 'leads/:id/followups/:followupId/complete', 'followups/:id', 'leads/:id/ownership-requests', 'ownership-requests', 'ownership-requests/:id/approve', 'ownership-requests/:id/reject']) {
      expect([route, controllers.includes(`'${route}'`)]).toEqual([route, true]);
    }
    for (const call of ['/followups`', '/followups/${followupId}`', '/complete`', '/sales-crm/followups/${followupId}`']) expect(followups).toContain(call);
    for (const call of ['/ownership-requests`', "'/sales-crm/ownership-requests'", '/approve`', '/reject`']) expect(ownership).toContain(call);
  });

  it('no cancel for follow-ups or ownership requests, no client follow-ups, no second direct owner route', () => {
    for (const [file, source] of text) {
      expect([file, /[/]cancel|cancelOwnership|cancelFollowup|cancelRequest|CANCELLED|['"]Cancelled['"]/.test(source)]).toEqual([file, false]);
      expect([file, /\/clients\/[^`'"]*followups/.test(source)]).toEqual([file, false]);
      expect([file, /\/leads\/\$\{[a-zA-Z]+\}\/owner`/.test(source)]).toEqual([file, false]);
    }
  });

  it('no notification, realtime or Review Queue wiring, and no browser storage, mock data or browser audit', () => {
    for (const [file, source] of text) {
      expect([file, /reviewQueue|review-queue|socket|useNotifications|notification/i.test(source)]).toEqual([file, false]);
      expect([file, /localStorage|sessionStorage|MOCK_|logAction|useAuditLogs/.test(source)]).toEqual([file, false]);
      expect([file, /window\.(prompt|confirm|alert)\(/.test(source)]).toEqual([file, false]);
    }
  });
});

describe('WP-11b frontend: the existing screen is extended, not duplicated', () => {
  it('there is still exactly one Leads route and the pipeline is mounted in the existing screen', () => {
    const screen = read(join(sales, 'leads/frontend/screens/SalesCrmLeads.tsx'));
    expect(screen).toContain('OwnershipPipeline');
    expect(existsSync(join(root, 'frontend/app/(workspaces)/sales-crm/leads/page.tsx'))).toBe(true);
    expect(existsSync(join(root, 'frontend/app/(workspaces)/sales-crm/ownership'))).toBe(false);
    expect(existsSync(join(root, 'frontend/app/(workspaces)/sales-crm/followups'))).toBe(false);
  });
});
