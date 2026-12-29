/**
 * Export sheet: the two tables and the three file formats. Pure functions; the
 * service reads the data. Attendance uses the headings of the attendance
 * template (12-hour punches, 09:12:00 work time) with the
 * department, shift and every session added, and a summary per person. Statuses are the monthly report's own.
 */
import * as ExcelJS from 'exceljs';
import { toCsv } from '../../../../common/analytics/safe-csv';
import { safeCell } from '../attendance/hr-attendance.compute';

export type ExportFormat = 'xlsx' | 'csv' | 'json';
export type Cell = string | number | null;
export interface ExportTable { name: string; headings: string[]; rows: Cell[][] }
export interface DateRange { from: string; to: string }
/** One day of one person, as the monthly attendance report gives it. */
export interface ReportDay {
  userId: string;
  businessDate: string;
  values: Record<string, string | number | null>;
  /** "9:30–18:30" from the attendance profile in force that day. */
  shift?: string | null;
  /** Every punch-in to punch-out, "HH:mm"; no end = still in. */
  sessions?: Array<{ start: string; end: string | null }>;
}

const REAL_DAY = (d: string) => !Number.isNaN(Date.parse(`${d}T00:00:00.000Z`)) && new Date(`${d}T00:00:00.000Z`).toISOString().slice(0, 10) === d;

/** The chosen ranges, nothing after today; none chosen = this month so far. Null = a date that does not exist. */
export function exportRanges(value: string | undefined, today: string): DateRange[] | null {
  if (!value) return [{ from: `${today.slice(0, 7)}-01`, to: today }];
  const out: DateRange[] = [];
  for (const piece of value.split(';')) {
    const [a, b = a] = piece.split('..');
    if (!REAL_DAY(a) || !REAL_DAY(b)) return null;
    const [from, to] = a <= b ? [a, b] : [b, a];
    if (from <= today) out.push({ from, to: to > today ? today : to });
  }
  return out.sort((a, b) => a.from.localeCompare(b.from));
}

export function monthsOf(ranges: DateRange[]): string[] {
  const months = new Set<string>();
  for (const r of ranges) {
    for (let m = r.from.slice(0, 7); m <= r.to.slice(0, 7);) {
      months.add(m);
      const [y, n] = m.split('-').map(Number);
      m = n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, '0')}`;
    }
  }
  return [...months].sort();
}

/** "18:42" -> "06:42 PM". */
export function clock12(v: unknown): string | null {
  const m = /^(\d{2}):(\d{2})/.exec(String(v ?? ''));
  if (!m) return null;
  const h = Number(m[1]);
  return `${String(h % 12 || 12).padStart(2, '0')}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

/** 9.2 hours -> "09:12:00". */
export function workTime(hours: unknown): string | null {
  if (typeof hours !== 'number') return null;
  const minutes = Math.round(hours * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00`;
}

/** Days a person was not employed for, or that have not come yet, are not attendance. */
const NOT_A_DAY = new Set(['Not Yet Joined', 'Post Employment', 'Future / Not Yet Applicable']);
/** Summary column for each day status of the report. */
const COUNTED: Record<string, string> = {
  Present: 'Present', Late: 'Present', 'Short Hours': 'Present', 'Holiday Worked': 'Present', 'Half Day': 'Half days',
  'Approved Leave': 'Leave', 'LWP / Unpaid Leave': 'Unpaid leave', Absent: 'Absent', 'Weekly Off': 'Weekly offs', Holiday: 'Holidays',
};
/** Today before its result is settled: the report calls it a day to come, the export says what is known now. */
const TODAY_IN = 'Today, not final';
const TODAY_NO_PUNCH = 'Today, no punch yet';
const NOT_COUNTED = new Set(['Attendance Not Required', TODAY_IN, TODAY_NO_PUNCH]);
const minutes = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

function today(d: ReportDay): ReportDay {
  const { schedule } = d.values;
  const all = d.sessions ?? [];
  if (!all.length) return { ...d, values: { ...d.values, attendanceStatus: schedule === 'Weekly Off' || schedule === 'Holiday' ? schedule : TODAY_NO_PUNCH } };
  const last = all[all.length - 1].end;
  const done = all.every((s) => s.end);
  return {
    ...d,
    values: {
      ...d.values,
      attendanceStatus: TODAY_IN,
      punchIn: all[0].start,
      punchOut: last,
      presenceHours: done ? all.reduce((n, s) => n + Math.max(0, minutes(s.end!) - minutes(s.start)), 0) / 60 : null,
    },
  };
}

const TOTALS = ['Present', 'Half days', 'Leave', 'Unpaid leave', 'Absent', 'Weekly offs', 'Holidays', 'To check'];

export const ATTENDANCE_EXPORT_HEADINGS = ['Employee ID', 'Employee Name', 'Department', 'Date', 'Shift', 'Status', 'Punch In', 'Punch Out', 'Total Work Time', 'Sessions', 'Session times', 'Late', 'Leave Type', 'Reason/Note'];

export function attendanceTables(days: ReportDay[], ranges: DateRange[], now?: string): { days: ExportTable; summary: ExportTable } {
  const kept = days
    .map((d) => (d.businessDate === now && d.values.attendanceStatus === 'Future / Not Yet Applicable' ? today(d) : d))
    .filter((d) => ranges.some((r) => d.businessDate >= r.from && d.businessDate <= r.to) && !NOT_A_DAY.has(String(d.values.attendanceStatus)))
    .sort((a, b) => String(a.values.employeeName).localeCompare(String(b.values.employeeName)) || a.userId.localeCompare(b.userId) || a.businessDate.localeCompare(b.businessDate));
  const people = new Map<string, { who: Cell[]; counts: Record<string, number>; late: number; hours: number }>();
  const rows = kept.map((d) => {
    const v = d.values;
    const p = people.get(d.userId) ?? { who: [], counts: {}, late: 0, hours: 0 };
    p.who = [v.employeeId, v.employeeName, v.department];
    const column = COUNTED[String(v.attendanceStatus)] ?? (NOT_COUNTED.has(String(v.attendanceStatus)) ? '' : 'To check');
    if (column) p.counts[column] = (p.counts[column] ?? 0) + 1;
    if (v.lateArrival === 'Yes') p.late += 1;
    if (typeof v.presenceHours === 'number') p.hours += v.presenceHours;
    people.set(d.userId, p);
    return [v.employeeId, v.employeeName, v.department, d.businessDate, d.shift ?? null, v.attendanceStatus, clock12(v.punchIn), clock12(v.punchOut), workTime(v.presenceHours), d.sessions?.length || null, d.sessions?.map((s) => `${clock12(s.start)}–${s.end ? clock12(s.end) : 'still in'}`).join(', ') || null, v.lateArrival, v.leaveType, v.remarks || null];
  });
  return {
    days: { name: 'ATTENDANCE', headings: ATTENDANCE_EXPORT_HEADINGS, rows },
    summary: {
      name: 'SUMMARY',
      headings: ['Employee ID', 'Employee Name', 'Department', ...TOTALS, 'Late days', 'Total Work Time'],
      rows: [...people.values()].map((p) => [...p.who, ...TOTALS.map((t) => p.counts[t] ?? 0), p.late, workTime(p.hours)]),
    },
  };
}

/** One file. Excel gets every table as a sheet; CSV holds one table, the first. */
export async function writeFile(format: ExportFormat, kind: 'attendance' | 'leave', tables: ExportTable[], about: Record<string, unknown>): Promise<Buffer> {
  const [main, ...more] = tables;
  if (format === 'csv') return Buffer.from(toCsv(main.headings, main.rows), 'utf8');
  if (format === 'json') {
    const objects = (t: ExportTable) => t.rows.map((r) => Object.fromEntries(t.headings.map((h, i) => [h, r[i] ?? null])));
    return Buffer.from(JSON.stringify({ format: kind === 'attendance' ? 'apex-attendance-export' : 'apex-leave-balance-export', version: 1, ...about, columns: main.headings, rows: objects(main), ...Object.fromEntries(more.map((t) => [t.name.toLowerCase(), objects(t)])) }, null, 2), 'utf8');
  }
  const book = new ExcelJS.Workbook();
  book.creator = 'Apex OS';
  for (const t of tables) {
    const sheet = book.addWorksheet(t.name);
    sheet.addRow(t.headings).font = { bold: true };
    for (const r of t.rows) sheet.addRow(r.map(safeCell));
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: t.headings.length } };
    t.headings.forEach((h, i) => {
      const longest = t.rows.reduce((n, r) => Math.max(n, String(r[i] ?? '').length), h.length);
      sheet.getColumn(i + 1).width = Math.min(44, longest + 3);
    });
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}
