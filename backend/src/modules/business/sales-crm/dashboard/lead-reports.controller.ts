import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { SalesCrmExportsService } from '../exports/sales-crm-exports.service';
import { DuplicateDeleteDto, DuplicateMergeDto, LeadReportBuildDto, LeadReportFiltersDto, LeadReportRecordsDto } from './dto/lead-reports.dto';
import { LeadMergeService } from './lead-merge.service';
import { LeadReportsService } from './lead-reports.service';

const csvCell = (value: unknown) => {
  const text = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

// The six lead reports of Analytics and Reports (2026-12-08): Manager, Admin and Super Admin (`dashboard.reports.view`, role-held).
// Build and popups are read-only POSTs (the filters are lists). Every person, record and count is checked again in the service.
@ApiTags('Sales CRM — Lead reports')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@RequireSalesCrmAction('crm.workspace.open')
@RequireSalesCrmAction('dashboard.analytics.view')
@RequireSalesCrmAction('dashboard.reports.view')
@Controller('sales-crm/analytics/lead-reports')
export class LeadReportsController {
  constructor(private readonly reports: LeadReportsService, private readonly merges: LeadMergeService, private readonly exportsLog: SalesCrmExportsService) {}

  @Get('options')
  options(@CurrentUser() user: any) {
    return this.reports.options(user);
  }

  @Post(':slug/build')
  @HttpCode(200)
  build(@Param('slug') slug: string, @Body() dto: LeadReportBuildDto, @CurrentUser() user: any) {
    return this.reports.build(slug, dto, user);
  }

  @Post(':slug/records')
  @HttpCode(200)
  records(@Param('slug') slug: string, @Body() dto: LeadReportRecordsDto, @CurrentUser() user: any) {
    return this.reports.records(slug, dto, user);
  }

  /** The permitted export: CSV (opens in Excel), the same redaction as the screen, logged in the CRM export log. */
  @Post('duplicates/export')
  @HttpCode(200)
  @RequireSalesCrmAction('dashboard.export')
  async exportDuplicates(@Body() dto: LeadReportFiltersDto, @CurrentUser() user: any) {
    const ctx = await this.reports.context({ field: dto.field }, user);
    const { field, rows } = await this.reports.duplicateExportRows(ctx);
    const columns = rows.length ? Object.keys(rows[0]) : ['Selected Field Value', 'Number of Duplicates', 'Lead Name', 'Company', 'Lead Owner', 'Lead Stage', 'Created On'];
    const csv = `﻿${[columns.map(csvCell).join(','), ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(','))].join('\r\n')}\r\n`;
    const fileName = `duplicate-leads-${field}-${new Date().toISOString().slice(0, 10)}.csv`;
    await this.exportsLog.recordGeneratedExport({ collection: 'lead-duplicates', format: 'csv', fileName, filters: { field }, rowCount: rows.length, actorId: user.id });
    return { fileName, csv, rowCount: rows.length };
  }

  @Post('duplicates/merge-preview')
  @HttpCode(200)
  mergePreview(@Body() dto: DuplicateMergeDto, @CurrentUser() user: any) {
    return this.merges.preview(dto, user);
  }

  @Post('duplicates/merge')
  @HttpCode(200)
  merge(@Body() dto: DuplicateMergeDto, @CurrentUser() user: any) {
    return this.merges.merge(dto, user);
  }

  @Post('duplicates/delete')
  @HttpCode(200)
  remove(@Body() dto: DuplicateDeleteDto, @CurrentUser() user: any) {
    return this.merges.remove(dto, user);
  }

}
