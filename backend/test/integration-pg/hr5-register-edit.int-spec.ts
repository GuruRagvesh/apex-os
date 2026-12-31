/**
 * Edit and Delete in the Monthly and Daily registers, on real PostgreSQL: one
 * change of a day moves the register's numbers, the person's leave and the
 * stored day together, undo puts all of them back, and the guards hold.
 * Synthetic people only. August 2026: Mon 3 to Fri 7 are working days, Sun 9 is off.
 */
import { Prisma } from '@prisma/client';
import { buildHarness, givenApprovedLeave, givenAttendance, Harness, Seed, seedCompany } from './harness';
import { TVAService } from '../../src/common/services/tva.service';
import { EventLoggerService } from '../../src/common/services/event-logger.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { BusinessCalendarService } from '../../src/modules/platform/attendance/calendar/business-calendar.service';
import { FeatureFlagsService } from '../../src/modules/platform/feature-flags/feature-flags.service';
import { AttendanceRulesService } from '../../src/modules/platform/attendance/rules/attendance-rules.service';
import { LeaveLedgerService } from '../../src/modules/platform/attendance/rules/leave-ledger.service';
import { DEFAULT_RULES } from '../../src/modules/platform/attendance/rules/attendance-rules';
import { MonthlyAttendanceReportService } from '../../src/modules/platform/attendance/console/export/monthly-attendance-report.service';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import { HrAccessService } from '../../src/modules/platform/hr-analytics/hr-access.service';
import { HrAttendanceService } from '../../src/modules/platform/hr-analytics/attendance/hr-attendance.service';
import { RegisterEditService } from '../../src/modules/platform/hr-analytics/register-edit/register-edit.service';

const MONTH = '2026-08';
const [MON, TUE, WED, THU, FRI, SUN] = ['2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07', '2026-08-09'];
const reason = 'Checked with the person';
const at = (d: string) => new Date(`${d}T00:00:00.000Z`);
/** Company time as an instant. */
const ist = (d: string, t: string) => new Date(`${d}T${t}:00+05:30`);

describe('Edit and Delete in the registers (PostgreSQL)', () => {
  let h: Harness;
  let seed: Seed;
  let A: string;
  let edit: RegisterEditService;
  let hr: HrAttendanceService;
  let ledger: LeaveLedgerService;
  let rules: AttendanceRulesService;

  beforeAll(async () => {
    h = await buildHarness();
    const get = (t: any) => h.moduleRef.get(t, { strict: false });
    const tva = get(TVAService);
    rules = get(AttendanceRulesService);
    ledger = get(LeaveLedgerService);
    const hierarchy = new OperationalHierarchyScopeService(h.prisma);
    const scopes = new HrScopeService(hierarchy);
    const access = new HrAccessService(new FeatureFlagsService(h.prisma), scopes, h.prisma);
    const reports = new MonthlyAttendanceReportService(h.prisma, tva, { leaveBalances: async () => ({ byUser: new Map() }) } as any, new BusinessCalendarService(h.prisma, tva), get(EventLoggerService), get(AccessPolicyService));
    hr = new HrAttendanceService(h.prisma, tva, access, scopes, hierarchy, reports);
    edit = new RegisterEditService(h.prisma, tva, access, scopes, reports, h.evaluator, rules);
  });
  afterAll(async () => {
    await h?.prisma.attendanceRuleVersion.deleteMany();
    await h?.close();
  });

  beforeEach(async () => {
    seed = await seedCompany(h.prisma);
    A = seed.employees.A.id;
    await h.prisma.appSetting.deleteMany({ where: { key: 'feature_flags' } });
    await h.prisma.appSetting.create({ data: { key: 'feature_flags', value: { 'analytics.hrManagement': true, 'analytics.hrManagement.attendance': true } } as any });
    await h.prisma.attendanceRuleVersion.deleteMany();
    await h.prisma.leaveLedgerEntry.deleteMany();
    await h.prisma.employeeLeaveBalance.deleteMany();
    (rules as any).cached = null;
    await rules.save(seed.actors.admin, { rules: DEFAULT_RULES, effectiveFrom: '2026-04-01', reason: 'The confirmed rulebook' });
    // Mon full day, Tue late and short (10:50 to 18:00), Wed absent, Thu no record, Fri on approved leave.
    await givenAttendance(h.prisma, A, MON, { punchInAt: ist(MON, '09:20'), punchOutAt: ist(MON, '18:40') });
    await givenAttendance(h.prisma, A, TUE, { punchInAt: ist(TUE, '10:50'), punchOutAt: ist(TUE, '18:00') });
    await h.prisma.dailyAttendance.deleteMany();
    await givenApprovedLeave(h.prisma, A, FRI, FRI, 'CASUAL');
    for (const d of [MON, TUE, WED, FRI]) await h.evaluator.evaluateAndPersist(A, d);
  });

  const row = async () => (await hr.monthly(seed.actors.admin, { month: MONTH } as any)).rows.find((r) => r.personId === A)!;
  const day = (date: string) => h.prisma.dailyAttendance.findUnique({ where: { userId_date: { userId: A, date: at(date) } } }) as Promise<any>;
  const leave = async () => ((await ledger.statement(seed.actors.admin, A, 2026)) as any).totals;
  const change = (dates: string[], to: string, extra = {}) => edit.change(seed.actors.hr, A, { dates, to, reason, ...extra });
  const countOf = async (key: string) => (await edit.month(seed.actors.hr, A, MONTH)).days.filter((d) => d.counts.includes(key as any)).length;

  it('the pop-up lists exactly the days behind every number of the register', async () => {
    const r: any = await row();
    for (const key of ['workingDays', 'present', 'halfDays', 'paidLeave', 'unpaidLeave', 'noShow', 'holidays', 'weeklyOffs', 'lateDays', 'shortDays', 'unresolved']) {
      expect([key, await countOf(key)]).toEqual([key, r[key]]);
    }
  });

  it('paid leave marked unpaid and back: register, day and leave move together', async () => {
    const before = await leave();
    expect(await row()).toMatchObject({ paidLeave: 1, unpaidLeave: 0 });
    await change([FRI], 'UNPAID');
    expect(await row()).toMatchObject({ paidLeave: 0, unpaidLeave: 1, noShow: 1 });
    expect(await day(FRI)).toMatchObject({ status: 'LWP', leaveDeducted: 0, lwpDeducted: 1 });
    expect(Number((await leave()).left)).toBe(Number(before.left) + 1);
    await change([FRI], 'LEAVE');
    expect(await row()).toMatchObject({ paidLeave: 1, unpaidLeave: 0 });
    expect(await leave()).toEqual(before);
  });

  it('a no-show becomes present or leave, several days at once', async () => {
    await change([WED, THU], 'LEAVE');
    expect(await row()).toMatchObject({ paidLeave: 3, noShow: 0 });
    await change([WED], 'PRESENT');
    expect(await row()).toMatchObject({ paidLeave: 2, noShow: 0 });
    expect(await day(WED)).toMatchObject({ status: 'PRESENT', leaveDeducted: 0, lwpDeducted: 0, cutUnits: 0 });
  });

  it('every "Mark as" moves the day from its column to the new one, and back', async () => {
    const TO: Array<[string, string, number, number]> = [
      ['PRESENT', 'present', 0, 0], ['HALF_DAY', 'halfDays', 0.5, 0], ['LEAVE', 'paidLeave', 1, 0], ['UNPAID', 'unpaidLeave', 0, 1],
      ['HOLIDAY', 'holidays', 0, 0], ['WEEKLY_OFF', 'weeklyOffs', 0, 0], ['CLEAR', 'unresolved', 0, 0], ['ABSENT', 'noShow', 1, 0],
    ];
    const [start, used, unpaid] = [(await row()) as any, Number((await leave()).used), Number((await leave()).unpaid)];
    for (const [to, column, fromLeave, fromSalary] of TO) {
      await change([WED], to);
      const now = (await row()) as any;
      if (to !== 'ABSENT') expect([to, now.noShow]).toEqual([to, start.noShow - 1]);
      expect([to, now[column]]).toEqual([to, to === 'ABSENT' ? start.noShow : start[column] + 1]);
      expect([to, await day(WED)]).toEqual([to, expect.objectContaining({ leaveDeducted: fromLeave, lwpDeducted: fromSalary })]);
      // The absence it started as cost a day of leave.
      const totals = await leave();
      expect([to, Number(totals.used), Number(totals.unpaid)]).toEqual([to, used - 1 + fromLeave, unpaid + fromSalary]);
    }
  });

  it('times are priced by the rules; excused does not count as late or short', async () => {
    expect(await day(TUE)).toMatchObject({ lateMinutes: 20 });
    await change([TUE], 'EXCUSED');
    expect(await day(TUE)).toMatchObject({ status: 'LATE_EXEMPTED', lateMinutes: 0, cutUnits: 0 });
    expect(await row()).toMatchObject({ lateDays: 0, shortDays: 0 });
    await change([WED], 'PRESENT', { in: '10:45', out: '19:50' });
    expect(await day(WED)).toMatchObject({ status: 'PRESENT', lateMinutes: 15, cutUnits: 1800 });
    expect((await row()).lateDays).toBe(1);
    // Marked half day, then present, without new times: the times stay and HR's word stands.
    await change([WED], 'HALF_DAY');
    expect(await day(WED)).toMatchObject({ status: 'HALF_DAY', cutUnits: 1800, punchInAt: ist(WED, '10:45') });
    await change([WED], 'PRESENT');
    expect(await day(WED)).toMatchObject({ status: 'PRESENT', cutUnits: 0, punchOutAt: ist(WED, '19:50') });
  });

  it('Delete clears the days: nothing counted, nothing cut, punches kept; undo puts every one back', async () => {
    const [before, left, stored] = [await row(), await leave(), await day(TUE)];
    await change([MON, TUE, WED, THU, FRI], 'CLEAR');
    expect(await row()).toMatchObject({ present: 0, halfDays: 0, paidLeave: 0, noShow: 0, lateDays: 0, shortDays: 0 });
    expect(await day(MON)).toMatchObject({ status: 'MISSING_PUNCH', punchInAt: null, lwpDeducted: 0 });
    expect(await h.prisma.attendancePunchEvidence.count({ where: { userId: A } })).toBe(4);
    expect((await edit.month(seed.actors.hr, A, MONTH)).days.find((d) => d.date === MON)!.edited).toMatchObject({ by: 'HR Checker', reason });

    await edit.undo(seed.actors.hr, A, { dates: [MON, TUE, WED, THU, FRI] });
    expect(await row()).toEqual(before);
    expect(await leave()).toEqual(left);
    expect(await day(THU)).toBeNull();
    expect((await day(TUE)).status).toBe(stored.status);
    await expect(edit.undo(seed.actors.hr, A, { dates: [MON] })).rejects.toThrow(/cannot be undone/);
    // Both changes are in the history.
    expect(await h.prisma.operationalEvent.count({ where: { action: 'ATTENDANCE_OFFICIAL_REVISED' } })).toBe(10);
  });

  it('undo puts a day from before the rules back exactly: final, straight from salary, with its leave', async () => {
    const old = { status: 'ABSENT' as const, evaluationState: 'FINALIZED' as const, cutUnits: null, cutLeaveEligible: null, cutDetail: Prisma.DbNull, ruleVersionId: null, decidedBy: null, leaveDeducted: 0, lwpDeducted: 1 };
    await h.prisma.dailyAttendance.update({ where: { userId_date: { userId: A, date: at(WED) } }, data: old });
    await ledger.sync(A, 2026);
    const plain = async (d: string) => { const { updatedAt: _u, revision: _r, ...rest } = await day(d); return rest; };
    const [before, left, stored] = [await row(), await leave(), await plain(WED)];
    for (const to of ['PRESENT', 'HALF_DAY', 'LEAVE', 'UNPAID', 'HOLIDAY', 'CLEAR']) {
      await change([WED], to);
      await edit.undo(seed.actors.hr, A, { dates: [WED] });
      expect([to, await plain(WED), await leave()]).toEqual([to, stored, left]);
    }
    // Two edits are taken back one at a time.
    await change([WED, TUE], 'PRESENT');
    const first = await plain(WED);
    await change([WED], 'LEAVE');
    await edit.undo(seed.actors.hr, A, { dates: [WED] });
    expect(await plain(WED)).toEqual(first);
    await edit.undo(seed.actors.hr, A, { dates: [WED, TUE] });
    expect([await plain(WED), await leave(), await row()]).toEqual([stored, left, before]);
  });

  it('a day worked out again since the edit is not put back to what was stored', async () => {
    await change([WED], 'PRESENT');
    await h.prisma.dailyAttendance.update({ where: { userId_date: { userId: A, date: at(WED) } }, data: { sourceFingerprint: 'worked-out-again' } });
    await edit.undo(seed.actors.hr, A, { dates: [WED] });
    expect(await day(WED)).toMatchObject({ status: 'ABSENT', decidedBy: 'AUTO' });
  });

  it('a company day off can only be set to Present, and one refused day saves none', async () => {
    await change([SUN], 'PRESENT');
    expect((await day(SUN)).calculationReason).toBe('WORKED_ON_WEEKLY_OFF');
    await expect(change([WED, SUN], 'LEAVE')).rejects.toThrow(/day off/);
    expect((await day(WED)).status).toBe('ABSENT');
    await change([WED], 'WEEKLY_OFF');
    expect(await row()).toMatchObject({ noShow: 0 });
  });

  it('guards: team leaders, own days, months sent to Finance, future days, no reason', async () => {
    await h.prisma.user.update({ where: { id: A }, data: { managerId: seed.actors.operator.id } as any }).catch(() => undefined);
    await expect(edit.change(seed.actors.operator, A, { dates: [WED], to: 'PRESENT', reason })).rejects.toThrow();
    await expect(edit.change(seed.actors.hr, seed.actors.hr.id, { dates: [WED], to: 'PRESENT', reason })).rejects.toThrow(/your own/);
    await expect(change(['2099-01-01'], 'PRESENT')).rejects.toThrow(/not happened/);
    await expect(edit.change(seed.actors.hr, A, { dates: [WED], to: 'PRESENT', reason: '' })).rejects.toThrow(/reason/);
    await h.prisma.attendanceMonthClose.create({ data: { month: MONTH, status: 'SENT' } as any });
    await expect(change([WED], 'PRESENT')).rejects.toThrow(/Finance|settled|sent/i);
    expect(await edit.month(seed.actors.hr, A, MONTH)).toMatchObject({ canEdit: false });
    expect((await day(WED)).status).toBe('ABSENT');
  });

  describe('the numbers of Leave balances', () => {
    const set = (body: any, who: any = seed.actors.hr, whom = A) => ledger.setNumbers(who, whom, { year: 2026, ...body });

    it('given and used move the balance, the balance moves used, and each stays as typed', async () => {
      const start = (await set({})).after;
      expect(Number(start.given) - Number(start.used)).toBeCloseTo(Number(start.left), 1);
      const given = (await set({ given: 16 })).after;
      expect(given).toMatchObject({ given: '16', used: start.used, salary: start.salary });
      expect(Number(given.left)).toBeCloseTo(Number(start.left) + 2, 1);
      expect((await set({ used: 6 })).after).toEqual({ given: '16', used: '6', left: '10', salary: start.salary });
      expect((await set({ left: 4.5 })).after).toEqual({ given: '16', used: '11.5', left: '4.5', salary: start.salary });
      expect((await set({ left: 0 })).after).toMatchObject({ given: '16', left: '0' });
      expect((await set({ left: -3 })).after).toMatchObject({ given: '16', used: '19', left: '-3' });
      // More left than was given is leave given.
      expect((await set({ left: 20 })).after).toMatchObject({ given: '20', used: '0', left: '20' });
      expect(await leave()).toMatchObject({ used: '0', left: '20' });
      // The day itself did not change.
      expect(await day(FRI)).toMatchObject({ status: 'LEAVE', leaveDeducted: 1, lwpDeducted: 0 });
    });

    it('a later day still counts after a change', async () => {
      await set({ used: 3, given: 14 });
      const before = await leave();
      await change([WED], 'PRESENT');
      expect(Number((await leave()).left)).toBeCloseTo(Number(before.left) + 1, 1);
    });

    it('keeps the totals of HR\'s sheet, a balance below 0 included', async () => {
      await h.prisma.employeeLeaveBalance.create({ data: { userId: A, financialYear: 2026, kind: 'LEFT_ON_DATE', days: -6, asOfDate: at('2026-08-01'), givenDays: 14, usedDays: 20, source: 'SHEET', actorId: seed.actors.admin.id, actorName: 'Admin' } as any });
      const start = (await set({})).after;
      expect(start).toMatchObject({ given: '14', left: '-6' });
      expect((await set({ used: 18 })).after).toMatchObject({ given: '14', used: '18', left: '-4' });
      expect((await set({ given: 20 })).after).toMatchObject({ given: '20', used: '18', left: '2' });
    });

    it('the salary cut is taken off, or put on, the days, so salary follows; undoing it puts them back', async () => {
      await change([WED, THU, FRI], 'UNPAID');
      expect((await set({})).after.salary).toBe('3');
      const total = async () => (await h.prisma.dailyAttendance.findMany({ where: { userId: A } })).reduce((n: number, d: any) => n + d.lwpDeducted, 0);
      expect(await total()).toBeCloseTo(3);
      const left = (await leave()).left;
      expect((await set({ salary: 1.5 })).after).toMatchObject({ salary: '1.5', left });
      expect(await total()).toBeCloseTo(1.5);
      // Newest day first, and its status stays.
      expect(await day(FRI)).toMatchObject({ status: 'LWP', lwpDeducted: 0 });
      expect(await day(THU)).toMatchObject({ lwpDeducted: 0.5 });
      expect((await set({ salary: 0 })).after.salary).toBe('0');
      expect(await total()).toBe(0);
      expect((await set({ salary: 3.5 })).after.salary).toBe('3.5');
      expect(await total()).toBeCloseTo(3.5);
      await expect(set({ salary: 300 })).rejects.toThrow(/cannot be set to 300/);
      expect((await set({})).after.salary).toBe('3.5');
    });

    it('the salary cut of days from before the rules can change too; a closed month cannot', async () => {
      const where = { userId: A, date: { in: [WED, FRI].map(at) } };
      await h.prisma.dailyAttendance.updateMany({ where, data: { status: 'ABSENT', evaluationState: 'FINALIZED', cutUnits: null, cutLeaveEligible: null, leaveDeducted: 0, lwpDeducted: 1 } });
      const start = (await set({})).after;
      expect(start.salary).toBe('2');
      expect((await set({ salary: 0.5 })).after).toEqual({ ...start, salary: '0.5' });
      expect([(await day(FRI)).lwpDeducted, (await day(WED)).lwpDeducted]).toEqual([0, 0.5]);
      // Read again and saved again, it stays.
      await set({});
      expect((await set({})).after).toEqual({ ...start, salary: '0.5' });
      expect((await set({ salary: 2 })).after).toEqual(start);
      await h.prisma.attendanceMonthClose.create({ data: { month: MONTH, status: 'SENT' } as any });
      await expect(set({ salary: 0 })).rejects.toThrow(/sent to Finance/);
      await h.prisma.attendanceMonthClose.deleteMany();
    });

    it('all numbers of a save together; who may do it; what is refused', async () => {
      expect((await set({ given: 15, used: 5, salary: 0 })).after).toEqual({ given: '15', used: '5', left: '10', salary: '0' });
      await expect(set({ left: 5, used: 5 })).rejects.toThrow(/not both/);
      await expect(set({ given: 'x' })).rejects.toThrow(/Write Given in days/);
      await expect(set({ used: -1 })).rejects.toThrow(/Write Used in days/);
      await expect(set({ left: 5 }, seed.actors.hr, seed.actors.hr.id)).rejects.toThrow(/your own/);
      await expect(set({ left: 5 }, { id: A, role: { name: 'EMPLOYEE' } })).rejects.toThrow(/Only HR/);
      const rows = await h.prisma.leaveLedgerEntry.findMany({ where: { userId: A, kind: 'ADJUSTMENT', reversedAt: null } });
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r: any) => r.actorId === seed.actors.hr.id && /changed from .* to .* on Leave balances/.test(r.reason))).toBe(true);
    });
  });
});
