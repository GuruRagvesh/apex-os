/**
 * Sales CRM notifications (owner, 18 Dec 2026): POC-first wording, one notification per action, team lead and manager
 * recipients, "information added" grouping, the daily overdue summary and the magenta Sales CRM group.
 */
import { NotificationCategory, classifyNotification } from '../../src/modules/operations/notifications/notification-classifier';
import { SALES_CRM_LIFECYCLE_EVENTS } from '../../src/modules/business/sales-crm/common/sales-crm-lifecycle-events';
import { contextCopyFor, fieldsLabel, formatDue, leadLabel } from '../../src/modules/business/sales-crm/common/sales-crm-notification-copy';
import { SalesCrmEventsService } from '../../src/modules/business/sales-crm/common/sales-crm-events.service';
import { SalesCrmNotificationService } from '../../src/modules/business/sales-crm/common/sales-crm-notification.service';
import { SalesCrmRecipientResolverService } from '../../src/modules/business/sales-crm/common/sales-crm-recipient-resolver.service';
import { SalesCrmOverdueDigestService, istDayStart, overdueDigestCopy } from '../../src/modules/business/sales-crm/common/sales-crm-overdue-digest.service';

const LEAD = { poc: 'Ayushi Bose', company: 'Persistent Systems' };
const NAME = 'Ayushi Bose · Persistent Systems';

describe('lead names: POC first, company second', () => {
  it('joins POC and company, and falls back to whichever is there', () => {
    expect(leadLabel(LEAD)).toBe(NAME);
    expect(leadLabel({ poc: 'Ayushi Bose', company: '' })).toBe('Ayushi Bose');
    expect(leadLabel({ poc: '  ', company: 'Persistent Systems' })).toBe('Persistent Systems');
    expect(leadLabel({ poc: 'Acme', company: 'acme' })).toBe('Acme');
    expect(leadLabel({ poc: null, company: null })).toBe('');
  });

  it('formats due times in India time and field names as words', () => {
    expect(formatDue('2026-12-19T05:30:00.000Z')).toBe('19 Dec, 11:00 AM');
    expect(formatDue('not a date')).toBe('');
    expect(fieldsLabel(['phone', 'technologies'])).toBe('phone number, technologies');
    expect(fieldsLabel(['email', 'phone', 'designation', 'linkedinUrl', 'city'])).toBe('email, phone number, designation and 2 more');
    expect(fieldsLabel(['bad value!', 'leadSource'])).toBe('source');
  });
});

describe('contextual wording', () => {
  const ctx = { ...LEAD, actorName: 'Rahul', ownerId: 'owner', ownerName: 'Priya' };

  it('names the lead in every title', () => {
    expect(contextCopyFor('lead.created', ctx, 'owner')).toEqual({ title: `New lead: ${NAME}`, message: 'Rahul added this lead and assigned it to you.' });
    expect(contextCopyFor('lead.created', ctx, 'other')!.message).toBe('Rahul added this lead and assigned it to Priya.');
    expect(contextCopyFor('lead.stage_changed', { ...ctx, fromStage: 'Level 1', toStage: 'Level 2', nextFollowupType: 'Call', nextFollowupDueAt: '2026-12-19T05:30:00.000Z' }))
      .toEqual({ title: `${NAME} moved to Level 2`, message: 'Rahul moved it from Level 1 to Level 2. Next follow-up: Call on 19 Dec, 11:00 AM.' });
    expect(contextCopyFor('followup.created', { ...ctx, followupType: 'Meeting', followupDueAt: new Date('2026-12-19T05:30:00.000Z') }))
      .toEqual({ title: `Follow-up scheduled: ${NAME}`, message: 'Rahul scheduled a Meeting for 19 Dec, 11:00 AM.' });
    expect(contextCopyFor('followup.completed', { ...ctx, followupType: 'Call', followupDueAt: '2026-12-19T05:30:00.000Z' }))
      .toEqual({ title: `Follow-up done: ${NAME}`, message: 'Rahul marked the Call due 19 Dec, 11:00 AM as done.' });
    expect(contextCopyFor('requirement.received', { ...ctx, requirementTitle: 'Java training', requirementStage: 'Level 3(A)' }))
      .toEqual({ title: `New requirement: ${NAME}`, message: 'Rahul captured "Java training" at Level 3(A).' });
  });

  it('words an owner change for the new owner, the previous owner and everyone else', () => {
    const move = { ...ctx, previousOwnerId: 'a', previousOwnerName: 'Anil', newOwnerId: 'b', newOwnerName: 'Bela' };
    expect(contextCopyFor('lead.owner_changed', move, 'newOwner')).toEqual({ title: `Lead assigned to you: ${NAME}`, message: 'Rahul moved it to you from Anil.' });
    expect(contextCopyFor('lead.owner_changed', move, 'previousOwner')).toEqual({ title: `Lead moved: ${NAME}`, message: 'Rahul moved it to Bela.' });
    expect(contextCopyFor('lead.owner_changed', move, 'other')).toEqual({ title: `Lead reassigned: ${NAME}`, message: 'Rahul moved it from Anil to Bela.' });
  });

  it('words information added from field names and notes', () => {
    expect(contextCopyFor('lead.updated', { ...ctx, fields: ['phone'] })).toEqual({ title: `Lead details updated: ${NAME}`, message: 'Rahul updated phone number.' });
    expect(contextCopyFor('lead.note_added', ctx)!.message).toBe('Rahul added a note.');
    expect(contextCopyFor('lead.updated', { ...ctx, fields: ['phone'], noteAdded: true })!.message).toBe('Rahul updated phone number and added a note.');
  });

  it('returns null without a lead name or for codes with fixed wording only', () => {
    expect(contextCopyFor('lead.created', { actorName: 'Rahul' })).toBeNull();
    expect(contextCopyFor('requirement.matched', ctx)).toBeNull();
  });
});

describe('catalogue', () => {
  it('adds team leads and managers to the four big events and makes edits and notes notify the owner', () => {
    const leaders = Object.entries(SALES_CRM_LIFECYCLE_EVENTS).filter(([, c]: any) => c.notifyLeaders).map(([code]) => code).sort();
    expect(leaders).toEqual(['lead.created', 'lead.owner_changed', 'lead.stage_changed', 'requirement.received']);
    expect(SALES_CRM_LIFECYCLE_EVENTS['lead.updated'].notifyStakeholders).toBe(true);
    expect(SALES_CRM_LIFECYCLE_EVENTS['lead.note_added'].notifyStakeholders).toBe(true);
  });

  it('sends every lead notification to Sales CRM administrators too (owner: "all notifications should go to the super admin")', () => {
    for (const code of ['lead.created', 'lead.stage_changed', 'followup.created', 'followup.completed', 'requirement.received', 'lead.owner_changed', 'lead.updated', 'lead.note_added'] as const) {
      expect({ code, notifyAdmins: SALES_CRM_LIFECYCLE_EVENTS[code].notifyAdmins }).toEqual({ code, notifyAdmins: true });
    }
  });
});

describe('Sales CRM group in the bell', () => {
  it('puts every Sales CRM row in its own group, even when its text says overdue', () => {
    expect(classifyNotification({ entityType: 'sales_crm', title: 'Follow-up done: Overdue Ltd', type: 'WARNING' })).toBe(NotificationCategory.SALES_CRM);
    expect(classifyNotification({ entityType: 'sales_crm_digest', title: '3 overdue follow-ups' })).toBe(NotificationCategory.SALES_CRM);
    expect(classifyNotification({ entityType: 'Ticket', title: 'Ticket overdue' })).toBe(NotificationCategory.IMPORTANT_URGENT);
  });
});

function harness(recipients: string[], extra: Record<string, any> = {}) {
  const rows: any[] = [];
  const crmRows: any[] = [];
  const tx: any = {
    lead: { findUnique: jest.fn(async () => ({ ...LEAD, ownerId: 'owner' })) },
    followUp: { findUnique: jest.fn(async () => ({ leadId: 'lead1', type: 'Call', dueAt: new Date('2026-12-19T05:30:00.000Z') })) },
    requirement: { findUnique: jest.fn(async () => ({ leadId: 'lead1', title: 'Java training' })) },
    user: { findMany: jest.fn(async ({ where }: any) => where.id.in.map((id: string) => ({ id, name: ({ actor: 'Rahul', owner: 'Priya', a: 'Anil', b: 'Bela' } as any)[id] ?? id }))) },
    salesCrmNotification: {
      upsert: jest.fn(async ({ create }: any) => { const row = { id: `crm-${crmRows.length}`, createdAt: new Date(), ...create }; crmRows.push(row); return row; }),
      findFirst: jest.fn(async ({ where }: any) => [...crmRows].reverse().find((r) => r.targetUserId === where.targetUserId && r.actorId === where.actorId && r.leadId === where.leadId && where.eventType.in.includes(r.eventType)) ?? null),
      update: jest.fn(async ({ where, data }: any) => Object.assign(crmRows.find((r) => r.id === where.id), data)),
    },
    notification: {
      upsert: jest.fn(async ({ create }: any) => { const row = { id: `apex-${rows.length}`, isRead: false, ...create }; rows.push(row); return row; }),
      findFirst: jest.fn(async ({ where }: any) => rows.find((r) => r.userId === where.userId && r.dedupeKey === where.dedupeKey && r.isRead === where.isRead) ?? null),
      update: jest.fn(async ({ where, data }: any) => Object.assign(rows.find((r) => r.id === where.id), data)),
    },
    ...extra,
  };
  const resolver = { resolve: jest.fn(async () => recipients), dashboardObservers: jest.fn(async () => []) };
  const notifications = new SalesCrmNotificationService({ deliver: jest.fn() } as any);
  const events = new SalesCrmEventsService({ record: jest.fn() } as any, resolver as any, notifications);
  return { tx, rows, crmRows, events, resolver };
}

describe('events: wording, one notification per action and grouping', () => {
  it('writes POC-first wording read by the server, never producer free text', async () => {
    const h = harness(['owner']);
    await h.events.record(h.tx, { eventType: 'followup.created', aggregateId: 'f1', actorId: 'actor', leadId: 'lead1', followupId: 'f1', metadata: { source: 'MANUAL', company: 'Sentinel Co', note: 'Sentinel note' } as any });
    expect(h.rows[0]).toMatchObject({ title: `Follow-up scheduled: ${NAME}`, message: 'Rahul scheduled a Call for 19 Dec, 11:00 AM.', entityType: 'sales_crm' });
    expect(JSON.stringify(h.rows)).not.toContain('Sentinel');
  });

  it('uses each recipient\'s own wording for an owner change', async () => {
    const h = harness(['b', 'a', 'lead-of-b']);
    await h.events.record(h.tx, { eventType: 'lead.owner_changed', aggregateId: 'lead1', actorId: 'actor', leadId: 'lead1', metadata: { fromOwnerId: 'a', toOwnerId: 'b' } });
    expect(h.rows.map((r) => r.title)).toEqual([`Lead assigned to you: ${NAME}`, `Lead moved: ${NAME}`, `Lead reassigned: ${NAME}`]);
  });

  it('a silent event is audited and refreshes the actor but notifies nobody', async () => {
    const h = harness(['owner']);
    const out = await h.events.record(h.tx, { eventType: 'followup.created', aggregateId: 'f1', actorId: 'actor', leadId: 'lead1', followupId: 'f1', silent: true });
    expect(h.resolver.resolve).not.toHaveBeenCalled();
    expect(h.rows).toHaveLength(0);
    expect(out).toEqual([expect.objectContaining({ userId: 'actor', notificationId: null, popup: false })]);
  });

  it('falls back to the fixed copy when the lead cannot be read', async () => {
    const h = harness(['owner'], { lead: { findUnique: jest.fn(async () => { throw new Error('db down'); }) } });
    await h.events.record(h.tx, { eventType: 'lead.created', aggregateId: 'lead1', actorId: 'actor', leadId: 'lead1' });
    expect(h.rows[0]).toMatchObject({ title: 'New lead assigned', message: 'A lead was assigned to you.' });
  });

  it('groups edits and notes by the same person on the same lead into one unread row', async () => {
    const h = harness(['owner']);
    await h.events.record(h.tx, { eventType: 'lead.updated', aggregateId: 'lead1', actorId: 'actor', leadId: 'lead1', metadata: { fields: ['phone'] } });
    const second = await h.events.record(h.tx, { eventType: 'lead.note_added', aggregateId: 'lead1', actorId: 'actor', leadId: 'lead1', metadata: { noteId: 'n1' } });
    expect(h.rows).toHaveLength(1);
    expect(h.rows[0]).toMatchObject({ title: `Lead details updated: ${NAME}`, message: 'Rahul updated phone number and added a note.' });
    expect(second[0]).toMatchObject({ userId: 'owner', notificationId: 'apex-0', popup: false });
    expect(h.crmRows[0].metadata).toEqual({ fields: ['phone'], noteAdded: true });
  });

  it('starts a new row once the earlier one was read', async () => {
    const h = harness(['owner']);
    await h.events.record(h.tx, { eventType: 'lead.updated', aggregateId: 'lead1', actorId: 'actor', leadId: 'lead1', metadata: { fields: ['phone'] } });
    h.rows[0].isRead = true;
    await h.events.record(h.tx, { eventType: 'lead.updated', aggregateId: 'lead1', actorId: 'actor', leadId: 'lead1', metadata: { fields: ['email'] } });
    expect(h.rows.map((r) => r.message)).toEqual(['Rahul updated phone number.', 'Rahul updated email.']);
  });
});

describe('recipients: team lead and manager', () => {
  function resolverFor(eventType: any) {
    const tx: any = {
      lead: { findUnique: jest.fn(async () => ({ ownerId: 'owner' })), count: jest.fn(async () => 1) },
      user: {
        findUnique: jest.fn(async () => ({ departmentId: 'd1', salesCrmMember: { departmentId: 'd1' }, departmentMemberships: [] })),
        findMany: jest.fn(async ({ where }: any) => (where.id ? where.id.in.map((id: string) => ({ id })) : [{ id: 'admin' }])),
      },
      team: { findMany: jest.fn(async () => [{ teamLeadId: 'tl' }]) },
      managerDeptAccess: { findMany: jest.fn(async () => [{ managerId: 'mgr' }, { managerId: 'owner' }]) },
    };
    const resolver = new SalesCrmRecipientResolverService({ snapshot: jest.fn(async (id: string) => ({ hasWorkspaceAccess: true, actions: id === 'admin' ? ['crm.access.admin'] : [] })) } as any, { buildLeadWhereForUser: jest.fn(async () => ({})) } as any);
    return resolver.resolve(tx, { eventType, actorId: 'actor', leadId: 'lead1' });
  }

  it('adds the owner\'s team lead and manager, the CRM administrator and the person who made the change, to a new lead and a stage change', async () => {
    expect((await resolverFor('lead.created')).sort()).toEqual(['actor', 'admin', 'mgr', 'owner', 'tl']);
    expect((await resolverFor('lead.stage_changed')).sort()).toEqual(['actor', 'admin', 'mgr', 'owner', 'tl']);
  });

  it('leaves team lead and manager out of edits; the administrator still gets them', async () => {
    expect((await resolverFor('lead.updated')).sort()).toEqual(['actor', 'admin', 'owner']);
  });
});

describe('administrators see their own changes', () => {
  function world(eventType: any) {
    const tx: any = {
      lead: { findUnique: jest.fn(async () => ({ ownerId: 'boss' })), count: jest.fn(async () => 1) },
      user: { findUnique: jest.fn(async () => null), findMany: jest.fn(async ({ where }: any) => (where.id ? where.id.in.map((id: string) => ({ id })) : [{ id: 'boss' }, { id: 'rep' }])) },
    };
    const snapshot = jest.fn(async (id: string) => ({ hasWorkspaceAccess: true, actions: id === 'boss' ? ['crm.access.admin'] : [] }));
    const resolver = new SalesCrmRecipientResolverService({ snapshot } as any, { buildLeadWhereForUser: jest.fn(async () => ({})), buildRequirementWhere: jest.fn(async () => ({})) } as any);
    return resolver.resolve(tx, { eventType, actorId: 'boss', leadId: 'lead1' });
  }

  it('an administrator who made a lead change (and owns the lead) still gets it', async () => {
    expect(await world('lead.stage_changed')).toEqual(['boss']);
  });

  it('only for the lead notifications, not other administrator events', async () => {
    expect(await world('requirement.status_changed')).toEqual([]);
  });

  it('their copy says "You" and never pops up', async () => {
    const h = harness(['actor', 'owner']);
    const out = await h.events.record(h.tx, { eventType: 'lead.stage_changed', aggregateId: 'lead1', actorId: 'actor', leadId: 'lead1', metadata: { fromStage: 'Level 0', toStage: 'Level 1' } });
    expect(h.rows.map((r) => [r.userId, r.message])).toEqual([['actor', 'You moved it from Level 0 to Level 1.'], ['owner', 'Rahul moved it from Level 0 to Level 1.']]);
    expect(out.find((e: any) => e.userId === 'actor')).toMatchObject({ popup: false });
  });
});

describe('recipients: previous owner on reassignment', () => {
  it('checks scope on the transaction, so the read grant written in the same transaction counts', async () => {
    const tx: any = {
      lead: { findUnique: jest.fn(async () => ({ ownerId: 'b' })), count: jest.fn(async () => 1) },
      user: { findUnique: jest.fn(async () => null), findMany: jest.fn(async ({ where }: any) => (where.id ? where.id.in.map((id: string) => ({ id })) : [])) },
    };
    const access = { buildLeadWhereForUser: jest.fn(async () => ({})) };
    const resolver = new SalesCrmRecipientResolverService({ snapshot: jest.fn(async () => ({ hasWorkspaceAccess: true, actions: [] })) } as any, access as any);
    const ids = await resolver.resolve(tx, { eventType: 'lead.owner_changed', actorId: 'actor', leadId: 'lead1', explicitTargetUserIds: ['b'], previousOwnerId: 'a' });
    expect(ids.sort()).toEqual(['a', 'actor', 'b']);
    for (const call of access.buildLeadWhereForUser.mock.calls as any[]) expect(call[2]).toEqual({ db: tx });
  });
});

describe('daily overdue summary', () => {
  it('counts yesterday separately and names the oldest lead', () => {
    expect(overdueDigestCopy({ yesterday: 2, older: 3, oldestLead: NAME, oldestDays: 6 }))
      .toEqual({ title: '5 overdue follow-ups', message: `2 from yesterday, 3 from the last 7 days. Oldest: ${NAME}, 6 days overdue.` });
    expect(overdueDigestCopy({ yesterday: 1, older: 0, oldestLead: NAME, oldestDays: 1 }))
      .toEqual({ title: '1 overdue follow-up', message: `1 from yesterday. Oldest: ${NAME}, 1 day overdue.` });
  });

  it('uses India midnight for the day boundary', () => {
    expect(istDayStart(new Date('2026-12-18T04:00:00.000Z')).toISOString()).toBe('2026-12-17T18:30:00.000Z');
    expect(istDayStart(new Date('2026-12-18T19:00:00.000Z')).toISOString()).toBe('2026-12-18T18:30:00.000Z');
  });

  it('writes one bell-only row per owner per day and marks the previous one read', async () => {
    const now = new Date('2026-12-18T04:00:00.000Z'); // 9:30 AM IST
    const created: any[] = [];
    const prisma: any = {
      followUp: { findMany: jest.fn(async () => [
        { dueAt: new Date('2026-12-12T06:00:00.000Z'), lead: { ownerId: 'u1', ...LEAD } },
        { dueAt: new Date('2026-12-17T06:00:00.000Z'), lead: { ownerId: 'u1', poc: 'Other', company: 'X' } },
        { dueAt: new Date('2026-12-17T07:00:00.000Z'), lead: { ownerId: 'gone', poc: 'P', company: 'C' } },
      ]) },
      user: { findUnique: jest.fn(async ({ where }: any) => ({ isActive: where.id !== 'gone', isSystemAccount: false })) },
      notification: {
        findFirst: jest.fn(async ({ where }: any) => created.find((r) => r.userId === where.userId && r.dedupeKey === where.dedupeKey) ?? null),
        create: jest.fn(async ({ data }: any) => { created.push(data); return data; }),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
    };
    const service = new SalesCrmOverdueDigestService(prisma, { snapshot: jest.fn(async () => ({ hasWorkspaceAccess: true })) } as any);
    expect(await service.run(now)).toBe(1);
    expect(await service.run(now)).toBe(0); // a second run the same day adds nothing
    expect(prisma.followUp.findMany.mock.calls[0][0].where).toEqual({ status: 'Pending', dueAt: { gte: new Date('2026-12-10T18:30:00.000Z'), lt: new Date('2026-12-17T18:30:00.000Z') }, lead: { deletedAt: null } });
    expect(created).toEqual([{ userId: 'u1', title: '2 overdue follow-ups', message: `1 from yesterday, 1 from the last 7 days. Oldest: ${NAME}, 6 days overdue.`, type: 'INFO', link: '/sales-crm/leads?overdue=1', entityType: 'sales_crm_digest', dedupeKey: 'crm-overdue:2026-12-18' }]);
    expect(prisma.notification.updateMany).toHaveBeenCalledWith({ where: { userId: 'u1', entityType: 'sales_crm_digest', isRead: false, NOT: { dedupeKey: 'crm-overdue:2026-12-18' } }, data: { isRead: true } });
  });
});
