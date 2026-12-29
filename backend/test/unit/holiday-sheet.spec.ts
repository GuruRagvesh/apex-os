/**
 * The holiday list as a sheet: headings in HR's own words, dates, weekdays and
 * statuses, and the three templates reading back as they were filled.
 */
import * as ExcelJS from 'exceljs';
import { dayMatches, HOLIDAY_HEADINGS, holidayColumns, holidayCsvTemplate, holidayImportPrompt, holidayJsonTemplate, holidayStatusOf, holidayXlsxTemplate, readHolidaySheets, readHolidayUpload } from '../../src/modules/platform/attendance/calendar/holidays/holiday-sheet';

const grid = (...rows: any[][]) => readHolidaySheets([{ name: 'Sheet 1', grid: rows }]);

describe('headings', () => {
  it('reads a printed list whose status column is called Holiday', () => {
    expect(holidayColumns(['SL No', 'Date', 'Day', 'Occasion', 'Holiday'])).toEqual({ date: 1, day: 2, occasion: 3, status: 4 });
  });
  it('reads "Holiday" as the name when there is no other name column', () => {
    expect(holidayColumns(['Date', 'Day', 'Holiday'])).toEqual({ date: 0, day: 1, occasion: 2, status: -1 });
    expect(holidayColumns(['Date', 'Holiday Name', 'Type'])).toMatchObject({ occasion: 1, status: 2 });
  });
  it('is not fooled by another sheet', () => {
    expect(holidayColumns(['Employee', 'Date', 'Status'])).toBeNull();
    expect(grid(['Employee', 'Punch in']).found).toBe(false);
  });
});

describe('rows', () => {
  it('reads printed dates under a title, and skips blank lines and repeated headings', () => {
    const { found, rows } = grid(['My Company'], [], ['Sr. no.', 'Date', 'Day', 'Occasion'], ['01', '01-Jan-27', 'Friday', "New Year's Day"], [], ['Sr. no.', 'Date', 'Day', 'Occasion'], ['02', '26-Jan-27', 'Tuesday', 'Republic Day']);
    expect(found).toBe(true);
    expect(rows.map((r) => [r.row, r.date, r.occasion, r.status])).toEqual([[4, '2027-01-01', "New Year's Day", 'Holiday'], [7, '2027-01-26', 'Republic Day', 'Holiday']]);
  });
  it('keeps a row it cannot read, with what was written', () => {
    const { rows } = grid(['Date', 'Occasion', 'Status'], ['Third Friday', 'Test Day', 'Half day']);
    expect(rows[0]).toMatchObject({ date: null, rawDate: 'Third Friday', status: null, rawStatus: 'Half day' });
  });
  it('knows a holiday, an optional one and neither', () => {
    expect(['', 'Holiday', 'Public Holiday', 'Closed'].map(holidayStatusOf)).toEqual(['Holiday', 'Holiday', 'Holiday', 'Holiday']);
    expect(['Optional', 'Restricted Holiday', 'optional holiday'].map(holidayStatusOf)).toEqual(['Optional Holiday', 'Optional Holiday', 'Optional Holiday']);
    expect(['Half day', 'Working', 'Not a holiday'].map(holidayStatusOf)).toEqual([null, null, null]);
  });
  it('compares the weekday with the date', () => {
    expect([dayMatches('2027-01-26', 'Tuesday'), dayMatches('2027-01-26', 'Tue'), dayMatches('2027-01-26', ''), dayMatches('2027-01-26', 'Monday')]).toEqual([true, true, true, false]);
  });
});

describe('templates', () => {
  const expected = [['2027-01-26', 'Tuesday', 'Republic Day', 'Holiday'], ['2027-03-05', 'Friday', 'Test, "Quoted" Day', 'Optional Holiday']];
  const read = async (buffer: Buffer, name: string) => readHolidaySheets((await readHolidayUpload(buffer, name)).sheets).rows.map((r) => [r.date, r.day, r.occasion, r.status]);

  it('Excel: the headings, real dates, a drop-down for the status, and it reads back', async () => {
    const wb = holidayXlsxTemplate();
    const ws = wb.worksheets[0];
    expect(wb.worksheets.map((s) => s.name)).toEqual(['HOLIDAYS', 'ISSUES', 'HOW TO FILL']);
    expect((ws.getRow(1).values as any[]).slice(1)).toEqual([...HOLIDAY_HEADINGS]);
    ws.addRow([1, new Date('2027-01-26T00:00:00Z'), 'Tuesday', 'Republic Day', 'Holiday']);
    ws.addRow([2, new Date('2027-03-05T00:00:00Z'), 'Friday', 'Test, "Quoted" Day', 'Optional Holiday']);
    const bytes = Buffer.from(await wb.xlsx.writeBuffer());
    expect(await read(bytes, 'h.xlsx')).toEqual(expected);
    const again = new ExcelJS.Workbook();
    await again.xlsx.load(bytes as any);
    expect(JSON.stringify((again.worksheets[0] as any).dataValidations.model)).toContain('Holiday,Optional Holiday');
  });
  it('CSV and JSON read back, and issues stay apart', async () => {
    const csv = `${holidayCsvTemplate()}HOLIDAYS,1,2027-01-26,Tuesday,Republic Day,Holiday,,,\r\nHOLIDAYS,2,2027-03-05,Friday,"Test, ""Quoted"" Day",Optional Holiday,,,\r\nISSUES,,,,,,Page 1,9,Date not clear\r\n`;
    expect(await read(Buffer.from(csv), 'h.csv')).toEqual(expected);
    expect((await readHolidayUpload(Buffer.from(csv), 'h.csv')).issues).toEqual([{ sheet: 'Page 1', row: '9', problem: 'Date not clear' }]);
    const body = JSON.parse(holidayJsonTemplate());
    body.rows = expected.map(([d, day, o, s], i) => ({ 'Sr. No.': i + 1, Date: d, Day: day, Occasion: o, Status: s }));
    expect(await read(Buffer.from(JSON.stringify(body)), 'h.json')).toEqual(expected);
  });
  it('the prompt names every heading and never asks for the template', () => {
    for (const f of ['xlsx', 'csv', 'json'] as const) {
      const p = holidayImportPrompt(f);
      for (const h of HOLIDAY_HEADINGS) expect(p).toContain(h);
      expect(p).toContain('Never stop, wait or ask for it');
    }
  });
});
