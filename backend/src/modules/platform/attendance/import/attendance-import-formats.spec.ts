import * as ExcelJS from 'exceljs';
import { ATTENDANCE_HEADINGS, ATTENDANCE_SPEC, attendanceImportPrompt } from './attendance-import-formats';
import { importContentType, importExtensionOf, importObjectKey } from './import-object-key';
import { guessField, readShape, sheetRows, type SheetSetup } from './sheet-layout';
import { csvTemplate, jsonTemplate, readTemplateUpload, xlsxTemplate } from './template-upload';

const json = (body: unknown) => Buffer.from(JSON.stringify(body));
const row = (over: Record<string, unknown>) => ({
  'Employee ID': 'E1', 'Employee Name': 'Test One', Date: '2026-11-02', Status: 'P', 'Punch In': '09:05 AM', 'Punch Out': '06:30 PM',
  'Half Day': '', 'Total Work Time': '09:25:00', 'Leave Type': '', 'Reason/Note': '', 'Source Sheet': 'Nov', 'Source Row': 5, ...over,
});

describe('attendance import in three formats', () => {
  it('every template heading is one the sheet reader already knows; Source columns stay extra', () => {
    expect(Object.fromEntries(ATTENDANCE_HEADINGS.map((h) => [h, guessField(h)]))).toEqual({
      'Employee ID': 'employeeId', 'Employee Name': 'employeeName', Date: 'date', Status: 'status',
      'Punch In': 'punchIn', 'Punch Out': 'punchOut', 'Half Day': 'halfDay', 'Total Work Time': null, 'Leave Type': 'leaveType', 'Reason/Note': 'reason',
      'Source Sheet': null, 'Source Row': null,
    });
  });

  it('templates hold headings only, no employee data', () => {
    expect(csvTemplate(ATTENDANCE_SPEC)).toBe(`﻿Sheet,${ATTENDANCE_HEADINGS.join(',')},Problem\r\n`);
    expect(JSON.parse(jsonTemplate(ATTENDANCE_SPEC))).toMatchObject({ format: 'apex-attendance-import', version: 1, rows: [], issues: [] });
    const wb = xlsxTemplate(ATTENDANCE_SPEC);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['ATTENDANCE', 'ISSUES', 'HOW TO FILL']);
    expect(wb.worksheets[0].rowCount).toBe(1);
  });

  it('a filled JSON reads as a daily sheet: codes kept as written, dates and times read, the source kept', async () => {
    const body = { rows: [row({}), row({ Date: '2026-11-03', Status: 'CL', 'Punch In': '', 'Punch Out': '', 'Reason/Note': 'Family' })], issues: [{ 'Source sheet': 'Nov', 'Source row': '40', Problem: 'Total row' }] };
    const { sheets, issues } = await readTemplateUpload(json(body), 'ai.json', ATTENDANCE_SPEC);
    expect(issues).toEqual([{ sheet: 'Nov', row: '40', problem: 'Total row' }]);
    const shape = readShape(sheets[0].grid, 'ai.json', '2026-12-15');
    expect(shape.layout).toBe('DAILY');
    expect(shape.codes.map((c) => [c.code, c.meaning])).toEqual([['P', 'PRESENT'], ['CL', 'LEAVE']]);
    const columns = Object.fromEntries(shape.columns.map((c) => [String(c.index), c.field]));
    const setup = { sheet: 'ATTENDANCE', headerRow: shape.headerRow, layout: 'DAILY', month: null, dateOrder: shape.dateOrder, columns, codes: Object.fromEntries(shape.codes.map((c) => [c.code, c.meaning])), people: {} } as unknown as SheetSetup;
    const rows = sheetRows(sheets[0].grid, setup, 'ai.json', () => 'u1');
    expect(rows.map((r) => [r.rawDate, Boolean(r.kept)])).toEqual([['2026-11-02', false], ['2026-11-03', false]]);
    expect([rows[0].rawPunchIn, rows[0].rawPunchOut]).toEqual(['09:05', '18:30']);
    expect(JSON.stringify(rows[0].source)).toContain('Source Row');
  });

  it('a CSV from the template: ISSUES rows are taken out', async () => {
    const csv = [`Sheet,${ATTENDANCE_HEADINGS.join(',')},Problem`, 'ATTENDANCE,E1,Test One,2026-11-02,P,09:05 AM,06:30 PM,,,,,Nov,5,', 'ISSUES,,,,,,,,,,,Nov,40,Total row'].join('\r\n');
    const { sheets, issues } = await readTemplateUpload(Buffer.from(csv), 'ai.csv', ATTENDANCE_SPEC);
    expect(issues).toEqual([{ sheet: 'Nov', row: '40', problem: 'Total row' }]);
    expect(sheets[0].grid.filter((r) => r.length).length).toBe(2);
  });

  /** Reads an upload the way the import does, with every guess accepted. */
  const readBack = async (buffer: Buffer, name: string) => {
    const { sheets } = await readTemplateUpload(buffer, name, ATTENDANCE_SPEC);
    const shape = readShape(sheets[0].grid, name, '2026-12-15');
    const columns = Object.fromEntries(shape.columns.map((c) => [String(c.index), c.field]));
    const setup = { sheet: sheets[0].name, headerRow: shape.headerRow, layout: 'DAILY', month: null, dateOrder: shape.dateOrder, columns, codes: {}, people: {} } as unknown as SheetSetup;
    return {
      names: sheets.map((s) => s.name),
      rows: sheetRows(sheets[0].grid, setup, name, () => 'u1').filter((r) => !r.kept).map((r) => [r.rawDate, r.rawStatus, r.rawPunchIn, r.rawPunchOut, r.rawHalfDay, r.rawLeaveType, r.rawReason]),
    };
  };
  const DAYS = [
    ['E1', 'Test One', '2026-04-01', 'Present', '09:30 AM', '06:42 PM', '', '09:12:00', '', 'Client visit', 'Apr', 2],
    ['E1', 'Test One', '2026-04-02', 'Half Day', '12:15 PM', '06:30 PM', 'Second half', '', 'Casual', 'Other half on leave', 'Apr', 3],
    ['E1', 'Test One', '2026-04-03', 'Leave', '', '', '', '', 'Comp-off', 'Worked on Sunday', 'Apr', 4],
  ];
  const READ = [
    ['2026-04-01', 'PRESENT', '09:30', '18:42', '', '', 'Client visit'],
    ['2026-04-02', 'HALF_DAY', '12:15', '18:30', 'Second half', 'CASUAL', 'Other half on leave'],
    ['2026-04-03', 'LEAVE', '', '', '', 'COMP_OFF', 'Worked on Sunday'],
  ];

  it('the same days filled in Excel, CSV and JSON read the same; the instructions sheet is never data', async () => {
    const wb = xlsxTemplate(ATTENDANCE_SPEC);
    DAYS.forEach((d) => wb.worksheets[0].addRow(d));
    const xlsx = await readBack(Buffer.from(await wb.xlsx.writeBuffer()), 'april.xlsx');
    expect(xlsx).toEqual({ names: ['ATTENDANCE'], rows: READ });
    const csv = csvTemplate(ATTENDANCE_SPEC) + DAYS.map((d) => ['ATTENDANCE', ...d, ''].join(',')).join('\r\n');
    expect((await readBack(Buffer.from(csv), 'april.csv')).rows).toEqual(READ);
    const body = { ...JSON.parse(jsonTemplate(ATTENDANCE_SPEC)), rows: DAYS.map((d) => Object.fromEntries(ATTENDANCE_HEADINGS.map((h, i) => [h, d[i]]))) };
    expect((await readBack(json(body), 'april.json')).rows).toEqual(READ);
  });

  it('files made from the earlier template (In time, Out time, Reason) still read', async () => {
    const old = ['Employee ID', 'Employee Name', 'Date', 'Status', 'In time', 'Out time', 'Half day', 'Leave type', 'Reason', 'Source sheet', 'Source row'];
    const day = ['E1', 'Test One', '2026-04-01', 'Present', '09:30', '18:42', '', '', 'Client visit', 'Apr', '2'];
    expect((await readBack(Buffer.from([old, day].map((r) => r.join(',')).join('\r\n')), 'old.csv')).rows).toEqual([READ[0]]);
    expect((await readBack(json({ rows: [Object.fromEntries(old.map((h, i) => [h, day[i]]))] }), 'old.json')).rows).toEqual([READ[0]]);
  });

  it('the Excel template offers the agreed lists, and JSON names them', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await xlsxTemplate(ATTENDANCE_SPEC).xlsx.writeBuffer()) as any);
    const ws = wb.getWorksheet('ATTENDANCE')!;
    expect([ws.getCell('D2'), ws.getCell('G2'), ws.getCell('I6001')].map((c) => c.dataValidation?.formulae)).toEqual([
      ['"Present,Absent,Half Day,Leave,LWP"'], ['"First half,Second half"'], ['"Casual,Emergency,Sick,Comp-off"'],
    ]);
    expect(JSON.parse(jsonTemplate(ATTENDANCE_SPEC)).columnFormats['Leave Type'].choices).toEqual(['Casual', 'Emergency', 'Sick', 'Comp-off']);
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
      expect(p).toMatch(/18:30 = 06:30 PM/);
      expect(p).toMatch(/09:12:00/);
      expect(p).not.toMatch(/In time|Out time|in 24-hour time/);
      const rules = [...p.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
      expect(rules).toEqual(rules.map((_, i) => i + 1));
    }
    expect(attendanceImportPrompt('csv')).toContain(csvTemplate(ATTENDANCE_SPEC).replace(/^\uFEFF/, '').trim());
    expect(attendanceImportPrompt('csv')).toMatch(/Sheet = ISSUES/);
    expect(attendanceImportPrompt('json')).toMatch(/valid JSON/);
  });

  it('each prompt works without the template attached', () => {
    for (const f of ['xlsx', 'csv', 'json'] as const) {
      const p = attendanceImportPrompt(f);
      expect(p).toMatch(/template itself is optional/);
      expect(p).toMatch(/Never stop, wait or ask for it/);
      expect(p).not.toMatch(/two files|template I attached/);
    }
  });

  it('the JSON skeleton in the prompt, once filled, is read by Apex', async () => {
    const line = attendanceImportPrompt('json').split('\n').find((l) => l.startsWith('- Start from exactly this: '))!;
    const file = JSON.parse(line.replace('- Start from exactly this: ', ''));
    file.rows.push({ 'Employee ID': 'OWN0000', 'Employee Name': 'Asha Example', Date: '2026-04-01', Status: 'P', 'Punch In': '09:30 AM' });
    const { sheets } = await readTemplateUpload(Buffer.from(JSON.stringify(file)), 'ai.json', ATTENDANCE_SPEC);
    expect(sheets[0].grid).toHaveLength(2);
  });
});
