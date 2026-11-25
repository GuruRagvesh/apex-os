import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { DashboardService } from './dashboard.service';
import { DashboardQueryDto } from './dto/dashboard-query.dto';

// Read-only. Every route needs Sales CRM workspace access and `crm.workspace.open`; which records a person sees comes from
// their entitlement scope in the service, never from the request.
@ApiTags('Sales CRM — Dashboard')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@RequireSalesCrmAction('crm.workspace.open')
@Controller('sales-crm/dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('summary')
  summary(@Query() query: DashboardQueryDto, @CurrentUser() user: any) {
    return this.dashboard.summary(query, user);
  }

  @Get('action-board')
  actionBoard(@Query() query: DashboardQueryDto, @CurrentUser() user: any) {
    return this.dashboard.actionBoard(query, user);
  }

  @Get('owner-performance')
  ownerPerformance(@Query() query: DashboardQueryDto, @CurrentUser() user: any) {
    return this.dashboard.ownerPerformance(query, user);
  }

  @Get('needs-attention')
  needsAttention(@Query() query: DashboardQueryDto, @CurrentUser() user: any) {
    return this.dashboard.needsAttention(query, user);
  }
}
