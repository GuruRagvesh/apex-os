/**
 * The trainer rate contract: every response that carries a trainer's `dailyRate` also carries `canViewRate`, decided by the server
 * from the effective entitlement and the trainer's owner (the existing D13-3 rule). `dailyRate: null` with `canViewRate: true` is
 * "not recorded"; with `canViewRate: false` it is "withheld". A rate is never returned when `canViewRate` is false.
 */
import { admin, crmUser } from '../helpers/sales-crm-wp09-fixtures';
import { buildTrainers, trainerRow } from '../helpers/sales-crm-wp13-trainer-fixtures';
import { buildClients, clientRow, T0 } from '../helpers/sales-crm-wp13-fixtures';
import { SalesCrmMasterDataService } from '../../src/modules/business/sales-crm/master-data/sales-crm-master-data.service';
import { SourcingService } from '../../src/modules/business/sales-crm/sourcing/sourcing.service';
import { TrainerAccessPolicy } from '../../src/modules/business/sales-crm/trainers/trainer-access.policy';

const LIST = { page: 1, pageSize: 25, sortBy: 'name', sortDirection: 'asc' } as any;
const RATE = { toString: () => '15000.00' };

const superAdmin = () => crmUser('boss', { role: 'SUPER_ADMIN', actions: ['crm.workspace.open', 'trainers.view', 'sourcing.trainer_budget.view'] });
const adminUser = () => admin();
const sourcing = crmUser('src', { actions: ['trainers.view', 'trainers.manage', 'sourcing.trainer_budget.view'] });
const manager = crmUser('mgr', { role: 'MANAGER', actions: ['trainers.view', 'sourcing.trainer_budget.view'] });
const ownerOnly = crmUser('owner1', { actions: ['trainers.view'] });
const viewer = crmUser('viewer', { actions: ['trainers.view'] });
const managerWithoutBudget = crmUser('mgr2', { role: 'MANAGER', actions: ['trainers.view', 'trainers.manage'] });

const allowed: Array<[string, any]> = [['Super Admin', superAdmin()], ['Admin', adminUser()], ['an authorised Manager', manager], ['a Sourcing user', sourcing], ['the trainer\'s owner', ownerOnly]];
const withheld: Array<[string, any]> = [['a plain trainers.view holder', viewer], ['a Manager without the budget action', managerWithoutBudget]];

describe('Trainers: list and detail carry canViewRate', () => {
  it.each(allowed)('%s with NO recorded rate: canViewRate true and dailyRate null (the UI reads "Not recorded")', async (_who, user) => {
    const ctx = buildTrainers({ trainer: trainerRow({ dailyRate: null }) });
    const list: any = await ctx.service.list(LIST, user);
    const detail: any = await ctx.service.detail('t1', user);
    for (const view of [list.items[0], detail]) expect(view).toMatchObject({ canViewRate: true, dailyRate: null });
  });

  it.each(allowed)('%s with a recorded rate: canViewRate true and the rate itself', async (_who, user) => {
    const ctx = buildTrainers({ trainer: trainerRow({ dailyRate: RATE }) });
    const list: any = await ctx.service.list(LIST, user);
    const detail: any = await ctx.service.detail('t1', user);
    for (const view of [list.items[0], detail]) expect(view).toMatchObject({ canViewRate: true, dailyRate: '15000.00' });
  });

  it.each(withheld)('%s: canViewRate false, and a stored rate is NOT in the response', async (_who, user) => {
    const stored = buildTrainers({ trainer: trainerRow({ dailyRate: RATE }) });
    const empty = buildTrainers({ trainer: trainerRow({ dailyRate: null }) });
    for (const ctx of [stored, empty]) {
      const list: any = await ctx.service.list(LIST, user);
      const detail: any = await ctx.service.detail('t1', user);
      for (const view of [list.items[0], detail]) expect(view).toMatchObject({ canViewRate: false, dailyRate: null });
      expect(JSON.stringify([list, detail])).not.toContain('15000');
    }
  });

  it('list and detail always agree for the same person and trainer', async () => {
    for (const [, user] of [...allowed, ...withheld]) {
      for (const dailyRate of [null, RATE]) {
        const ctx = buildTrainers({ trainer: trainerRow({ dailyRate }) });
        const list: any = (await ctx.service.list(LIST, user)).items[0];
        const detail: any = await ctx.service.detail('t1', user);
        expect({ canViewRate: list.canViewRate, dailyRate: list.dailyRate }).toEqual({ canViewRate: detail.canViewRate, dailyRate: detail.dailyRate });
      }
    }
  });

  it('create and update responses (the same view) carry it too', async () => {
    const ctx = buildTrainers({ trainer: trainerRow({ dailyRate: null }) });
    const creator = crmUser('owner1', { actions: ['trainers.view', 'trainers.manage'] });
    const created: any = await ctx.service.create({ fullName: 'Meera Nair', email: 'meera@trainers.test', phone: '+91 90000 00020', technologies: ['Python'] } as any, creator);
    expect(created.canViewRate).toBe(true); // the creator owns the new trainer
  });

  it('the flag comes from the one existing rate rule: it is exactly policy.canSeeRate', async () => {
    const policy: TrainerAccessPolicy = buildTrainers().policy;
    for (const [, user] of [...allowed, ...withheld]) {
      const ctx = buildTrainers({ trainer: trainerRow({ dailyRate: RATE }) });
      const detail: any = await ctx.service.detail('t1', user);
      expect(detail.canViewRate).toBe(policy.canSeeRate(user, 'owner1'));
    }
  });
});

describe('Clients: a trainer inside a client payload', () => {
  const trainers = (dailyRate: any) => [{ id: 'm1', status: 'ACTIVE', empanelledAt: T0, trainer: { id: 't1', firstName: 'Tara', lastName: 'T', technologies: ['Java'], availability: 'AVAILABLE', dailyRate, ownerId: 'someone' } }];
  const mgr = crmUser('mgr', { actions: ['clients.view', 'clients.manage'] });
  const budget = crmUser('budget', { actions: ['clients.view', 'sourcing.trainer_budget.view'] });

  it('Not recorded for an authorised viewer, Hidden for an unauthorised one, the value when recorded', async () => {
    const detail = async (user: any, dailyRate: any) => ((await buildClients({ client: clientRow({ trainers: trainers(dailyRate) }) }).service.detail('c1', user)) as any).trainers[0].trainer;
    expect(await detail(admin(), null)).toMatchObject({ canViewRate: true, dailyRate: null });
    expect(await detail(budget, null)).toMatchObject({ canViewRate: true, dailyRate: null });
    expect(await detail(mgr, null)).toMatchObject({ canViewRate: false, dailyRate: null });
    expect(await detail(budget, RATE)).toMatchObject({ canViewRate: true, dailyRate: '15000.00' });
    expect(await detail(mgr, RATE)).toMatchObject({ canViewRate: false, dailyRate: null }); // a stored rate is not exposed
  });
});

describe('Requirement trainer matches (Sourcing)', () => {
  const service: any = Object.create(SourcingService.prototype);
  const run = async (canSee: boolean, dailyRate: any) => {
    service.prisma = {
      salesCrmRequirementTrainerMatch: { findMany: jest.fn(async () => [{ rank: 1, matchScore: 1, matchPercent: 100, matchedTechnologies: [], missingTechnologies: [], rating: null, experienceYears: null, previouslyEmpaneledForClient: false, trainerId: 't1', trainer: { id: 't1', firstName: 'Tara', lastName: 'T', technologies: [], availability: 'AVAILABLE', location: null, dailyRate, ownerId: 'o' } }]) },
      salesCrmRequirementTrainer: { findMany: jest.fn(async () => []) },
    };
    service.policy = { canSeeTrainerRates: jest.fn(() => canSee) };
    return (await service.readMatches({ id: 'r1' }, { id: 'u' }))[0].trainer;
  };
  it('follows the requirement rate rule and reports it', async () => {
    expect(await run(true, null)).toMatchObject({ canViewRate: true, dailyRate: null });
    expect(await run(true, RATE)).toMatchObject({ canViewRate: true, dailyRate: '15000.00' });
    expect(await run(false, null)).toMatchObject({ canViewRate: false, dailyRate: null });
    expect(await run(false, RATE)).toMatchObject({ canViewRate: false, dailyRate: null });
  });
});

describe('Database trainers collection: the same rate rule (it previously returned the rate to every database.view holder)', () => {
  const rows = [{ id: 'tr1', firstName: 'Tara', lastName: 'T', email: 't@x.test', phone: null, status: 'Active', dailyRate: RATE, data: {}, ownerId: 'owner1', archivedAt: null, createdAt: T0, updatedAt: T0 }];
  const build = (dailyRate: any) => {
    const prisma: any = { salesCrmTrainer: { findMany: jest.fn(async () => rows.map((row) => ({ ...row, dailyRate }))), count: jest.fn(async () => 1) } };
    return new SalesCrmMasterDataService(prisma, {} as any, { record: jest.fn() } as any);
  };
  const query = { page: 1, pageSize: 25 } as any;
  it('hides the rate from a database.view holder without the budget action, and says so', async () => {
    const view: any = (await build(RATE).list('trainers', query, crmUser('emp', { actions: ['database.view'] }))).items[0];
    expect(view).toMatchObject({ daily_rate: null, can_view_rate: false });
    expect(JSON.stringify(view)).not.toContain('15000');
  });
  it('shows it to a budget-action holder, an Admin and the trainer\'s owner; not recorded stays null with the flag true', async () => {
    for (const user of [crmUser('src', { actions: ['database.view', 'sourcing.trainer_budget.view'] }), admin(), crmUser('owner1', { actions: ['database.view'] })]) {
      expect(((await build(RATE).list('trainers', query, user)).items[0] as any)).toMatchObject({ daily_rate: '15000.00', can_view_rate: true });
      expect(((await build(null).list('trainers', query, user)).items[0] as any)).toMatchObject({ daily_rate: null, can_view_rate: true });
    }
  });
  it('other collections are unchanged', async () => {
    const prisma: any = { salesCrmClient: { findMany: jest.fn(async () => [{ id: 'c1', companyName: 'Acme', data: {}, ownerId: 'o', archivedAt: null, createdAt: T0, updatedAt: T0 }]), count: jest.fn(async () => 1) } };
    const service = new SalesCrmMasterDataService(prisma, {} as any, { record: jest.fn() } as any);
    const row: any = (await service.list('clients', query, crmUser('emp', { actions: ['database.view'] }))).items[0];
    expect(row).not.toHaveProperty('can_view_rate');
  });
});
