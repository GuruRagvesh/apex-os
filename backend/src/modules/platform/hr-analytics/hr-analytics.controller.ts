import { Controller, Get, Header, Param, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { HrAccessService, type HrAccessView, type HrTab, type HrTabView } from './hr-access.service';

/**
 *   GET /api/hr-analytics/access      what the signed-in user may see (sidebar, tabs, My assets)
 *   GET /api/hr-analytics/tabs/:tab   placeholder for People / Attendance / Assets:
 *                                     404 while switched off, 403 for employees and interns,
 *                                     otherwise the scope and the people it counts
 *
 * Role checks live in HrAccessService because the HR flag (on any role) cannot
 * be expressed with @Roles. Reads only.
 */
@ApiTags('HR Management')
@Controller('hr-analytics')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class HrAnalyticsController {
  constructor(private readonly hr: HrAccessService) {}

  @Get('access')
  @Header('Cache-Control', 'no-store')
  access(@CurrentUser() user: any): Promise<HrAccessView> {
    return this.hr.access(user);
  }

  @Get('tabs/:tab')
  @Header('Cache-Control', 'no-store')
  tab(@CurrentUser() user: any, @Param('tab') tab: string): Promise<HrTabView> {
    return this.hr.tab(user, tab as HrTab);
  }
}
