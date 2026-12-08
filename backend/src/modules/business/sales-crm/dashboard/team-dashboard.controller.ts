import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { TeamDashboardService } from './team-dashboard.service';
import { ReportQueryDto, TeamFilterQueryDto, TeamRecordsQueryDto } from './dto/team-dashboard-query.dto';

// The team Dashboard and the Analytics and Reports pages (2026-12-07). Team Lead and above: `dashboard.analytics.view` (role-held,
// unchanged). Person, scope and every record are checked again in the service on each call.
@ApiTags('Sales CRM — Team Dashboard and Reports')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@RequireSalesCrmAction('crm.workspace.open')
@RequireSalesCrmAction('dashboard.analytics.view')
@Controller('sales-crm')
export class TeamDashboardController {
  constructor(private readonly team: TeamDashboardService) {}

  @Get('dashboard/team/options')
  options(@CurrentUser() user: any) {
    return this.team.options(user);
  }

  @Get('dashboard/team')
  dashboard(@Query() query: TeamFilterQueryDto, @CurrentUser() user: any) {
    return this.team.dashboard(query, user);
  }

  @Get('dashboard/team/records/:panel')
  records(@Param('panel') panel: string, @Query() query: TeamRecordsQueryDto, @CurrentUser() user: any) {
    return this.team.records(panel, query, user);
  }

  @RequireSalesCrmAction('dashboard.reports.view')
  @Get('analytics/reports')
  catalogue(@CurrentUser() user: any) {
    return this.team.catalogue(user);
  }

  @RequireSalesCrmAction('dashboard.reports.view')
  @Get('analytics/reports/:slug')
  report(@Param('slug') slug: string, @Query() query: ReportQueryDto, @CurrentUser() user: any) {
    return this.team.report(slug, query, user);
  }
}
