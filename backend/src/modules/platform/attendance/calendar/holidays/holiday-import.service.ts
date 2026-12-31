/**
 * Import holidays (HR Management -> Attendance -> Import sheet).
 *
 * Reads a holiday list and puts it into the company holiday calendar the rest
 * of Apex already uses: attendance, leave, comp-off and the calendars resolve
 * holidays from there, so nothing is stored twice. Reading writes nothing.
 * Where Apex and the sheet differ on a date (another name or status, or the
 * same holiday on another date), Admin says which one is right before anything
 * is saved. A holiday that is not in the sheet stays.
 *
 * Attendance days already stored are not worked out again here.
 *
 * Every import is one audit entry that holds what was there before, so it can
 * be undone. A holiday changed again since keeps the later value.
 */
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { PolicyStatus } from '@prisma/client';
import { PrismaService } from '../../../../../prisma/prisma.service';
import { TVAService } from '../../../../../common/services/tva.service';
import { AccessPolicyService } from '../../../../../common/services/access-policy.service';
import { OperationalAction } from '../../../../../common/services/event-logger.service';
import { GOVERNING_POLICY_STATUSES, POLICY_BASELINE_DATE, resolveContinuousPolicy } from '../../policy/policy-continuity';
import type { ImportFormat } from '../../import/template-upload';
import {
  dayMatches, holidayCsvTemplate, holidayImportPrompt, holidayJsonTemplate, holidayXlsxTemplate, MAX_OCCASION, occasionKey, readHolidaySheets, readHolidayUpload, weekdayOf,
  type HolidayStatus,
} from './holiday-sheet';

const ENTITY = 'HolidayImport';
const MAX_HOLIDAYS = 500;
const TRANSACTION = { timeout: 60_000, maxWait: 10_000 };

export type Side = 'SYSTEM' | 'SHEET';
export interface HolidaySetup {
  /** The calendar series to fill, when Apex has more than one. */
  calendar?: string;
  /** Which side is right, per sheet row, where they differ. */
  sides: Record<string, Side>;
  /** Rows whose date is right although the weekday in the sheet does not match it. */
  dateIsRight: string[];
}
export interface StoredHoliday { id: string; date: string; name: string; optional: boolean }
export interface HolidayLine {
  id: string;
  sheet: string;
  row: number;
  date: string | null;
  day: string;
  occasion: string;
  status: HolidayStatus | null;
  /** NEW and CHANGE are saved. DIFFERENT waits for a choice. KEPT keeps what Apex has. */
  state: 'NEW' | 'CHANGE' | 'DIFFERENT' | 'KEPT' | 'SAME' | 'PROBLEM';
  before: StoredHoliday | null;
  problem: string | null;
  /** The only doubt is the weekday, so Admin can say that the date is right. */
  canConfirmDate: boolean;
  /** Today or earlier: attendance already stored for that day does not change by itself. */
  past: boolean;
}
interface Change { kind: 'NEW' | 'CHANGE'; holidayId: string; calendarId: string; before: Omit<StoredHoliday, 'id'> | null; after: Omit<StoredHoliday, 'id'> }

const asDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const nice = (d: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' }).format(asDate(d));

@Injectable()
export class HolidayImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly access: AccessPolicyService,
  ) {}

  private mayChange(actor: any) {
    if (!this.access.isAdmin(actor)) throw new ForbiddenException('Only an Admin or Super Admin can import holidays.');
  }

  async template(actor: any, format: ImportFormat): Promise<{ filename: string; type: string; body: Buffer | string }> {
    this.mayChange(actor);
    const filename = `apex-holiday-template.${format}`;
    if (format === 'csv') return { filename, type: 'text/csv; charset=utf-8', body: holidayCsvTemplate() };
    if (format === 'json') return { filename, type: 'application/json; charset=utf-8', body: holidayJsonTemplate() };
    return { filename, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: Buffer.from(await holidayXlsxTemplate().xlsx.writeBuffer()) };
  }

  prompts(actor: any): Record<ImportFormat, string> {
    this.mayChange(actor);
    return { xlsx: holidayImportPrompt('xlsx'), csv: holidayImportPrompt('csv'), json: holidayImportPrompt('json') };
  }

  /** What each row will do. Writes nothing. */
  async read(actor: any, input: { buffer: Buffer; fileName: string; setup?: unknown }) {
    this.mayChange(actor);
    const { versionOn: _versionOn, ...shown } = await this.plan(input.buffer, input.fileName, this.setupOf(input.setup));
    return shown;
  }

  /** Saves every new and changed holiday at once, or none of them. */
  async apply(actor: any, input: { buffer: Buffer; fileName: string; setup?: unknown }) {
    this.mayChange(actor);
    const setup = this.setupOf(input.setup);
    const plan = await this.plan(input.buffer, input.fileName, setup);
    if (plan.counts.choose) throw new BadRequestException('Choose the correct holiday for each date where Apex and the sheet differ.');
    const save = plan.lines.filter((l) => l.state === 'NEW' || l.state === 'CHANGE');
    if (!save.length) return { importId: null, saved: 0, counts: plan.counts, lines: plan.lines };
    const actorId: string = actor?.id ?? actor?.sub;
    const importId = randomUUID();
    try {
      await this.prisma.$transaction(async (tx: any) => {
        let first: string | null = null;
        if (!plan.calendar) {
          // Apex has no holiday calendar yet: the list becomes the first one.
          const id = randomUUID();
          first = id;
          await tx.holidayCalendar.create({
            data: {
              id, policyKey: id, version: 1, status: PolicyStatus.ACTIVE, isActive: true, name: 'Company holidays',
              financialYear: this.tva.financialYear(asDate(save[0].date!)).label, effectiveFrom: asDate(save.map((l) => l.date!).sort()[0]), createdById: actorId,
            },
          });
        }
        const changes: Change[] = [];
        for (const l of save) {
          const after = { date: l.date!, name: l.occasion, optional: l.status === 'Optional Holiday' };
          const data = { date: asDate(after.date), name: after.name, isOptional: after.optional };
          const calendarId = first ?? plan.versionOn(l.date!)!;
          if (l.state === 'NEW') {
            const made = await tx.holiday.create({ data: { ...data, calendarId } });
            changes.push({ kind: 'NEW', holidayId: made.id, calendarId, before: null, after });
            continue;
          }
          const { id, ...before } = l.before!;
          // Only if it is still what was shown.
          const done = await tx.holiday.updateMany({ where: { id, date: asDate(before.date), name: before.name, isOptional: before.optional }, data: { ...data, calendarId } });
          if (done.count !== 1) throw new ConflictException(`${before.name} (${nice(before.date)}) was changed while you were importing. Read the sheet again.`);
          changes.push({ kind: 'CHANGE', holidayId: id, calendarId, before, after });
        }
        await tx.operationalEvent.create({
          data: {
            actorId, entityType: ENTITY, entityId: importId, action: OperationalAction.HOLIDAYS_IMPORTED,
            metadata: { fileName: input.fileName.slice(0, 200), sha256: createHash('sha256').update(input.buffer).digest('hex'), byName: actor?.name ?? 'Unknown', counts: plan.counts, changes: changes as any },
          },
        });
      }, TRANSACTION);
    } catch (e: any) {
      if (e?.code === 'P2002') throw new ConflictException('A holiday on one of these dates was added while you were importing. Read the sheet again.');
      throw e;
    }
    return { importId, saved: save.length, counts: plan.counts, lines: plan.lines };
  }

  /** Earlier holiday imports, newest first. */
  async imports(actor: any) {
    this.mayChange(actor);
    const events = await this.prisma.operationalEvent.findMany({
      where: { entityType: ENTITY, action: { in: [OperationalAction.HOLIDAYS_IMPORTED, OperationalAction.HOLIDAYS_IMPORT_UNDONE] } },
      orderBy: { timestamp: 'desc' },
      take: 100,
      select: { entityId: true, action: true, timestamp: true, metadata: true },
    });
    const undone = new Map(events.filter((e) => e.action === OperationalAction.HOLIDAYS_IMPORT_UNDONE).map((e) => [e.entityId, e]));
    return {
      imports: events.filter((e) => e.action === OperationalAction.HOLIDAYS_IMPORTED).map((e) => {
        const m = e.metadata as any;
        const u = undone.get(e.entityId);
        const changes = (m?.changes ?? []) as Change[];
        return {
          id: e.entityId,
          fileName: String(m?.fileName ?? ''),
          at: e.timestamp.toISOString(),
          by: String(m?.byName ?? 'Unknown'),
          added: changes.filter((c) => c.kind === 'NEW').length,
          changed: changes.filter((c) => c.kind === 'CHANGE').length,
          undone: u ? { at: u.timestamp.toISOString(), by: String((u.metadata as any)?.byName ?? 'Unknown'), kept: Number((u.metadata as any)?.kept ?? 0) } : null,
        };
      }),
    };
  }

  /** Takes an import back: added holidays go, changed ones are what they were. One changed again since is left alone. */
  async undo(actor: any, importId: string) {
    this.mayChange(actor);
    return this.prisma.$transaction(async (tx: any) => {
      // One undo at a time for an import.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`holiday-import:${importId}`}))`;
      const [event, done] = await Promise.all([OperationalAction.HOLIDAYS_IMPORTED, OperationalAction.HOLIDAYS_IMPORT_UNDONE].map((action) => tx.operationalEvent.findFirst({ where: { entityType: ENTITY, entityId: importId, action } })));
      if (!event) throw new NotFoundException('That import is not in Apex.');
      if (done) throw new BadRequestException('This import was already undone.');
      const changes = ((event.metadata as any)?.changes ?? []) as Change[];
      let restored = 0;
      for (const c of [...changes].reverse()) {
        const now = { id: c.holidayId, date: asDate(c.after.date), name: c.after.name, isOptional: c.after.optional };
        if (c.kind === 'NEW') { restored += (await tx.holiday.deleteMany({ where: now })).count; continue; }
        const taken = await tx.holiday.findFirst({ where: { calendarId: c.calendarId, date: asDate(c.before!.date), NOT: { id: c.holidayId } }, select: { id: true } });
        if (!taken) restored += (await tx.holiday.updateMany({ where: now, data: { date: asDate(c.before!.date), name: c.before!.name, isOptional: c.before!.optional } })).count;
      }
      const kept = changes.length - restored;
      await tx.operationalEvent.create({ data: { actorId: actor?.id ?? actor?.sub, entityType: ENTITY, entityId: importId, action: OperationalAction.HOLIDAYS_IMPORT_UNDONE, metadata: { byName: actor?.name ?? 'Unknown', restored, kept } } });
      return { restored, kept };
    }, TRANSACTION);
  }

  // ─────────────────────────────── the plan ───────────────────────────────

  private setupOf(raw: unknown): HolidaySetup {
    let v: any = raw;
    if (typeof raw === 'string' && raw) {
      try { v = JSON.parse(raw); } catch { throw new BadRequestException('setup must be JSON.'); }
    }
    const sides = v?.sides && typeof v.sides === 'object' ? Object.fromEntries(Object.entries(v.sides).filter(([, s]) => s === 'SYSTEM' || s === 'SHEET')) as Record<string, Side> : {};
    return { sides, dateIsRight: Array.isArray(v?.dateIsRight) ? v.dateIsRight.map(String) : [], calendar: typeof v?.calendar === 'string' && v.calendar ? v.calendar : undefined };
  }

  /** The holiday calendars in force, one line per series, the one most people are on first. */
  private async calendars() {
    const [rows, profiles] = await Promise.all([
      this.prisma.holidayCalendar.findMany({
        where: { status: { in: [...GOVERNING_POLICY_STATUSES] } },
        orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
        select: { id: true, name: true, version: true, policyKey: true, effectiveFrom: true, effectiveTo: true },
      }),
      this.prisma.employeeAttendanceProfile.groupBy({ by: ['assignedHolidayCalendarId'], _count: { _all: true } }),
    ]);
    const people = new Map(profiles.map((p) => [p.assignedHolidayCalendarId, p._count._all]));
    const series = new Map<string, typeof rows>();
    for (const r of rows) series.set(r.policyKey, [...(series.get(r.policyKey) ?? []), r]);
    return [...series].map(([policyKey, versions]) => ({ key: policyKey, name: versions[0].name, versions, people: versions.reduce((n, v) => n + (people.get(v.id) ?? 0), 0) })).sort((a, b) => b.people - a.people);
  }

  private async plan(buffer: Buffer, fileName: string, setup: HolidaySetup) {
    const { sheets, issues } = await readHolidayUpload(buffer, fileName);
    const { found, rows } = readHolidaySheets(sheets);
    if (!found) throw new BadRequestException('No holiday list was found. The sheet needs a "Date" and an "Occasion" heading. Copy the prompt to turn your list into the Apex template.');
    if (!rows.length) throw new BadRequestException('The sheet has no holidays in it.');
    if (rows.length > MAX_HOLIDAYS) throw new BadRequestException(`The sheet has ${rows.length} rows. A holiday list can have up to ${MAX_HOLIDAYS}.`);

    const calendars = await this.calendars();
    const calendar = calendars.find((c) => c.key === setup.calendar) ?? calendars[0] ?? null;
    const candidates = (calendar?.versions ?? []).map((v) => ({
      id: v.id, version: v.version, effectiveFrom: this.tva.companyBusinessDate(v.effectiveFrom), effectiveTo: v.effectiveTo ? this.tva.companyBusinessDate(v.effectiveTo) : null,
    }));
    /** The version whose holidays count on a date: the same rule attendance uses. */
    const versionOn = (date: string) => resolveContinuousPolicy(candidates, date).policy?.id ?? null;
    const stored: StoredHoliday[] = calendar
      ? (await this.prisma.holiday.findMany({ where: { calendarId: { in: calendar.versions.map((v) => v.id) } }, orderBy: { date: 'asc' } }))
        .filter((h) => versionOn(iso(h.date)) === h.calendarId)
        .map((h) => ({ id: h.id, date: iso(h.date), name: h.name, optional: h.isOptional }))
      : [];

    const today = this.tva.companyToday();
    const lastYear = Number(today.slice(0, 4)) + 3;
    const inSheet = new Set(rows.map((r) => r.date));
    const byDate = new Map(stored.map((h) => [h.date, h]));
    const firstOf = new Map<string, (typeof rows)[number]>();
    const used = new Set<string>();
    const lines = rows.map((r): HolidayLine => {
      const line: HolidayLine = { id: r.id, sheet: r.sheet, row: r.row, date: r.date, day: r.day, occasion: r.occasion, status: r.status, state: 'PROBLEM', before: null, problem: null, canConfirmDate: false, past: !!r.date && r.date <= today };
      const problem = (text: string, canConfirmDate = false) => ({ ...line, problem: text, canConfirmDate });
      if (!r.date) return problem(r.rawDate ? `"${r.rawDate}" is not a date Apex can read.` : 'The date is missing.');
      if (r.date < POLICY_BASELINE_DATE || Number(r.date.slice(0, 4)) > lastYear) return problem(`The year of ${nice(r.date)} looks wrong.`);
      if (!r.occasion) return problem('The occasion is missing.');
      if (r.occasion.length > MAX_OCCASION) return problem(`The occasion is longer than ${MAX_OCCASION} letters.`);
      if (!r.status) return problem(`Apex does not know the status "${r.rawStatus}". Write Holiday or Optional Holiday.`);
      const twin = firstOf.get(r.date);
      if (twin) return problem(occasionKey(twin.occasion) === occasionKey(r.occasion) ? `The same holiday is already on row ${twin.row}.` : `${nice(r.date)} is also on row ${twin.row} (${twin.occasion}). Write both names on one row.`);
      firstOf.set(r.date, r);
      if (!dayMatches(r.date, r.day) && !setup.dateIsRight.includes(r.id)) return problem(`${nice(r.date)} is a ${weekdayOf(r.date)}, but the sheet says ${r.day}.`, true);

      const optional = r.status === 'Optional Holiday';
      const there = byDate.get(r.date);
      if (there) {
        used.add(there.id);
        if (there.name.trim() === r.occasion && there.optional === optional) return { ...line, state: 'SAME', before: there };
      }
      // The same holiday on another date of that year, which the sheet does not have: it moved.
      const before = there ?? stored.find((h) => !used.has(h.id) && !inSheet.has(h.date) && h.date.slice(0, 4) === r.date!.slice(0, 4) && occasionKey(h.name) === occasionKey(r.occasion)) ?? null;
      if (!before) return { ...line, state: 'NEW' };
      used.add(before.id);
      const side = setup.sides[r.id];
      return { ...line, before, state: side === 'SHEET' ? 'CHANGE' : side === 'SYSTEM' ? 'KEPT' : 'DIFFERENT' };
    });
    const years = [...new Set(lines.filter((l) => l.state !== 'PROBLEM').map((l) => l.date!.slice(0, 4)))].sort();
    const count = (...states: HolidayLine['state'][]) => lines.filter((l) => states.includes(l.state)).length;
    return {
      fileName,
      years,
      calendar: calendar?.key ?? null,
      calendars: calendars.map((c) => ({ key: c.key, name: c.name, people: c.people })),
      lines,
      /** In Apex for these years, but not in the sheet. They stay. */
      onlyInApex: stored.filter((h) => years.includes(h.date.slice(0, 4)) && !used.has(h.id) && !inSheet.has(h.date)),
      counts: { add: count('NEW'), change: count('CHANGE'), choose: count('DIFFERENT'), kept: count('KEPT'), same: count('SAME'), problems: count('PROBLEM'), past: lines.filter((l) => l.past && (l.state === 'NEW' || l.state === 'CHANGE')).length },
      issueCount: issues.length,
      issues: issues.slice(0, 100),
      versionOn,
    };
  }
}
