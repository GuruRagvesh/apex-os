import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { dayPunches, sessionEvidenceOn, sessionTimes } from '../evaluation/day-punches';
import { ATTENDANCE_V2_SETTING_KEY } from '../punch/punch-evidence.types';
import { createHash, randomBytes } from 'crypto';
import * as ExcelJS from 'exceljs';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { LeaveFactsService } from '../evaluation/leave-facts.service';
import { BackupVaultService } from '../../backup-vault/backup-vault.service';
import {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  extractRows,
  findDuplicateKeys,
  type Cell,
  type FileProblem,
  type RawImportRow,
} from './import-rows';
import {
  normalizeRow,
  type EmployeeRef,
  type ImportMode,
  type NormalizedRow,
} from './import-normalize';
import {
  buildErrorFileRows,
  classifyRow,
  mustRestoreApex,
  type ClassifyContext,
  summarise,
  twoAnswers,
  type ClassifiedRow,
  type CurrentDay,
  type ImportSummary,
  describeCode,
  suggestForCode,
} from './import-classify';
import { importContentType, importExtensionOf, importObjectKey } from './import-object-key';
import { mayImportWithoutArchive } from './local-archive';
import { readCsvGrid } from './read-workbook';
import { readTemplateUpload, type UploadIssue } from './template-upload';
import { ATTENDANCE_SPEC } from './attendance-import-formats';
import {
  KEPT_MESSAGE,
  codesIn,
  daysToDecide,
  headingSignature,
  leaveTypeOfCode,
  peopleIn,
  readShape,
  rememberable,
  sheetRows,
  type CodeMeaning,
  type SheetField,
  type SheetPerson,
  type SheetRow,
  type SheetSetup,
} from './sheet-layout';
import { pickAccount, sureMatches } from '../../../operations/assets/asset-holder-match';
import { employedFrom } from '../../../../common/utils/employed-from';


/** One person of HR's sheet and who they are in Apex. */
export interface SheetPersonMatch extends SheetPerson {
  rows: number;
  userId: string | null;
  /** id: by Employee ID; name: by name; picked: chosen by HR; ambiguous / none: not matched. */
  how: 'id' | 'name' | 'picked' | 'ambiguous' | 'none';
  candidates: Array<{ id: string; name: string; employeeId: string | null }>;
}

type Directory = Array<{ id: string; name: string; legalName: string | null; employeeId: string | null; joiningDate: Date | null; internshipStartedOn: Date | null; lastWorkingDate: Date | null; role: { name: string } | null }>;

/**
 * Reading an attendance file and saying what it would do. Nothing else.
 *
 * PHASE 3 WRITES NOTHING. There is no create, update or upsert in this file,
 * and a test asserts that by inspecting the source. Persistence arrives in
 * Phase 4 and application in Phase 5; until then the most this can do is
 * describe a change somebody might later approve.
 *
 * Every lookup is bulk. Six thousand rows resolved one query at a time would be
 * twenty-four thousand round trips, which is the pattern that already made the
 * monthly views feel broken -- so employees, existing attendance, month closes,
 * open corrections and approved leave are each fetched once for the whole file
 * and compared in memory.
 */

/** Statuses that mean a correction has not been settled yet. */
const OPEN_CORRECTION_STATUSES = ['PENDING', 'STALE_REVIEW_REQUIRED', 'MANAGER_APPROVED'] as const;

export interface ImportPreview {
  mode: ImportMode;
  fileName: string;
  fileByteSize: number;
  /**
   * Reported, never used to refuse a file. The same workbook may legitimately
   * be uploaded again to check what has changed since; Phase 4 uses this to say
   * "this file has been seen before", which is information, not a verdict.
   */
  fileSha256: string;
  periodFrom: string | null;
  periodTo: string | null;
  fileProblems: FileProblem[];
  summary: ImportSummary;
  rows: ClassifiedRow[];
  errorFile: ReturnType<typeof buildErrorFileRows>;
  /** HR's own sheet: columns kept as extra information, and the file's other sheets. */
  sheetNotes?: { extraColumns: string[]; otherSheets: Array<{ name: string; rows: number }> } | null;
}

@Injectable()
export class AttendanceImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly accessPolicy: AccessPolicyService,
    private readonly leaveFacts: LeaveFactsService,
    private readonly vault: BackupVaultService,
  ) {}

  /**
   * Who may prepare an import.
   *
   * A data operator prepares COMPANY-WIDE, because a payroll file covers
   * everybody and an operator who could only validate their own department
   * could not do the job at all. That reach is confined to this subsystem: the
   * flag grants no Daily Review, no Monthly Register, and no authority to
   * apply anything. HR, Admin and Super Admin approve; an operator never does.
   */
  assertMayPrepare(actor: any) {
    const mayPrepare =
      this.accessPolicy.isHrOrAdmin(actor) || actor?.isAttendanceDataOperator === true;
    if (!mayPrepare) {
      throw new ForbiddenException(
        'Preparing an attendance import is limited to HR, administrators, and the attendance data operator.',
      );
    }
  }

  /** HR's own sheet is imported by an Admin or Super Admin (owner decision, 9 Dec 2026). */
  assertMayImportSheet(actor: any) {
    if (!this.accessPolicy.isAdmin(actor)) {
      throw new ForbiddenException('Only an Admin or Super Admin can import an attendance sheet.');
    }
  }

  /** Only HR authority may approve or apply. Phase 5 uses this; nothing does yet. */
  assertMayApprove(actor: any) {
    if (!this.accessPolicy.isHrOrAdmin(actor)) {
      throw new ForbiddenException('Only HR or an administrator can approve an attendance import.');
    }
  }

  // ───────────────────────────────────────────────────────────────────────
  // Reading the file
  // ───────────────────────────────────────────────────────────────────────

  /**
   * A workbook or a CSV as one grid of cells.
   *
   * Both readers produce the same shape, so every rule downstream applies
   * identically to an .xlsx and a .csv rather than being written twice and
   * drifting.
   *
   * exceljs is asked for cell VALUES. A formula cell yields its cached result
   * and is never evaluated -- an import must state a fact, not compute one.
   */
  async readGrid(buffer: Buffer, fileName: string): Promise<Cell[][]> {
    if (buffer.byteLength > MAX_IMPORT_BYTES) {
      throw new BadRequestException(
        `That file is larger than ${Math.round(MAX_IMPORT_BYTES / 1024 / 1024)} MB. Split it into smaller uploads.`,
      );
    }

    const lower = (fileName ?? '').toLowerCase();
    if (lower.endsWith('.csv')) return readCsvGrid(buffer);
    if (!lower.endsWith('.xlsx')) {
      throw new BadRequestException('Upload an .xlsx or .csv file. Older .xls and macro-enabled .xlsm are not supported.');
    }

    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(buffer as any, { ignoreNodes: ['dataValidations'] } as any);
    } catch {
      throw new BadRequestException('That file could not be opened as a spreadsheet.');
    }

    const sheet = wb.getWorksheet('Attendance Import') ?? wb.worksheets[0];
    if (!sheet) throw new BadRequestException('The workbook has no sheets.');

    const grid: Cell[][] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const cells: Cell[] = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        const v: any = cell.value;
        // A formula cell carries { formula, result }. The cached result is the
        // value; the formula itself is never run.
        cells[col - 1] = v && typeof v === 'object' && 'result' in v ? v.result : (v as Cell);
      });
      grid.push(cells);
      if (grid.length > MAX_IMPORT_ROWS + 50) return false;
      return true;
    });

    return grid;
  }

  /**
   * Every sheet of HR's workbook (a CSV is one sheet), each as a grid whose
   * index is the sheet's own line number minus one, so "row 12" means line 12.
   * Formula cells give their cached result and are never run.
   */
  async readAllSheets(buffer: Buffer, fileName: string): Promise<Array<{ name: string; grid: Cell[][] }>> {
    return (await this.readUpload(buffer, fileName)).sheets;
  }

  /**
   * HR's sheet, or Apex's template filled by an AI (.xlsx, .csv or .json).
   * The AI's doubts (its ISSUES) come back apart and are never imported.
   */
  readUpload(buffer: Buffer, fileName: string): Promise<{ sheets: Array<{ name: string; grid: Cell[][] }>; issues: UploadIssue[] }> {
    return readTemplateUpload(buffer, fileName, ATTENDANCE_SPEC);
  }

  // ───────────────────────────────────────────────────────────────────────
  // HR's own sheet: read it, guess it, let HR confirm it. Writes nothing.
  // ───────────────────────────────────────────────────────────────────────

  /** The one user lookup of this service: everyone for HR's sheet, or the IDs of a template file. */
  private directory(where?: { employeeId: { in: string[] } }): Promise<Directory> {
    return this.prisma.user.findMany({
      where,
      select: { id: true, name: true, legalName: true, employeeId: true, joiningDate: true, internshipStartedOn: true, lastWorkingDate: true, role: { select: { name: true } } },
      orderBy: { name: 'asc' },
    }) as Promise<Directory>;
  }

  /**
   * The setup HR confirmed last time for a sheet with these headings, read from
   * the import's own history, so next month's sheet fills in by itself.
   */
  private async rememberedSetup(signature: string): Promise<{ columns?: Record<string, SheetField>; codes?: Record<string, CodeMeaning> } | undefined> {
    // What HR confirmed is kept on its own: how a layout reads (ImportLayout) and
    // what each code means in every sheet (AttendanceCodeMap). An import made
    // before those tables existed still answers from its own history.
    const [layout, codeRows] = await Promise.all([
      this.prisma.importLayout.findUnique({ where: { fingerprint: signature } }),
      this.prisma.attendanceCodeMap.findMany(),
    ]);
    const codes = Object.fromEntries(codeRows.map((c) => [c.code, c.meaning as CodeMeaning]));
    if (layout) return { columns: layout.columns as any, codes };
    const last = await this.prisma.attendanceImportBatch.findFirst({
      where: { sheetSetup: { path: ['signature'], equals: signature } },
      orderBy: { uploadedAt: 'desc' },
      select: { sheetSetup: true },
    });
    const remembered = (last?.sheetSetup as any)?.remember;
    if (remembered) return { ...remembered, codes: { ...(remembered.codes ?? {}), ...codes } };
    return codeRows.length ? { codes } : undefined;
  }

  /** People HR picked in an earlier sheet, by the way the sheet writes them. */
  private async rememberedPeople(): Promise<Record<string, string>> {
    const rows = await this.prisma.personAlias.findMany({ select: { alias: true, userId: true } });
    return Object.fromEntries(rows.map((r) => [r.alias, r.userId]));
  }

  /** Keeps what HR confirmed for the next sheet: the layout, the codes used and the people picked. */
  private async rememberSetup(actor: any, setup: SheetSetup, grid: Cell[][]) {
    const actorId = actor?.id ?? actor?.sub;
    const { columns } = rememberable(setup, grid);
    const fingerprint = headingSignature(grid, setup.headerRow);
    if (fingerprint) {
      await this.prisma.importLayout.upsert({
        where: { fingerprint },
        create: { fingerprint, columns: columns as any, savedById: actorId },
        update: { columns: columns as any, savedById: actorId },
      });
    }
    for (const { code, meaning } of codesIn(grid, setup)) {
      const value = { meaning, leaveType: (meaning === 'LEAVE' ? leaveTypeOfCode(code) || null : null) as any, savedById: actorId, savedByName: actor?.name ?? 'Unknown' };
      // A "code" longer than this is a note somebody typed in a day cell.
      if (code.length <= 40) await this.prisma.attendanceCodeMap.upsert({ where: { code }, create: { code, ...value }, update: value });
    }
    for (const [alias, userId] of Object.entries(setup.people ?? {})) {
      if (userId) await this.prisma.personAlias.upsert({ where: { alias }, create: { alias, userId, confirmedById: actorId }, update: { userId, confirmedById: actorId } });
    }
  }

  /** Who each person of the sheet is in Apex: HR's pick, then Employee ID, then name. */
  private matchPeople(persons: Array<SheetPerson & { rows: number }>, directory: Directory, picks: Record<string, string | null> = {}): SheetPersonMatch[] {
    const byEmployeeId = new Map(directory.filter((u) => u.employeeId).map((u) => [u.employeeId!.toUpperCase(), u]));
    const byId = new Map(directory.map((u) => [u.id, u]));
    const brief = (u: Directory[number]) => ({ id: u.id, name: u.name, employeeId: u.employeeId });
    return persons.map((p) => {
      if (p.key in picks) {
        const userId = picks[p.key] && byId.has(picks[p.key]!) ? picks[p.key] : null;
        return { ...p, userId, how: userId ? 'picked' : 'none', candidates: [] };
      }
      if (p.sheetId) {
        const hit = byEmployeeId.get(p.sheetId.toUpperCase());
        if (hit) return { ...p, userId: hit.id, how: 'id', candidates: [] };
      }
      if (p.sheetName) {
        const candidates = sureMatches(p.sheetName, directory as any) as unknown as Directory;
        const one = pickAccount(candidates as any) as unknown as Directory[number] | null;
        if (one) return { ...p, userId: one.id, how: 'name', candidates: [] };
        if (candidates.length > 1) return { ...p, userId: null, how: 'ambiguous', candidates: candidates.map(brief) };
      }
      return { ...p, userId: null, how: 'none', candidates: [] };
    });
  }

  private async pickSheet(buffer: Buffer, fileName: string, name?: string) {
    const { sheets, issues } = await this.readUpload(buffer, fileName);
    const filled = (g: Cell[][]) => g.filter((r) => r.some((c) => c !== null && c !== undefined && String(c).trim() !== '')).length;
    const chosen = name ? sheets.find((s) => s.name === name) : [...sheets].sort((a, b) => filled(b.grid) - filled(a.grid))[0];
    if (!chosen) throw new BadRequestException(`There is no sheet called "${name}" in this file.`);
    return { sheets: sheets.map((s) => ({ name: s.name, rows: filled(s.grid) })), chosen, issues };
  }

  /**
   * Reads HR's sheet and says how Apex understands it: the layout, what each
   * column holds, what each code means and who each person is. HR changes
   * anything that is wrong and calls this again with `setup`. Writes nothing.
   */
  async readSheet(actor: any, input: { buffer: Buffer; fileName: string; setup?: Partial<SheetSetup> }) {
    this.assertMayImportSheet(actor);
    const setup = input.setup ?? {};
    const { sheets, chosen, issues } = await this.pickSheet(input.buffer, input.fileName, setup.sheet);
    const grid = chosen.grid;
    const today = this.tva.companyToday();

    const first = readShape(grid, input.fileName, today);
    const saved = await this.rememberedSetup(headingSignature(grid, first.headerRow));
    const shape = saved ? readShape(grid, input.fileName, today, saved) : first;

    const columns = shape.columns.map((c) => (c.day !== undefined || !setup.columns?.[String(c.index)] ? c : { ...c, field: setup.columns[String(c.index)] }));
    const columnMap = Object.fromEntries(columns.filter((c) => c.day === undefined).map((c) => [String(c.index), c.field])) as Record<string, SheetField>;
    const layout = setup.layout ?? (shape.layout === 'GRID' ? 'GRID' : columns.some((c) => c.field === 'date') ? 'DAILY' : 'SUMMARY');
    const codes = { ...(saved?.codes ?? {}), ...(setup.codes ?? {}) };
    const readCodes = codesIn(grid, { headerRow: shape.headerRow, layout, columns: columnMap, codes });
    const dateOrder = setup.dateOrder ?? shape.dateOrder;
    const directory = await this.directory();
    const people = this.matchPeople(peopleIn(grid, { columns: columnMap, headerRow: shape.headerRow }), directory, { ...(await this.rememberedPeople()), ...(setup.people ?? {}) });

    return {
      fileName: input.fileName,
      sheets,
      sheet: chosen.name,
      remembered: Boolean(saved),
      headerRow: shape.headerRow,
      layout,
      month: setup.month ?? shape.month ?? null,
      dateOrder,
      columns,
      codes: readCodes,
      people,
      directory: directory.map((u) => ({ id: u.id, name: u.name, employeeId: u.employeeId })),
      /** Days HR is asked about before the import: the status says one thing, the note or punches another. */
      daysToDecide: daysToDecide(
        grid,
        { sheet: chosen.name, headerRow: shape.headerRow, layout, dateOrder, columns: columnMap, codes: Object.fromEntries(readCodes.map((c) => [c.code, c.meaning])) },
        input.fileName,
      ),
      /** Rows the AI that filled the template was unsure about: shown, never imported. */
      issueCount: issues.length,
      issues: issues.slice(0, 100),
    };
  }

  // ───────────────────────────────────────────────────────────────────────
  // Preview
  // ───────────────────────────────────────────────────────────────────────

  /**
   * The whole read-only pipeline: parse, normalize, compare, classify.
   *
   * Returns what WOULD happen. Nothing is written, and nothing is remembered.
   */
  async preview(
    actor: any,
    input: { buffer: Buffer; fileName: string; mode: ImportMode; setup?: SheetSetup },
  ): Promise<ImportPreview> {
    this.assertMayPrepare(actor);

    const fileSha256 = createHash('sha256').update(input.buffer).digest('hex');
    const sheet = input.setup;

    // HR's own sheet: read by its setup; every row that cannot be applied is KEPT.
    let extracted: { rows: RawImportRow[]; problems: FileProblem[] };
    let kept: SheetRow[] = [];
    let sources = new Map<number, unknown>();
    let directory: Directory | null = null;
    let sheetNotes: ImportPreview['sheetNotes'] = null;
    if (sheet) {
      const { sheets, chosen } = await this.pickSheet(input.buffer, input.fileName, sheet.sheet);
      directory = await this.directory();
      const matches = new Map(this.matchPeople(peopleIn(chosen.grid, sheet), directory, { ...(await this.rememberedPeople()), ...(sheet.people ?? {}) }).map((m) => [m.key, m.userId]));
      const rows = sheetRows(chosen.grid, sheet, input.fileName, (p) => (p ? matches.get(p.key) ?? null : null));
      // A changed status keeps the sheet's own one and who changed it.
      const by = { byId: actor?.id ?? actor?.sub, byName: actor?.name ?? undefined };
      sources = new Map(rows.map((r) => [r.rowNumber, r.source.decision ? { ...r.source, decision: { ...r.source.decision, ...by } } : r.source]));
      kept = rows.filter((r) => r.kept);
      extracted = { rows: rows.filter((r) => !r.kept), problems: [] };
      const header = chosen.grid[sheet.headerRow] ?? [];
      sheetNotes = {
        extraColumns: Object.entries(sheet.columns)
          .filter(([, field]) => field === 'extra')
          .map(([i]) => String(header[Number(i)] ?? `Column ${Number(i) + 1}`).trim())
          .filter(Boolean),
        otherSheets: sheets.filter((s) => s.name !== chosen.name && s.rows > 0),
      };
    } else {
      const grid = await this.readGrid(input.buffer, input.fileName);
      extracted = extractRows(grid);
    }

    const base = {
      mode: input.mode,
      fileName: input.fileName,
      fileByteSize: input.buffer.byteLength,
      fileSha256,
    };

    if (extracted.rows.length === 0 && kept.length === 0) {
      return {
        ...base,
        periodFrom: null,
        periodTo: null,
        fileProblems: extracted.problems,
        summary: summarise([]),
        rows: [],
        errorFile: [],
        sheetNotes,
      };
    }

    // ── One query per THING, never per row ────────────────────────────────
    const employeeIds = [...new Set(extracted.rows.map((r) => r.rawEmployeeId.trim().toUpperCase()).filter(Boolean))];
    const employees = sheet ? [] : await this.directory({ employeeId: { in: employeeIds } });
    const employeesByEmployeeId = new Map<string, EmployeeRef>(
      employees
        .filter((e): e is typeof e & { employeeId: string } => Boolean(e.employeeId))
        .map((e) => [e.employeeId.toUpperCase(), e as EmployeeRef]),
    );
    const employeesByUserId = directory
      ? new Map<string, EmployeeRef>(directory.map((u) => [u.id, { id: u.id, employeeId: u.employeeId ?? '', name: u.name, joiningDate: employedFrom(u), lastWorkingDate: u.lastWorkingDate }]))
      : undefined;

    const companyToday = this.tva.companyToday();
    const normalized: NormalizedRow[] = extracted.rows.map((raw) =>
      normalizeRow(raw, {
        mode: input.mode,
        employeesByEmployeeId,
        employeesByUserId,
        halfDaySessionOptional: Boolean(sheet),
        companyToday,
        // The company-time authority, not a second conversion. It takes the
        // offset from the target date, so a historical month resolves with the
        // offset that was in force then rather than today's.
        toCompanyInstant: (businessDate, hhmm) => {
          const at = this.tva.companyInstantAt(businessDate, hhmm);
          // hhmm has already been validated by the normalizer, so a null here
          // would be a contradiction rather than bad input.
          if (!at) throw new Error(`Company time could not be resolved for ${businessDate} ${hhmm}`);
          return at;
        },
      }),
    );

    const resolved = normalized.filter((r) => r.proposal);
    const dates = resolved.map((r) => r.proposal!.businessDate).sort();
    const periodFrom = dates[0] ?? null;
    const periodTo = dates[dates.length - 1] ?? null;

    const userIds = [...new Set(resolved.map((r) => r.proposal!.userId))];
    const [records, monthCloses, openCorrections] = await Promise.all([
      periodFrom && periodTo
        ? this.prisma.dailyAttendance.findMany({
            where: {
              userId: { in: userIds },
              date: {
                gte: this.tva.companyDateOnly(new Date(`${periodFrom}T00:00:00.000Z`)),
                lte: this.tva.companyDateOnly(new Date(`${periodTo}T00:00:00.000Z`)),
              },
            },
            select: {
              userId: true, date: true, status: true, punchInAt: true, punchOutAt: true,
              evaluationState: true, locked: true, punchInEvidenceId: true, punchOutEvidenceId: true,
              // The digest of the facts this record was computed from. Frozen
              // onto the row so Phase 5 can tell that the day has moved since
              // the preview HR approved -- the same staleness signal
              // approveAsHr() already compares.
              sourceFingerprint: true,
            },
          })
        : Promise.resolve([]),
      this.prisma.attendanceMonthClose.findMany({
        where: { month: { in: [...new Set(dates.map((d) => d.slice(0, 7)))] } },
        select: { month: true, status: true },
      }),
      periodFrom && periodTo
        ? this.prisma.attendanceRegularization.findMany({
            where: {
              userId: { in: userIds },
              status: { in: [...OPEN_CORRECTION_STATUSES] },
              date: {
                gte: this.tva.companyDateOnly(new Date(`${periodFrom}T00:00:00.000Z`)),
                lte: this.tva.companyDateOnly(new Date(`${periodTo}T00:00:00.000Z`)),
              },
            },
            select: { userId: true, date: true },
          })
        : Promise.resolve([]),
    ]);

    const key = (userId: string, businessDate: string) => `${userId}|${businessDate}`;

    const currentByKey = new Map<string, CurrentDay>(
      records.map((r) => [
        key(r.userId, this.tva.companyBusinessDate(r.date)),
        {
          status: r.status,
          punchInAt: r.punchInAt,
          punchOutAt: r.punchOutAt,
          evaluationState: r.evaluationState,
          locked: r.locked,
          punchInEvidenceId: r.punchInEvidenceId,
          punchOutEvidenceId: r.punchOutEvidenceId,
          sourceFingerprint: r.sourceFingerprint,
        },
      ]),
    );

    const recordedByKey = sheet && periodFrom && periodTo
      ? await this.recordedDays(resolved.map((r) => r.proposal!).filter((p) => !currentByKey.has(key(p.userId, p.businessDate))))
      : undefined;

    // ── Leave authority, only for rows that claim it ──────────────────────
    //
    // Asked employee-day by employee-day through LeaveFactsService, because
    // "is there approved leave covering this date" is its question and a second
    // implementation here would eventually answer differently. Restricted to
    // the rows that actually claim LEAVE or LWP, and de-duplicated, so a file
    // with no leave in it costs nothing.
    // HR's own sheet records leave days on attendance only, so nothing is looked up.
    const leaveKeys = sheet ? [] : [
      ...new Set(
        resolved
          .filter((r) => r.proposal!.proposedStatus === 'LEAVE' || r.proposal!.proposedStatus === 'LWP')
          .map((r) => key(r.proposal!.userId, r.proposal!.businessDate)),
      ),
    ];
    const approvedLeaveByKey = new Map<string, { kind: string; leaveType?: string | null }>();
    const BATCH = 12;
    for (let i = 0; i < leaveKeys.length; i += BATCH) {
      const slice = leaveKeys.slice(i, i + BATCH);
      const facts = await Promise.all(
        slice.map((k) => {
          const [userId, businessDate] = k.split('|');
          return this.leaveFacts
            .resolveForDate(userId, businessDate)
            .catch(() => ({ kind: 'NONE' as const, leaveType: null }));
        }),
      );
      slice.forEach((k, n) => approvedLeaveByKey.set(k, facts[n] as any));
    }

    const duplicates = this.duplicates(resolved);

    const rows = normalized.map((row) =>
      classifyRow(row, {
        currentByKey,
        recordedByKey,
        monthStatusByMonth: new Map(monthCloses.map((m) => [m.month, m.status])),
        openCorrections: new Set(
          openCorrections.map((c) => key(c.userId, this.tva.companyBusinessDate(c.date))),
        ),
        approvedLeaveByKey,
        duplicateRows: duplicates,
        ...(sheet ? { authority: 'APPROVED_SHEET_IMPORT' as const, leaveWithoutRecord: true } : {}),
      }),
    );

    // Rows of HR's sheet that are stored and shown but never applied.
    const keptRows: ClassifiedRow[] = kept.map((k) => ({
      rowNumber: k.rowNumber,
      classification: 'KEPT',
      userId: k.resolvedUserId ?? null,
      employeeId: k.rawEmployeeId,
      employeeName: k.rawEmployeeName,
      businessDate: /^\d{4}-\d{2}-\d{2}$/.test(k.rawDate) ? k.rawDate : null,
      errors: [],
      warnings: [],
      conflicts: [],
      settlementReasons: [],
      current: null,
      proposed: null,
      kept: { code: k.kept!, message: KEPT_MESSAGE[k.kept!], value: k.keptValue ?? null },
    }));
    const all = [...rows, ...keptRows]
      .map((r) => (sources.has(r.rowNumber) ? { ...r, source: sources.get(r.rowNumber) } : r))
      .sort((a, b) => a.rowNumber - b.rowNumber);

    return {
      ...base,
      periodFrom,
      periodTo,
      fileProblems: extracted.problems,
      summary: summarise(all, { skipProblems: Boolean(sheet) }),
      rows: all,
      errorFile: buildErrorFileRows(all),
      sheetNotes,
    };
  }


  // ───────────────────────────────────────────────────────────────────────
  // Persistence (Phase 4). Batches and rows only -- never attendance.
  // ───────────────────────────────────────────────────────────────────────

  /**
   * A human-facing label, not an accounting sequence.
   *
   * Random rather than MAX(reference)+1: that read is a race two concurrent
   * uploads can lose, producing either a duplicate or a lost batch. The unique
   * index is the real guarantee; the retry is for the collision it would catch.
   */
  private async nextReference(): Promise<string> {
    const year = this.tva.companyToday().slice(0, 4);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const suffix = randomBytes(3).toString('hex').toUpperCase();
      const reference = `ATI-${year}-${suffix}`;
      const clash = await this.prisma.attendanceImportBatch.findUnique({
        where: { reference },
        select: { id: true },
      });
      if (!clash) return reference;
    }
    throw new BadRequestException('A batch reference could not be allocated. Try again.');
  }

  /**
   * Uploads a file, archives it, classifies it, and stores the result.
   *
   * NOTHING HERE TOUCHES ATTENDANCE. The batch and its rows are a description
   * of a change somebody might later approve.
   *
   * The ordering is deliberate, because R2 and PostgreSQL are two systems and
   * pretending otherwise is how misleading state gets written:
   *
   *   1. batch row, status UPLOADING   -- a batch that dies here is visibly
   *                                       incomplete, not a plausible empty one
   *   2. archive the file to R2
   *   3. record the object key
   *   4. classify, persist rows
   *   5. READY_FOR_REVIEW or HAS_ERRORS
   *
   * A failure at any step leaves FAILED with the reason on the row. It never
   * leaves READY_FOR_REVIEW over a file that was not archived.
   */
  async upload(
    actor: any,
    input: { buffer: Buffer; fileName: string; mode: ImportMode; setup?: SheetSetup },
  ): Promise<{ id: string; reference: string; status: string }> {
    this.assertMayPrepare(actor);
    if (input.setup) this.assertMayImportSheet(actor);

    const actorId = actor?.id ?? actor?.sub;
    const fileSha256 = createHash('sha256').update(input.buffer).digest('hex');
    const reference = await this.nextReference();

    const batch = await this.prisma.attendanceImportBatch.create({
      data: {
        reference,
        mode: input.mode as any,
        status: 'UPLOADING',
        fileName: input.fileName,
        fileByteSize: input.buffer.byteLength,
        fileSha256,
        uploadedById: actorId,
        sheetSetup: (input.setup ?? undefined) as any,
      },
      select: { id: true, reference: true },
    });

    try {
      // Audit evidence, in its own namespace and never under the database
      // backup retention rule -- there is no approved HR records deletion
      // policy, so nothing here expires on a schedule nobody chose.
      // The key is BUILT from the batch id, never from the uploaded filename:
      // a name is user-controlled, and one containing ../ or a leading slash
      // would otherwise choose where the object lands. The original name stays
      // on the batch row for display and audit.
      const objectKey = importObjectKey(this.tva.companyToday().slice(0, 4), batch.id, input.fileName);
      // A developer's own computer without the R2 vault: carry on without the
      // archive (local-archive.ts). Staging and live always archive. The batch
      // then has no vaultObjectKey, which is how it shows it was not archived.
      const archived = mayImportWithoutArchive(process.env)
        ? null
        : await this.archive(objectKey, input);

      await this.prisma.attendanceImportBatch.update({
        where: { id: batch.id },
        data: { vaultObjectKey: archived?.objectKey ?? null, status: 'VALIDATING' },
      });

      const result = await this.preview(actor, input);
      await this.persistRows(batch.id, result);
      if (input.setup) {
        // Kept on the batch, so next month's sheet in the same layout fills in by itself.
        const { chosen } = await this.pickSheet(input.buffer, input.fileName, input.setup.sheet);
        await this.prisma.attendanceImportBatch.update({
          where: { id: batch.id },
          data: {
            sheetSetup: {
              ...input.setup,
              signature: headingSignature(chosen.grid, input.setup.headerRow),
              remember: rememberable(input.setup, chosen.grid),
            } as any,
          },
        });
        await this.rememberSetup(actor, input.setup, chosen.grid);
      }

      return { id: batch.id, reference: batch.reference, status: result.summary.approvable ? 'READY_FOR_REVIEW' : 'HAS_ERRORS' };
    } catch (error: any) {
      // Truthful, not tidy. A batch that failed says so, with the reason, and
      // is never mistaken for one that produced no rows.
      await this.prisma.attendanceImportBatch
        .update({
          where: { id: batch.id },
          data: { status: 'FAILED', failureReason: String(error?.message ?? error).slice(0, 500) },
        })
        .catch(() => {});
      throw error;
    }
  }

  /** The vault's own refusals speak of user accounts, so they are said again for an import. */
  private async archive(objectKey: string, input: { buffer: Buffer; fileName: string }) {
    try {
      return await this.vault.archiveToVault(objectKey, input.buffer, importContentType(importExtensionOf(input.fileName)));
    } catch (error: any) {
      if (!(error instanceof ServiceUnavailableException)) throw error;
      const why = /not configured/i.test(error.message)
        ? 'The backup storage (R2) is not set up on this server'
        : 'The backup storage (R2) did not accept the file';
      throw new ServiceUnavailableException(
        `${why}. Apex keeps a copy of every imported sheet there, so the rows were not checked and no attendance was changed. Ask the person who runs the server to check its R2 settings.`,
        { cause: error },
      );
    }
  }

  /** Writes the classification exactly as Phase 3 produced it. */
  private async persistRows(batchId: string, result: ImportPreview) {
    const rows = result.rows.map((row) => {
      // A kept row stores what the sheet said, since there is no proposal.
      const keptValue = row.kept?.value ?? null;
      return {
        batchId,
        rowNumber: row.rowNumber,
        rawEmployeeId: row.employeeId ?? '',
        rawName: row.employeeName || null,
        rawDate: row.businessDate,
        rawStatus: row.proposed?.status ?? keptValue,
        rawPunchIn: row.proposed?.punchIn ?? null,
        rawPunchOut: row.proposed?.punchOut ?? null,
        rawHalfDay: row.proposed?.halfDay ?? null,
        rawLeaveType: row.proposed?.leaveType ?? null,
        rawReason: row.proposed?.reason ?? null,
        userId: row.userId ?? null,
        businessDate: row.businessDate
          ? this.tva.companyDateOnly(new Date(`${row.businessDate}T00:00:00.000Z`))
          : null,
        proposedStatus: (row.proposed?.status ?? null) as any,
        proposedPunchIn: row.proposed?.punchIn ? new Date(row.proposed.punchIn) : null,
        proposedPunchOut: row.proposed?.punchOut ? new Date(row.proposed.punchOut) : null,
        proposedHalfDay: (row.proposed?.halfDay ?? null) as any,
        proposedLeaveType: (row.proposed?.leaveType ?? null) as any,
        normalizedReason: row.proposed?.reason ?? null,
        currentStatus: (row.current?.status ?? null) as any,
        currentPunchIn: row.current?.punchIn ? new Date(row.current.punchIn) : null,
        currentPunchOut: row.current?.punchOut ? new Date(row.current.punchOut) : null,
        currentPunchInEvidenceId: row.current?.punchInEvidenceId ?? null,
        currentPunchOutEvidenceId: row.current?.punchOutEvidenceId ?? null,
        currentFingerprint: row.current?.sourceFingerprint ?? null,
        classification: row.classification as any,
        // Codes, not sentences. The wording is rendered from these, so a
        // reworded message never invalidates a stored verdict.
        messages: [...row.errors.map((e) => e.code), ...row.conflicts.map((c) => c.code), ...(row.kept ? [row.kept.code] : [])],
        warnings: row.warnings.map((w) => w.code),
        sourceCells: (row.source ?? undefined) as any,
      };
    });

    // Chunked: six thousand individual inserts is six thousand round trips,
    // and one statement of six thousand rows is a parameter count PostgreSQL
    // will refuse.
    const CHUNK = 500;
    for (let i = 0; i < rows.length; i += CHUNK) {
      await this.prisma.attendanceImportRow.createMany({ data: rows.slice(i, i + CHUNK) as any });
    }

    await this.prisma.attendanceImportBatch.update({
      where: { id: batchId },
      data: {
        status: result.summary.approvable ? 'READY_FOR_REVIEW' : 'HAS_ERRORS',
        periodFrom: result.periodFrom
          ? this.tva.companyDateOnly(new Date(`${result.periodFrom}T00:00:00.000Z`))
          : null,
        periodTo: result.periodTo
          ? this.tva.companyDateOnly(new Date(`${result.periodTo}T00:00:00.000Z`))
          : null,
        totalRows: result.summary.totalRows,
        newRows: result.summary.newRows,
        matchRows: result.summary.matchRows,
        changeRows: result.summary.changeRows,
        conflictRows: result.summary.conflictRows,
        invalidRows: result.summary.invalidRows,
        warningRows: result.summary.warningRows,
        keptRows: result.summary.keptRows,
      },
    });
  }

  /** Whether this file has been seen before. Information, never a refusal. */
  async previousUploadsOf(fileSha256: string, excludeBatchId?: string) {
    return this.prisma.attendanceImportBatch.findMany({
      where: { fileSha256, ...(excludeBatchId ? { id: { not: excludeBatchId } } : {}) },
      select: { id: true, reference: true, uploadedAt: true, status: true },
      orderBy: { uploadedAt: 'desc' },
      take: 5,
    });
  }

  /** Import history. Company-wide for HR authority; own batches for an operator. */
  async list(actor: any, limit = 50) {
    this.assertMayPrepare(actor);
    const companyWide = this.accessPolicy.isHrOrAdmin(actor);

    return this.prisma.attendanceImportBatch.findMany({
      where: companyWide ? {} : { uploadedById: actor?.id ?? actor?.sub },
      orderBy: { uploadedAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 200),
      include: {
        uploadedBy: { select: { id: true, name: true } },
        approvedBy: { select: { id: true, name: true } },
      },
    });
  }

  async findOne(actor: any, id: string) {
    this.assertMayPrepare(actor);
    const batch = await this.prisma.attendanceImportBatch.findUnique({
      where: { id },
      include: {
        uploadedBy: { select: { id: true, name: true } },
        approvedBy: { select: { id: true, name: true } },
      },
    });
    if (!batch) throw new NotFoundException('Import batch not found');

    // An operator sees what they prepared. HR authority sees everything.
    if (!this.accessPolicy.isHrOrAdmin(actor) && batch.uploadedById !== (actor?.id ?? actor?.sub)) {
      throw new ForbiddenException('That import batch was prepared by somebody else.');
    }
    return batch;
  }

  /** The stored rows, so a preview survives the request that produced it. */
  async rowsOf(actor: any, id: string, filter?: string) {
    await this.findOne(actor, id);
    const rows = await this.prisma.attendanceImportRow.findMany({
      where: { batchId: id, ...(filter ? { classification: filter as any } : {}) },
      orderBy: { rowNumber: 'asc' },
      take: 20_000,
    });
    const asked = rows.map((row) => ({ ...row, twoAnswers: twoAnswers(row) }));
    const before = await this.chosenBefore(id, asked.filter((r) => r.twoAnswers));
    return asked.map((row) => ({ ...row, chosenBefore: before.get(row.id) ?? null }));
  }

  /** What HR chose for the same days in an earlier import, so the same sheet is not decided from nothing again. */
  private async chosenBefore(batchId: string, rows: { id: string; userId: string | null; businessDate: Date | null }[]) {
    const found = new Map<string, 'SYSTEM' | 'SHEET'>();
    if (!rows.length) return found;
    const dates = rows.map((r) => r.businessDate!.getTime());
    const earlier = await this.prisma.attendanceImportRow.findMany({
      where: {
        batchId: { not: batchId },
        userId: { in: [...new Set(rows.map((r) => r.userId!))] },
        businessDate: { gte: new Date(Math.min(...dates)), lte: new Date(Math.max(...dates)) },
        OR: ['SYSTEM', 'SHEET'].map((choice) => ({ sourceCells: { path: ['twoAnswers', 'choice'], equals: choice } })),
      },
      select: { userId: true, businessDate: true, sourceCells: true },
      orderBy: { batch: { createdAt: 'asc' } },
    });
    const day = (r: { userId: string | null; businessDate: Date | null }) => `${r.userId}|${r.businessDate!.getTime()}`;
    const last = new Map(earlier.map((r) => [day(r), (r.sourceCells as any).twoAnswers.choice]));
    for (const r of rows) if (last.has(day(r))) found.set(r.id, last.get(day(r)));
    return found;
  }

  /** Punches, or Start Work sessions, of days that have no attendance result yet. Read as the evaluator reads them. */
  private async recordedDays(days: { userId: string; businessDate: string }[]) {
    const out: NonNullable<ClassifyContext['recordedByKey']> = new Map();
    if (!days.length) return out;
    const dates = days.map((d) => d.businessDate).sort();
    const at = (d: string) => this.tva.companyDateOnly(new Date(`${d}T00:00:00.000Z`));
    const userId = { in: [...new Set(days.map((d) => d.userId))] };
    const range = { gte: at(dates[0]), lte: at(dates[dates.length - 1]) };
    const [punches, sessions, setting] = await Promise.all([
      this.prisma.attendancePunchEvidence.findMany({
        where: { userId, businessDate: range },
        orderBy: { serverOccurredAt: 'asc' },
        select: { id: true, userId: true, businessDate: true, type: true, serverOccurredAt: true },
      }),
      this.prisma.workSession.findMany({
        where: { userId, date: range },
        orderBy: { createdAt: 'asc' },
        select: { userId: true, date: true, startWorkAt: true, logoutAt: true, autoClosed: true },
      }),
      this.prisma.appSetting.findUnique({ where: { key: ATTENDANCE_V2_SETTING_KEY } }),
    ]);
    const group = <T extends { userId: string }>(rows: T[], date: (r: T) => Date) => {
      const by = new Map<string, T[]>();
      for (const r of rows) {
        const k = `${r.userId}|${this.tva.companyBusinessDate(date(r))}`;
        by.set(k, [...(by.get(k) ?? []), r]);
      }
      return by;
    };
    const punchesOf = group(punches, (r) => r.businessDate);
    const sessionsOf = group(sessions, (r) => r.date);
    const from = (setting?.value as any)?.punchEvidenceRequiredFrom;
    for (const { userId: person, businessDate } of days) {
      const k = `${person}|${businessDate}`;
      const evidence = punchesOf.get(k) ?? [];
      const { punchIn, punchOut } = dayPunches(evidence);
      const worked = evidence.length || sessionEvidenceOn(businessDate, from) === 'NOT_EVIDENCE' ? { in: null, out: null } : sessionTimes(sessionsOf.get(k) ?? []);
      const punchInAt = punchIn?.serverOccurredAt ?? worked.in;
      const punchOutAt = punchOut?.serverOccurredAt ?? worked.out;
      if (punchInAt || punchOutAt) out.set(k, { punchInAt, punchOutAt, punchInEvidenceId: punchIn?.id ?? null, punchOutEvidenceId: punchOut?.id ?? null });
    }
    return out;
  }

  /**
   * HR's answer for the days Apex and the sheet disagree on, before the import.
   * SHEET leaves the row as it is; SYSTEM keeps Apex's data. Who chose is kept
   * with the row. Nothing on attendance changes here.
   */
  async chooseData(actor: any, id: string, raw: unknown): Promise<{ system: number; sheet: number }> {
    this.assertMayImportSheet(actor);
    const answers = Object.entries((raw ?? {}) as Record<string, unknown>);
    if (typeof raw !== 'object' || Array.isArray(raw) || !answers.length || answers.some(([, v]) => v !== 'SYSTEM' && v !== 'SHEET')) {
      throw new BadRequestException('Choose the system data or the sheet data for each day.');
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "attendance_import_batches" WHERE id = ${id} FOR UPDATE`;
      const batch = await tx.attendanceImportBatch.findUnique({ where: { id }, select: { status: true, sheetSetup: true } });
      if (!batch) throw new NotFoundException('Import batch not found');
      if (!batch.sheetSetup || batch.status !== 'READY_FOR_REVIEW') throw new BadRequestException('This sheet was already imported or cancelled. Check it again.');
      const rows = await tx.attendanceImportRow.findMany({ where: { batchId: id, classification: { in: ['NEW', 'CHANGE'] } } });
      const open = new Map(rows.filter((r) => twoAnswers(r)).map((r) => [r.id, r]));
      if (answers.some(([rowId]) => !open.has(rowId))) throw new BadRequestException('One of these days no longer has two answers. Check the sheet again.');

      const by = { byId: actor?.id ?? actor?.sub, byName: actor?.name ?? undefined };
      let system = 0;
      let kept = 0;
      for (const [rowId, choice] of answers) {
        const row = open.get(rowId)!;
        const data: Record<string, unknown> = { sourceCells: { ...((row.sourceCells as object | null) ?? {}), twoAnswers: { choice, ...by } } };
        if (choice === 'SYSTEM') {
          system += 1;
          if (mustRestoreApex(row)) {
            // No status: the day is worked out from Apex's punches like any other day.
            Object.assign(data, { proposedStatus: null, proposedPunchIn: row.currentPunchIn, proposedPunchOut: row.currentPunchOut, proposedHalfDay: null, proposedLeaveType: null });
          } else {
            kept += 1;
            Object.assign(data, { classification: 'KEPT', messages: ['KEPT_SYSTEM_DATA'] });
          }
        }
        await tx.attendanceImportRow.update({ where: { id: rowId }, data });
      }
      if (kept) await tx.attendanceImportBatch.update({ where: { id }, data: { changeRows: { decrement: kept } } });
      return { system, sheet: answers.length - system };
    }, { maxWait: 15_000, timeout: 240_000 });
  }

  /**
   * The rows an operator has to fix, as a workbook.
   *
   * Rendered from the STORED problem codes rather than by re-reading the file:
   * the codes are the durable record, and the sentences are presentation. A
   * reworded message never invalidates a stored verdict.
   */
  async errorWorkbook(actor: any, id: string): Promise<{ buffer: Buffer; filename: string }> {
    const batch = await this.findOne(actor, id);
    const rows = await this.prisma.attendanceImportRow.findMany({
      where: { batchId: id, classification: { in: ['INVALID', 'CONFLICT'] } },
      orderBy: { rowNumber: 'asc' },
    });

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Apex OS Attendance';
    const sheet = wb.addWorksheet('Rows to fix');
    sheet.columns = [
      { header: 'Row Number', key: 'rowNumber', width: 12 },
      { header: 'Employee ID', key: 'employeeId', width: 16 },
      { header: 'Employee Name', key: 'employeeName', width: 26 },
      { header: 'Date', key: 'date', width: 14 },
      { header: 'Value', key: 'value', width: 22 },
      { header: 'Error Code', key: 'code', width: 34 },
      { header: 'Error', key: 'error', width: 70 },
      { header: 'Suggested Fix', key: 'fix', width: 60 },
    ];
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: 'frozen', ySplit: 1 }];

    for (const row of rows) {
      for (const code of row.messages) {
        sheet.addRow({
          rowNumber: row.rowNumber,
          employeeId: row.rawEmployeeId,
          employeeName: row.rawName ?? '',
          date: row.rawDate ?? '',
          // Raw input only. No coordinates, no photo reference, nothing an
          // error report has no business carrying.
          value: row.rawStatus ?? '',
          code,
          error: describeCode(code),
          fix: suggestForCode(code),
        });
      }
    }

    return {
      buffer: Buffer.from(await wb.xlsx.writeBuffer()),
      filename: `Attendance_Import_Errors_${batch.reference}.xlsx`,
    };
  }

  /** Employee-days repeated in one file, and whether the repeats disagree. */
  private duplicates(resolved: NormalizedRow[]) {
    const found = findDuplicateKeys(
      resolved.map((r) => ({
        rowNumber: r.rowNumber,
        employeeKey: r.proposal!.userId,
        businessDate: r.proposal!.businessDate,
      })),
    );

    const byKey = new Map<string, NormalizedRow[]>();
    for (const r of resolved) {
      const k = `${r.proposal!.userId}|${r.proposal!.businessDate}`;
      byKey.set(k, [...(byKey.get(k) ?? []), r]);
    }

    const out = new Map<string, { rows: number[]; conflicting: boolean }>();
    for (const [k, lines] of found) {
      const group = byKey.get(k) ?? [];
      const shapes = new Set(
        group.map((r) => {
          const p = r.proposal!;
          return [
            p.proposedStatus,
            p.proposedPunchIn?.toISOString() ?? '',
            p.proposedPunchOut?.toISOString() ?? '',
            p.proposedHalfDay ?? '',
          ].join('|');
        }),
      );
      out.set(k, { rows: lines, conflicting: shapes.size > 1 });
    }
    return out;
  }
}
