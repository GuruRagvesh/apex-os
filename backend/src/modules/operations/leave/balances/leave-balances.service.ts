/**
 * HR Management -> Attendance -> Leave balances.
 *
 * One row per person for a financial year: what they are allowed (their own
 * balance from the sheet import or an edit, else the leave policy's days), what
 * Apex has counted as used and waiting, what is left, and the pro rata check.
 * Import: HR's balance sheet in any layout, read first (nothing written), then
 * saved for everyone at once. Admin and Super Admin change balances; HR and
 * admins see them.
 */
import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { toCsv } from '../../../../common/analytics/safe-csv';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { LeaveBalanceService } from '../leave-balance.service';
import { LeaveLedgerService, type PersonLeaveYear } from '../../../platform/attendance/rules/leave-ledger.service';
import { DAY_UNITS, daysToUnits, unitsNumber, unitsText } from '../../../platform/attendance/rules/attendance-rules';
import { pickAccount, sureMatches } from '../../assets/asset-holder-match';
import { csvTemplate, jsonTemplate, leaveImportPrompt, readLeaveUpload, xlsxTemplate } from './leave-balance-formats';
import type { Cell } from '../../../platform/attendance/import/import-rows';
import { balanceRows, balanceToSave, baseEmployeeId, BALANCE_FIELDS, dayIn, niceDay, nicePeriod, periodEnd, proRata, readBalanceShape, sheetCountedOn, sheetFit, topRows, withoutTail, type BalanceSetup, type SheetBalanceRow } from './leave-balance-sheet';

export interface LeaveBalanceLine {
  userId: string;
  name: string;
  employeeId: string | null;
  department: string | null;
  joinedOn: string | null;
  /** Started as an intern on this day, when HR recorded one. */
  internFrom: string | null;
  leftOn: string | null;
  /** No longer works here: deactivated, or past the last working day. */
  hasLeft: boolean;
  /** POLICY = no own balance (the policy's days); ALLOWED = days for the year; LEFT_ON_DATE = days left on asOfDate. */
  kind: 'POLICY' | 'ALLOWED' | 'LEFT_ON_DATE';
  /** The days the balance starts from (allowed for the year, or left on asOfDate). Null = no policy and no own balance. */
  days: number | null;
  asOfDate: string | null;
  source: 'POLICY' | 'SHEET' | 'MANUAL';
  note: string | null;
  updatedOn: string | null;
  updatedBy: string | null;
  /** Paid days of approved leave counted against it (after asOfDate for LEFT_ON_DATE). */
  used: number;
  /** Days of leave waiting for approval. */
  waiting: number;
  left: number | null;
  /** The leave policy's days for the full year, and pro rata for the part of the year employed / earned so far. */
  policyDays: number | null;
  proRataYear: number | null;
  proRataToDate: number | null;
  /** Set when the attendance and leave rules decide this year: the balance worked out from the days. Amounts are exact text ("8 2/3"). */
  rules: {
    given: string;
    used: string;
    left: string;
    salary: string;
    /** Set for someone without a salary: days leave could not cover, which cut nothing. */
    overLeave: string | null;
    pools: Array<{ name: 'Casual' | 'Emergency' | 'Monthly'; left: string }>;
    recordedThrough: string | null;
    /** HR's own figure from a sheet or an edit, and how far Apex is from it on that day. "0" = they agree. */
    check: { sheet: string; apex: string; difference: string } | null;
    /**
     * The balance starts from HR's sheet: this much was left on this day. Given and used are the year's totals when
     * the sheet gave them (`totals`); else they count from that day.
     */
    startsFrom: { date: string; left: string; totals: boolean } | null;
  } | null;
}

/** Which people and which year (its first calendar year; default: this one). */
export interface BalanceListQuery { year?: string; departmentId?: string; search?: string; userIds?: string[] }

type Person = { id: string; name: string; legalName: string | null; employeeId: string | null; joiningDate: Date | null; internshipStartedOn: Date | null; lastWorkingDate: Date | null; isActive?: boolean; role: { name: string } | null; department: { name: string } | null };

/** Pro rata analysis: kept, left out of the download until the owner confirms the earning rules (9 Dec 2026). */
const SHOW_PRO_RATA = false;
/** One earlier value of a person's balance, kept in employee_leave_balances.history (oldest first). */
interface HistoryEntry {
  kind: 'ALLOWED' | 'LEFT_ON_DATE';
  days: number;
  asOfDate: string | null;
  source: 'SHEET' | 'MANUAL';
  note: string | null;
  importId?: string | null;
  givenDays?: number | null;
  usedDays?: number | null;
  actorId: string;
  actorName?: string | null;
  at: string;
}

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const daysOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));
/** The sheet's given and used are already saved, or the sheet has none to save. */
const sameTotals = (before: any, v: { given?: number | null; used?: number | null }) =>
  (v.given == null || daysOrNull(before.givenDays) === v.given) && (v.used == null || daysOrNull(before.usedDays) === v.used);
/** Deactivated (someone whose account is not switched on yet has not left), or past the last working day. */
const hasLeft = (p: Pick<Person, 'isActive' | 'lastWorkingDate' | 'joiningDate'>, today: string) =>
  (!!p.lastWorkingDate && day(p.lastWorkingDate)! < today) || (p.isActive === false && !(p.joiningDate && day(p.joiningDate)! > today));
const DAY = /^\d{4}-\d{2}-\d{2}$/;

@Injectable()
export class LeaveBalancesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly access: AccessPolicyService,
    private readonly balances: LeaveBalanceService,
    @Optional() private readonly ledger?: LeaveLedgerService,
  ) {}

  private mayView(actor: any) {
    if (!this.access.isHrOrAdmin(actor)) throw new ForbiddenException('Only HR or an administrator can see leave balances.');
  }

  private mayChange(actor: any) {
    if (!this.access.isAdmin(actor)) throw new ForbiddenException('Only an Admin or Super Admin can change leave balances.');
  }

  private table(): any {
    const t = (this.prisma as any).employeeLeaveBalance;
    if (!t) throw new BadRequestException('Leave balances need the employee_leave_balances migration first.');
    return t;
  }

  /** The financial year asked for (its start year), else this one. */
  private yearOf(year?: number | string): number {
    if (year === undefined || year === '' || year === null) return this.tva.financialYear().startYear;
    const n = Number(year);
    if (!Number.isInteger(n) || n < 2000 || n > 2100) throw new BadRequestException('year must be the year the financial year starts in, e.g. 2026');
    return n;
  }

  private bounds(year: number) {
    const b = this.tva.financialYearBounds(`${year}-${year + 1}`);
    return { start: this.tva.companyBusinessDate(b.start), end: this.tva.companyBusinessDate(b.end), startAt: b.start, endAt: b.end };
  }

  /** Everyone employed for some part of the year (system accounts left out). */
  private people(year: number, where: BalanceListQuery = {}): Promise<Person[]> {
    const { start, end } = this.bounds(year);
    const q = where.search?.trim();
    return this.prisma.user.findMany({
      where: {
        isSystemAccount: false,
        ...(where.userIds ? { id: { in: where.userIds } } : {}),
        AND: [
          { OR: [{ lastWorkingDate: null }, { lastWorkingDate: { gte: new Date(`${start}T00:00:00.000Z`) } }] },
          { OR: [{ joiningDate: null }, { joiningDate: { lte: new Date(`${end}T23:59:59.000Z`) } }, { internshipStartedOn: { lte: new Date(`${end}T23:59:59.000Z`) } }] },
          ...(q ? [{ OR: [{ name: { contains: q, mode: 'insensitive' as const } }, { employeeId: { contains: q, mode: 'insensitive' as const } }] }] : []),
        ],
        ...(where.departmentId ? { departmentId: where.departmentId === 'none' ? null : where.departmentId } : {}),
      },
      select: { id: true, name: true, legalName: true, employeeId: true, joiningDate: true, internshipStartedOn: true, lastWorkingDate: true, isActive: true, role: { select: { name: true } }, department: { select: { name: true } } },
      orderBy: { name: 'asc' },
    }) as Promise<Person[]>;
  }

  async list(actor: any, query: BalanceListQuery) {
    this.mayView(actor);
    const year = this.yearOf(query.year);
    const { start, end } = this.bounds(year);
    const today = this.tva.companyToday();
    const people = await this.people(year, query);
    let own: any[] = [];
    try {
      own = await this.table().findMany({ where: { financialYear: year, userId: { in: people.map((p) => p.id) } } });
    } catch (error: any) {
      if (error?.code !== 'P2021' && !(error instanceof BadRequestException)) throw error;
    }
    const ownBy = new Map(own.map((r: any) => [r.userId, r]));
    const lines: LeaveBalanceLine[] = [];
    // A few people at a time: each balance reads the person's leave and calendar.
    for (let i = 0; i < people.length; i += 8) {
      const chunk = await Promise.all(people.slice(i, i + 8).map((p) => this.line(p, year, ownBy.get(p.id), { start, end, today })));
      lines.push(...chunk);
    }
    const departments = await this.prisma.department.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
    const thisYear = this.tva.financialYear().startYear;
    return {
      year,
      label: `FY ${String(year % 100).padStart(2, '0')}–${String((year + 1) % 100).padStart(2, '0')}`,
      from: start,
      to: end,
      today,
      /** The attendance and leave rules decide this year: change leave with an adjustment, not a new balance. */
      ruled: (await this.ledger?.governs(year)) ?? false,
      years: [thisYear + 1, thisYear, thisYear - 1, thisYear - 2],
      departments: departments.map((d) => ({ id: d.id, label: d.name })),
      can: { change: this.access.isAdmin(actor), edit: this.access.isHrOrAdmin(actor) },
      lines,
    };
  }

  private async line(p: Person, year: number, own: any, range: { start: string; end: string; today: string }): Promise<LeaveBalanceLine> {
    const [balance, policyDays, ruled] = await Promise.all([
      this.balances.getLeaveBalance(p.id, year).catch(() => null),
      this.balances.policyAllocation(p.id, year).catch(() => null),
      this.ledger ? this.ledger.personYear(p.id, year) : null,
    ]);
    const share = proRata({ policyDays, fyStart: range.start, fyEnd: range.end, joinedOn: day(p.joiningDate), leftOn: day(p.lastWorkingDate), today: range.today });
    const used = balance?.approved ?? 0;
    const days = ruled ? balance?.allocation ?? null : own ? Number(own.days) : balance?.allocation ?? null;
    const round = (n: number) => Math.round(n * 100) / 100;
    return {
      userId: p.id,
      name: p.name,
      employeeId: p.employeeId,
      department: p.department?.name ?? null,
      joinedOn: day(p.joiningDate),
      internFrom: day(p.internshipStartedOn),
      leftOn: day(p.lastWorkingDate),
      hasLeft: hasLeft(p, range.today),
      kind: own ? own.kind : 'POLICY',
      days: days === null ? null : round(days),
      asOfDate: own?.asOfDate ? day(new Date(own.asOfDate)) : null,
      source: own ? own.source : 'POLICY',
      note: own?.note ?? null,
      updatedOn: own ? own.updatedAt.toISOString() : null,
      updatedBy: own?.actorName ?? null,
      used: Math.round(used * 100) / 100,
      waiting: Math.round((balance?.pending ?? 0) * 100) / 100,
      left: ruled ? round(ruled.left / DAY_UNITS) : days === null ? null : round(days - used),
      policyDays,
      proRataYear: share.year,
      proRataToDate: share.toDate,
      rules: ruled ? this.ruledLine(ruled, own) : null,
    };
  }

  private ruledLine(y: PersonLeaveYear, own: any): LeaveBalanceLine['rules'] {
    const pools = y.intern
      ? [{ name: 'Monthly' as const, left: unitsText(y.pools.MONTHLY.left) }]
      : [{ name: 'Casual' as const, left: unitsText(y.pools.CASUAL.left) }, { name: 'Emergency' as const, left: unitsText(y.pools.EMERGENCY.left) }];
    let check: NonNullable<LeaveBalanceLine['rules']>['check'] = null;
    if (own && !y.startsFrom) {
      const apex = y.given + y.adjusted;
      const sheet = daysToUnits(Number(own.days));
      check = { sheet: `${unitsText(sheet)} for the year`, apex: unitsText(apex), difference: unitsText(apex - sheet) };
    }
    // HR's sheet says what was given and used up to its day; what came after is added.
    const totals = !!y.startsFrom && own?.givenDays != null && own?.usedDays != null;
    const given = totals ? daysToUnits(Number(own.givenDays)) + (y.given - y.startsFrom!.units) + y.adjusted : y.given + y.adjusted;
    const used = totals ? daysToUnits(Number(own.usedDays)) + y.used : y.used;
    return { given: unitsText(given), used: unitsText(used), left: unitsText(y.left), salary: unitsText(y.unpaid), overLeave: y.noSalary ? unitsText(y.overLeave) : null, pools, recordedThrough: y.recordedThrough, check, startsFrom: y.startsFrom ? { date: y.startsFrom.date, left: unitsText(y.startsFrom.units), totals } : null };
  }

  /** The list as a table, the columns the page shows. Amounts are numbers; the caller writes the file. */
  async asTable(actor: any, query: BalanceListQuery): Promise<{ year: number; label: string; headings: string[]; rows: Array<Array<string | number | null>> }> {
    const data = await this.list(actor, query);
    const who = (l: LeaveBalanceLine) => [l.name, l.employeeId, l.department, l.joinedOn, l.internFrom, l.leftOn ?? (l.hasLeft ? 'Left, no date saved' : null)];
    if (data.ruled) {
      // As decimals: a spreadsheet reads "1/3" as the first of March.
      const decimal = (text?: string | null) => (text === undefined || text === null ? null : Number(unitsNumber(text)));
      return {
        year: data.year,
        label: data.label,
        headings: ['Name', 'Employee ID', 'Department', 'Joined', 'Intern from', 'Left', 'Leave given', 'Used', 'Waiting', 'Left now', 'Casual left', 'Emergency left', 'Intern month left', 'Cut from salary', 'Over leave (no salary)', 'HR sheet', 'Difference from sheet'],
        rows: data.lines.map((l) => [...who(l), decimal(l.rules?.given), decimal(l.rules?.used), l.waiting, decimal(l.rules?.left), ...['Casual', 'Emergency', 'Monthly'].map((n) => decimal(l.rules?.pools.find((p) => p.name === n)?.left)), decimal(l.rules?.salary), decimal(l.rules?.overLeave), (l.rules?.startsFrom ? `${l.rules.startsFrom.left} left on ${niceDay(l.rules.startsFrom.date)}` : l.rules?.check?.sheet) ?? null, decimal(l.rules?.check?.difference)]),
      };
    }
    const from = (l: LeaveBalanceLine) => (l.source === 'POLICY' ? 'Leave policy' : l.source === 'SHEET' ? 'Sheet import' : 'Edited');
    return {
      year: data.year,
      label: data.label,
      headings: ['Name', 'Employee ID', 'Department', 'Joined', 'Intern from', 'Left', 'Balance from', 'Days', 'Counted on', 'Used', 'Waiting', 'Left now', 'Policy days', ...(SHOW_PRO_RATA ? ['Pro rata (year)', 'Pro rata (to date)'] : []), 'Note'],
      rows: data.lines.map((l) => [...who(l), from(l), l.days, l.asOfDate, l.used, l.waiting, l.left, l.policyDays, ...(SHOW_PRO_RATA ? [l.proRataYear, l.proRataToDate] : []), l.note]),
    };
  }

  /** The list as CSV. */
  async csv(actor: any, query: BalanceListQuery) {
    const t = await this.asTable(actor, query);
    return { filename: `leave-balances-${t.year}-${t.year + 1}.csv`, body: toCsv(t.headings, t.rows) };
  }

  /** One person's balance, set by an Admin or Super Admin. A note says why. */
  async setOne(actor: any, userId: string, input: { year?: number | string; kind?: string; days?: number | string; asOfDate?: string; note?: string }) {
    this.mayChange(actor);
    const year = this.yearOf(input.year);
    if (await this.ledger?.governs(year)) throw new BadRequestException('The attendance and leave rules work out this year’s balances. Add or take leave in the person’s leave record instead.');
    const kind = input.kind === 'LEFT_ON_DATE' ? 'LEFT_ON_DATE' : input.kind === 'ALLOWED' ? 'ALLOWED' : null;
    if (!kind) throw new BadRequestException('kind must be ALLOWED or LEFT_ON_DATE');
    const days = Number(input.days);
    // Days left may be below 0 (more leave taken than allowed); days for the year may not.
    const lowest = kind === 'LEFT_ON_DATE' ? -366 : 0;
    if (!Number.isFinite(days) || days < lowest || days > 366 || Math.round(days * 2) !== days * 2) throw new BadRequestException(`Days must be whole or half days between ${lowest} and 366.`);
    const note = (input.note ?? '').trim();
    if (!note) throw new BadRequestException('Write a short note saying why the balance changes.');
    if (note.length > 300) throw new BadRequestException('The note can be at most 300 characters.');
    let asOfDate: string | null = null;
    if (kind === 'LEFT_ON_DATE') {
      asOfDate = (input.asOfDate ?? '').trim();
      if (!DAY.test(asOfDate)) throw new BadRequestException('Give the day the balance was counted on (yyyy-MM-dd).');
      const { start, end } = this.bounds(year);
      if (asOfDate < start || asOfDate > end) throw new BadRequestException('That day is not in the financial year picked.');
    }
    const person = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!person) throw new NotFoundException('That person is not in Apex.');
    await this.save(actor, { userId, year, kind, days, asOfDate, source: 'MANUAL', note, importId: null });
    return { ok: true };
  }

  /** Writes one balance, keeping the earlier value in its history. Returns whether anything changed. */
  private async save(actor: any, v: { userId: string; year: number; kind: 'ALLOWED' | 'LEFT_ON_DATE'; days: number; asOfDate: string | null; source: 'SHEET' | 'MANUAL'; note: string | null; importId: string | null; given?: number | null; used?: number | null }, db: any = this.prisma): Promise<boolean> {
    const table = db.employeeLeaveBalance;
    const before = await table.findUnique({ where: { userId_financialYear: { userId: v.userId, financialYear: v.year } } });
    const sameAs = before && before.kind === v.kind && Number(before.days) === v.days && day(before.asOfDate) === v.asOfDate && sameTotals(before, v);
    if (sameAs) return false;
    const actorId = actor?.id ?? actor?.sub;
    const actorName = actor?.name ?? 'Unknown';
    const data = {
      kind: v.kind,
      days: v.days,
      asOfDate: v.asOfDate ? new Date(`${v.asOfDate}T00:00:00.000Z`) : null,
      source: v.source,
      note: v.note,
      importId: v.importId,
      givenDays: v.given ?? null,
      usedDays: v.used ?? null,
      actorId,
      actorName,
    };
    if (!before) {
      await table.create({ data: { userId: v.userId, financialYear: v.year, ...data } });
    } else {
      const history = Array.isArray(before.history) ? before.history : [];
      const earlier: HistoryEntry = { kind: before.kind, days: Number(before.days), asOfDate: day(before.asOfDate), source: before.source, note: before.note, importId: before.importId ?? null, givenDays: daysOrNull(before.givenDays), usedDays: daysOrNull(before.usedDays), actorId: before.actorId, actorName: before.actorName ?? null, at: before.updatedAt.toISOString() };
      await table.update({ where: { id: before.id }, data: { ...data, history: [...history, earlier] } });
    }
    return true;
  }

  // ─────────────────────────── the balance sheet import ───────────────────────────

  private async directory(): Promise<Person[]> {
    return this.prisma.user.findMany({
      where: { isSystemAccount: false },
      select: { id: true, name: true, legalName: true, employeeId: true, joiningDate: true, internshipStartedOn: true, lastWorkingDate: true, role: { select: { name: true } }, department: { select: { name: true } } },
      orderBy: { name: 'asc' },
    }) as Promise<Person[]>;
  }

  private cleanSetup(raw: unknown): BalanceSetup {
    if (raw === undefined || raw === null || raw === '') return {};
    let v: any = raw;
    if (typeof raw === 'string') {
      try {
        v = JSON.parse(raw);
      } catch {
        throw new BadRequestException('setup is not valid JSON');
      }
    }
    if (typeof v !== 'object' || Array.isArray(v)) throw new BadRequestException('setup must be an object');
    const out: BalanceSetup = {};
    if (typeof v.sheet === 'string') out.sheet = v.sheet.slice(0, 120);
    if (Number.isInteger(v.headerRow) && v.headerRow >= 0 && v.headerRow < 200) out.headerRow = v.headerRow;
    if (v.columns && typeof v.columns === 'object') {
      out.columns = {};
      for (const [k, f] of Object.entries(v.columns)) if (/^\d{1,3}$/.test(k) && (BALANCE_FIELDS as readonly string[]).includes(f as string)) out.columns[k] = f as any;
    }
    if (v.year !== undefined) out.year = this.yearOf(v.year);
    if (typeof v.asOfDate === 'string') {
      if (!DAY.test(v.asOfDate)) throw new BadRequestException('asOfDate must be written yyyy-MM-dd');
      out.asOfDate = v.asOfDate;
    }
    if (typeof v.month === 'string') {
      if (!/^\d{4}-\d{2}(-\d{2})?$/.test(v.month)) throw new BadRequestException('month must be written yyyy-MM or yyyy-MM-dd');
      out.month = v.month;
    }
    if (v.picks && typeof v.picks === 'object') {
      out.picks = {};
      for (const [k, id] of Object.entries(v.picks)) if (/^\d{1,6}$/.test(k) && (id === null || (typeof id === 'string' && id.length <= 64))) out.picks[k] = id as string | null;
    }
    if (Array.isArray(v.keep)) out.keep = [...new Set<number>(v.keep.filter((n: unknown) => Number.isInteger(n) && (n as number) > 0 && (n as number) < 1_000_000))].sort((a, b) => a - b).slice(0, 5_000);
    return out;
  }

  /** The three templates (no employee data) and the AI prompt for each. */
  async template(actor: any, format: 'xlsx' | 'csv' | 'json'): Promise<{ filename: string; type: string; body: Buffer | string }> {
    this.mayChange(actor);
    if (format === 'csv') return { filename: 'apex-leave-balance-template.csv', type: 'text/csv; charset=utf-8', body: csvTemplate() };
    if (format === 'json') return { filename: 'apex-leave-balance-template.json', type: 'application/json; charset=utf-8', body: jsonTemplate() };
    const body = Buffer.from(await xlsxTemplate().xlsx.writeBuffer());
    return { filename: 'apex-leave-balance-template.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body };
  }

  prompts(actor: any) {
    this.mayChange(actor);
    return { xlsx: leaveImportPrompt('xlsx'), csv: leaveImportPrompt('csv'), json: leaveImportPrompt('json') };
  }

  /** Reads the sheet and says what each row will do. Writes nothing. */
  async read(actor: any, input: { buffer: Buffer; fileName: string; setup?: unknown }) {
    this.mayChange(actor);
    return this.plan(input.buffer, input.fileName, this.cleanSetup(input.setup));
  }

  private async plan(buffer: Buffer, fileName: string, setup: BalanceSetup) {
    const { sheets, issues } = await readLeaveUpload(buffer, fileName);
    const filled = (g: Cell[][]) => g.filter((r) => r?.some((c) => c !== null && c !== undefined && String(c).trim() !== '')).length;
    // The sheet that holds a person and their days left. Several do: the first, as HR ordered them (the working sheets come after).
    const byFit = [...sheets].sort((a, b) => sheetFit(b.grid) - sheetFit(a.grid));
    const guess = byFit[0] && sheetFit(byFit[0].grid) > 0 ? byFit[0] : [...sheets].sort((a, b) => filled(b.grid) - filled(a.grid))[0];
    const sheet = setup.sheet ? sheets.find((s) => s.name === setup.sheet) : guess;
    if (!sheet) throw new BadRequestException(`There is no sheet called "${setup.sheet}" in this file.`);
    const shape = readBalanceShape(sheet.grid, setup);
    const hasLeft = shape.columns.some((c) => c.field === 'left');
    const hasAllowed = shape.columns.some((c) => c.field === 'allowed');
    const hasPerson = shape.columns.some((c) => c.field === 'employeeId' || c.field === 'employeeName');
    const allRows = hasPerson && (hasLeft || hasAllowed) ? balanceRows(sheet.grid, shape.headerRow, shape.columns) : [];

    // A sheet with a month or a balance date per row: only one month's (or day's) rows
    // are saved, the latest unless HR picks another; the balance is the one at that month's end.
    const monthRows = new Map<string, number>();
    for (const r of allRows) if (r.month) monthRows.set(r.month, (monthRows.get(r.month) ?? 0) + 1);
    const months = [...monthRows.keys()].sort();
    const month = months.length ? (setup.month && monthRows.has(setup.month) ? setup.month : months[months.length - 1]) : null;
    const rows = month ? allRows.filter((r) => r.month === month || !r.month) : allRows;
    const ledger = month
      ? { month, label: nicePeriod(month), months: [...months].reverse().map((m) => ({ month: m, label: nicePeriod(m), rows: monthRows.get(m)! })), otherRows: allRows.length - rows.length }
      : null;

    // "Leave balance as on 30 Nov 2026" above the headings (or the month's last day): that day, and its year, unless HR picked them.
    // The balance column's own heading may say it too: "Leave balance as on 30 Nov 2026".
    const leftHeading = shape.columns.find((c) => c.field === 'left')?.heading;
    const titleDay = month ? periodEnd(month) : dayIn(leftHeading) ?? sheetCountedOn(sheet.grid, shape.headerRow);
    const titleYear = titleDay ? (Number(titleDay.slice(5, 7)) >= 4 ? Number(titleDay.slice(0, 4)) : Number(titleDay.slice(0, 4)) - 1) : null;
    const year = setup.year ?? titleYear ?? this.tva.financialYear().startYear;
    const { start, end } = this.bounds(year);
    const today = this.tva.companyToday();
    const dayInYear = !!titleDay && titleDay >= start && titleDay <= end;
    const asOfDate = setup.asOfDate ?? (dayInYear ? titleDay! : today < start ? start : today > end ? end : today);
    if (asOfDate < start || asOfDate > end) throw new BadRequestException('The counted-on day is not in the financial year picked.');

    const people = await this.directory();
    const byEmployeeId = new Map(people.filter((u) => u.employeeId).map((u) => [u.employeeId!.toUpperCase(), u]));
    const byId = new Map(people.map((u) => [u.id, u]));
    let own: any[] = [];
    try {
      own = await this.table().findMany({ where: { financialYear: year } });
    } catch (error: any) {
      if (error?.code !== 'P2021') throw error;
    }
    const ownBy = new Map(own.map((r: any) => [r.userId, r]));
    const policyDays = people.length ? await this.balances.policyAllocation(people[0].id, year).catch(() => null) : null;

    const matched = rows.map((r) => {
      const key = String(r.row);
      let person: Person | null = null;
      let how: 'id' | 'name' | 'picked' | 'ambiguous' | 'none' = 'none';
      let candidates: Array<{ id: string; name: string; employeeId: string | null }> = [];
      let note: string | null = null;
      const baseId = r.sheetId && !byEmployeeId.has(r.sheetId.toUpperCase()) ? baseEmployeeId(r.sheetId) : null;
      if (setup.picks && key in setup.picks) {
        person = setup.picks[key] ? byId.get(setup.picks[key]!) ?? null : null;
        how = person ? 'picked' : 'none';
      } else if (r.sheetId && byEmployeeId.has(r.sheetId.toUpperCase())) {
        person = byEmployeeId.get(r.sheetId.toUpperCase())!;
        how = 'id';
      } else if (baseId && byEmployeeId.has(baseId.toUpperCase())) {
        // "OWN0049_A": HR's second line for the same person.
        person = byEmployeeId.get(baseId.toUpperCase())!;
        how = 'id';
        note = `${r.sheetId} read as ${person.employeeId}.`;
      } else if (r.sheetName) {
        const found = sureMatches(withoutTail(r.sheetName), people as any) as unknown as Person[];
        const one = pickAccount(found as any) as unknown as Person | null;
        if (one) { person = one; how = 'name'; }
        else if (found.length > 1) { how = 'ambiguous'; candidates = found.map((u) => ({ id: u.id, name: u.name, employeeId: u.employeeId })); }
      }
      return { r, person, how, candidates, note };
    });
    // The same person on two rows: neither is saved until HR picks.
    const count = new Map<string, number>();
    for (const m of matched) if (m.person) count.set(m.person.id, (count.get(m.person.id) ?? 0) + 1);

    const keep = new Set(setup.keep ?? []);
    const lines = matched.map(({ r, person, how, candidates, note }) => {
      const twice = person && (count.get(person.id) ?? 0) > 1;
      const save = person && !twice ? balanceToSave(r, hasLeft, asOfDate) : null;
      const before = person ? ownBy.get(person.id) : null;
      const beforeText = !person ? '—' : before ? (before.kind === 'LEFT_ON_DATE' ? `${Number(before.days)} left on ${niceDay(day(before.asOfDate))}` : `${Number(before.days)} for the year`) : policyDays === null ? 'No balance' : `${policyDays} (leave policy)`;
      const afterText = save ? (save.kind === 'LEFT_ON_DATE' ? `${save.days} left on ${niceDay(save.asOfDate)}` : `${save.days} for the year`) : null;
      // Given and used belong to a balance counted on a day.
      const totals = save?.kind === 'LEFT_ON_DATE' ? { given: r.allowed, used: r.used } : {};
      const sameBalance = !!(save && before && before.kind === save.kind && Number(before.days) === save.days && day(before.asOfDate) === save.asOfDate);
      const same = sameBalance && sameTotals(before, totals);
      const problem: string | null = r.problem
        ?? (twice ? 'This person is on more than one row. Pick who each row is.' : null)
        ?? (how === 'ambiguous' ? 'This name matches more than one person. Pick who it is.' : null)
        ?? (!person ? (how === 'none' && setup.picks && String(r.row) in setup.picks ? 'Left out by HR.' : 'No one in Apex has this name or Employee ID. Pick who it is, or leave it out.') : null)
        ?? (!save ? 'No days written for this person.' : null);
      // Apex has a balance of this person's own and the sheet says something else: HR picks one.
      const twoAnswers = !problem && !!before && !sameBalance;
      return {
        row: r.row,
        sheetName: r.sheetName,
        sheetId: r.sheetId,
        allowed: r.allowed,
        left: r.left,
        used: r.used,
        userId: person?.id ?? null,
        name: person?.name ?? null,
        employeeId: person?.employeeId ?? null,
        how,
        candidates,
        note: [note, r.remark, sameBalance && !same ? 'Adds leave given and used.' : null].filter(Boolean).join(' ') || null,
        remark: r.remark ?? null,
        before: beforeText,
        after: afterText,
        status: problem ? ('PROBLEM' as const) : same ? ('SAME' as const) : twoAnswers && keep.has(r.row) ? ('KEPT' as const) : ('CHANGE' as const),
        twoAnswers,
        beforeFrom: before ? { source: before.source as string, by: (before.actorName ?? null) as string | null, at: before.updatedAt?.toISOString?.() ?? null } : null,
        problem,
        save: problem || !save ? null : { ...save, ...totals },
      };
    });
    const counts = {
      rows: lines.length,
      change: lines.filter((l) => l.status === 'CHANGE').length,
      same: lines.filter((l) => l.status === 'SAME').length,
      kept: lines.filter((l) => l.status === 'KEPT').length,
      problems: lines.filter((l) => l.status === 'PROBLEM').length,
    };
    const missing: string[] = [];
    if (!shape.headerFound) missing.push('Apex could not find the row with the headings. Pick it under Columns.');
    else if (!hasPerson) missing.push('Pick the column with the name or the Employee ID.');
    if (shape.headerFound && !hasLeft && !hasAllowed) missing.push('Pick the column with the days left or the days allowed for the year.');
    return {
      fileName,
      sheets: sheets.map((s) => ({ name: s.name, rows: filled(s.grid) })),
      sheet: sheet.name,
      headerRow: shape.headerRow,
      headerFound: shape.headerFound,
      topRows: topRows(sheet.grid),
      ledger,
      columns: shape.columns,
      year,
      yearLabel: `FY ${String(year % 100).padStart(2, '0')}–${String((year + 1) % 100).padStart(2, '0')}`,
      from: start,
      to: end,
      asOfDate,
      /** False when neither the sheet nor HR says which day the balance was counted on: HR picks it before the import. */
      dateFound: !!setup.asOfDate || dayInYear,
      saves: hasLeft ? ('LEFT_ON_DATE' as const) : ('ALLOWED' as const),
      policyDays,
      missing,
      counts,
      lines,
      /** Rows the AI that filled the template was unsure about: shown, never imported. */
      issueCount: issues.length,
      issues: issues.slice(0, 100),
      people: people.map((u) => ({ id: u.id, name: u.name, employeeId: u.employeeId })),
    };
  }

  /** Saves every row that can be saved, at once. Rows with a problem are listed back, never saved silently. */
  async apply(actor: any, input: { buffer: Buffer; fileName: string; setup?: unknown }) {
    this.mayChange(actor);
    const setup = this.cleanSetup(input.setup);
    const plan = await this.plan(input.buffer, input.fileName, setup);
    if (plan.missing.length) throw new BadRequestException(plan.missing.join(' '));
    if (plan.saves === 'LEFT_ON_DATE' && !plan.dateFound) throw new BadRequestException('The sheet does not say which day the balance was counted on. Pick it before you import.');
    const sha = createHash('sha256').update(input.buffer).update(JSON.stringify({ ...setup, year: plan.year, asOfDate: plan.asOfDate })).digest('hex');
    const earlier = await (this.prisma as any).leaveBalanceImport.findFirst({ where: { fileSha256: sha, financialYear: plan.year }, orderBy: { createdAt: 'desc' } });
    if (earlier && plan.counts.change === 0) {
      return { alreadyImported: true, importedAt: earlier.createdAt, importedByName: earlier.importedByName, ...plan.counts, changed: 0, lines: plan.lines };
    }
    const actorId = actor?.id ?? actor?.sub;
    const result = await this.prisma.$transaction(async (tx: any) => {
      const batch = await tx.leaveBalanceImport.create({
        data: { fileName: input.fileName.slice(0, 200), fileSha256: sha, financialYear: plan.year, importedById: actorId, importedByName: actor?.name ?? 'Unknown', summary: {} },
      });
      let changed = 0;
      for (const l of plan.lines) {
        if (l.status !== 'CHANGE' || !l.save || !l.userId) continue;
        const did = await this.save(actor, { userId: l.userId, year: plan.year, kind: l.save.kind, days: l.save.days, asOfDate: l.save.asOfDate, given: l.save.given, used: l.save.used, source: 'SHEET', note: `Sheet import: ${input.fileName}${l.remark ? `. ${l.remark}` : ''}`.slice(0, 300), importId: batch.id }, tx);
        if (did) changed += 1;
      }
      const summary = {
        sheet: plan.sheet,
        month: plan.ledger?.month ?? null,
        saves: plan.saves,
        asOfDate: plan.saves === 'LEFT_ON_DATE' ? plan.asOfDate : null,
        ...plan.counts,
        changed,
        lines: plan.lines.map((l) => ({ row: l.row, sheetName: l.sheetName, sheetId: l.sheetId, userId: l.userId, before: l.before, after: l.after, status: l.status, problem: l.problem })),
      };
      await tx.leaveBalanceImport.update({ where: { id: batch.id }, data: { summary } });
      return { id: batch.id, changed };
    }, { timeout: 60_000 });
    await this.followSheet(plan.lines.filter((l) => l.status === 'CHANGE' && l.save && l.userId).map((l) => l.userId!), plan.year);
    return { alreadyImported: false, importId: result.id, ...plan.counts, changed: result.changed, lines: plan.lines };
  }

  /** The leave record starts from HR's sheet, so it is worked out again for everyone whose balance changed. */
  private async followSheet(userIds: string[], year: number) {
    for (const userId of new Set(userIds)) await this.ledger?.sync(userId, year);
  }

  // ─────────────────────────── history and undo ───────────────────────────

  /** Earlier balance sheet imports, newest first: of one year, or of every year when none is given. HR and admins. */
  async imports(actor: any, query: { year?: string }) {
    this.mayView(actor);
    const year = query.year === undefined ? null : this.yearOf(query.year);
    const rows = await (this.prisma as any).leaveBalanceImport.findMany({ where: year === null ? {} : { financialYear: year }, orderBy: { createdAt: 'desc' }, take: 50 });
    return {
      year,
      can: { undo: this.access.isAdmin(actor) },
      imports: rows.map((r: any) => {
        const sm = (r.summary ?? {}) as any;
        return {
          id: r.id,
          fileName: r.fileName,
          year: r.financialYear,
          at: r.createdAt.toISOString(),
          by: r.importedByName,
          saves: sm.saves ?? null,
          asOfDate: sm.asOfDate ?? null,
          changed: Number(sm.changed ?? 0),
          same: Number(sm.same ?? 0),
          kept: Number(sm.kept ?? 0),
          problems: Number(sm.problems ?? 0),
          undone: sm.undone ? { at: sm.undone.at, by: sm.undone.byName, restored: sm.undone.restored, skipped: sm.undone.skipped } : null,
        };
      }),
    };
  }

  /**
   * Puts back what one import changed. Each person it changed gets their earlier balance back
   * (or the leave policy, if they had none). A person whose balance was changed again after
   * the import keeps that later value and is counted as skipped. Admin / Super Admin.
   */
  async undoImport(actor: any, importId: string) {
    this.mayChange(actor);
    const batch = await (this.prisma as any).leaveBalanceImport.findUnique({ where: { id: importId } });
    if (!batch) throw new NotFoundException('That import is not in Apex.');
    const summary = (batch.summary ?? {}) as any;
    if (summary.undone) throw new BadRequestException('This import was already undone.');
    const result = await this.prisma.$transaction(async (tx: any) => {
      const current = await tx.employeeLeaveBalance.findMany({ where: { importId } });
      for (const b of current) {
        const history: HistoryEntry[] = Array.isArray(b.history) ? (b.history as any) : [];
        const last = history[history.length - 1];
        if (!last) {
          await tx.employeeLeaveBalance.delete({ where: { id: b.id } });
          continue;
        }
        await tx.employeeLeaveBalance.update({
          where: { id: b.id },
          data: {
            kind: last.kind,
            days: last.days,
            asOfDate: last.asOfDate ? new Date(`${last.asOfDate}T00:00:00.000Z`) : null,
            source: last.source,
            note: last.note,
            importId: last.importId ?? null,
            givenDays: last.givenDays ?? null,
            usedDays: last.usedDays ?? null,
            actorId: last.actorId,
            actorName: last.actorName ?? 'Unknown',
            history: history.slice(0, -1) as any,
          },
        });
      }
      // Changed by the import but changed again since: they keep the later value.
      const skipped = Math.max(0, Number(summary.changed ?? current.length) - current.length);
      const undone = { at: this.tva.now().toISOString(), byId: actor?.id ?? actor?.sub, byName: actor?.name ?? 'Unknown', restored: current.length, skipped };
      await tx.leaveBalanceImport.update({ where: { id: importId }, data: { summary: { ...summary, undone } } });
      return { ...undone, userIds: current.map((b: any) => b.userId as string) };
    }, { timeout: 60_000 });
    await this.followSheet(result.userIds, batch.financialYear);
    return { restored: result.restored, skipped: result.skipped };
  }

  /** One person's balance for a year and every earlier value, newest first. HR and admins. */
  async personHistory(actor: any, userId: string, query: { year?: string }) {
    this.mayView(actor);
    const year = this.yearOf(query.year);
    const row = await (this.prisma as any).employeeLeaveBalance.findUnique({ where: { userId_financialYear: { userId, financialYear: year } } });
    if (!row) return { year, entries: [] };
    const history: HistoryEntry[] = Array.isArray(row.history) ? (row.history as any) : [];
    const ids = [...new Set(history.filter((h) => !h.actorName).map((h) => h.actorId))];
    const names = new Map((ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((u: any) => [u.id, u.name]));
    const entry = (h: HistoryEntry, isNow: boolean) => ({ now: isNow, kind: h.kind, days: h.days, asOfDate: h.asOfDate, source: h.source, note: h.note, by: h.actorName ?? names.get(h.actorId) ?? null, at: h.at });
    return {
      year,
      entries: [
        entry({ kind: row.kind, days: Number(row.days), asOfDate: day(row.asOfDate), source: row.source, note: row.note, actorId: row.actorId, actorName: row.actorName, at: row.updatedAt.toISOString() }, true),
        ...[...history].reverse().map((h) => entry(h, false)),
      ],
    };
  }
}
