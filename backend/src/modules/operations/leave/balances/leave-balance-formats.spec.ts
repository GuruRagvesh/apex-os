import * as ExcelJS from 'exceljs';
import { csvTemplate, jsonTemplate, leaveImportPrompt, LEAVE_HEADINGS, readLeaveUpload, xlsxTemplate } from './leave-balance-formats';
import { balanceRows, guessBalanceField, readBalanceShape } from './leave-balance-sheet';

const full = (over: Record<string, unknown>) => ({ 'Employee ID': 'E1', 'Employee Name': 'Test One', 'Balance Date': '2026-11-30', 'Leave Given': 14, 'Leave Used': 8.5, 'Leave Left': 5.5, 'Reason/Note': '', 'Source Sheet': 'S', 'Source Row': 2, ...over });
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
      'Employee ID': 'employeeId', 'Employee Name': 'employeeName', 'Balance Date': 'date',
      'Leave Given': 'allowed', 'Leave Used': 'used', 'Leave Left': 'left', 'Reason/Note': 'note',
      'Source Sheet': 'ignore', 'Source Row': 'ignore',
    });
  });

  it('templates hold headings only, no employee data', async () => {
    expect(csvTemplate()).toBe(`﻿Sheet,${LEAVE_HEADINGS.join(',')},Problem\r\n`);
    expect(JSON.parse(jsonTemplate())).toMatchObject({ format: 'apex-leave-balance-import', version: 1, columns: [...LEAVE_HEADINGS], rows: [], issues: [] });
    const wb = xlsxTemplate();
    expect(wb.worksheets.map((w) => w.name)).toEqual(['LEAVE BALANCES', 'ISSUES', 'HOW TO FILL']);
    expect(wb.worksheets[0].rowCount).toBe(1);
  });

  it('a file made from the earlier template (Month, Days left) still reads: every month kept, negative and half days kept; issues apart', async () => {
    const body = {
      format: 'apex-leave-balance-import', version: 1, columns: [],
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

  it('an empty Month or Balance Date column means HR picks the day, not a problem on every row', async () => {
    const body = { rows: [{ 'Employee ID': 'E1', 'Employee Name': 'Test One', Month: '', 'Days left': '9', 'Source sheet': 'S', 'Source row': '2' }], issues: [] };
    const { rows, shape } = await rowsOf(json(body), 'ai.json');
    expect(shape.columns.some((c) => c.field === 'month')).toBe(false);
    expect(rows[0]).toMatchObject({ sheetId: 'E1', left: 9, month: null, problem: null });
    const now = await rowsOf(json({ rows: [full({ 'Balance Date': '' })], issues: [] }), 'ai.json');
    expect(now.rows[0]).toMatchObject({ sheetId: 'E1', left: 5.5, month: null, problem: null });
  });

  it('a CSV from the template: ISSUES rows are taken out, row numbers stay those of the CSV', async () => {
    const csv = [
      `Sheet,${LEAVE_HEADINGS.join(',')},Problem`,
      'LEAVE BALANCES,E1,"One, Test",2026-11-30,,1,11,,Ledger,2,',
      'ISSUES,,,,,,,,Ledger,3,Repeated heading row',
      'LEAVE BALANCES,E2,Test Two,2026-11-30,,0,14,,Ledger,4,',
    ].join('\r\n');
    const { rows, issues } = await rowsOf(Buffer.from(csv), 'ai.csv');
    expect(rows.map((r) => [r.row, r.sheetId, r.sheetName, r.left])).toEqual([[2, 'E1', 'One, Test', 11], [4, 'E2', 'Test Two', 14]]);
    expect(issues).toEqual([{ sheet: 'Ledger', row: '3', problem: 'Repeated heading row' }]);
  });

  it('a filled Excel template: the ISSUES sheet is read as doubts, never as balances', async () => {
    const wb = xlsxTemplate();
    wb.getWorksheet('LEAVE BALANCES')!.addRow(['E1', 'Test One', new Date('2026-11-15T00:00:00Z'), 14, 16.5, -2.5, 'Shutdown days', 'Ledger', 2]);
    wb.getWorksheet('ISSUES')!.addRow(['Ledger', '9', 'Total row']);
    const { rows, issues } = await rowsOf(Buffer.from(await wb.xlsx.writeBuffer()), 'ai.xlsx');
    expect(rows).toEqual([expect.objectContaining({ month: '2026-11-15', allowed: 14, used: 16.5, left: -2.5, remark: 'Shutdown days', problem: null })]);
    expect(issues).toEqual([{ sheet: 'Ledger', row: '9', problem: 'Total row' }]);
  });

  it('a balance date is kept to the day; a month alone means its last day; a row without one is flagged', async () => {
    const dates = ['2026-11-30', '15/11/2026', '30 Nov 2026', 'Nov 2026', ''];
    const { rows } = await rowsOf(json({ rows: dates.map((d) => full({ 'Balance Date': d })), issues: [] }), 'ai.json');
    expect(rows.map((r) => r.month)).toEqual(['2026-11-30', '2026-11-15', '2026-11-30', '2026-11-30', null]);
    expect(rows[4].problem).toBe('No balance date on this row.');
  });

  it("reads HR's own summary: Total leaves beside Leave credited is what was used, and a formula that gives 0 is 0", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Leave Summary');
    ws.addRow(['Employee leave summary - April to November 2026']);
    ws.addRow(['Employee ID', 'Employee Name', 'Total leaves', 'Leave credited (calculated)', 'Leave balance (days)']);
    ws.addRow(['E1', 'Test One', { formula: 'SUM(1,-1)', result: 0 }, 14, { formula: '14-14', result: 0 }]);
    ws.addRow(['E2', 'Test Two', 16.5, 14, '(2.5)']);
    ws.addRow(['TOTAL', 'All employees', 16.5]);
    const { rows } = await rowsOf(Buffer.from(await wb.xlsx.writeBuffer()), 'hr.xlsx');
    expect(rows).toEqual([
      expect.objectContaining({ used: 0, allowed: 14, left: 0, problem: null }),
      expect.objectContaining({ left: -2.5, problem: null }),
      expect.objectContaining({ problem: 'A total line, not a person.' }),
    ]);
  });

  it('the Excel template checks what is typed: dates, half days, balances below 0', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await xlsxTemplate().xlsx.writeBuffer()) as any);
    const ws = wb.getWorksheet('LEAVE BALANCES')!;
    expect(ws.getCell('F2').dataValidation?.formulae?.[0]).toContain('F2>=-366');
    expect(ws.getCell('D2').dataValidation?.formulae?.[0]).toContain('D2>=0');
    expect(ws.getColumn(3).numFmt).toBe('yyyy-mm-dd');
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
      expect(p).toMatch(/Keep every month, not only the latest/);
      expect(p).toMatch(/\(2\.5\), 2\.5- and -2\.5 are all -2\.5/);
      expect(p).toMatch(/Never use today's date/);
      expect(p).toMatch(/never work it out from Leave Given and Leave Used/);
      expect(p).toMatch(/do not write one row per month/);
      expect(p).toMatch(/MERGED CELLS/);
      expect(p).toMatch(/list each one ONCE in the issues/);
      expect(p).toContain(LEAVE_HEADINGS.join(' | '));
      // Works with or without the template attached, as the attendance prompt does.
      expect(p).toMatch(/template itself is optional/);
      expect(p).toMatch(/Never stop, wait or ask for it/);
    }
    expect(leaveImportPrompt('xlsx')).toMatch(/named LEAVE BALANCES/);
    expect(leaveImportPrompt('csv')).toMatch(/Sheet = ISSUES/);
    expect(leaveImportPrompt('json')).toMatch(/valid JSON/);
  });
});
