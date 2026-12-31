import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { formatInTimeZone } from 'date-fns-tz';
import { TVAService } from '../../../../common/services/tva.service';
import { EventLoggerService, OperationalAction } from '../../../../common/services/event-logger.service';
import { LeaveBalancesService } from '../../../operations/leave/balances/leave-balances.service';
import { buildZip } from '../../attendance/console/export/zip';
import { XLSX_CONTENT_TYPE, ZIP_CONTENT_TYPE } from '../../attendance/console/export/monthly-attendance-report.service';
import { ANALYTICS_MAX_MONTHS } from '../attendance/hr-attendance.constants';
import type { ExportQueryDto } from '../attendance/hr-attendance.dto';
import { HrAttendanceService } from '../attendance/hr-attendance.service';
import { attendanceTables, exportRanges, monthsOf, writeFile, type DateRange, type ExportFormat, type ExportTable } from './hr-export.tables';

type Kind = 'attendance' | 'leave';
const TYPE: Record<ExportFormat, string> = { xlsx: XLSX_CONTENT_TYPE, csv: 'text/csv; charset=utf-8', json: 'application/json; charset=utf-8' };

/**
 * HR Management -> Attendance -> Export sheet: attendance days and leave
 * balances as Excel, CSV or JSON, one file or one zip. Reads only. Who the
 * viewer may see is the HR scope's answer; every filter only narrows it.
 * Leave balances are for HR and admins, as on their page.
 */
@Injectable()
export class HrExportService {
  constructor(
    private readonly tva: TVAService,
    private readonly attendance: HrAttendanceService,
    private readonly leave: LeaveBalancesService,
    private readonly events: EventLoggerService,
  ) {}

  people(viewer: any) {
    return this.attendance.exportPeople(viewer);
  }

  async export(viewer: any, query: ExportQueryDto): Promise<{ filename: string; contentType: string; buffer: Buffer }> {
    const kinds = [...new Set(query.data.split(','))] as Kind[];
    const formats = [...new Set(query.format.split(','))] as ExportFormat[];
    const zip = query.zip === 'true';
    if (!zip && kinds.length * formats.length > 1) throw new BadRequestException('Ask for one file, or for a zip.');
    const ranges = exportRanges(query.dateRanges, this.tva.companyToday());
    if (!ranges) throw new BadRequestException('One of the dates does not exist.');
    if (!ranges.length) throw new BadRequestException('Those dates have not come yet.');
    const months = monthsOf(ranges);
    if (months.length > ANALYTICS_MAX_MONTHS) throw new BadRequestException(`Choose at most ${ANALYTICS_MAX_MONTHS} months.`);

    const { scope, people } = await this.attendance.exportPeople(viewer);
    if (kinds.includes('leave') && scope !== 'COMPANY') throw new ForbiddenException('Leave balances can be exported by HR and admins.');
    const only = query.people?.split(',');

    const from = ranges[0].from;
    const to = ranges.reduce((last, r) => (r.to > last ? r.to : last), from);
    const about = { dates: ranges, generatedAt: this.tva.now().toISOString() };
    const files: Array<{ name: string; data: Buffer }> = [];
    const counts: Record<string, number> = {};
    for (const kind of kinds) {
      let tables: ExportTable[];
      let name: string;
      if (kind === 'attendance') {
        const days = await this.attendance.exportDays(viewer, months, { departmentId: query.departmentId, type: query.type, people: only });
        const made = attendanceTables(days, ranges, this.tva.companyToday());
        tables = [made.days, made.summary];
        name = `attendance-${from}-to-${to}`;
      } else {
        const ids = people
          .filter((p) => (!only || only.includes(p.id)) && (!query.departmentId || p.departmentId === query.departmentId) && (!query.type || p.type === query.type))
          .map((p) => p.id);
        const years = this.years(ranges);
        tables = [await this.balances(viewer, years, ids)];
        name = `leave-balances-${years.map((y) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`).join('-and-')}`;
      }
      counts[kind] = tables[0].rows.length;
      // One empty table is an answer in a zip with the other one, not on its own.
      if (!tables[0].rows.length && kinds.length === 1) throw new BadRequestException(kind === 'attendance' ? 'There is no attendance for these filters.' : 'There are no leave balances for these filters.');
      for (const format of formats) files.push({ name: `${name}.${format}`, data: await writeFile(format, kind, tables, about) });
    }
    if (Object.values(counts).every((n) => n === 0)) throw new BadRequestException('There is no data for these filters.');

    // Who exported what, as counts only.
    void this.events
      .log({
        actorId: viewer?.id ?? viewer?.sub,
        entityType: 'HrExport',
        entityId: `${from}..${to}`,
        action: OperationalAction.EXPORT_PERFORMED,
        metadata: { data: kinds, formats, zip, scope, dates: ranges, departmentId: query.departmentId ?? null, type: query.type ?? null, people: only?.length ?? null, rows: counts },
      })
      .catch(() => {});

    if (!zip) return { filename: files[0].name, contentType: TYPE[formats[0]], buffer: files[0].data };
    const now = this.tva.now();
    const at = formatInTimeZone(now, this.tva.companyTimezone(), 'yyyy-M-d-H-m-s').split('-').map(Number);
    return {
      filename: `apex-export-${from}-to-${to}.zip`,
      contentType: ZIP_CONTENT_TYPE,
      buffer: buildZip(files, { year: at[0], month: at[1], day: at[2], hour: at[3], minute: at[4], second: at[5] }),
    };
  }

  /** The financial years the dates fall in: a leave balance belongs to a whole year. */
  private years(ranges: DateRange[]): number[] {
    const years = new Set(monthsOf(ranges).map((m) => this.tva.financialYear(new Date(`${m}-15T12:00:00.000Z`)).startYear));
    return [...years].sort((a, b) => a - b);
  }

  /** Two years can have different columns (before and after the rules): every heading, blank where a year has none. */
  private async balances(viewer: any, years: number[], userIds: string[]): Promise<ExportTable> {
    const parts = [];
    for (const year of years) parts.push(await this.leave.asTable(viewer, { year: String(year), userIds }));
    const own = [...new Set(parts.flatMap((p) => p.headings))];
    return {
      name: 'LEAVE BALANCES',
      headings: ['Financial year', ...own],
      rows: parts.flatMap((p) => p.rows.map((r) => [p.label, ...own.map((h) => { const i = p.headings.indexOf(h); return i < 0 ? null : r[i] ?? null; })])),
    };
  }
}
