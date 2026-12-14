/**
 * Main Dashboard section corrections (2026-11-26): Today's Action Board (Asia/Kolkata day, four categories, cursor pages), New Leads
 * buckets, the Lead Funnel window, unique-lead stage transitions, the person default and the removed blocks. Fixed clocks; no database.
 */
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  chartBuckets,
  decodeCursor,
  encodeCursor,
  fillBuckets,
  followupCategory,
  isOpenFollowup,
  isPendingRequirement,
  kolkataToday,
  pageAfter,
  byDueThenId,
  transitionCounts,
} from '../../src/modules/business/sales-crm/dashboard/dashboard-overview';
import { DashboardSectionsService } from '../../src/modules/business/sales-crm/dashboard/dashboard-sections.service';
import { exportTables, dashboardSection } from '../../src/modules/business/sales-crm/dashboard/dashboard-section-payloads';
import { AnalyticsService } from '../../src/modules/business/sales-crm/analytics/analytics.service';

const HOUR = 3_600_000;

describe('Action Board categories', () => {
  it('Calls Due recognises every approved call variant (case, spacing and hyphens normalised)', () => {
    for (const type of ['Call', 'First Call', 'Callback', 'Call Back', 'Retry', 'Follow-up Call', 'Follow up call', ' CALL  back ', 'follow-up-call', 'first-call']) expect(followupCategory(type)).toBe('calls');
  });
  it('Follow-ups Due is generic follow-ups only; meetings are their own category; categories never overlap', () => {
    for (const type of ['Follow-up', 'Follow up', 'FOLLOW-UP', 'follow  up']) expect(followupCategory(type)).toBe('followups');
    for (const type of ['Meeting', 'meeting', 'Meetings']) expect(followupCategory(type)).toBe('meetings');
    expect(followupCategory('Follow-up Call')).toBe('calls');
    for (const type of ['Email', 'Level 1', 'Follow up in April', 'Follow up done.', 'random', '', null]) expect(followupCategory(type)).toBeNull();
    const every = ['Call', 'Retry', 'Follow-up', 'Meeting', 'Follow up call'].map(followupCategory);
    expect(every).toEqual(['calls', 'calls', 'followups', 'meetings', 'calls']);
  });
  // The free-text follow-up types found in the local clone (13 follow-ups) that are not calls, generic follow-ups or meetings. Each must
  // fall into none of the four Action Board categories, whatever its case or spacing.
  const UNCATEGORISED_TYPES = [
    'Level 1',
    'Level 0',
    'Level 2',
    'Email',
    'random',
    'Follow up in April',
    'Follow up done.',
    'Changed organization',
    'E- Learning and Content Developement',
  ];
  it.each(UNCATEGORISED_TYPES)('free-text type %p belongs to no Action Board category', (type) => {
    expect(followupCategory(type)).toBeNull();
    expect(followupCategory(type.toUpperCase())).toBeNull();
    expect(followupCategory(`  ${type.toLowerCase()}  `)).toBeNull();
  });
  it('none of the free-text types is mistaken for a call, follow-up or meeting (no partial matches)', () => {
    const categories = UNCATEGORISED_TYPES.map(followupCategory);
    expect(categories).toEqual(UNCATEGORISED_TYPES.map(() => null));
    expect(categories).not.toContain('calls');
    expect(categories).not.toContain('followups');
    expect(categories).not.toContain('meetings');
    expect(categories).not.toContain('requirements');
  });
  it('completed and cancelled follow-ups are never open', () => {
    expect(isOpenFollowup('Pending')).toBe(true);
    for (const status of ['Completed', 'completed', 'Cancelled', 'CANCELED']) expect(isOpenFollowup(status)).toBe(false);
  });
});

describe('Asia/Kolkata today', () => {
  it('runs from local midnight to 23:59:59.999, whatever the server zone', () => {
    // 2026-11-26 00:10 IST is 2026-11-25 18:40 UTC.
    const { start, end } = kolkataToday(new Date('2026-11-25T18:40:00.000Z'));
    expect(start.toISOString()).toBe('2026-11-25T18:30:00.000Z');
    expect(end.toISOString()).toBe('2026-11-26T18:30:00.000Z');
    // 23:59:59.999 IST belongs to the same day, midnight to the next.
    expect(new Date('2026-11-26T18:29:59.999Z') < end).toBe(true);
    expect(new Date('2026-11-26T18:30:00.000Z') < end).toBe(false);
    // Late evening UTC on the 25th is already the 26th in Kolkata.
    expect(kolkataToday(new Date('2026-11-25T23:00:00.000Z')).start.toISOString()).toBe('2026-11-25T18:30:00.000Z');
  });
});

describe('Requirements Pending (rolling 168 hours, by createdAt)', () => {
  const now = new Date('2026-11-26T12:30:00.000Z'); // 18:00 IST
  it('6 days 23:59:59 old is included; exactly 168 hours old is excluded', () => {
    expect(isPendingRequirement({ status: 'New Requirement', createdAt: new Date(now.getTime() - 168 * HOUR + 1000) }, now)).toBe(true);
    expect(isPendingRequirement({ status: 'New Requirement', createdAt: new Date(now.getTime() - 168 * HOUR) }, now)).toBe(false);
    expect(isPendingRequirement({ status: 'New Requirement', createdAt: new Date(now.getTime() - 168 * HOUR - 1) }, now)).toBe(false);
  });
  it('terminal statuses are excluded case-insensitively; others stay', () => {
    for (const status of ['Completed', 'closed', 'DEAL', 'Cancelled', 'Rejected', 'invalid']) expect(isPendingRequirement({ status, createdAt: new Date(now.getTime() - HOUR) }, now)).toBe(false);
    for (const status of ['New Requirement', 'Requirement Received', 'Proposal', 'Fulfillment', 'In Discussion']) expect(isPendingRequirement({ status, createdAt: new Date(now.getTime() - HOUR) }, now)).toBe(true);
  });
});

describe('New Leads over time buckets', () => {
  it('fills every day, including empty ones', () => {
    const days = chartBuckets('2026-11-01', '2026-11-05', 'day');
    expect(days.map((b) => b.key)).toEqual(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']);
    const filled = fillBuckets(days, [new Date('2026-11-02T20:00:00.000Z')]); // 03 Nov 01:30 IST
    expect(filled.map((b) => b.count)).toEqual([0, 0, 1, 0, 0]);
  });
  it('weeks run Monday to Sunday and cover every week touching the range', () => {
    const weeks = chartBuckets('2026-11-01', '2026-11-30', 'week'); // 1 Nov 2026 is a Sunday
    expect(weeks.map((b) => b.key)).toEqual(['2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
    expect(weeks[1].label).toBe('02 Nov – 08 Nov');
    // Sunday 08 Nov 23:00 IST is still the week of 02 Nov; Monday 09 Nov 00:00 IST starts the next one.
    const filled = fillBuckets(weeks, [new Date('2026-11-08T17:30:00.000Z'), new Date('2026-11-08T18:30:00.000Z')]);
    expect(filled[1].count).toBe(1);
    expect(filled[2].count).toBe(1);
  });
  it('months cover every month; buckets use Asia/Kolkata midnights (no UTC day shift)', () => {
    const months = chartBuckets('2026-09-15', '2026-11-26', 'month');
    expect(months.map((b) => b.key)).toEqual(['2026-09-01', '2026-10-01', '2026-11-01']);
    expect(months[2].start.toISOString()).toBe('2026-10-31T18:30:00.000Z');
    const filled = fillBuckets(months, [new Date('2026-10-31T19:00:00.000Z')]); // 1 Nov 00:30 IST
    expect(filled.map((b) => b.count)).toEqual([0, 0, 1]);
  });
});

describe('Stage transitions', () => {
  it('counts unique leads per exact pair; repeats count once; reverse and reopened moves are positive pairs; catalogue order', () => {
    const rows = [
      { leadId: 'a', previousStage: 'Level 1', newStage: 'Level 2' },
      { leadId: 'a', previousStage: 'Level 1', newStage: 'Level 2' },
      { leadId: 'a', previousStage: 'Level 1', newStage: 'Level 2' },
      { leadId: 'a', previousStage: 'Level 2', newStage: 'Level 3' },
      ...['b', 'c', 'd', 'e'].map((leadId) => ({ leadId, previousStage: 'Level 1', newStage: 'Level 2' })),
      { leadId: 'f', previousStage: 'Level 6', newStage: 'Level 4' },
      { leadId: 'g', previousStage: 'Closed', newStage: 'Level 1' },
      { leadId: 'h', previousStage: 'Created', newStage: 'Cold' },
      { leadId: 'i', previousStage: null, newStage: 'Level 1' },
      { leadId: 'j', previousStage: 'Level 1', newStage: '' },
    ];
    expect(transitionCounts(rows)).toEqual([
      { previousStage: 'Created', newStage: 'Cold', label: 'Created → Cold', leads: 1 },
      { previousStage: 'Level 1', newStage: 'Level 2', label: 'Level 1 → Level 2', leads: 5 },
      { previousStage: 'Level 2', newStage: 'Level 3', label: 'Level 2 → Level 3', leads: 1 },
      { previousStage: 'Level 6', newStage: 'Level 4', label: 'Level 6 → Level 4', leads: 1 },
      { previousStage: 'Closed', newStage: 'Level 1', label: 'Closed → Level 1', leads: 1 },
    ]);
  });
});

describe('cursor pages', () => {
  const at = (minutes: number) => new Date(Date.UTC(2026, 10, 26, 4, minutes));
  const items = [{ id: 'b', at: at(10) }, { id: 'a', at: at(10) }, { id: 'c', at: at(5) }, { id: 'd', at: at(20) }, { id: 'e', at: at(20) }].sort(byDueThenId);
  it('walks every item once in a stable order with no gaps or duplicates', () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = pageAfter(items, byDueThenId, cursor, 2);
      seen.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor ?? undefined;
      pages++;
      expect(page.hasMore).toBe(Boolean(page.nextCursor));
    } while (cursor && pages < 10);
    expect(seen).toEqual(['c', 'a', 'b', 'd', 'e']);
  });
  it('a completed item disappears without shifting the next page', () => {
    const first = pageAfter(items, byDueThenId, undefined, 2);
    const remaining = items.filter((item) => item.id !== 'c'); // c was completed meanwhile
    const second = pageAfter(remaining, byDueThenId, first.nextCursor ?? undefined, 2);
    expect(second.items.map((i) => i.id)).toEqual(['b', 'd']);
  });
  it('a malformed cursor is refused', () => {
    expect(() => decodeCursor('not-base64-%%')).toThrow();
    expect(() => decodeCursor(Buffer.from('2026-01-01T00:00:00.000Z|bad id!').toString('base64url'))).toThrow();
    expect(decodeCursor(encodeCursor({ id: 'x1', at: at(1) }))).toEqual({ id: 'x1', at: at(1) });
  });
});

describe('DashboardSectionsService: main Dashboard blocks', () => {
  const people = [
    { id: 'tl', name: 'Tara Lead', departmentId: 'd1', departmentName: 'Sales', role: 'TEAM_LEAD' },
    { id: 'm1', name: 'Mona', departmentId: 'd1', departmentName: 'Sales', role: 'EMPLOYEE' },
  ];
  const NOW = new Date('2026-11-26T06:30:00.000Z'); // 12:00 IST
  const followup = (id: string, type: string, dueIso: string, status = 'Pending') => ({ id, type, status, dueAt: new Date(dueIso), nextAction: 'Ring', leadId: `lead-${id}`, company: 'Acme', stage: 'Level 1' });
  const build = (actions: string[] = ['dashboard.analytics.view', 'dashboard.export'], level = 'TEAM') => {
    const analytics: any = {
      scopePeople: jest.fn().mockResolvedValue({ level, unrestricted: level === 'COMPANY', people }),
      companyInScope: jest.fn().mockResolvedValue(true),
      overview: jest.fn().mockResolvedValue({ stageDistribution: [{ stage: 'Level 1', leadCount: 4 }], activeLeads: 3, kpis: { requirementsAdded: 2, conversionRate: 25 }, companyWiseLeads: [] }),
      managers: jest.fn().mockResolvedValue({ kpis: { newLeadsAdded: 5 }, attentionCounts: { overdueTasks: 1, missedTasks: 1 } }),
      lifecycle: jest.fn().mockResolvedValue({ totalMovements: 1, transitions: [], stages: [] }),
      leadsWithNoTask: jest.fn().mockResolvedValue({ count: 7, records: [] }),
      personalCards: jest.fn().mockResolvedValue(null),
      actionBoardRows: jest.fn().mockResolvedValue({
        followups: [
          followup('f1', 'Retry', '2026-11-26T05:00:00.000Z'), followup('f2', 'Follow-up', '2026-11-26T06:00:00.000Z'), followup('f3', 'Meeting', '2026-11-26T07:00:00.000Z'),
          followup('f4', 'Call', '2026-11-26T08:00:00.000Z', 'Completed'), followup('f5', 'Email', '2026-11-26T09:00:00.000Z'),
          ...['a', 'b', 'c', 'd', 'e', 'g'].map((suffix, i) => followup(`c${suffix}`, 'Callback', `2026-11-26T1${i}:00:00.000Z`)),
        ],
        requirements: [
          { id: 'r1', code: 'R-1', title: 'Java', status: 'Proposal', createdAt: new Date(NOW.getTime() - 2 * HOUR), leadId: 'l1', company: 'Acme' },
          { id: 'r2', code: 'R-2', title: 'Old', status: 'New Requirement', createdAt: new Date(NOW.getTime() - 168 * HOUR), leadId: 'l2', company: 'Acme' },
          { id: 'r3', code: 'R-3', title: 'Won', status: 'Deal', createdAt: new Date(NOW.getTime() - HOUR), leadId: 'l3', company: 'Acme' },
        ],
      }),
      createdLeadInstants: jest.fn().mockResolvedValue([new Date('2026-11-03T06:00:00.000Z')]),
      firstCreatedLead: jest.fn().mockResolvedValue(new Date('2026-10-20T06:00:00.000Z')),
      funnelStageCounts: jest.fn().mockResolvedValue([{ stage: 'Level 2', leadCount: 3 }]),
      transitionPairs: jest.fn().mockResolvedValue([{ leadId: 'a', previousStage: 'Level 1', newStage: 'Level 2' }]),
      transitionLeads: jest.fn().mockResolvedValue({ total: 1, records: [{ id: 'a', leadId: 'a', company: 'Acme' }] }),
    };
    const dashboard: any = { actionBoard: jest.fn(), needsAttention: jest.fn(), ownerPerformance: jest.fn() };
    const exportsService: any = { recordGeneratedExport: jest.fn().mockResolvedValue({}) };
    const user = { id: 'tl', salesCrmEntitlement: { userId: 'tl', hasWorkspaceAccess: true, actions: ['crm.workspace.open', ...actions], scope: { level } } };
    return { service: new DashboardSectionsService(analytics, dashboard, exportsService, {} as any), analytics, dashboard, exportsService, user };
  };

  beforeEach(() => { jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate'] }); });
  afterEach(() => { jest.useRealTimers(); });

  it('KPIs are unchanged; the action board counts and 5-row previews follow the rules; no category double-counts', async () => {
    const { service, user } = build();
    const result: any = await service.section('leads', {}, user);
    expect(result.data.kpis).toEqual({ totalLeads: 4, activeLeads: 3, newLeads: 5, requirements: 2, overdueFollowups: 2, leadsWithNoTask: 7, conversionRate: 25 });
    // Owner 2026-12-14: Planned Calls = every non-meeting follow-up due today, done ones included (f4); Follow-ups Due = open ones
    // whose time has passed (f1, f2 at 12:00 IST). The meeting (f3) is only under Meetings.
    expect(result.data.actionBoard.counts).toEqual({ calls: 10, followups: 2, meetings: 1, requirements: 1 });
    expect(result.data.actionBoard.preview.calls.map((r: any) => r.id)).toEqual(['f1', 'f2', 'f4', 'f5', 'ca', 'cb', 'cc', 'cd', 'ce', 'cg']); // up to ten, the board shows five
    expect(result.data.actionBoard.preview.calls.find((r: any) => r.id === 'f4')).toMatchObject({ done: true });
    expect(result.data.actionBoard.preview.requirements.map((r: any) => r.id)).toEqual(['r1']);
    expect(JSON.stringify(result.data.actionBoard)).not.toMatch(/"(at|phone|email|linkedin)":/i); // no contact fields (an "Email" follow-up type is fine)
  });

  it('the Action Board asks only for the person and company; Kolkata today and a 168-hour requirement window', async () => {
    const { service, analytics, user } = build();
    await service.section('leads', { personId: 'm1', companyKey: 'acme', stage: 'Level 1', source: 'Web', period: 'week', from: undefined }, user);
    const [, filters, today, since] = analytics.actionBoardRows.mock.calls[0];
    expect(filters).toEqual({ personId: 'm1', companyKey: 'acme' });
    expect(today.start.toISOString()).toBe('2026-11-25T18:30:00.000Z');
    expect(today.end.toISOString()).toBe('2026-11-26T18:30:00.000Z');
    expect(since.toISOString()).toBe(new Date(NOW.getTime() - 168 * HOUR).toISOString());
  });

  it('combined Leads: By Week over the current month with zero weeks, pipeline snapshot and unique transitions, without a funnel read', async () => {
    const { service, analytics, user } = build();
    const result: any = await service.section('leads', {}, user);
    expect(result.groupBy).toBe('week');
    expect(result.data.window).toEqual({ from: '2026-11-01', to: '2026-11-26' });
    expect(result.data.newLeadsOverTime.map((b: any) => [b.key, b.count])).toEqual([['2026-10-26', 0], ['2026-11-02', 1], ['2026-11-09', 0], ['2026-11-16', 0], ['2026-11-23', 0]]);
    expect(result.data.pipelineSnapshot).toEqual([{ stage: 'Level 1', leadCount: 4 }]);
    expect(result.data.stageTransitions).toEqual([{ previousStage: 'Level 1', newStage: 'Level 2', label: 'Level 1 → Level 2', leads: 1 }]);
    expect(analytics.funnelStageCounts).not.toHaveBeenCalled();
  });

  it('an Employee always sees themself, with this month for the graphs while the KPIs and the funnel stay lifetime', async () => {
    const { service, analytics, user } = build([], 'OWN');
    const result: any = await service.section('dashboard', {}, user);
    expect(result.range.basis).toBe('lifetime');
    expect(result.data.window).toEqual({ from: '2026-11-01', to: '2026-11-26' });
    // 2026-12-02: the funnel matches the cards (All time), not the graphs' month.
    expect(analytics.funnelStageCounts.mock.calls[0][5]).toBeNull();
    expect(analytics.actionBoardRows.mock.calls[0][1].personId).toBe('tl');
    await expect(service.section('dashboard', { personId: 'm1' }, user)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('All time starts the graphs at the person\'s first lead', async () => {
    const { service, user } = build();
    const result: any = await service.section('leads', { period: 'all', groupBy: 'month' }, user);
    expect(result.data.window.from).toBe('2026-10-20');
    expect(result.data.newLeadsWindow).toEqual({ from: '2026-01-01', to: '2026-12-31' });
    expect(result.data.newLeadsOverTime).toHaveLength(12);
    expect(result.data.newLeadsOverTime.map((b: any) => b.key)).toEqual([
      '2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01',
      '2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01',
    ]);
  });

  it('View all pages: stable order, cursor continues without duplicates, bad category/cursor refused, person scope enforced', async () => {
    const { service, user } = build();
    const first: any = await service.actionBoardList('calls', { limit: 4 }, user);
    expect(first).toMatchObject({ total: 10, hasMore: true });
    expect(first.items.map((r: any) => r.id)).toEqual(['f1', 'f2', 'f4', 'f5']);
    const second: any = await service.actionBoardList('calls', { limit: 6, cursor: first.nextCursor }, user);
    expect(second.items.map((r: any) => r.id)).toEqual(['ca', 'cb', 'cc', 'cd', 'ce', 'cg']);
    expect(second).toMatchObject({ hasMore: false, nextCursor: null });
    expect(JSON.stringify(second.items)).not.toMatch(/"at"/);
    await expect(service.actionBoardList('nonsense', {}, user)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.actionBoardList('calls', { cursor: 'garbage!!' }, user)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.actionBoardList('calls', { personId: 'stranger' }, user)).rejects.toBeInstanceOf(ForbiddenException);
    const reqs: any = await service.actionBoardList('requirements', {}, user);
    expect(reqs.items.map((r: any) => r.id)).toEqual(['r1']);
  });

  it('a completed follow-up drops out of the eligible list on the next read', async () => {
    const { service, analytics, user } = build();
    const before: any = await service.actionBoardList('followups', {}, user);
    expect(before.total).toBe(2); // f1 and f2: open, due earlier today
    analytics.actionBoardRows.mockResolvedValueOnce({ followups: [followup('f2', 'Follow-up', '2026-11-26T06:00:00.000Z', 'Completed')], requirements: [] });
    const after: any = await service.actionBoardList('followups', {}, user);
    expect(after).toMatchObject({ total: 0, items: [], hasMore: false });
  });

  it('the transition drill lists unique leads for the block person, the pair, the filters and the graph window', async () => {
    const { service, analytics, user } = build();
    const result: any = await service.drilldown('stage-transition', { personId: 'm1', previousStage: 'Level 1', newStage: 'Level 2', source: 'Web' }, user);
    expect(result).toMatchObject({ kind: 'stage-transition', total: 1 });
    const [, query, personId, , , pair] = analytics.transitionLeads.mock.calls[0];
    expect(query).toMatchObject({ leadSource: 'Web' });
    expect(personId).toBe('m1');
    expect(pair).toEqual({ previousStage: 'Level 1', newStage: 'Level 2' });
    await expect(service.drilldown('stage-transition', {}, user)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('the Dashboard export carries the KPIs, action board summary, funnel, every New Leads interval and the transitions, nothing removed', () => {
    const payload = dashboardSection({
      overview: { stageDistribution: [], activeLeads: 0, kpis: { requirementsAdded: 0 } } as any, managers: { kpis: { newLeadsAdded: 0 }, attentionCounts: { overdueTasks: 0, missedTasks: 0 } } as any, noTask: { count: 0, records: [] },
      newLeadsWindow: { from: '2026-11-01', to: '2026-11-26' },
      person: { id: 'tl', isSelf: true }, window: { from: '2026-11-01', to: '2026-11-26' }, actionBoard: { timezone: 'Asia/Kolkata', counts: { calls: 1, followups: 0, meetings: 0, requirements: 0 }, preview: {} },
      newLeads: [{ key: '2026-10-26', label: '26 Oct – 01 Nov', count: 0 }, { key: '2026-11-02', label: '02 Nov – 08 Nov', count: 2 }], stageCounts: [], transitions: [{ previousStage: 'Level 1', newStage: 'Level 2', label: 'Level 1 → Level 2', leads: 3 }],
    });
    const tables = exportTables('dashboard', payload);
    expect(tables.map((t) => t.title)).toEqual(['Headline figures', "Today's Action Board (Asia/Kolkata)", 'Lead funnel (leads created in the period, by current stage)', 'New leads over time', 'Stage changes (unique leads per transition)']);
    expect(tables[3].rows).toEqual([{ Period: '26 Oct – 01 Nov', 'Starts on': '2026-10-26', 'New leads': 0 }, { Period: '02 Nov – 08 Nov', 'Starts on': '2026-11-02', 'New leads': 2 }]);
    expect(JSON.stringify(tables)).not.toMatch(/Needs Attention|Owner performance|Stage group/i);
  });
});

describe('AnalyticsService: Dashboard block queries stay in scope and use the right dates', () => {
  const effective = { deletedAt: null, ownerId: { in: ['u1', 'u2'] } };
  const build = () => {
    const calls: Record<string, any[]> = {};
    const track = (model: string, result: any = []) => ({
      findMany: jest.fn(async (args: any) => { (calls[model] ??= []).push(args); return result; }),
      findFirst: jest.fn(async (args: any) => { (calls[model] ??= []).push(args); return null; }),
      groupBy: jest.fn(async (args: any) => { (calls[model] ??= []).push(args); return [{ leadStage: 'Level 2', _count: { _all: 3 } }]; }),
    });
    const prisma: any = { followUp: track('followUp'), requirement: track('requirement'), lead: track('lead'), leadActivity: track('leadActivity', [{ leadId: 'l1', occurredAt: new Date(), lead: { company: 'Acme', leadStage: 'Level 2' } }]) };
    const access: any = { buildLeadWhereForUser: jest.fn().mockResolvedValue(effective) };
    const user = { id: 'u1', salesCrmEntitlement: { userId: 'u1', hasWorkspaceAccess: true } };
    return { service: new AnalyticsService(prisma, access, {} as any, { canViewContact: () => false } as any), calls, user };
  };
  const from = new Date('2026-10-31T18:30:00.000Z');
  const to = new Date('2026-11-26T18:30:00.000Z');
  const query = { from: '2026-11-01', to: '2026-11-26', leadSource: 'Web', stages: ['Level 2'], companyKey: 'acme' } as any;

  it('action board: lead scope, leads the person owns, the last 7 Kolkata days, not cancelled; never stage or source', async () => {
    const { service, calls, user } = build();
    await service.actionBoardRows(user, { personId: 'u2', departmentId: 'd1', companyKey: 'acme' }, { start: from, end: to }, new Date('2026-11-19T06:30:00.000Z'));
    const fu = JSON.stringify(calls.followUp[0].where);
    expect(fu).toContain(JSON.stringify(effective));
    expect(fu).toContain('{"lead":{"ownerId":"u2"}}');
    expect(fu).toContain('"notIn":["Cancelled","Canceled"]'); // done ones stay: Planned Calls ticks them
    expect(fu).toContain(`"gte":"${new Date(from.getTime() - 6 * 86_400_000).toISOString()}"`);
    expect(fu).toContain('"companyId":"acme"');
    expect(fu).not.toMatch(/leadStage|leadSource/);
    const req = JSON.stringify(calls.requirement[0].where);
    expect(req).toContain('"createdAt":{"gt":"2026-11-19T06:30:00.000Z"}');
    expect(req).toContain('"ownerId":"u2"');
    expect(Object.keys(calls.followUp[0].select)).not.toContain('phone');
  });

  it('new leads use Lead.createdAt and the creator; the funnel uses created-in-range leads grouped by current stage and the owner', async () => {
    const { service, calls, user } = build();
    await service.createdLeadInstants(user, query, 'u2', from, to);
    await service.funnelStageCounts(user, query, 'u2', from, to);
    await service.funnelStageCounts(user, query, 'u2', from, to, null);
    // All time (null periods): no creation-date limit, same owner and stage grouping.
    expect(JSON.stringify(calls.lead[2].where)).not.toContain('"createdAt"');
    expect(JSON.stringify(calls.lead[2].where)).toContain('"ownerId":"u2"');
    const created = JSON.stringify(calls.lead[0].where);
    expect(created).toContain('"createdById":"u2"');
    expect(created).toContain(`"createdAt":{"gte":"${from.toISOString()}","lt":"${to.toISOString()}"}`);
    expect(created).toContain('"leadSource"');
    expect(calls.lead[1].by).toEqual(['leadStage']);
    expect(JSON.stringify(calls.lead[1].where)).toContain('"ownerId":"u2"');
  });

  it('transitions use occurredAt, the actor, valid pairs and DISTINCT (lead, pair); the drill is DISTINCT lead', async () => {
    const { service, calls, user } = build();
    await service.transitionPairs(user, query, 'u2', from, to);
    expect(calls.leadActivity[0].distinct).toEqual(['leadId', 'previousStage', 'newStage']);
    const where = JSON.stringify(calls.leadActivity[0].where);
    expect(where).toContain('"activityType":"Status Changed"');
    expect(where).toContain('"createdById":"u2"');
    expect(where).toContain(`"occurredAt":{"gte":"${from.toISOString()}"`);
    expect(where).toContain('"previousStage":{"not":null}');
    const drill = await service.transitionLeads(user, query, 'u2', from, to, { previousStage: 'Level 1', newStage: 'Level 2' });
    expect(calls.leadActivity[1].distinct).toEqual(['leadId']);
    expect(drill.records[0]).toMatchObject({ leadId: 'l1', company: 'Acme', previousStage: 'Level 1', newStage: 'Level 2' });
    expect(Object.keys(drill.records[0])).not.toContain('phone');
  });
});
