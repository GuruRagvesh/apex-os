import { Controller, Get, Header, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { WorkAccessService, type WorkAccessView } from './work-access.service';
import { WorkAnalyticsService, type WorkViewResponse } from './work-analytics.service';
import { WorkdayQueryDto } from './workday/workday-analytics.dto';

/**
 *   GET /api/work-analytics/access         what the signed-in user may see (sidebar, tabs)
 *   GET /api/work-analytics/:tab/:view     one view of Tickets, Workday or Productivity
 *                                          tickets:      analytics | attention | people | reviews
 *                                          workday:      overview | attention | people
 *                                          productivity: coverage | gaps | people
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

  @Get(':tab/:view')
  @Header('Cache-Control', 'no-store')
  view(@CurrentUser() user: any, @Param('tab') tab: string, @Param('view') view: string, @Query() query: WorkdayQueryDto): Promise<WorkViewResponse> {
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
