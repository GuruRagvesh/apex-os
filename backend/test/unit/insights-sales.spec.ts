import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { SalesInsightsService } from '../../src/modules/platform/insights/sales/sales-insights.service';
import { SalesInsightsController } from '../../src/modules/platform/insights/sales/sales-insights.controller';
import { mayRead } from '../../src/modules/platform/insights/insights-dashboards';
import {
  DEPARTMENT_NOTE,
  LEAD_STEPS,
  LEFT_OUT_DATES_NOTE,
  NOT_AVAILABLE,
  OTHER_STEP_NOTE,
  SALES_NUMBERS,
  followupDay,
  followupTime,
  leadStep,
  sourceLabel,
} from '../../src/modules/platform/insights/sales/sales.definitions';

const NOW = new Date('2026-11-19T06:00:00.000Z'); // Thu 19 Nov 2026 11:30 IST

describe('sales rules', () => {
  it('a stored stage maps to its step by exact text; anything else is Other', () => {
    expect(leadStep('Created')).toBe('Created');
    expect(leadStep(' Level 0(A) ')).toBe('Level 0(A)');
    expect(leadStep('level 1')).toBe('Other');
    // The second list in the settings store is not the step list.
    expect(leadStep('Qualification')).toBe('Other');
    expect(leadStep('')).toBe('Other');
    expect(leadStep(null)).toBe('Other');
    expect(LEAD_STEPS).toHaveLength(15);
  });

  it('a follow-up date counts only when written yyyy-MM-dd and real; no other format is guessed', () => {
    expect(followupDay('2026-11-19')).toBe('2026-11-19');
    expect(followupDay(' 2026-11-19 ')).toBe('2026-11-19');
    expect(followupDay('19/11/2026')).toBeNull();
    expect(followupDay('2026-11-19T10:00:00Z')).toBeNull();
    expect(followupDay('2026-02-30')).toBeNull();
    expect(followupDay('Nov 19 2026')).toBeNull();
    expect(followupDay('')).toBeNull();
    expect(followupTime('09:30')).toBe('09:30');
    expect(followupTime('9:30')).toBeNull();
    expect(followupTime('25:00')).toBeNull();
    expect(followupTime(null)).toBeNull();
    expect(sourceLabel('  LinkedIn ')).toBe('LinkedIn');
    expect(sourceLabel('   ')).toBeNull();
  });

  it('six numbers; no banned words or percent signs in any text sent to the page', () => {
    expect(SALES_NUMBERS).toHaveLength(6);
    const text = JSON.stringify([SALES_NUMBERS, NOT_AVAILABLE, DEPARTMENT_NOTE, LEFT_OUT_DATES_NOTE, OTHER_STEP_NOTE]);
    expect(text).not.toMatch(/%|\bLWP\b|\bFY\b|\bKPI\b|\bSLA\b|regulari[sz]ation|evaluation|finali[sz]ed|NEEDS_REVIEW|\bteam\b|salary|\btop\b|worst|rank/i);
  });
});

// ── Service, with an in-memory Prisma ──────────────────────────────────────

function build(opts: { enabled?: boolean; leads?: any[]; followups?: any[] } = {}) {
  const settings = { get: jest.fn().mockResolvedValue({ sales: opts.enabled ?? false }) };
  const processing = { mode: jest.fn().mockResolvedValue({ mode: 'SHADOW' }) };
  const availability = new InsightsAvailabilityService(settings as any, processing as any);
  const hierarchy = { visibleUserIds: jest.fn().mockResolvedValue({ userIds: ['e-1'] }) };
  const scopes = new InsightsScopeService(hierarchy as any);
  const tva = new TVAService({ get: () => undefined } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => NOW);
  const prisma = {
    lead: { findMany: jest.fn(async () => opts.leads ?? []) },
    followUp: { findMany: jest.fn(async () => opts.followups ?? []) },
    deal: { findMany: jest.fn(), count: jest.fn(), aggregate: jest.fn() },
  };
  const service = new SalesInsightsService(prisma as any, tva, scopes, availability);
  const controller = new SalesInsightsController(service, availability);
  return { controller, prisma };
}

const admin = { id: 'a-1', role: { name: 'ADMIN' }, isHR: false };
const superAdmin = { id: 'a-0', role: { name: 'SUPER_ADMIN' }, isHR: false };
const deptAdmin = { id: 'a-2', role: { name: 'ADMIN' }, isHR: false, viewDepartmentId: 'd-1' };
const hr = { id: 'h-1', role: { name: 'EMPLOYEE' }, isHR: true };
const hrManager = { id: 'h-2', role: { name: 'MANAGER' }, isHR: true };
const employee = { id: 'e-1', role: { name: 'EMPLOYEE' }, isHR: false };
const lead = { id: 'tl-1', role: { name: 'TEAM_LEAD' }, isHR: false };
const manager = { id: 'm-1', role: { name: 'MANAGER' }, isHR: false };

const owner = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  isActive: true,
  lastWorkingDate: null,
  department: { id: 'd-1', name: 'Sales' },
  ...extra,
});
const ist = (date: string, hhmm = '10:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const L = (id: string, stage: string, createdAt: Date, o: any, source: string | null = null) => ({ id, leadStage: stage, leadSource: source, createdAt, owner: o });
const F = (id: string, date: string, time: string | null, company: string, o: any, type = 'Call') => ({
  id,
  type,
  followupDate: date,
  followupTime: time,
  lead: { id: `l-${id}`, company, owner: { id: o.id, name: o.name } },
});

describe('sales overview: switch, roles and scope', () => {
  it('answers 404 while the sales switch is off, for every role', async () => {
    const { controller, prisma } = build();
    for (const user of [admin, hr, lead, manager, employee]) {
      await expect(controller.overview(user)).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(prisma.lead.findMany).not.toHaveBeenCalled();
  });

  it('employees, team leads, managers and HR get 403 when it is on; nothing is read', async () => {
    const { controller, prisma } = build({ enabled: true });
    for (const user of [employee, lead, manager, hr, hrManager]) {
      await expect(controller.overview(user)).rejects.toBeInstanceOf(ForbiddenException);
    }
    // The service refuses HR on its own too.
    const { prisma: p2 } = build({ enabled: true });
    const service = new SalesInsightsService(p2 as any, new TVAService({ get: () => undefined } as any), new InsightsScopeService({} as any), {} as any);
    await expect(service.overview(hr)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.lead.findMany).not.toHaveBeenCalled();
    expect(prisma.followUp.findMany).not.toHaveBeenCalled();
  });

  it('the availability flag is true for admins only, so HR never gets the sidebar entry', () => {
    expect([admin, superAdmin, deptAdmin].map((u) => mayRead(u, 'sales'))).toEqual([true, true, true]);
    expect([hr, hrManager, employee, lead, manager].map((u) => mayRead(u, 'sales'))).toEqual([false, false, false, false, false]);
  });

  it('admin and super admin: the whole company, no filter on leads; deals are never read', async () => {
    for (const user of [admin, superAdmin]) {
      const { controller, prisma } = build({ enabled: true });
      const result = await controller.overview(user);
      expect(result.audience).toEqual({ kind: 'COMPANY', departmentId: null, currentReportsOnly: false });
      expect(result.data!.departmentView).toBe(false);
      expect((prisma.lead.findMany.mock.calls[0] as any[])[0].where).toEqual({});
      expect((prisma.followUp.findMany.mock.calls[0] as any[])[0].where).toEqual({ status: 'Pending', lead: {} });
      expect(prisma.deal.findMany).not.toHaveBeenCalled();
      expect(prisma.deal.count).not.toHaveBeenCalled();
      expect(prisma.deal.aggregate).not.toHaveBeenCalled();
    }
  });

  it('admin with a top-bar department: leads whose owner is one of that department\'s people', async () => {
    const { controller, prisma } = build({ enabled: true });
    const result = await controller.overview(deptAdmin);
    expect(result.audience.departmentId).toBe('d-1');
    const ownerWhere = { isSystemAccount: false, OR: [{ departmentId: 'd-1' }, { managedDepts: { some: { departmentId: 'd-1' } } }, { id: 'a-2' }] };
    expect((prisma.lead.findMany.mock.calls[0] as any[])[0].where).toEqual({ owner: ownerWhere });
    expect((prisma.followUp.findMany.mock.calls[0] as any[])[0].where).toEqual({ status: 'Pending', lead: { owner: ownerWhere } });
    expect(result.data!.departmentView).toBe(true);
    expect(result.data!.notes.department).toBe(DEPARTMENT_NOTE);
  });

  it('nothing stored: counts are 0, deal numbers "—" with a reason', async () => {
    const { controller } = build({ enabled: true });
    const { data } = await controller.overview(admin);
    expect(data!.numbers).toEqual({ newLeadsThisMonth: 0, followupsDueToday: 0, followupsMissed: null, dealsOpen: null, dealsWonThisMonth: null, wonValueThisMonth: null });
    expect(data!.notAvailable).toEqual(NOT_AVAILABLE);
    expect(data!.deals).toBeNull();
    expect(data!.steps).toHaveLength(15);
    expect(data!.weeks).toHaveLength(8);
    expect(data!.weeks[7]).toEqual({ from: '2026-11-16', to: '2026-11-22', leads: 0, isCurrent: true });
    expect(data!.weeks[0].from).toBe('2026-09-28');
  });
});

describe('sales overview: counting', () => {
  const zara = owner('u-1', 'Zara Khan');
  const arjun = owner('u-2', 'arjun Mehta', { isActive: false, department: null });

  it('counts leads by company month, step, source, week and owner', async () => {
    const { controller } = build({
      enabled: true,
      leads: [
        // 1 Nov 00:30 IST is 31 Oct UTC: still this month.
        L('l1', 'Created', ist('2026-11-01', '00:30'), zara, 'LinkedIn'),
        // 31 Oct 23:30 IST: last month.
        L('l2', 'Level 1', ist('2026-10-31', '23:30'), zara, 'LinkedIn'),
        L('l3', 'Qualification', ist('2026-11-18'), arjun, null),
        L('l4', 'weird', ist('2026-11-19'), zara, ' Website '),
        L('l5', 'Level 1', ist('2026-08-01'), arjun, 'Website'),
      ],
    });
    const { data } = await controller.overview(admin);
    expect(data!.numbers.newLeadsThisMonth).toBe(3);
    expect(data!.totalLeads).toBe(5);
    expect(data!.steps.find((s) => s.step === 'Created')!.leads).toBe(1);
    expect(data!.steps.find((s) => s.step === 'Level 1')!.leads).toBe(2);
    expect(data!.steps[data!.steps.length - 1]).toEqual({ step: 'Other', leads: 2 });
    expect(data!.otherStageTexts).toBe(2);
    expect(data!.sources).toEqual([
      { source: 'LinkedIn', leads: 1 },
      { source: 'Website', leads: 1 },
      { source: null, leads: 1 },
    ]);
    // Week of 16 Nov: l3, l4. Week of 26 Oct: l1 (1 Nov) and l2 (31 Oct). l5 is older than 8 weeks.
    expect(data!.weeks.map((w) => w.leads)).toEqual([0, 0, 0, 0, 2, 0, 0, 2]);
    expect(data!.owners.map((o) => [o.name, o.leads, o.hasLeft])).toEqual([
      ['arjun Mehta', 2, true],
      ['Zara Khan', 3, false],
    ]);
  });

  it('today\'s calls: only plain dates equal to today; bad dates left out and counted', async () => {
    const { controller } = build({
      enabled: true,
      followups: [
        F('f1', '2026-11-19', '15:00', 'Beta Ltd', zara),
        F('f2', '2026-11-19', null, 'Alpha Ltd', zara),
        F('f3', '2026-11-19', '09:30', 'Gamma Ltd', arjun),
        F('f4', '2026-11-18', '09:00', 'Old Ltd', zara),
        F('f5', '19/11/2026', '09:00', 'Odd Ltd', zara),
        F('f6', '2026-11-19T00:00:00.000Z', null, 'Iso Ltd', zara),
        F('f7', '2026-11-20', '09:00', 'Later Ltd', zara),
      ],
    });
    const { data } = await controller.overview(admin);
    expect(data!.numbers.followupsDueToday).toBe(3);
    expect(data!.callsToday.map((c) => [c.company, c.time])).toEqual([
      ['Gamma Ltd', '09:30'],
      ['Beta Ltd', '15:00'],
      ['Alpha Ltd', null],
    ]);
    expect(data!.leftOutFollowups).toBe(2);
    expect(data!.numbers.followupsMissed).toBeNull();
  });
});
