import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../../shared/guards/roles.guard';
import { Roles } from '../../../shared/decorators/roles.decorator';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { ROLES } from '../../../shared/constants/roles';
import { DepartmentChangeRequestsService } from './department-change-requests.service';

/**
 * Hierarchy change requests raised from the Departments page. Approval,
 * rejection and cancellation use the existing change-request routes:
 * GET /users/change-requests/pending, PATCH /users/change-requests/:id/approve|reject|cancel.
 */
@ApiTags('Change Requests')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class DepartmentChangeRequestsController {
  constructor(private readonly requests: DepartmentChangeRequestsService) {}

  /** "Make team lead of {team}". A Manager is further limited to departments in their scope. */
  @Post('teams/:id/lead-requests')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.MANAGER)
  createTeamLeadRequest(@Param('id') teamId: string, @Body() body: { userId: string; reason?: string }, @CurrentUser() user: any) {
    return this.requests.createTeamLeadRequest(teamId, body, user);
  }

  /** Move a person from another department into this one. A Manager is limited to departments in their scope. */
  @Post('departments/:id/move-requests')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.MANAGER)
  createDepartmentMoveRequest(@Param('id') departmentId: string, @Body() body: { userId: string; reason?: string }, @CurrentUser() user: any) {
    return this.requests.createDepartmentMoveRequest(departmentId, body, user);
  }

  /** Pending team-lead and move requests touching this department. Same viewers as GET /departments/:id. */
  @Get('departments/:id/pending-requests')
  listDepartmentPending(@Param('id') departmentId: string, @CurrentUser() user: any) {
    return this.requests.listDepartmentPending(departmentId, user);
  }
}
