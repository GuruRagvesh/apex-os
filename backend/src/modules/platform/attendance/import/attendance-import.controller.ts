import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { AttendanceImportService } from './attendance-import.service';
import { AttendanceImportApplyService } from './attendance-import-apply.service';
import { buildImportTemplate, IMPORT_TEMPLATE_FILENAME } from './import-template';
import { MAX_IMPORT_BYTES } from './import-rows';
import type { ImportMode } from './import-normalize';
import { parseUploadMode } from './import-mode';
import { parseSetup } from './sheet-layout';
import { csvTemplate, formatOf, jsonTemplate, xlsxTemplate, type ImportFormat } from './template-upload';
import { ATTENDANCE_SPEC, attendanceImportPrompt } from './attendance-import-formats';

/** HR's own sheet, or the template an AI filled: .xlsx, .csv or .json (decided by the name, read by content). */
const SHEET_UPLOAD = FileInterceptor('file', {
  limits: { fileSize: MAX_IMPORT_BYTES },
  fileFilter: (_req, file, cb) => {
    if (formatOf(file.originalname)) cb(null, true);
    else cb(new BadRequestException('Upload an Excel (.xlsx), CSV (.csv) or JSON (.json) file.'), false);
  },
});

/** The attendance template in one format, as a download. */
async function sendSheetTemplate(imports: AttendanceImportService, user: any, format: ImportFormat, res: Response) {
  imports.assertMayImportSheet(user);
  const body = format === 'csv' ? csvTemplate(ATTENDANCE_SPEC) : format === 'json' ? jsonTemplate(ATTENDANCE_SPEC) : Buffer.from(await xlsxTemplate(ATTENDANCE_SPEC).xlsx.writeBuffer());
  const type = format === 'csv' ? 'text/csv; charset=utf-8' : format === 'json' ? 'application/json; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Disposition', `attachment; filename="apex-attendance-template.${format}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(body);
}

function setupOf(raw: unknown, partial: boolean) {
  try {
    return partial ? parseSetup(raw, true) : parseSetup(raw, false);
  } catch (error: any) {
    throw new BadRequestException(error?.message ?? 'The sheet setup could not be read.');
  }
}

/**
 * Attendance Data Control — preparation and review only.
 *
 * Approve and apply are two routes, not one. Approval records that a human
 * looked at the comparison and accepted it; apply executes that decision
 * against whatever is true at the moment of execution. Collapsing them would
 * remove the only moment at which Apex OS can notice that the world moved
 * between the two.
 *
 * Neither route writes attendance directly: an applied row becomes an
 * AttendanceRegularization and goes through the one engine allowed to revise an
 * official fact.
 *
 * Every route is authorised in the service rather than by a decorator, because
 * the rule is not a single role: HR authority sees the company, an attendance
 * data operator sees what they prepared, and nobody else reaches any of it.
 */
@ApiTags('Attendance Import')
@Controller('attendance/import')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class AttendanceImportController {
  constructor(
    private readonly imports: AttendanceImportService,
    private readonly apply: AttendanceImportApplyService,
  ) {}

  @Get('template.xlsx')
  async template(@CurrentUser() user: any, @Res() res: Response) {
    this.imports.assertMayPrepare(user);

    const wb = buildImportTemplate(new Date());
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${IMPORT_TEMPLATE_FILENAME}"`);
    res.send(buffer);
  }

  /**
   * The template for HR's sheet in three formats (one row per person per day,
   * no employee data) and the AI prompt for each. Admin or Super Admin only.
   */
  @Get('sheet-template.xlsx')
  sheetXlsx(@CurrentUser() user: any, @Res() res: Response) {
    return sendSheetTemplate(this.imports, user, 'xlsx', res);
  }

  @Get('sheet-template.csv')
  sheetCsv(@CurrentUser() user: any, @Res() res: Response) {
    return sendSheetTemplate(this.imports, user, 'csv', res);
  }

  @Get('sheet-template.json')
  sheetJson(@CurrentUser() user: any, @Res() res: Response) {
    return sendSheetTemplate(this.imports, user, 'json', res);
  }

  @Get('sheet-prompts')
  sheetPrompts(@CurrentUser() user: any) {
    this.imports.assertMayImportSheet(user);
    return { xlsx: attendanceImportPrompt('xlsx'), csv: attendanceImportPrompt('csv'), json: attendanceImportPrompt('json') };
  }

  /**
   * Uploads, archives, classifies and stores. Writes no attendance.
   *
   * The MIME allow-list mirrors the ticket importer's, plus text/csv. Older
   * .xls and macro-enabled .xlsm are refused: a macro is code, and an import
   * must be a statement of fact rather than something that runs.
   */
  @Post()
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMPORT_BYTES },
      fileFilter: (_req, file, cb) => {
        const ALLOWED = [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'text/csv',
          'application/csv',
          'application/octet-stream',
        ];
        if (ALLOWED.includes(file.mimetype)) cb(null, true);
        else cb(new BadRequestException('Upload an .xlsx or .csv file.'), false);
      },
    }),
  )
  async upload(
    @CurrentUser() user: any,
    @UploadedFile() file: Express.Multer.File,
    @Query('mode') mode?: string,
  ) {
    if (!file) throw new BadRequestException('No file was uploaded.');
    // Exhaustive: the two correction modes pass; RECOVERY_IMPORT is refused
    // (fail closed) until the dedicated recovery vault exists; anything else is
    // the same "choose a mode" error as before.
    const importMode: ImportMode = parseUploadMode(mode);

    return this.imports.upload(user, {
      buffer: file.buffer,
      fileName: file.originalname,
      mode: importMode,
    });
  }

  /**
   * HR's own sheet, step 1: how Apex reads it (layout, columns, codes, people).
   * Writes nothing. Admin or Super Admin only. Sent again with `setup` after
   * HR changes a match.
   */
  @Post('read')
  @UseInterceptors(SHEET_UPLOAD)
  readSheet(@CurrentUser() user: any, @UploadedFile() file: Express.Multer.File, @Body('setup') setup?: string) {
    if (!file) throw new BadRequestException('No file was uploaded.');
    return this.imports.readSheet(user, { buffer: file.buffer, fileName: file.originalname, setup: setupOf(setup, true) });
  }

  /**
   * HR's own sheet, step 2: stores the batch with every row (kept rows too) for
   * the preview. Writes no attendance. Always a historical import.
   */
  @Post('sheet')
  @UseInterceptors(SHEET_UPLOAD)
  uploadSheet(@CurrentUser() user: any, @UploadedFile() file: Express.Multer.File, @Body('setup') setup?: string) {
    if (!file) throw new BadRequestException('No file was uploaded.');
    return this.imports.upload(user, {
      buffer: file.buffer,
      fileName: file.originalname,
      mode: 'HISTORICAL_MIGRATION',
      setup: setupOf(setup, false) as any,
    });
  }

  @Get()
  list(@CurrentUser() user: any, @Query('limit') limit?: string) {
    return this.imports.list(user, limit ? Number(limit) : undefined);
  }

  @Get(':id')
  async findOne(@CurrentUser() user: any, @Param('id') id: string) {
    const batch = await this.imports.findOne(user, id);
    return {
      ...batch,
      // Information, never a refusal: the same workbook may legitimately be
      // uploaded again to see what has changed since.
      previousUploadsOfThisFile: await this.imports.previousUploadsOf(batch.fileSha256, batch.id),
    };
  }

  /** The stored classification, so a preview outlives the request that made it. */
  @Get(':id/preview')
  preview(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Query('classification') classification?: string,
  ) {
    return this.imports.rowsOf(user, id, classification);
  }

  /** Records the decision. Creates no correction and writes no attendance. */
  /** HR decided not to import: the batch stays as the record, nothing is applied. */
  @Post(':id/cancel')
  cancel(@CurrentUser() user: any, @Param('id') id: string) {
    return this.apply.cancel(user, id);
  }

  /** Puts back every day an applied import changed. Admin or Super Admin only. */
  @Post(':id/undo')
  undo(@CurrentUser() user: any, @Param('id') id: string) {
    return this.apply.undo(user, id);
  }

  /** HR's choice for the days Apex and the sheet disagree on: { choices: { rowId: 'SYSTEM' | 'SHEET' } }. */
  @Post(':id/choices')
  chooseData(@CurrentUser() user: any, @Param('id') id: string, @Body() body: { choices?: unknown }) {
    return this.imports.chooseData(user, id, body?.choices);
  }

  @Post(':id/approve')
  approve(@CurrentUser() user: any, @Param('id') id: string) {
    return this.apply.approve(user, id);
  }

  /**
   * Executes an approved batch.
   *
   * Returns a summary, not six thousand rows -- the per-row outcome lives on
   * the batch detail, where it can be paged.
   */
  @Post(':id/apply')
  applyBatch(@CurrentUser() user: any, @Param('id') id: string) {
    return this.apply.apply(user, id);
  }

  /**
   * Continues a batch whose apply died. Explicit, never automatic.
   *
   * Refused while the previous run is still beating; permitted only once its
   * lease has gone stale.
   */
  @Post(':id/resume')
  resume(@CurrentUser() user: any, @Param('id') id: string) {
    return this.apply.resume(user, id);
  }

  /**
   * Reclassifies a batch that stopped because the facts moved, and returns it
   * for a fresh approval. The only way out of REVIEW_REQUIRED.
   */
  @Post(':id/re-preview')
  rePreview(@CurrentUser() user: any, @Param('id') id: string) {
    return this.apply.rePreview(user, id);
  }

  @Get(':id/errors.xlsx')
  async errors(@CurrentUser() user: any, @Param('id') id: string, @Res() res: Response) {
    const { buffer, filename } = await this.imports.errorWorkbook(user, id);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }
}
