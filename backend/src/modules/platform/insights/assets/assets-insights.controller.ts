import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { DashboardQueryDto, MonthQuery } from '../insights.controller';
import { AssetsInsightsService } from './assets-insights.service';

/**
 * Dashboard 07 (Assets): GET /api/insights/assets?month=yyyy-MM.
 *
 * Its own controller under the same /insights path, so the shared
 * InsightsController's constructor (and the tests that build it) stay as
 * they are. Same rules: GET only, JwtAuthGuard, no-store, 404 while the
 * `assets` switch is off, 403 for anyone but HR and admins. The month only
 * picks the rent month (and the year of the rent chart); everything else is
 * as it is right now.
 */
@ApiTags('Insights')
@Controller('insights')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class AssetsInsightsController {
  constructor(
    private readonly assets: AssetsInsightsService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  @Get('assets')
  @Header('Cache-Control', 'no-store')
  async overview(@CurrentUser() user: any, @Query() query: MonthQuery) {
    await this.availability.assertAvailable('assets', user);
    return this.assets.overview(user, query.month);
  }

  /**
   * Dashboard 07 in the Night Blue layout: six KPIs, six charts, flags and
   * filter choices. `month` picks the rent month and the year of charts 1
   * and 5; `departmentId` ('none' = No department) and `personId` only narrow.
   */
  @Get('assets/dashboard')
  @Header('Cache-Control', 'no-store')
  async dashboard(@CurrentUser() user: any, @Query() query: DashboardQueryDto) {
    await this.availability.assertAvailable('assets', user);
    return this.assets.dashboard(user, { month: query.month, departmentId: query.departmentId, personId: query.personId });
  }
}
