import { Body, Controller, Get, Header, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../../../shared/guards/roles.guard';
import { Roles } from '../../../../shared/decorators/roles.decorator';
import { ROLES } from '../../../../shared/constants/roles';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { MyWorkService } from './my-work.service';

/** My work: the caller's own open tickets. The service allows each action on their own tickets only. */
@ApiTags('My work')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class MyWorkController {
  constructor(private readonly myWork: MyWorkService) {}

  @Get('my-work')
  @Header('Cache-Control', 'no-store')
  mine(@CurrentUser() user: any) { return this.myWork.mine(user); }

  @Get('my-work/company-stale')
  @Header('Cache-Control', 'no-store')
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN)
  companyStale(@CurrentUser() user: any) { return this.myWork.companyStale(user); }

  @Patch('tickets/:id/plan-date')
  planDate(@Param('id') id: string, @Body() body: { dueDate?: unknown }, @CurrentUser() user: any) {
    return this.myWork.planDate(id, body?.dueDate, user);
  }

  @Post('tickets/:id/drop')
  drop(@Param('id') id: string, @Body() body: { reason?: unknown }, @CurrentUser() user: any) {
    return this.myWork.drop(id, body?.reason, user);
  }
}
