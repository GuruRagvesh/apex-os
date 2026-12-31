import { BadRequestException, Body, Controller, Get, Param, Post, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../../shared/decorators/current-user.decorator';
import { MAX_IMPORT_BYTES } from '../../import/import-rows';
import { formatOf } from '../../import/template-upload';
import { HolidayImportService } from './holiday-import.service';

const SHEET_UPLOAD = FileInterceptor('file', {
  limits: { fileSize: MAX_IMPORT_BYTES },
  fileFilter: (_req, file, cb) => {
    if (formatOf(file.originalname)) cb(null, true);
    else cb(new BadRequestException('Upload an Excel (.xlsx), CSV (.csv) or JSON (.json) file.'), false);
  },
});
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Import holidays (Admin / Super Admin).
 *
 *   GET  /api/attendance/calendar/holidays/import/template.xlsx|.csv|.json  empty templates
 *   GET  /api/attendance/calendar/holidays/import/prompts                   the AI prompt for each template
 *   POST /api/attendance/calendar/holidays/import/read                      what each row will do; writes nothing
 *   POST /api/attendance/calendar/holidays/import                           saves the holidays
 *   GET  /api/attendance/calendar/holidays/imports                          earlier imports
 *   POST /api/attendance/calendar/holidays/imports/:id/undo                 takes one back
 */
@ApiTags('Attendance Calendar')
@Controller('attendance/calendar/holidays')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class HolidayImportController {
  constructor(private readonly holidays: HolidayImportService) {}

  @Get('import/template.xlsx')
  xlsx(@CurrentUser() user: any, @Res() res: Response) {
    return this.sendTemplate(user, 'xlsx', res);
  }

  @Get('import/template.csv')
  csv(@CurrentUser() user: any, @Res() res: Response) {
    return this.sendTemplate(user, 'csv', res);
  }

  @Get('import/template.json')
  json(@CurrentUser() user: any, @Res() res: Response) {
    return this.sendTemplate(user, 'json', res);
  }

  private async sendTemplate(user: any, format: 'xlsx' | 'csv' | 'json', res: Response) {
    const t = await this.holidays.template(user, format);
    res.setHeader('Content-Type', t.type);
    res.setHeader('Content-Disposition', `attachment; filename="${t.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(t.body);
  }

  @Get('import/prompts')
  prompts(@CurrentUser() user: any) {
    return this.holidays.prompts(user);
  }

  @Post('import/read')
  @UseInterceptors(SHEET_UPLOAD)
  read(@CurrentUser() user: any, @UploadedFile() file: Express.Multer.File, @Body('setup') setup?: string) {
    if (!file) throw new BadRequestException('No file was uploaded.');
    return this.holidays.read(user, { buffer: file.buffer, fileName: file.originalname, setup });
  }

  @Post('import')
  @UseInterceptors(SHEET_UPLOAD)
  apply(@CurrentUser() user: any, @UploadedFile() file: Express.Multer.File, @Body('setup') setup?: string) {
    if (!file) throw new BadRequestException('No file was uploaded.');
    return this.holidays.apply(user, { buffer: file.buffer, fileName: file.originalname, setup });
  }

  @Get('imports')
  imports(@CurrentUser() user: any) {
    return this.holidays.imports(user);
  }

  @Post('imports/:id/undo')
  undo(@CurrentUser() user: any, @Param('id') id: string) {
    if (!ID.test(id)) throw new BadRequestException('That is not an import id.');
    return this.holidays.undo(user, id);
  }
}
