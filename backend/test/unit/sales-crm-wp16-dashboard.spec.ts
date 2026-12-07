import 'reflect-metadata';
import { CanActivate, ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { SALES_CRM_REQUIREMENTS } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { DashboardController } from '../../src/modules/business/sales-crm/dashboard/dashboard.controller';
import { DashboardService } from '../../src/modules/business/sales-crm/dashboard/dashboard.service';
import {
  DashDeal, DashFollowup, DashLead, DashRequirement,
  computeActionBoard, computeFunnel, computeNeedsAttention, computeOwnerPerformance, computeSummary, visibleSum,
} from '../../src/modules/business/sales-crm/dashboard/dashboard-formulas';
import { clockTime, rangeStart, timezoneOf, todayBounds } from '../../src/modules/business/sales-crm/dashboard/dashboard-time';
import { DashboardQueryDto } from '../../src/modules/business/sales-crm/dashboard/dto/dashboard-query.dto';

const NOW = new Date('2026-11-18T05:00:00.000Z'); // Wednesday 10:30 in Asia/Kolkata
const KOLKATA = 'Asia/Kolkata';
const lead = (id: string, over: Partial<DashLead> = {}): DashLead => ({ id, ownerId: 'u1', ownerName: 'Omar', company: `Co ${id}`, poc: `Poc ${id}`, leadStage: 'Level 2', createdAt: new Date('2026-11-10T05:00:00Z'), ...over });
const deal = (id: string, leadId: string, stage: string, amount: string, leadOwnerId: string | null = 'u1', wonAt: Date | null = null): DashDeal => ({ id, leadId, leadOwnerId, stage, amount: new Prisma.Decimal(amount), wonAt });
const req = (id: string, leadId: string, status: string, createdById: string | null = 'u1', createdByName: string | null = 'Omar'): DashRequirement => ({ id, leadId, status, createdById, createdByName });
const fu = (id: string, leadId: string, type: string, dueAt: string, over: Partial<DashFollowup> = {}): DashFollowup => ({ id, leadId, type, nextAction: `Do ${id}`, status: 'Pending', dueAt: new Date(dueAt), createdById: 'u1', createdByName: 'Omar', ...over });
const SEE_ALL = { canViewAll: true, actorId: 'u1' };
const OWN_ONLY = { canViewAll: false, actorId: 'u1' };

describe('WP-16 query DTO', () => {
  const errors = async (body: any) => (await validate(plainToInstance(DashboardQueryDto, body) as object, { whitelist: true, forbidNonWhitelisted: true })).map((e) => e.property).sort();
  it('defaults to personal and all time, and accepts every approved mode and range', async () => {
    const dto = plainToInstance(DashboardQueryDto, {});
    expect([dto.mode, dto.dateRange]).toEqual(['personal', 'all']);
    for (const mode of ['personal', 'team']) for (const dateRange of ['today', 'week', 'month', 'all']) expect(await errors({ mode, dateRange })).toEqual([]);
  });
  it.each([['an unknown mode', { mode: 'company' }, ['mode']], ['an unknown range', { dateRange: 'year' }, ['dateRange']], ['an unknown field', { ownerId: 'u2' }, ['ownerId']], ['a role claim', { role: 'ADMIN' }, ['role']], ['a scope claim', { departmentId: 'd1', teamId: 't1' }, ['departmentId', 'teamId']]])('rejects %s', async (_l, body, props) => {
    expect(await errors(body)).toEqual(props);
  });
});

describe('WP-16 time boundaries (actor zone, Monday weeks)', () => {
  it('today, week and month start at local midnight, Monday and the first of the month, as instants', () => {
    expect(rangeStart('today', KOLKATA, NOW)?.toISOString()).toBe('2026-11-17T18:30:00.000Z');
    expect(rangeStart('week', KOLKATA, NOW)?.toISOString()).toBe('2026-11-15T18:30:00.000Z'); // Monday 16 Nov 00:00 IST
    expect(rangeStart('month', KOLKATA, NOW)?.toISOString()).toBe('2026-10-31T18:30:00.000Z'); // 1 Nov 00:00 IST
    expect(rangeStart('all', KOLKATA, NOW)).toBeUndefined();
  });
  it('a Sunday still belongs to the week that began on the previous Monday; a Monday just after midnight starts a new one', () => {
    expect(rangeStart('week', KOLKATA, new Date('2026-11-22T10:00:00Z'))?.toISOString()).toBe('2026-11-15T18:30:00.000Z'); // Sunday 22 Nov IST
    expect(rangeStart('week', KOLKATA, new Date('2026-11-22T19:00:00Z'))?.toISOString()).toBe('2026-11-22T18:30:00.000Z'); // Monday 23 Nov 00:30 IST
  });
  it('the zone changes the answer: the same instant is a different local day in UTC and in Los Angeles', () => {
    const instant = new Date('2026-11-18T02:00:00Z');
    expect(rangeStart('today', 'UTC', instant)?.toISOString()).toBe('2026-11-18T00:00:00.000Z');
    expect(rangeStart('today', 'America/Los_Angeles', instant)?.toISOString()).toBe('2026-11-17T08:00:00.000Z');
    expect(rangeStart('today', KOLKATA, instant)?.toISOString()).toBe('2026-11-17T18:30:00.000Z');
  });
  it('today is a half-open local day and the clock column is local time', () => {
    const { start, end } = todayBounds(KOLKATA, NOW);
    expect([start.toISOString(), end.toISOString()]).toEqual(['2026-11-17T18:30:00.000Z', '2026-11-18T18:30:00.000Z']);
    expect(clockTime(new Date('2026-11-18T09:15:00Z'), KOLKATA)).toBe('14:45');
  });
  it('falls back to Asia/Kolkata when the actor has no zone or an invalid one', () => {
    expect(timezoneOf({})).toBe(KOLKATA);
    expect(timezoneOf({ timezone: '  ' })).toBe(KOLKATA);
    expect(timezoneOf({ timezone: 'Not/AZone' })).toBe(KOLKATA);
    expect(timezoneOf({ timezone: 'Europe/London' })).toBe('Europe/London');
  });
});

describe('WP-16 D01-D10 (summary formulas, ported unchanged)', () => {
  const leads = [
    lead('a', { leadStage: 'Created', createdAt: new Date('2026-11-17T00:00:00Z') }), // new (within 7 days)
    lead('b', { leadStage: 'Level 4(A)', createdAt: new Date('2026-11-01T00:00:00Z') }),
    lead('c', { leadStage: 'Closed', createdAt: new Date('2026-10-01T00:00:00Z') }),
    lead('d', { leadStage: 'Hold', createdAt: new Date('2026-11-12T00:00:00Z') }), // new
    lead('e', { leadStage: 'Level 1', createdAt: new Date('2026-09-01T00:00:00Z') }),
  ];
  const deals = [
    deal('d1', 'a', 'Negotiation', '1000.10'), deal('d2', 'b', 'Payment Pending', '2000.20'), deal('d3', 'c', 'Won', '5000.55'),
    deal('d4', 'e', 'Won', '700.00'), deal('d5', 'e', 'Lost', '9999.99'), deal('d6', 'd', 'Cancelled', '1.00'), deal('d7', 'a', 'Closed', '2.00'),
  ];
  const requirements = [req('r1', 'a', 'Requirement Received'), req('r2', 'a', 'New Requirement'), req('r3', 'c', 'Deal'), req('r4', 'e', 'Proposal')];
  const summary = computeSummary({ leads, deals, requirements, rule: SEE_ALL, now: NOW });

  it('D01 total, D02 active (not Closed, Invalid or Hold) and its rounded percentage', () => {
    expect([summary.totalLeads, summary.activeLeads, summary.activeLeadsPercentage]).toEqual([5, 3, 60]);
  });
  it('D03 new leads are the last rolling seven days of the loaded leads, not a reporting range', () => {
    expect(summary.newLeads).toBe(2);
  });
  it('D04 conversion is leads with a Won deal over all leads, rounded: 2 of 5 is 40', () => {
    expect([summary.conversionRate, summary.convertedLeads]).toEqual([40, 2]);
  });
  it('D05 pipeline counts active deals by stage alone; D06 sums them exactly in Decimal', () => {
    expect(summary.opportunityPipeline).toBe(2);
    expect(summary.opportunityValue).toBe(3000.3);
    expect(summary.activeDeals).toEqual({ count: 2, value: 3000.3 });
  });
  it('D07 revenue is the Won total, with no wonAt filter', () => {
    expect(summary.revenue).toBe(5700.55);
  });
  it('adds a truthful current-year quarterly revenue trend without dropping older or undated wins from total revenue', () => {
    const trend = computeSummary({
      leads,
      deals: [
        deal('q1', 'a', 'Won', '10', 'u1', new Date('2026-02-01T00:00:00Z')),
        deal('q4', 'b', 'Won', '40', 'u1', new Date('2026-11-01T00:00:00Z')),
        deal('old', 'c', 'Won', '5', 'u1', new Date('2025-12-31T00:00:00Z')),
        deal('undated', 'd', 'Won', '2'),
      ],
      requirements: [], rule: SEE_ALL, now: NOW,
    });
    expect(trend.revenue).toBe(57);
    expect(trend.revenueTrendYear).toBe(2026);
    expect(trend.revenueTrend).toEqual([{ label: 'Q1', value: 10 }, { label: 'Q2', value: 0 }, { label: 'Q3', value: 0 }, { label: 'Q4', value: 40 }]);
    expect(trend.revenueTrendExcludedDeals).toBe(2);
  });
  it('D08 captured is leads with a requirement or at Level 4(A); D09 follows the source statuses (Requirement Received is in progress, never new)', () => {
    expect(summary.requirementsCaptured).toEqual({ total: 4, new: 1, inProgress: 2, converted: 1 });
  });
  it('D10 groups the stages in the source order and marks the first open group holding the maximum', () => {
    const funnel = computeFunnel([lead('x', { leadStage: 'Level 2' }), lead('y', { leadStage: 'Level 2' }), lead('z', { leadStage: 'Cold' }), lead('w', { leadStage: 'Hold' }), lead('v', { leadStage: 'Hold' }), lead('u', { leadStage: 'Hold' })]);
    expect(funnel.map((g) => g.groupName)).toEqual(['Created / Cold', 'Level 0 / Level 1', 'Level 2', 'Level 3', 'Level 4 / Level 4(A)', 'Level 5 / Level 6', 'Closed']);
    expect(funnel[0].stages).toEqual(['Created', 'Cold']);
    expect(funnel[6].stages).toEqual(['Closed', 'Invalid', 'Hold']);
    expect(funnel.map((g) => g.count)).toEqual([1, 0, 2, 0, 0, 0, 3]);
    expect(funnel.filter((g) => g.isBottleneck).map((g) => g.groupName)).toEqual(['Level 2']); // Closed holds more but never counts
    expect(funnel[0]).toMatchObject({ meaning: 'New or unengaged', color: '#93C5FD' });
  });
  it('a tie goes to the first group; an empty funnel has no bottleneck', () => {
    expect(computeFunnel([lead('x', { leadStage: 'Cold' }), lead('y', { leadStage: 'Level 2' })]).filter((g) => g.isBottleneck).map((g) => g.groupName)).toEqual(['Created / Cold']);
    expect(computeFunnel([]).some((g) => g.isBottleneck)).toBe(false);
  });
  it('zero data: no divide by zero, zero money and empty groups', () => {
    const empty = computeSummary({ leads: [], deals: [], requirements: [], rule: OWN_ONLY, now: NOW });
    expect(empty).toMatchObject({ totalLeads: 0, activeLeads: 0, activeLeadsPercentage: 0, newLeads: 0, conversionRate: 0, opportunityPipeline: 0, opportunityValue: 0, revenue: 0, moneyHidden: false });
    expect(empty.requirementsCaptured).toEqual({ total: 0, new: 0, inProgress: 0, converted: 0 });
  });
  it('percentages round half up like Math.round: 1 of 3 active is 33, 2 of 3 is 67', () => {
    const three = [lead('a'), lead('b', { leadStage: 'Closed' }), lead('c', { leadStage: 'Hold' })];
    expect(computeSummary({ leads: three, deals: [], requirements: [], rule: SEE_ALL, now: NOW }).activeLeadsPercentage).toBe(33);
    expect(computeSummary({ leads: three.slice(0, 2).concat(lead('d')), deals: [], requirements: [], rule: SEE_ALL, now: NOW }).activeLeadsPercentage).toBe(67);
  });
});

describe('WP-16 deal money rule: deals.amount.view or the lead owner; hidden is null, never zero', () => {
  const deals = [deal('m1', 'a', 'Negotiation', '100.00', 'u1'), deal('m2', 'b', 'Negotiation', '200.00', 'u2'), deal('m3', 'c', 'Won', '300.00', 'u1'), deal('m4', 'd', 'Won', '400.00', null)];
  const leads = [lead('a'), lead('b', { ownerId: 'u2' }), lead('c'), lead('d', { ownerId: null })];
  it('with deals.amount.view every figure is a number', () => {
    const s = computeSummary({ leads, deals, requirements: [], rule: SEE_ALL, now: NOW });
    expect([s.opportunityValue, s.revenue, s.moneyHidden]).toEqual([300, 700, false]);
  });
  it('without it, a figure that includes someone else\'s deal (or an ownerless lead\'s) is null, and a figure made only of the caller\'s own deals is a number', () => {
    const s = computeSummary({ leads, deals, requirements: [], rule: OWN_ONLY, now: NOW });
    expect([s.opportunityValue, s.activeDeals.value, s.revenue, s.moneyHidden]).toEqual([null, null, null, true]);
    const own = computeSummary({ leads: [leads[0], leads[2]], deals: [deals[0], deals[2]], requirements: [], rule: OWN_ONLY, now: NOW });
    expect([own.opportunityValue, own.revenue, own.moneyHidden]).toEqual([100, 300, false]);
    expect(own.opportunityPipeline).toBe(1); // counts are never hidden
  });
  it('Decimal precision: many cents add exactly', () => {
    const cents = Array.from({ length: 1000 }, (_v, i) => deal(`c${i}`, 'a', 'Negotiation', '0.10'));
    expect(visibleSum(cents, SEE_ALL)).toBe(100);
    expect(visibleSum([deal('big', 'a', 'Won', '9999999999999.99'), deal('one', 'a', 'Won', '0.01')], SEE_ALL)).toBe(10000000000000);
  });
});

describe('WP-16 D11 action board', () => {
  const tz = KOLKATA;
  const leads = [lead('a', { ownerId: 'u1' }), lead('b', { ownerId: 'u2', company: 'Beta' })];
  const followups = [
    fu('f1', 'a', 'Call', '2026-11-18T06:30:00Z'),                     // today 12:00 IST, not overdue yet -> due today (call)
    fu('f2', 'a', 'Meeting', '2026-11-18T10:00:00Z'),                  // today 15:30 (meeting)
    fu('f3', 'a', 'Phone call', '2026-11-17T10:00:00Z'),               // yesterday: overdue (call), overdue list (lead owner is u1)
    fu('f4', 'b', 'Email', '2026-11-16T10:00:00Z', { createdById: 'u1' }), // overdue on another's lead, created by u1
    fu('f5', 'b', 'Call', '2026-11-18T07:00:00Z', { createdById: 'u2', createdByName: 'Pia' }), // another person's
    fu('f6', 'a', 'Call', '2026-11-19T07:00:00Z'),                     // tomorrow: not counted
    fu('f7', 'a', 'Call', '2026-11-17T10:00:00Z', { status: 'Completed' }), // completed: skipped
    fu('f8', 'a', 'Meeting', '2026-11-17T09:00:00Z'),                  // overdue meeting yesterday: counted as due, NOT as a meeting today
  ];
  const requirements = [req('r1', 'a', 'Requirement Received', 'u1'), req('r2', 'a', 'Proposal', 'u1'), req('r3', 'b', 'In Discussion', 'u2'), req('r4', 'b', 'Deal', 'u2')];
  const personal = computeActionBoard({ leads, followups, requirements, actorId: 'u1', mode: 'personal', timezone: tz, now: NOW });
  const team = computeActionBoard({ leads, followups, requirements, actorId: 'u1', mode: 'team', timezone: tz, now: NOW });

  it('personal: only the actor\'s own follow-ups and requirements, overdue or due today; calls and meetings by type text', () => {
    expect(personal.summary).toEqual({ callsDue: 2, followupsOverdue: 2, followupsDue: 5, meetingsToday: 1, requirementsPending: 1 });
    expect(personal.workList.map((w) => [w.id, w.status])).toEqual([['f4', 'Overdue'], ['f8', 'Overdue'], ['f3', 'Overdue'], ['f1', 'Pending'], ['f2', 'Pending']]);
  });
  it('team: every follow-up in scope, requirements of everyone not Deal or Proposal', () => {
    expect(team.summary).toEqual({ callsDue: 3, followupsOverdue: 2, followupsDue: 6, meetingsToday: 1, requirementsPending: 2 });
  });
  it('the overdue list holds only follow-ups on leads the actor owns, with the five-minute grace and the work list is ordered by due time', () => {
    expect(personal.overdueFollowups.map((o) => o.followupId)).toEqual(['f8', 'f3']);
    expect(personal.overdueFollowups[0].overdueSince).toBe('2026-11-17T09:05:00.000Z');
    expect(team.workList.map((w) => w.dueAt)).toEqual([...team.workList.map((w) => w.dueAt)].sort());
    expect(personal.workList[3]).toMatchObject({ time: '12:00', leadCompany: 'Poc a / Co a', owner: 'Omar', action: 'Do f1' });
  });
  it('a follow-up due in four minutes is not overdue yet (grace), and one due now plus five minutes ago is', () => {
    const edge = computeActionBoard({ leads, followups: [fu('g1', 'a', 'Call', '2026-11-18T04:56:00Z'), fu('g2', 'a', 'Call', '2026-11-18T04:54:59Z')], requirements: [], actorId: 'u1', mode: 'personal', timezone: tz, now: NOW });
    expect(edge.workList.map((w) => [w.id, w.status])).toEqual([['g2', 'Overdue'], ['g1', 'Pending']]);
  });
  it('zero data gives a zero board', () => {
    expect(computeActionBoard({ leads: [], followups: [], requirements: [], actorId: 'u1', mode: 'team', timezone: tz, now: NOW })).toEqual({ summary: { callsDue: 0, followupsOverdue: 0, followupsDue: 0, meetingsToday: 0, requirementsPending: 0 }, overdueFollowups: [], workList: [] });
  });
});

describe('WP-16 D12 owner performance and D13 needs attention', () => {
  const leads = [lead('a', { ownerId: 'u1', ownerName: 'Omar', leadStage: 'Level 2' }), lead('b', { ownerId: 'u1', ownerName: 'Omar', leadStage: 'Created' }), lead('c', { ownerId: 'u2', ownerName: 'Pia', leadStage: 'Level 3' }), lead('n', { ownerId: null, ownerName: null, leadStage: 'Cold' })];
  const deals = [deal('d1', 'a', 'Negotiation', '1', 'u1'), deal('d2', 'a', 'Won', '1', 'u1'), deal('d3', 'c', 'Payment Pending', '1', 'u2')];
  const followups = [fu('f1', 'a', 'Call', '2026-11-17T10:00:00Z', { createdById: 'u2', createdByName: 'Pia' }), fu('f2', 'c', 'Call', '2026-11-19T10:00:00Z'), fu('f3', 'n', 'Call', '2026-11-17T10:00:00Z', { createdById: null, createdByName: null })];
  const requirements = [req('r1', 'a', 'In Discussion', 'u2', 'Pia'), req('r2', 'a', 'Deal'), req('r3', 'c', 'New Requirement', null, null)];
  const noActivity = new Set(['a', 'b', 'n']);

  it('D12: leads and open deals per lead owner; follow-ups, overdue risk and requirements per creator; risk for a started lead with no activity', () => {
    const { rows } = computeOwnerPerformance({ leads, deals, followups, requirements, leadsWithoutActivity: noActivity, now: NOW });
    expect(rows.get('u1')).toMatchObject({ ownerName: 'Omar', leads: 2, deals: 1, followups: 1, requirements: 0, risk: 1, duplicateAttempts: 0 }); // risk: lead a (no activity, not Created); lead b is Created
    expect(rows.get('u2')).toMatchObject({ ownerName: 'Pia', leads: 1, deals: 1, followups: 1, requirements: 2, risk: 1 }); // f1 (Pia's, overdue) on lead a; r1 is Pia's, r3 has no creator so it counts against the lead's owner (Pia)
    expect(rows.get('unassigned')).toMatchObject({ ownerName: 'Unassigned', leads: 1, followups: 1, risk: 2, requirements: 0 }); // f3 (no creator) overdue on the ownerless lead + that lead has no activity
  });
  it('rows sort by lead count descending in the order owners were first met', () => {
    const { rows } = computeOwnerPerformance({ leads, deals, followups, requirements, leadsWithoutActivity: noActivity, now: NOW });
    expect([...rows.values()].sort((a, b) => b.leads - a.leads).map((r) => r.ownerId)).toEqual(['u1', 'u2', 'unassigned']);
  });
  const attention = (over: any = {}) => computeNeedsAttention({ leads, followups, requirements, deals, leadsWithoutActivity: noActivity, leadsWithFollowups: new Set(['a', 'c', 'n']), actorId: 'u1', mode: 'team', now: NOW, ...over });
  it('D13 categories in the source order within each lead, leads in load order', () => {
    expect(attention().map((i) => i.id)).toEqual(['no-activity-a', 'overdue-f1', 'payment-d3', 'no-activity-n', 'overdue-f3']);
  });
  it('Level 1 with no callback and Level 4(A) with no requirements are warnings; a completed follow-up still counts as a callback', () => {
    const l1 = [lead('p', { leadStage: 'Level 1' }), lead('q', { leadStage: 'Level 1' }), lead('s', { leadStage: 'Level 4(A)' })];
    const out = computeNeedsAttention({ leads: l1, followups: [], requirements: [], deals: [], leadsWithoutActivity: new Set(), leadsWithFollowups: new Set(['q']), actorId: 'u1', mode: 'team', now: NOW });
    expect(out.map((i) => [i.id, i.type])).toEqual([['callback-p', 'warning'], ['requirement-s', 'warning']]);
  });
  it('personal mode shows only the actor\'s own leads\' alerts and the follow-ups the actor created', () => {
    expect(attention({ mode: 'personal' }).map((i) => i.id)).toEqual(['no-activity-a']);
  });
  it('at most 20, taken from the front', () => {
    const many = Array.from({ length: 30 }, (_v, i) => lead(`z${String(i).padStart(2, '0')}`, { leadStage: 'Level 2' }));
    const out = computeNeedsAttention({ leads: many, followups: [], requirements: [], deals: [], leadsWithoutActivity: new Set(many.map((l) => l.id)), leadsWithFollowups: new Set(), actorId: 'u1', mode: 'team', now: NOW });
    expect(out).toHaveLength(20);
    expect(out[0].id).toBe('no-activity-z00');
    expect(out[19].id).toBe('no-activity-z19');
  });
});

describe('WP-16 D12 duplicate attempts: rows are counted once each and never merged by time', () => {
  const at = (iso: string) => new Date(iso);
  const run = async (legacy: any[], current: any[]) => {
    const prisma: any = {
      lead: { findMany: async () => [] }, deal: { findMany: async () => [] }, requirement: { findMany: async () => [] }, followUp: { findMany: async () => [] },
      // Owner rows are the permitted ACTIVE CRM members; every person in these fixtures is one.
      user: { findMany: jest.fn(async ({ where }: any) => ['u1', 'u2'].filter((id) => !where.id?.in || where.id.in.includes(id)).map((id) => ({ id, name: `User ${id}`, salesCrmMember: { displayName: null } }))) },
      salesCrmLegacyAuditLog: { findMany: jest.fn(async () => legacy) }, activityLog: { findMany: jest.fn(async () => current) },
    };
    const access: any = { buildLeadWhereForUser: async () => ({}), buildAuditWhere: async () => ({}), resolveEffectiveScope: async () => ({ level: 'COMPANY', departmentIds: [], userIds: ['admin1'] }) }; // company-wide scope and audit scope
    const rows: any[] = await new DashboardService(prisma, access).ownerPerformance({ mode: 'team', dateRange: 'all' } as any, { id: 'admin1' });
    return { rows, prisma };
  };
  const row = (id: string, userId: string, iso: string) => ({ id, userId, createdAt: at(iso), user: { name: `User ${userId}` } });

  it('two legitimate attempts by the same person within two seconds are two attempts, in the current store and in the legacy store', async () => {
    const current = await run([], [row('c1', 'u1', '2026-11-17T09:00:00.000Z'), row('c2', 'u1', '2026-11-17T09:00:01.500Z')]);
    expect(current.rows.find((r) => r.ownerId === 'u1').duplicateAttempts).toBe(2);
    const legacy = await run([row('l1', 'u1', '2026-10-01T09:00:00.000Z'), row('l2', 'u1', '2026-10-01T09:00:00.400Z')], []);
    expect(legacy.rows.find((r) => r.ownerId === 'u1').duplicateAttempts).toBe(2);
  });
  it('a legacy row and a current row with equal or near-equal timestamps are separate events (no stable shared identity)', async () => {
    for (const offsetMs of [0, 1, 600, 1999, 2000, 2001]) {
      const { rows } = await run([row('l1', 'u1', '2026-11-17T09:00:00.000Z')], [row('c1', 'u1', new Date(at('2026-11-17T09:00:00.000Z').getTime() + offsetMs).toISOString())]);
      expect([offsetMs, rows.find((r) => r.ownerId === 'u1').duplicateAttempts]).toEqual([offsetMs, 2]);
    }
  });
  it('each valid legacy row and each valid current row counts once, per person; rows without a known person are skipped', async () => {
    const { rows } = await run([row('l1', 'u1', '2026-01-01T00:00:00Z'), row('l2', 'u2', '2026-01-01T00:00:00Z'), { id: 'l3', userId: null, createdAt: at('2026-01-01T00:00:00Z'), user: null }], [row('c1', 'u1', '2026-11-01T00:00:00Z'), { id: 'c2', userId: 'u3', createdAt: at('2026-11-01T00:00:00Z'), user: null }]);
    expect(Object.fromEntries(rows.map((r) => [r.ownerId, r.duplicateAttempts]))).toEqual({ u1: 2, u2: 1 });
  });
  it('the legacy query reads only the source duplicate-attempt action with status FAILURE, and the current query only the Apex action', async () => {
    const { prisma } = await run([], []);
    expect(prisma.salesCrmLegacyAuditLog.findMany.mock.calls[0][0].where).toMatchObject({ action: 'lead.create.duplicate_attempt', status: 'FAILURE' });
    expect(prisma.activityLog.findMany.mock.calls[0][0].where).toMatchObject({ action: 'crm.lead.creation_rejected_duplicate' });
  });
  it('the time-proximity heuristic is gone from the source', () => {
    const files = ['dashboard.constants.ts', 'dashboard.service.ts', 'dashboard-formulas.ts'].map((f) => require('fs').readFileSync(require('path').resolve(__dirname, '../../src/modules/business/sales-crm/dashboard', f), 'utf8'));
    expect(files.join('\n')).not.toMatch(/DEDUPE|Math\.abs\(time/);
  });
});

describe('WP-16 API: guard, query validation and read-only behaviour', () => {
  let app: INestApplication;
  let actions: string[] = ['crm.workspace.open'];
  let workspace = true;
  const writes: string[] = [];
  const reads: string[] = [];
  const recorder = (kind: string) => new Proxy({}, { get: (_t, method: string) => async (..._a: any[]) => { (/^(create|update|delete|upsert|createMany|updateMany|deleteMany)/.test(method) ? writes : reads).push(`${kind}.${method}`); return []; } });
  const prismaFake: any = new Proxy({}, { get: (_t, model: string) => (model === '$transaction' ? async () => { writes.push('$transaction'); } : recorder(model)) });
  const accessFake = { buildLeadWhereForUser: async () => ({ ownerId: 'caller' }), buildAuditWhere: async () => ({ userId: 'caller' }), resolveEffectiveScope: async () => ({ level: 'OWN', departmentIds: [], userIds: ['caller'] }) };
  const authz = { snapshot: jest.fn(async () => ({ hasWorkspaceAccess: workspace, status: workspace ? 'ACTIVE' : 'DENIED', functions: [], actions })) };

  beforeAll(async () => {
    class FakeJwt implements CanActivate { canActivate(c: ExecutionContext) { c.switchToHttp().getRequest().user = { id: 'caller', role: { name: 'EMPLOYEE' }, salesCrmEntitlement: { actions } }; return true; } }
    const { PrismaService } = await import('../../src/prisma/prisma.service');
    const { SalesAccessService } = await import('../../src/common/services/sales-access.service');
    const moduleRef = await Test.createTestingModule({
      controllers: [DashboardController],
      providers: [DashboardService, { provide: PrismaService, useValue: prismaFake }, { provide: SalesAccessService, useValue: accessFake }, { provide: SalesCrmAuthorizationService, useValue: authz }],
    }).overrideGuard(JwtAuthGuard).useClass(FakeJwt).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => { actions = ['crm.workspace.open']; workspace = true; writes.length = 0; reads.length = 0; });
  const http = () => request(app.getHttpServer());
  const PATHS = ['summary', 'action-board', 'owner-performance', 'needs-attention'];

  it('every route needs Sales CRM workspace access and exactly crm.workspace.open', () => {
    for (const method of ['summary', 'actionBoard', 'ownerPerformance', 'needsAttention']) {
      const entries = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, (DashboardController.prototype as any)[method]) ?? [];
      const klass = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, DashboardController) ?? [];
      expect([...klass, ...entries].flatMap((e: any) => e.actions ?? []).sort()).toEqual(['crm.workspace.open']);
      expect([...klass, ...entries].some((e: any) => e.workspace)).toBe(true);
    }
  });
  it.each(PATHS)('GET %s: a person without workspace access is 403 and nothing is read', async (path) => {
    workspace = false;
    await http().get(`/sales-crm/dashboard/${path}`).expect(403);
    expect(reads).toEqual([]);
  });
  it.each(PATHS)('GET %s: a person with workspace access but without crm.workspace.open is 403', async (path) => {
    actions = ['leads.view'];
    await http().get(`/sales-crm/dashboard/${path}`).expect(403);
    expect(reads).toEqual([]);
  });
  it.each(PATHS)('GET %s: unknown or invalid query fields are 400', async (path) => {
    for (const bad of ['mode=company', 'dateRange=year', 'ownerId=u2', 'role=ADMIN', 'departmentId=d1']) await http().get(`/sales-crm/dashboard/${path}?${bad}`).expect(400);
    expect(reads).toEqual([]);
  });
  it.each(PATHS)('GET %s: succeeds with every mode and range and only ever reads', async (path) => {
    for (const mode of ['personal', 'team']) for (const dateRange of ['today', 'week', 'month', 'all']) await http().get(`/sales-crm/dashboard/${path}?mode=${mode}&dateRange=${dateRange}`).expect(200);
    expect(writes).toEqual([]);
    expect(reads.length).toBeGreaterThan(0);
  });
  it('the summary on an empty database is all zeros, with money 0 (nothing was hidden) and the request echoed in meta', async () => {
    const res = await http().get('/sales-crm/dashboard/summary?mode=team&dateRange=week').expect(200);
    expect(res.body).toMatchObject({ totalLeads: 0, opportunityValue: 0, revenue: 0, moneyHidden: false, meta: { mode: 'team', dateRange: 'week', timezone: KOLKATA } });
    expect(res.body.meta.rangeStart).toEqual(expect.any(String));
  });
  it('the controller has no write route', () => {
    const methods = Object.getOwnPropertyNames(DashboardController.prototype).filter((m) => m !== 'constructor');
    for (const method of methods) expect(Reflect.getMetadata('method', (DashboardController.prototype as any)[method])).toBe(0); // RequestMethod.GET
  });
});
