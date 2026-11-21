import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, Matches } from 'class-validator';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { SalesInsightsService } from './sales-insights.service';

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** GET /insights/sales/dashboard: a period, and filters that only narrow the reader's scope. */
export class SalesDashboardQueryDto {
  @IsOptional()
  @IsIn(['today', 'week', 'month', 'year'])
  period?: 'today' | 'week' | 'month' | 'year';

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be written yyyy-MM-dd' })
  date?: string;

  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must be written yyyy-MM' })
  month?: string;

  @IsOptional()
  @Matches(/^\d{4}(-\d{4})?$/, { message: 'fy must be written yyyy-yyyy' })
  fy?: string;

  @IsOptional()
  @Matches(ID, { message: 'departmentId is not an id' })
  departmentId?: string;

  @IsOptional()
  @Matches(ID, { message: 'personId is not an id' })
  personId?: string;
}

/**
 * Dashboard 08 (Sales): GET /api/insights/sales and GET /api/insights/sales/dashboard.
 *
 * Its own controller under the same /insights path. GET only, JwtAuthGuard,
 * no-store, 404 while the `sales` switch is off, 403 for anyone but admins
 * (HR included).
 *
 * /insights/sales (the older overview, always "this month" and "today") is
 * kept but no screen calls it any more; the Night Blue page reads
 * /insights/sales/dashboard.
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

  /** Night Blue layout: six KPIs, six charts, flags and filter choices. */
  @Get('sales/dashboard')
  @Header('Cache-Control', 'no-store')
  async dashboard(@CurrentUser() user: any, @Query() query: SalesDashboardQueryDto) {
    await this.availability.assertAvailable('sales', user);
    return this.sales.dashboard(user, query);
  }
}
