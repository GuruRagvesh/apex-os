/**
 * Client journey against real PostgreSQL: one row per requirement (or lead),
 * the dates of each stage, who sees which part, stuck rows, the next step and
 * the timeline of one row.
 *
 * Refuses to run unless DATABASE_URL is the dedicated loopback integration
 * database (see db-guard.ts). Every name here is made up.
 */
import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { SalesAccessService } from '../../src/common/services/sales-access.service';
import { applyCrmNames } from '../../src/modules/business/sales-crm/common/sales-crm-person';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { LeadAccessPolicy } from '../../src/modules/business/sales-crm/leads/lead-access.policy';
import { RequirementAccessPolicy } from '../../src/modules/business/sales-crm/requirements/requirement-access.policy';
import { CrmConfigurationService } from '../../src/modules/business/sales-crm/settings/crm-configuration.service';
import { JourneyService } from '../../src/modules/business/sales-crm/journey/journey.service';
import { JourneyListQueryDto } from '../../src/modules/business/sales-crm/journey/journey.dto';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const DS = 'd-t26-sales';
const DO = 'd-t26-ops';
const ADM = 'u-t26-admin';
const HEAD = 'u-t26-ops-head';
const SE = 'u-t26-owner';
const SE2 = 'u-t26-mate';
const ROLE_OF: Record<string, string> = { [ADM]: 'ADMIN', [HEAD]: 'MANAGER', [SE]: 'EMPLOYEE', [SE2]: 'EMPLOYEE' };
const DEPT_OF: Record<string, string> = { [ADM]: DO, [HEAD]: DO, [SE]: DS, [SE2]: DS };

// Wednesday 30 Dec 2026, 12:00 IST.
const NOW = new Date('2026-12-30T06:30:00.000Z');
const day = (d: string) => new Date(`2026-12-${d}T06:30:00.000Z`);
const query = (data: Partial<JourneyListQueryDto> = {}) => Object.assign(new JourneyListQueryDto(), data);

describe('T26 client journey (PostgreSQL)', () => {
  let prisma: PrismaService;
  let journey: JourneyService;
  let authz: SalesCrmAuthorizationService;

  /** The signed-in person as the guard leaves them: with their live Sales CRM entitlement. */
  const actor = async (id: string) => ({ id, isActive: true, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], salesCrmEntitlement: await authz.snapshot(id) });
  const rows = async (who: string, data: Partial<JourneyListQueryDto> = {}) => (await journey.list(query(data), await actor(who))).items;
  const stage = (row: any, key: string) => row.stages.find((s: any) => s.stage === key);
  const lead = (id: string, data: object = {}) => prisma.lead.create({ data: { id, company: `Example ${id}`, poc: 'Person One', email: '', ownerId: SE, departmentId: DS, createdById: SE, createdAt: day('01'), leadStage: 'Level 1', ...data } as any });
  const followUp = (leadId: string, data: object = {}) => prisma.followUp.create({ data: { leadId, type: 'Call', followupDate: '2027-01-05', dueAt: new Date('2027-01-05T06:30:00.000Z'), createdById: SE, createdAt: day('03'), ...data } as any });
  const requirement = (id: string, leadId: string | null, data: object = {}) => prisma.requirement.create({ data: { id, leadId, title: `Need ${id}`, status: 'In Discussion', ownerId: SE, createdById: SE, createdAt: day('08'), ...data } as any });
  const deal = (id: string, leadId: string, data: object = {}) => prisma.deal.create({ data: { id, leadId, stage: 'Proposal Sent', value: 125000, valueNext: 125000, paymentStatus: 'Pending', createdAt: day('10'), ...data } as any });

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockReturnValue(NOW);
    const access = new AccessPolicyService(prisma);
    const sales = new SalesAccessService(prisma, access);
    authz = new SalesCrmAuthorizationService(prisma, tva, {} as any, {} as any);
    const config = new CrmConfigurationService(prisma, {} as any, {} as any, {} as any);
    journey = new JourneyService(prisma, tva, sales, access, new LeadAccessPolicy(access), new RequirementAccessPolicy(sales, prisma, access), config);
  });

  const wipe = () => prisma.$executeRawUnsafe('TRUNCATE TABLE projects, sales_leads, sales_requirements, sales_crm_clients, sales_crm_configurations, users, roles, departments RESTART IDENTITY CASCADE');
  beforeEach(async () => {
    await wipe();
    await prisma.department.createMany({ data: [{ id: DS, name: 'T26 Sales', salesCrmDefaultAccess: true }, { id: DO, name: 'T26 Ops' }] as any });
    for (const [name, level] of [['ADMIN', 1], ['MANAGER', 2], ['EMPLOYEE', 4]] as const) await prisma.role.create({ data: { id: `r-t26-${name}`, name, level } as any });
    for (const id of Object.keys(ROLE_OF)) await prisma.user.create({ data: { id, roleId: `r-t26-${ROLE_OF[id]}`, name: id, departmentId: DEPT_OF[id], email: `${id}@integration.invalid`, password: 'x' } as any });
    for (const id of [ADM, SE, SE2]) await prisma.salesCrmMember.create({ data: { userId: id, state: 'ACTIVE' } as any });
    for (const id of [SE, SE2]) await prisma.salesCrmAccessProfile.create({ data: { userId: id, mode: 'GRANT', createdById: ADM, updatedById: ADM, functions: { create: [{ function: 'SALES' }] } } as any });
  });
  afterAll(async () => { await wipe(); await prisma?.$disconnect(); });

  it('one row carries a client from lead to payment, with the day each stage began', async () => {
    await lead('l1'); await followUp('l1'); await requirement('r1', 'l1');
    await deal('d1', 'l1', { requirementId: 'r1', stage: 'Won', wonAt: day('15'), paymentStatus: 'Paid' });
    await prisma.project.create({ data: { id: 'p1', projectId: 'PRJ-T26-1', name: 'Example rollout', departmentId: DS, dealId: 'd1', createdAt: day('17'), members: { create: [{ userId: SE, role: 'MEMBER' }] } } as any });
    for (const [d, status] of [['10', 'Pending'], ['20', 'Paid']]) await prisma.leadActivity.create({ data: { leadId: 'l1', activityType: 'Deal Updated', message: `Payment status: ${status}`, occurredAt: day(d), createdById: SE } });
    const [row, ...rest] = await rows(SE);
    expect(rest).toEqual([]);
    expect(row).toMatchObject({ kind: 'requirement', id: 'r1', company: 'Example l1', title: 'Need r1', current: 'PAID', stuck: false, partial: false, project: { id: 'p1', name: 'Example rollout' } });
    expect(row.stages.map((s) => s.enteredAt)).toEqual(['01', '03', '08', '10', '15', '17', '20'].map(day));
  });

  it('a lead with two requirements has two rows, and one more for a deal tied to neither', async () => {
    await lead('l1'); await requirement('r1', 'l1'); await requirement('r2', 'l1');
    await deal('d1', 'l1', { requirementId: 'r1' }); await deal('d2', 'l1', { createdAt: day('11') });
    const seen = await rows(SE);
    expect(seen.map((r) => [r.kind, r.id, stage(r, 'PROPOSAL').enteredAt]).sort()).toEqual([['lead', 'l1', day('11')], ['requirement', 'r1', day('10')], ['requirement', 'r2', null]]);
  });

  it('a live deal speaks for the row before a lost one', async () => {
    await lead('l1'); await deal('d1', 'l1', { createdAt: day('28') }); await deal('d2', 'l1', { createdAt: day('29'), stage: 'Lost', lostAt: day('29') });
    expect((await rows(SE))[0]).toMatchObject({ current: 'PROPOSAL', ended: false });
  });

  it('nobody sees another person\'s client: not in the list, not by its address', async () => {
    await lead('l1'); await requirement('r1', 'l1');
    expect(await rows(SE2)).toEqual([]);
    for (const [kind, id] of [['requirement', 'r1'], ['lead', 'l1']] as const) await expect(journey.detail(kind, id, await actor(SE2))).rejects.toBeInstanceOf(NotFoundException);
    expect(await rows(ADM)).toHaveLength(1);
  });

  it('a person without Sales CRM access sees nothing', async () => {
    await lead('l1'); await requirement('r1', 'l1');
    expect(await rows(HEAD)).toEqual([]);
  });

  it('the requirement\'s owner without the lead sees the requirement, and nothing of the lead, the deal or the follow-ups', async () => {
    await lead('l1'); await followUp('l1', { nextAction: 'Send the outline' }); await requirement('r1', 'l1', { ownerId: SE2 }); await deal('d1', 'l1', { requirementId: 'r1' });
    const who = await actor(SE2);
    const [row] = await rows(SE2);
    expect(row).toMatchObject({ id: 'r1', partial: true, owner: { id: SE2 } });
    expect(row.stages.filter((s) => s.reached).map((s) => s.stage)).toEqual(['REQUIREMENT']);
    const detail = await journey.detail('requirement', 'r1', who);
    expect(detail.nextStep).toBeNull();
    expect(JSON.stringify(detail)).not.toContain('Send the outline');
  });

  it('an archived lead takes its requirement off the board', async () => {
    await lead('l1', { deletedAt: day('20') }); await requirement('r1', 'l1');
    expect(await rows(ADM)).toEqual([]);
  });

  it('never carries the deal\'s value', async () => {
    await lead('l1'); await deal('d1', 'l1');
    const who = await actor(ADM);
    expect(JSON.stringify([await journey.list(query(), who), await journey.detail('lead', 'l1', who)])).not.toMatch(/125000|"value/);
  });

  it('Pre-Sales gets the journey without the deal\'s value or payment status; Sales sees the payment', async () => {
    await prisma.salesCrmAccessProfile.update({ where: { userId: SE2 }, data: { functions: { deleteMany: {}, create: [{ function: 'PRE_SALES' }] } } as any });
    for (const [id, ownerId] of [['pre', SE2], ['sales', SE]]) {
      await lead(id, { ownerId }); await deal(`d-${id}`, id, { stage: 'Won', wonAt: day('15'), paymentStatus: 'Paid' });
      await prisma.leadActivity.create({ data: { leadId: id, activityType: 'Deal Updated', comment: 'Deal details updated', message: 'Payment status: Paid', occurredAt: day('20'), createdById: ADM } });
    }
    const who = await actor(SE2);
    expect(who.salesCrmEntitlement.actions).toEqual(expect.arrayContaining(['leads.view']));
    const [list, detail] = [await journey.list(query(), who), await journey.detail('lead', 'pre', who)];
    expect(list).toMatchObject({ showsPayment: false, items: [{ id: 'pre', current: 'OUTCOME' }] });
    expect(JSON.stringify([list, detail])).not.toMatch(/"PAID"|Payment status|paymentStatus|125000|"value/);
    expect((await journey.list(query({ stage: 'PAID' }), who)).total).toBe(0);

    const sales = await journey.list(query(), await actor(SE));
    expect(sales).toMatchObject({ showsPayment: true, items: [{ id: 'sales', current: 'PAID' }] });
    expect(stage(sales.items[0], 'PAID').enteredAt).toEqual(day('20'));
  });

  it('a project in a department the person cannot see gives its date, not its name', async () => {
    await lead('l1'); await deal('d1', 'l1', { stage: 'Won', wonAt: day('15') });
    await prisma.project.create({ data: { id: 'p1', projectId: 'PRJ-T26-1', name: 'Hidden rollout', departmentId: DO, dealId: 'd1', createdAt: day('17') } as any });
    const [row] = await rows(SE);
    expect(row.project).toBeNull();
    expect(stage(row, 'DELIVERY').enteredAt).toEqual(day('17'));
    expect(JSON.stringify([row, await journey.detail('lead', 'l1', await actor(SE))])).not.toContain('Hidden rollout');
  });

  describe('stuck, filters and pages', () => {
    beforeEach(async () => {
      await lead('fresh', { createdAt: day('29') });
      await lead('slow'); await followUp('slow', { createdAt: day('20') });
      await lead('waiting'); await deal('d1', 'waiting', { createdAt: day('25') });
      await lead('gone', { leadStage: 'Invalid' });
    });

    it('stuck rows come first; ended ones only under All', async () => {
      const board = await journey.list(query(), await actor(SE));
      expect(board).toMatchObject({ total: 3, stuck: 1, limits: { follow_up: 3, proposal: 7 }, truncated: false });
      expect(board.items.map((r) => [r.id, r.stuck])).toEqual([['slow', true], ['waiting', false], ['fresh', false]]);
      expect((await rows(SE, { show: 'stuck' })).map((r) => r.id)).toEqual(['slow']);
      expect((await rows(SE, { show: 'all' })).map((r) => r.id)).toContain('gone');
    });

    it('follows the limits saved in the settings', async () => {
      await prisma.salesCrmConfiguration.create({ data: { key: 'default', version: 1, updatedById: ADM, config: { journey_stuck_days: { follow_up: 30, proposal: 2 } } } as any });
      expect((await rows(SE, { show: 'stuck' })).map((r) => r.id)).toEqual(['waiting']);
    });

    it('searches by client, filters by stage and pages', async () => {
      expect((await rows(SE, { search: 'SLOW' })).map((r) => r.id)).toEqual(['slow']);
      expect((await rows(SE, { stage: 'PROPOSAL' })).map((r) => r.id)).toEqual(['waiting']);
      expect(await journey.list(query({ page: 2, pageSize: 2 }), await actor(SE))).toMatchObject({ total: 3, items: [{ id: 'fresh' }] });
    });
  });

  describe('one client', () => {
    it('shows the next step and its owner: the earliest open follow-up', async () => {
      await lead('l1');
      await followUp('l1', { nextAction: 'Later', dueAt: day('31') });
      await followUp('l1', { nextAction: 'Send the outline', dueAt: day('29'), createdById: ADM });
      await followUp('l1', { nextAction: 'Done already', dueAt: day('02'), status: 'Completed' });
      const detail = applyCrmNames(await journey.detail('lead', 'l1', await actor(SE)));
      expect(detail.nextStep).toEqual({ text: 'Send the outline', dueAt: day('29'), overdue: true, owner: { id: SE, name: SE } });
    });

    it('has no next step when no follow-up is open', async () => {
      await lead('l1');
      expect((await journey.detail('lead', 'l1', await actor(SE))).nextStep).toBeNull();
    });

    it('is one timeline, newest first, without repeating what a stage already says', async () => {
      await lead('l1'); await requirement('r1', 'l1');
      await prisma.leadActivity.create({ data: { leadId: 'l1', activityType: 'Lead Created', occurredAt: day('01'), createdById: SE } });
      await prisma.leadActivity.create({ data: { leadId: 'l1', activityType: 'Call', comment: 'Asked for dates', occurredAt: day('05'), createdById: SE } });
      await prisma.salesCrmRequirementActivity.create({ data: { requirementId: 'r1', activityType: 'NOTE', comment: 'Two batches', occurredAt: day('09'), createdById: SE } });
      const detail = await journey.detail('requirement', 'r1', await actor(SE));
      expect(detail.timeline.map((e) => [e.title, e.at])).toEqual([['NOTE', day('09')], ['REQUIREMENT', day('08')], ['Call', day('05')], ['LEAD', day('01')]]);
    });

    it('does not show the lead log to a person who has only the requirement', async () => {
      await lead('l1', { ownerId: ADM, createdById: ADM }); await requirement('r1', 'l1', { ownerId: SE });
      await prisma.leadActivity.create({ data: { leadId: 'l1', activityType: 'Call', comment: 'Private words', occurredAt: day('05'), createdById: ADM } });
      expect(JSON.stringify(await journey.detail('requirement', 'r1', await actor(SE)))).not.toContain('Private words');
    });
  });
});
