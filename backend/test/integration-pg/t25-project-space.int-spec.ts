/**
 * Project space against real PostgreSQL: who sees a project, who sees its deal
 * and the deal's money, linking a client and a won deal, the project's own
 * numbers, notes and decisions, files, stages and the timeline.
 *
 * Refuses to run unless DATABASE_URL is the dedicated loopback integration
 * database (see db-guard.ts). Every name here is made up.
 */
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { EventLoggerService } from '../../src/common/services/event-logger.service';
import { HierarchyApprovalService } from '../../src/common/services/hierarchy-approval.service';
import { SalesAccessService } from '../../src/common/services/sales-access.service';
import { TicketAccessService } from '../../src/common/services/ticket-access.service';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { ProjectsService } from '../../src/modules/operations/projects/projects.service';
import { ProjectLinksService } from '../../src/modules/operations/projects/space/project-links.service';
import { ProjectSpaceService } from '../../src/modules/operations/projects/space/project-space.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const D1 = 'd-t25-ops';
const D2 = 'd-t25-other';
const DS = 'd-t25-sales';
const ADM = 'u-t25-admin';
const TL = 'u-t25-lead';
const HEAD2 = 'u-t25-other-head';
const E = 'u-t25-employee';
const SM = 'u-t25-sales-head';
const SE = 'u-t25-sales-owner';
const SE2 = 'u-t25-sales-mate';
const ROLE_OF: Record<string, string> = { [ADM]: 'ADMIN', [TL]: 'TEAM_LEAD', [HEAD2]: 'MANAGER', [E]: 'EMPLOYEE', [SM]: 'MANAGER', [SE]: 'EMPLOYEE', [SE2]: 'EMPLOYEE' };
const DEPT_OF: Record<string, string> = { [ADM]: D2, [TL]: D1, [HEAD2]: D2, [E]: D1, [SM]: DS, [SE]: DS, [SE2]: DS };
const actor = (id: string) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id] });

// Wednesday 30 Dec 2026, 12:00 IST.
const NOW = new Date('2026-12-30T06:30:00.000Z');
const day = (d: string) => new Date(`${d}T13:00:00.000Z`);

describe('T25 project space (PostgreSQL)', () => {
  let prisma: PrismaService;
  let projects: ProjectsService;
  let space: ProjectSpaceService;
  const stored: string[] = [];
  const discarded: string[] = [];
  const uploads = {
    storeProjectFile: jest.fn(async (id: string, f: any) => { const url = `stored:${id}:${f.originalname}`; stored.push(url); return url; }),
    discardStoredFile: jest.fn(async (url: string) => { discarded.push(url); }),
    readAttachment: jest.fn(async () => ({ buffer: Buffer.from('x'), contentType: 'text/plain' })),
  };

  const ticket = (id: string, data: Record<string, unknown> = {}) => prisma.ticket.create({
    data: {
      id, ticketId: `TKT-${id}`, title: `Ticket ${id}`, category: 'IT', type: 'TASK', priority: 'MEDIUM', status: 'OPEN', projectId: 'p1',
      departmentId: D1, assignedToId: E, createdById: TL, createdAt: day('2026-12-20'), dueDate: day('2027-01-20'), ...data,
    } as any,
  });
  const links = (id = 'p1') => prisma.project.findUniqueOrThrow({ where: { id }, select: { clientId: true, dealId: true } });
  const file = (name = 'plan.pdf') => ({ originalname: name, mimetype: 'application/pdf', size: 10, buffer: Buffer.from('x') }) as any;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockReturnValue(NOW);
    const access = new AccessPolicyService(prisma);
    const events = new EventLoggerService(prisma);
    const linkService = new ProjectLinksService(prisma, new SalesAccessService(prisma, access), new SalesCrmAuthorizationService(prisma, tva, {} as any, {} as any));
    projects = new ProjectsService(prisma, access, events, undefined, linkService);
    space = new ProjectSpaceService(prisma, tva, projects, new TicketAccessService(prisma, access, new HierarchyApprovalService(prisma)), linkService, uploads as any, events);
  });

  const wipe = () => prisma.$executeRawUnsafe('TRUNCATE TABLE tickets, projects, sales_leads, sales_crm_clients, operational_events, users, roles, departments RESTART IDENTITY CASCADE');
  beforeEach(async () => {
    await wipe();
    stored.length = 0; discarded.length = 0;
    await prisma.department.createMany({ data: [{ id: D1, name: 'T25 Ops' }, { id: D2, name: 'T25 Other' }, { id: DS, name: 'T25 Sales', salesCrmDefaultAccess: true }] as any });
    for (const [name, level] of [['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4]] as const) await prisma.role.create({ data: { id: `r-t25-${name}`, name, level } as any });
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({ data: { id, roleId: `r-t25-${ROLE_OF[id]}`, name: id, departmentId: DEPT_OF[id], email: `${id}@integration.invalid`, password: 'x' } as any });
    }
    for (const id of [ADM, SM, SE, SE2]) await prisma.salesCrmMember.create({ data: { userId: id, state: 'ACTIVE' } as any });
    await prisma.salesCrmAccessProfile.create({ data: { userId: SE, mode: 'GRANT', createdById: ADM, updatedById: ADM, functions: { create: [{ function: 'SALES' }] } } as any });
    for (const id of ['c1', 'c2']) await prisma.salesCrmClient.create({ data: { id, companyName: `Example Client ${id}`, normalizedCompanyName: `example client ${id}` } });
    await prisma.lead.create({ data: { id: 'l1', company: 'Example Client c1', poc: 'Person One', email: '', ownerId: SE, departmentId: DS, companyId: 'c1', createdById: SE } as any });
    const deal = (id: string, data: object = {}) => prisma.deal.create({ data: { id, leadId: 'l1', stage: 'Won', wonAt: day('2026-12-18'), value: 125000, valueNext: 125000, paymentStatus: 'Partial', ...data } as any });
    await deal('won');
    await deal('open', { stage: 'Negotiation', wonAt: null });
    await prisma.project.create({
      data: { id: 'p1', projectId: 'PRJ-T25-1', name: 'Example rollout', departmentId: D1, createdAt: day('2026-12-01'), members: { create: [E, SM, SE, SE2].map((userId) => ({ userId, role: userId === SM ? 'OWNER' : 'MEMBER' })) } } as any,
    });
  });
  afterAll(async () => { await wipe(); await prisma?.$disconnect(); });

  const linkDeal = () => prisma.project.update({ where: { id: 'p1' }, data: { clientId: 'c1', dealId: 'won' } });

  describe('who sees what', () => {
    it('a department head cannot open any part of another department\'s project', async () => {
      const head = actor(HEAD2);
      for (const read of [() => space.overview('p1', head), () => space.timeline('p1', {}, head), () => space.notes('p1', head), () => space.files('p1', head), () => space.linkOptions('p1', '', head), () => space.addNote('p1', { body: 'x' }, head)]) {
        await expect(read()).rejects.toBeInstanceOf(ForbiddenException);
      }
    });

    it('a non-sales person sees the client but nothing about the deal', async () => {
      await linkDeal();
      for (const who of [E, TL]) {
        const seen = await space.overview('p1', actor(who));
        expect(seen.client).toEqual({ id: null, name: 'Example Client c1' });
        expect(seen.deal).toBeNull();
        expect(JSON.stringify(seen)).not.toMatch(/125000|Partial|"won"/);
      }
    });

    it('the deal owner, the sales head and an admin see its value and payment; a sales colleague outside the lead does not', async () => {
      await linkDeal();
      for (const who of [SE, SM, ADM]) {
        expect((await space.overview('p1', actor(who))).deal).toEqual({ id: 'won', stage: 'Won', wonAt: day('2026-12-18'), value: 125000, paymentStatus: 'Partial', leadId: 'l1' });
      }
      expect((await space.overview('p1', actor(SE2))).deal).toBeNull();
    });

    it('Pre-Sales sees the won deal of their own lead without its value or payment', async () => {
      await linkDeal();
      await prisma.salesCrmAccessProfile.update({ where: { userId: SE }, data: { functions: { deleteMany: {}, create: [{ function: 'PRE_SALES' }] } } as any });
      const { deal } = await space.overview('p1', actor(SE));
      expect(deal).toMatchObject({ id: 'won', stage: 'Won', value: null });
      expect(deal).not.toHaveProperty('paymentStatus');
    });

    it('the project list and detail never carry the client or deal ids', async () => {
      await linkDeal();
      const one: any = await projects.findOne('p1', actor(E));
      const list: any = await projects.findAll({}, actor(E));
      for (const row of [one, list.projects[0]]) {
        expect(row).not.toHaveProperty('clientId');
        expect(row).not.toHaveProperty('dealId');
      }
    });
  });

  describe('linking', () => {
    it('a won deal brings its own client, and unlinking clears both', async () => {
      await space.setLinks('p1', { dealId: 'won' }, actor(ADM));
      expect(await links()).toEqual({ clientId: 'c1', dealId: 'won' });
      await space.setLinks('p1', { dealId: null, clientId: null }, actor(ADM));
      expect(await links()).toEqual({ clientId: null, dealId: null });
    });

    it('the requirement\'s client comes before the lead\'s', async () => {
      await prisma.requirement.create({ data: { id: 'r1', title: 'Example need', leadId: 'l1', clientId: 'c2' } as any });
      await prisma.deal.update({ where: { id: 'won' }, data: { requirementId: 'r1' } });
      await space.setLinks('p1', { dealId: 'won' }, actor(ADM));
      expect((await links()).clientId).toBe('c2');
    });

    it('refuses an open deal, an unknown client and a client that is not the deal\'s', async () => {
      await expect(space.setLinks('p1', { dealId: 'open' }, actor(ADM))).rejects.toBeInstanceOf(BadRequestException);
      await expect(space.setLinks('p1', { clientId: 'nope' }, actor(ADM))).rejects.toBeInstanceOf(NotFoundException);
      await expect(space.setLinks('p1', { dealId: 'won', clientId: 'c2' }, actor(ADM))).rejects.toBeInstanceOf(BadRequestException);
      expect(await links()).toEqual({ clientId: null, dealId: null });
    });

    it('needs both the right to edit the project and sales access', async () => {
      await expect(space.setLinks('p1', { dealId: 'won' }, actor(TL))).rejects.toBeInstanceOf(ForbiddenException); // edits, no sales
      await expect(space.setLinks('p1', { dealId: 'won' }, actor(SE))).rejects.toBeInstanceOf(ForbiddenException); // sales, no edit
      await space.setLinks('p1', { dealId: 'won' }, actor(SM));
      expect((await links()).dealId).toBe('won');
      expect(await space.overview('p1', actor(TL))).toMatchObject({ canLink: false });
      expect(await space.overview('p1', actor(SM))).toMatchObject({ canLink: true });
    });

    it('a person cannot replace a deal they are not allowed to see', async () => {
      await linkDeal();
      await prisma.lead.update({ where: { id: 'l1' }, data: { ownerId: ADM, departmentId: D2 } });
      await expect(space.setLinks('p1', { dealId: null, clientId: null }, actor(SM))).rejects.toBeInstanceOf(ForbiddenException);
      expect((await links()).dealId).toBe('won');
    });

    it('offers won deals of the person\'s own scope only, and refuses a non-sales person', async () => {
      const options = await space.linkOptions('p1', 'example', actor(ADM));
      expect(options.deals.map((d: any) => d.id)).toEqual(['won']);
      expect(options.clients.map((c: any) => c.name)).toEqual(['Example Client c1', 'Example Client c2']);
      await expect(space.linkOptions('p1', '', actor(TL))).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('a won deal starts a project with its client already linked', async () => {
      const made: any = await projects.create({ name: 'Started from a deal', dealId: 'won' }, actor(SM));
      expect(await links(made.id)).toEqual({ clientId: 'c1', dealId: 'won' });
      expect(made).not.toHaveProperty('dealId');
      await expect(projects.create({ name: 'Not mine', dealId: 'won' }, actor(TL))).rejects.toBeInstanceOf(ForbiddenException);
      expect(await prisma.project.count({ where: { name: 'Not mine' } })).toBe(0);
    });
  });

  it('counts this project only, with the shared late rule', async () => {
    await prisma.project.create({ data: { id: 'p2', projectId: 'PRJ-T25-2', name: 'Other', departmentId: D1 } as any });
    await ticket('elsewhere', { projectId: 'p2', dueDate: day('2026-12-20') });
    await ticket('late', { dueDate: day('2026-12-28'), isBlocked: true });
    await ticket('stale', { dueDate: day('2026-11-10'), createdAt: day('2026-11-01') });
    await ticket('week', { dueDate: day('2027-01-02') });
    await ticket('none', { dueDate: null });
    await ticket('back', { reworkCount: 1 });
    await ticket('review', { status: 'REVIEW', reworkCount: 1, dueDate: day('2026-12-01') });
    await ticket('asked');
    await prisma.ticketRequest.create({ data: { ticketId: 'asked', kind: 'CANCEL', status: 'PENDING', requestedById: E, reason: 'x' } as any });
    await ticket('done', { status: 'DONE' });
    await prisma.reviewCycleLog.create({ data: { ticketId: 'done', reviewerId: TL, cycleNo: 1, decision: 'APPROVED' } });
    await ticket('self', { status: 'DONE' });
    expect((await space.overview('p1', actor(E))).numbers).toEqual({
      dueThisWeek: 1, late: 1, stale: 1, noDueDate: 1, sentBack: 1, waitingForDecision: 2, accepted: 1,
    });
  });

  describe('notes and decisions', () => {
    it('pinned first; only the author or a project editor may change one, and only the author the words', async () => {
      const first = await space.addNote('p1', { body: ' Kick-off done ' }, actor(E));
      const second = await space.addNote('p1', { body: 'We go with plan B', kind: 'DECISION' }, actor(SE));
      expect(first).toMatchObject({ body: 'Kick-off done', kind: 'NOTE', pinned: false });
      await space.updateNote('p1', first.id, { pinned: true }, actor(TL));
      const listed = await space.notes('p1', actor(E));
      expect(listed.map((n) => [n.id, n.pinned, n.canEdit])).toEqual([[first.id, true, true], [second.id, false, false]]);
      await expect(space.updateNote('p1', second.id, { pinned: true }, actor(E))).rejects.toBeInstanceOf(ForbiddenException);
      await expect(space.updateNote('p1', first.id, { body: 'changed' }, actor(TL))).rejects.toBeInstanceOf(ForbiddenException);
      await expect(space.deleteNote('p1', second.id, actor(E))).rejects.toBeInstanceOf(ForbiddenException);
      await space.deleteNote('p1', second.id, actor(SE));
      expect(await prisma.projectNote.count()).toBe(1);
    });

    it('refuses an empty note, a wrong kind and a note of another project', async () => {
      await expect(space.addNote('p1', { body: '  ' }, actor(E))).rejects.toBeInstanceOf(BadRequestException);
      await expect(space.addNote('p1', { body: 'x', kind: 'OTHER' }, actor(E))).rejects.toBeInstanceOf(BadRequestException);
      await prisma.project.create({ data: { id: 'p2', projectId: 'PRJ-T25-2', name: 'Other', departmentId: D1 } as any });
      const note = await space.addNote('p2', { body: 'x' }, actor(TL));
      await expect(space.updateNote('p1', note.id, { pinned: true }, actor(TL))).rejects.toBeInstanceOf(NotFoundException);
    });

    it('an archived project is read only', async () => {
      await prisma.project.update({ where: { id: 'p1' }, data: { status: 'ARCHIVED' } });
      await expect(space.addNote('p1', { body: 'x' }, actor(E))).rejects.toBeInstanceOf(BadRequestException);
      expect(await space.notes('p1', actor(E))).toEqual([]);
    });
  });

  describe('files', () => {
    it('lists project files with the attachments of the tickets the person may open, and never a storage address', async () => {
      await space.addFile('p1', file(), actor(E));
      await ticket('mine');
      await ticket('hidden', { assignedToId: TL, createdById: TL });
      for (const id of ['mine', 'hidden']) await prisma.attachment.create({ data: { filename: `${id}.txt`, url: `data:text/plain;base64,eA==`, ticketId: id, uploadedById: TL } as any });
      const seen = await space.files('p1', actor(E));
      expect(seen.files.map((f) => [f.source, f.filename]).sort()).toEqual([['PROJECT', 'plan.pdf'], ['TICKET', 'mine.txt']]);
      expect(seen.hidden).toBe(1);
      expect(JSON.stringify(seen)).not.toMatch(/stored:|data:text/);
      expect((await space.files('p1', actor(TL))).files).toHaveLength(3);
    });

    it('only the uploader or an admin deletes a file, and the stored copy goes with it', async () => {
      const f = await space.addFile('p1', file(), actor(E));
      await expect(space.deleteFile('p1', f.id, actor(SE))).rejects.toBeInstanceOf(ForbiddenException);
      await space.deleteFile('p1', f.id, actor(E));
      expect(await prisma.projectFile.count()).toBe(0);
      expect(discarded).toEqual(stored);
    });

    it('a file is read through its own project only', async () => {
      const f = await space.addFile('p1', file(), actor(E));
      expect((await space.readFile('p1', f.id, actor(E))).filename).toBe('plan.pdf');
      await expect(space.readFile('p1', f.id, actor(HEAD2))).rejects.toBeInstanceOf(ForbiddenException);
      await expect(space.readFile('p1', 'nope', actor(E))).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  it('puts a ticket in a stage of its own project, and writes it in the ticket history', async () => {
    await ticket('a');
    const stage = await prisma.projectStage.create({ data: { projectId: 'p1', name: 'Design' } });
    await space.setTicketStage('p1', 'a', stage.id, actor(E));
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: 'a' } })).projectStageId).toBe(stage.id);
    expect(await prisma.ticketHistory.findFirst({ where: { ticketId: 'a' }, select: { field: true, oldValue: true, newValue: true } })).toEqual({ field: 'project stage', oldValue: null, newValue: 'Design' });
    await prisma.project.create({ data: { id: 'p2', projectId: 'PRJ-T25-2', name: 'Other', departmentId: D1 } as any });
    const foreign = await prisma.projectStage.create({ data: { projectId: 'p2', name: 'Foreign' } });
    await expect(space.setTicketStage('p1', 'a', foreign.id, actor(E))).rejects.toBeInstanceOf(NotFoundException);
    await expect(space.setTicketStage('p1', 'a', null, actor(SE2))).rejects.toBeInstanceOf(ForbiddenException);
    await space.setTicketStage('p1', 'a', null, actor(TL));
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: 'a' } })).projectStageId).toBeNull();
  });

  describe('timeline', () => {
    beforeEach(async () => {
      await linkDeal();
      await ticket('a');
      await prisma.operationalEvent.create({ data: { actorId: TL, entityType: 'Ticket', entityId: 'a', action: 'TICKET_CREATED', timestamp: day('2026-12-20'), metadata: { ticketId: 'TKT-a' } } as any });
      await prisma.leadActivity.create({ data: { leadId: 'l1', activityType: 'Call', comment: 'private words', occurredAt: day('2026-12-10'), createdById: SE } });
      await prisma.projectNote.create({ data: { projectId: 'p1', authorId: E, body: 'Chosen: plan B', kind: 'DECISION', createdAt: day('2026-12-22') } });
    });
    const kinds = async (who: string) => (await space.timeline('p1', {}, actor(who))).items.map((i) => i.kind);

    it('newest first; sales activity only for the people allowed to see the deal', async () => {
      expect(await kinds(E)).toEqual(['NOTE', 'EVENT', 'PROJECT']);
      expect(await kinds(SE2)).toEqual(['NOTE', 'EVENT', 'PROJECT']);
      expect(await kinds(SE)).toEqual(['NOTE', 'EVENT', 'SALES', 'SALES', 'PROJECT']);
    });

    it('never carries the words of a sales activity', async () => {
      expect(JSON.stringify(await space.timeline('p1', {}, actor(ADM)))).not.toMatch(/private words|125000/);
    });

    it('goes back page by page without losing or repeating an entry', async () => {
      const seen: string[] = [];
      let before: string | undefined;
      do {
        const page = await space.timeline('p1', { before, limit: '2' }, actor(SE));
        seen.push(...page.items.map((i) => i.id));
        before = page.next ?? undefined;
      } while (before);
      expect(new Set(seen).size).toBe(5);
      expect(seen).toHaveLength(5);
      await expect(space.timeline('p1', { before: 'yesterday' }, actor(SE))).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
