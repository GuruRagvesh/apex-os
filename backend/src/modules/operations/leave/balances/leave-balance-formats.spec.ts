import { csvTemplate, jsonTemplate, leaveImportPrompt, LEAVE_HEADINGS, readLeaveUpload, xlsxTemplate } from './leave-balance-formats';
import { balanceRows, guessBalanceField, readBalanceShape } from './leave-balance-sheet';

const json = (body: unknown) => Buffer.from(JSON.stringify(body));
const rowsOf = async (buffer: Buffer, name: string) => {
  const { sheets, issues } = await readLeaveUpload(buffer, name);
  const shape = readBalanceShape(sheets[0].grid);
  return { rows: balanceRows(sheets[0].grid, shape.headerRow, shape.columns), shape, issues };
};

describe('leave balance import in three formats', () => {
  it('every template heading is one Apex already reads; Source columns are left alone', () => {
    const fields = Object.fromEntries(LEAVE_HEADINGS.map((h) => [h, guessBalanceField(h)]));
    expect(fields).toEqual({
      'Employee ID': 'employeeId', 'Employee Name': 'employeeName', Month: 'month',
      'Days allowed': 'allowed', 'Days used': 'used', 'Days left': 'left',
      'Source sheet': 'ignore', 'Source row': 'ignore',
    });
  });

  it('templates hold headings only, no employee data', async () => {
    expect(csvTemplate()).toBe(`﻿Sheet,${LEAVE_HEADINGS.join(',')},Problem\r\n`);
    expect(JSON.parse(jsonTemplate())).toEqual({ format: 'apex-leave-balance-import', version: 1, columns: [...LEAVE_HEADINGS], rows: [], issues: [] });
    const wb = xlsxTemplate();
    expect(wb.worksheets.map((w) => w.name)).toEqual(['LEAVE BALANCES', 'ISSUES']);
    expect(wb.worksheets[0].rowCount).toBe(1);
  });

  it('a JSON file reads like a month-by-month sheet: every month kept, negative and half days kept; issues apart', async () => {
    const body = {
      format: 'apex-leave-balance-import', version: 1, columns: LEAVE_HEADINGS,
      rows: [
        { 'Employee ID': 'E1', 'Employee Name': 'Test One', Month: '2026-10', 'Days allowed': '', 'Days used': '1', 'Days left': '12.5', 'Source sheet': 'Ledger', 'Source row': '2' },
        { 'Employee ID': 'E1', 'Employee Name': 'Test One', Month: '2026-11', 'Days allowed': '', 'Days used': 2, 'Days left': -1.5, 'Source sheet': 'Ledger', 'Source row': '3' },
      ],
      issues: [{ 'Source sheet': 'Ledger', 'Source row': '4', Problem: 'Total row' }],
    };
    const { rows, issues } = await rowsOf(json(body), 'ai.json');
    expect(rows.map((r) => [r.sheetId, r.month, r.left, r.used, r.problem])).toEqual([
      ['E1', '2026-10', 12.5, 1, null],
      ['E1', '2026-11', -1.5, 2, null],
    ]);
    expect(issues).toEqual([{ sheet: 'Ledger', row: '4', problem: 'Total row' }]);
  });

  it('an empty Month column means one balance per person, not "No month" on every row', async () => {
    const body = { rows: [{ 'Employee ID': 'E1', 'Employee Name': 'Test One', Month: '', 'Days left': '9', 'Source sheet': 'S', 'Source row': '2' }], issues: [] };
    const { rows, shape } = await rowsOf(json(body), 'ai.json');
    expect(shape.columns.some((c) => c.field === 'month')).toBe(false);
    expect(rows[0]).toMatchObject({ sheetId: 'E1', left: 9, month: null, problem: null });
  });

  it('a CSV from the template: ISSUES rows are taken out, row numbers stay those of the CSV', async () => {
    const csv = [
      `Sheet,${LEAVE_HEADINGS.join(',')},Problem`,
      'LEAVE BALANCES,E1,"One, Test",2026-11,,1,11,Ledger,2,',
      'ISSUES,,,,,,,Ledger,3,Repeated heading row',
      'LEAVE BALANCES,E2,Test Two,2026-11,,0,14,Ledger,4,',
    ].join('\r\n');
    const { rows, issues } = await rowsOf(Buffer.from(csv), 'ai.csv');
    expect(rows.map((r) => [r.row, r.sheetId, r.sheetName, r.left])).toEqual([[2, 'E1', 'One, Test', 11], [4, 'E2', 'Test Two', 14]]);
    expect(issues).toEqual([{ sheet: 'Ledger', row: '3', problem: 'Repeated heading row' }]);
  });

  it('a filled Excel template: the ISSUES sheet is read as doubts, never as balances', async () => {
    const wb = xlsxTemplate();
    wb.getWorksheet('LEAVE BALANCES')!.addRow(['E1', 'Test One', '2026-11', '', '1', '11', 'Ledger', '2']);
    wb.getWorksheet('ISSUES')!.addRow(['Ledger', '9', 'Total row']);
    const { rows, issues } = await rowsOf(Buffer.from(await wb.xlsx.writeBuffer()), 'ai.xlsx');
    expect(rows).toHaveLength(1);
    expect(issues).toEqual([{ sheet: 'Ledger', row: '9', problem: 'Total row' }]);
  });

  it('refuses other file types and broken JSON, saying what to do', async () => {
    await expect(readLeaveUpload(Buffer.from('x'), 'a.pdf')).rejects.toThrow('Upload an Excel (.xlsx), CSV (.csv) or JSON (.json) file.');
    await expect(readLeaveUpload(Buffer.from('{ nope'), 'a.json')).rejects.toThrow(/The JSON could not be read/);
    await expect(readLeaveUpload(json({ sheets: {} }), 'a.json')).rejects.toThrow('The JSON needs a "rows" list, as in the JSON template.');
  });

  it('each prompt asks for code, exact copies, every month, and its own output shape', () => {
    for (const f of ['xlsx', 'csv', 'json'] as const) {
      const p = leaveImportPrompt(f);
      expect(p).toMatch(/Use code/);
      expect(p).toMatch(/keep every month, not only the latest/);
      expect(p).toMatch(/negative balances/);
      expect(p).toMatch(/MERGED CELLS/);
      expect(p).toMatch(/list it ONCE in the issues/);
      expect(p).toContain(LEAVE_HEADINGS.join(' | '));
      // Works with or without the template attached, as the attendance prompt does.
      expect(p).toMatch(/template itself is optional/);
      expect(p).toMatch(/Never stop, wait or ask for it/);
      expect(p).not.toMatch(/HOW TO FILL/i);
    }
    expect(leaveImportPrompt('xlsx')).toMatch(/named LEAVE BALANCES/);
    expect(leaveImportPrompt('csv')).toMatch(/Sheet = ISSUES/);
    expect(leaveImportPrompt('json')).toMatch(/valid JSON/);
  });
});
