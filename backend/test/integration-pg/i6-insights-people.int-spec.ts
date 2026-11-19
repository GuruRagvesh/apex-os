/**
 * Insights dashboard 06 (People) against real PostgreSQL.
 *
 * Every expected number below is worked out by hand from the rows seeded
 * here, not from the code under test. Names and ids are synthetic.
 *
 * "Now" is Thursday 2026-11-19 11:30 IST (06:00Z). This month: 1 to 19 Nov.
 * Year: April 2026 to March 2027. Next 30 days: 19 Nov to 19 Dec.
 *
 * Stand-ins: the switch = on, processing mode = SHADOW (people counts do not
 * depend on it). Everything else is real: Prisma, the scope helper,
 * OperationalHierarchyScopeService.
 *
 * People (department, employment spans, other facts):
 *   ADM    admin      A  2024-01-01 ->         confirmed
 *   HR     HR flag    A  2025-06-01 ->         confirmed
 *   RAVI   manager    A  2024-01-01 ->         confirmed
 *   QUINN  team lead  B  2025-01-01 ->         confirmed
 *   ASHA              A  2026-11-03 ->         on probation           joined this month
 *   BINA              B  2026-11-19 ->         on probation, Intern    joins today
 *   CHETAN            B  2026-12-01 ->         scheduled to join, no probation status
 *   DEV               A  2024-05-01 -> 2026-11-10  exit CLEARANCE_IN_PROGRESS: handover done,
 *                                              assets open, other 1 of 2, final pay not started
 *   ESHA              B  2025-02-01 ->         exit NOTICE_RUNNING, last day 5 Dec: handover open
 *   FARID             A  2025-03-01 ->         exit NOTICE_RUNNING, last day today, no items, no settlement
 *   GAURI             B  no period, joined 2023-07-01 (profile), kind not set, probation not recorded
 *   HARI              A  no period, no joining date                 <- left out: no dates
 *   INDU              A  2024-01-01 -> 2026-09-30  exit COMPLETED, final pay released
 *   JAI               B  2024-02-01 ->         deactivated (sign-in off), period still open  <- no end date: left out
 *   KAVYA             A  2023-01-01 -> 2026-06-30, rehired 2026-07-01 ->   one span (no join, no leave)
 *   LALIT             A  2022-01-01 -> 2026-05-15, rehired 2026-10-20 -> on probation
 *   MIRA              B  2025-01-01 -> 2026-10-31  exit CLEARED: all settled, final pay ready to release
 *   NIKHIL            A  2025-08-01 ->  profile last working day 2026-12-10, no exit case
 *   OM                A  2024-09-01 ->  Contract; scheduled move to B on 25 Nov
 *   PIA               A  2025-04-01 ->  " full-time " typed by hand; exit WITHDRAWN (last day was 25 Nov)
 *   UMA               A  2023-03-01 ->         archived (sign-in off), period still open     <- no end date: left out
 *   VED               A  2024-06-01 ->  sign-in off, period open, profile last working day 2026-08-20
 *                                              -> counted up to 20 Aug, left in Aug
 *   SYS    system account, period open   <- never counted
 *
 * Whole company (admin, HR), 19 Nov:
 *   works here = ADM HR RAVI QUINN ASHA BINA ESHA FARID GAURI KAVYA LALIT NIKHIL OM PIA = 14
 *     left out, no dates: HARI = 1; left out, sign-in off with no end date: JAI, UMA = 2
 *   joined this month = ASHA (3 Nov), BINA (19 Nov) = 2
 *   left this month   = DEV (10 Nov) = 1   (FARID's last day is today: still here)
 *   serving notice    = ESHA, FARID = 2   (PIA withdrew)
 *   on probation      = ASHA, BINA, LALIT = 3; not recorded: GAURI = 1
 *   exits not finished = DEV (clearance open), MIRA (final pay not released) = 2
 *   months (people at month end / joined / left):
 *     11 people span the whole year so far (ADM HR RAVI QUINN ESHA FARID GAURI KAVYA OM PIA NIKHIL);
 *     JAI and UMA are left out of every month end (no end date)
 *     Apr 11 + DEV INDU LALIT MIRA VED = 16 / 0 / 0
 *     May 16 - LALIT = 15 / 0 / 1;  Jun 15 / 0 / 0;  Jul 15 / 0 / 0 (KAVYA's rehire is not a join)
 *     Aug 15 - VED = 14 / 0 / 1
 *     Sep 14 (INDU's last day is 30 Sep, still counted on it) / 0 / 1
 *     Oct 14 - INDU + LALIT = 14 / 1 / 1 (MIRA, last day 31 Oct)
 *     Nov (19th) 14 - DEV - MIRA + ASHA + BINA = 14 / 2 / 1;  Dec to Mar: —
 *   departments: A = ADM HR RAVI ASHA FARID KAVYA LALIT NIKHIL OM PIA = 10; B = QUINN BINA ESHA GAURI = 4
 *   kinds: Contract 1 (OM), Full-time 11, Intern 1 (BINA), not set 1 (GAURI)
 *   coming (A to Z): BINA joining 19 Nov, CHETAN joining 1 Dec, ESHA leaving 5 Dec,
 *     FARID leaving 19 Nov, NIKHIL leaving 10 Dec, OM moving 25 Nov to B
 *   exits (A to Z): DEV, ESHA, FARID, MIRA
 *
 * Admin with top-bar department B (B's people plus the admin):
 *   works here = ADM BINA ESHA GAURI QUINN = 5 (JAI left out, sign-in off); joined 1 (BINA); left 0; serving notice 1 (ESHA);
 *   probation 1 (BINA); exits not finished 1 (MIRA); coming BINA, CHETAN, ESHA.
 * Earlier day 31 Oct (company): works here 14 (MIRA still here on her last day; ASHA, BINA not yet;
 *   JAI, UMA left out = 2);
 *   joined in Oct 1 (LALIT); left in Oct 0 (MIRA leaves after the 31st); right-now numbers "—".
 * Employee, team lead, manager: refused.
 */
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { PeopleInsightsService } from '../../src/modules/platform/insights/people/people-insights.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const DA = 'd-i6-a';
const DB = 'd-i6-b';

interface Seed {
  role: string;
  dept: string;
  name: string;
  isActive?: boolean;
  isHR?: boolean;
  system?: boolean;
  joiningDate?: string;
  lastWorkingDate?: string;
  employmentType?: string | null;
  employmentState?: string;
  /** [start, end|null, probation|null] */
  periods?: Array<[string, string | null, string | null]>;
}

const P: Record<string, Seed> = {
  ADM: { role: 'ADMIN', dept: DA, name: 'I6 Admin', periods: [['2024-01-01', null, 'CONFIRMED']] },
  HR: { role: 'EMPLOYEE', dept: DA, name: 'I6 Hr', isHR: true, periods: [['2025-06-01', null, 'CONFIRMED']] },
  RAVI: { role: 'MANAGER', dept: DA, name: 'Ravi I6', periods: [['2024-01-01', null, 'CONFIRMED']] },
  QUINN: { role: 'TEAM_LEAD', dept: DB, name: 'Quinn I6', periods: [['2025-01-01', null, 'CONFIRMED']] },
  ASHA: { role: 'EMPLOYEE', dept: DA, name: 'Asha I6', periods: [['2026-11-03', null, 'PROBATION']] },
  BINA: { role: 'INTERN', dept: DB, name: 'Bina I6', employmentType: 'Intern', periods: [['2026-11-19', null, 'PROBATION']] },
  CHETAN: { role: 'EMPLOYEE', dept: DB, name: 'Chetan I6', isActive: false, employmentState: 'SCHEDULED_TO_JOIN', periods: [['2026-12-01', null, null]] },
  DEV: { role: 'EMPLOYEE', dept: DA, name: 'Dev I6', isActive: false, lastWorkingDate: '2026-11-10', periods: [['2024-05-01', '2026-11-10', 'CONFIRMED']] },
  ESHA: { role: 'EMPLOYEE', dept: DB, name: 'Esha I6', periods: [['2025-02-01', null, 'CONFIRMED']] },
  FARID: { role: 'EMPLOYEE', dept: DA, name: 'Farid I6', periods: [['2025-03-01', null, 'CONFIRMED']] },
  GAURI: { role: 'EMPLOYEE', dept: DB, name: 'Gauri I6', joiningDate: '2023-07-01', employmentType: null },
  HARI: { role: 'EMPLOYEE', dept: DA, name: 'Hari I6' },
  INDU: { role: 'EMPLOYEE', dept: DA, name: 'Indu I6', isActive: false, lastWorkingDate: '2026-09-30', periods: [['2024-01-01', '2026-09-30', 'CONFIRMED']] },
  JAI: { role: 'EMPLOYEE', dept: DB, name: 'Jai I6', isActive: false, employmentState: 'DEACTIVATED', periods: [['2024-02-01', null, 'CONFIRMED']] },
  KAVYA: { role: 'EMPLOYEE', dept: DA, name: 'Kavya I6', periods: [['2023-01-01', '2026-06-30', 'CONFIRMED'], ['2026-07-01', null, 'CONFIRMED']] },
  LALIT: { role: 'EMPLOYEE', dept: DA, name: 'Lalit I6', periods: [['2022-01-01', '2026-05-15', 'CONFIRMED'], ['2026-10-20', null, 'PROBATION']] },
  MIRA: { role: 'EMPLOYEE', dept: DB, name: 'Mira I6', isActive: false, lastWorkingDate: '2026-10-31', periods: [['2025-01-01', '2026-10-31', 'CONFIRMED']] },
  NIKHIL: { role: 'EMPLOYEE', dept: DA, name: 'Nikhil I6', lastWorkingDate: '2026-12-10', periods: [['2025-08-01', null, 'CONFIRMED']] },
  OM: { role: 'EMPLOYEE', dept: DA, name: 'Om I6', employmentType: 'Contract', periods: [['2024-09-01', null, 'CONFIRMED']] },
  PIA: { role: 'EMPLOYEE', dept: DA, name: 'Pia I6', employmentType: ' full-time ', periods: [['2025-04-01', null, 'CONFIRMED']] },
  UMA: { role: 'EMPLOYEE', dept: DA, name: 'Uma I6', isActive: false, employmentState: 'DEACTIVATED', periods: [['2023-03-01', null, 'CONFIRMED']] },
  VED: { role: 'EMPLOYEE', dept: DA, name: 'Ved I6', isActive: false, employmentState: 'DEACTIVATED', lastWorkingDate: '2026-08-20', periods: [['2024-06-01', null, 'CONFIRMED']] },
  SYS: { role: 'EMPLOYEE', dept: DA, name: 'I6 System', system: true, periods: [['2024-01-01', null, null]] },
};
const id = (key: string) => `u-i6-${key.toLowerCase()}`;
const day = (date: string) => new Date(`${date}T00:00:00.000Z`);
const ist = (date: string, hhmm = '09:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const viewer = (key: string, extra: Record<string, unknown> = {}) => ({ id: id(key), role: { name: P[key].role }, departmentId: P[key].dept, isHR: P[key].isHR === true, ...extra });
const names = (rows: Array<{ name: string }>) => rows.map((r) => r.name);

describe('I6 insights people numbers (PostgreSQL)', () => {
  let prisma: PrismaService;
  let insights: PeopleInsightsService;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAvailabilityService(
      { get: async () => ({ people: true }) } as any,
      { mode: async () => ({ mode: 'SHADOW' }) } as any,
    );
    insights = new PeopleInsightsService(prisma, tva, scopes, availability);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        department_transfer_impacts, department_transfers, fnf_adjustment_requests, fnf_settlements,
        exit_clearance_items, exit_cases, employment_periods,
        hierarchy_assignments, organization_reporting_lines, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I6 Alpha' }, { id: DB, name: 'I6 Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i6-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const [key, s] of Object.entries(P)) {
      await prisma.user.create({
        data: {
          id: id(key),
          roleId: roleIds[s.role],
          name: s.name,
          departmentId: s.dept,
          email: `${id(key)}@integration.invalid`,
          password: 'x',
          isHR: s.isHR === true,
          isActive: s.isActive ?? true,
          isSystemAccount: s.system === true,
          joiningDate: s.joiningDate ? day(s.joiningDate) : null,
          lastWorkingDate: s.lastWorkingDate ? day(s.lastWorkingDate) : null,
          ...(s.employmentType !== undefined ? { employmentType: s.employmentType } : {}),
          ...(s.employmentState ? { employmentState: s.employmentState } : {}),
        } as any,
      });
      for (const [i, [start, end, probation]] of (s.periods ?? []).entries()) {
        await prisma.employmentPeriod.create({
          data: {
            id: `ep-i6-${key.toLowerCase()}-${i}`,
            userId: id(key),
            startDate: day(start),
            endDate: end ? day(end) : null,
            startReason: i === 0 ? 'NEW_HIRE' : 'REHIRE',
            endReason: end ? (key === 'KAVYA' ? 'OTHER' : 'RESIGNATION') : null,
            probationStatus: probation,
          } as any,
        });
      }
    }

    const admin = id('ADM');
    const exitCase = (key: string, state: string, lwd: string, periodIndex: number, extra: Record<string, unknown> = {}) => ({
      id: `ex-i6-${key.toLowerCase()}`,
      userId: id(key),
      employmentPeriodId: `ep-i6-${key.toLowerCase()}-${periodIndex}`,
      state,
      resignedOn: day('2026-09-01'),
      noticeDays: 30,
      noticeSource: 'POLICY_CONFIRMED',
      lastWorkingDay: day(lwd),
      ...extra,
    });
    const separated = { separatedAt: ist('2026-11-11', '00:01'), separatedById: admin };
    await prisma.exitCase.createMany({
      data: [
        exitCase('DEV', 'CLEARANCE_IN_PROGRESS', '2026-11-10', 0, separated),
        exitCase('ESHA', 'NOTICE_RUNNING', '2026-12-05', 0),
        exitCase('FARID', 'NOTICE_RUNNING', '2026-11-19', 0),
        exitCase('INDU', 'COMPLETED', '2026-09-30', 0, separated),
        exitCase('MIRA', 'CLEARED', '2026-10-31', 0, separated),
        exitCase('PIA', 'WITHDRAWN', '2026-11-25', 0, { withdrawnAt: ist('2026-10-10'), withdrawnById: id('PIA') }),
      ] as any,
    });
    const done = { status: 'DONE', completedAt: ist('2026-11-12'), completedById: admin };
    const item = (caseKey: string, category: string, data: Record<string, unknown>) => ({ id: `ci-i6-${caseKey.toLowerCase()}-${category.toLowerCase()}`, exitCaseId: `ex-i6-${caseKey.toLowerCase()}`, category, ...data });
    await prisma.exitClearanceItem.createMany({
      data: [
        item('DEV', 'HANDOVER', done),
        item('DEV', 'KNOWLEDGE_TRANSFER', done),
        item('DEV', 'ASSETS', { status: 'PENDING' }),
        item('DEV', 'DOCUMENTS', done),
        item('DEV', 'FINANCIAL', { status: 'IN_PROGRESS' }),
        item('ESHA', 'HANDOVER', { status: 'IN_PROGRESS' }),
        item('ESHA', 'ASSETS', { status: 'PENDING' }),
        item('MIRA', 'HANDOVER', done),
        item('MIRA', 'ASSETS', { status: 'WAIVED', waivedAt: ist('2026-11-02'), waivedById: admin, waiverReason: 'Synthetic waiver' }),
        item('MIRA', 'DOCUMENTS', { status: 'NOT_APPLICABLE', completedAt: ist('2026-11-02'), completedById: admin, notApplicableReason: 'Synthetic reason' }),
        item('INDU', 'HANDOVER', done),
        item('PIA', 'HANDOVER', { status: 'CANCELLED', cancelledAt: ist('2026-10-10') }),
      ] as any,
    });
    const fnf = (caseKey: string, state: string, extra: Record<string, unknown> = {}) => ({ id: `fnf-i6-${caseKey.toLowerCase()}`, exitCaseId: `ex-i6-${caseKey.toLowerCase()}`, state, deadlineOn: day('2026-12-31'), ...extra });
    await prisma.fnfSettlement.createMany({
      data: [
        fnf('DEV', 'NOT_STARTED'),
        fnf('ESHA', 'NOT_STARTED'),
        fnf('MIRA', 'READY_FOR_RELEASE', { readyAt: ist('2026-11-03') }),
        fnf('INDU', 'RELEASED', { readyAt: ist('2026-10-05'), releasedAt: ist('2026-10-06'), releasedById: admin, releaseReference: 'PAY-I6-0001' }),
      ] as any,
    });
    await prisma.departmentTransfer.createMany({
      data: [
        { id: 'dt-i6-om', userId: id('OM'), fromDepartmentId: DA, toDepartmentId: DB, fromRoleId: roleIds.EMPLOYEE, toRoleId: roleIds.EMPLOYEE, effectiveAt: ist('2026-11-25', '00:00'), effectiveOn: day('2026-11-25'), actorId: admin, status: 'SCHEDULED' },
        // Already done: not a planned move.
        { id: 'dt-i6-kavya', userId: id('KAVYA'), fromDepartmentId: DB, toDepartmentId: DA, fromRoleId: roleIds.EMPLOYEE, toRoleId: roleIds.EMPLOYEE, effectiveAt: ist('2026-11-20', '00:00'), effectiveOn: day('2026-11-20'), actorId: admin, status: 'CANCELLED', cancelledAt: ist('2026-11-18'), cancelledById: admin, cancelReason: 'Synthetic' },
      ] as any,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('company view (admin and HR): the six numbers and the notes under them', async () => {
    for (const key of ['ADM', 'HR']) {
      const { data, audience } = await insights.overview(viewer(key));
      expect(audience.kind).toBe('COMPANY');
      expect(data!.numbers).toEqual({ worksHere: 14, joinedThisMonth: 2, leftThisMonth: 1, servingNotice: 2, onProbation: 3, exitsNotFinished: 2 });
      expect(data!.leftOutNoDates).toBe(1);
      expect(data!.leftOutSignInOff).toBe(2);
      expect(data!.probationNotRecorded).toBe(1);
    }
  });

  it('company view: people, joined and left per month of the year', async () => {
    const { data } = await insights.overview(viewer('ADM'));
    const row = (people: number, joined: number, left: number) => ({ people, joined, left });
    expect(data!.months.map((m) => (m.people === null ? null : row(m.people, m.joined!, m.left!)))).toEqual([
      row(16, 0, 0), row(15, 0, 1), row(15, 0, 0), row(15, 0, 0), row(14, 0, 1), row(14, 0, 1),
      row(14, 1, 1), row(14, 2, 1), null, null, null, null,
    ]);
    expect(data!.months[7].countedOn).toBe('2026-11-19');
    expect(data!.months[5].countedOn).toBe('2026-09-30');
  });

  it('company view: departments, kinds of staff, coming 30 days, open exits', async () => {
    const { data } = await insights.overview(viewer('ADM'));
    expect(data!.departments).toEqual([
      { id: DA, name: 'I6 Alpha', people: 10 },
      { id: DB, name: 'I6 Beta', people: 4 },
    ]);
    expect(data!.staffKinds).toEqual([
      { kind: 'Contract', people: 1 },
      { kind: 'Full-time', people: 11 },
      { kind: 'Intern', people: 1 },
      { kind: null, people: 1 },
    ]);
    expect(data!.coming!.rows.map((r) => [r.name, r.kind, r.date, r.toDepartment?.name ?? null])).toEqual([
      ['Bina I6', 'JOINING', '2026-11-19', null],
      ['Chetan I6', 'JOINING', '2026-12-01', null],
      ['Esha I6', 'LEAVING', '2026-12-05', null],
      ['Farid I6', 'LEAVING', '2026-11-19', null],
      ['Nikhil I6', 'LEAVING', '2026-12-10', null],
      ['Om I6', 'MOVING', '2026-11-25', 'I6 Beta'],
    ]);
    expect(data!.exits!.map((e) => [e.name, e.lastWorkingDay, e.servingNotice, e.handover, e.assetsReturned, e.otherChecks, e.finalPay])).toEqual([
      ['Dev I6', '2026-11-10', false, 'DONE', 'OPEN', { done: 1, of: 2 }, 'NOT_STARTED'],
      ['Esha I6', '2026-12-05', true, 'OPEN', 'OPEN', { done: 0, of: 0 }, 'NOT_STARTED'],
      ['Farid I6', '2026-11-19', true, 'NONE', 'NONE', { done: 0, of: 0 }, 'NONE'],
      ['Mira I6', '2026-10-31', false, 'DONE', 'DONE', { done: 1, of: 1 }, 'READY'],
    ]);
    expect(data!.probationEnding).toBeNull();
    // Nothing personal leaves the server: no email, phone or pay fields anywhere.
    expect(JSON.stringify(data)).not.toMatch(/integration\.invalid|phone|salary|ctc|amount/i);
  });

  it('admin with top-bar department B: B\'s people plus the admin', async () => {
    const { data, audience } = await insights.overview(viewer('ADM', { viewDepartmentId: DB }));
    expect(audience.departmentId).toBe(DB);
    expect(data!.numbers).toEqual({ worksHere: 5, joinedThisMonth: 1, leftThisMonth: 0, servingNotice: 1, onProbation: 1, exitsNotFinished: 1 });
    expect(names(data!.coming!.rows)).toEqual(['Bina I6', 'Chetan I6', 'Esha I6']);
    expect(names(data!.exits!)).toEqual(['Esha I6', 'Mira I6']);
    expect(data!.leftOutNoDates).toBe(0);
    expect(data!.leftOutSignInOff).toBe(1);
  });

  it('an earlier day (31 Oct): counts for that day, right-now numbers are "—"', async () => {
    const { data } = await insights.overview(viewer('HR'), '2026-10-31');
    expect(data!.isToday).toBe(false);
    expect(data!.leftOutSignInOff).toBe(2);
    expect(data!.numbers).toEqual({ worksHere: 14, joinedThisMonth: 1, leftThisMonth: 0, servingNotice: null, onProbation: null, exitsNotFinished: null });
    expect(data!.months[6]).toEqual({ month: '2026-10', countedOn: '2026-10-31', people: 14, joined: 1, left: 0 });
    expect(data!.months[7].people).toBeNull();
    expect(data!.exits).toBeNull();
  });

  it('employee, team lead and manager are refused', async () => {
    for (const key of ['ASHA', 'QUINN', 'RAVI']) {
      await expect(insights.overview(viewer(key))).rejects.toBeInstanceOf(ForbiddenException);
    }
  });
});
