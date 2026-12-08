import 'reflect-metadata';
import { Prisma } from '@prisma/client';
import { DashboardService } from '../../src/modules/business/sales-crm/dashboard/dashboard.service';
import { DashDeal, DashFollowup, DashLead, DashRequirement } from '../../src/modules/business/sales-crm/dashboard/dashboard-formulas';

/**
 * Owner Performance rows come from the people the caller may see (ACTIVE Sales CRM members inside their scope); the numbers are the
 * unchanged D12 formulas over the caller's leads. The Prisma double below applies the same member filters the service sends.
 */
type Person = { id: string; name: string; display?: string | null; member: 'ACTIVE' | 'REMOVED' | null; active?: boolean; system?: boolean };

const TWELVE = ['Anil Sampleson', 'Gauri Rangename', 'Hemant Exemplar', 'Kunal Demoson', 'Mina Sampleton', 'Paresh Placeman', 'Smita Mockwell', 'Sudhir Admin', 'Suresh Demophal', 'Sushil Testwell', 'Tarun Mockname', 'Varsha Longsamplenameton'];
const idOf = (name: string) => `u-${name.split(' ')[0].toLowerCase()}`;
const directory = (): Person[] => [
  ...TWELVE.map((name): Person => ({ id: idOf(name), name: name === 'Sudhir Admin' ? 'Sudhir SuperAdmin' : name, display: name === 'Sudhir Admin' ? 'Sudhir Admin' : null, member: 'ACTIVE' })),
  { id: 'u-kavita', name: 'Kavita', member: null }, // an Apex user who is not a CRM member
  { id: 'u-removed', name: 'Rita Removed', member: 'REMOVED' },
  { id: 'u-inactive', name: 'Ian Inactive', member: 'ACTIVE', active: false },
  { id: 'u-system', name: 'Sys Account', member: 'ACTIVE', system: true },
];

const NOW = new Date('2026-11-18T05:00:00.000Z');
const lead = (id: string, ownerId: string, over: Partial<DashLead> = {}): DashLead => ({ id, ownerId, ownerName: 'x', company: `Co ${id}`, poc: `Poc ${id}`, leadStage: 'Level 2', createdAt: new Date('2026-11-10T05:00:00Z'), ...over });
const deal = (id: string, leadId: string, stage: string, leadOwnerId: string): DashDeal => ({ id, leadId, leadOwnerId, stage, amount: new Prisma.Decimal('1000'), wonAt: null });
const followup = (id: string, leadId: string, createdById: string | null, over: Partial<DashFollowup> = {}): DashFollowup => ({ id, leadId, type: 'Call', nextAction: 'x', status: 'Pending', dueAt: new Date('2099-01-01T05:00:00Z'), createdById, createdByName: 'x', ...over });
const requirement = (id: string, leadId: string, status: string, createdById: string | null): DashRequirement => ({ id, leadId, status, createdById, createdByName: 'x' });

interface World { leads: DashLead[]; deals: DashDeal[]; followups: DashFollowup[]; requirements: DashRequirement[]; noActivity: string[]; attempts: Array<{ userId: string; userName: string; at: Date }> }
let world: World;
let people: Person[];
let scope: { level: string; departmentIds: string[]; userIds: string[] } | null;
const reset = () => { world = { leads: [], deals: [], followups: [], requirements: [], noActivity: [], attempts: [] }; people = directory(); scope = { level: 'COMPANY', departmentIds: [], userIds: ['u-sudhir'] }; };

function build() {
  const prisma: any = {
    user: {
      findMany: jest.fn(async ({ where }: any) => people
        .filter((p) => (where.isActive === undefined || (p.active ?? true) === where.isActive)
          && (where.isSystemAccount === undefined || Boolean(p.system) === where.isSystemAccount)
          && (!where.salesCrmMember?.is?.state || p.member === where.salesCrmMember.is.state)
          && (!where.id?.in || where.id.in.includes(p.id)))
        .map((p) => ({ id: p.id, name: p.name, salesCrmMember: p.member ? { displayName: p.display ?? null } : null }))),
    },
  };
  const access: any = { resolveEffectiveScope: jest.fn(async () => scope), buildLeadWhereForUser: jest.fn(async () => ({})), buildAuditWhere: jest.fn(async () => ({})) };
  const service: any = new DashboardService(prisma, access);
  const calls: Record<string, jest.SpyInstance> = {
    leads: jest.spyOn(service, 'leads').mockImplementation(async () => world.leads),
    deals: jest.spyOn(service, 'deals').mockImplementation(async () => world.deals),
    openFollowups: jest.spyOn(service, 'openFollowups').mockImplementation(async () => world.followups),
    requirements: jest.spyOn(service, 'requirements').mockImplementation(async () => world.requirements),
    leadsWithoutActivity: jest.spyOn(service, 'leadsWithoutActivity').mockImplementation(async () => new Set(world.noActivity)),
    duplicateAttempts: jest.spyOn(service, 'duplicateAttempts').mockImplementation(async () => world.attempts),
  };
  jest.spyOn(service, 'leadWhere').mockResolvedValue({});
  return { service: service as DashboardService, prisma, access, calls };
}
const run = (mode: 'personal' | 'team' = 'team', caller = 'u-sudhir') => { const b = build(); return b.service.ownerPerformance({ mode, dateRange: 'all' } as any, { id: caller }).then((rows: any[]) => ({ rows, ...b })); };
const names = (rows: any[]) => rows.map((r) => r.ownerName);

beforeEach(reset);

describe('who gets a row', () => {
  it('COMPANY scope: exactly the twelve ACTIVE members, once each, with CRM display names and numeric zeroes when they have no work', async () => {
    const { rows } = await run();
    expect([...names(rows)].sort()).toEqual([...TWELVE].sort());
    expect(new Set(rows.map((r) => r.ownerId)).size).toBe(12);
    for (const row of rows) expect(row).toMatchObject({ leads: 0, followups: 0, requirements: 0, deals: 0, risk: 0, duplicateAttempts: 0 });
    expect(rows.every((r) => Object.values(r).filter((v) => typeof v === 'number').every((n) => Number.isInteger(n)))).toBe(true);
  });

  it('a member with no activity still appears next to members who have some', async () => {
    world.leads = [lead('l1', idOf('Anil Sampleson'))];
    const { rows } = await run();
    expect(rows).toHaveLength(12);
    expect(rows.find((r) => r.ownerName === 'Mina Sampleton')).toMatchObject({ leads: 0, followups: 0, requirements: 0, deals: 0, risk: 0, duplicateAttempts: 0 });
    expect(rows.find((r) => r.ownerName === 'Anil Sampleson')).toMatchObject({ leads: 1 });
  });

  it('never includes Kavita, a removed member, an inactive account, a system account or any nonmember', async () => {
    world.leads = [lead('l1', 'u-kavita'), lead('l2', 'u-removed'), lead('l3', 'u-inactive'), lead('l4', 'u-system'), lead('l5', 'u-ghost')];
    const { rows } = await run();
    const shown = names(rows);
    for (const hidden of ['Kavita', 'Rita Removed', 'Ian Inactive', 'Sys Account']) expect(shown).not.toContain(hidden);
    expect(rows.some((r) => ['u-kavita', 'u-removed', 'u-inactive', 'u-system', 'u-ghost'].includes(r.ownerId))).toBe(false);
    expect(rows).toHaveLength(12);
  });

  it('historical work owned by a removed user does not create a visible row', async () => {
    world.leads = [lead('l1', 'u-removed'), lead('l2', 'u-removed')];
    world.followups = [followup('f1', 'l1', 'u-removed', { dueAt: new Date('2026-11-01T00:00:00Z') })];
    world.attempts = [{ userId: 'u-removed', userName: 'Rita Removed', at: NOW }];
    const { rows } = await run();
    expect(rows.map((r) => r.ownerId)).not.toContain('u-removed');
    expect(names(rows)).not.toContain('Rita Removed');
  });

  it('uses the CRM display name first and the Apex name as the fallback, one row per user id', async () => {
    const { rows } = await run();
    expect(names(rows)).toContain('Sudhir Admin');
    expect(names(rows)).not.toContain('Sudhir SuperAdmin');
    expect(names(rows)).toContain('Kunal Demoson'); // no CRM name set: the Apex name
    people.push({ ...people[0] }); // the same user id arriving twice must not duplicate the row
    const again = await run();
    expect(again.rows.filter((r) => r.ownerId === idOf('Anil Sampleson'))).toHaveLength(1);
  });
});

describe('scope', () => {
  it('DEPARTMENT and TEAM show only the members the scope covers (ACTIVE ones), and OWN only the caller', async () => {
    scope = { level: 'DEPARTMENT', departmentIds: ['d1'], userIds: [idOf('Anil Sampleson'), idOf('Mina Sampleton'), 'u-kavita', 'u-removed', 'u-sudhir'] };
    expect([...names((await run('team', 'u-sudhir')).rows)].sort()).toEqual(['Anil Sampleson', 'Mina Sampleton', 'Sudhir Admin']);
    scope = { level: 'TEAM', departmentIds: [], userIds: [idOf('Suresh Demophal'), idOf('Sushil Testwell')] };
    expect([...names((await run('team', idOf('Suresh Demophal'))).rows)].sort()).toEqual(['Suresh Demophal', 'Sushil Testwell']);
    scope = { level: 'OWN', departmentIds: [], userIds: [idOf('Hemant Exemplar')] };
    expect(names((await run('team', idOf('Hemant Exemplar'))).rows)).toEqual(['Hemant Exemplar']);
  });

  it('work by a member outside the caller\'s scope does not add a row, even when it sits on a lead the caller can see', async () => {
    scope = { level: 'OWN', departmentIds: [], userIds: [idOf('Hemant Exemplar')] };
    world.leads = [lead('l1', idOf('Hemant Exemplar')), lead('l2', idOf('Anil Sampleson'))];
    world.followups = [followup('f1', 'l1', idOf('Anil Sampleson'))];
    const { rows } = await run('team', idOf('Hemant Exemplar'));
    expect(names(rows)).toEqual(['Hemant Exemplar']);
  });

  it('the Personal view is only the caller, whatever the scope, and a caller who is not an ACTIVE member gets nothing', async () => {
    world.leads = [lead('l1', 'u-sudhir')];
    world.followups = [followup('f1', 'l1', idOf('Anil Sampleson'))]; // someone else's follow-up on the caller's lead
    const { rows } = await run('personal', 'u-sudhir');
    expect(rows.map((r) => r.ownerId)).toEqual(['u-sudhir']);
    expect(rows[0]).toMatchObject({ leads: 1 });
    expect((await run('personal', 'u-kavita')).rows).toEqual([]);
  });

  it('an unresolved scope (the call did not pass the guard) is an empty list, never the directory; an empty scope asks nothing', async () => {
    scope = null;
    expect((await run('team')).rows).toEqual([]);
    scope = { level: 'TEAM', departmentIds: [], userIds: [] };
    const out = await run('team');
    expect(out.rows).toEqual([]);
    expect(out.prisma.user.findMany).not.toHaveBeenCalled();
  });
});

describe('metrics: real numbers merged by user id, definitions unchanged', () => {
  it('merges Leads, Follow-ups, Requirements, Deals, Risk and Duplicate attempts into the member rows', async () => {
    const anil = idOf('Anil Sampleson');
    const mina = idOf('Mina Sampleton');
    world.leads = [lead('l1', anil), lead('l2', anil, { leadStage: 'Level 3' }), lead('l3', mina, { leadStage: 'Created' })];
    world.deals = [deal('d1', 'l1', 'Negotiation', anil), deal('d2', 'l1', 'Won', anil), deal('d3', 'l2', 'Lost', anil)]; // only non-terminal deals count
    world.followups = [
      followup('f1', 'l1', anil),                                                            // open, assigned to the creator
      followup('f2', 'l1', anil, { dueAt: new Date('2026-11-01T00:00:00Z') }),             // open and overdue: also Risk
      followup('f3', 'l2', anil, { status: 'Completed' }),                                   // completed: never counted
      followup('f4', 'l2', null),                                                            // no creator: counts for the lead's owner
      followup('f5', 'l3', anil),                                                            // created by Anil on Mina's lead: Anil's
    ];
    world.requirements = [requirement('r1', 'l1', 'Open', anil), requirement('r2', 'l1', 'Deal', anil), requirement('r3', 'l3', 'Open', mina)];
    world.noActivity = ['l1', 'l3']; // l1 (stage Level 2) is a risk; l3 is stage Created, which is not
    world.attempts = [{ userId: mina, userName: 'Mina Sampleton', at: NOW }, { userId: mina, userName: 'Mina Sampleton', at: NOW }];
    const { rows } = await run();
    const by = (name: string) => rows.find((r) => r.ownerName === name);
    expect(by('Anil Sampleson')).toMatchObject({ leads: 2, deals: 1, followups: 4, requirements: 1, risk: 2, duplicateAttempts: 0 });
    // risk = 1 overdue follow-up (f2) + 1 owned lead with no activity past Created (l1)
    expect(by('Mina Sampleton')).toMatchObject({ leads: 1, deals: 0, followups: 0, requirements: 1, risk: 0, duplicateAttempts: 2 });
    expect(rows.reduce((sum, r) => sum + r.leads, 0)).toBe(3);
  });

  it('keeps leads that have no owner at all as one row in team views, never in the personal view', async () => {
    world.leads = [lead('l1', null as any)];
    const team = await run('team');
    expect(team.rows.find((r) => r.ownerId === 'unassigned' || r.ownerName === 'Unassigned')).toMatchObject({ leads: 1 });
    expect((await run('personal')).rows.some((r) => r.ownerName === 'Unassigned')).toBe(false);
  });

  it('returns no money field of any kind', async () => {
    world.leads = [lead('l1', 'u-sudhir')];
    world.deals = [deal('d1', 'l1', 'Negotiation', 'u-sudhir')];
    const { rows } = await run();
    expect(Object.keys(rows[0]).sort()).toEqual(['deals', 'duplicateAttempts', 'followups', 'leads', 'ownerId', 'ownerName', 'requirements', 'risk']);
  });
});

describe('ordering and queries', () => {
  it('sorts by most leads first, and ties by name A-Z then id, identically every time', async () => {
    world.leads = [lead('a', idOf('Paresh Placeman')), lead('b', idOf('Paresh Placeman')), lead('c', idOf('Tarun Mockname'))];
    const first = (await run()).rows.map((r) => r.ownerName);
    const second = (await run()).rows.map((r) => r.ownerName);
    expect(first).toEqual(second);
    expect(first.slice(0, 2)).toEqual(['Paresh Placeman', 'Tarun Mockname']);
    expect(first.slice(2)).toEqual([...first.slice(2)].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })));
  });

  it('asks the database a fixed set of questions however many members and leads there are (no N+1)', async () => {
    world.leads = [lead('l1', idOf('Anil Sampleson'))];
    const small = await run();
    const smallCounts = Object.fromEntries(Object.entries(small.calls).map(([k, spy]) => [k, spy.mock.calls.length]));
    reset();
    people = [...directory(), ...Array.from({ length: 60 }, (_v, i): Person => ({ id: `u-extra-${i}`, name: `Extra ${i}`, member: 'ACTIVE' }))];
    world.leads = Array.from({ length: 80 }, (_v, i) => lead(`l${i}`, `u-extra-${i % 60}`));
    const big = await run();
    expect(big.rows).toHaveLength(72);
    const bigCounts = Object.fromEntries(Object.entries(big.calls).map(([k, spy]) => [k, spy.mock.calls.length]));
    expect(bigCounts).toEqual(smallCounts);
    expect(Object.values(bigCounts).every((n) => n === 1)).toBe(true);
    expect(big.prisma.user.findMany).toHaveBeenCalledTimes(1);
    expect(big.access.resolveEffectiveScope).toHaveBeenCalledTimes(1);
  });

  it('only reads members: the member query is bounded by active, non-system, ACTIVE membership (and the scope ids when scoped)', async () => {
    const { prisma } = await run();
    expect(prisma.user.findMany.mock.calls[0][0].where).toEqual({ isActive: true, isSystemAccount: false, salesCrmMember: { is: { state: 'ACTIVE' } } });
    scope = { level: 'TEAM', departmentIds: [], userIds: ['a', 'b', 'a'] };
    const scoped = await run();
    expect(scoped.prisma.user.findMany.mock.calls[0][0].where.id).toEqual({ in: ['a', 'b'] });
  });
});
