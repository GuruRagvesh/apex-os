import { Body, Controller, Get, Header, Param, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../../../shared/guards/roles.guard';
import { Roles } from '../../../../shared/decorators/roles.decorator';
import { ROLES } from '../../../../shared/constants/roles';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { SetSwitchDto, SwitchParamDto } from './insights-switches.dto';
import { InsightsSwitchesService, type SwitchesView } from './insights-switches.service';

/**
 * The insights dashboards' on/off switches (admin screen /insights/switches).
 *
 *   GET   /api/insights/switches              the ten switches, readers, last change
 *   PATCH /api/insights/switches/:dashboard   { enabled, reason } for ONE dashboard
 *
 * Super Admin only, for viewing and changing (owner's decision, 23 Nov 2026).
 * Every handler carries @Roles(SUPER_ADMIN): RolesGuard lets a handler with no
 * @Roles through. The service checks the role again. The actor is the
 * signed-in user's id (req.user.id), never `sub`.
 */
@ApiTags('Insights')
@Controller('insights/switches')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class InsightsSwitchesController {
  constructor(private readonly switches: InsightsSwitchesService) {}

  @Get()
  @Roles(ROLES.SUPER_ADMIN)
  @Header('Cache-Control', 'no-store')
  list(@CurrentUser() user: any): Promise<SwitchesView> {
    return this.switches.list(user);
  }

  @Patch(':dashboard')
  @Roles(ROLES.SUPER_ADMIN)
  @Header('Cache-Control', 'no-store')
  set(@CurrentUser() user: any, @Param() params: SwitchParamDto, @Body() body: SetSwitchDto): Promise<SwitchesView> {
    return this.switches.set(user, params.dashboard, body.enabled, body.reason);
  }
}
