import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { LeadsService } from './leads.service';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from './access/sales-crm-access.guard';

// Every route requires authentication AND Sales CRM workspace access (class
// level), plus the typed action for that operation. Record scope is applied in
// SalesAccessService from the same entitlement snapshot the guard evaluated.
@ApiTags('Sales CRM — Leads')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/leads')
export class LeadsController {
  constructor(private leadsService: LeadsService) {}

  @Get()
  @RequireSalesCrmAction('leads.view')
  findAll(@Query() query: any, @CurrentUser() user: any) {
    return this.leadsService.findAll(query, user);
  }

  @Get(':id')
  @RequireSalesCrmAction('leads.view')
  findOne(@Param('id') id: string, @CurrentUser() user: any) {
    return this.leadsService.findOne(id, user);
  }

  @Post()
  @RequireSalesCrmAction('leads.create')
  create(@Body() body: any, @CurrentUser() user: any) {
    return this.leadsService.create(body, user);
  }

  @Put(':id')
  @RequireSalesCrmAction('leads.update')
  update(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.leadsService.update(id, body, user);
  }

  @Patch('bulk')
  @RequireSalesCrmAction('leads.bulk')
  bulkUpdate(@Body() body: any, @CurrentUser() user: any) {
    return this.leadsService.bulkUpdate(body, user);
  }

  @Patch(':id/owner')
  @RequireSalesCrmAction('leads.reassign')
  reassignOwner(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.leadsService.reassignOwner(id, body, user);
  }

  @Post(':id/activities')
  @RequireSalesCrmAction('leads.activity.create')
  addActivity(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.leadsService.addActivity(id, body, user);
  }

  @Post(':id/followups')
  @RequireSalesCrmAction('followups.manage')
  addFollowup(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.leadsService.addFollowup(id, body, user);
  }

  @Post(':id/requirements')
  @RequireSalesCrmAction('requirements.manage')
  addRequirement(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.leadsService.addRequirement(id, body, user);
  }

  @Post(':id/deals')
  @RequireSalesCrmAction('deals.work')
  addDeal(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.leadsService.addDeal(id, body, user);
  }

  @Delete(':id')
  @RequireSalesCrmAction('leads.delete')
  remove(@Param('id') id: string, @CurrentUser() user: any) {
    return this.leadsService.remove(id, user);
  }
}
