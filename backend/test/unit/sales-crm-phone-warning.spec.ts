import { LeadsService } from '../../src/modules/business/sales-crm/leads.service';
import { BadRequestException } from '@nestjs/common';

const user = { id: 'u1', salesCrmEntitlement: { actions: ['leads.create', 'leads.view'] } };
function world(ids: string[] = [], visible: any[] = []) {
  const service: any = Object.create(LeadsService.prototype);
  const scope = { ownerId: 'u1', deletedAt: null };
  const prisma = {
    $queryRaw: jest.fn(async (_sql: any) => ids.map(id => ({ id }))),
    salesCrmLeadPhone: { findFirst: jest.fn(async () => null) },
    lead: { findMany: jest.fn(async (_args: any) => visible), findFirst: jest.fn(async () => null) },
  };
  service.prisma = prisma;
  service.access = { buildLeadWhereForUser: jest.fn(async () => scope) };
  return { service: service as LeadsService, prisma, scope };
}

describe('Existing duplicate-phone check: authorised details', () => {
  it('normalises full digits with no suffix or assumed country code, and searches all indexed and raw phone columns', async () => {
    const { service, prisma } = world(['l1']);
    expect(await service.checkIdentity({ phone: '+44 (20) 1234-5678' }, user)).toEqual({ duplicate: true, matches: [] });
    const sql = prisma.$queryRaw.mock.calls[0][0];
    expect(sql.values).toEqual(expect.arrayContaining(['+442012345678']));
    expect(sql.sql).toContain('sales_crm_lead_phones');
    expect(sql.sql).toContain('alternatePhone');
    expect(sql.sql).toContain('UNION');
    expect(sql.sql).not.toMatch(/LIKE|RIGHT\(/i);
  });

  it('deduplicates lead IDs and returns each visible lead with the CRM owner display name', async () => {
    const { service, prisma, scope } = world(['l1', 'l1', 'l2', 'restricted'], [
      { id: 'l1', company: 'Vodafone Idea Limited', leadStage: 'Level 4', owner: { name: 'Canonical', salesCrmMember: { displayName: 'Snehal Pokharkar' } } },
      { id: 'l2', company: 'Second company', leadStage: null, owner: null },
    ]);
    const result = await service.checkIdentity({ phone: '+442012345678' }, user);
    expect(result.matches).toEqual([
      { leadId: 'l1', leadName: 'Vodafone Idea Limited', ownerName: 'Snehal Pokharkar', stage: 'Level 4' },
      { leadId: 'l2', leadName: 'Second company', ownerName: 'Owner not recorded', stage: 'Stage not recorded' },
    ]);
    expect(prisma.lead.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { AND: [scope, { id: { in: ['l1', 'l2', 'restricted'] }, deletedAt: null }] } }));
    expect(JSON.stringify(result)).not.toContain('restricted');
    expect(JSON.stringify(result)).not.toContain('Canonical');
  });

  it('restricted or archived matches remain generic; no lead-view authority performs no detail lookup', async () => {
    const { service, prisma } = world(['secret-id']);
    expect(await service.checkIdentity({ phone: '+442012345678' }, { id: 'u1', salesCrmEntitlement: { actions: ['leads.create'] } })).toEqual({ duplicate: true, matches: [] });
    expect(prisma.lead.findMany).not.toHaveBeenCalled();
    expect(await service.checkIdentity({ phone: '+442012345678' }, user)).toEqual({ duplicate: true, matches: [] });
  });

  it('no match is distinct from lookup failure and invalid input', async () => {
    const { service, prisma } = world();
    expect(await service.checkIdentity({ phone: '+442012345678' }, user)).toEqual({ duplicate: false, matches: [] });
    await expect(service.checkIdentity({ phone: '123' }, user)).rejects.toBeInstanceOf(BadRequestException);
    prisma.$queryRaw.mockRejectedValueOnce(new Error('database unavailable'));
    await expect(service.checkIdentity({ phone: '+442012345678' }, user)).rejects.toThrow('database unavailable');
  });

  it('submission reuses the exact lookup after the legacy/index fast paths; archived matches still reserve the number', async () => {
    const { service } = world(['archived']);
    expect(await (service as any).phoneExists(['+442012345678'], ['+44 20 1234 5678'])).toBe(true);
    expect(await (service as any).phoneExists(['+442012345678'], [], 'archived')).toBe(false);
  });
});
