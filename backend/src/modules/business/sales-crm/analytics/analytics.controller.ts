import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { AnalyticsService } from './analytics.service';
import { AnalyticsDrilldownQueryDto, AnalyticsQueryDto } from './dto/analytics-query.dto';

// Read-only. Every route needs Sales CRM workspace access and `analytics.view`; which leads and people a person sees comes
// from their entitlement scope in the service, never from a role name or the request.
@ApiTags('Sales CRM — Analytics')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@RequireSalesCrmAction('analytics.view')
@Controller('sales-crm/analytics')
export class AnalyticsController {
  constructor(
    private readonly analytics: AnalyticsService,
  ) {}

  @Get('filter-options')
  filterOptions(@Query() query: AnalyticsQueryDto, @CurrentUser() user: any) {
    return this.analytics.filterOptions(query, user);
  }

  @Get('overview')
  overview(@Query() query: AnalyticsQueryDto, @CurrentUser() user: any) {
    return this.analytics.overview(query, user);
  }

  @Get('managers')
  managers(@Query() query: AnalyticsQueryDto, @CurrentUser() user: any) {
    return this.analytics.managers(query, user);
  }

  @Get('lifecycle')
  lifecycle(@Query() query: AnalyticsQueryDto, @CurrentUser() user: any) {
    return this.analytics.lifecycle(query, user);
  }

  @Get('drilldown')
  drilldown(@Query() query: AnalyticsDrilldownQueryDto, @CurrentUser() user: any) {
    return this.analytics.drilldown(query, user);
  }
}
