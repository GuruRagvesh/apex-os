/**
 * Leave balance sheet: column guesses, reading days, rows that cannot be saved
 * (listed, never dropped), what is saved, and the pro rata check. Synthetic data.
 */
import { balanceRows, balanceToSave, baseEmployeeId, dayIn, daysOf, findBalanceHeaderRow, guessBalanceField, monthEnd, monthOf, niceDay, niceMonth, proRata, readBalanceShape, sheetCountedOn, sheetFit, withoutTail } from '../../src/modules/operations/leave/balances/leave-balance-sheet';

describe('column guesses', () => {
  it.each([
    ['Emp Code', 'employeeId'],
    ['Employee ID', 'employeeId'],
    ['Name of Employee', 'employeeName'],
    ['Opening Balance', 'allowed'],
    ['Leaves Allotted', 'allowed'],
    ['Total Leave', 'allowed'],
    ['Leave Taken', 'used'],
    ['Availed', 'used'],
    ['Balance', 'left'],
    ['Remaining Leaves', 'left'],
    ['Closing Balance', 'left'],
    ['Department', 'ignore'],
  ])('%s -> %s', (heading, field) => {
    expect(guessBalanceField(heading)).toBe(field);
  });

  it('finds the headings under a title line and keeps one column per field', () => {
    const grid = [['Leave balance FY 26-27'], [], ['Emp Code', 'Name', 'Allotted', 'Taken', 'Balance', 'Balance (old)'], ['E1', 'Test One', 14, 3, 11, 9]];
    const shape = readBalanceShape(grid);
    expect(shape.headerRow).toBe(2);
    expect(shape.columns.map((c) => c.field)).toEqual(['employeeId', 'employeeName', 'allowed', 'used', 'left', 'ignore']);
    // HR's change wins.
    expect(readBalanceShape(grid, { columns: { '4': 'ignore', '5': 'left' } }).columns.map((c) => c.field)).toEqual(['employeeId', 'employeeName', 'allowed', 'used', 'ignore', 'left']);
  });
});

describe('reading days', () => {
  it('numbers, half days, comma decimals and "days"', () => {
    expect(daysOf(12)).toBe(12);
    expect(daysOf('6.5')).toBe(6.5);
    expect(daysOf('6,5')).toBe(6.5);
    expect(daysOf('7 days')).toBe(7);
    expect(daysOf('')).toBeNull();
    expect(daysOf('-')).toBeNull();
    expect(Number.isNaN(daysOf('lots'))).toBe(true);
  });

  it('every row comes back; the ones that cannot be saved say why', () => {
    const grid = [
      ['Name', 'Balance'],
      ['Test One', 6.5],
      ['Test Two', 'ten'],
      ['Test Three', 400],
      ['Test Four', 2.3],
      ['Test Five', ''],
      ['', 40],
      ['Grand Total', 40],
    ];
    const shape = readBalanceShape(grid);
    const rows = balanceRows(grid, shape.headerRow, shape.columns);
    expect(rows.map((r) => [r.row, r.sheetName, r.left, r.problem])).toEqual([
      [2, 'Test One', 6.5, null],
      [3, 'Test Two', Number.NaN, 'A days cell is not a number.'],
      [4, 'Test Three', 400, 'Days left must be between -366 and 366.'],
      [5, 'Test Four', 2.3, 'Days must be whole or half days.'],
      [6, 'Test Five', null, 'No days written for this person.'],
      [7, '', 40, 'No name or Employee ID on this row (a total or a note).'],
      [8, 'Grand Total', 40, 'A total line, not a person.'],
    ]);
  });

  it('a "left" column saves the days left on the counted-on day; otherwise the days allowed for the year', () => {
    const row = { row: 2, sheetName: 'Test One', sheetId: '', allowed: 14, left: 6.5, used: 7.5, month: null, problem: null };
    expect(balanceToSave(row, true, '2026-12-01')).toEqual({ kind: 'LEFT_ON_DATE', days: 6.5, asOfDate: '2026-12-01' });
    expect(balanceToSave(row, false, '2026-12-01')).toEqual({ kind: 'ALLOWED', days: 14, asOfDate: null });
    expect(balanceToSave({ ...row, problem: 'x' }, true, '2026-12-01')).toBeNull();
  });
});

describe('pro rata (for checking only)', () => {
  const fy = { policyDays: 14, fyStart: '2026-04-01', fyEnd: '2027-03-31' };
  it('a whole year earns the policy days; half way through, about half', () => {
    expect(proRata({ ...fy, joinedOn: '2020-01-01', leftOn: null, today: '2027-03-31' })).toMatchObject({ year: 14, toDate: 14 });
    expect(proRata({ ...fy, joinedOn: '2020-01-01', leftOn: null, today: '2026-09-30' })).toMatchObject({ year: 14, toDate: 7 });
  });
  it('a joiner in October gets about half the year; a leaver in June about a quarter', () => {
    expect(proRata({ ...fy, joinedOn: '2026-10-01', leftOn: null, today: '2026-12-09' })).toMatchObject({ year: 7, toDate: 2.5 });
    expect(proRata({ ...fy, joinedOn: '2020-01-01', leftOn: '2026-06-30', today: '2026-12-09' })).toMatchObject({ year: 3.5, toDate: 3.5 });
  });
  it('no policy: nothing invented', () => {
    expect(proRata({ ...fy, policyDays: null, joinedOn: null, leftOn: null, today: '2026-12-09' })).toMatchObject({ year: null, toDate: null });
  });
});

describe('the day the sheet was counted on', () => {
  it.each([
    ['Leave balance as on 30 Nov 2026', '2026-11-30'],
    ['Balance as of 30/11/2026', '2026-11-30'],
    ['As on 31-Mar-26', '2026-03-31'],
    ['1st December 2026', '2026-12-01'],
    ['2026-11-30', '2026-11-30'],
    ['FY 26-27', null],
    ['31/02/2026', null],
  ])('%s -> %s', (text, want) => {
    expect(dayIn(text)).toBe(want);
  });
  it('only looks above the headings, and writes days for people', () => {
    const grid = [['Leave balance as on 30 Nov 2026'], ['Name', 'Balance'], ['Joined 01/12/2026', 4]];
    expect(sheetCountedOn(grid, 1)).toBe('2026-11-30');
    expect(sheetCountedOn([['Name', 'Balance'], ['Joined 01/12/2026', 4]], 0)).toBeNull();
    expect(niceDay('2026-11-30')).toBe('30 Nov 2026');
  });
});

describe('month-by-month sheets (ledger)', () => {
  const HEAD = ['Month', 'Employee ID', 'Employee Name', 'Employee Type', 'Opening Leave Balance', 'Leave Credited', 'Leaves Taken', 'Closing Leave Balance', 'Previous Payroll Month'];
  const grid = [
    HEAD,
    [new Date(Date.UTC(2026, 3, 1)), 'E1', 'Test One', 'Employee', 0, 14, 1, 13, new Date(Date.UTC(2026, 2, 1))],
    [new Date(Date.UTC(2026, 4, 1)), 'E1', 'Test One', 'Employee', 13, 0, 15, -2, new Date(Date.UTC(2026, 3, 1))],
    ['', 'E2', 'Test Two', 'Employee', 0, 14, 0, 14, ''],
  ];

  it('guesses Month, Opening, Taken and Closing; "Previous Payroll Month" and "Employee Type" are not used', () => {
    expect(HEAD.map(guessBalanceField)).toEqual(['month', 'employeeId', 'employeeName', 'ignore', 'allowed', 'allowed', 'used', 'left', 'ignore']);
  });

  it('reads each row with its month; days left may be below 0; a row without a month is flagged', () => {
    const shape = readBalanceShape(grid as any);
    expect(shape.headerFound).toBe(true);
    const rows = balanceRows(grid as any, shape.headerRow, shape.columns);
    expect(rows.map((r) => [r.sheetId, r.month, r.left, r.problem])).toEqual([
      ['E1', '2026-04', 13, null],
      ['E1', '2026-05', -2, null],
      ['E2', null, 14, 'No month on this row.'],
    ]);
  });

  it('months written many ways', () => {
    expect(['2026-11-01', '2026-11', 'Nov 2026', 'November-26', "Nov'26", '11/2026', '01/11/2026'].map(monthOf)).toEqual(Array(7).fill('2026-11'));
    expect([monthOf('Total'), monthOf(''), monthOf(null)]).toEqual([null, null, null]);
    expect([monthEnd('2026-11'), monthEnd('2027-02'), monthEnd('2028-02')]).toEqual(['2026-11-30', '2027-02-28', '2028-02-29']);
    expect(niceMonth('2026-11')).toBe('Nov 2026');
  });
});

describe('the heading row', () => {
  it('a person\'s row is never taken for the headings', () => {
    const grid = [['Leave register'], ['Emp Code', 'Name', 'Balance'], ['E1', 'Employee', 5]];
    expect(findBalanceHeaderRow(grid as any)).toBe(1);
    expect(findBalanceHeaderRow([['E1', 'Test One', 5], ['E2', 'Employee', 6]] as any)).toBe(-1);
    expect(readBalanceShape([['E1', 'Test One', 5]] as any).headerFound).toBe(false);
  });
});

describe('IDs with a tail for a second line of the same person', () => {
  it('OWN0049_A is OWN0049; names lose the same tail', () => {
    expect(['OWN0049_A', 'OWN0049-B', 'E12_ab', 'OWN0049', 'ABC_A', 'OWN0049_ABC'].map(baseEmployeeId)).toEqual(['OWN0049', 'OWN0049', 'E12', null, null, null]);
    expect(withoutTail('TEST ONE_A')).toBe('TEST ONE');
    expect(withoutTail('Test One')).toBe('Test One');
  });
});

describe('a workbook with several sheets', () => {
  it('knows which sheet holds the days left, and the month in its title', () => {
    const summary: any = [['Employee leave summary - April to November 2026'], ['FY 2026-27 (Apr-Mar)'], [], ['Employee ID', 'Employee Name', 'April', 'Total leaves', 'Leave credited (calculated)', 'Leave balance (days)'], ['E1', 'Test One', 1, 20, 14, -6]];
    expect(sheetCountedOn(summary, 3)).toBe('2026-11-30');
    expect(balanceRows(summary, 3, readBalanceShape(summary).columns)[0]).toMatchObject({ sheetId: 'E1', left: -6, problem: null });
    const credited: any = [['Employee ID', 'Employee Name', 'Leave Credited'], ['E1', 'Test One', 14]];
    const notes: any = [['No.', 'What was found'], [1, 'Blank cells']];
    expect([summary, credited, notes].map(sheetFit)).toEqual([2, 1, 0]);
  });
});
