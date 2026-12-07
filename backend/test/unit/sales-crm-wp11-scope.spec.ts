import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { SalesAccessService } from '../../src/common/services/sales-access.service';
import { evaluateSalesCrmEntitlement, EntitlementProfileInput, EntitlementUserInput } from '../../src/modules/business/sales-crm/access/sales-crm-entitlement';
import { FollowupsService } from '../../src/modules/business/sales-crm/followups/followups.service';
import { crmUser, leadPolicy } from '../helpers/sales-crm-wp09-fixtures';

type Row = { id: string; ownerId: string; departmentId: string; deletedAt: Date | null; company: string; leadStage: string };
const LEADS: Row[] = [
  { id: 'own', ownerId: 'u1', departmentId: 'd1', deletedAt: null, company: 'Acme', leadStage: 'Created' },
  { id: 'colleague', ownerId: 'u2', departmentId: 'd1', deletedAt: null, company: 'Beta', leadStage: 'Created' },
  { id: 'elsewhere', ownerId: 'u3', departmentId: 'd2', deletedAt: null, company: 'Gamma', leadStage: 'Created' },
  { id: 'archived', ownerId: 'u1', departmentId: 'd1', deletedAt: new Date(), company: 'Old', leadStage: 'Created' },
  { id: 'former', ownerId: 'u3', departmentId: 'd2', deletedAt: null, company: 'Delta', leadStage: 'Created' },
];

function matches(row: Row, where: any): boolean {
  if (!where || Object.keys(where).length === 0) return true;
  return Object.entries(where).every(([key, value]: [string, any]) => {
    if (key === 'AND') return (value as any[]).every((clause) => matches(row, clause));
    if (key === 'OR') return (value as any[]).some((clause) => matches(row, clause));
    const actual = (row as any)[key];
    if (value === null) return actual === null;
    if (value && typeof value === 'object') {
      if ('in' in value) return (value.in as any[]).includes(actual);
      if ('not' in value) return actual !== value.not;
    }
    return actual === value;
  });
}

/** Real SalesAccessService and real services over an in-memory lead table; only writes are stubbed. */
function build(grants: Array<{ leadId: string; userId: string }> = []) {
  const prisma: any = {
    lead: {
      findUnique: jest.fn(async ({ where }: any) => LEADS.find((row) => row.id === where.id) ?? null),
      count: jest.fn(async ({ where }: any) => LEADS.filter((row) => matches(row, where)).length),
    },
    followUp: { findMany: jest.fn(async () => []) },
    salesCrmLeadAccessGrant: { findMany: jest.fn(async ({ where }: any) => grants.filter((g) => g.userId === where.userId).map((g) => ({ ...g, revokedAt: null }))) },
    user: { findUnique: jest.fn(async () => ({ id: 'u2', isActive: true, departmentId: 'd1' })), findMany: jest.fn(async () => []) },
    teamMember: { findMany: jest.fn(async () => []) },
    team: { findMany: jest.fn(async () => []) },
    $transaction: jest.fn(),
  };
  const access = new SalesAccessService(prisma, new AccessPolicyService(prisma));
  const noop: any = {};
  const followups = new FollowupsService(prisma, access, leadPolicy(), noop, noop, noop, noop);
  return { prisma, followups };
}

describe('WP-11 shared lead directory: narrow collaboration for CRM workers, 404 on unavailable records', () => {
  const own = crmUser('u1', { actions: ['leads.view'] });
  const intern = crmUser('u1', { role: 'INTERN', actions: ['leads.view'] });

  it('lists follow-ups for any live directory lead, including a former-owner lead', async () => {
    const { followups } = build([{ leadId: 'former', userId: 'u1' }]);
    await expect(followups.list('own', own)).resolves.toEqual([]);
    await expect(followups.list('former', own)).resolves.toEqual([]);
  });
  it('lists another department\'s live lead but answers 404 for archived or missing leads', async () => {
    const { followups } = build();
    await expect(followups.list('elsewhere', own)).resolves.toEqual([]);
    await expect(followups.list('archived', own)).rejects.toBeInstanceOf(NotFoundException);
    await expect(followups.list('missing', own)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('still answers 403 for an Intern without followups.manage, and 404 on an archived lead', async () => {
    const { followups } = build();
    const due = new Date(Date.now() + 86_400_000).toISOString();
    await expect(followups.create('elsewhere', { dueAt: due }, intern)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(followups.complete('elsewhere', 'f1', { completionNote: 'x' }, intern)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(followups.create('archived', { dueAt: due }, intern)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('a former-owner grant does not give an Intern the narrow worker capability or replace followups.manage', async () => {
    const { followups, prisma } = build([{ leadId: 'former', userId: 'u1' }]);
    const due = new Date(Date.now() + 86_400_000).toISOString();
    await expect(followups.create('former', { dueAt: due }, intern)).rejects.toThrow('does not include this action');
    await expect(followups.complete('former', 'f1', { completionNote: 'x' }, intern)).rejects.toThrow('does not include this action');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it('an in-scope Manager reads and holds the narrow shared-lead follow-up capability without a broad action grant', async () => {
    const deptManager = crmUser('mgr', { role: 'MANAGER', actions: ['leads.view'], departmentId: 'd1', scope: { level: 'DEPARTMENT', departmentIds: ['d1'], teamIds: [] } });
    const { followups } = build();
    await expect(followups.list('own', deptManager)).resolves.toEqual([]);
    expect(leadPolicy().canPerformOperation(deptManager, 'manageFollowups')).toBe(true);
  });
  it('Admin (company scope) reaches every live lead but still not an archived one', async () => {
    const { followups } = build();
    const companyAdmin = crmUser('admin', { role: 'ADMIN', actions: ['leads.view'], scope: { level: 'COMPANY', departmentIds: [], teamIds: [] } });
    await expect(followups.list('elsewhere', companyAdmin)).resolves.toEqual([]);
    await expect(followups.list('archived', companyAdmin)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('WP-11 RBAC: who holds which action', () => {
  const base = (over: Partial<EntitlementUserInput>): EntitlementUserInput => ({
    id: 'x', roleName: 'EMPLOYEE', departmentId: 'd1', isActive: true, employmentState: 'ACTIVE', accessEndsAt: null, isSystemAccount: false, crmMember: true, departmentDefaultAccess: false, currentEmploymentPeriodId: 'p', ...over,
  });
  const profile = (functions: string[], over: Partial<EntitlementProfileInput> = {}): EntitlementProfileInput => ({
    mode: 'GRANT', startsAt: null, expiresAt: null, scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], functions, actionOverrides: [], reason: 'test', endedAt: null, employmentPeriodId: 'p', version: 1, ...over,
  });
  const actions = (roleName: string, functions: string[] = ['SALES', 'PRE_SALES'], over: Partial<EntitlementProfileInput> = {}) =>
    evaluateSalesCrmEntitlement(base({ roleName }), profile(functions, over), { managedDepartmentIds: [], ledTeamIds: [] }, new Date()).actions as string[];
  const allow = (...names: string[]) => names.map((action) => ({ action, effect: 'ALLOW' as const }));

  it('the retired approval action is not part of any entitlement', () => {
    for (const role of ['ADMIN', 'SUPER_ADMIN', 'MANAGER', 'EMPLOYEE', 'TEAM_LEAD']) {
      expect(actions(role)).not.toContain('leads.owner.approve');
    }
  });
  it('an ALLOW override cannot hand leads.sensitive.edit to a non-admin', () => {
    expect(actions('EMPLOYEE', ['SALES'], { actionOverrides: allow('leads.sensitive.edit') })).not.toContain('leads.sensitive.edit');
    expect(actions('MANAGER', ['LEADERSHIP'], { actionOverrides: allow('leads.sensitive.edit') })).not.toContain('leads.sensitive.edit');
  });
  it('only Admin and Super Admin hold leads.sensitive.edit (follow-up edit and delete)', () => {
    expect(actions('ADMIN')).toContain('leads.sensitive.edit');
    expect(actions('SUPER_ADMIN')).toContain('leads.sensitive.edit');
    for (const role of ['MANAGER', 'TEAM_LEAD', 'EMPLOYEE', 'INTERN']) expect(actions(role)).not.toContain('leads.sensitive.edit');
  });
  it('Interns are excluded from ownership reassignment but may still manage their own follow-ups', () => {
    const intern = actions('INTERN');
    expect(intern).not.toContain('leads.reassign');
    expect(intern).toContain('followups.manage');
    expect(intern).toContain('leads.view');
  });
  it('an explicit admin ALLOW can lift the Intern limit on reassignment', () => {
    const withOverride = actions('INTERN', ['SALES'], { actionOverrides: allow('leads.reassign') });
    expect(withOverride).toContain('leads.reassign');
  });
  it('Sales and Pre-Sales owners may directly reassign a lead', () => {
    expect(actions('EMPLOYEE', ['SALES'])).toContain('leads.reassign');
    expect(actions('EMPLOYEE', ['PRE_SALES'])).toContain('leads.reassign');
  });
  it('a user whose Sales CRM access is revoked or whose account is inactive has no workspace access, so the guard stops every route', () => {
    const revoked = evaluateSalesCrmEntitlement(base({ roleName: 'MANAGER' }), profile([], { mode: 'DENY' }), { managedDepartmentIds: [], ledTeamIds: [] }, new Date());
    expect(revoked.hasWorkspaceAccess).toBe(false);
    const inactive = evaluateSalesCrmEntitlement(base({ roleName: 'MANAGER', isActive: false }), null, { managedDepartmentIds: [], ledTeamIds: [] }, new Date());
    expect(inactive.hasWorkspaceAccess).toBe(false);
  });
});
