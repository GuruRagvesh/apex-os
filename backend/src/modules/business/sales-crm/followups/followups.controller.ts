import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { CompleteFollowupDto } from './dto/complete-followup.dto';
import { CreateFollowupDto } from './dto/create-followup.dto';
import { UpdateFollowupDto } from './dto/update-followup.dto';
import { FollowupsService } from './followups.service';

// Authentication and Sales CRM workspace access apply to the whole class; each
// route adds its typed action. Record scope and owner/admin rules live in
// FollowupsService. Edit and delete use `leads.sensitive.edit`, which only
// Admin and Super Admin can hold.
@ApiTags('Sales CRM — Follow-ups')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm')
export class FollowupsController {
  constructor(private readonly followups: FollowupsService) {}

  @Get('leads/:id/followups')
  @RequireSalesCrmAction('leads.view')
  list(@Param('id') id: string, @CurrentUser() user: any) {
    return this.followups.list(id, user);
  }

  @Post('leads/:id/followups')
  @RequireSalesCrmAction('followups.manage')
  create(@Param('id') id: string, @Body() dto: CreateFollowupDto, @CurrentUser() user: any) {
    return this.followups.create(id, dto, user);
  }

  @Patch('leads/:id/followups/:followupId')
  @RequireSalesCrmAction('leads.sensitive.edit')
  update(@Param('id') id: string, @Param('followupId') followupId: string, @Body() dto: UpdateFollowupDto, @CurrentUser() user: any) {
    return this.followups.update(id, followupId, dto, user);
  }

  @Delete('leads/:id/followups/:followupId')
  @RequireSalesCrmAction('leads.sensitive.edit')
  remove(@Param('id') id: string, @Param('followupId') followupId: string, @CurrentUser() user: any) {
    return this.followups.remove(id, followupId, user);
  }

  @Post('leads/:id/followups/:followupId/complete')
  @RequireSalesCrmAction('followups.manage')
  complete(@Param('id') id: string, @Param('followupId') followupId: string, @Body() dto: CompleteFollowupDto, @CurrentUser() user: any) {
    return this.followups.complete(id, followupId, dto, user);
  }

  @Patch('followups/:id')
  @RequireSalesCrmAction('leads.sensitive.edit')
  updateById(@Param('id') id: string, @Body() dto: UpdateFollowupDto, @CurrentUser() user: any) {
    return this.followups.updateById(id, dto, user);
  }
}
