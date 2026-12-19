/**
 * The six Sales CRM lead reports (2026-12-08) against real PostgreSQL. Names, companies and ids are synthetic.
 *
 * People: ADM admin · MGR manager · A "Ira Creator" · B "Bo Owner" · C "Cy Other".
 *
 * Leads (poc · company · creator → owner · current stage · source · created, IST):
 *   l1 "Asha Rao" · Acme Corp      · A → B · Level 1 · Website, Referral · 10 Nov 10:00   complete record
 *   l2 " asha  RAO " · " acme  corp " · A → C · Cold    · Website           · 30 Nov 23:30   missing Email, Location, Designation, Company Size
 *   l3 (no POC)   · Beta           · B → B · Created · (none)            ·  1 Dec 00:30   missing Phone, Lead Source, Designation, Company Size
 *   l4 "Chen"     · Gamma          · C → A · Level 1 · Referral          ·  1 Oct         missing Designation, Company Size (two: does not qualify)
 *   l5 "Zed"      · ACME CORP      · archived: never counted anywhere
 * Phones: l1 phone "+91 98765 43210", l2 alternate "919876543210", l4 indexed alternate "+919876543210" (phone index only) → one phone group of three.
 *
 * Follow-ups: l1 Call Completed (12 Nov) + Follow-up Pending · l2 Follow-up Pending only · l3 none · l4 Meeting Completed (5 Oct).
 * Manual activities: l1 Call by C (11 Nov), Call by B (12 Nov) · l4 Call by A (2 Oct).
 * Stage changes (genuine unless noted):
 *   l1 Created→Cold 10 Nov 11:00 (owner then A) · Cold→Level 1 20 Nov (owner B) · Level 1→Level 1 21 Nov (unchanged save: ignored)
 *      owner trail: A → B on 15 Nov, written both as a history row and an "Owner Changed" activity (one change, kept once)
 *   l2 Created→Cold 1 Dec · Cold→Created 2 Dec · Created→Cold 3 Dec (repeats count separately; no owner change: owner C)
 *   l3 (none)→Cold 19 Oct (no previous stage: ignored) · Cold→Created 20 Oct, before an owner change from an unknown legacy id → Not recorded
 */
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { LeadAccessPolicy } from '../../src/modules/business/sales-crm/leads/lead-access.policy';
import { LeadReportsService } from '../../src/modules/business/sales-crm/dashboard/lead-reports.service';
import { ACTIVITY_KINDS, REPORT_ACTIVITY_TYPES } from '../../src/modules/business/sales-crm/dashboard/lead-reports-rules';
import { LeadMergeService } from '../../src/modules/business/sales-crm/dashboard/lead-merge.service';
import { AnalyticsService } from '../../src/modules/business/sales-crm/analytics/analytics.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const u = (key: string) => `u-s1-${key}`;
const ist = (date: string, hhmm = '10:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const REPORT_ACTIONS = ['crm.workspace.open', 'dashboard.analytics.view', 'dashboard.reports.view', 'dashboard.export'];
const viewer = (key: string, role: string, actions = REPORT_ACTIONS) => ({ id: u(key), role: { name: role }, salesCrmEntitlement: { actions } });
const ADMIN = viewer('adm', 'ADMIN');
const MANAGER = viewer('mgr', 'MANAGER');
const PEOPLE = [
  { id: u('a'), name: 'Ira Creator' },
  { id: u('b'), name: 'Bo Owner' },
  { id: u('c'), name: 'Cy Other' },
];

describe('S1 Sales CRM lead reports (PostgreSQL)', () => {
  let prisma: PrismaService;
  let reports: LeadReportsService;
  let merge: LeadMergeService;
  /** Lead scope per viewer: the Admin sees every active lead, the Manager only leads owned by B or C. */
  const scopeFor = (user: any) => (user.id === u('mgr') ? { deletedAt: null, ownerId: { in: [u('b'), u('c')] } } : { deletedAt: null });
  const audit = { record: jest.fn(async () => undefined) };
  const removed: string[] = [];

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    const access = { buildLeadWhereForUser: async (_where: unknown, user: any) => scopeFor(user) };
    const analytics = { scopePeople: async () => ({ level: 'ORGANIZATION', people: PEOPLE }) };
    const tva = { financialYearStartMonth: () => 4 };
    const policy = new LeadAccessPolicy({ isAdmin: (user: any) => ['ADMIN', 'SUPER_ADMIN'].includes(user?.role?.name) } as any);
    reports = new LeadReportsService(prisma, access as any, analytics as any, tva as any, policy);
    const events = { record: async () => [], deliverAfterCommit: jest.fn() };
    const leads = { remove: async (id: string) => { removed.push(id); await prisma.lead.update({ where: { id }, data: { deletedAt: new Date() } }); } };
    merge = new LeadMergeService(prisma, reports, policy, audit as any, events as any, leads as any);

    await prisma.$executeRawUnsafe('TRUNCATE TABLE sales_leads, users, roles, departments RESTART IDENTITY CASCADE');
    const roles: Record<string, string> = {};
    for (const [name, level] of [['ADMIN', 1], ['MANAGER', 2], ['EMPLOYEE', 4]] as const) roles[name] = (await prisma.role.create({ data: { id: `r-s1-${name}`, name, level } as any })).id;
    for (const [key, name, role] of [['adm', 'S1 Admin', 'ADMIN'], ['mgr', 'S1 Manager', 'MANAGER'], ['a', 'Ira Creator', 'EMPLOYEE'], ['b', 'Bo Owner', 'EMPLOYEE'], ['c', 'Cy Other', 'EMPLOYEE']]) {
      await prisma.user.create({ data: { id: u(key), roleId: roles[role], name, email: `${u(key)}@integration.invalid`, password: 'x' } as any });
    }
    const lead = (id: string, data: Record<string, unknown>) => prisma.lead.create({ data: { id, company: 'x', poc: '', email: '', ...data } as any });
    await lead('l1', { poc: 'Asha Rao', company: 'Acme Corp', createdById: u('a'), ownerId: u('b'), leadStage: 'Level 1', leadSource: 'Website, Referral', phone: '+91 98765 43210', email: 'asha@acme.test', location: 'Pune', designation: 'CTO', companySize: '50-200', score: 72, createdAt: ist('2026-11-10') });
    await lead('l2', { poc: ' asha  RAO ', company: ' acme  corp ', createdById: u('a'), ownerId: u('c'), leadStage: 'Cold', leadSource: 'Website', alternatePhone: '919876543210', createdAt: ist('2026-11-30', '23:30') });
    await lead('l3', { poc: '', company: 'Beta', createdById: u('b'), ownerId: u('b'), leadStage: 'Created', email: 'x@beta.test', linkedin: 'https://www.linkedin.com/in/s1-beta/', location: 'Delhi', createdAt: ist('2026-12-01', '00:30') });
    await lead('l4', { poc: 'Chen', company: 'Gamma', createdById: u('c'), ownerId: u('a'), leadStage: 'Level 1', leadSource: 'Referral', phone: '022 5555 1111', email: 'c@g.test', location: 'Goa', createdAt: ist('2026-10-01') });
    await lead('l5', { poc: 'Zed', company: 'ACME CORP', createdById: u('a'), ownerId: u('b'), phone: '+91 98765 43210', deletedAt: new Date(), createdAt: ist('2026-11-01') });
    await prisma.salesCrmLeadPhone.create({ data: { leadId: 'l4', type: 'ALTERNATE', normalizedPhone: '+919876543210' } as any });

    const fu = (id: string, leadId: string, type: string, status: string, completedAt?: Date) =>
      prisma.followUp.create({ data: { id, leadId, type, status, followupDate: '2026-11-12', completedAt: completedAt ?? null, createdById: u('b') } as any });
    await fu('f1', 'l1', 'Call', 'Completed', ist('2026-11-12'));
    await fu('f2', 'l1', 'Follow-up', 'Pending');
    await fu('f3', 'l2', 'Follow-up', 'Pending');
    await fu('f4', 'l4', 'Meeting', 'Completed', ist('2026-10-05'));

    const act = (id: string, leadId: string, activityType: string, occurredAt: Date, extra: Record<string, unknown> = {}) =>
      prisma.leadActivity.create({ data: { id, leadId, activityType, occurredAt, ...extra } as any });
    await act('a1', 'l1', 'Call', ist('2026-11-11'), { createdById: u('c') });
    await act('a2', 'l1', 'Call', ist('2026-11-12'), { createdById: u('b') });
    await act('a3', 'l4', 'Call', ist('2026-10-02'), { createdById: u('a') });
    await act('s1', 'l1', 'Stage Change', ist('2026-11-10', '11:00'), { previousStage: 'Created', newStage: 'Cold', createdById: u('a') });
    await act('s2', 'l1', 'Stage Change', ist('2026-11-20'), { previousStage: 'Cold', newStage: 'Level 1', createdById: u('b') });
    await act('s3', 'l1', 'Stage Change', ist('2026-11-21'), { previousStage: 'Level 1', newStage: 'Level 1', createdById: u('b') });
    await act('s4', 'l2', 'Stage Change', ist('2026-12-01', '12:00'), { previousStage: 'Created', newStage: 'Cold', createdById: u('c') });
    await act('s5', 'l2', 'Status Changed', ist('2026-12-02'), { previousStage: 'Cold', newStage: 'Created', createdById: u('c') });
    await act('s6', 'l2', 'Stage Change', ist('2026-12-03'), { previousStage: 'Created', newStage: 'Cold', createdById: u('adm') });
    await act('s7', 'l3', 'Stage Change', ist('2026-10-19'), { previousStage: null, newStage: 'Cold', legacyCreatedById: 'legacy-user' });
    await act('s8', 'l3', 'Stage Change', ist('2026-10-20'), { previousStage: 'Cold', newStage: 'Created', createdById: u('b') });
    await act('o1', 'l1', 'Owner Changed', ist('2026-11-15'), { message: `Owner changed from ${u('a')} to ${u('b')}`, createdById: u('adm') });
    await prisma.salesCrmLeadOwnershipHistory.create({ data: { leadId: 'l1', previousOwnerId: u('a'), newOwnerId: u('b'), reason: 'Reassigned', changedById: u('adm'), changedAt: ist('2026-11-15') } as any });
    await act('o2', 'l3', 'Owner Changed', ist('2026-11-01'), { message: `Owner changed from 0f5e2a6c-legacy to ${u('b')}`, legacyCreatedById: 'legacy-user' });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  const build = (slug: string, filters: Record<string, unknown>, user: any = ADMIN) => reports.build(slug, filters as any, user) as Promise<any>;
  const records = (slug: string, filters: Record<string, unknown>, metric: string, extra: Record<string, unknown> = {}, user: any = ADMIN) =>
    reports.records(slug, { filters: filters as any, metric, ...extra }, user) as Promise<any>;

  describe('permissions', () => {
    it('refuses a viewer without the reports action, before reading anything', async () => {
      const employee = viewer('a', 'EMPLOYEE', ['crm.workspace.open', 'dashboard.analytics.view']);
      await expect(build('sources', {}, employee)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(records('sources', {}, 'source', {}, employee)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('refuses a person filter outside the evaluated scope', async () => {
      await expect(build('stage-changes', { ownerIds: ['u-someone-else'] })).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('counts only leads inside the viewer scope (the Manager sees leads owned by B and C)', async () => {
      const result = await build('follow-up-analysis', {}, MANAGER);
      expect(result.totals.totalLeads).toBe(3);
      const popup = await records('follow-up-analysis', {}, 'totalLeads', {}, MANAGER);
      expect(popup.records.map((r: any) => r.leadId).sort()).toEqual(['l1', 'l2', 'l3']);
    });
  });

  describe('Lead Follow-up Analysis by User', () => {
    it('attributes leads and activities to the creator, not the owner or the performer; email is unavailable, never zero', async () => {
      const result = await build('follow-up-analysis', {});
      const row = (name: string) => result.rows.find((r: any) => r.name === name);
      expect(row('Ira Creator')).toMatchObject({ totalLeads: 2, leadsWithActivity: 1, activities: 2, notContacted: 1, leadsContactedByEmail: null, emails: null });
      expect(row('Bo Owner')).toMatchObject({ totalLeads: 1, leadsWithActivity: 0, activities: 0, notContacted: 1 });
      expect(row('Cy Other')).toMatchObject({ totalLeads: 1, leadsWithActivity: 1, activities: 1, notContacted: 0 });
      expect(result.totals).toMatchObject({ totalLeads: 4, activities: 3, notContacted: 2, emails: null });
      expect(result.email.available).toBe(false);
    });

    it('popups list exactly the clicked count: distinct leads, individual activities with their performer', async () => {
      const acts = await records('follow-up-analysis', {}, 'activities', { row: u('a') });
      expect(acts.kind).toBe('activities');
      expect(acts.total).toBe(2);
      expect(acts.records.map((r: any) => r.performedBy).sort()).toEqual(['Bo Owner', 'Cy Other']);
      expect(acts.records.every((r: any) => r.lead === 'Asha Rao')).toBe(true);
      const notContacted = await records('follow-up-analysis', {}, 'notContacted');
      expect(notContacted.records.map((r: any) => r.leadId).sort()).toEqual(['l2', 'l3']);
      const withActivity = await records('follow-up-analysis', {}, 'leadsWithActivity');
      expect(withActivity.total).toBe(2);
    });

    it('applies the creation period to the cohort in the company zone, and the activity period to activities and completions', async () => {
      const november = await build('follow-up-analysis', { created: { preset: 'custom', from: '2026-11-01', to: '2026-11-30' } });
      expect(november.totals.totalLeads).toBe(2); // l1 and l2 (30 Nov 23:30 IST); l3 is 1 Dec 00:30 IST
      const lastDay = await build('follow-up-analysis', { created: { preset: 'custom', from: '2026-11-30', to: '2026-11-30' } });
      expect(lastDay.totals.totalLeads).toBe(1); // l2, 30 Nov 23:30 IST
      const lateActivity = await build('follow-up-analysis', { activity: { preset: 'custom', from: '2026-11-12', to: '2026-11-30' } });
      const ira = lateActivity.rows.find((r: any) => r.name === 'Ira Creator');
      expect(ira).toMatchObject({ activities: 1, notContacted: 1 }); // the 12 Nov completion is inside the period
      const outside = await build('follow-up-analysis', { activity: { preset: 'custom', from: '2026-11-13', to: '2026-11-30' } });
      expect(outside.rows.find((r: any) => r.name === 'Ira Creator')).toMatchObject({ activities: 0, notContacted: 2 });
    });

    it('filters by person, stage and activity type together', async () => {
      const result = await build('follow-up-analysis', { personIds: [u('a')], stages: ['Level 1'], activityTypes: ['Call'] });
      expect(result.rows).toHaveLength(1);
      expect(result.rows[0]).toMatchObject({ name: 'Ira Creator', totalLeads: 1, activities: 2, notContacted: 0 });
    });
  });

  describe('every report shows every saved lead (owner 2026-12-19)', () => {
    // l1 and l2 hold one phone number and were saved before repeats were refused: both stay. l3 has no phone (a LinkedIn lead). l5 is archived.
    it.each([
      ['new-leads', {}, (r: any) => r.totals.leads, 'leads'],
      ['leads-no-contact', { status: 'all' }, (r: any) => r.counts.all, 'all'],
      ['follow-up-analysis', {}, (r: any) => r.totals.totalLeads, 'totalLeads'],
      ['first-contact', { contact: 'last' }, (r: any) => r.totals.leads, 'leads'],
      ['activity', {}, (r: any) => r.totals.leads, 'leads'],
      ['stage-changes', {}, (r: any) => r.totals.leads, 'leads'],
    ])('%s', async (slug, filters, count, metric) => {
      const result = await build(slug, filters);
      expect(count(result)).toBe(4);
      const popup = await records(slug, filters, metric);
      expect(popup.total).toBe(4);
      expect(popup.records.map((r: any) => r.leadId).sort()).toEqual(['l1', 'l2', 'l3', 'l4']);
    });

    it('sources and incomplete information list both l1 and l2', async () => {
      expect((await build('sources', {})).totals.distinctLeads).toBe(4);
      const missing = await build('leads-no-information', { created: { preset: 'custom', from: '2026-11-01', to: '2026-11-30' } });
      expect(missing.records.map((r: any) => r.leadId).sort()).toEqual(['l1', 'l2']);
    });
  });

  describe('Leads with No Contact', () => {
    it('shows Not Contacted by default: no follow-ups, or only pending ones', async () => {
      const result = await build('leads-no-contact', {});
      expect(result.counts).toEqual({ notContacted: 2, contacted: 2, all: 4 });
      expect(result.records.map((r: any) => [r.leadId, r.lead, r.status])).toEqual([['l2', 'asha RAO', 'Not Contacted'], ['l3', 'POC not recorded', 'Not Contacted']]);
    });

    it('Activity Type restricts the qualifying Done follow-ups; completions count across all time', async () => {
      const result = await build('leads-no-contact', { activityTypes: ['Call'], status: 'all' });
      expect(result.counts).toEqual({ notContacted: 3, contacted: 1, all: 4 });
    });

    it('sorts by POC A-Z and Z-A; the stage cell carries the last genuine change and last manual activity', async () => {
      const asc = await build('leads-no-contact', { status: 'all', sort: 'asc' });
      expect(asc.records.map((r: any) => r.lead)).toEqual(['asha RAO', 'Asha Rao', 'Chen', 'POC not recorded']); // l2's POC is stored as ' asha  RAO ' (two spaces sort first)
      const desc = await build('leads-no-contact', { status: 'all', sort: 'desc' });
      expect(desc.records.map((r: any) => r.lead)).toEqual(['Chen', 'Asha Rao', 'asha RAO', 'POC not recorded']);
      const asha = asc.records.find((r: any) => r.leadId === 'l1');
      expect(asha.lastStageChangeAt).toBe(ist('2026-11-20').toISOString()); // the unchanged save on 21 Nov is ignored
      expect(asha.lastActivityAt).toBe(ist('2026-11-21').toISOString()); // the newest activity of any kind, stage changes too (owner 2026-12-09)
      expect(asha.source).toBe('Website, Referral');
    });

    it('owner and stage filters work together, and the popup equals the count', async () => {
      const result = await build('leads-no-contact', { ownerIds: [u('b')], stages: ['Created', 'Level 1'], status: 'all' });
      expect(result.counts).toEqual({ notContacted: 1, contacted: 1, all: 2 });
      const popup = await records('leads-no-contact', { ownerIds: [u('b')], stages: ['Created', 'Level 1'] }, 'contacted');
      expect(popup.total).toBe(1);
      expect(popup.records[0]).toMatchObject({ leadId: 'l1', lead: 'Asha Rao', owner: 'Bo Owner', stage: 'Level 1' });
    });
  });

  describe('Lead Stage Change Report', () => {
    // Owner 2026-12-09: a lead's creation is its first stage change (into Created) and is part of Total Stage Change. Lead counts every
    // saved lead with an entry: l1 and l2 (one phone number) both count, and so does l3, which has no phone (owner 2026-12-19).
    const ALL = { activity: { preset: 'all-time' } };
    const shape = (r: any) => [r.label, r.leads, r.changes, r.created, r.stages.map((s: any) => `${s.stage} ${s.count}`).join(', ')];

    it('counts creations with the stage changes, per owner at the time; Lead counts every saved lead', async () => {
      const result = await build('stage-changes', ALL);
      expect(result.rows.map(shape)).toEqual([
        ['Cy Other', 1, 4, 2, 'Cold 2'], // most changes first
        // Owner 2026-12-14: no "Not recorded" row. l3's move back into Created, made before an owner change from an unknown legacy
        // id, is credited to the lead's current owner (Bo).
        ['Bo Owner', 2, 3, 2, 'Level 1 1'],
        ['Ira Creator', 2, 3, 2, 'Cold 1'],
      ]);
      expect(result.totals).toEqual({ leads: 4, changes: 10, created: 6, stages: [{ stage: 'Cold', count: 3 }, { stage: 'Level 1', count: 1 }] });
      // Created has its own column and is left out of the chips: Created + the chips = Total Stage Change.
      for (const row of [...result.rows, result.totals]) {
        expect(row.stages.some((s: any) => s.stage === 'Created')).toBe(false);
        expect(row.created + row.stages.reduce((sum: number, s: any) => sum + s.count, 0)).toBe(row.changes);
      }
      for (const row of result.rows) expect(row.changes).toBeGreaterThanOrEqual(row.created);
    });

    it('ascending puts the fewest changes first', async () => {
      const result = await build('stage-changes', { ...ALL, sort: 'asc' });
      expect(result.rows.map((r: any) => r.label)).toEqual(['Bo Owner', 'Ira Creator', 'Cy Other']);
    });

    it('Date Range keeps the creations and changes made in the period and judges each lead by its stage at the end of it', async () => {
      const dec = await build('stage-changes', { activity: { preset: 'custom', from: '2026-12-01', to: '2026-12-03' } });
      expect(dec.totals).toMatchObject({ leads: 2, changes: 4, created: 2 });
      // At the end of 2 Dec, l2 was at Created (moved back on 2 Dec) and l3 too, so From Created To Created keeps both.
      const created = await build('stage-changes', { activity: { preset: 'custom', from: '2026-12-01', to: '2026-12-02' }, stageFrom: ['Created'], stageTo: ['Created'] });
      expect(created.totals).toMatchObject({ leads: 2, changes: 3, created: 2 });
    });

    it('Stage From → To keeps every stage between them; Lead Created narrows the creations; Source narrows the leads', async () => {
      const range = await build('stage-changes', { ...ALL, stageFrom: ['Cold'], stageTo: ['Level 1'] });
      expect(range.totals).toMatchObject({ leads: 3, changes: 8, created: 4 });
      const dec1 = await build('stage-changes', { ...ALL, created: { preset: 'custom', from: '2026-12-01', to: '2026-12-01' } });
      expect(dec1.totals).toMatchObject({ created: 1, changes: 5 }); // moves back into Created outside the Lead Created period drop out too
      const referral = await build('stage-changes', { ...ALL, sources: ['Referral'] });
      expect(referral.totals).toMatchObject({ leads: 2, changes: 4, created: 2 });
    });

    it('Lead Owner filters on the owner at the time; popups list the events, unique leads, a stage and the creations', async () => {
      const notRecorded = await build('stage-changes', { ...ALL, ownerIds: ['none'] });
      expect(notRecorded.totals).toMatchObject({ changes: 0, leads: 0 }); // nothing is left without an owner (owner 2026-12-14)
      const events = await records('stage-changes', ALL, 'changes', { row: u('c') });
      expect(events.kind).toBe('stage-changes');
      expect(events.total).toBe(4);
      expect(events.records.map((r: any) => r.changedBy).sort()).toEqual(['Cy Other', 'Cy Other', 'Ira Creator', 'S1 Admin']);
      expect(events.records.every((r: any) => r.ownerAtTransition === 'Cy Other' && r.currentStage === 'Cold')).toBe(true);
      expect(events.records.find((r: any) => r.newStage === 'Created' && r.previousStage === '')).toBeTruthy();
      expect((await records('stage-changes', ALL, 'leads', { row: u('c') })).total).toBe(1);
      expect((await records('stage-changes', ALL, 'leads')).total).toBe(4);
      const cold = await records('stage-changes', ALL, 'stage', { row: u('c'), stage: 'Cold' });
      expect(cold.total).toBe(2);
      expect(cold.records.every((r: any) => r.newStage === 'Cold')).toBe(true);
      expect((await records('stage-changes', ALL, 'created', { row: u('b') })).records.map((r: any) => r.leadId)).toEqual(['l3']); // the popup lists each lead once
      expect((await records('stage-changes', ALL, 'created', { row: u('a') })).total).toBe(2);
      const ira = await records('stage-changes', ALL, 'changes', { row: u('a') });
      expect(ira.records[0]).toMatchObject({ previousStage: 'Created', newStage: 'Cold', ownerAtTransition: 'Ira Creator', changedBy: 'Ira Creator' });
    });
  });

  describe('Duplicate Leads Report', () => {
    it('Company matches after trimming, case and spacing; archived leads never count', async () => {
      const result = await build('duplicates', { field: 'poc' });
      expect(result.totals).toEqual({ groups: 1, leads: 2 });
      expect(result.records[0]).toMatchObject({ count: 2, restricted: false });
      expect(result.records[0].groupId).not.toContain('acme');
    });

    it('Phone Number covers primary, alternate and additional numbers', async () => {
      const result = await build('duplicates', { field: 'phone' });
      expect(result.records).toHaveLength(1);
      expect(result.records[0]).toMatchObject({ count: 3, value: '+91 98765 43210' });
      const group = await records('duplicates', { field: 'phone' }, 'group', { row: result.records[0].groupId });
      expect(group.records.map((r: any) => [r.leadId, r.lead, r.company])).toEqual([['l4', 'Chen', 'Gamma'], ['l1', 'Asha Rao', 'Acme Corp'], ['l2', 'asha RAO', 'acme  corp']]);
    });

    it('a viewer who may not see contact details gets no phone or email value anywhere in the response', async () => {
      const managerAll = { id: u('mgr'), role: { name: 'MANAGER' }, salesCrmEntitlement: { actions: REPORT_ACTIONS } };
      const result = await build('duplicates', { field: 'phone' }, managerAll);
      // The Manager's scope holds l1 and l2 (owned by B and C), neither owned by the Manager: the value is restricted.
      expect(result.records[0]).toMatchObject({ count: 2, value: 'Restricted', restricted: true });
      const group = await records('duplicates', { field: 'phone' }, 'group', { row: result.records[0].groupId }, managerAll);
      const text = JSON.stringify([result, group]);
      expect(text).not.toMatch(/98765|919876/);
      expect(group.records.every((r: any) => r.matchingValue === 'Restricted')).toBe(true);
    });

    it('merge and delete are refused to a Manager', async () => {
      const groups = await build('duplicates', { field: 'poc' });
      const key = groups.records[0].groupId;
      await expect(merge.preview({ field: 'poc', key, survivorId: 'l1', mergeIds: ['l2'] }, MANAGER)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(merge.remove({ field: 'poc', key, leadIds: ['l2'] }, MANAGER)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('merge needs an explicit survivor from the group and previews conflicts and the records that move', async () => {
      const key = (await build('duplicates', { field: 'poc' })).records[0].groupId;
      await expect(merge.preview({ field: 'poc', key, survivorId: 'l4', mergeIds: ['l2'] }, ADMIN)).rejects.toBeInstanceOf(BadRequestException);
      await expect(merge.preview({ field: 'poc', key, survivorId: 'l1', mergeIds: ['l1'] }, ADMIN)).rejects.toBeInstanceOf(BadRequestException);
      const preview = await merge.preview({ field: 'poc', key, survivorId: 'l1', mergeIds: ['l2'] }, ADMIN);
      expect(preview.survivor).toMatchObject({ leadId: 'l1', lead: 'Asha Rao' });
      expect(preview.retained).toMatchObject({ activities: 3, followups: 1 });
      expect(preview.conflicts.map((c: any) => c.field)).toContain('Lead Owner');
      expect(preview.blocked).toBeNull();
      // Nothing changed yet.
      expect(await prisma.lead.count({ where: { id: 'l2', deletedAt: null } })).toBe(1);
    });

    it('merge moves related records, archives the merged lead and records the audit trail in one transaction', async () => {
      const key = (await build('duplicates', { field: 'poc' })).records[0].groupId;
      const result = await merge.merge({ field: 'poc', key, survivorId: 'l1', mergeIds: ['l2'] }, ADMIN);
      expect(result).toMatchObject({ survivorId: 'l1', mergedIds: ['l2'], moved: { activities: 3, followups: 1 } });
      expect((await prisma.lead.findUnique({ where: { id: 'l2' } }))?.deletedAt).not.toBeNull();
      expect(await prisma.followUp.findUnique({ where: { id: 'f3' } })).toMatchObject({ leadId: 'l1' });
      expect(await prisma.leadActivity.count({ where: { leadId: 'l1', activityType: 'Lead Merged' } })).toBe(1);
      expect(await prisma.leadActivity.count({ where: { leadId: 'l2', activityType: 'Merged Into Lead' } })).toBe(1);
      expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'crm.lead.merged', entityId: 'l1' }), expect.anything());
      expect((await build('duplicates', { field: 'poc' })).totals.groups).toBe(0);
      // The merge markers are system activities: they are not counted as manual activity.
      const analysis = await build('follow-up-analysis', {});
      expect(analysis.totals.activities).toBe(3);
    });

    it('delete removes only the selected leads of the group, and refuses a lead outside it', async () => {
      const phone = await build('duplicates', { field: 'phone' });
      const key = phone.records[0].groupId;
      expect(phone.records[0].count).toBe(2); // l1 and l4 (l2 was merged)
      await expect(merge.remove({ field: 'phone', key, leadIds: ['l3'] }, ADMIN)).rejects.toBeInstanceOf(BadRequestException);
      expect(removed).toEqual([]);
      await merge.remove({ field: 'phone', key, leadIds: ['l4'] }, ADMIN);
      expect(removed).toEqual(['l4']);
      expect((await build('duplicates', { field: 'phone' })).records).toHaveLength(0);
    });
  });

  // The suites below read the data as left by the merge (l2 archived) and delete (l4 archived) above: l1 and l3 remain active.

  describe('Leads with Incomplete Information', () => {
    // Owner 2026-12-09: a lead is listed when any picked data field (all of Add Lead's fields by default) is missing.
    it('lists the missing Add Lead fields from stored values, with the latest activity of any kind and the source', async () => {
      const result = await build('leads-no-information', {});
      expect(result.records.map((r: any) => r.leadId)).toEqual(['l1', 'l3']); // l2 and l4 were archived above
      const l3 = result.records.find((r: any) => r.leadId === 'l3');
      expect(l3).toMatchObject({ lead: 'POC not recorded', owner: 'Bo Owner', missing: ['POC', 'Phone', 'Company Size', 'Headquarters', 'Designation', 'Lead Source'], lastActivity: { type: 'Change Owner', at: '2026-11-01T04:30:00.000Z' }, source: 'No source' });
      expect(result.records.find((r: any) => r.leadId === 'l1')).toMatchObject({ missing: ['LinkedIn', 'Headquarters'], source: 'Website, Referral' });
      // Every activity counts, stage changes too (owner 2026-12-09); a lead with none shows its creation.
      const l1 = result.records.find((r: any) => r.leadId === 'l1');
      expect(l1.lastActivity.type).toBe('Lead Merged'); // the merge above is l1's newest activity
      const popup = await records('leads-no-information', {}, 'leads');
      expect(popup.total).toBe(result.totals.leads);
    });

    it('a lead with no activity shows its creation as the last activity', async () => {
      await prisma.lead.create({ data: { id: 'l9', company: 'Delta', poc: 'Noor', email: '', ownerId: u('b'), leadStage: 'Created', createdAt: ist('2026-12-05', '10:15') } as any });
      try {
        const row = (await build('leads-no-information', {})).records.find((r: any) => r.leadId === 'l9');
        expect(row.lastActivity).toEqual({ type: 'Lead Created', at: ist('2026-12-05', '10:15').toISOString() });
        const dec = await build('leads-no-information', { activity: { preset: 'custom', from: '2026-12-05', to: '2026-12-05' } });
        expect(dec.records.map((r: any) => r.leadId)).toEqual(['l9']);
      } finally {
        await prisma.lead.delete({ where: { id: 'l9' } });
      }
    });

    it('Data Fields, Date Range (last activity), Stage From → To, owner and source narrow it', async () => {
      const phone = await build('leads-no-information', { dataFields: ['phone'] });
      expect(phone.records.map((r: any) => [r.leadId, r.missing])).toEqual([['l3', ['Phone']]]); // l2 has an alternate number
      const nov = await build('leads-no-information', { activity: { preset: 'custom', from: '2026-11-01', to: '2026-11-30' } });
      expect(nov.records.map((r: any) => r.leadId)).toEqual(['l3']); // l3's newest activity is its owner change on 1 Nov; l1 was merged into today
      const level1 = await build('leads-no-information', { stageFrom: ['Level 1'], stageTo: ['Level 1'] });
      expect(level1.records.map((r: any) => r.leadId)).toEqual(['l1']);
      expect((await build('leads-no-information', { stageFrom: ['Created'], stageTo: ['Cold'] })).records.map((r: any) => r.leadId)).toEqual(['l3']);
      expect((await build('leads-no-information', { ownerIds: [u('c')] })).records).toEqual([]);
      expect((await build('leads-no-information', { sources: ['Referral'] })).records.map((r: any) => r.leadId)).toEqual(['l1']);
    });
  });

  describe('Lead Source Report', () => {
    it('counts distinct leads per source; a multi-source lead is in each and the total is distinct', async () => {
      const result = await build('sources', {});
      expect(result.rows.map((r: any) => [r.source, r.totalLeads])).toEqual([['No source', 1], ['Referral', 1], ['Website', 1]]);
      expect(result.totals).toEqual({ distinctLeads: 2, multiSourceLeads: 1 });
      const popup = await records('sources', {}, 'source', { row: 'website' });
      expect(popup.kind).toBe('lead-detail');
      expect(popup.total).toBe(1);
      expect(popup.records[0]).toMatchObject({ lead: 'Asha Rao', score: 72, stage: 'Level 1', lastActivity: { type: 'Lead Merged' } });
    });

    it('with Stage applied adds stage/count pairs whose popups match', async () => {
      const filters = { stages: ['Level 1', 'Created'] };
      const result = await build('sources', filters);
      const website = result.rows.find((r: any) => r.key === 'website');
      expect(website.stages).toEqual([{ stage: 'Level 1', leads: 1 }, { stage: 'Created', leads: 0 }]);
      const popup = await records('sources', filters, 'source-stage', { row: 'website', stage: 'Level 1' });
      expect(popup.total).toBe(1);
      await expect(records('sources', filters, 'source-stage', { row: 'website', stage: 'Cold' })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('Lead Name shows the detail view; selected sources with no lead keep a zero row', async () => {
      const named = await build('sources', { leadName: 'asha' });
      expect(named.detail.total).toBe(1);
      expect(named.detail.records[0]).toMatchObject({ leadId: 'l1', lead: 'Asha Rao', source: 'Website, Referral' });
      const picked = await build('sources', { sources: ['Website', 'Partner'] });
      expect(picked.rows.map((r: any) => [r.source, r.totalLeads])).toEqual([['Website', 1], ['Partner', 0]]);
    });
  });

  describe('Contact Report', () => {
    // Owner 2026-12-09. First Contact: leads moved out of Created at least once, by the date of the first such move. Last Contact: every
    // lead, by its latest activity of any kind (a lead with none: its creation). Hold, Closed and Invalid show only when ticked; the page
    // sends the other stages by default.
    const OPEN = ['Created', 'Cold', 'Level 0', 'Level 0(A)', 'Level 1', 'Level 1(A)', 'Level 2', 'Level 3', 'Level 3(A)', 'Level 4', 'Level 4(A)', 'Level 4(B)', 'Level 5', 'Level 6'];
    const ids = (result: any) => result.records.map((r: any) => r.leadId);

    it('First Contact lists leads moved out of Created, with owner, created, level and the latest activity; Hold is hidden until ticked', async () => {
      await prisma.lead.create({ data: { id: 'l10', company: 'Kappa', poc: 'Kiran', email: '', ownerId: u('c'), leadStage: 'Hold', createdAt: ist('2026-12-04') } as any });
      await prisma.leadActivity.create({ data: { id: 'c1', leadId: 'l10', activityType: 'Status Changed', previousStage: 'Created', newStage: 'Hold', occurredAt: ist('2026-12-05'), createdById: u('c') } as any });
      await prisma.lead.create({ data: { id: 'l11', company: 'Lambda', poc: 'Leela', email: '', ownerId: u('b'), leadStage: 'Created', createdAt: ist('2026-12-06', '09:45') } as any });
      try {
        const first = await build('first-contact', { contact: 'first', stages: OPEN });
        expect(first.view).toBe('first');
        // Owner 2026-12-14: the first contact is the first genuine stage change to any stage (or the first manual activity), so l3's
        // Cold → Created on 20 Oct counts (the blank-to-Cold import does not); l10 is at Hold.
        expect(ids(first)).toEqual(['l1', 'l3']);
        expect(first.records[0]).toMatchObject({ lead: 'Asha Rao', owner: 'Bo Owner', stage: 'Level 1', firstActivity: { at: ist('2026-11-10', '11:00').toISOString() }, lastActivity: { type: 'Lead Merged' } });
        expect(ids(await build('first-contact', { contact: 'first', stages: [...OPEN, 'Hold'] }))).toEqual(['l1', 'l10', 'l3']);
        expect(ids(await build('first-contact', { contact: 'first' }))).toEqual(['l1', 'l10', 'l3']); // no stage filter = every stage
        // Date Range = the first move out of Created.
        expect(ids(await build('first-contact', { contact: 'first', stages: [...OPEN, 'Hold'], activity: { preset: 'custom', from: '2026-11-01', to: '2026-11-30' } }))).toEqual(['l1']);
        expect(ids(await build('first-contact', { contact: 'first', stages: [...OPEN, 'Hold'], activity: { preset: 'custom', from: '2026-12-01', to: '2026-12-31' } }))).toEqual(['l10']);
        expect(ids(await build('first-contact', { contact: 'first', stages: [...OPEN, 'Hold'], ownerIds: [u('c')] }))).toEqual(['l10']);
        const popup = await records('first-contact', { contact: 'first', stages: OPEN }, 'leads');
        expect(popup.total).toBe(first.totals.leads);
      } finally {
        await prisma.leadActivity.deleteMany({ where: { leadId: { in: ['l10', 'l11'] } } });
        await prisma.lead.deleteMany({ where: { id: { in: ['l10', 'l11'] } } });
      }
    });

    it('Last Contact lists every lead by its latest activity; a lead with none shows its creation; Created At filters the creation date', async () => {
      await prisma.lead.create({ data: { id: 'l11', company: 'Lambda', poc: 'Leela', email: '', ownerId: u('b'), leadStage: 'Created', createdAt: ist('2026-12-06', '09:45') } as any });
      try {
        const last = await build('first-contact', { contact: 'last', stages: OPEN });
        expect(last.view).toBe('last');
        expect(ids(last)).toEqual(['l1', 'l11', 'l3']); // Asha Rao, Leela, POC not recorded
        expect(last.records.find((r: any) => r.leadId === 'l3').lastActivity).toEqual({ type: 'Change Owner', at: ist('2026-11-01').toISOString() });
        expect(last.records.find((r: any) => r.leadId === 'l11').lastActivity).toEqual({ type: 'Lead Created', at: ist('2026-12-06', '09:45').toISOString() });
        expect(ids(await build('first-contact', { contact: 'last', stages: OPEN, activity: { preset: 'custom', from: '2026-11-01', to: '2026-11-30' } }))).toEqual(['l3']);
        expect(ids(await build('first-contact', { contact: 'last', stages: OPEN, created: { preset: 'custom', from: '2026-12-06', to: '2026-12-06' } }))).toEqual(['l11']);
        expect(ids(await build('first-contact', { contact: 'last', stages: ['Level 1'] }))).toEqual(['l1']);
      } finally {
        await prisma.lead.deleteMany({ where: { id: 'l11' } });
      }
    });
  });

  describe('Leads with No Task (owner 2026-12-09)', () => {
    // Still at Created and untouched since creation: no stage change, activity, follow-up or requirement. The dashboard card and the
    // report use the same query; this runs the card's query against PostgreSQL.
    const NEW = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7'];
    it('lists only leads still at Created with nothing but the creation entry', async () => {
      const lead = (id: string, stage: string) => prisma.lead.create({ data: { id, company: 'NoTask ' + id, poc: id, email: '', ownerId: u('b'), leadStage: stage, createdAt: ist('2026-12-01') } as any });
      await lead('n1', 'Created');                                   // nothing at all: listed
      await lead('n2', 'Created');                                   // creation entry only: listed
      await prisma.leadActivity.create({ data: { id: 'n2a', leadId: 'n2', activityType: 'Lead Created', occurredAt: ist('2026-12-01'), createdById: u('b') } as any });
      await lead('n3', 'Created');                                   // a requirement: not listed
      await prisma.requirement.create({ data: { id: 'n3r', leadId: 'n3', title: 'Training' } as any });
      await lead('n4', 'Created');                                   // a note-type activity on Created: not listed
      await prisma.leadActivity.create({ data: { id: 'n4a', leadId: 'n4', activityType: 'Note', occurredAt: ist('2026-12-02'), createdById: u('b') } as any });
      await lead('n5', 'Level 0');                                   // moved on: not listed
      await lead('n6', 'Created');                                   // a follow-up: not listed
      await prisma.followUp.create({ data: { id: 'n6f', leadId: 'n6', type: 'Call', status: 'Pending', followupDate: '2026-12-03', createdById: u('b') } as any });
      await lead('n7', 'Hold');                                      // Hold, Closed and Invalid never count
      try {
        const service: any = Object.create(AnalyticsService.prototype);
        service.prisma = prisma;
        service.scopedLeadWhere = async () => ({ deletedAt: null, id: { in: [...NEW, 'l1', 'l2', 'l3', 'l4'] } });
        service.peopleByIds = async () => new Map();
        const user = { id: u('adm'), salesCrmEntitlement: { userId: u('adm'), hasWorkspaceAccess: true } };
        const result = await service.leadsWithNoTask({} as any, user, 50);
        // l3 is at Created but has stage changes (Cold back to Created), so it was worked on.
        expect(result.records.map((r: any) => r.leadId).sort()).toEqual(['n1', 'n2']);
        expect(result.count).toBe(2);
        // The report page (lead-report layout, 2026-12-10) lists the same leads, with its filters.
        const built = await build('leads-no-task', {});
        // One row per person: Bo Owner owns both; Created At is the newer lead, Last Activity the newest entry (n2's creation entry).
        expect(built.totals.leads).toBe(2);
        expect(built.records).toEqual([{ key: u('b'), label: 'Bo Owner', leads: 2, createdAt: ist('2026-12-01').toISOString(), lastActivity: { type: 'Lead Created', at: ist('2026-12-01').toISOString() } }]);
        expect((await records('leads-no-task', {}, 'leads', { row: u('b') })).total).toBe(2);
        expect((await records('leads-no-task', {}, 'leads', { row: u('c') })).total).toBe(0);
        expect((await build('leads-no-task', { stages: ['Cold'] })).totals.leads).toBe(0);
        expect((await build('leads-no-task', { ownerIds: [u('c')] })).totals.leads).toBe(0);
        expect((await build('leads-no-task', { created: { preset: 'custom', from: '2026-12-01', to: '2026-12-01' } })).totals.leads).toBe(2);
        expect((await build('leads-no-task', { activity: { preset: 'custom', from: '2026-11-01', to: '2026-11-30' } })).totals.leads).toBe(0);
        expect((await records('leads-no-task', {}, 'leads')).total).toBe(2);
      } finally {
        await prisma.requirement.deleteMany({ where: { id: 'n3r' } });
        await prisma.followUp.deleteMany({ where: { leadId: { in: NEW } } });
        await prisma.leadActivity.deleteMany({ where: { leadId: { in: NEW } } });
        await prisma.lead.deleteMany({ where: { id: { in: NEW } } });
      }
    });
  });

  describe('Activity Report (owner 2026-12-10)', () => {
    // Every kind of work in the Date Range, by the person who did it. A window of its own (Jan 2027) keeps the other fixtures out.
    const IDS = ['ar1', 'ar2'];
    const range = { activity: { preset: 'custom', from: '2027-01-05', to: '2027-01-06' } };
    it('counts every kind of work on a lead, per user, with leads, total activity, created at and last activity', async () => {
      const lead = (id: string, stage: string, source: string, created: Date, by?: string) => prisma.lead.create({ data: { id, company: 'Act ' + id, poc: id, email: '', ownerId: u('b'), leadStage: stage, leadSource: source, createdAt: created, ...(by ? { createdById: u(by) } : {}) } as any });
      await lead('ar1', 'Level 1', 'Website', ist('2026-12-01'));
      await lead('ar2', 'Level 0', 'Referral', ist('2027-01-05', '09:00'), 'c');                 // Lead Created (c) inside the range
      const act = (id: string, leadId: string, type: string, by: string, day = '2027-01-05', hhmm = '10:00') => prisma.leadActivity.create({ data: { id, leadId, activityType: type, occurredAt: ist(day, hhmm), createdById: u(by) } as any });
      await act('ara1', 'ar1', 'Status Changed', 'b');
      await act('ara2', 'ar1', 'Call', 'b');
      await act('ara3', 'ar1', 'Follow-up Done', 'c');
      await act('ara4', 'ar2', 'Ringing / No Response', 'c', '2027-01-06', '11:00');
      await act('ara5', 'ar2', 'Lead Updated', 'c');                                              // Lead Edited
      await act('ara6', 'ar2', 'Call', 'c', '2027-02-01');                                        // outside the Date Range
      await act('ara7', 'ar1', 'Note', 'b');                                                      // Add Note
      await act('ara8', 'ar1', 'Owner Changed', 'b');                                             // Owner Changed
      await act('ara9', 'ar2', 'Lead Created', 'c', '2027-01-05', '09:00');                       // the automatic entry: not counted twice
      await prisma.followUp.create({ data: { id: 'arf1', leadId: 'ar2', type: 'Call Back', status: 'Pending', followupDate: '2027-01-07', createdById: u('c'), createdAt: ist('2027-01-05') } as any });
      await prisma.requirement.create({ data: { id: 'arr1', leadId: 'ar1', title: 'Training', createdById: u('b'), createdAt: ist('2027-01-06', '12:00') } as any });
      await prisma.salesCrmRequirementActivity.create({ data: { id: 'arra1', requirementId: 'arr1', activityType: 'STATUS_CHANGED', comment: 'x', createdById: u('b'), occurredAt: ist('2027-01-06', '13:00') } as any });
      try {
        const built = await build('activity', range);
        expect(built.kinds).toHaveLength(12);
        // b: stage change, call, note, owner changed, requirement, requirement status = 6 on ar1. c: follow-up done (ar1), ringing,
        // lead edited, follow-up added and lead created (ar2) = 5.
        expect(built.totals).toEqual({ activities: 11, leads: 2, created: 5, stages: [{ stage: 'Level 0', count: 1 }, { stage: 'Level 1', count: 1 }] });
        const row = (key: string) => built.records.find((r: any) => r.key === u(key));
        expect(row('b')).toEqual({ key: u('b'), label: 'Bo Owner', leads: 1, activities: 6, created: 4, stages: [{ stage: 'Level 1', count: 1 }], createdAt: ist('2026-12-01').toISOString(), lastActivity: { type: 'Requirement Status Changed', at: ist('2027-01-06', '13:00').toISOString() } });
        expect(row('c')).toMatchObject({ leads: 2, activities: 5, created: 1, createdAt: ist('2027-01-05', '09:00').toISOString(), lastActivity: { type: 'Ringing / No Response', at: ist('2027-01-06', '11:00').toISOString() } });
        expect(built.records[0].key).toBe(u('b'));                                                 // most activity first
        // Activity Type: only the kinds picked are counted.
        const picked = await build('activity', { ...range, activityKinds: ['follow-up', 'requirement', 'lead-created'] });
        expect(picked.totals.activities).toBe(3);
        expect((await build('activity', { ...range, activityKinds: ['note', 'owner-changed', 'lead-edited', 'requirement-edited'] })).totals.activities).toBe(4);
        // Activity Type: the Add Activity list (owner 2026-12-19). Requirement Received also counts the requirement added to the lead.
        const typeTotal = async (...activityTypes: string[]) => (await build('activity', { ...range, activityTypes })).totals.activities;
        expect(await typeTotal('Call')).toBe(1);
        expect(await typeTotal('Ringing / No Response')).toBe(1);
        expect(await typeTotal('Requirement Received')).toBe(1);
        expect(await typeTotal('Call', 'Ringing / No Response', 'Requirement Received')).toBe(3);
        expect(await typeTotal('Email')).toBe(0);
        // With the previous names under "Other": both lists together, and everything but Call leaves only the call out.
        expect((await build('activity', { ...range, activityTypes: ['Call'], activityKinds: ['follow-up', 'requirement', 'lead-created'] })).totals.activities).toBe(4);
        expect((await build('activity', { ...range, activityTypes: REPORT_ACTIVITY_TYPES.filter((type) => type !== 'Call'), activityKinds: [...ACTIVITY_KINDS] })).totals.activities).toBe(10);
        expect((await records('activity', { ...range, activityTypes: ['Call'] }, 'all')).records.map((r: any) => r.activityType)).toEqual(['Call']);
        // Lead filters: Source, Stage, Lead Owner.
        expect((await build('activity', { ...range, sources: ['Referral'] })).totals.activities).toBe(4);
        expect((await build('activity', { ...range, stages: ['Level 1'] })).totals.activities).toBe(7);
        expect((await build('activity', { ...range, ownerIds: [u('c')] })).totals.activities).toBe(0);
        // Every count opens exactly its records.
        expect((await records('activity', range, 'all')).total).toBe(11);
        expect((await records('activity', range, 'leads', { row: u('c') })).total).toBe(2);
        // Created: work done up to and including the move out of Created. ar1 moved at 01-05 10:00, so b's four entries at that time
        // count and the requirement work on 01-06 does not; c's Follow-up Done on ar1 at 10:00 counts. ar2 was never moved and is at
        // Level 0 now, so none of its work counts.
        expect((await records('activity', range, 'created', { row: u('b') })).total).toBe(4);
        expect((await records('activity', range, 'created', { row: u('c') })).records.map((r: any) => r.activityType)).toEqual(['Follow-up Done']);
        const own = await records('activity', range, 'all', { row: u('c') });
        expect(own.records.map((r: any) => r.activityType)).toEqual(['Ringing / No Response', 'Follow-up Done', 'Lead Edited', 'Add Follow-up: Call Back', 'Lead Created']);
        await expect(records('activity', range, 'bogus')).rejects.toThrow();
      } finally {
        await prisma.salesCrmRequirementActivity.deleteMany({ where: { requirementId: 'arr1' } });
        await prisma.requirement.deleteMany({ where: { id: 'arr1' } });
        await prisma.followUp.deleteMany({ where: { leadId: { in: IDS } } });
        await prisma.leadActivity.deleteMany({ where: { leadId: { in: IDS } } });
        await prisma.lead.deleteMany({ where: { id: { in: IDS } } });
      }
    });
  });

  describe('New Lead Addition Report (owner 2026-12-10)', () => {
    const IDS = ['nl1', 'nl2', 'nl3'];
    const created = { created: { preset: 'custom', from: '2027-03-01', to: '2027-03-02' } };
    it('lists the leads added in Created At, newest first, with Created By (the creation entry when the column is empty), Stage and Source', async () => {
      const lead = (id: string, at: Date, extra: Record<string, unknown>) => prisma.lead.create({ data: { id, company: 'Co ' + id, poc: 'Poc ' + id, email: '', ownerId: u('b'), leadStage: 'Created', leadSource: 'Website', createdAt: at, ...extra } as any });
      await lead('nl1', ist('2027-03-01', '09:00'), { createdById: u('b') });
      await lead('nl2', ist('2027-03-02', '15:30'), { leadStage: 'Level 1', leadSource: 'Referral' });
      await prisma.leadActivity.create({ data: { id: 'nl2a', leadId: 'nl2', activityType: 'Lead Created', occurredAt: ist('2027-03-02', '15:30'), createdById: u('c') } as any });
      await lead('nl3', ist('2027-03-05'), { createdById: u('b') });                              // outside Created At
      try {
        const built = await build('new-leads', created);
        expect(built.totals.leads).toBe(2);
        expect(built.records).toEqual([
          { leadId: 'nl2', lead: 'Poc nl2', company: 'Co nl2', createdAt: ist('2027-03-02', '15:30').toISOString(), createdBy: expect.any(String), stage: 'Level 1', source: 'Referral' },
          { leadId: 'nl1', lead: 'Poc nl1', company: 'Co nl1', createdAt: ist('2027-03-01', '09:00').toISOString(), createdBy: 'Bo Owner', stage: 'Created', source: 'Website' },
        ]);
        expect(built.records[0].createdBy).not.toBe('Not recorded');
        expect((await build('new-leads', { ...created, stages: ['Level 1'] })).totals.leads).toBe(1);
        expect((await build('new-leads', { ...created, sources: ['Website'] })).totals.leads).toBe(1);
        expect((await build('new-leads', { ...created, ownerIds: [u('c')] })).totals.leads).toBe(0);
        expect((await records('new-leads', created, 'leads')).total).toBe(2);
      } finally {
        await prisma.leadActivity.deleteMany({ where: { leadId: { in: IDS } } });
        await prisma.lead.deleteMany({ where: { id: { in: IDS } } });
      }
    });
  });
});
