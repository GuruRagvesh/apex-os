import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { SalesAccessService } from '../../src/common/services/sales-access.service';
import { admin, crmUser } from '../helpers/sales-crm-wp09-fixtures';

/**
 * Record scope with live former-owner grants, archived-lead exclusion and the
 * 404-read / 403-write contract. The mock "database" evaluates the generated
 * `where` against a small set of lead rows, so these tests prove what the
 * queries return, not just their shape.
 */

type Row = { id: string; ownerId: string; departmentId: string; deletedAt: Date | null };
const LEADS: Row[] = [
  { id: 'own', ownerId: 'u1', departmentId: 'd1', deletedAt: null },
  { id: 'colleague', ownerId: 'u2', departmentId: 'd1', deletedAt: null },
  { id: 'elsewhere', ownerId: 'u3', departmentId: 'd2', deletedAt: null },
  { id: 'archived-own', ownerId: 'u1', departmentId: 'd1', deletedAt: new Date() },
  { id: 'former', ownerId: 'u3', departmentId: 'd2', deletedAt: null },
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
      if ('contains' in value) return String(actual ?? '').toLowerCase().includes(String(value.contains).toLowerCase());
    }
    return actual === value;
  });
}

function build(grants: Array<{ leadId: string; userId: string }> = []) {
  const prisma: any = {
    lead: {
      findUnique: jest.fn(async ({ where }: any) => LEADS.find((row) => row.id === where.id) ?? null),
      count: jest.fn(async ({ where }: any) => LEADS.filter((row) => matches(row, where)).length),
      findMany: jest.fn(async ({ where }: any) => LEADS.filter((row) => matches(row, where))),
    },
    salesCrmLeadAccessGrant: {
      findMany: jest.fn(async ({ where }: any) => grants.filter((grant) => grant.userId === where.userId).map((grant) => ({ ...grant, revokedAt: null }))),
    },
    teamMember: { findMany: jest.fn(async () => []) },
    team: { findMany: jest.fn(async () => []) },
    user: { findMany: jest.fn(async () => []) },
  };
  const service = new SalesAccessService(prisma, new AccessPolicyService(prisma));
  const visible = async (user: any, filters: any = {}, options?: { includeGrants?: boolean }) =>
    (await prisma.lead.findMany({ where: await service.buildLeadWhereForUser(filters, user, options) })).map((row: Row) => row.id).sort();
  return { service, prisma, visible };
}

describe('WP-09 lead scope', () => {
  const ownScope = { level: 'OWN', departmentIds: [], teamIds: [] };

  describe('former-owner grants', () => {
    it('adds the granted lead to an OWN-scope user\'s reach', async () => {
      const { visible } = build([{ leadId: 'former', userId: 'u1' }]);
      expect(await visible(crmUser('u1', { scope: ownScope }))).toEqual(['former', 'own']);
    });
    it('does not extend anyone else\'s reach, and a user with no grant sees only their own', async () => {
      const { visible } = build([{ leadId: 'former', userId: 'u1' }]);
      expect(await visible(crmUser('u2', { scope: ownScope }))).toEqual(['colleague']);
    });
    it('drops grants for write checks (read-only access)', async () => {
      const { visible } = build([{ leadId: 'former', userId: 'u1' }]);
      expect(await visible(crmUser('u1', { scope: ownScope }), {}, { includeGrants: false })).toEqual(['own']);
    });
    it('queries only the caller\'s live grants', async () => {
      const { prisma, visible } = build([{ leadId: 'former', userId: 'u1' }]);
      await visible(crmUser('u1', { scope: ownScope }));
      expect(prisma.salesCrmLeadAccessGrant.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'u1', revokedAt: null } }));
    });
  });

  describe('archived leads', () => {
    it('are excluded from every scope level, including COMPANY', async () => {
      const { visible } = build();
      const company = crmUser('boss', { role: 'MANAGER', scope: { level: 'COMPANY', departmentIds: [], teamIds: [] } });
      expect(await visible(company)).toEqual(['colleague', 'elsewhere', 'former', 'own']);
      expect(await visible(crmUser('u1', { scope: ownScope }))).toEqual(['own']);
    });
    it('answer 404 for read and write alike', async () => {
      const { service } = build();
      const user = crmUser('u1', { scope: ownScope });
      await expect(service.findAccessibleLead('archived-own', user, undefined, 'read')).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.findAccessibleLead('archived-own', user, undefined, 'write')).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.findAccessibleLead('missing', user, undefined, 'read')).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('404 on out-of-scope reads, 403 on out-of-scope writes', () => {
    it('hides existence on read and says forbidden on write', async () => {
      const { service } = build();
      const user = crmUser('u1', { scope: ownScope });
      await expect(service.findAccessibleLead('elsewhere', user, undefined, 'read')).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.findAccessibleLead('elsewhere', user, undefined, 'write')).rejects.toBeInstanceOf(ForbiddenException);
    });
    it('lets an in-scope user read and write their own lead', async () => {
      const { service, prisma } = build();
      prisma.lead.findUnique.mockImplementation(async ({ where, select }: any) => (select ? LEADS.find((row) => row.id === where.id) ?? null : { id: where.id }));
      const user = crmUser('u1', { scope: ownScope });
      await expect(service.findAccessibleLead('own', user, undefined, 'read')).resolves.toBeDefined();
      await expect(service.findAccessibleLead('own', user, undefined, 'write')).resolves.toBeDefined();
    });
    it('gives a former owner read access but refuses a write with a read-only message', async () => {
      const { service, prisma } = build([{ leadId: 'former', userId: 'u1' }]);
      prisma.lead.findUnique.mockImplementation(async ({ where, select }: any) => (select ? LEADS.find((row) => row.id === where.id) ?? null : { id: where.id }));
      const user = crmUser('u1', { scope: ownScope });
      await expect(service.findAccessibleLead('former', user, undefined, 'read')).resolves.toBeDefined();
      await expect(service.findAccessibleLead('former', user, undefined, 'write')).rejects.toThrow('Former-owner access is read-only');
    });
    it('fails closed with no entitlement on the request', async () => {
      const { service } = build();
      await expect(service.findAccessibleLead('own', { id: 'u1' }, undefined, 'read')).rejects.toBeInstanceOf(NotFoundException);
    });
    it('gives DEPARTMENT scope the department but not other departments', async () => {
      const { visible } = build();
      const manager = crmUser('m1', { role: 'MANAGER', scope: { level: 'DEPARTMENT', departmentIds: ['d1'], teamIds: [] } });
      expect(await visible(manager)).toEqual(['colleague', 'own']);
    });
  });

  describe('search and filters', () => {
    const ownerOnly = () => {
      const { service, prisma } = build();
      return { service, prisma };
    };

    it('searches contact fields freely only for Admin or a contact.view grant; owners only on their own leads', async () => {
      const { service } = ownerOnly();
      const adminWhere = await service.buildLeadWhereForUser({ search: 'asha' }, admin());
      const ownerWhere = await service.buildLeadWhereForUser({ search: 'asha' }, crmUser('u1', { scope: ownScope }));
      const grantedWhere = await service.buildLeadWhereForUser({ search: 'asha' }, crmUser('u1', { scope: ownScope, actions: ['leads.contact.view'] }));
      const clauses = (where: any) => JSON.stringify(where);
      expect(clauses(adminWhere)).toContain('"email":{"contains":"asha"');
      expect(clauses(grantedWhere)).toContain('"email":{"contains":"asha"');
      // An owner's contact search is wrapped so it can only match their own leads.
      expect(clauses(ownerWhere)).toContain('"AND":[{"ownerId":"u1"},{"email":{"contains":"asha"');
      expect(clauses(ownerWhere)).not.toContain('{"email":{"contains":"asha","mode":"insensitive"}},{"phone"');
    });

    it('always adds deletedAt:null and honours scope=personal and overdueOnly for the caller\'s own leads', async () => {
      const { service } = ownerOnly();
      const where = await service.buildLeadWhereForUser({ scope: 'personal', overdueOnly: true }, admin());
      const text = JSON.stringify(where);
      expect(text).toContain('"deletedAt":null');
      expect(text).toContain('"ownerId":"admin"');
      expect(text).toContain('"followups":{"some":{"status":"Pending"');
    });
  });
});
