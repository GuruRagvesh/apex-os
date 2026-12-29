import { BadRequestException, Body, Controller, Get, Param, Post, Put, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { MAX_IMPORT_BYTES } from '../../../platform/attendance/import/import-rows';
import { LeaveBalancesService } from './leave-balances.service';
import { formatOf } from './leave-balance-formats';

const SHEET_UPLOAD = FileInterceptor('file', {
  limits: { fileSize: MAX_IMPORT_BYTES },
  fileFilter: (_req, file, cb) => {
    if (formatOf(file.originalname)) cb(null, true);
    else cb(new BadRequestException('Upload an Excel (.xlsx), CSV (.csv) or JSON (.json) file.'), false);
  },
});

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Leave balances (HR Management -> Attendance -> Leave balances).
 *
 *   GET  /api/leave-balances                 everyone's balance for a year, with pro rata (HR and admins)
 *   GET  /api/leave-balances/export.csv      that list as CSV
 *   PUT  /api/leave-balances/:userId         set one person's balance, with a note (Admin / Super Admin)
 *   GET  /api/leave-balances/import/template.xlsx|.csv|.json  empty templates (Admin / Super Admin)
 *   GET  /api/leave-balances/import/prompts  the AI prompt for each template (Admin / Super Admin)
 *   POST /api/leave-balances/import/read     how Apex reads a balance sheet; writes nothing (Admin / Super Admin)
 *   POST /api/leave-balances/import          saves every row that can be saved, at once (Admin / Super Admin)
 *   GET  /api/leave-balances/imports         earlier imports, of one year or all (HR and admins)
 *   POST /api/leave-balances/imports/:id/undo  puts back what one import changed (Admin / Super Admin)
 *   GET  /api/leave-balances/:userId/history one person's balance and its earlier values (HR and admins)
 *
 * Who may do what is checked in the service.
 */
@ApiTags('Leave balances')
@Controller('leave-balances')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class LeaveBalancesController {
  constructor(private readonly balances: LeaveBalancesService) {}

  @Get()
  list(@CurrentUser() user: any, @Query('year') year?: string, @Query('departmentId') departmentId?: string, @Query('search') search?: string) {
    return this.balances.list(user, { year, departmentId: departmentId || undefined, search: search?.slice(0, 100) });
  }

  @Get('export.csv')
  async csv(@CurrentUser() user: any, @Res() res: Response, @Query('year') year?: string, @Query('departmentId') departmentId?: string, @Query('search') search?: string) {
    const { filename, body } = await this.balances.csv(user, { year, departmentId: departmentId || undefined, search: search?.slice(0, 100) });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(`﻿${body}`);
  }

  @Get('imports')
  imports(@CurrentUser() user: any, @Query('year') year?: string) {
    return this.balances.imports(user, { year });
  }

  @Post('imports/:id/undo')
  undo(@CurrentUser() user: any, @Param('id') id: string) {
    if (!ID.test(id)) throw new BadRequestException('That is not an import id.');
    return this.balances.undoImport(user, id);
  }

  @Get(':userId/history')
  history(@CurrentUser() user: any, @Param('userId') userId: string, @Query('year') year?: string) {
    if (!ID.test(userId)) throw new BadRequestException('That is not a person id.');
    return this.balances.personHistory(user, userId, { year });
  }

  @Put(':userId')
  setOne(@CurrentUser() user: any, @Param('userId') userId: string, @Body() body: { year?: number; kind?: string; days?: number; asOfDate?: string; note?: string }) {
    if (!ID.test(userId)) throw new BadRequestException('That is not a person id.');
    return this.balances.setOne(user, userId, body ?? {});
  }

  @Get('import/template.xlsx')
  xlsxTemplate(@CurrentUser() user: any, @Res() res: Response) {
    return this.sendTemplate(user, 'xlsx', res);
  }

  @Get('import/template.csv')
  csvTemplate(@CurrentUser() user: any, @Res() res: Response) {
    return this.sendTemplate(user, 'csv', res);
  }

  @Get('import/template.json')
  jsonTemplate(@CurrentUser() user: any, @Res() res: Response) {
    return this.sendTemplate(user, 'json', res);
  }

  private async sendTemplate(user: any, format: 'xlsx' | 'csv' | 'json', res: Response) {
    const t = await this.balances.template(user, format);
    res.setHeader('Content-Type', t.type);
    res.setHeader('Content-Disposition', `attachment; filename="${t.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(t.body);
  }

  @Get('import/prompts')
  prompts(@CurrentUser() user: any) {
    return this.balances.prompts(user);
  }

  @Post('import/read')
  @UseInterceptors(SHEET_UPLOAD)
  read(@CurrentUser() user: any, @UploadedFile() file: Express.Multer.File, @Body('setup') setup?: string) {
    if (!file) throw new BadRequestException('No file was uploaded.');
    return this.balances.read(user, { buffer: file.buffer, fileName: file.originalname, setup });
  }

  @Post('import')
  @UseInterceptors(SHEET_UPLOAD)
  apply(@CurrentUser() user: any, @UploadedFile() file: Express.Multer.File, @Body('setup') setup?: string) {
    if (!file) throw new BadRequestException('No file was uploaded.');
    return this.balances.apply(user, { buffer: file.buffer, fileName: file.originalname, setup });
  }
}
