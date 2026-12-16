/**
 * Overview achievement cards (2026-12-02): the pure ranking rules first, then the AnalyticsService loader with a mocked database
 * (actor attribution, period and scope in every read, partial failure).
 */
import { ForbiddenException } from '@nestjs/common';
import { ActivityEvent, classifyLeadActivity, followupEvents } from '../../src/modules/business/sales-crm/analytics/analytics-activity';
import {
  ACHIEVEMENT_KEYS,
  ACHIEVEMENT_TITLES,
  AchievementInputs,
  LeadStageHistory,
  StageTransitionRow,
  computeAchievements,
  rankLaggards,
  rankLeaders,
  stageAt,
  unavailableAchievements,
} from '../../src/modules/business/sales-crm/analytics/analytics-achievements';
import { AnalyticsService } from '../../src/modules/business/sales-crm/analytics/analytics.service';

const at = (iso: string) => new Date(iso);
const WHEN = at('2026-11-05T06:00:00Z');
const PEOPLE = [{ id: 'u1', name: 'Asha' }, { id: 'u2', name: 'Bala' }, { id: 'u3', name: 'Chitra' }];

let seq = 0;
/** A stage change as both the canonical event (work) and the transition row (credit), as the service produces them. */
const move = (actorId: string, leadId: string, previousStage: string, newStage: string, occurredAt = WHEN) => {
  const id = `sc${++seq}`;
  const event = classifyLeadActivity({ id, leadId, activityType: 'Status Changed', newStage, occurredAt, createdById: actorId }) as ActivityEvent;
  const row: StageTransitionRow = { id, leadId, actorId, previousStage, newStage, occurredAt };
  return { event, row };
};
const work = (actorId: string, leadId: string, type = 'Note', occurredAt = WHEN) =>
  classifyLeadActivity({ id: `w${++seq}`, leadId, activityType: type, newStage: null, occurredAt, createdById: actorId }) as ActivityEvent;

const inputs = (over: Partial<AchievementInputs> & { moves?: Array<ReturnType<typeof move>> } = {}): AchievementInputs => {
  const moves = over.moves ?? [];
  return {
    people: PEOPLE,
    events: [...moves.map((m) => m.event), ...(over.events ?? [])],
    createdLeads: over.createdLeads ?? [],
    transitions: over.transitions ?? moves.map((m) => m.row),
    callsDone: over.callsDone ?? [],
    callsDue: over.callsDue ?? [],
    level6History: over.level6History ?? [],
  };
};
const cardOf = (result: ReturnType<typeof computeAchievements>, key: (typeof ACHIEVEMENT_KEYS)[number]) => result.cards.find((card) => card.key === key)!;

describe('achievement cards: order and titles', () => {
  it('eight cards, in the approved order, with the approved titles', () => {
    const result = computeAchievements(inputs());
    expect(result.cards.map((card) => card.title)).toEqual([
      'Lead Generation Champion', 'Top Calling Champion', 'Meeting Maker', 'Meeting Completion Champion',
      'Top Requirement Champion', 'Training Completion Leader', 'Lead Closure', 'Repeat Business Leader',
    ]);
    expect(result.cards.map((card) => card.key)).toEqual([...ACHIEVEMENT_KEYS]);
    expect(Object.keys(ACHIEVEMENT_TITLES)).toHaveLength(8);
  });

  it('all zero: every card says nobody achieved it, with no winner', () => {
    const result = computeAchievements(inputs());
    for (const card of result.cards) expect(card).toMatchObject({ status: 'none', leaders: [] });
  });

  it('unavailable: a card whose rows could not be read has no leader and says why; the other cards still rank', () => {
    const { event, row } = move('u1', 'L1', 'Level 2', 'Level 3');
    const result = computeAchievements({ ...inputs({ moves: [{ event, row }] }), createdLeads: null, level6History: null });
    expect(cardOf(result, 'leadGeneration')).toMatchObject({ status: 'unavailable', leaders: [] });
    expect(cardOf(result, 'leadGeneration').reason).toMatch(/could not be read/);
    expect(cardOf(result, 'repeatBusiness').status).toBe('unavailable');
    expect(cardOf(result, 'meetingMaker')).toMatchObject({ status: 'ok', leaders: [{ personId: 'u1', count: 1 }] });
    expect(unavailableAchievements().cards.every((card) => card.status === 'unavailable')).toBe(true);
  });
});

describe('ranking', () => {
  it('the count decides, never the percentage', () => {
    const leaders = rankLeaders([
      { personId: 'u1', personName: 'Asha', count: 5, numerator: 5, denominator: 50 },
      { personId: 'u2', personName: 'Bala', count: 2, numerator: 2, denominator: 2 },
    ]);
    expect(leaders).toEqual([{ personId: 'u1', personName: 'Asha', count: 5, numerator: 5, denominator: 50, percent: 10 }]);
  });

  it('joint leaders are all kept, each with their own percentage; a zero denominator gives null', () => {
    const leaders = rankLeaders([
      { personId: 'u2', personName: 'Bala', count: 3, numerator: 3, denominator: 4 },
      { personId: 'u1', personName: 'Asha', count: 3, numerator: 3, denominator: 12 },
      { personId: 'u3', personName: 'Chitra', count: 3, numerator: 3, denominator: 0 },
    ]);
    expect(leaders.map((l) => [l.personName, l.percent])).toEqual([['Asha', 25], ['Bala', 75], ['Chitra', null]]);
  });
});


describe('versus: the lagging side (2026-12-02)', () => {
  const row = (personId: string, personName: string, count: number, denominator = 10) => ({ personId, personName, count, numerator: count, denominator });

  it('the lowest count among people with at least one item; people at zero are left out; the count decides, never the percentage', () => {
    const laggards = rankLaggards([row('u1', 'Asha', 9), row('u2', 'Bala', 2, 2), row('u3', 'Chitra', 0), row('u4', 'Dev', 4, 100)]);
    expect(laggards).toEqual([{ personId: 'u2', personName: 'Bala', count: 2, numerator: 2, denominator: 2, percent: 100 }]);
  });

  it('ties at the bottom are all kept, in name order', () => {
    expect(rankLaggards([row('u1', 'Asha', 9), row('u3', 'Chitra', 1), row('u2', 'Bala', 1)]).map((l) => l.personName)).toEqual(['Bala', 'Chitra']);
  });

  it('no versus side for one person, when everyone is level, or when nobody has an item', () => {
    expect(rankLaggards([row('u1', 'Asha', 5), row('u2', 'Bala', 0)])).toEqual([]);
    expect(rankLaggards([row('u1', 'Asha', 3), row('u2', 'Bala', 3)])).toEqual([]);
    expect(rankLaggards([row('u1', 'Asha', 0)])).toEqual([]);
  });

  it('only the five leader cards carry a lagging side; the others and unavailable cards have none', () => {
    const moves = [
      move('u1', 'L1', 'Level 2', 'Level 3'), move('u1', 'L2', 'Level 2', 'Level 3'), move('u2', 'L3', 'Level 2', 'Level 3'),
      move('u1', 'L4', 'Level 3', 'Closed'), move('u1', 'L5', 'Level 3', 'Closed'), move('u2', 'L6', 'Level 3', 'Closed'),
    ];
    const result = computeAchievements(inputs({ moves }));
    expect(cardOf(result, 'meetingMaker')).toMatchObject({ leaders: [{ personId: 'u1', count: 2 }], laggards: [{ personId: 'u2', count: 1 }] });
    expect(cardOf(result, 'leadClosure')).toMatchObject({ leaders: [{ personId: 'u1', count: 2 }], laggards: [] });
    expect(unavailableAchievements().cards.every((card) => card.laggards.length === 0)).toBe(true);
  });
});
describe('transition cards', () => {
  it('credits the actor who moved the lead, counts each lead once per person, and gives separate people separate credit', () => {
    const moves = [
      move('u1', 'L1', 'Level 2', 'Level 3'),
      move('u1', 'L1', 'Level 3(A)', 'Level 3'), // same lead into Level 3 again: still one
      move('u1', 'L2', 'Level 2', 'Level 3'),
      move('u2', 'L1', 'Level 2', 'Level 3'), // another person moving the same lead is credited too
    ];
    const card = cardOf(computeAchievements(inputs({ moves, events: [work('u1', 'L3'), work('u1', 'L4')] })), 'meetingMaker');
    expect(card.leaders).toEqual([{ personId: 'u1', personName: 'Asha', count: 2, numerator: 2, denominator: 4, percent: 50 }]);
    const tie = cardOf(computeAchievements(inputs({ moves: [move('u1', 'L1', 'Level 2', 'Level 3'), move('u2', 'L1', 'Level 2', 'Level 3')] })), 'meetingMaker');
    expect(tie.leaders.map((l) => l.personId)).toEqual(['u1', 'u2']);
  });

  it('a same-stage row is not a transition', () => {
    const card = cardOf(computeAchievements(inputs({ moves: [move('u1', 'L1', 'Level 3', 'Level 3')] })), 'meetingMaker');
    expect(card.status).toBe('none');
  });

  it('Level 4 and Level 4(A) count from any stage; one lead may count under several cards', () => {
    const moves = [
      move('u1', 'L1', 'Level 1', 'Level 4'),
      move('u1', 'L2', 'Level 6', 'Level 4'),
      move('u1', 'L1', 'Level 4', 'Level 4(A)'),
      move('u1', 'L3', 'Hold', 'Level 4(A)'),
      move('u1', 'L4', 'Level 6', 'Level 4(A)'),
    ];
    const result = computeAchievements(inputs({ moves }));
    expect(cardOf(result, 'meetingCompletion').leaders[0]).toMatchObject({ count: 2, denominator: 4 });
    expect(cardOf(result, 'topRequirement').leaders[0]).toMatchObject({ count: 3, denominator: 4 });
  });

  it('Level 4(B) and Closed: the training disclosure and the neutral closure wording', () => {
    const result = computeAchievements(inputs({ moves: [move('u1', 'L1', 'Level 4(A)', 'Level 4(B)'), move('u2', 'L2', 'Level 1', 'Closed')] }));
    expect(cardOf(result, 'trainingCompletion').definition).toBe('Based on leads moved into Level 4(B), indicating training confirmation.');
    const closure = cardOf(result, 'leadClosure');
    expect(closure.leaders[0]).toMatchObject({ personId: 'u2', count: 1 });
    expect(closure.formula).toContain('Closed');
    expect(JSON.stringify(closure)).not.toMatch(/congrat|celebrat|champion|won revenue!|🏆/i);
  });

  it('leads worked: every deliberate lead-linked action, plus leads created; client work (no lead) is not a lead', () => {
    const followup = followupEvents({ id: 'F1', leadId: 'L5', createdAt: WHEN, createdById: 'u1', completedAt: null, status: 'Pending' }, null, { created: true, completed: false });
    const client: ActivityEvent = { key: 'client:c1', source: 'client', recordId: 'c1', actorId: 'u1', occurredAt: WHEN, leadId: null, category: 'client', fieldsAdded: 0, followupCompleted: false, newStage: null };
    const result = computeAchievements(inputs({
      moves: [move('u1', 'L1', 'Level 2', 'Level 3')],
      events: [work('u1', 'L2', 'Call'), work('u1', 'L3', 'Meeting'), ...followup, client],
      createdLeads: [{ leadId: 'L4', creatorId: 'u1' }],
    }));
    expect(cardOf(result, 'meetingMaker').leaders[0]).toMatchObject({ count: 1, denominator: 5 });
  });
});

describe('Repeat Business Leader', () => {
  const history = (leadId: string, currentStage: string, changes: Array<[string, string, string, string]>): LeadStageHistory => ({
    leadId, currentStage, changes: changes.map(([id, previousStage, newStage, when]) => ({ id, previousStage, newStage, occurredAt: at(when) })),
  });

  it('counts only Level 6 → Level 4(A); other moves into Level 4(A) do not count here', () => {
    const repeat = move('u1', 'L1', 'Level 6', 'Level 4(A)');
    const other = move('u1', 'L2', 'Level 5', 'Level 4(A)');
    const result = computeAchievements(inputs({
      moves: [repeat, other],
      level6History: [history('L1', 'Level 4(A)', [[repeat.row.id, 'Level 6', 'Level 4(A)', WHEN.toISOString()]])],
    }));
    expect(cardOf(result, 'repeatBusiness').leaders).toEqual([{ personId: 'u1', personName: 'Asha', count: 1, numerator: 1, denominator: 1, percent: 100 }]);
    expect(cardOf(result, 'topRequirement').leaders[0].count).toBe(2);
  });

  it('the denominator is the leads worked while they were at Level 6, from the recorded history, not the current stage', () => {
    const toL6 = 'h1';
    const leftL6 = 'h2';
    const histories = [
      // L1 sat at Level 6 from 3 Nov to 10 Nov; it is at Level 2 now.
      history('L1', 'Level 2', [[toL6, 'Level 5', 'Level 6', '2026-11-03T00:00:00Z'], [leftL6, 'Level 6', 'Level 2', '2026-11-10T00:00:00Z']]),
      // L2 is at Level 6 now but reached it after the note below.
      history('L2', 'Level 6', [['h3', 'Level 5', 'Level 6', '2026-11-20T00:00:00Z']]),
    ];
    const events = [
      work('u2', 'L1', 'Note', at('2026-11-05T00:00:00Z')), // at Level 6: counts
      work('u2', 'L1', 'Call', at('2026-11-12T00:00:00Z')), // same lead again: once
      work('u2', 'L2', 'Note', at('2026-11-15T00:00:00Z')), // at Level 5 then: not counted
    ];
    const card = cardOf(computeAchievements(inputs({ events, level6History: histories })), 'repeatBusiness');
    expect(card.status).toBe('none');
    // The denominator is still computed per person: give u2 a qualifying move to see it.
    const repeat = move('u2', 'L3', 'Level 6', 'Level 4(A)');
    const withMove = cardOf(computeAchievements(inputs({ events, moves: [repeat], level6History: [...histories, history('L3', 'Level 4(A)', [[repeat.row.id, 'Level 6', 'Level 4(A)', WHEN.toISOString()]])] })), 'repeatBusiness');
    expect(withMove.leaders[0]).toMatchObject({ personId: 'u2', count: 1, denominator: 2, percent: 50 });
  });

  it('stageAt: own row uses its previous stage; a broken chain is unknown, never guessed', () => {
    const h = history('L1', 'Level 4(A)', [['a', 'Level 5', 'Level 6', '2026-11-02T00:00:00Z'], ['b', 'Level 6', 'Level 4(A)', '2026-11-08T00:00:00Z']]);
    expect(stageAt(h, at('2026-11-01T00:00:00Z'))).toBe('Level 5');
    expect(stageAt(h, at('2026-11-05T00:00:00Z'))).toBe('Level 6');
    expect(stageAt(h, at('2026-11-08T00:00:00Z'), 'b')).toBe('Level 6');
    expect(stageAt(h, at('2026-11-09T00:00:00Z'))).toBe('Level 4(A)');
    const broken = history('L2', 'Level 4(A)', [['a', 'Level 5', 'Level 6', '2026-11-02T00:00:00Z'], ['b', 'Level 3', 'Level 4(A)', '2026-11-08T00:00:00Z']]);
    expect(stageAt(broken, at('2026-11-05T00:00:00Z'))).toBeUndefined();
    expect(stageAt(history('L3', 'Level 6', []), WHEN)).toBe('Level 6');
  });

  it('actions on a broken history are left out and the card says so', () => {
    const broken = history('L1', 'Level 4(A)', [['a', 'Level 5', 'Level 6', '2026-11-02T00:00:00Z'], ['b', 'Level 3', 'Level 4(A)', '2026-11-08T00:00:00Z']]);
    const card = cardOf(computeAchievements(inputs({ events: [work('u1', 'L1', 'Note', at('2026-11-05T00:00:00Z'))], level6History: [broken] })), 'repeatBusiness');
    expect(card.notes.join(' ')).toMatch(/1 action on leads with a broken stage history/);
  });
});

describe('Lead Generation Champion', () => {
  it('leads created by the person ÷ every lead created in scope; an uncredited lead is reported, not guessed', () => {
    const result = computeAchievements(inputs({ createdLeads: [
      { leadId: 'L1', creatorId: 'u1' }, { leadId: 'L2', creatorId: 'u1' }, { leadId: 'L3', creatorId: 'u2' }, { leadId: 'L4', creatorId: 'u3' }, { leadId: 'L5', creatorId: null },
    ] }));
    const card = cardOf(result, 'leadGeneration');
    expect(card.leaders).toEqual([{ personId: 'u1', personName: 'Asha', count: 2, numerator: 2, denominator: 4, percent: 50 }]);
    expect(card.notes[0]).toMatch(/1 lead created in the period had no recorded creator/);
  });
});

describe('Top Calling Champion', () => {
  it('logged calls + call follow-ups marked Done; several calls on one lead each count; the percentage is scheduled-call completion', () => {
    const events = [work('u1', 'L1', 'Call'), work('u1', 'L1', 'Call'), work('u1', 'L2', 'Meeting')];
    const result = computeAchievements(inputs({
      events,
      callsDone: [{ id: 'F1', leadId: 'L1', completerId: 'u1' }, { id: 'F2', leadId: 'L1', completerId: 'u2' }],
      callsDue: [{ id: 'F1', creatorId: 'u1', completed: true }, { id: 'F3', creatorId: 'u1', completed: false }, { id: 'F4', creatorId: 'u1', completed: false }, { id: 'F5', creatorId: 'u1', completed: false }],
    }));
    const card = cardOf(result, 'topCalling');
    expect(card.unit).toBe('call');
    expect(card.leaders).toEqual([{
      personId: 'u1', personName: 'Asha', count: 3, numerator: 1, denominator: 4, percent: 25,
      calls: { total: 3, completedFollowups: 1, scheduledDue: 4, scheduledCompleted: 1, unscheduled: 2 },
    }]);
    expect(card.notes.join(' ')).toMatch(/no link between them/);
  });

  it('a call is never counted twice when the same record is read twice; no scheduled calls gives a null percentage', () => {
    const call = work('u2', 'L1', 'Call');
    const result = computeAchievements(inputs({ events: [call, call], callsDone: [{ id: 'F1', leadId: 'L1', completerId: 'u2' }, { id: 'F1', leadId: 'L1', completerId: 'u2' }] }));
    expect(cardOf(result, 'topCalling').leaders[0]).toMatchObject({ personId: 'u2', count: 2, denominator: 0, percent: null });
  });
});

describe('AnalyticsService achievements loader', () => {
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
  const stageRead = (prisma: any) => prisma.leadActivity.findMany.mock.calls.find((call: any[]) => JSON.stringify(call[0].where).includes('"Stage Change"') && JSON.stringify(call[0].where).includes('"occurredAt"'));

  it('every achievement read is limited to the authorized people in view, the period and the lead filters', async () => {
    const { service, prisma, user } = build();
    const report = await service.activityReport(query({ departmentId: 'd2', leadSource: 'Web' }), user, []);
    expect(report.achievements.cards).toHaveLength(8);
    const transitions = JSON.stringify(stageRead(prisma)[0].where);
    expect(transitions).toContain('"createdById":{"in":["u2"]}');
    expect(transitions).toContain('"occurredAt":{"gte"');
    expect(transitions).toContain('"leadSource"');
    const created = JSON.stringify(prisma.lead.findMany.mock.calls[0][0].where);
    expect(created).toContain('"createdById":{"in":["u2"]}');
    expect(created).toContain('"createdAt":{"gte"');
    const due = prisma.followUp.findMany.mock.calls.map((call: any[]) => JSON.stringify(call[0].where)).find((where: string) => where.includes('"dueAt"'));
    expect(due).toContain('"createdById":{"in":["u2"]}');
    await expect(service.activityReport(query({ employeeId: 'stranger' }), user, [])).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('period boundaries: the window is [from 00:00, to + 1 day) in the workspace zone', async () => {
    const { service, prisma, user } = build();
    await service.activityReport(query({ from: '2026-11-05', to: '2026-11-05' }), user, []);
    const where = stageRead(prisma)[0].where.AND.find((clause: any) => clause.occurredAt);
    expect(where.occurredAt.gte.toISOString()).toBe('2026-11-04T18:30:00.000Z');
    expect(where.occurredAt.lt.toISOString()).toBe('2026-11-05T18:30:00.000Z');
  });

  it('end to end: transitions credited to their actor; call follow-ups to their completer; a failed read leaves only its cards unavailable', async () => {
    const { service, prisma, user } = build();
    prisma.leadActivity.findMany.mockImplementation(async (args: any) => {
      const where = JSON.stringify(args.where);
      if (where.includes('"activityType":"Follow-up Done"')) return [{ createdById: 'u2', stageDetails: { completedFollowupId: 'F1' } }];
      if (where.includes('"Stage Change"') && where.includes('"occurredAt"')) return [{ id: 's1', leadId: 'L1', createdById: 'u2', previousStage: 'Level 2', newStage: 'Level 3', occurredAt: WHEN }];
      if (where.includes('"Stage Change"')) throw new Error('history read failed');
      return [{ id: 's1', leadId: 'L1', activityType: 'Status Changed', newStage: 'Level 3', occurredAt: WHEN, createdById: 'u2' }];
    });
    prisma.followUp.findMany.mockImplementation(async (args: any) => {
      const where = JSON.stringify(args.where);
      if (where.includes('"completedAt"') && where.includes('"type"') === false && args.select?.type) return [{ id: 'F1', leadId: 'L1', type: 'Callback', createdById: 'u1' }, { id: 'F9', leadId: 'L1', type: 'Meeting', createdById: 'u1' }];
      return [];
    });
    prisma.lead.findMany.mockImplementation(async (args: any) => (JSON.stringify(args.where).includes('"leadStage":"Level 6"') ? [{ id: 'L1', leadStage: 'Level 6' }] : []));
    const { achievements } = await service.activityReport(query(), user, []);
    const byKey = new Map(achievements.cards.map((card) => [card.key, card]));
    expect(byKey.get('meetingMaker')).toMatchObject({ status: 'ok', leaders: [{ personId: 'u2', count: 1, denominator: 1 }] });
    expect(byKey.get('topCalling')!.leaders).toEqual([expect.objectContaining({ personId: 'u2', count: 1, calls: expect.objectContaining({ completedFollowups: 1 }) })]);
    expect(byKey.get('repeatBusiness')!.status).toBe('unavailable');
    expect(byKey.get('leadGeneration')!.status).toBe('none');
  });
});
