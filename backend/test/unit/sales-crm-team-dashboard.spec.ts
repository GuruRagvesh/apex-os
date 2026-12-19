import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  DATE_PRESETS,
  DEFAULT_DATE_PRESET,
  DateFilterError,
  PENDING_DATE_PRESETS,
  financialQuarterStart,
  financialYearStart,
  resolveDateFilter,
} from '../../src/modules/business/sales-crm/dashboard/crm-date-presets';
import {
  activitiesAcrossLeads,
  callPeriodFlags,
  followupState,
  isDoneCall,
  isGenuineTransition,
  isManualActivity,
  isPlannedCall,
  personRows,
  sourcesOf,
  stageRows,
  tally,
} from '../../src/modules/business/sales-crm/dashboard/team-dashboard-rules';
import { ANALYTICS_REPORTS } from '../../src/modules/business/sales-crm/dashboard/analytics-reports';
import { TeamDashboardService } from '../../src/modules/business/sales-crm/dashboard/team-dashboard.service';
import { SalesAccessService, overdueFollowupLeadCondition } from '../../src/common/services/sales-access.service';
import { ANALYTICS_STAGES } from '../../src/modules/business/sales-crm/analytics/analytics.constants';

/**
 * Team Dashboard / Analytics and Reports split (2026-12-07): the date presets, the shared count-and-popup rules, the server-side
 * person filter, KPI independence from the filter bar, the Leads-page drill-through filters and the report catalogue.
 */

const TZ = 'Asia/Kolkata';
const resolve = (input: Record<string, string>, nowIso: string, fy = 4) => resolveDateFilter(input, TZ, fy, new Date(nowIso));
const ok = (input: Record<string, string>, nowIso: string, fy = 4) => {
  const out = resolve(input, nowIso, fy);
  if (out.status !== 'ok') throw new Error(`expected ok, got ${out.status}`);
  return out;
};

describe('Shared Date filter: presets, boundaries and time zone', () => {
  // 2026-12-07 03:00 IST is 2026-12-06 21:30 UTC: the UTC day differs from the org day.
  const EARLY_IST = '2026-12-06T21:30:00.000Z';
  const NOON_IST = '2026-12-07T06:30:00.000Z';

  it('defaults to Today: the whole org-time-zone day, 00:00 to an exclusive 00:00 tomorrow (not "up to now")', () => {
    expect(DEFAULT_DATE_PRESET).toBe('today');
    const today = ok({}, NOON_IST);
    expect(today.preset).toBe('today');
    expect([today.from, today.to]).toEqual(['2026-12-07', '2026-12-07']);
    expect(today.fromInstant.toISOString()).toBe('2026-12-06T18:30:00.000Z');
    expect(today.toExclusive.toISOString()).toBe('2026-12-07T18:30:00.000Z');
    // A call later today is inside the range.
    expect(new Date('2026-12-07T17:00:00.000Z') < today.toExclusive).toBe(true);
  });

  it('uses the organisation day, not the UTC day, just after local midnight', () => {
    const today = ok({ datePreset: 'today' }, EARLY_IST);
    expect(today.from).toBe('2026-12-07');
    const yesterday = ok({ datePreset: 'yesterday' }, EARLY_IST);
    expect([yesterday.from, yesterday.to]).toEqual(['2026-12-06', '2026-12-06']);
    expect(yesterday.toExclusive.toISOString()).toBe(today.fromInstant.toISOString());
  });

  it('last 10 days is today and the nine days before it', () => {
    const range = ok({ datePreset: 'last-10-days' }, NOON_IST);
    expect([range.from, range.to]).toEqual(['2026-11-28', '2026-12-07']);
  });

  it('financial year and quarters follow the configured start month (April: quarters equal calendar quarters)', () => {
    expect([ok({ datePreset: 'this-fy' }, NOON_IST).from, ok({ datePreset: 'this-fy' }, NOON_IST).to]).toEqual(['2026-04-01', '2026-12-07']);
    expect([ok({ datePreset: 'last-fy' }, NOON_IST).from, ok({ datePreset: 'last-fy' }, NOON_IST).to]).toEqual(['2025-04-01', '2026-03-31']);
    expect([ok({ datePreset: 'this-quarter' }, NOON_IST).from, ok({ datePreset: 'this-quarter' }, NOON_IST).to]).toEqual(['2026-10-01', '2026-12-07']);
    expect([ok({ datePreset: 'last-quarter' }, NOON_IST).from, ok({ datePreset: 'last-quarter' }, NOON_IST).to]).toEqual(['2026-07-01', '2026-09-30']);
    // January to March belongs to the financial year that started the April before.
    const feb = '2027-02-10T06:30:00.000Z';
    expect(ok({ datePreset: 'this-fy' }, feb).from).toBe('2026-04-01');
    expect([ok({ datePreset: 'this-quarter' }, feb).from, ok({ datePreset: 'last-quarter' }, feb).from, ok({ datePreset: 'last-quarter' }, feb).to]).toEqual(['2027-01-01', '2026-10-01', '2026-12-31']);
    // The first day of the financial year: last FY is the whole previous year, a leap February included.
    const firstDay = '2028-04-01T00:30:00.000Z';
    expect([ok({ datePreset: 'last-fy' }, firstDay).from, ok({ datePreset: 'last-fy' }, firstDay).to]).toEqual(['2027-04-01', '2028-03-31']);
    expect([ok({ datePreset: 'last-quarter' }, firstDay).from, ok({ datePreset: 'last-quarter' }, firstDay).to]).toEqual(['2028-01-01', '2028-03-31']);
  });

  it('another FY start month moves the year and its quarters with it', () => {
    expect(financialYearStart(new Date(2026, 11, 7), 1).getMonth()).toBe(0);
    const q = financialQuarterStart(new Date(2026, 11, 7), 2); // Feb start: quarters Feb-Apr, May-Jul, Aug-Oct, Nov-Jan
    expect([q.getFullYear(), q.getMonth()]).toEqual([2026, 10]);
    const jan = financialQuarterStart(new Date(2027, 0, 15), 2);
    expect([jan.getFullYear(), jan.getMonth()]).toEqual([2026, 10]);
  });

  it('a particular date and a custom range are inclusive local days with an exclusive upper bound', () => {
    const date = ok({ datePreset: 'date', date: '2026-03-31' }, NOON_IST);
    expect([date.fromInstant.toISOString(), date.toExclusive.toISOString()]).toEqual(['2026-03-30T18:30:00.000Z', '2026-03-31T18:30:00.000Z']);
    const custom = ok({ datePreset: 'custom', from: '2026-11-01', to: '2026-11-30' }, NOON_IST);
    expect(custom.label).toBe('Custom range · 2026-11-01 to 2026-11-30');
    expect(custom.toExclusive.toISOString()).toBe('2026-11-30T18:30:00.000Z');
  });

  it('refuses invalid input: unknown preset, impossible day, reversed or oversized range', () => {
    expect(() => resolve({ datePreset: 'forever' }, NOON_IST)).toThrow(DateFilterError);
    expect(() => resolve({ datePreset: 'date', date: '2026-02-31' }, NOON_IST)).toThrow(DateFilterError);
    expect(() => resolve({ datePreset: 'custom', from: '2026-11-30', to: '2026-11-01' }, NOON_IST)).toThrow(DateFilterError);
    expect(() => resolve({ datePreset: 'custom', from: '2015-01-01', to: '2026-11-01' }, NOON_IST)).toThrow(DateFilterError);
  });

  it('All time (owner 2026-12-10) runs from 2000-01-01 to today, past the five-year limit for hand-picked ranges', () => {
    const all = ok({ datePreset: 'all-time' }, NOON_IST);
    expect(all.from).toBe('2000-01-01');
    expect(all.fromInstant.toISOString()).toBe('1999-12-31T18:30:00.000Z');
    expect(all.toExclusive.getTime()).toBe(ok({ datePreset: 'today' }, NOON_IST).toExclusive.getTime());
    expect(all.label.startsWith('All time')).toBe(true);
  });

  it('every preset is confirmed now: none answers pending', () => {
    expect([...PENDING_DATE_PRESETS]).toEqual([]);
    expect(DATE_PRESETS).toHaveLength(13);
    for (const preset of DATE_PRESETS.filter((p) => p !== 'date' && p !== 'custom')) expect(resolve({ datePreset: preset }, NOON_IST).status).toBe('ok');
  });

  it('last week is the previous calendar Monday-Sunday, in the org time zone, with an exclusive upper bound', () => {
    // Monday 2026-12-07 (IST): the previous week is Mon 30 Nov to Sun 6 Dec, a week that crosses a month.
    const week = ok({ datePreset: 'last-week' }, NOON_IST);
    expect([week.from, week.to]).toEqual(['2026-11-30', '2026-12-06']);
    expect([week.fromInstant.toISOString(), week.toExclusive.toISOString()]).toEqual(['2026-11-29T18:30:00.000Z', '2026-12-06T18:30:00.000Z']);
    // Just after local midnight on Monday the UTC day is still Sunday: the org day decides.
    expect(ok({ datePreset: 'last-week' }, EARLY_IST).from).toBe('2026-11-30');
    // On a Sunday the previous week is still the one before the current Monday.
    expect([ok({ datePreset: 'last-week' }, '2026-12-13T06:30:00.000Z').from, ok({ datePreset: 'last-week' }, '2026-12-13T06:30:00.000Z').to]).toEqual(['2026-11-30', '2026-12-06']);
    // Across a year end.
    expect([ok({ datePreset: 'last-week' }, '2027-01-02T06:30:00.000Z').from, ok({ datePreset: 'last-week' }, '2027-01-02T06:30:00.000Z').to]).toEqual(['2026-12-21', '2026-12-27']);
  });

  it('last one month and last three months are whole previous calendar months, with year rollover', () => {
    const month = ok({ datePreset: 'last-month' }, NOON_IST);
    expect([month.from, month.to]).toEqual(['2026-11-01', '2026-11-30']);
    expect([month.fromInstant.toISOString(), month.toExclusive.toISOString()]).toEqual(['2026-10-31T18:30:00.000Z', '2026-11-30T18:30:00.000Z']);
    const three = ok({ datePreset: 'last-3-months' }, NOON_IST);
    expect([three.from, three.to]).toEqual(['2026-09-01', '2026-11-30']);
    // January: last month is December, the last three months are October to December of the previous year.
    const jan = '2027-01-15T06:30:00.000Z';
    expect([ok({ datePreset: 'last-month' }, jan).from, ok({ datePreset: 'last-month' }, jan).to]).toEqual(['2026-12-01', '2026-12-31']);
    expect([ok({ datePreset: 'last-3-months' }, jan).from, ok({ datePreset: 'last-3-months' }, jan).to]).toEqual(['2026-10-01', '2026-12-31']);
    // March in a leap year: last month is the whole of February (29 days).
    expect(ok({ datePreset: 'last-month' }, '2028-03-01T06:30:00.000Z').to).toBe('2028-02-29');
  });
});

describe('Shared count / popup rules', () => {
  it('only genuine transitions count; every repeat on the same lead counts separately', () => {
    expect(isGenuineTransition('Level 1', 'Level 2')).toBe(true);
    expect(isGenuineTransition('Level 1', ' Level 1 ')).toBe(false);
    expect(isGenuineTransition(null, 'Level 1')).toBe(false);
    const rows = [
      { by: 'u1', lead: 'L1', from: 'Level 1', to: 'Level 2' },
      { by: 'u1', lead: 'L1', from: 'Level 2', to: 'Level 1' },
      { by: 'u1', lead: 'L1', from: 'Level 1', to: 'Level 2' },
      { by: 'u1', lead: 'L1', from: 'Level 2', to: 'Level 2' },
      { by: 'u2', lead: 'L2', from: 'Cold', to: 'Level 0' },
    ].filter((row) => isGenuineTransition(row.from, row.to));
    const counts = tally(rows, (row) => row.by, (row) => row.lead);
    expect(counts.get('u1')).toEqual({ count: 3, leads: 1 });
    expect(counts.get('u2')).toEqual({ count: 1, leads: 1 });
  });

  it('calls: every scheduled follow-up counts whatever its type, except cancelled ones (owner 2026-12-19); only completed ones are Done', () => {
    const calls = [
      { type: 'Call', status: 'Completed' },
      { type: 'Call', status: 'Pending' },
      { type: 'Call', status: 'Cancelled' },
      { type: 'Email', status: 'Completed' },
    ];
    const planned = calls.filter(isPlannedCall);
    expect(planned).toHaveLength(3);
    expect(planned.filter((row) => isDoneCall(row))).toHaveLength(2);
  });

  it('manual activities exclude the system entries; the label reads "N activities across M leads"', () => {
    expect(isManualActivity('Call')).toBe(true);
    expect(isManualActivity('Status Changed')).toBe(false);
    expect(isManualActivity('')).toBe(false);
    expect(activitiesAcrossLeads(5, 2)).toBe('5 activities across 2 leads');
    expect(activitiesAcrossLeads(1, 1)).toBe('1 activity across 1 lead');
  });

  it('follow-up state: completed, cancelled, overdue before the cutoff, otherwise pending', () => {
    const cutoff = new Date('2026-12-07T06:25:00.000Z');
    expect(followupState({ status: 'Completed', completedAt: null, dueAt: null }, cutoff)).toBe('completed');
    expect(followupState({ status: 'Cancelled', completedAt: null, dueAt: null }, cutoff)).toBe('cancelled');
    expect(followupState({ status: 'Pending', completedAt: null, dueAt: new Date('2026-12-07T06:00:00.000Z') }, cutoff)).toBe('overdue');
    expect(followupState({ status: 'Pending', completedAt: null, dueAt: new Date('2026-12-07T17:00:00.000Z') }, cutoff)).toBe('pending');
  });

  it('person rows keep zeros, never drop a former owner, keep ids apart from names and sort stably', () => {
    const rows = personRows(
      [{ id: 'u1', name: 'Uma' }, { id: 'u2', name: 'Ravi' }, { id: 'u3', name: 'Asha' }],
      new Map<string | null, { count: number }>([['u2', { count: 2 }], ['gone', { count: 4 }], [null, { count: 1 }]]),
      new Map([['gone', 'Old Owner']]),
    );
    expect(rows.map((row) => [row.personId, row.personName, row.count, row.inScopeDirectory])).toEqual([
      ['gone', 'Old Owner', 4, false],
      ['u2', 'Ravi', 2, true],
      [null, 'Unassigned', 1, false],
      ['u3', 'Asha', 0, true],
      ['u1', 'Uma', 0, true],
    ]);
  });

  it('the funnel lists every configured stage (Cold, Hold, Invalid, Closed included) and keeps unknown stages', () => {
    const rows = stageRows(new Map([['Closed', 2], ['Legacy X', 1]]));
    expect(rows.slice(0, ANALYTICS_STAGES.length).map((row) => row.stage)).toEqual([...ANALYTICS_STAGES]);
    for (const stage of ['Cold', 'Hold', 'Invalid', 'Closed']) expect(rows.some((row) => row.stage === stage)).toBe(true);
    expect(rows.at(-1)).toEqual({ stage: 'Legacy X', leads: 1, configured: false });
  });

  it('sources are split on commas and grouped without case or spacing differences', () => {
    expect(sourcesOf(' Web ,  LinkedIn,web,, Cold  Call')).toEqual(['web', 'LinkedIn', 'Cold Call']);
    expect(sourcesOf(null)).toEqual([]);
  });
});

/** A service with mocked collaborators: every Prisma call is recorded so the scope and filters can be checked. */
function makeService(opts: { people?: Array<{ id: string; name: string }>; unrestricted?: boolean } = {}) {
  const calls: Array<{ model: string; op: string; args: any }> = [];
  const model = (name: string) => new Proxy({}, {
    get: (_t, op: string) => async (args: any) => {
      calls.push({ model: name, op, args });
      if (op === 'count') return 7;
      return [];
    },
  });
  const prisma: any = { lead: model('lead'), followUp: model('followUp'), leadActivity: model('leadActivity'), user: model('user') };
  const SCOPE = { __scope: 'team-of-u1' };
  const access: any = { buildLeadWhereForUser: jest.fn(async () => SCOPE) };
  const analytics: any = { scopePeople: jest.fn(async () => ({ level: 'TEAM', unrestricted: Boolean(opts.unrestricted), people: opts.people ?? [{ id: 'u1', name: 'Uma' }, { id: 'u2', name: 'Ravi' }] })) };
  const tva: any = { financialYearStartMonth: () => 4 };
  // The Stage Changes and Activities panels run the Lead Stage Change Report and Activity Report code (2026-12-11).
  const reports: any = { stageChangeData: jest.fn(async () => ({ transitions: [] })), activityEvents: jest.fn(async () => ({ events: [] })) };
  const service = new TeamDashboardService(prisma, access, analytics, tva, reports);
  return { service, calls, access, analytics, reports, SCOPE };
}
const lead = { id: 'u1', salesCrmEntitlement: { actions: ['crm.workspace.open', 'dashboard.analytics.view', 'dashboard.reports.view', 'leads.view'] } };

describe('TeamDashboardService: authority and filters on the server', () => {
  it('refuses a caller without dashboard.analytics.view (an employee)', async () => {
    const { service } = makeService();
    await expect(service.dashboard({}, { id: 'e1', salesCrmEntitlement: { actions: ['crm.workspace.open'] } })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses a tampered Person value (outside the evaluated scope, overrides included) with one message', async () => {
    const { service, calls } = makeService();
    await expect(service.dashboard({ personId: 'stranger' }, lead)).rejects.toBeInstanceOf(ForbiddenException);
    expect(calls).toHaveLength(0); // nothing was read
    await expect(service.dashboard({ personId: 'u2' }, lead)).resolves.toBeDefined();
  });

  it('a person added by a scope override is accepted because the list comes from the evaluated scope', async () => {
    const { service, analytics } = makeService({ people: [{ id: 'u1', name: 'Uma' }, { id: 'x9', name: 'Override Person' }] });
    await expect(service.dashboard({ personId: 'x9' }, lead)).resolves.toBeDefined();
    expect(analytics.scopePeople).toHaveBeenCalledWith(lead);
  });

  it('refuses an invalid date with 400 and never reads data', async () => {
    const { service, calls } = makeService();
    await expect(service.dashboard({ datePreset: 'custom', from: '2026-12-01', to: '2026-11-01' }, lead)).rejects.toBeInstanceOf(BadRequestException);
    expect(calls).toHaveLength(0);
  });

  it('KPI cards ignore Person, Stage and Source; New Leads follows only the Date filter; drill params come from the server', async () => {
    const { service, calls, SCOPE } = makeService();
    const result: any = await service.dashboard({ datePreset: 'date', date: '2026-12-01', personId: 'u2', stage: 'Level 1', source: 'Web' }, lead);
    const kpiCounts = calls.filter((call) => call.model === 'lead' && call.op === 'count' && call.args.where.AND?.[0] === SCOPE);
    expect(kpiCounts).toHaveLength(4);
    for (const call of kpiCounts) {
      const text = JSON.stringify(call.args.where);
      expect(text).not.toContain('Web');
      expect(text).not.toContain('"leadStage":"Level 1"');
      expect(text).not.toContain('u2');
    }
    expect(result.kpis.totalLeads.drill).toEqual({ inScope: '1' });
    expect(result.kpis.activeLeads.drill).toEqual({ inScope: '1', kpi: 'active' });
    expect(result.kpis.newLeads.drill).toEqual({ inScope: '1', createdFrom: '2026-12-01', createdTo: '2026-12-01' });
    expect(result.kpis.overdueFollowups.drill).toEqual({ inScope: '1', overdueFollowups: '1' });
    expect(result.kpis.totalLeads.confirmed).toBe(false);
    // The panels use the filters: the Stage / Source filters and the scope are applied in the database before counting.
    const panelGroup = calls.find((call) => call.model === 'lead' && call.op === 'groupBy');
    expect(JSON.stringify(panelGroup!.args.where)).toContain('Web');
    expect(panelGroup!.args.where.AND[0].AND[0]).toBe(SCOPE);
  });

  it('Activity Type narrows every panel to the leads with that work in the period and the activities to it; the cards never change (owner 2026-12-19)', async () => {
    const { service, calls, reports, SCOPE } = makeService();
    reports.activityEvents.mockResolvedValue({ events: [{ id: 'a1', leadId: 'l1', createdById: 'u2' }, { id: 'a2', leadId: 'l1', createdById: 'u2' }] });
    const result = await service.dashboard({ activityType: 'Call,kind:note' }, lead);
    expect(result.filters.activity).toBe('Call, Add Note');
    for (const [ctx] of reports.activityEvents.mock.calls) expect(ctx.filters).toMatchObject({ activityTypes: ['Call'], activityKinds: ['note'] });
    const narrowed = JSON.stringify({ id: { in: ['l1'] } });
    expect(JSON.stringify(reports.stageChangeData.mock.calls[0][0].leadScope)).toContain(narrowed);
    expect(JSON.stringify(calls.filter((call) => call.op === 'groupBy' || call.model === 'followUp').map((call) => call.args.where)).split(narrowed).length - 1).toBeGreaterThanOrEqual(3);
    const cards = calls.filter((call) => call.op === 'count' && call.args.where.AND[0] === SCOPE);
    expect(cards).toHaveLength(4);
    for (const card of cards) expect(JSON.stringify(card.args)).not.toContain(narrowed);
  });

  it('an unknown activity type is refused', async () => {
    const { service } = makeService();
    await expect(service.dashboard({ activityType: 'kind:nothing' }, lead)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.dashboard({ activityType: 'random' }, lead)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('last week (now confirmed) answers real figures and panels', async () => {
    const { service } = makeService();
    const result: any = await service.dashboard({ datePreset: 'last-week' }, lead);
    expect(result.range.status).toBe('ok');
    expect(result.panels).not.toBeNull();
  });

  it('popups refuse a tampered subject on the work panels and a subject that contradicts the Person filter', async () => {
    const { service } = makeService();
    await expect(service.records('activities', { subjectId: 'stranger' } as any, lead)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.records('calls-by-person', { subjectId: 'stranger' } as any, lead)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.records('stage-changes', { personId: 'u1', subjectId: 'u2' } as any, lead)).rejects.toBeInstanceOf(ForbiddenException);
    // A former owner may be named by the lead panels; the rows stay inside the caller's lead scope.
    await expect(service.records('leads-by-person', { subjectId: 'former' } as any, lead)).resolves.toMatchObject({ status: 'ok' });
    await expect(service.records('activities', { subjectId: 'u2' } as any, lead)).resolves.toMatchObject({ status: 'ok' });
  });

  it('the removed Last Connect report is not found and reads nothing (owner 2026-12-09: the Contact Report replaces it)', async () => {
    const { service, calls } = makeService();
    await expect(service.report('last-connect', {} as any, lead)).rejects.toBeInstanceOf(NotFoundException);
    expect(calls.filter((call) => call.model !== 'user')).toHaveLength(0);
  });
});

describe('Leads page drill-through filters (shared with the KPI cards)', () => {
  const service: any = Object.create(SalesAccessService.prototype);
  service.access = { isAdmin: () => false };

  it('overdueFollowups uses the same predicate as the Overdue Follow-ups card', () => {
    const where = service.buildFilterWhere({ overdueFollowups: true }, { id: 'u1' });
    const expected = overdueFollowupLeadCondition(new Date());
    expect(where.followups.some.status).toEqual(expected.followups.some.status);
    expect(where.followups.some.completedAt).toBeNull();
    expect(Math.abs(where.followups.some.dueAt.lt.getTime() - expected.followups.some.dueAt.lt.getTime())).toBeLessThan(5000);
  });

  it('createdFrom / createdTo are inclusive Asia/Kolkata days with an exclusive end; reversed or invalid days match nothing', () => {
    const where = service.buildFilterWhere({ createdFrom: '2026-12-01', createdTo: '2026-12-07' }, { id: 'u1' });
    expect(where.createdAt.gte.toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect(where.createdAt.lt.toISOString()).toBe('2026-12-07T18:30:00.000Z');
    expect(service.buildFilterWhere({ createdFrom: '2026-12-07', createdTo: '2026-12-01' }, { id: 'u1' }).id).toEqual({ in: [] });
    expect(service.buildFilterWhere({ createdFrom: '2026-02-31', createdTo: '2026-03-01' }, { id: 'u1' }).id).toEqual({ in: [] });
  });

  it('activityDates matches leads with any activity on the chosen Asia/Kolkata days; a bad or reversed range matches nothing', () => {
    const condition = (activityDates: string) => service.buildFilterWhere({ activityDates }, { id: 'u1' }).AND[0];
    const days = { gte: new Date('2026-11-30T18:30:00.000Z'), lt: new Date('2026-12-07T18:30:00.000Z') };
    // Logged work, an added requirement (logged on the requirement only), or the lead being created.
    expect(condition('2026-12-01..2026-12-07')).toEqual({ OR: [
      { activities: { some: { OR: [{ occurredAt: days }] } } },
      { requirements: { some: { OR: [{ createdAt: days }] } } },
      { createdAt: days },
    ] });
    expect(condition('2026-12-01;2026-12-05..2026-12-06').OR).toHaveLength(4);
    expect(condition('2026-12-07..2026-12-01')).toEqual({ id: { in: [] } });
    expect(condition('2026-02-31')).toEqual({ id: { in: [] } });
    // It is not the created date, and it joins the other filters instead of replacing them.
    const where = service.buildFilterWhere({ activityDates: '2026-12-01', ownerIds: ['u2'], leadStage: 'Cold' }, { id: 'u1' });
    expect(where.createdAt).toBeUndefined();
    expect(where.leadStage).toBe('Cold');
    expect(where.AND).toHaveLength(2);
  });

  it('transfer: leads handed over, or received, by the chosen owners; without one, the caller', () => {
    const where = (filters: any, user: any = { id: 'u1' }) => service.buildFilterWhere(filters, user);
    const gave = (id: string) => ({ ownerId: { not: id }, ownershipHistory: { some: { previousOwnerId: id } } });
    const got = (id: string) => ({ ownerId: id, ownershipHistory: { some: { previousOwnerId: { not: id } } } });
    expect(where({ transfer: 'transferred' })).toEqual({ AND: [{ OR: [gave('u1')] }] });
    expect(where({ transfer: 'received' })).toEqual({ AND: [{ OR: [got('u1')] }] });
    // The chosen owner is who handed it over, so it must not also be who owns it now.
    expect(where({ transfer: 'transferred', ownerId: 'u2' })).toEqual({ AND: [{ OR: [gave('u2')] }] });
    expect(where({ transfer: 'transferred', ownerIds: ['u2', 'u3'] })).toEqual({ AND: [{ OR: [gave('u2'), gave('u3')] }] });
    expect(where({ transfer: 'received', ownerId: 'u2' })).toEqual({ ownerId: 'u2', AND: [{ OR: [got('u2')] }] });
    expect(where({ transfer: 'other' }).AND).toEqual([{ id: { in: [] } }]);
    expect(where({ transfer: 'received' }, null).AND).toEqual([{ id: { in: [] } }]);
  });

  it('transfer: an administrator with no owner chosen sees every lead that changed hands', () => {
    const admin: any = Object.create(SalesAccessService.prototype);
    admin.access = { isAdmin: () => true };
    admin.prisma = { salesCrmLeadOwnershipHistory: { fields: { newOwnerId: 'REF' } } };
    const everyone = { AND: [{ ownershipHistory: { some: { NOT: { previousOwnerId: { equals: 'REF' } } } } }] };
    expect(admin.buildFilterWhere({ transfer: 'transferred' }, { id: 'a1' })).toEqual(everyone);
    expect(admin.buildFilterWhere({ transfer: 'received' }, { id: 'a1' })).toEqual(everyone);
    expect(admin.buildFilterWhere({ transfer: 'received', ownerId: 'u2' }, { id: 'a1' }).ownerId).toBe('u2');
  });

  it('inScope adds the operational scope (no former-owner grants) to the shared directory read', async () => {
    const svc: any = Object.create(SalesAccessService.prototype);
    svc.access = { isAdmin: () => false };
    svc.entitlementFor = () => ({ actions: ['leads.view'] });
    svc.buildScope = jest.fn(async () => ({ ownerId: { in: ['u1', 'u2'] } }));
    svc.andWhere = (...parts: any[]) => ({ AND: parts });
    const scoped = await svc.buildLeadReadWhereForUser({ inScope: true }, { id: 'u1' });
    expect(svc.buildScope).toHaveBeenCalledWith({ id: 'u1' }, false);
    expect(JSON.stringify(scoped)).toContain('"ownerId":{"in":["u1","u2"]}');
    const directory = await svc.buildLeadReadWhereForUser({}, { id: 'u1' });
    expect(JSON.stringify(directory)).not.toContain('ownerId');
  });
});

describe('Report catalogue', () => {
  it('has the 12 spec reports (Last Connect removed 2026-12-09); the browser catalogue lists the same slugs, titles and statuses', () => {
    expect(ANALYTICS_REPORTS.map((report) => report.slug)).toEqual([
      'activity', 'follow-up-analysis', 'leads-no-contact', 'leads-no-task', 'stage-changes', 'leads-no-information', 'new-leads',
      'first-contact', 'pipeline', 'follow-ups', 'duplicates', 'sources',
    ]);
    const source = fs.readFileSync(path.join(__dirname, '../../../platforms/business/sales-crm/dashboard/frontend/lib/report-catalogue.ts'), 'utf8');
    const browser = [...source.matchAll(/\{ slug: "([^"]+)", title: "([^"]+)", status: "([^"]+)"/g)].map((m) => [m[1], m[2], m[3]]);
    expect(browser).toEqual(ANALYTICS_REPORTS.map((report) => [report.slug, report.title, report.status]));
  });

  it('every pending or partial report names its open questions; ready reports have none', () => {
    for (const report of ANALYTICS_REPORTS) {
      if (report.status === 'ready') expect(report.openQuestions).toEqual([]);
      else expect(report.openQuestions.length).toBeGreaterThan(0);
    }
  });
});


describe('Confirmed live dashboard rules', () => {
  const dateQuery = { datePreset: 'date', date: '2026-12-07' } as const;
  const from = new Date('2026-12-06T18:30:00Z');
  const until = new Date('2026-12-07T18:30:00Z');
  it('counts done by completion day independently of scheduled day, with exclusive midnight boundaries', () => {
    expect(callPeriodFlags({ status: 'Completed', dueAt: new Date('2026-12-05T10:00Z'), completedAt: from }, from, until)).toEqual({ planned: true, done: true }); // carried over from two days before, done today
    expect(callPeriodFlags({ status: 'Completed', dueAt: from, completedAt: new Date('2026-12-05T10:00Z') }, from, until)).toEqual({ planned: true, done: false });
    expect(callPeriodFlags({ status: 'Completed', dueAt: until, completedAt: null }, from, until)).toEqual({ planned: false, done: false });
    expect(callPeriodFlags({ status: 'Pending', dueAt: from, completedAt: from }, from, until)).toEqual({ planned: true, done: false });
  });

  it('carries unfinished plans of the previous 7 days into Planned, not older, already done or cancelled ones (owner 2026-12-19)', () => {
    const weekBefore = new Date('2026-11-29T18:30:00Z');
    const pending = (dueAt: Date) => callPeriodFlags({ status: 'Pending', dueAt, completedAt: null }, from, until).planned;
    expect(pending(weekBefore)).toBe(true);
    expect(pending(new Date(weekBefore.getTime() - 1))).toBe(false);
    expect(callPeriodFlags({ status: 'Completed', dueAt: weekBefore, completedAt: new Date(from.getTime() - 1) }, from, until)).toEqual({ planned: false, done: false });
    expect(callPeriodFlags({ status: 'Completed', dueAt: weekBefore, completedAt: until }, from, until)).toEqual({ planned: true, done: false });
    expect(callPeriodFlags({ status: 'Cancelled', dueAt: weekBefore, completedAt: null }, from, until).planned).toBe(false);
  });

  it('the Leads by Person popup names the form each lead was added through (owner 2026-12-19)', async () => {
    const { service } = makeService();
    const row = { company: 'Acme', poc: 'Asha', leadStage: 'Cold', createdAt: from, ownerId: null, createdById: null };
    (service as any).prisma.lead = { count: async () => 2, findMany: async () => [{ ...row, id: 'l1', entryType: 'LINKEDIN' }, { ...row, id: 'l2', entryType: 'STANDARD' }] };
    const result: any = await service.records('leads-by-person', dateQuery, lead);
    expect(result.records.map((r: any) => r.addedThrough)).toEqual(['Add LinkedIn Lead', 'Add Lead']);
  });

  it('Leads by Person counts the leads each person owns, every stage, in both count and popup (owner 2026-12-11)', async () => {
    const { service, calls } = makeService();
    await service.dashboard({ ...dateQuery, personId: 'u2' }, lead);
    await service.records('leads-by-person', { ...dateQuery, personId: 'u2', subjectId: 'u2' }, lead);
    const count = calls.find(c => c.model === 'lead' && c.op === 'groupBy' && c.args.by.includes('ownerId'))!;
    const popup = calls.find(c => c.model === 'lead' && c.op === 'findMany' && c.args.take === 100)!;
    for (const where of [count.args.where, popup.args.where]) {
      expect(where.AND).toContainEqual({ ownerId: { in: ['u2'] } }); // the Person filter is a list (multi-select, 2026-12-09)
      expect(JSON.stringify(where)).not.toContain('leadStage');
      expect(JSON.stringify(where)).not.toContain('createdById');
    }
  });

  it('calls popup uses the same independent date counts as the card and lists a call only once', async () => {
    const { service } = makeService();
    const prisma = (service as any).prisma;
    const row = (id: string, dueAt: Date, completedAt: Date | null, status = 'Completed', type = 'Call') => ({ id, leadId: 'l1', createdById: 'u2', dueAt, completedAt, status, type, nextAction: null, lead: { company: 'Acme' } });
    const yesterday = new Date('2026-12-05T12:00Z');
    const findMany = jest.fn(async (_args: any) => [
      row('completed-today', yesterday, from),
      row('completed-yesterday', from, yesterday),
      row('both-today', from, from),
      row('pending', from, null, 'Pending', 'Retry'),
      row('cancelled', from, null, 'Cancelled'),
      row('meeting', from, null, 'Pending', 'Meeting'),
    ]);
    prisma.followUp = { findMany };
    const card: any = await service.dashboard(dateQuery, lead);
    const popup: any = await service.records('calls-by-person', { ...dateQuery, subjectId: 'u2' }, lead);
    expect(card.panels.callsByPerson).toMatchObject({ done: 2, planned: 5 });
    expect(popup).toMatchObject({ done: 2, planned: 5, pending: 2, total: 5 });
    expect(new Set(popup.records.map((r: any) => r.id)).size).toBe(5);
    // Each column's own list matches its number (owner 2026-12-19).
    for (const [measure, total] of [['done', 2], ['planned', 5]] as const) expect(await service.records('calls-by-person', { ...dateQuery, subjectId: 'u2', measure } as any, lead)).toMatchObject({ total });
    expect(findMany.mock.calls[0][0].where.AND[1].OR).toEqual([
      { dueAt: { gte: new Date('2026-11-29T18:30:00Z'), lt: until } }, { completedAt: { gte: from, lt: until } },
    ]);
  });

  it('the Leads column lists each lead once, newest first, with its number of entries (owner 2026-12-19)', async () => {
    const { service, reports } = makeService();
    const at = (day: string) => new Date(`2026-12-${day}T05:00:00Z`);
    reports.activityEvents.mockResolvedValue({ events: [{ id: 'a3', leadId: 'l2', createdById: 'u2', occurredAt: at('03') }, { id: 'a2', leadId: 'l1', createdById: 'u2', occurredAt: at('02') }, { id: 'a1', leadId: 'l2', createdById: 'u2', occurredAt: at('01') }, { id: 'a0', leadId: 'l3', createdById: 'u1', occurredAt: at('01') }] });
    const result: any = await service.records('activities', { subjectId: 'u2', measure: 'leads' } as any, lead);
    expect(result.total).toBe(2);
    expect(result.records.map((r: any) => [r.leadId, r.entries, r.lastAt])).toEqual([['l2', 2, at('03').toISOString()], ['l1', 1, at('02').toISOString()]]);
  });

  it('returns every activity event, including repeated activity on the same lead', async () => {
    const { service, reports } = makeService();
    const prisma = (service as any).prisma;
    // Activities by Person runs the Activity Report's own entries (owner 2026-12-11).
    reports.activityEvents.mockResolvedValue({ events: [1, 2, 3].map(id => ({ id: 'a'+id, leadId: 'l1', activityType: 'Call', occurredAt: from, createdById: 'u2' })) });
    prisma.lead = { ...prisma.lead, findMany: jest.fn(async () => [{ id: 'l1', poc: 'Asha', company: 'Acme', leadStage: 'Created' }]) };
    const result: any = await service.records('activities', { ...dateQuery, subjectId: 'u2' }, lead);
    expect(result.total).toBe(3);
    expect(result.records.map((r: any) => r.id)).toEqual(['a1', 'a2', 'a3']);
    expect(result.label).toBe('3 activities across 1 lead');
  });

  it('reads new leads from Lead once, exposes POC and Company separately, never joins activities into new leads', async () => {
    const { service } = makeService();
    const prisma = (service as any).prisma;
    prisma.lead = { count: jest.fn(async () => 1), groupBy: jest.fn(async () => []), findMany: jest.fn(async () => [{ id: 'l1', poc: 'Asha', company: 'Acme', createdAt: from, createdById: 'u2', ownerId: 'u1', leadStage: 'Created' }]) };
    const result: any = await service.records('new-leads', dateQuery, lead);
    expect(result.total).toBe(1);
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({ lead: 'Asha', company: 'Acme', leadId: 'l1' });
    expect(prisma.lead.findMany.mock.calls[0][0].select.poc).toBe(true);
  });

  it('keeps team-dashboard access separate from manager-only reports', async () => {
    const { service } = makeService();
    const tl = { ...lead, salesCrmEntitlement: { actions: ['crm.workspace.open', 'dashboard.analytics.view'] } };
    await expect(service.dashboard(dateQuery, tl)).resolves.toBeDefined();
    await expect(service.report('activity', dateQuery, tl)).rejects.toBeInstanceOf(ForbiddenException);
    expect(() => service.catalogue(tl)).toThrow(ForbiddenException);
  });
});
