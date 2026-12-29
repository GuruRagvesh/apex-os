/** Export sheet: dates, tables, formats, zip and who may export what. Synthetic people. */
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ExportQueryDto } from '../../src/modules/platform/hr-analytics/attendance/hr-attendance.dto';
import { HrExportService } from '../../src/modules/platform/hr-analytics/export/hr-export.service';
import { attendanceTables, clock12, exportRanges, monthsOf, workTime, type ReportDay } from '../../src/modules/platform/hr-analytics/export/hr-export.tables';

const day = (userId: string, businessDate: string, over: Record<string, string | number | null> = {}): ReportDay => ({
  userId, businessDate,
  values: { employeeId: userId.toUpperCase(), employeeName: `Test ${userId}`, department: 'Ops', attendanceStatus: 'Present', punchIn: '09:30', punchOut: '18:42', presenceHours: 9.2, lateArrival: 'No', leaveType: null, remarks: '', ...over },
});
const DAYS = [
  day('e1', '2026-12-01'),
  day('e1', '2026-12-02', { attendanceStatus: 'Late', lateArrival: 'Yes' }),
  day('e1', '2026-12-03', { attendanceStatus: 'Approved Leave', leaveType: 'Casual', punchIn: null, punchOut: null, presenceHours: null, lateArrival: null }),
  day('e1', '2026-12-20', { attendanceStatus: 'Weekly Off', punchIn: null, punchOut: null, presenceHours: null }),
  day('e2', '2026-12-01', { attendanceStatus: 'Not Yet Joined' }),
  day('e2', '2026-12-02', { attendanceStatus: 'Needs Review / Unresolved', employeeName: '=Evil' }),
];

function rig(scope: 'COMPANY' | 'TEAM' = 'COMPANY') {
  const attendance: any = {
    exportPeople: jest.fn(async () => ({ scope, people: [{ id: 'e1', departmentId: 'd1', type: 'FULL_TIME' }, { id: 'e2', departmentId: 'd2', type: 'INTERN' }] })),
    exportDays: jest.fn(async () => DAYS),
  };
  const leave: any = { asTable: jest.fn(async (_v: any, q: any) => (q.year === '2025' ? { year: 2025, label: 'FY 25–26', headings: ['Name', 'Days'], rows: [['Test e1', 14]] } : { year: 2026, label: 'FY 26–27', headings: ['Name', 'Left now'], rows: q.userIds.map((id: string) => [`Test ${id}`, -6.5]) })) };
  const log = jest.fn(async () => undefined);
  const tva: any = {
    companyToday: () => '2026-12-29', companyTimezone: () => 'Asia/Kolkata', now: () => new Date('2026-12-29T06:00:00.000Z'),
    financialYear: (d: Date) => ({ startYear: d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1 }),
  };
  return { service: new HrExportService(tva, attendance, leave, { log } as any), attendance, leave, log };
}
const HR = { id: 'hr' };

describe('dates', () => {
  it('none = this month so far; nothing after today; several ranges sorted', () => {
    expect(exportRanges(undefined, '2026-12-29')).toEqual([{ from: '2026-12-01', to: '2026-12-29' }]);
    expect(exportRanges('2026-12-15..2026-12-31;2026-11-01..2026-11-10', '2026-12-29')).toEqual([{ from: '2026-11-01', to: '2026-11-10' }, { from: '2026-12-15', to: '2026-12-29' }]);
    expect(exportRanges('2027-01-01..2027-01-05', '2026-12-29')).toEqual([]);
    expect(exportRanges('2026-02-30', '2026-12-29')).toBeNull();
    expect(monthsOf([{ from: '2026-11-28', to: '2027-01-02' }])).toEqual(['2026-11', '2026-12', '2027-01']);
  });
});

describe('the attendance tables', () => {
  it('12-hour punches and work time as in the template', () => {
    expect([clock12('09:05'), clock12('18:42'), clock12('00:10'), clock12('12:00'), clock12(null)]).toEqual(['09:05 AM', '06:42 PM', '12:10 AM', '12:00 PM', null]);
    expect([workTime(9.2), workTime(0), workTime(171.5), workTime(null)]).toEqual(['09:12:00', '00:00:00', '171:30:00', null]);
  });

  it('only the days asked for, without days before joining; the summary counts exactly those', () => {
    const { days, summary } = attendanceTables(DAYS, [{ from: '2026-12-01', to: '2026-12-03' }]);
    expect(days.rows.map((r) => [r[1], r[3], r[5], r[6]])).toEqual([
      ['=Evil', '2026-12-02', 'Needs Review / Unresolved', '09:30 AM'],
      ['Test e1', '2026-12-01', 'Present', '09:30 AM'],
      ['Test e1', '2026-12-02', 'Late', '09:30 AM'],
      ['Test e1', '2026-12-03', 'Approved Leave', null],
    ]);
    const one = Object.fromEntries(summary.headings.map((h, i) => [h, summary.rows[1][i]]));
    expect(one).toMatchObject({ Present: 2, Leave: 1, 'Weekly offs': 0, 'To check': 0, 'Late days': 1, 'Total Work Time': '18:24:00' });
  });
});

describe('shift, sessions and today', () => {
  const NOW = '2026-12-29';
  const future = { attendanceStatus: 'Future / Not Yet Applicable', schedule: 'Scheduled Workday', punchIn: null, punchOut: null, presenceHours: null, lateArrival: null };
  const read = (days: ReportDay[]) => {
    const { days: t, summary } = attendanceTables(days, [{ from: NOW, to: NOW }], NOW);
    return { rows: t.rows.map((r) => Object.fromEntries(t.headings.map((h, i) => [h, r[i]]))), summary };
  };

  it('every session of a day, and the shift', () => {
    const [r] = read([{ ...day('e1', NOW), shift: '9:30–18:30', sessions: [{ start: '09:30', end: '13:00' }, { start: '14:00', end: '18:42' }] }]).rows;
    expect(r).toMatchObject({ Shift: '9:30–18:30', Sessions: 2, 'Session times': '09:30 AM–01:00 PM, 02:00 PM–06:42 PM', Status: 'Present' });
  });

  it('today, before it is settled: still working, gone home, not come, and a day off; never counted as to check', () => {
    const { rows, summary } = read([
      { ...day('a', NOW, future), sessions: [{ start: '09:30', end: null }] },
      { ...day('b', NOW, future), sessions: [{ start: '09:30', end: '12:30' }] },
      { ...day('c', NOW, future), sessions: [] },
      { ...day('d', NOW, { ...future, schedule: 'Weekly Off' }), sessions: [] },
    ]);
    expect(rows.map((r) => [r.Status, r['Punch In'], r['Punch Out'], r['Total Work Time'], r['Session times']])).toEqual([
      ['Today, not final', '09:30 AM', null, null, '09:30 AM–still in'],
      ['Today, not final', '09:30 AM', '12:30 PM', '03:00:00', '09:30 AM–12:30 PM'],
      ['Today, no punch yet', null, null, null, null],
      ['Weekly Off', null, null, null, null],
    ]);
    const at = (h: string) => summary.rows.map((r) => r[summary.headings.indexOf(h)]);
    expect(at('To check')).toEqual([0, 0, 0, 0]);
    expect(at('Weekly offs')).toEqual([0, 0, 0, 1]);
  });
});

describe('the files', () => {
  it('Excel: days and summary sheets, formula-safe', async () => {
    const { service, log } = rig();
    const out = await service.export(HR, { data: 'attendance', format: 'xlsx' });
    expect(out.filename).toBe('attendance-2026-12-01-to-2026-12-29.xlsx');
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(out.buffer as any);
    expect(book.worksheets.map((w) => w.name)).toEqual(['ATTENDANCE', 'SUMMARY']);
    expect(book.worksheets[0].getCell('B2').value).toBe("'=Evil");
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ actorId: 'hr', action: 'EXPORT_PERFORMED', metadata: expect.objectContaining({ rows: { attendance: 5 } }) }));
  });

  it('CSV keeps a balance below 0 a number; JSON has one object per row', async () => {
    const { service } = rig();
    const csv = (await service.export(HR, { data: 'leave', format: 'csv' })).buffer.toString('utf8');
    expect(csv).toBe('\uFEFFFinancial year,Name,Left now\r\nFY 26–27,Test e1,-6.5\r\nFY 26–27,Test e2,-6.5\r\n');
    const json = JSON.parse((await service.export(HR, { data: 'attendance', format: 'json' })).buffer.toString('utf8'));
    expect(json).toMatchObject({ format: 'apex-attendance-export', dates: [{ from: '2026-12-01', to: '2026-12-29' }] });
    expect(json.rows).toHaveLength(5);
    expect(json.summary).toHaveLength(2);
  });

  it('zip holds every file; more than one file without a zip is refused', async () => {
    const { service } = rig();
    const out = await service.export(HR, { data: 'attendance,leave', format: 'xlsx,csv,json', zip: 'true' });
    expect(out).toMatchObject({ filename: 'apex-export-2026-12-01-to-2026-12-29.zip', contentType: 'application/zip' });
    const names = out.buffer.toString('latin1').match(/(attendance|leave-balances)-[\d\-to]+\.(xlsx|csv|json)/g)!;
    expect(new Set(names).size).toBe(6);
    await expect(service.export(HR, { data: 'attendance,leave', format: 'csv' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('filters reach both kinds of data', async () => {
    const { service, attendance, leave } = rig();
    await service.export(HR, { data: 'attendance,leave', format: 'csv', zip: 'true', departmentId: 'd1', people: 'e1,e2', dateRanges: '2026-11-01..2026-12-05' });
    expect(attendance.exportDays).toHaveBeenCalledWith(HR, ['2026-11', '2026-12'], { departmentId: 'd1', type: undefined, people: ['e1', 'e2'] });
    expect(leave.asTable).toHaveBeenCalledWith(HR, { year: '2026', userIds: ['e1'] });
  });

  it('dates over two financial years: both, each named, blank where a year has no such column', async () => {
    const csv = (await rig().service.export(HR, { data: 'leave', format: 'csv', dateRanges: '2026-03-20..2026-04-10', people: 'e1' })).buffer.toString('utf8');
    expect(csv.trim().split('\r\n').slice(1)).toEqual(['FY 25–26,Test e1,14,', 'FY 26–27,Test e1,,-6.5']);
  });
});

describe('refusals', () => {
  it('leave balances are for HR and admins', async () => {
    await expect(rig('TEAM').service.export(HR, { data: 'leave', format: 'csv' })).rejects.toBeInstanceOf(ForbiddenException);
    expect((await rig('TEAM').service.export(HR, { data: 'attendance', format: 'csv' })).filename).toContain('attendance-');
  });

  it('more than 12 months, dates to come and nothing found say why', async () => {
    const { service, attendance } = rig();
    await expect(service.export(HR, { data: 'attendance', format: 'csv', dateRanges: '2025-01-01..2026-12-01' })).rejects.toThrow('Choose at most 12 months.');
    await expect(service.export(HR, { data: 'attendance', format: 'csv', dateRanges: '2027-01-01' })).rejects.toThrow('Those dates have not come yet.');
    attendance.exportDays.mockResolvedValue([]);
    await expect(service.export(HR, { data: 'attendance', format: 'csv' })).rejects.toThrow('There is no attendance for these filters.');
  });

  it('the query accepts only its own words', () => {
    const errors = (q: object) => validateSync(plainToInstance(ExportQueryDto, q)).map((e) => e.property);
    expect(errors({ data: 'attendance,leave', format: 'xlsx,csv,json', zip: 'true', dateRanges: '2026-12-01..2026-12-05;2026-12-09', people: 'a,b' })).toEqual([]);
    expect(errors({ data: 'salary', format: 'pdf', dateRanges: 'x', people: "a';--" }).sort()).toEqual(['data', 'dateRanges', 'format', 'people']);
    expect(errors({}).sort()).toEqual(['data', 'format']);
  });
});
