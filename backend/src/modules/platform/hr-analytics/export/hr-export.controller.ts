import { Controller, Get, Header, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { ExportQueryDto } from '../attendance/hr-attendance.dto';
import { HrExportService } from './hr-export.service';

/**
 *   GET /api/hr-analytics/export          attendance and / or leave balances, one file or one zip
 *   GET /api/hr-analytics/export/people   who the viewer may export (the Person filter)
 *
 * Anyone with HR Management Attendance, for their own scope; leave balances for HR and admins.
 */
@ApiTags('HR Management')
@Controller('hr-analytics/export')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class HrExportController {
  constructor(private readonly exports: HrExportService) {}

  @Get('people')
  @Header('Cache-Control', 'no-store')
  people(@CurrentUser() user: any) {
    return this.exports.people(user);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async export(@CurrentUser() user: any, @Query() query: ExportQueryDto, @Res() res: Response): Promise<void> {
    const { filename, contentType, buffer } = await this.exports.export(user, query);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  }
}
