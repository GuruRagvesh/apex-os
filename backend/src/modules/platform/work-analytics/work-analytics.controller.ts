import { Controller, Get, Header, Param, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { WorkAccessService, type WorkAccessView } from './work-access.service';
import { WorkAnalyticsService, type WorkViewResponse } from './work-analytics.service';
import { WorkQueryDto } from './work-analytics.dto';

/**
 *   GET /api/work-analytics/access         what the signed-in user may see (sidebar, tabs)
 *   GET /api/work-analytics/:tab/:view     one view of Tickets, Workday or Productivity
 *                                          tickets:      analytics | attention | people | reviews
 *                                          workday:      overview | attention | people
 *                                          productivity: coverage | gaps | people
 *   GET /api/work-analytics/tickets/people/export.csv   Work by person as CSV
 *   GET /api/work-analytics/workday/people/export.csv   Workday by person as CSV
 *   GET /api/work-analytics/productivity/people/export.csv   Productivity by person as CSV
 *   GET /api/team-analytics/:view          today | weekly | approvals
 *
 * Switch off or unknown view: 404. Employees, interns (and the HR flag on
 * Work and Productivity): 403. Order inside every view: signed in, switch on,
 * page permission, scope (visibleUserIds for teams), no Testing department,
 * then filters and numbers. Reads only: nothing here writes.
 */
@ApiTags('Work and Productivity')
@Controller('work-analytics')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class WorkAnalyticsController {
  constructor(
    private readonly access: WorkAccessService,
    private readonly views: WorkAnalyticsService,
  ) {}

  @Get('access')
  @Header('Cache-Control', 'no-store')
  getAccess(@CurrentUser() user: any): Promise<WorkAccessView> {
    return this.access.access(user);
  }

  @Get('tickets/people/export.csv')
  @Header('Cache-Control', 'no-store')
  async ticketsPeopleCsv(@CurrentUser() user: any, @Query() query: WorkQueryDto, @Res() res: Response): Promise<void> {
    const { filename, body } = await this.views.ticketsPeopleCsv(user, query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(body);
  }

  @Get('workday/people/export.csv')
  @Header('Cache-Control', 'no-store')
  async workdayPeopleCsv(@CurrentUser() user: any, @Query() query: WorkQueryDto, @Res() res: Response): Promise<void> {
    const { filename, body } = await this.views.workdayPeopleCsv(user, query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(body);
  }

  @Get('productivity/people/export.csv')
  @Header('Cache-Control', 'no-store')
  async productivityPeopleCsv(@CurrentUser() user: any, @Query() query: WorkQueryDto, @Res() res: Response): Promise<void> {
    const { filename, body } = await this.views.productivityPeopleCsv(user, query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(body);
  }

  @Get(':tab/:view')
  @Header('Cache-Control', 'no-store')
  view(@CurrentUser() user: any, @Param('tab') tab: string, @Param('view') view: string, @Query() query: WorkQueryDto): Promise<WorkViewResponse> {
    return this.views.wpView(user, tab, view, query);
  }
}

@ApiTags('Team')
@Controller('team-analytics')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class TeamAnalyticsController {
  constructor(private readonly views: WorkAnalyticsService) {}

  @Get(':view')
  @Header('Cache-Control', 'no-store')
  view(@CurrentUser() user: any, @Param('view') view: string): Promise<WorkViewResponse> {
    return this.views.teamView(user, view);
  }
}
