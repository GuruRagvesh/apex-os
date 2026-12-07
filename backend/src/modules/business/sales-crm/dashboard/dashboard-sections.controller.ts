import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { DashboardSectionsService } from './dashboard-sections.service';
import { DashboardActionListQueryDto, DashboardDrilldownQueryDto, DashboardExportQueryDto, DashboardSectionQueryDto } from './dto/dashboard-section-query.dto';

// The unified Sales Analytics Dashboard. Every route needs active CRM membership, workspace access and `crm.workspace.open`; the
// section, filter, scope and export rules are enforced again in the service on every call (hidden tabs are never trusted).
@ApiTags('Sales CRM — Dashboard sections')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@RequireSalesCrmAction('crm.workspace.open')
@Controller('sales-crm/dashboard')
export class DashboardSectionsController {
  constructor(private readonly sections: DashboardSectionsService) {}

  /** Which sections, filters and actions the caller has. Names only the caller's own allowed sections. */
  @Get('capabilities')
  capabilities(@CurrentUser() user: any) {
    return this.sections.capabilities(user);
  }

  @Get('filter-options')
  @RequireSalesCrmAction('dashboard.analytics.view')
  filterOptions(@CurrentUser() user: any) {
    return this.sections.filterOptions(user);
  }

  @Get('sections/:section')
  section(@Param('section') section: string, @Query() query: DashboardSectionQueryDto, @CurrentUser() user: any) {
    return this.sections.section(section, query, user);
  }

  /** The active section's report, authorised and logged on the server: CSV is returned as a file, PDF as data the browser draws. */
  @Get('export/:section')
  @RequireSalesCrmAction('dashboard.export')
  async export(@Param('section') section: string, @Query() query: DashboardExportQueryDto, @CurrentUser() user: any, @Res({ passthrough: true }) response: Response) {
    const result = await this.sections.export(section, query, user);
    if (!('csv' in result)) return result;
    // CSV: written and logged on the server, sent as a UTF-8 attachment (the same headers as the CRM's other downloads).
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="${result.fileName}"`);
    response.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return result.csv;
  }

  /** One page of a Today's Action Board category (View all), continued with the cursor the previous page returned. */
  @Get('action-board/:category')
  actionBoard(@Param('category') category: string, @Query() query: DashboardActionListQueryDto, @CurrentUser() user: any) {
    return this.sections.actionBoardList(category, query, user);
  }

  /** A record list behind a metric (Stage Movement cell, follow-up cards, High-score, Information Added). */
  @Get('drilldown/:kind')
  drilldown(@Param('kind') kind: string, @Query() query: DashboardDrilldownQueryDto, @CurrentUser() user: any) {
    return this.sections.drilldown(kind, query, user);
  }
}
