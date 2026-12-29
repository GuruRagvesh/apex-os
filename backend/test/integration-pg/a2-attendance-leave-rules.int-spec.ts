/**
 * The attendance and leave rules end to end on real PostgreSQL: HR's own sheet
 * from April is imported, every day is priced by the rulebook, each person's
 * leave is worked out from those days, the import can be undone, and days that
 * were already stored change only through the recalculation.
 */
import { buildHarness, givenApprovedLeave, givenAttendance, Harness, rawClient, Seed, seedCompany } from './harness';
import { TVAService } from '../../src/common/services/tva.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { EventLoggerService } from '../../src/common/services/event-logger.service';
import { AttendanceRulesService } from '../../src/modules/platform/attendance/rules/attendance-rules.service';
import { LeaveLedgerService } from '../../src/modules/platform/attendance/rules/leave-ledger.service';
import { RulesRecalculationService } from '../../src/modules/platform/attendance/rules/rules-recalculation.service';
import { LeaveBalancesService } from '../../src/modules/operations/leave/balances/leave-balances.service';
import { DEFAULT_RULES } from '../../src/modules/platform/attendance/rules/attendance-rules';

const HEADER = 'Employee ID,Employee Name,Date,Status,Punch In,Punch Out,Leave Type,Reason';
const at = (d: string) => new Date(`${d}T00:00:00.000Z`);

describe('attendance and leave rules', () => {
  let h: Harness;
  let seed: Seed;
  let rules: AttendanceRulesService;
  let ledger: LeaveLedgerService;
  let recalc: RulesRecalculationService;

  beforeAll(async () => {
    h = await buildHarness();
    rules = h.moduleRef.get(AttendanceRulesService, { strict: false });
    ledger = h.moduleRef.get(LeaveLedgerService, { strict: false });
    const get = (t: any) => h.moduleRef.get(t, { strict: false });
    recalc = new RulesRecalculationService(h.prisma, get(TVAService), get(AccessPolicyService), get(EventLoggerService), rules, ledger, h.evaluator);
  });
  afterAll(async () => {
    await h.prisma.attendanceRuleVersion.deleteMany();
    await h?.close();
  });
  beforeEach(async () => {
    seed = await seedCompany(h.prisma);
    await h.prisma.attendanceRuleVersion.deleteMany();
    await h.prisma.importLayout.deleteMany();
    await h.prisma.attendanceCodeMap.deleteMany();
    await h.prisma.personAlias.deleteMany();
    await h.prisma.leaveLedgerEntry.deleteMany();
    await h.prisma.employeeLeaveBalance.deleteMany();
    (rules as any).cached = null;
  });

  const start = () => rules.save(seed.actors.admin, { rules: DEFAULT_RULES, effectiveFrom: '2026-04-01', reason: 'The confirmed rulebook' });

  /** HR's sheet, read, confirmed, approved and applied as the page does it. */
  async function checkSheet(lines: string[], people: Record<string, string> = {}, header = HEADER) {
    const buffer = Buffer.from([header, ...lines].join('\r\n'));
    const read = await h.imports.readSheet(seed.actors.admin, { buffer, fileName: 'sheet.csv' });
    const setup: any = {
      sheet: read.sheet,
      headerRow: read.headerRow,
      layout: read.layout,
      month: read.month,
      dateOrder: read.dateOrder,
      columns: Object.fromEntries(read.columns.filter((c) => c.day === undefined).map((c) => [String(c.index), c.field])),
      codes: Object.fromEntries(read.codes.map((c: any) => [c.code, c.meaning])),
      people: Object.fromEntries(read.people.filter((p: any) => people[p.sheetName]).map((p: any) => [p.key, people[p.sheetName]])),
    };
    const batch = await h.imports.upload(seed.actors.admin, { buffer, fileName: 'sheet.csv', mode: 'HISTORICAL_MIGRATION', setup });
    return { read, batch };
  }
  async function importSheet(lines: string[], people: Record<string, string> = {}, header = HEADER) {
    const { read, batch } = await checkSheet(lines, people, header);
    await h.apply.approve({ id: seed.actors.hr.id, role: { name: 'ADMIN' } }, batch.id);
    const out = await h.apply.apply(seed.actors.admin, batch.id);
    return { read, batch, out };
  }
  const day = (userId: string, date: string) => h.prisma.dailyAttendance.findUnique({ where: { userId_date: { userId, date: at(date) } } });
  const statement = async (userId: string) => (await ledger.statement(seed.actors.admin, userId, 2026)) as any;

  const APRIL = [
    'TE-010,Employee A,2026-04-01,P,10:45,19:45,,', // late: 1/2
    'TE-010,Employee A,2026-04-02,P,09:30,18:00,,', // 8.5 hours: 1/3
    'TE-010,Employee A,2026-04-03,SL,,,,', // sick, from casual: 1
    'TE-010,Employee A,2026-04-06,A,,,,', // absent: 1
    'TE-010,Employee A,2026-04-07,P,14:30,19:30,,', // after 2 PM: 1
    'TE-010,Employee A,2026-04-08,LWP,,,,', // unpaid leave: salary 1
    'TE-010,Employee A,2026-04-09,HD,,,,', // half day: 1/2
    'TE-010,Employee A,2026-04-10,P,,,,', // a status only: nothing
    'TE-010,Employee A,2026-04-13,EL,,,Emergency,', // emergency leave: 1
  ];

  it('prices every day of the sheet and leaves the correct balance', async () => {
    await start();
    const { out } = await importSheet(APRIL);
    expect(out).toMatchObject({ status: 'APPLIED', applied: 9 });

    const s = await statement(seed.employees.A.id);
    expect(s.days.map((d: any) => [d.date, d.cut, d.leave, d.salary]).reverse()).toEqual([
      ['2026-04-01', '0.5', '0.5', '0'],
      ['2026-04-02', '0.33', '0.33', '0'],
      ['2026-04-03', '1', '1', '0'],
      ['2026-04-06', '1', '1', '0'],
      ['2026-04-07', '1', '1', '0'],
      ['2026-04-08', '1', '0', '1'],
      ['2026-04-09', '0.5', '0.5', '0'],
      ['2026-04-13', '1', '1', '0'],
    ]);
    expect(s.totals).toMatchObject({ given: '14', used: '5.33', left: '8.67', unpaid: '1' });
    expect(s.pools).toMatchObject({ casual: { left: '7.67' }, emergency: { left: '1' } });
    // The registers read these two figures.
    expect((await day(seed.employees.A.id, '2026-04-08'))!.lwpDeducted).toBe(1);
    expect((await day(seed.employees.A.id, '2026-04-02'))!.leaveDeducted).toBeCloseTo(1 / 3, 10);
  });

  it('saves every day although the month is held longer than a database transaction normally waits', async () => {
    await start();
    const other = rawClient();
    let held!: () => void;
    const holding = new Promise<void>((resolve) => { held = resolve; });
    const slow = other.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(4271::int, 202604::int)`;
      held();
      await new Promise((resolve) => setTimeout(resolve, 7_000));
    }, { timeout: 30_000 });
    try {
      await holding;
      const { out } = await importSheet(APRIL);
      expect(out).toMatchObject({ status: 'APPLIED', applied: 9, stale: 0, failed: 0 });
    } finally {
      await slow;
      await other.$disconnect();
    }
  });

  it('an Absent day on the sheet shows no old punch times, also when the day was already Absent', async () => {
    await start();
    const { A } = seed.employees;
    await givenAttendance(h.prisma, A.id, '2026-04-06');
    const line = ['TE-010,Employee A,2026-04-06,A,,,,'];
    expect((await importSheet(line)).out).toMatchObject({ applied: 1, failed: 0 });
    const away = { status: 'ABSENT', punchInAt: null, punchOutAt: null, punchInEvidenceId: null, workedMinutes: 0 };
    expect(await day(A.id, '2026-04-06')).toMatchObject(away);
    expect(await h.prisma.attendancePunchEvidence.count({ where: { userId: A.id, businessDate: at('2026-04-06') } })).toBeGreaterThan(0);
    expect((await importSheet(line)).out).toMatchObject({ attempted: 0, noOps: 1 });

    // As an earlier import left it: Absent, with the old times still on the day.
    await h.prisma.dailyAttendance.update({ where: { userId_date: { userId: A.id, date: at('2026-04-06') } }, data: { punchInAt: new Date('2026-04-06T05:10:00.000Z') } });
    expect((await importSheet(line)).out).toMatchObject({ applied: 1 });
    expect(await day(A.id, '2026-04-06')).toMatchObject(away);
  });

  it('asks when Apex and the sheet disagree, and gives each day the data HR chose', async () => {
    await start();
    const { A } = seed.employees;
    // Apex: 09:35 to 18:40 on each of these days. The 13th was made Absent by an earlier import.
    for (const d of ['2026-04-06', '2026-04-07', '2026-04-08', '2026-04-09']) await givenAttendance(h.prisma, A.id, d);
    await givenAttendance(h.prisma, A.id, '2026-04-13', { status: 'ABSENT' });
    const { batch } = await checkSheet([
      'TE-010,Employee A,2026-04-06,A,,,,',
      'TE-010,Employee A,2026-04-07,A,,,,',
      'TE-010,Employee A,2026-04-08,P,09:50,18:55,,',
      'TE-010,Employee A,2026-04-09,P,09:35,18:40,,', // the same
      'TE-010,Employee A,2026-04-10,A,,,,', // nothing in Apex
      'TE-010,Employee A,2026-04-13,A,,,,',
    ]);
    const admin = seed.actors.admin;
    const rows = await h.imports.rowsOf(admin, batch.id);
    const asked = Object.fromEntries(rows.filter((r) => r.twoAnswers).map((r) => [r.businessDate!.toISOString().slice(8, 10), r]));
    expect(Object.entries(asked).map(([d, r]) => [d, r.twoAnswers]).sort()).toEqual([['06', 'STATUS'], ['07', 'STATUS'], ['08', 'TIMES'], ['13', 'STATUS']]);

    const free = rows.find((r) => !r.twoAnswers)!;
    await expect(h.imports.chooseData(admin, batch.id, { [free.id]: 'SYSTEM' })).rejects.toThrow('no longer has two answers');
    await expect(h.imports.chooseData(admin, batch.id, { [asked['06'].id]: 'BOTH' })).rejects.toThrow('Choose the system data');
    await expect(h.imports.chooseData(seed.actors.hr, batch.id, { [asked['06'].id]: 'SHEET' })).rejects.toThrow('Admin or Super Admin');
    expect(await h.imports.chooseData(admin, batch.id, { [asked['06'].id]: 'SHEET', [asked['07'].id]: 'SYSTEM', [asked['08'].id]: 'SYSTEM', [asked['13'].id]: 'SYSTEM' })).toEqual({ system: 3, sheet: 1 });

    const after = await h.imports.rowsOf(admin, batch.id);
    expect(after.find((r) => r.id === asked['07'].id)).toMatchObject({ classification: 'KEPT', messages: ['KEPT_SYSTEM_DATA'], sourceCells: { twoAnswers: { choice: 'SYSTEM' } } });
    expect((after.find((r) => r.id === asked['06'].id)!.sourceCells as any).cells).toBeTruthy();

    await h.apply.approve({ id: seed.actors.hr.id, role: { name: 'ADMIN' } }, batch.id);
    expect(await h.apply.apply(admin, batch.id)).toMatchObject({ status: 'APPLIED', attempted: 3, applied: 3 });
    expect(await day(A.id, '2026-04-06')).toMatchObject({ status: 'ABSENT', punchInAt: null });
    expect(await day(A.id, '2026-04-07')).toMatchObject({ status: 'PRESENT', punchInAt: new Date('2026-04-07T04:05:00.000Z') });
    expect(await day(A.id, '2026-04-08')).toMatchObject({ status: 'PRESENT', punchInAt: new Date('2026-04-08T04:05:00.000Z') });
    expect(await day(A.id, '2026-04-13')).toMatchObject({ status: 'PRESENT', punchInAt: new Date('2026-04-13T04:05:00.000Z') });
    await expect(h.imports.chooseData(admin, batch.id, { [asked['06'].id]: 'SHEET' })).rejects.toThrow('already imported');
  });

  it('asks on a first import too, when Apex holds a day it never worked out', async () => {
    await start();
    const { A } = seed.employees;
    const session = (d: string, out: Date | null, autoClosed = false) => h.prisma.workSession.create({
      data: { userId: A.id, date: at(d), loginAt: new Date(`${d}T05:05:00.000Z`), startWorkAt: new Date(`${d}T05:10:00.000Z`), logoutAt: out, autoClosed, status: 'LOGGED_OUT' },
    });
    for (const d of ['2026-04-06', '2026-04-07', '2026-04-08']) await session(d, new Date(`${d}T14:15:00.000Z`));
    await session('2026-04-09', new Date('2026-04-09T09:04:00.000Z'), true);
    // Photo punches, still without a result.
    await givenAttendance(h.prisma, A.id, '2026-04-10');
    await h.prisma.dailyAttendance.delete({ where: { userId_date: { userId: A.id, date: at('2026-04-10') } } });
    const lines = [
      'TE-010,Employee A,2026-04-06,A,,,,',
      'TE-010,Employee A,2026-04-07,A,,,,',
      'TE-010,Employee A,2026-04-08,P,10:40,19:45,,', // the same as Apex
      'TE-010,Employee A,2026-04-09,A,,,,', // the evening auto-close is not a punch out
      'TE-010,Employee A,2026-04-10,P,09:50,18:55,,',
      'TE-010,Employee A,2026-04-13,A,,,,', // nothing in Apex
    ];
    const admin = seed.actors.admin;
    const ask = async (batchId: string) => Object.fromEntries((await h.imports.rowsOf(admin, batchId)).filter((r) => r.twoAnswers).map((r) => [r.businessDate!.toISOString().slice(8, 10), r]));
    const { batch } = await checkSheet(lines);
    const asked = await ask(batch.id);
    expect(Object.entries(asked).map(([d, r]) => [d, r.classification, r.twoAnswers, r.chosenBefore]).sort()).toEqual([
      ['06', 'NEW', 'STATUS', null], ['07', 'NEW', 'STATUS', null], ['09', 'NEW', 'STATUS', null], ['10', 'NEW', 'TIMES', null],
    ]);
    expect(asked['09']).toMatchObject({ currentStatus: null, currentPunchIn: new Date('2026-04-09T05:10:00.000Z'), currentPunchOut: null });

    expect(await h.imports.chooseData(admin, batch.id, { [asked['06'].id]: 'SHEET', [asked['07'].id]: 'SYSTEM', [asked['09'].id]: 'SYSTEM', [asked['10'].id]: 'SYSTEM' })).toEqual({ system: 3, sheet: 1 });
    await h.apply.approve({ id: seed.actors.hr.id, role: { name: 'ADMIN' } }, batch.id);
    expect(await h.apply.apply(admin, batch.id)).toMatchObject({ status: 'APPLIED', applied: 6, failed: 0 });
    expect(await day(A.id, '2026-04-06')).toMatchObject({ status: 'ABSENT', punchInAt: null, punchOutAt: null });
    expect(await day(A.id, '2026-04-07')).toMatchObject({ punchInAt: new Date('2026-04-07T05:10:00.000Z'), punchOutAt: new Date('2026-04-07T14:15:00.000Z') });
    expect((await day(A.id, '2026-04-07'))!.status).not.toBe('ABSENT');
    expect(await day(A.id, '2026-04-09')).toMatchObject({ status: 'MISSING_PUNCH', punchOutAt: null });
    expect(await day(A.id, '2026-04-10')).toMatchObject({ status: 'PRESENT', punchInAt: new Date('2026-04-10T04:05:00.000Z') });

    // The same sheet again: only the days that kept Apex's data differ, with the earlier answer ready.
    const again = await ask((await checkSheet(lines)).batch.id);
    expect(Object.entries(again).map(([d, r]) => [d, r.chosenBefore]).sort()).toEqual([['07', 'SYSTEM'], ['09', 'SYSTEM'], ['10', 'SYSTEM']]);

    // Undo leaves no result behind, and Apex's own records are untouched.
    await h.apply.undo(admin, batch.id);
    expect(await day(A.id, '2026-04-07')).toBeNull();
    expect(await h.prisma.workSession.count({ where: { userId: A.id } })).toBe(4);
  });

  it('covers days before the person’s attendance setup, never before they joined', async () => {
    await start();
    const { B, C } = seed.employees;
    await h.prisma.employeeAttendanceProfile.updateMany({ where: { userId: { in: [B.id, C.id] } }, data: { effectiveFrom: at('2026-08-27') } });
    await h.prisma.user.update({ where: { id: B.id }, data: { joiningDate: at('2026-07-01') } });
    const { out } = await importSheet(['TE-011,Employee B,2026-07-02,A,,,,', 'TE-012,Employee C,2026-04-02,A,,,,']);
    expect(out).toMatchObject({ applied: 2, failed: 0 });
    const profiles = await h.prisma.employeeAttendanceProfile.findMany({ where: { userId: B.id }, orderBy: { effectiveFrom: 'asc' } });
    expect(profiles.map((p) => p.effectiveFrom.toISOString().slice(0, 10))).toEqual(['2026-07-02', '2026-08-27']);
    expect(profiles[0].effectiveTo!.toISOString().slice(0, 10)).toBe('2026-08-26');
    expect((await statement(B.id)).totals).toMatchObject({ given: '11', left: '10' });
    expect((await statement(C.id)).totals).toMatchObject({ given: '14', left: '13' });
  });

  it('an intern who became an employee keeps the internship days, with an intern’s leave for them', async () => {
    await start();
    const { B } = seed.employees;
    await h.prisma.user.update({ where: { id: B.id }, data: { joiningDate: at('2026-11-02'), internshipStartedOn: at('2026-04-13') } });
    const { out } = await importSheet(['2026-06-01', '2026-06-02', '2026-11-03'].map((d) => `TE-011,Employee B,${d},A,,,,`));
    expect(out).toMatchObject({ applied: 3, failed: 0 });
    // June: one day from the month's leave, one from salary. November: casual leave.
    expect(await day(B.id, '2026-06-01')).toMatchObject({ leaveDeducted: 1, lwpDeducted: 0 });
    expect(await day(B.id, '2026-06-02')).toMatchObject({ leaveDeducted: 0, lwpDeducted: 1 });
    expect(await day(B.id, '2026-11-03')).toMatchObject({ leaveDeducted: 1, lwpDeducted: 0 });
    expect((await statement(B.id)).pools).toMatchObject({ casual: { given: '5', left: '4' }, emergency: { given: '2', left: '2' } });
  });

  it('a working day without a punch costs leave only once it is over', async () => {
    await start();
    const { A } = seed.employees;
    const tva: any = h.moduleRef.get(TVAService, { strict: false });
    const today = jest.spyOn(tva, 'companyToday').mockReturnValue('2026-11-03');
    try {
      await h.evaluator.evaluateAndPersist(A.id, '2026-11-03');
      expect(await day(A.id, '2026-11-03')).toMatchObject({ status: 'ABSENT', leaveDeducted: 0, lwpDeducted: 0 });
      expect((await statement(A.id)).totals).toMatchObject({ used: '0', left: '14' });
      today.mockReturnValue('2026-11-04');
      // The night pass finds the same day unchanged, and it counts now.
      expect(await h.evaluator.evaluateAndPersist(A.id, '2026-11-03')).toMatchObject({ reason: 'UNCHANGED' });
      expect(await day(A.id, '2026-11-03')).toMatchObject({ status: 'ABSENT', leaveDeducted: 1, lwpDeducted: 0 });
      expect((await statement(A.id)).totals).toMatchObject({ used: '1', left: '13' });
    } finally {
      today.mockRestore();
    }
  });

  it('imports April although the company setup starts in August, and prices a day already marked final', async () => {
    await start();
    const { A } = seed.employees;
    const late = { effectiveFrom: at('2026-08-27') };
    await h.prisma.attendancePolicy.updateMany({ data: late });
    await h.prisma.shiftPolicy.updateMany({ data: late });
    await h.prisma.holidayCalendar.updateMany({ data: late });
    await h.prisma.weeklyOffPolicy.updateMany({ data: late });
    await h.prisma.leavePolicy.updateMany({ data: late });
    await h.prisma.employeeAttendanceProfile.updateMany({ data: late });
    const { out } = await importSheet(APRIL);
    expect(out).toMatchObject({ status: 'APPLIED', applied: 9, failed: 0 });
    expect((await statement(A.id)).totals).toMatchObject({ used: '5.33', left: '8.67', unpaid: '1' });

    // A day finalized on its own, in a month that is not closed.
    await givenAttendance(h.prisma, A.id, '2026-11-03', { punchInAt: new Date('2026-11-03T05:15:00.000Z'), punchOutAt: new Date('2026-11-03T14:30:00.000Z'), evaluationState: 'FINALIZED' });
    expect((await recalc.preview(seed.actors.admin, A.id, '2026')).changedDays).toBe(1);
    await recalc.apply(seed.actors.admin, A.id, '2026');
    expect(await day(A.id, '2026-11-03')).toMatchObject({ leaveDeducted: 0.5 });
  });

  it('undoes an import: the days and the leave are as before', async () => {
    await start();
    const { A } = seed.employees;
    await givenAttendance(h.prisma, A.id, '2026-04-15'); // 9:35 to 18:40, on time
    const { batch } = await importSheet([...APRIL, 'TE-010,Employee A,2026-04-15,A,,,,']);
    expect((await day(A.id, '2026-04-15'))!.status).toBe('ABSENT');

    await expect(h.apply.undo(seed.actors.hr, batch.id)).rejects.toThrow('Only an Admin');
    expect(await h.apply.undo(seed.actors.admin, batch.id)).toEqual({ undone: 10, keptLater: 0 });
    expect(await h.prisma.dailyAttendance.count({ where: { userId: A.id } })).toBe(1);
    expect(await day(A.id, '2026-04-15')).toMatchObject({ status: 'PRESENT', cutUnits: 0 });
    expect((await statement(A.id)).totals).toMatchObject({ used: '0', left: '14', unpaid: '0' });
    expect((await h.prisma.attendanceImportBatch.findUnique({ where: { id: batch.id } }))!.status).toBe('UNDONE');
    await expect(h.apply.undo(seed.actors.admin, batch.id)).rejects.toThrow('Only an import that was applied');
    // The same sheet can be imported again.
    expect((await importSheet(APRIL)).out).toMatchObject({ applied: 9 });
    expect((await statement(A.id)).totals.left).toBe('8.67');
  });

  it('starts from HR’s balance sheet, whatever days are imported before it', async () => {
    await start();
    const { A } = seed.employees;
    const balance = { userId: A.id, financialYear: 2026, kind: 'LEFT_ON_DATE' as const, days: 2.5, asOfDate: at('2026-11-30'), source: 'SHEET' as const, actorId: seed.actors.admin.id, actorName: 'HR' };
    await h.prisma.employeeLeaveBalance.create({ data: balance });
    await importSheet([...APRIL, 'TE-010,Employee A,2026-12-01,P,10:45,19:45,,']); // April is inside the figure; 1 December costs 1/2
    const s = await statement(A.id);
    expect(s.totals).toMatchObject({ given: '2.5', used: '0.5', left: '2', unpaid: '0' });
    expect(s.startsFrom).toEqual({ date: '2026-11-30', left: '2.5' });
    expect(s.days.filter((d: any) => !d.inHrBalance).map((d: any) => d.date)).toEqual(['2026-12-01']);

    await expect(ledger.adjust(seed.actors.admin, A.id, { year: 2026, days: '1', date: '2026-06-01', reason: 'Worked a Sunday' })).rejects.toThrow('Pick a later day');
    await h.prisma.employeeLeaveBalance.deleteMany();
    await ledger.sync(A.id, 2026);
    expect((await statement(A.id)).totals).toMatchObject({ given: '14', used: '5.83', left: '8.17', unpaid: '1' });
  });

  it('HR’s sheet gives the year’s totals; an undo takes them away again', async () => {
    await start();
    const { A } = seed.employees;
    const get = (t: any) => h.moduleRef.get(t, { strict: false });
    const balances = new LeaveBalancesService(h.prisma, get(TVAService), get(AccessPolicyService), { getLeaveBalance: async () => null, policyAllocation: async () => 14 } as any, ledger);
    const admin = { ...seed.actors.admin, name: 'HR' };
    const line = async () => (await balances.list(admin, { year: '2026', userIds: [A.id] })).lines[0].rules!;
    const file = (left: string, totals: string) => ({ fileName: 'leave.csv', buffer: Buffer.from(`Employee ID,Employee Name,Balance Date,Leave Given,Leave Used,Leave Left\nTE-010,Employee A,2026-11-30,${totals},${left}\n`) });
    await balances.apply(admin, file('2.5', ','));
    expect(await line()).toMatchObject({ given: '2.5', used: '0', left: '2.5', startsFrom: { totals: false } });
    await importSheet([...APRIL, 'TE-010,Employee A,2026-12-01,P,10:45,19:45,,']);
    const filled = await balances.apply(admin, file('2.5', '14,11.5'));
    expect(filled).toMatchObject({ change: 1, changed: 1 });
    expect(await line()).toMatchObject({ given: '14', used: '12', left: '2', startsFrom: { totals: true } });
    await balances.undoImport(admin, (filled as any).importId);
    expect(await line()).toMatchObject({ given: '2.5', used: '0.5', left: '2', startsFrom: { totals: false } });
  });

  it('runs one import at a time, and the second can be started again afterwards', async () => {
    await start();
    const { batch } = await importSheet(APRIL.slice(0, 1));
    const running = (applyHeartbeatAt: Date) => h.prisma.attendanceImportBatch.update({ where: { id: batch.id }, data: { status: 'APPLYING', applyHeartbeatAt } });
    await running(new Date());
    await expect(importSheet(APRIL.slice(1, 2))).rejects.toThrow('"sheet.csv" is still being imported');
    const waiting = await h.prisma.attendanceImportBatch.findFirst({ where: { status: 'READY_FOR_REVIEW' } });
    // A run that died no longer holds anybody up.
    await running(new Date(Date.now() - 10 * 60_000));
    await h.apply.approve(seed.actors.admin, waiting!.id);
    expect(await h.apply.apply(seed.actors.admin, waiting!.id)).toMatchObject({ status: 'APPLIED', applied: 1 });
  });

  it('a Sunday or a holiday the sheet marks absent costs nothing', async () => {
    await start();
    await importSheet(['TE-010,Employee A,2026-04-05,Absent,,,,', 'TE-010,Employee A,2026-04-06,Absent,,,,']);
    expect(await day(seed.employees.A.id, '2026-04-05')).toMatchObject({ status: 'WEEKLY_OFF', cutUnits: 0 });
    expect((await statement(seed.employees.A.id)).totals).toMatchObject({ used: '1', left: '13' });
  });

  it('refuses to undo when a month was closed since', async () => {
    await start();
    const { batch } = await importSheet(APRIL.slice(0, 1));
    await h.prisma.attendanceMonthClose.create({ data: { month: '2026-04', status: 'FINALIZED' } as any });
    await expect(h.apply.undo(seed.actors.admin, batch.id)).rejects.toThrow('2026-04 is closed');
  });

  it('remembers codes and people for the next sheet', async () => {
    await start();
    await importSheet(['Emp Ay,2026-04-01,A'], { 'Emp Ay': seed.employees.A.id }, 'Employee Name,Date,Status');
    const read = await h.imports.readSheet(seed.actors.admin, { buffer: Buffer.from('Employee Name,Date,Status\r\nEmp Ay,2026-04-02,A'), fileName: 'x.csv' });
    expect(read.remembered).toBe(true);
    expect(read.people[0].userId).toBe(seed.employees.A.id);
  });

  it('changes stored days only through the recalculation, and never a closed month', async () => {
    const { A } = seed.employees;
    const late = (d: string) => givenAttendance(h.prisma, A.id, d, { punchInAt: new Date(`${d}T05:15:00.000Z`), punchOutAt: new Date(`${d}T14:30:00.000Z`) });
    await late('2026-04-15');
    await late('2026-05-15');
    await h.prisma.attendanceMonthClose.create({ data: { month: '2026-05', status: 'FINALIZED' } as any });
    await start();
    expect((await day(A.id, '2026-04-15'))!.cutUnits).toBeNull();

    const preview = await recalc.preview(seed.actors.admin, A.id, '2026');
    expect(preview).toMatchObject({ changedDays: 1, closedDays: 1, after: { leave: '0.5', salary: '0', left: '13.5' } });
    expect((await day(A.id, '2026-04-15'))!.cutUnits).toBeNull(); // the preview wrote nothing

    expect(await recalc.apply(seed.actors.admin, A.id, '2026')).toMatchObject({ changedDays: 1 });
    expect((await day(A.id, '2026-04-15'))!.leaveDeducted).toBe(0.5);
    expect((await day(A.id, '2026-05-15'))!.cutUnits).toBeNull();
    expect((await recalc.preview(seed.actors.admin, A.id, '2026')).changedDays).toBe(0);
    await expect(recalc.preview(seed.actors.hr, A.id, '2026')).rejects.toThrow('Only an Admin');
  });

  it('works out days as before until HR saves the rules', async () => {
    const { A } = seed.employees;
    await givenAttendance(h.prisma, A.id, '2026-04-15');
    const before = await h.evaluator.evaluate(A.id, '2026-04-15');
    expect(before.cut).toBeUndefined();
    expect(await ledger.governs(2026)).toBe(false);
    expect((await statement(A.id)).active).toBe(false);
  });

  it('takes approved leave from casual or emergency leave, and HR can adjust with a reason', async () => {
    await start();
    const { D } = seed.employees;
    await givenApprovedLeave(h.prisma, D.id, '2026-06-01', '2026-06-02', 'EMERGENCY');
    await givenApprovedLeave(h.prisma, D.id, '2026-06-03', '2026-06-03', 'SICK');
    for (const d of ['2026-06-01', '2026-06-02', '2026-06-03']) await h.evaluator.evaluateAndPersist(D.id, d);
    expect((await statement(D.id)).pools).toMatchObject({ emergency: { left: '0' }, casual: { left: '11' } });
    await ledger.adjust(seed.actors.admin, D.id, { year: 2026, pool: 'CASUAL', days: '-1/2', reason: 'Checked with the sheet' });
    expect((await statement(D.id)).totals).toMatchObject({ adjusted: '-0.5', left: '10.5' });
    // HR changes leave too (owner, 29 Dec 2026), never their own; nobody else does.
    await ledger.adjust(seed.actors.hr, D.id, { year: 2026, days: '1', reason: 'Agreed with HR' });
    expect((await statement(D.id)).totals).toMatchObject({ adjusted: '0.5', left: '11.5' });
    await expect(ledger.adjust(seed.actors.hr, seed.actors.hr.id, { days: '1', reason: 'Not allowed' })).rejects.toThrow('your own leave');
    await expect(ledger.adjust(seed.actors.operator, D.id, { days: '1', reason: 'Not allowed' })).rejects.toThrow('Only HR');
  });
});
