/**
 * Canonical CRM activity model (2026-12-01): one classification for every Activity KPI, chart, table and export, and for the
 * Leads & Follow-up conversion rate. Pure functions first, then the AnalyticsService loaders with a mocked database.
 */
import { ForbiddenException } from '@nestjs/common';
import {
  CATEGORY_COLUMNS,
  TimeBucket,
  bucketIndex,
  classifyClientActivity,
  classifyLeadActivity,
  classifyRequirementActivity,
  computeActivitySection,
  conversionByPersonOverTime,
  countByPersonOverTime,
  dedupeEvents,
  followupEvents,
  rate,
} from '../../src/modules/business/sales-crm/analytics/analytics-activity';
import { AnalyticsService } from '../../src/modules/business/sales-crm/analytics/analytics.service';

const at = (iso: string) => new Date(iso);
const lead = (id: string, activityType: string, over: Partial<{ leadId: string; newStage: string | null; occurredAt: Date; createdById: string | null; stageDetails: unknown }> = {}) =>
  classifyLeadActivity({ id, leadId: over.leadId ?? 'L1', activityType, newStage: over.newStage ?? null, occurredAt: over.occurredAt ?? at('2026-11-03T06:00:00Z'), createdById: over.createdById === undefined ? 'u1' : over.createdById, stageDetails: over.stageDetails });

// Two Monday-to-Sunday weeks in UTC for the pure tests.
const WEEKS: TimeBucket[] = [
  { key: '2026-11-02', label: 'W1', start: at('2026-11-02T00:00:00Z'), end: at('2026-11-09T00:00:00Z') },
  { key: '2026-11-09', label: 'W2', start: at('2026-11-09T00:00:00Z'), end: at('2026-11-16T00:00:00Z') },
];
const PEOPLE = [{ id: 'u1', name: 'Asha' }, { id: 'u2', name: 'Bala' }, { id: 'u3', name: 'Chitra' }];

describe('canonical classification', () => {
  it('primary category precedence: stage change, information added, call, meeting, then other lead activity', () => {
    expect(lead('a', 'Status Changed', { newStage: 'Level 2' })?.category).toBe('stageChange');
    expect(lead('b', 'Stage Change', { newStage: 'Level 2' })?.category).toBe('stageChange');
    expect(lead('c', 'Lead Updated', { stageDetails: { addedFields: ['industry', 'website'] } })).toMatchObject({ category: 'informationAdded', fieldsAdded: 2 });
    expect(lead('d', 'Call')?.category).toBe('call');
    expect(lead('e', 'Meeting')?.category).toBe('meeting');
    for (const other of ['Note', 'Email', 'Email Logged', 'WhatsApp Logged', 'Created', 'Owner Changed', 'Deal Added', 'Visited office']) expect(lead(other, other)?.category).toBe('otherLead');
    expect(CATEGORY_COLUMNS).toEqual(['otherLead', 'call', 'meeting', 'followup', 'requirement', 'client', 'informationAdded', 'stageChange']);
  });

  it('system rows and mirrors are not user work', () => {
    expect(lead('x', 'Call', { createdById: null })).toBeNull();
    for (const mirror of ['Follow-up Added', 'Follow-up Updated', 'Follow-up Done', 'Requirement Added', 'Requirement Updated']) expect(lead(mirror, mirror)).toBeNull();
    for (const delivery of ['Email Failed', 'WhatsApp Failed', 'Teams Failed', 'WhatsApp Opened']) expect(lead(delivery, delivery)).toBeNull();
    // An edit that filled no empty field is not counted.
    expect(lead('u', 'Lead Updated', { stageDetails: { addedFields: [] } })).toBeNull();
    expect(lead('v', 'Lead Updated')).toBeNull();
    // Background trainer-matching notes on a requirement are not work; a hand-written requirement note is.
    for (const metadata of [{ matchCount: 3 }, { reason: 'NO_TECHNOLOGIES' }, { error: 'timeout' }]) {
      expect(classifyRequirementActivity({ id: 'n', requirementId: 'R1', leadId: 'L1', activityType: 'NOTE', metadata, occurredAt: at('2026-11-03T00:00:00Z'), createdById: 'u1' })).toBeNull();
    }
    expect(classifyRequirementActivity({ id: 'n2', requirementId: 'R1', leadId: 'L1', activityType: 'NOTE', metadata: {}, occurredAt: at('2026-11-03T00:00:00Z'), createdById: 'u1' })?.category).toBe('requirement');
  });

  it('calls and meetings are only explicit logged activities; a scheduled call or meeting follow-up is a follow-up', () => {
    const scheduled = followupEvents({ id: 'F1', leadId: 'L1', createdAt: at('2026-11-03T00:00:00Z'), createdById: 'u1', completedAt: null, status: 'Pending' }, null, { created: true, completed: true });
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0].category).toBe('followup');
    const requirementCall = classifyRequirementActivity({ id: 'r1', requirementId: 'R1', leadId: null, activityType: 'CALL', metadata: {}, occurredAt: at('2026-11-03T00:00:00Z'), createdById: 'u1' });
    expect(requirementCall).toMatchObject({ category: 'call', source: 'requirement' });
    const clientMeeting = classifyClientActivity({ id: 'c1', activityType: 'MEETING', occurredAt: at('2026-11-03T00:00:00Z'), createdById: 'u1' });
    expect(clientMeeting).toMatchObject({ category: 'meeting', source: 'client' });
  });

  it('requirement actions are requirement work; client notes and emails are client work', () => {
    for (const type of ['CREATED', 'UPDATED', 'STATUS_CHANGED', 'TRAINER_SELECTED', 'TRAINER_APPROVED', 'TRAINER_REJECTED', 'TRANSFERRED_TO_PIPELINE', 'EMAIL']) {
      expect(classifyRequirementActivity({ id: type, requirementId: 'R1', leadId: 'L1', activityType: type, metadata: {}, occurredAt: at('2026-11-03T00:00:00Z'), createdById: 'u1' })).toMatchObject({ category: 'requirement', source: 'requirement' });
    }
    expect(classifyClientActivity({ id: 'c2', activityType: 'NOTE', occurredAt: at('2026-11-03T00:00:00Z'), createdById: 'u1' })?.category).toBe('client');
  });

  it('a follow-up completes once, credited to the person who completed it; creation is a separate event', () => {
    const row = { id: 'F2', leadId: 'L1', createdAt: at('2026-11-03T00:00:00Z'), createdById: 'u1', completedAt: at('2026-11-10T00:00:00Z'), status: 'Completed' };
    const events = dedupeEvents([...followupEvents(row, 'u2', { created: true, completed: true }), ...followupEvents(row, 'u2', { created: false, completed: true })]);
    expect(events.map((e) => e.key)).toEqual(['followup:F2:created', 'followup:F2:completed']);
    expect(events[1]).toMatchObject({ actorId: 'u2', followupCompleted: true });
    // Without a Follow-up Done row naming the completer, the follow-up's creator is credited.
    expect(followupEvents(row, null, { created: false, completed: true })[0].actorId).toBe('u1');
  });

  it('deduplicates by source and record id', () => {
    const events = dedupeEvents([lead('same', 'Call'), lead('same', 'Call'), lead('other', 'Call'), null]);
    expect(events).toHaveLength(2);
  });
});

describe('Activity section aggregation', () => {
  const events = dedupeEvents([
    lead('s1', 'Status Changed', { leadId: 'L1', newStage: 'Level 2' }),
    lead('s2', 'Status Changed', { leadId: 'L1', newStage: 'Level 3' }), // a second move on the same lead
    lead('i1', 'Lead Updated', { leadId: 'L2', stageDetails: { addedFields: 'industry, website, location' } }),
    lead('c1', 'Call', { leadId: 'L3', occurredAt: at('2026-11-10T06:00:00Z') }),
    lead('m1', 'Meeting', { leadId: 'L3', occurredAt: at('2026-11-10T07:00:00Z') }),
    lead('n1', 'Note', { leadId: 'L4', createdById: 'u2' }),
    ...followupEvents({ id: 'F1', leadId: 'L1', createdAt: at('2026-11-03T00:00:00Z'), createdById: 'u1', completedAt: at('2026-11-04T00:00:00Z'), status: 'Completed' }, null, { created: true, completed: true }),
    classifyRequirementActivity({ id: 'r1', requirementId: 'R1', leadId: 'L5', activityType: 'STATUS_CHANGED', metadata: {}, occurredAt: at('2026-11-05T00:00:00Z'), createdById: 'u1' }),
    classifyClientActivity({ id: 'k1', activityType: 'EMAIL', occurredAt: at('2026-11-05T00:00:00Z'), createdById: 'u1' }),
    lead('out', 'Call', { createdById: 'stranger' }), // outside the people in view
  ]);
  const report = computeActivitySection(events, PEOPLE, WEEKS);

  it('KPIs from unique canonical events; information fields are a field count; nobody outside the view is counted', () => {
    expect(report.kpis).toEqual({ totalActivities: 10, leadActivities: 6, completedCalls: 1, meetingsHeld: 1, requirementActivities: 1, followupsCompleted: 1, informationFieldsAdded: 3, stageChanges: 2 });
  });

  it('activity type by person: one category per event, every person listed with zeros', () => {
    const asha = report.typeByPerson.find((row) => row.personId === 'u1')!;
    expect(asha.counts).toEqual([0, 1, 1, 2, 1, 1, 1, 2]); // other, call, meeting, follow-ups, requirement, client, info, stage
    expect(asha.counts.reduce((a, b) => a + b, 0)).toBe(asha.total);
    expect(report.typeByPerson.find((row) => row.personId === 'u3')!.counts).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('activity over time and calls / meetings over time keep empty buckets', () => {
    expect(report.typeOverTime.map((bucket) => bucket.total)).toEqual([8, 2]);
    expect(report.callsMeetingsOverTime).toEqual([{ key: '2026-11-02', label: 'W1', calls: 0, meetings: 0 }, { key: '2026-11-09', label: 'W2', calls: 1, meetings: 1 }]);
  });

  it('rates count each lead once per person; zero denominators read 0%', () => {
    const asha = report.stageChangeRate.find((row) => row.personId === 'u1')!;
    // Leads worked by Asha: L1 (2 moves + follow-up), L2, L3, L5 = 4; stage-changed: L1 once despite two moves.
    expect(asha).toMatchObject({ numerator: 1, denominator: 4, rate: 25 });
    expect(report.informationAddedRate.find((row) => row.personId === 'u1')).toMatchObject({ numerator: 1, denominator: 4, rate: 25, fieldsAdded: 3 });
    expect(report.stageChangeRate.find((row) => row.personId === 'u3')).toMatchObject({ numerator: 0, denominator: 0, rate: 0 });
    expect(rate(0, 0)).toBe(0);
    expect(rate(5, 4)).toBe(100);
  });

  it('work distribution is by source domain and sorted by total; the table uses the same numbers', () => {
    expect(report.workDistribution[0]).toMatchObject({ personId: 'u1', counts: [5, 2, 1, 1] }); // lead, follow-up, requirement, client
    expect(report.workDistribution.map((row) => row.personId)).toEqual(['u1', 'u2', 'u3']);
    expect(report.table.find((row) => row.personId === 'u2')).toMatchObject({ totalActivities: 1, leadActivities: 1, completedCalls: 0 });
  });
});

describe('Leads & Follow-up conversion rate by person over time', () => {
  it('converted ÷ worked per person per bucket, each lead once, never negative, 0% when nothing was worked', () => {
    const events = dedupeEvents([
      lead('a', 'Status Changed', { leadId: 'L1', newStage: 'Level 5' }),
      lead('b', 'Status Changed', { leadId: 'L1', newStage: 'Level 6' }), // same lead, same bucket: still one conversion
      lead('c', 'Status Changed', { leadId: 'L1', newStage: 'Level 4' }), // a reverse move never subtracts
      lead('d', 'Call', { leadId: 'L2' }),
      lead('e', 'Call', { leadId: 'L3' }),
      lead('f', 'Status Changed', { leadId: 'L4', newStage: 'Closed', occurredAt: at('2026-11-10T00:00:00Z'), createdById: 'u2' }),
    ]);
    const rows = conversionByPersonOverTime(events, PEOPLE, WEEKS);
    expect(rows.find((row) => row.personId === 'u1')).toMatchObject({ converted: [1, 0], worked: [3, 0], rate: [33.3, 0] });
    expect(rows.find((row) => row.personId === 'u2')).toMatchObject({ converted: [0, 1], worked: [0, 1], rate: [0, 100] });
    expect(rows.find((row) => row.personId === 'u3')).toMatchObject({ converted: [0, 0], rate: [0, 0] });
  });

  it('counts per person per bucket keep every person and every bucket', () => {
    const rows = countByPersonOverTime([{ personId: 'u2', at: at('2026-11-10T00:00:00Z') }, { personId: 'stranger', at: at('2026-11-03T00:00:00Z') }, { personId: null, at: at('2026-11-03T00:00:00Z') }], PEOPLE, WEEKS);
    expect(rows.map((row) => row.counts)).toEqual([[0, 0], [0, 1], [0, 0]]);
    expect(bucketIndex(WEEKS, at('2026-11-16T00:00:00Z'))).toBe(-1);
    expect(bucketIndex(WEEKS, at('2026-11-09T00:00:00Z'))).toBe(1);
  });
});

describe('AnalyticsService canonical loaders (scope and filters)', () => {
  const people = [
    { id: 'u1', name: 'Asha', departmentId: 'd1', department: { name: 'Sales' }, role: { name: 'EMPLOYEE' }, salesCrmMember: null },
    { id: 'u2', name: 'Bala', departmentId: 'd2', department: { name: 'Training' }, role: { name: 'EMPLOYEE' }, salesCrmMember: null },
  ];
  const build = () => {
    const prisma: any = {
      user: { findMany: jest.fn().mockResolvedValue(people) },
      team: { findMany: jest.fn().mockResolvedValue([]) },
      leadActivity: { findMany: jest.fn().mockResolvedValue([]) },
      followUp: { findMany: jest.fn().mockResolvedValue([]) },
      salesCrmRequirementActivity: { findMany: jest.fn().mockResolvedValue([]) },
      salesCrmClientActivity: { findMany: jest.fn().mockResolvedValue([]) },
      lead: { findMany: jest.fn().mockResolvedValue([]), groupBy: jest.fn().mockResolvedValue([]) },
    };
    const access: any = {
      resolveEffectiveScope: jest.fn().mockResolvedValue({ level: 'DEPARTMENT', userIds: ['u1', 'u2'], departmentIds: ['d1', 'd2'] }),
      buildLeadWhereForUser: jest.fn().mockResolvedValue({ deletedAt: null }),
    };
    const service = new AnalyticsService(prisma, access, {} as any, { canViewContact: () => false } as any);
    const user = { id: 'u1', salesCrmEntitlement: { userId: 'u1', hasWorkspaceAccess: true } };
    return { service, prisma, user };
  };
  const query = (over: Record<string, unknown> = {}) => ({ from: '2026-11-01', to: '2026-11-30', ...over }) as any;

  it('reads only the authorized people\'s work, narrowed by Department and Owner; an outside person is refused', async () => {
    const { service, prisma, user } = build();
    const result = await service.activityEvents(query({ departmentId: 'd2' }), user);
    expect(result.people.map((p) => p.id)).toEqual(['u2']);
    for (const call of [prisma.leadActivity.findMany.mock.calls[0], prisma.salesCrmRequirementActivity.findMany.mock.calls[0], prisma.salesCrmClientActivity.findMany.mock.calls[0]]) {
      expect(JSON.stringify(call[0].where)).toContain('"createdById":{"in":["u2"]}');
    }
    await expect(service.activityEvents(query({ employeeId: 'stranger' }), user)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('a lead filter applies through each record\'s lead; client activity (no lead) is left out instead of being matched', async () => {
    const { service, prisma, user } = build();
    await service.activityEvents(query({ leadSource: 'Web' }), user);
    expect(prisma.salesCrmClientActivity.findMany).not.toHaveBeenCalled();
    expect(JSON.stringify(prisma.salesCrmRequirementActivity.findMany.mock.calls[0][0].where)).toContain('"requirement":{"lead"');
    expect(JSON.stringify(prisma.leadActivity.findMany.mock.calls[0][0].where)).toContain('"leadSource"');
  });

  it('end to end: rows become unique events, mirrors and system rows dropped, the completer credited', async () => {
    const { service, prisma, user } = build();
    const when = at('2026-11-05T06:00:00Z');
    prisma.leadActivity.findMany.mockImplementation(async (args: any) => {
      const where = JSON.stringify(args.where);
      if (where.includes('"activityType":"Lead Updated"')) return [{ id: 'la3', stageDetails: { addedFields: ['industry'] } }];
      if (where.includes('"activityType":"Follow-up Done"')) return [{ createdById: 'u2', stageDetails: { completedFollowupId: 'F1' } }];
      return [
        { id: 'la1', leadId: 'L1', activityType: 'Call', newStage: null, occurredAt: when, createdById: 'u1' },
        { id: 'la2', leadId: 'L1', activityType: 'Follow-up Done', newStage: null, occurredAt: when, createdById: 'u2' },
        { id: 'la3', leadId: 'L2', activityType: 'Lead Updated', newStage: null, occurredAt: when, createdById: 'u1' },
      ];
    });
    prisma.followUp.findMany.mockImplementation(async (args: any) => {
      const completed = JSON.stringify(args.where).includes('"status":"Completed"');
      return completed ? [{ id: 'F1', leadId: 'L1', createdAt: when, createdById: 'u1', completedAt: when, status: 'Completed' }] : [];
    });
    prisma.salesCrmRequirementActivity.findMany.mockResolvedValue([
      { id: 'ra1', requirementId: 'R1', activityType: 'NOTE', metadata: { matchCount: 4 }, occurredAt: when, createdById: 'u1', requirement: { leadId: 'L1' } },
      { id: 'ra2', requirementId: 'R1', activityType: 'TRAINER_SELECTED', metadata: {}, occurredAt: when, createdById: 'u1', requirement: { leadId: 'L1' } },
    ]);
    const { events } = await service.activityEvents(query(), user);
    expect(events.map((e) => `${e.key}:${e.category}:${e.actorId}`).sort()).toEqual([
      'followup:F1:completed:followup:u2', 'lead:la1:call:u1', 'lead:la3:informationAdded:u1', 'requirement:ra2:requirement:u1',
    ]);
  });

  it('Leads & Follow-up visuals: all 17 stages in CRM order with zeros and percentages; leads by person keeps zero rows', async () => {
    const { service, prisma, user } = build();
    prisma.lead.groupBy.mockImplementation(async (args: any) => (args.by[0] === 'leadStage' ? [{ leadStage: 'Level 2', _count: { _all: 3 } }, { leadStage: 'Cold', _count: { _all: 1 } }] : [{ ownerId: 'u2', _count: { _all: 4 } }]));
    prisma.lead.findMany.mockResolvedValue([{ createdAt: at('2026-11-10T06:00:00Z') }, { createdAt: at('2026-11-03T06:00:00Z') }, { createdAt: at('2026-11-04T06:00:00Z') }]);
    const visuals = await service.leadsFollowupVisuals(query(), query(), user, WEEKS);
    expect(visuals.leadsByStage).toHaveLength(17);
    expect(visuals.leadsByStage.slice(0, 3)).toEqual([{ stage: 'Created', leads: 0, percent: 0 }, { stage: 'Cold', leads: 1, percent: 25 }, { stage: 'Level 0', leads: 0, percent: 0 }]);
    expect(visuals.leadsByStage.find((row) => row.stage === 'Level 2')).toEqual({ stage: 'Level 2', leads: 3, percent: 75 });
    expect(visuals.leadsByPerson).toEqual([{ personId: 'u2', personName: 'Bala', leads: 4 }, { personId: 'u1', personName: 'Asha', leads: 0 }]);
    expect(visuals.leadsOverTime).toEqual([2, 1]);
    // Leads by Department source: leads created in the period (one grouped query with the period), by the current owner's department.
    expect(visuals.createdByOwnerDepartment).toEqual([{ departmentId: 'd2', departmentName: 'Training', leads: 4 }]);
    const periodGroup = prisma.lead.groupBy.mock.calls.find((call: any[]) => call[0].by[0] === 'ownerId' && JSON.stringify(call[0].where).includes('"createdAt"'));
    expect(periodGroup).toBeDefined();
    expect(prisma.lead.findMany.mock.calls.every((call: any[]) => JSON.stringify(call[0].select) === '{"createdAt":true}')).toBe(true);
    expect(visuals.followupsCreated.map((row) => row.counts)).toEqual([[0, 0], [0, 0]]);
  });
});
