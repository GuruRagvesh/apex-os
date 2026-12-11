/**
 * Leave balance sheet: column guesses, reading days, rows that cannot be saved
 * (listed, never dropped), what is saved, and the pro rata check. Synthetic data.
 */
import { balanceRows, balanceToSave, dayIn, daysOf, guessBalanceField, niceDay, proRata, readBalanceShape, sheetCountedOn } from '../../src/modules/operations/leave/balances/leave-balance-sheet';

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
      [4, 'Test Three', 400, 'Days must be between 0 and 366.'],
      [5, 'Test Four', 2.3, 'Days must be whole or half days.'],
      [6, 'Test Five', null, 'No days written for this person.'],
      [7, '', 40, 'No name or Employee ID on this row (a total or a note).'],
      [8, 'Grand Total', 40, 'A total line, not a person.'],
    ]);
  });

  it('a "left" column saves the days left on the counted-on day; otherwise the days allowed for the year', () => {
    const row = { row: 2, sheetName: 'Test One', sheetId: '', allowed: 14, left: 6.5, used: 7.5, problem: null };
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
