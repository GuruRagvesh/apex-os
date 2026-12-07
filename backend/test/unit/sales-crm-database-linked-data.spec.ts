import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { SALES_CRM_REQUIREMENTS } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { DatabaseLinkedDataController } from '../../src/modules/business/sales-crm/master-data/database-linked-data.controller';
import { DatabaseLinkedDataService } from '../../src/modules/business/sales-crm/master-data/database-linked-data.service';

/**
 * The Database "Linked Data" source. The Prisma double below applies the same clauses the service sends (record scope as an
 * `id in` list, "has a company", archived), so scope, archived and duplicate-name behaviour is exercised, not assumed.
 */
type Lead = { id: string; companyId: string | null; company: string; deletedAt: Date | null; lastActivityDate: Date | null; updatedAt: Date };
type Deal = { id: string; leadId: string; valueNext: number; updatedAt: Date };
type Req = { id: string; clientId: string | null; updatedAt: Date };
type Mapping = { trainerId: string; requirementId: string; updatedAt: Date };
type Empanel = { trainerId: string; clientId: string; empanelledAt: Date };

const d = (iso: string) => new Date(iso);
const world = {
  leads: [] as Lead[], deals: [] as Deal[], reqs: [] as Req[], mappings: [] as Mapping[], empanel: [] as Empanel[], archivedClients: new Set<string>(),
  visibleLeadIds: [] as string[] | 'all', visibleReqIds: [] as string[] | 'all',
};
function reset() {
  world.leads = []; world.deals = []; world.reqs = []; world.mappings = []; world.empanel = []; world.archivedClients = new Set();
  world.visibleLeadIds = 'all'; world.visibleReqIds = 'all';
}

/** Evaluates the clause shapes the service builds. The scope clauses are `{ id: { in: [...] } }` (or `{}` for everything). */
const flat = (where: any): any[] => (where && Array.isArray(where.AND) ? where.AND.flatMap(flat) : where ? [where] : []);
const leadPasses = (lead: Lead, where: any) => flat(where).every((clause) => {
  if (clause.deletedAt === null && lead.deletedAt !== null) return false;
  if (clause.id?.in && !clause.id.in.includes(lead.id)) return false;
  if (clause.companyId?.not === null && lead.companyId === null) return false;
  return true;
});
const reqPasses = (req: Req, where: any) => flat(where).every((clause) => {
  if (clause.id?.in && !clause.id.in.includes(req.id)) return false;
  if (clause.clientId?.not === null && req.clientId === null) return false;
  return true;
});
const maxDate = (dates: Array<Date | null>) => dates.filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0] ?? null;

const calls: string[] = [];
function prisma() {
  const track = (name: string) => calls.push(name);
  return {
    lead: {
      groupBy: jest.fn(async ({ by, where }: any) => {
        track('lead.groupBy');
        const rows = world.leads.filter((l) => leadPasses(l, where));
        return [...new Set(rows.map((l) => l.companyId))].map((companyId) => {
          const mine = rows.filter((l) => l.companyId === companyId);
          return { [by[0]]: companyId, _count: { _all: mine.length }, _max: { lastActivityDate: maxDate(mine.map((l) => l.lastActivityDate)), updatedAt: maxDate(mine.map((l) => l.updatedAt)) } };
        });
      }),
      findMany: jest.fn(async ({ where }: any) => { track('lead.findMany'); return world.leads.filter((l) => where.id.in.includes(l.id)).map((l) => ({ id: l.id, companyId: l.companyId })); }),
    },
    deal: {
      groupBy: jest.fn(async ({ where }: any) => {
        track('deal.groupBy');
        const rows = world.deals.filter((deal) => { const lead = world.leads.find((l) => l.id === deal.leadId); return lead ? leadPasses(lead, where.lead) : false; });
        return [...new Set(rows.map((r) => r.leadId))].map((leadId) => {
          const mine = rows.filter((r) => r.leadId === leadId);
          return { leadId, _count: { _all: mine.length }, _sum: { valueNext: mine.reduce((sum, r) => sum + r.valueNext, 0) }, _max: { updatedAt: maxDate(mine.map((r) => r.updatedAt)) } };
        });
      }),
    },
    requirement: {
      groupBy: jest.fn(async ({ where }: any) => {
        track('requirement.groupBy');
        const rows = world.reqs.filter((r) => reqPasses(r, where));
        return [...new Set(rows.map((r) => r.clientId))].map((clientId) => {
          const mine = rows.filter((r) => r.clientId === clientId);
          return { clientId, _count: { _all: mine.length }, _max: { updatedAt: maxDate(mine.map((r) => r.updatedAt)) } };
        });
      }),
    },
    salesCrmRequirementTrainer: {
      groupBy: jest.fn(async ({ where }: any) => {
        track('mapping.groupBy');
        const rows = world.mappings.filter((m) => { const r = world.reqs.find((x) => x.id === m.requirementId); return r ? reqPasses(r, where.requirement) : false; });
        return [...new Set(rows.map((m) => m.trainerId))].map((trainerId) => {
          const mine = rows.filter((m) => m.trainerId === trainerId);
          return { trainerId, _count: { _all: mine.length }, _max: { updatedAt: maxDate(mine.map((m) => m.updatedAt)) } };
        });
      }),
    },
    salesCrmClientTrainer: {
      groupBy: jest.fn(async ({ where }: any) => {
        track('empanel.groupBy');
        const rows = world.empanel.filter((e) => !(where.client?.archivedAt === null && world.archivedClients.has(e.clientId)));
        return [...new Set(rows.map((e) => e.trainerId))].map((trainerId) => {
          const mine = rows.filter((e) => e.trainerId === trainerId);
          return { trainerId, _count: { _all: mine.length }, _max: { empanelledAt: maxDate(mine.map((e) => e.empanelledAt)) } };
        });
      }),
    },
  };
}

function build() {
  calls.length = 0;
  const db: any = prisma();
  const access: any = { buildLeadWhereForUser: jest.fn(async () => ({ AND: [world.visibleLeadIds === 'all' ? {} : { id: { in: world.visibleLeadIds } }, { deletedAt: null }] })) };
  const requirements: any = { viewWhere: jest.fn(async () => (world.visibleReqIds === 'all' ? {} : { id: { in: world.visibleReqIds } })) };
  return { service: new DatabaseLinkedDataService(db, access, requirements), db, access, requirements };
}
const userWith = (actions: string[]) => ({ id: 'u1', salesCrmEntitlement: { actions } });
const FULL = ['database.view', 'leads.view', 'deals.work', 'deals.amount.view', 'clients.view'];
const NO_MONEY = FULL.filter((a) => a !== 'deals.amount.view');

beforeEach(reset);

describe('clients: real, canonical, scoped aggregates', () => {
  it('zero linked records: no item at all (every client is then "no linked records")', async () => {
    world.leads = [{ id: 'l1', companyId: null, company: 'Acme', deletedAt: null, lastActivityDate: null, updatedAt: d('2026-11-01') }];
    const out = await build().service.summary('clients', userWith(FULL));
    expect(out).toMatchObject({ collection: 'clients', supported: true, items: [] });
  });

  it('one and several linked records with real counts, real latest date and the real deal value', async () => {
    world.leads = [
      { id: 'l1', companyId: 'c1', company: 'Acme', deletedAt: null, lastActivityDate: d('2026-11-10T08:00:00Z'), updatedAt: d('2026-11-01') },
      { id: 'l2', companyId: 'c1', company: 'Acme', deletedAt: null, lastActivityDate: null, updatedAt: d('2026-11-05T09:00:00Z') },
      { id: 'l3', companyId: 'c2', company: 'Zenith', deletedAt: null, lastActivityDate: d('2026-10-01'), updatedAt: d('2026-10-01') },
    ];
    world.deals = [{ id: 'd1', leadId: 'l1', valueNext: 120000.5, updatedAt: d('2026-11-12T07:00:00Z') }, { id: 'd2', leadId: 'l2', valueNext: 30000, updatedAt: d('2026-11-02') }];
    world.reqs = [{ id: 'r1', clientId: 'c1', updatedAt: d('2026-11-20T10:00:00Z') }, { id: 'r2', clientId: 'c1', updatedAt: d('2026-11-03') }, { id: 'r3', clientId: 'c2', updatedAt: d('2026-09-01') }];
    const { items } = await build().service.summary('clients', userWith(FULL));
    expect(items).toEqual([
      { id: 'c1', linkedLeadsCount: 2, linkedDealsCount: 2, linkedRequirementsCount: 2, linkedClientsCount: null, latestLinkedActivityAt: '2026-11-20T10:00:00.000Z', permittedDealValue: 150000.5 },
      { id: 'c2', linkedLeadsCount: 1, linkedDealsCount: 0, linkedRequirementsCount: 1, linkedClientsCount: null, latestLinkedActivityAt: '2026-10-01T00:00:00.000Z', permittedDealValue: 0 },
    ]);
  });

  it('shows no amount, not even a mask, without deals.amount.view (and none with the amount action but no deals.work)', async () => {
    world.leads = [{ id: 'l1', companyId: 'c1', company: 'Acme', deletedAt: null, lastActivityDate: null, updatedAt: d('2026-11-01') }];
    world.deals = [{ id: 'd1', leadId: 'l1', valueNext: 999999, updatedAt: d('2026-11-02') }];
    const noMoney = await build().service.summary('clients', userWith(NO_MONEY));
    expect(noMoney.permitted.dealValue).toBe(false);
    expect(noMoney.items[0]).toMatchObject({ linkedDealsCount: 1, permittedDealValue: null });
    expect(JSON.stringify(noMoney)).not.toContain('999999');
    const amountOnly = await build().service.summary('clients', userWith(['database.view', 'leads.view', 'deals.amount.view']));
    expect(amountOnly.permitted).toMatchObject({ deals: false, dealValue: false });
    expect(amountOnly.items[0]).toMatchObject({ linkedDealsCount: null, permittedDealValue: null });
    expect(JSON.stringify(amountOnly)).not.toContain('999999');
  });

  it('a count the caller may not see is null (never 0) and never contributes to the latest date', async () => {
    world.leads = [{ id: 'l1', companyId: 'c1', company: 'Acme', deletedAt: null, lastActivityDate: d('2026-12-01'), updatedAt: d('2026-12-01') }];
    world.reqs = [{ id: 'r1', clientId: 'c1', updatedAt: d('2026-11-01') }];
    const { items, permitted } = await build().service.summary('clients', userWith(['database.view', 'clients.view']));
    expect(permitted).toMatchObject({ leads: false, deals: false, requirements: true });
    expect(items).toEqual([{ id: 'c1', linkedLeadsCount: null, linkedDealsCount: null, linkedRequirementsCount: 1, linkedClientsCount: null, latestLinkedActivityAt: '2026-11-01T00:00:00.000Z', permittedDealValue: null }]);
  });

  it('record scope: leads, deals and requirements the caller cannot reach contribute nothing (count, amount or date)', async () => {
    world.leads = [
      { id: 'mine', companyId: 'c1', company: 'Acme', deletedAt: null, lastActivityDate: d('2026-11-01'), updatedAt: d('2026-11-01') },
      { id: 'theirs', companyId: 'c1', company: 'Acme', deletedAt: null, lastActivityDate: d('2026-12-25'), updatedAt: d('2026-12-25') },
      { id: 'theirs2', companyId: 'c3', company: 'Hidden Co', deletedAt: null, lastActivityDate: null, updatedAt: d('2026-12-01') },
    ];
    world.deals = [{ id: 'd1', leadId: 'mine', valueNext: 100, updatedAt: d('2026-11-02') }, { id: 'd2', leadId: 'theirs', valueNext: 5000, updatedAt: d('2026-12-30') }];
    world.reqs = [{ id: 'rm', clientId: 'c1', updatedAt: d('2026-11-03') }, { id: 'rt', clientId: 'c1', updatedAt: d('2026-12-31') }, { id: 'rt2', clientId: 'c3', updatedAt: d('2026-12-31') }];
    world.visibleLeadIds = ['mine'];
    world.visibleReqIds = ['rm'];
    const { items } = await build().service.summary('clients', userWith(FULL));
    expect(items).toEqual([{ id: 'c1', linkedLeadsCount: 1, linkedDealsCount: 1, linkedRequirementsCount: 1, linkedClientsCount: null, latestLinkedActivityAt: '2026-11-03T00:00:00.000Z', permittedDealValue: 100 }]);
    expect(items.some((item) => item.id === 'c3')).toBe(false); // a client reachable only through hidden records does not appear
  });

  it('an empty scope returns nothing and asks the database nothing it should not', async () => {
    world.leads = [{ id: 'l1', companyId: 'c1', company: 'Acme', deletedAt: null, lastActivityDate: null, updatedAt: d('2026-11-01') }];
    world.visibleLeadIds = []; world.visibleReqIds = [];
    expect((await build().service.summary('clients', userWith(FULL))).items).toEqual([]);
  });

  it('archived leads follow the lead policy (excluded), while an archived client still gets its live summary', async () => {
    world.archivedClients = new Set(['c-archived']);
    world.leads = [
      { id: 'live', companyId: 'c-archived', company: 'Old Co', deletedAt: null, lastActivityDate: d('2026-11-01'), updatedAt: d('2026-11-01') },
      { id: 'gone', companyId: 'c-archived', company: 'Old Co', deletedAt: d('2026-11-02'), lastActivityDate: d('2026-11-30'), updatedAt: d('2026-11-30') },
    ];
    const { items } = await build().service.summary('clients', userWith(FULL));
    expect(items).toEqual([expect.objectContaining({ id: 'c-archived', linkedLeadsCount: 1, latestLinkedActivityAt: '2026-11-01T00:00:00.000Z' })]);
  });

  it('links only by the foreign key: duplicate company names and unlinked leads create no false link', async () => {
    world.leads = [
      { id: 'a', companyId: 'c1', company: 'Acme', deletedAt: null, lastActivityDate: null, updatedAt: d('2026-11-01') },
      { id: 'b', companyId: null, company: 'Acme', deletedAt: null, lastActivityDate: null, updatedAt: d('2026-11-02') }, // same name text, no relation
      { id: 'c', companyId: 'c2', company: 'ACME', deletedAt: null, lastActivityDate: null, updatedAt: d('2026-11-03') }, // a second client with the same name
    ];
    const { items } = await build().service.summary('clients', userWith(FULL));
    expect(items.map((i) => [i.id, i.linkedLeadsCount])).toEqual([['c1', 1], ['c2', 1]]);
  });
});

describe('trainers', () => {
  it('counts the requirements the caller may see and the active clients, with the real latest date', async () => {
    world.archivedClients = new Set(['c-old']);
    world.reqs = [{ id: 'r1', clientId: 'c1', updatedAt: d('2026-11-01') }, { id: 'r2', clientId: 'c1', updatedAt: d('2026-11-09') }, { id: 'r3', clientId: 'c1', updatedAt: d('2026-12-09') }];
    world.mappings = [{ trainerId: 't1', requirementId: 'r1', updatedAt: d('2026-11-02') }, { trainerId: 't1', requirementId: 'r2', updatedAt: d('2026-11-10') }, { trainerId: 't1', requirementId: 'r3', updatedAt: d('2026-12-10') }];
    world.empanel = [{ trainerId: 't1', clientId: 'c1', empanelledAt: d('2026-10-01') }, { trainerId: 't1', clientId: 'c-old', empanelledAt: d('2026-12-20') }];
    world.visibleReqIds = ['r1', 'r2']; // r3 is outside the caller's scope
    const { items } = await build().service.summary('trainers', userWith(FULL));
    expect(items).toEqual([{ id: 't1', linkedLeadsCount: null, linkedDealsCount: null, linkedRequirementsCount: 2, linkedClientsCount: 1, latestLinkedActivityAt: '2026-11-10T00:00:00.000Z', permittedDealValue: null }]);
  });

  it('never reports leads, deals or amounts for a trainer, and hides the client count without clients.view', async () => {
    world.empanel = [{ trainerId: 't1', clientId: 'c1', empanelledAt: d('2026-10-01') }];
    const { items, permitted } = await build().service.summary('trainers', userWith(['database.view']));
    expect(permitted.clients).toBe(false);
    expect(items).toEqual([]);
    world.mappings = [{ trainerId: 't1', requirementId: 'r1', updatedAt: d('2026-11-02') }];
    world.reqs = [{ id: 'r1', clientId: 'c1', updatedAt: d('2026-11-02') }];
    const again = await build().service.summary('trainers', userWith(['database.view']));
    expect(again.items[0]).toMatchObject({ linkedRequirementsCount: 1, linkedClientsCount: null, linkedLeadsCount: null, linkedDealsCount: null, permittedDealValue: null });
  });
});

describe('vendors, validation and route', () => {
  it('vendors have no relation anywhere: unsupported, no items, and no query at all', async () => {
    const { service, db } = build();
    const out = await service.summary('vendors', userWith(FULL));
    expect(out).toMatchObject({ collection: 'vendors', supported: false, items: [] });
    for (const model of Object.values(db) as any[]) for (const fn of Object.values(model) as jest.Mock[]) expect(fn).not.toHaveBeenCalled();
  });

  it('refuses any other collection', async () => {
    await expect(build().service.summary('service-lines', userWith(FULL))).rejects.toBeInstanceOf(BadRequestException);
    await expect(build().service.summary('leads-master', userWith(FULL))).rejects.toBeInstanceOf(BadRequestException);
  });

  it('the route needs database.view', () => {
    const requirements = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, DatabaseLinkedDataController.prototype.summary) as any[];
    expect(requirements.flatMap((r) => r.actions ?? [])).toEqual(['database.view']);
  });
});

describe('query strategy', () => {
  it('uses a fixed number of grouped queries however many clients, leads and deals exist (no per-row queries)', async () => {
    const small = build();
    world.leads = [{ id: 'l1', companyId: 'c1', company: 'Acme', deletedAt: null, lastActivityDate: null, updatedAt: d('2026-11-01') }];
    world.deals = [{ id: 'd1', leadId: 'l1', valueNext: 1, updatedAt: d('2026-11-01') }];
    await small.service.summary('clients', userWith(FULL));
    const smallCalls = [...calls];

    world.leads = Array.from({ length: 60 }, (_, i) => ({ id: `l${i}`, companyId: `c${i % 30}`, company: `Co ${i}`, deletedAt: null, lastActivityDate: null, updatedAt: d('2026-11-01') }));
    world.deals = Array.from({ length: 40 }, (_, i) => ({ id: `d${i}`, leadId: `l${i}`, valueNext: i, updatedAt: d('2026-11-01') }));
    world.reqs = Array.from({ length: 50 }, (_, i) => ({ id: `r${i}`, clientId: `c${i % 30}`, updatedAt: d('2026-11-01') }));
    const big = build();
    const out = await big.service.summary('clients', userWith(FULL));
    expect(out.items.length).toBe(30);
    expect([...calls].sort()).toEqual([...smallCalls].sort());
    expect(calls.length).toBeLessThanOrEqual(4);
    expect(calls.filter((c) => c === 'lead.findMany')).toHaveLength(1); // one lookup of the deals' leads, not one per deal
  });

  it('resolves the caller\'s lead and requirement scope once per call', async () => {
    world.leads = [{ id: 'l1', companyId: 'c1', company: 'Acme', deletedAt: null, lastActivityDate: null, updatedAt: d('2026-11-01') }];
    const { service, access, requirements } = build();
    await service.summary('clients', userWith(FULL));
    expect(access.buildLeadWhereForUser).toHaveBeenCalledTimes(1);
    expect(requirements.viewWhere).toHaveBeenCalledTimes(1);
  });
});
