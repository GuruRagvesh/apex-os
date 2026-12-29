/**
 * Leave balance import: a person whose balance in Apex differs from the sheet.
 * HR picks a side; the system side is kept and never saved. Synthetic people.
 */
import { DAY_UNITS, unitsText } from '../../src/modules/platform/attendance/rules/attendance-rules';
import { yearTotals } from '../../src/modules/platform/attendance/rules/leave-ledger';
import { LeaveBalancesService } from '../../src/modules/operations/leave/balances/leave-balances.service';

const ADMIN = { id: 'a1', name: 'Test Admin', role: 'SUPER_ADMIN' };
const person = (n: number) => ({ id: `u${n}`, name: `Test Person${n}`, legalName: null, employeeId: `E${n}`, joiningDate: null, lastWorkingDate: null, role: null, department: null });
const own = (userId: string, days: number) => ({ userId, financialYear: 2026, kind: 'LEFT_ON_DATE', days, asOfDate: new Date('2026-11-30T00:00:00.000Z'), source: 'SHEET', actorName: 'Test Admin', updatedAt: new Date('2026-12-08T10:00:00.000Z') });

function rig(rows: any[] = []) {
  const imports: any[] = [];
  const prisma: any = {
    user: { findMany: async () => [person(1), person(2), person(3)] },
    employeeLeaveBalance: { findMany: async () => rows },
    leaveBalanceImport: {
      findFirst: async () => null,
      findMany: jest.fn(async () => imports),
      create: async ({ data }: any) => { const r = { id: 'imp1', createdAt: new Date('2026-12-29T06:00:00.000Z'), ...data }; imports.push(r); return r; },
      update: async ({ data }: any) => Object.assign(imports[0], data),
    },
    $transaction: (fn: any) => fn(prisma),
  };
  const tva: any = { companyToday: () => '2026-12-29', financialYear: () => ({ startYear: 2026 }), now: () => new Date('2026-12-29T06:00:00.000Z') };
  const access: any = { isAdmin: () => true, isHrOrAdmin: () => true };
  const service = new LeaveBalancesService(prisma, tva, access, { policyAllocation: async () => 14 } as any);
  jest.spyOn(service as any, 'bounds').mockReturnValue({ start: '2026-04-01', end: '2027-03-31' });
  const saved = jest.spyOn(service as any, 'save').mockResolvedValue(true);
  return { service, saved, prisma };
}
// Rows 2, 3 and 4 of the sheet.
const CSV = { buffer: Buffer.from('Employee ID,Employee Name,Balance\nE1,Test Person1,5\nE2,Test Person2,8\nE3,Test Person3,3\n'), fileName: 'nov.csv' };
const setup = (keep?: unknown) => ({ asOfDate: '2026-11-30', year: 2026, ...(keep ? { keep } : {}) });
const own12 = [own('u1', 7), own('u2', 8)];

describe('leave balance import: system data or sheet data', () => {
  it('asks only where Apex has its own, different balance; a person on the leave policy is not asked', async () => {
    const plan = await rig(own12).service.read(ADMIN, { ...CSV, setup: setup() });
    expect(plan.lines.map((l) => [l.row, l.status, l.twoAnswers])).toEqual([[2, 'CHANGE', true], [3, 'SAME', false], [4, 'CHANGE', false]]);
    expect(plan.lines[0].beforeFrom).toEqual({ source: 'SHEET', by: 'Test Admin', at: '2026-12-08T10:00:00.000Z' });
    expect(plan.lines[2].beforeFrom).toBeNull();
  });

  it('the row HR keeps is shown and not saved; the rest is', async () => {
    const { service, saved } = rig(own12);
    const out = await service.apply(ADMIN, { ...CSV, setup: setup([2]) });
    expect(out).toMatchObject({ change: 1, same: 1, kept: 1, problems: 0, changed: 1 });
    expect(saved.mock.calls.map((c: any[]) => c[1].userId)).toEqual(['u3']);
    expect((await service.imports(ADMIN, {})).imports[0]).toMatchObject({ year: 2026, kept: 1, changed: 1 });
  });

  it('keep does nothing on a row with no balance of its own in Apex, and bad values are ignored', async () => {
    const plan = await rig(own12).service.read(ADMIN, { ...CSV, setup: setup([4, -1, 'x', null]) });
    expect(plan.counts).toMatchObject({ change: 2, kept: 0 });
  });

  it('a sheet that does not say its day cannot be imported until HR picks the day', async () => {
    const { service, saved } = rig();
    expect((await service.read(ADMIN, { ...CSV })).dateFound).toBe(false);
    await expect(service.apply(ADMIN, { ...CSV })).rejects.toThrow('does not say which day the balance was counted on');
    expect(saved).not.toHaveBeenCalled();
    expect((await service.read(ADMIN, { ...CSV, setup: setup() })).dateFound).toBe(true);
  });

  it('several balance dates: the latest unless HR picks another; the note is kept with the balance', async () => {
    const file = { fileName: 'filled.csv', buffer: Buffer.from('Employee ID,Employee Name,Balance Date,Leave Left,Reason/Note\nE1,Test Person1,2026-11-15,5,\nE1,Test Person1,2026-11-30,4,Shutdown day\n') };
    const { service, saved } = rig();
    const plan = await service.read(ADMIN, file);
    expect(plan).toMatchObject({ asOfDate: '2026-11-30', dateFound: true, ledger: { month: '2026-11-30', label: '30 Nov 2026', otherRows: 1 } });
    expect((await service.read(ADMIN, { ...file, setup: { month: '2026-11-15' } })).asOfDate).toBe('2026-11-15');
    await service.apply(ADMIN, file);
    expect(saved.mock.calls.map((c: any[]) => [c[1].days, c[1].asOfDate, c[1].note])).toEqual([[4, '2026-11-30', 'Sheet import: filled.csv. Shutdown day']]);
  });

  it('given and used are saved with the balance; an earlier import without them is filled in without asking', async () => {
    const file = { fileName: 'filled.csv', buffer: Buffer.from('Employee ID,Employee Name,Balance Date,Leave Given,Leave Used,Leave Left\nE1,Test Person1,2026-11-30,14,7,7\nE2,Test Person2,2026-11-30,14,6,8\n') };
    const { service, saved } = rig([own('u1', 7), { ...own('u2', 8), givenDays: 14, usedDays: 6 }]);
    const plan = await service.read(ADMIN, file);
    expect(plan.lines.map((l) => [l.status, l.twoAnswers, l.note])).toEqual([['CHANGE', false, 'Adds leave given and used.'], ['SAME', false, null]]);
    await service.apply(ADMIN, file);
    expect(saved.mock.calls.map((c: any[]) => [c[1].userId, c[1].given, c[1].used])).toEqual([['u1', 14, 7]]);
  });

  it('the year totals: what the sheet gave and used, plus what came after its day', () => {
    const { service } = rig();
    const year = { given: 60, adjusted: 0, used: 30, left: 30, unpaid: 0, overLeave: 0, noSalary: false, intern: false, recordedThrough: null, startsFrom: { date: '2026-11-30', units: 60 }, pools: { CASUAL: { left: 30 }, EMERGENCY: { left: 0 } } };
    const line = (o: any) => {
      const units = (n?: number) => (n === undefined ? null : n * DAY_UNITS);
      return (service as any).ruledLine({ ...year, totals: yearTotals(year as any, { given: units(o.givenDays), used: units(o.usedDays) }) }, o);
    };
    const perDay = DAY_UNITS;
    expect(line({ days: 60 / perDay, givenDays: 14, usedDays: 4 })).toMatchObject({ given: '14', used: unitsText(4 * perDay + 30), startsFrom: { totals: true } });
    expect(line({ days: 60 / perDay })).toMatchObject({ given: unitsText(60), used: unitsText(30), startsFrom: { totals: false } });
  });

  it('earlier imports: every year, or the year asked for', async () => {
    const { service, prisma } = rig();
    await service.imports(ADMIN, {});
    await service.imports(ADMIN, { year: '2025' });
    expect(prisma.leaveBalanceImport.findMany.mock.calls.map((c: any[]) => c[0].where)).toEqual([{}, { financialYear: 2025 }]);
  });
});
