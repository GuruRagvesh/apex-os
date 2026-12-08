import { Body, Controller, Get, Header, Param, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../../shared/guards/roles.guard';
import { Roles } from '../../../shared/decorators/roles.decorator';
import { ROLES } from '../../../shared/constants/roles';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { FeatureFlagParamDto, SetFeatureFlagDto } from './feature-flags.dto';
import { FeatureFlagsService, type FeatureFlagsView } from './feature-flags.service';

/**
 *   GET   /api/feature-flags         the five switches and their last change
 *   PATCH /api/feature-flags/:flag   { enabled, reason } for ONE switch
 *
 * Super Admin only (owner's decision, 4 Dec 2026). Every handler carries
 * @Roles(SUPER_ADMIN) because RolesGuard lets a handler with no @Roles through;
 * the service checks the role again. Other users learn what they may see from
 * GET /api/hr-analytics/access, never the raw switches.
 */
@ApiTags('Feature switches')
@Controller('feature-flags')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class FeatureFlagsController {
  constructor(private readonly flags: FeatureFlagsService) {}

  @Get()
  @Roles(ROLES.SUPER_ADMIN)
  @Header('Cache-Control', 'no-store')
  list(@CurrentUser() user: any): Promise<FeatureFlagsView> {
    return this.flags.list(user);
  }

  @Patch(':flag')
  @Roles(ROLES.SUPER_ADMIN)
  @Header('Cache-Control', 'no-store')
  set(@CurrentUser() user: any, @Param() params: FeatureFlagParamDto, @Body() body: SetFeatureFlagDto): Promise<FeatureFlagsView> {
    return this.flags.set(user, params.flag, body.enabled, body.reason);
  }
}
