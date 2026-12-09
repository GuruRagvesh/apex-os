/**
 * R5: the monthly attendance report is unchanged by PR #268.
 *
 * #268 moved MonthlyAttendanceReportService's fact gathering into a shared
 * gather() so HR Attendance can use it. This suite pins the report's output for
 * a whole seeded month: every row and every column of the report, every cell of
 * every sheet of the downloaded workbook (.xlsx), and every file of the
 * downloaded CSV package (.zip). The golden digests in
 * __golden__/r5-monthly-report-2026-08.json were written by THIS suite running
 * against the service as it was on staging BEFORE #268 (95057806); the suite
 * then passes unchanged against the new code.
 *
 * File bytes are not compared across machines: the workbook's zip stamps entry
 * times and zlib output may differ between Node versions. The decoded content
 * is what the reader sees, and that is compared exactly.
 *
 * Regenerate only on purpose: WRITE_GOLDEN=1, against code whose output you
 * intend to become the new reference.
 *
 * August 2026 (weekly off: Sundays, 2nd and 4th Saturday). Synthetic people from
 * the standard seed:
 *   A  present every working day; an ABSENT row stored on Sunday 9 Aug (TE-981 case)
 *   B  present every working day; worked Sunday 16 Aug (TE-982 case)
 *   C  present every working day except Thursday 13 Aug, no row (TE-983 case)
 *   D  late, half day, paid leave, unpaid leave, absent, missing punch, a pending correction
 *   E, F and the three actors: no stored rows
 */
import { createHash } from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { inflateRawSync } from 'zlib';
import * as ExcelJS from 'exceljs';
import { buildHarness, Harness, seedCompany, Seed, givenAttendance, MONTH } from './harness';
import { TVAService } from '../../src/common/services/tva.service';
import { EventLoggerService } from '../../src/common/services/event-logger.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { BusinessCalendarService } from '../../src/modules/platform/attendance/calendar/business-calendar.service';
import { AttendanceConsoleService } from '../../src/modules/platform/attendance/console/attendance-console.service';
import { MonthlyAttendanceReportService } from '../../src/modules/platform/attendance/console/export/monthly-attendance-report.service';

const GOLDEN = join(__dirname, '__golden__', 'r5-monthly-report-2026-08.json');
const NOW = new Date('2026-12-04T06:00:00.000Z');
const T = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00.000Z`);
const noPunch = { punchInAt: null, punchOutAt: null };

/** JSON with object keys sorted, Dates as ISO strings. */
function canonical(value: unknown): string {
  const norm = (v: any): any => {
    if (v instanceof Date) return v.toISOString();
    if (Buffer.isBuffer(v)) return v.toString('base64');
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])]));
    return v;
  };
  return JSON.stringify(norm(value));
}
const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');

/** Every cell of every sheet: address, value (formula and result kept), number format. */
async function workbookContent(buffer: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as any);
  return wb.worksheets.map((ws) => {
    const cells: Array<[string, unknown, string | undefined]> = [];
    ws.eachRow({ includeEmpty: false }, (row) =>
      row.eachCell({ includeEmpty: false }, (cell) => cells.push([cell.address, cell.value, cell.numFmt])),
    );
    return { name: ws.name, cells };
  });
}

/** The files of a zip written by export/zip.ts, as text. */
function zipContent(buffer: Buffer) {
  const files: Array<{ name: string; text: string }> = [];
  let at = 0;
  while (buffer.readUInt32LE(at) === 0x04034b50) {
    const method = buffer.readUInt16LE(at + 8);
    const size = buffer.readUInt32LE(at + 18);
    const nameLength = buffer.readUInt16LE(at + 26);
    const extra = buffer.readUInt16LE(at + 28);
    const name = buffer.subarray(at + 30, at + 30 + nameLength).toString('utf8');
    const start = at + 30 + nameLength + extra;
    const data = buffer.subarray(start, start + size);
    files.push({ name, text: (method === 8 ? inflateRawSync(data) : data).toString('utf8') });
    at = start + size;
  }
  return files;
}

describe('R5 monthly attendance report golden output (PostgreSQL)', () => {
  let h: Harness;
  let seed: Seed;
  let reports: MonthlyAttendanceReportService;

  beforeAll(async () => {
    h = await buildHarness();
    const tva = h.moduleRef.get(TVAService);
    jest.spyOn(tva, 'now').mockReturnValue(new Date(NOW));
    const access = h.moduleRef.get(AccessPolicyService);
    const events = h.moduleRef.get(EventLoggerService);
    const calendar = new BusinessCalendarService(h.prisma, tva);
    const consoleService = new AttendanceConsoleService(
      h.prisma,
      tva,
      access,
      { isApproverFor: async () => true } as any,
      events,
      h.evaluator,
      { blockedFromLastRun: async () => null } as any,
      calendar,
      { getLeaveBalance: async () => ({ balance: 5 }) } as any,
    );
    reports = new MonthlyAttendanceReportService(h.prisma, tva, consoleService, calendar, events, access);

    seed = await seedCompany(h.prisma);
    const [y, m] = MONTH.split('-').map(Number);
    const working: string[] = (await calendar.classifyMonth(y, m)).days.filter((d: any) => d.isWorkingDay).map((d: any) => d.businessDate);
    const { A, B, C, D } = seed.employees;
    for (const date of working) {
      await givenAttendance(h.prisma, A.id, date, { status: 'PRESENT' });
      await givenAttendance(h.prisma, B.id, date, { status: 'PRESENT' });
      if (date !== `${MONTH}-13`) await givenAttendance(h.prisma, C.id, date, { status: 'PRESENT' });
    }
    await givenAttendance(h.prisma, A.id, `${MONTH}-09`, { status: 'ABSENT', calculationReason: 'NO_ATTENDANCE', ...noPunch });
    await givenAttendance(h.prisma, B.id, `${MONTH}-16`, { status: 'WEEKLY_OFF', punchInAt: T(`${MONTH}-16`, '04:30'), punchOutAt: T(`${MONTH}-16`, '09:30') });
    const mixed: Record<string, Record<string, any>> = {
      [working[0]]: { status: 'LATE', lateMinutes: 15, punchInAt: T(working[0], '04:20') },
      [working[1]]: { status: 'HALF_DAY', calculationReason: 'REFINED_SHORT_DAY' },
      [working[2]]: { status: 'LEAVE', calculationReason: 'APPROVED_PAID_LEAVE', leaveDeducted: 1, ...noPunch },
      [working[3]]: { status: 'LWP', calculationReason: 'APPROVED_UNPAID_LEAVE', lwpDeducted: 1, ...noPunch },
      [working[4]]: { status: 'ABSENT', calculationReason: 'NO_ATTENDANCE', ...noPunch },
      [working[5]]: { status: 'MISSING_PUNCH', punchOutAt: null },
    };
    for (const date of working) await givenAttendance(h.prisma, D.id, date, mixed[date] ?? { status: 'PRESENT' });
    await h.prisma.attendanceRegularization.create({
      data: {
        id: 'rg-r5-d', userId: D.id, date: new Date(`${working[5]}T00:00:00.000Z`), requestType: 'MISSING_PUNCH',
        reason: 'Forgot to punch out.', status: 'PENDING', createdAt: T(working[6], '05:00'),
      } as any,
    });
  });

  afterAll(async () => {
    jest.useRealTimers();
    await h?.close();
  });

  async function outputs() {
    const actor = seed.actors.admin;
    const report = await reports.build(actor, { month: MONTH });
    // Pin Date only (the workbook's zip stamps entry times with the clock).
    jest.useFakeTimers({
      now: NOW,
      doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance'],
    });
    try {
      const xlsx = await reports.export(actor, { month: MONTH }, 'xlsx');
      const zip = await reports.export(actor, { month: MONTH }, 'zip');
      return { report, xlsx, zip };
    } finally {
      jest.useRealTimers();
    }
  }

  it('report rows, workbook cells and CSV files equal the pre-#268 golden output', async () => {
    const { report, xlsx, zip } = await outputs();
    const parts = {
      metadata: canonical(report.metadata),
      warnings: canonical(report.warnings),
      dailyRows: canonical(report.dailyRows),
      monthlySummaryRows: canonical(report.monthlySummaryRows),
      xlsxFilename: xlsx.filename,
      xlsxCells: canonical(await workbookContent(xlsx.buffer)),
      zipFilename: zip.filename,
      zipFiles: canonical(zipContent(zip.buffer)),
    };
    const actual = {
      counts: { dailyRows: report.dailyRows.length, monthlySummaryRows: report.monthlySummaryRows.length },
      digests: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, sha(v)])),
      // Readable copy of the summary, so a failure shows which figure moved.
      monthlySummary: JSON.parse(parts.monthlySummaryRows),
      // Bytes, for a same-machine before/after check only (not asserted).
      bytesSha256: { xlsx: sha(xlsx.buffer), zip: sha(zip.buffer) },
    };

    if (process.env.WRITE_GOLDEN === '1') {
      if (!existsSync(join(__dirname, '__golden__'))) mkdirSync(join(__dirname, '__golden__'));
      writeFileSync(GOLDEN, JSON.stringify(actual, null, 1) + '\n');
    }
    const golden = JSON.parse(readFileSync(GOLDEN, 'utf8'));
    expect(actual.counts).toEqual(golden.counts);
    expect(actual.monthlySummary).toEqual(golden.monthlySummary);
    expect(actual.digests).toEqual(golden.digests);
  });

  it('the three HR cases read in the report as the approved rules say', async () => {
    const { report } = await outputs();
    const row = (id: string) => report.monthlySummaryRows.find((r) => r.userId === id)!.values;
    const day = (id: string, date: string) => report.dailyRows.find((r) => r.userId === id && r.businessDate === date)!.values.attendanceStatus;
    const working = row(seed.employees.A.id).workingDays as number;
    expect(row(seed.employees.A.id)).toMatchObject({ presentDays: working, absentDays: 0, unresolvedDays: 1, attendancePercent: null });
    expect(day(seed.employees.A.id, `${MONTH}-09`)).toBe('Needs Review / Unresolved');
    expect(row(seed.employees.B.id)).toMatchObject({ workingDays: working, presentDays: working + 1, unresolvedDays: 0 });
    expect(day(seed.employees.B.id, `${MONTH}-16`)).toBe('Holiday Worked');
    expect(row(seed.employees.C.id)).toMatchObject({ workingDays: working, presentDays: working - 1, unresolvedDays: 1, attendancePercent: null });
    expect(day(seed.employees.C.id, `${MONTH}-13`)).toBe('Needs Review / Unresolved');
  });

  it('the HR path (buildForPopulation) gives the same report for the same people', async () => {
    const build = (reports as any).buildForPopulation;
    if (typeof build !== 'function') return; // the pre-#268 service, used only to write the golden file
    const { report } = await outputs();
    const ids = report.monthlySummaryRows.map((r) => r.userId);
    const viaHr = await build.call(reports, MONTH, ids, 'COMPANY');
    expect(canonical(viaHr.dailyRows)).toBe(canonical(report.dailyRows));
    expect(canonical(viaHr.monthlySummaryRows)).toBe(canonical(report.monthlySummaryRows));
    expect(canonical(viaHr.warnings)).toBe(canonical(report.warnings));
  });
});
