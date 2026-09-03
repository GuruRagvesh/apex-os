import { Body, Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { AttendanceSettingsService } from './attendance-settings.service';

/**
 * Attendance Settings — HR's control plane.
 *
 * Authorisation is asserted in the service on every call rather than by a
 * decorator here, matching the rest of the attendance module: the rule is not
 * a role list, and a guard that looked like one would drift from the service
 * that actually enforces it.
 *
 * Nothing on this controller can grant HR authority. See the service.
 */
@ApiTags('Attendance Settings')
@Controller('attendance/settings')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class AttendanceSettingsController {
  constructor(private readonly settings: AttendanceSettingsService) {}

  @Get('overview')
  @ApiOperation({ summary: 'The whole settings snapshot, in one read' })
  overview(@CurrentUser() user: any) {
    return this.settings.overview(user);
  }

  @Get('authority')
  @ApiOperation({ summary: 'Who holds attendance authority, and how' })
  authority(@CurrentUser() user: any) {
    return this.settings.authoritySummary(user);
  }

  @Get('data-operators')
  @ApiOperation({ summary: 'Attendance data operators' })
  operators(@CurrentUser() user: any) {
    return this.settings.listDataOperators(user);
  }

  @Post('data-operators')
  @ApiOperation({ summary: 'Grant the attendance data operator capability' })
  addOperator(@CurrentUser() user: any, @Body() body: { userId: string }) {
    return this.settings.addDataOperator(user, body?.userId);
  }

  @Delete('data-operators/:userId')
  @ApiOperation({ summary: 'Revoke the attendance data operator capability' })
  removeOperator(@CurrentUser() user: any, @Param('userId') userId: string) {
    return this.settings.removeDataOperator(user, userId);
  }
}
