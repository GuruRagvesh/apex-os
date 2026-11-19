import { Controller, Get, Header, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { SalesInsightsService } from './sales-insights.service';

/**
 * Dashboard 08 (Sales): GET /api/insights/sales.
 *
 * Its own controller under the same /insights path. GET only, JwtAuthGuard,
 * no-store, 404 while the `sales` switch is off, 403 for anyone but admins
 * (HR included). No query parameters: the page is always "this month" and
 * "today".
 */
@ApiTags('Insights')
@Controller('insights')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class SalesInsightsController {
  constructor(
    private readonly sales: SalesInsightsService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  @Get('sales')
  @Header('Cache-Control', 'no-store')
  async overview(@CurrentUser() user: any) {
    await this.availability.assertAvailable('sales', user);
    return this.sales.overview(user);
  }
}
