import { ATTENDANCE_HEADINGS, ATTENDANCE_SPEC, attendanceImportPrompt } from './attendance-import-formats';
import { importContentType, importExtensionOf, importObjectKey } from './import-object-key';
import { guessField, readShape, sheetRows, type SheetSetup } from './sheet-layout';
import { csvTemplate, jsonTemplate, readTemplateUpload, xlsxTemplate } from './template-upload';

const json = (body: unknown) => Buffer.from(JSON.stringify(body));
const row = (over: Record<string, unknown>) => ({
  'Employee ID': 'E1', 'Employee Name': 'Test One', Date: '2026-11-02', Status: 'P', 'In time': '09:05', 'Out time': '18:30',
  'Half day': '', 'Leave type': '', Reason: '', 'Source sheet': 'Nov', 'Source row': '5', ...over,
});

describe('attendance import in three formats', () => {
  it('every template heading is one the sheet reader already knows; Source columns stay extra', () => {
    expect(Object.fromEntries(ATTENDANCE_HEADINGS.map((h) => [h, guessField(h)]))).toEqual({
      'Employee ID': 'employeeId', 'Employee Name': 'employeeName', Date: 'date', Status: 'status',
      'In time': 'punchIn', 'Out time': 'punchOut', 'Half day': 'halfDay', 'Leave type': 'leaveType', Reason: 'reason',
      'Source sheet': null, 'Source row': null,
    });
  });

  it('templates hold headings only, no employee data', () => {
    expect(csvTemplate(ATTENDANCE_SPEC)).toBe(`﻿Sheet,${ATTENDANCE_HEADINGS.join(',')},Problem\r\n`);
    expect(JSON.parse(jsonTemplate(ATTENDANCE_SPEC))).toMatchObject({ format: 'apex-attendance-import', version: 1, rows: [], issues: [] });
    const wb = xlsxTemplate(ATTENDANCE_SPEC);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['ATTENDANCE', 'ISSUES']);
    expect(wb.worksheets[0].rowCount).toBe(1);
  });

  it('a filled JSON reads as a daily sheet: codes kept as written, dates and times read, the source kept', async () => {
    const body = { rows: [row({}), row({ Date: '2026-11-03', Status: 'CL', 'In time': '', 'Out time': '', Reason: 'Family', 'Source row': '5' })], issues: [{ 'Source sheet': 'Nov', 'Source row': '40', Problem: 'Total row' }] };
    const { sheets, issues } = await readTemplateUpload(json(body), 'ai.json', ATTENDANCE_SPEC);
    expect(issues).toEqual([{ sheet: 'Nov', row: '40', problem: 'Total row' }]);
    const shape = readShape(sheets[0].grid, 'ai.json', '2026-12-15');
    expect(shape.layout).toBe('DAILY');
    expect(shape.codes.map((c) => [c.code, c.meaning])).toEqual([['P', 'PRESENT'], ['CL', 'LEAVE']]);
    const columns = Object.fromEntries(shape.columns.map((c) => [String(c.index), c.field]));
    const setup = { sheet: 'ATTENDANCE', headerRow: shape.headerRow, layout: 'DAILY', month: null, dateOrder: shape.dateOrder, columns, codes: Object.fromEntries(shape.codes.map((c) => [c.code, c.meaning])), people: {} } as unknown as SheetSetup;
    const rows = sheetRows(sheets[0].grid, setup, 'ai.json', () => 'u1');
    expect(rows.map((r) => [r.rawDate, Boolean(r.kept)])).toEqual([['2026-11-02', false], ['2026-11-03', false]]);
    expect(JSON.stringify(rows[0].source)).toContain('Source row');
  });

  it('a CSV from the template: ISSUES rows are taken out', async () => {
    const csv = [`Sheet,${ATTENDANCE_HEADINGS.join(',')},Problem`, 'ATTENDANCE,E1,Test One,2026-11-02,P,09:05,18:30,,,,Nov,5,', 'ISSUES,,,,,,,,,,Nov,40,Total row'].join('\r\n');
    const { sheets, issues } = await readTemplateUpload(Buffer.from(csv), 'ai.csv', ATTENDANCE_SPEC);
    expect(issues).toEqual([{ sheet: 'Nov', row: '40', problem: 'Total row' }]);
    expect(sheets[0].grid.filter((r) => r.length).length).toBe(2);
  });

  it('refuses other file types', async () => {
    await expect(readTemplateUpload(Buffer.from('x'), 'a.pdf', ATTENDANCE_SPEC)).rejects.toThrow('Upload an Excel (.xlsx), CSV (.csv) or JSON (.json) file.');
  });

  it('a JSON upload is stored as .json, never as .xlsx', () => {
    expect(importExtensionOf('ai.JSON')).toBe('json');
    expect(importContentType('json')).toBe('application/json');
    expect(importObjectKey('2026', 'b1', 'ai.json')).toBe('attendance-imports/2026/b1/source-ai.json');
  });

  it('each prompt asks for code, one row per person per day, codes as written, and its own output shape', () => {
    for (const f of ['xlsx', 'csv', 'json'] as const) {
      const p = attendanceImportPrompt(f);
      expect(p).toMatch(/Use code/);
      expect(p).toMatch(/one row per person on one day|one person on one day/);
      expect(p).toMatch(/EXACTLY as written/);
      expect(p).toMatch(/DAYS AS COLUMNS/);
      expect(p).toMatch(/do not guess/);
      expect(p).toContain(ATTENDANCE_HEADINGS.join(' | '));
    }
    expect(attendanceImportPrompt('csv')).toMatch(/Sheet = ISSUES/);
    expect(attendanceImportPrompt('json')).toMatch(/valid JSON/);
  });
});
