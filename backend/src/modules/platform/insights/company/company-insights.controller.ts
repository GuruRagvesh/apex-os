import { Controller, Get, Header, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { CompanyInsightsService } from './company-insights.service';

/**
 * Dashboard 09 (Company today): GET /api/insights/company.
 *
 * Its own controller under the same /insights path. GET only, JwtAuthGuard,
 * no-store, 404 while the `company` switch is off, 403 for anyone but admins
 * (HR included). No query parameters: the page is always "today". Only the
 * `company` switch is checked; the dashboards it reads from are called
 * through their services, so their own switches do not matter here.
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

  @Get('company')
  @Header('Cache-Control', 'no-store')
  async overview(@CurrentUser() user: any) {
    await this.availability.assertAvailable('company', user);
    return this.company.overview(user);
  }
}
