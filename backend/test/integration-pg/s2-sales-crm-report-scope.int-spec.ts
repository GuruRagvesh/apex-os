/**
 * Sales Reports for everyone (owner, 23 Dec 2026): what each person sees, with the real entitlement, scope and report services against
 * PostgreSQL. Names, companies and ids are synthetic.
 *
 * Department SD (Sales): MGR manager · TLD Team Lead with an Admin-set DEPARTMENT scope · TLT Team Lead who leads team T · TLN Team Lead
 * with no team · E1, E2 employees (E1 is in team T) · NEW employee with no leads. Department CT: E3 employee.
 * TLR is a new Team Lead with no Team and no CRM functions, named as E4's reporting manager. MGC manages CT. LEFT is a former SD employee, removed from the CRM. MGN is a Manager with no department. ADM and SUP are the Admin and Super Admin.
 *
 * Leads (owner): d1 E1 · d2 E2 · d3 MGR · d4 TLT · d5 E3 (CT) · d6 a former CRM owner with no account (SD) · d7 MGN. d1 was created by MGR and first owned by E2.
 * Work on d1: a call by E1, calls by MGR, SUP, MGC and LEFT, a call by a former CRM user with no account, and a stage change by E2 while E2 owned it.
 */
import { ForbiddenException } from '@nestjs/common';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { SalesAccessService } from '../../src/common/services/sales-access.service';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { AnalyticsService } from '../../src/modules/business/sales-crm/analytics/analytics.service';
import { LeadReportsService } from '../../src/modules/business/sales-crm/dashboard/lead-reports.service';
import { TeamDashboardService } from '../../src/modules/business/sales-crm/dashboard/team-dashboard.service';
import { LeadAccessPolicy } from '../../src/modules/business/sales-crm/leads/lead-access.policy';
import { PrismaService } from '../../src/prisma/prisma.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const u = (key: string) => `u-s2-${key}`;
const at = (day: string) => new Date(`${day}T10:00:00.000+05:30`);
const LEVELS: Record<string, number> = { SUPER_ADMIN: 0, ADMIN: 1, MANAGER: 2, TEAM_LEAD: 3, EMPLOYEE: 4 };
const PEOPLE: Array<[key: string, role: string, department: string | null]> = [
  ['sup', 'SUPER_ADMIN', null], ['adm', 'ADMIN', null], ['mgr', 'MANAGER', 'sd'], ['mgn', 'MANAGER', null], ['mgc', 'MANAGER', 'ct'], ['tld', 'TEAM_LEAD', 'sd'],
  ['tlt', 'TEAM_LEAD', 'sd'], ['tln', 'TEAM_LEAD', 'sd'], ['e1', 'EMPLOYEE', 'sd'], ['e2', 'EMPLOYEE', 'sd'], ['e3', 'EMPLOYEE', 'ct'], ['new', 'EMPLOYEE', 'sd'], ['left', 'EMPLOYEE', 'sd'], ['tlr', 'TEAM_LEAD', 'sd'], ['e4', 'EMPLOYEE', 'sd'],
];
const LEAD_REPORTS = ['follow-up-analysis', 'leads-no-contact', 'stage-changes', 'duplicates', 'leads-no-information', 'sources', 'first-contact', 'leads-no-task', 'activity', 'new-leads'];

describe('S2 Sales Reports: each person sees their own scope (PostgreSQL)', () => {
  let prisma: PrismaService;
  let reports: LeadReportsService;
  let team: TeamDashboardService;
  let authz: SalesCrmAuthorizationService;
  let access: SalesAccessService;
  let policy: LeadAccessPolicy;

  /** The person as a signed-in request carries them: the role from the database and the entitlement the guard evaluates. */
  const as = async (key: string): Promise<any> => {
    const row = await prisma.user.findUniqueOrThrow({ where: { id: u(key) }, include: { role: true } });
    return { ...row, salesCrmEntitlement: await authz.snapshot(u(key)) };
  };

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    const tva: any = { now: () => new Date(), companyTimezone: () => 'Asia/Kolkata', financialYearStartMonth: () => 4 };
    const roles = new AccessPolicyService(prisma);
    access = new SalesAccessService(prisma, roles);
    policy = new LeadAccessPolicy(roles);
    const analytics = new AnalyticsService(prisma, access, {} as any, policy);
    authz = new SalesCrmAuthorizationService(prisma, tva, {} as any, {} as any);
    reports = new LeadReportsService(prisma, access, analytics, tva, policy);
    team = new TeamDashboardService(prisma, access, analytics, tva, reports);

    await prisma.$executeRawUnsafe('TRUNCATE TABLE sales_leads, teams, users, roles, departments RESTART IDENTITY CASCADE');
    for (const [name, level] of Object.entries(LEVELS)) await prisma.role.create({ data: { id: `r-s2-${name}`, name, level } as any });
    for (const id of ['sd', 'ct']) await prisma.department.create({ data: { id: `d-s2-${id}`, name: `S2 ${id}`, salesCrmDefaultAccess: true } as any });
    for (const [key, role, department] of PEOPLE) {
      await prisma.user.create({ data: { id: u(key), roleId: `r-s2-${role}`, departmentId: department ? `d-s2-${department}` : null, name: `S2 ${key}`, email: `${u(key)}@integration.invalid`, reportingManager: key === 'e4' ? 's2 TLR' : null, password: 'x' } as any });
      await prisma.salesCrmMember.create({ data: { userId: u(key), state: key === 'left' ? 'REMOVED' : 'ACTIVE' } as any });
    }
    await prisma.salesCrmAccessProfile.create({ data: { userId: u('mgn'), mode: 'GRANT', reason: 'test', createdById: u('adm'), updatedById: u('adm') } as any });
    // An Admin widened this Team Lead to the whole department by hand (as for the Sales & Delivery Team Lead).
    await prisma.salesCrmAccessProfile.create({ data: { userId: u('tld'), mode: 'GRANT', scopeLevel: 'DEPARTMENT', reason: 'test', createdById: u('adm'), updatedById: u('adm'), scopeDepartments: { create: [{ departmentId: 'd-s2-sd' }] } } as any });
    await prisma.team.create({ data: { id: 't-s2', name: 'S2 team', departmentId: 'd-s2-sd', teamLeadId: u('tlt') } as any });
    await prisma.teamMember.create({ data: { teamId: 't-s2', userId: u('e1') } as any });

    const lead = (id: string, owner: string | null, department: string | null, createdBy = owner) => prisma.lead.create({
      data: { id, company: `Company ${id}`, poc: `Person ${id}`, email: '', leadStage: id === 'd1' ? 'Cold' : 'Created', leadSource: 'Website', ownerId: owner ? u(owner) : null, legacyOwnerId: owner ? null : 'former-owner', createdById: createdBy ? u(createdBy) : null, departmentId: department ? `d-s2-${department}` : null, createdAt: at('2026-11-10') } as any,
    });
    await lead('d1', 'e1', 'sd', 'mgr');
    await lead('d2', 'e2', 'sd');
    await lead('d3', 'mgr', 'sd');
    await lead('d4', 'tlt', 'sd');
    await lead('d5', 'e3', 'ct');
    await lead('d6', null, 'sd');
    await lead('d7', 'mgn', null);
    await lead('d8', 'e4', 'sd');
    const act = (id: string, by: string | null, day: string, extra: Record<string, unknown> = {}) => prisma.leadActivity.create({ data: { id, leadId: 'd1', activityType: 'Call', occurredAt: at(day), createdById: by ? u(by) : null, legacyCreatedById: by ? null : 'former-author', ...extra } as any });
    await act('c1', 'e1', '2026-11-20');
    await act('c2', 'mgr', '2026-11-21');
    await act('c3', null, '2026-11-22');
    await act('c4', 'sup', '2026-11-23');
    await act('c5', 'mgc', '2026-11-24');
    await act('c6', 'left', '2026-11-19');
    await act('s1', 'e2', '2026-11-12', { activityType: 'Stage Change', previousStage: 'Created', newStage: 'Cold' });
    await prisma.salesCrmLeadOwnershipHistory.create({ data: { leadId: 'd1', previousOwnerId: u('e2'), newOwnerId: u('e1'), reason: 'Reassigned', changedById: u('mgr'), changedAt: at('2026-11-15') } as any });
  });

  afterAll(async () => { await prisma?.$disconnect(); });

  const build = async (key: string, slug: string, filters: Record<string, unknown> = {}) => reports.build(slug, filters as any, await as(key)) as Promise<any>;
  const leadsOf = async (key: string) => {
    const result: any = await reports.records('leads-no-contact', { filters: { status: 'all' } as any, metric: 'all' }, await as(key));
    return result.records.map((row: any) => row.leadId).sort();
  };
  const peopleOf = async (key: string) => (await reports.options(await as(key))).people.map((person: any) => person.id.replace('u-s2-', '')).sort();

  it.each([
    ['e1', ['e1'], ['d1']],                                         // nobody under them: only their own
    ['e3', ['e3'], ['d5']],
    ['new', ['new'], []],                                           // no leads at all: empty, not refused
    ['tln', ['tln'], []],                                           // a Team Lead who leads no team
    ['mgn', ['mgn'], ['d7']],                                       // a Manager with no department
    ['tlr', ['e4', 'tlr'], ['d8']],                                 // no Team yet: the people who report to them
    ['tlt', ['e1', 'tlt'], ['d1', 'd4']],                           // their team
    ['tld', ['e1', 'e2', 'e4', 'new', 'tld'], ['d1', 'd2', 'd6', 'd8']],        // the department, but never the Manager or another Team Lead
    ['mgr', ['e1', 'e2', 'e4', 'mgr', 'new', 'tld', 'tln', 'tlr', 'tlt'], ['d1', 'd2', 'd3', 'd4', 'd6', 'd8']], // not the other department
    ['adm', ['adm', 'e1', 'e2', 'e3', 'e4', 'mgc', 'mgn', 'mgr', 'new', 'tld', 'tln', 'tlr', 'tlt'], ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8']],
  ])('%s sees the people and leads of their scope only', async (key, people, leads) => {
    expect(await peopleOf(key)).toEqual(people);
    expect(await leadsOf(key)).toEqual(leads);
  });

  it('every report answers a person with no leads and nobody under them with an empty result', async () => {
    for (const slug of LEAD_REPORTS) expect(await build('new', slug)).toMatchObject({ report: slug, scopeLevel: 'OWN' });
    for (const slug of ['pipeline', 'follow-ups']) {
      const result: any = await team.report(slug, { datePreset: 'today' } as any, await as('new'));
      expect(result.scopeLevel).toBe('OWN');
      expect(Object.values(result.summary).every((value) => value === 0)).toBe(true);
    }
    expect((await team.options(await as('new'), 'dashboard.reports.view')).people).toHaveLength(1);
  });

  it('another person\'s id in a filter is refused, on the build and on the records behind it', async () => {
    for (const filters of [{ ownerIds: [u('e2')] }, { personIds: [u('mgr')] }]) {
      await expect(build('e1', 'activity', filters)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(reports.records('activity', { filters: filters as any, metric: 'all' }, await as('e1'))).rejects.toBeInstanceOf(ForbiddenException);
    }
    await expect(team.report('pipeline', { personId: u('e2') } as any, await as('e1'))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('work by a Manager or a former owner on an employee\'s lead is not shown to the employee; work with no known person still counts', async () => {
    const activity = await build('e1', 'activity', { activityTypes: ['Call'] });
    expect(activity.records.map((row: any) => row.key).sort()).toEqual(['none', u('e1')].sort());
    expect(activity.totals.activities).toBe(2);
    const popup: any = await reports.records('activity', { filters: { activityTypes: ['Call'] } as any, metric: 'all' }, await as('e1'));
    expect(popup.records.map((row: any) => row.id).sort()).toEqual(['c1', 'c3']);

    // The stage change happened while E2 owned the lead, and the Manager created it: neither gets a row.
    expect((await build('e1', 'stage-changes')).rows.map((row: any) => row.key)).toEqual([u('e1')]);
    expect((await build('e1', 'follow-up-analysis')).rows.map((row: any) => row.personId)).toEqual([u('e1')]);
    // Asking for the hidden row by hand returns nothing.
    const probe: any = await reports.records('activity', { filters: {} as any, metric: 'all', row: u('mgr') }, await as('e1'));
    expect(probe.total).toBe(0);
  });

  it('a Manager\'s report leaves out the Super Admin and another department\'s Manager who worked on their leads; an Admin\'s does not', async () => {
    const keys = async (who: string) => (await build(who, 'activity', { activityTypes: ['Call'] })).records.map((row: any) => row.key).sort();
    // A junior who left the CRM keeps their history in the reports of the Manager and of the Team Lead over the department.
    expect(await keys('mgr')).toEqual(['none', u('e1'), u('left'), u('mgr')].sort());
    expect(await keys('tld')).toEqual(['none', u('e1'), u('left')].sort());
    expect(await keys('tlt')).toEqual(['none', u('e1')].sort());
    expect(await keys('adm')).toEqual(['none', u('e1'), u('left'), u('mgc'), u('mgr'), u('sup')].sort());
    // Asking for the hidden row by hand returns nothing.
    for (const hidden of ['sup', 'mgc']) {
      const probe: any = await reports.records('activity', { filters: {} as any, metric: 'all', row: u(hidden) }, await as('mgr'));
      expect(probe.total).toBe(0);
    }
  });

  it('a Team Lead, a new one too, sees the full details of their own team\'s leads and of no other lead', async () => {
    const all = await prisma.lead.findMany({ orderBy: { id: 'asc' } });
    const open = async (key: string) => { const user = await as(key); return all.filter((row) => policy.canViewContact(row, user) && policy.canViewActivitySensitive(row, user)).map((row) => row.id); };
    expect(await open('tlr')).toEqual(['d8']);
    expect(await open('tlt')).toEqual(['d1', 'd4']);
    expect(await open('tld')).toEqual(['d1', 'd2', 'd6', 'd8']); // not d3 (their Manager) or d4 (another Team Lead)
    expect(await open('tln')).toEqual([]);
    expect(await open('e1')).toEqual(['d1']);
    expect((await as('tlr')).salesCrmEntitlement.actions).toContain('leads.view');

    // Searching by a contact detail finds the team's leads only.
    await prisma.lead.updateMany({ data: { phone: '+919812345678' } });
    const found = async (key: string) => (await prisma.lead.findMany({ where: await access.buildLeadReadWhereForUser({ search: '9812345678' }, await as(key)), orderBy: { id: 'asc' } })).map((row) => row.id);
    expect(await found('tlr')).toEqual(['d8']);
    expect(await found('tlt')).toEqual(['d1', 'd4']);

    // A second active person with the Team Lead's name makes the reporting line ambiguous, so it is not followed.
    await prisma.user.update({ where: { id: u('new') }, data: { name: 'S2 tlr' } });
    expect(await open('tlr')).toEqual([]);
    await prisma.user.update({ where: { id: u('new') }, data: { name: 'S2 new' } });
  });

  it('the team Dashboard stays closed to an employee', async () => {
    await expect(team.dashboard({} as any, await as('e1'))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(team.options(await as('e1'))).rejects.toBeInstanceOf(ForbiddenException);
  });
});
