import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { DashboardQueryDto } from '../insights.controller';
import { CompanyInsightsService } from './company-insights.service';

/**
 * Dashboard 09 (Business Overview, was Company today):
 * GET /api/insights/company/dashboard (Night Blue).
 *
 * Its own controller under the same /insights path. GET only, JwtAuthGuard,
 * no-store, 404 while the `company` switch is off, 403 for anyone but admins
 * (HR included). Takes a period and the Department / Person filters.
 */
@ApiTags('Insights')
@Controller('insights')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class CompanyInsightsController {
  constructor(
    private readonly company: CompanyInsightsService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  /**
   * Dashboard 09 in the Night Blue layout (Business Overview): six KPIs, six
   * charts, flags and filter choices.
   * Department and Person only narrow the reader's scope; `view` is ignored.
   */
  @Get('company/dashboard')
  @Header('Cache-Control', 'no-store')
  async dashboard(@CurrentUser() user: any, @Query() query: DashboardQueryDto) {
    await this.availability.assertAvailable('company', user);
    const { period, date, month, fy, departmentId, personId } = query;
    return this.company.dashboard(user, { period, date, month, fy, departmentId, personId });
  }
}
