import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { LeadsService } from './leads.service';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from './access/sales-crm-access.guard';
import { ArchivedLeadsQueryDto } from './leads/dto/archived-leads-query.dto';
import { CheckLeadIdentityDto } from './leads/dto/check-lead-identity.dto';
import { CreateActivityDto } from './leads/dto/create-activity.dto';
import { CreateCallLogDto } from './leads/dto/create-call-log.dto';
import { CreateLeadDto } from './leads/dto/create-lead.dto';
import { CreateNoteDto } from './leads/dto/create-note.dto';
import { LeadListQueryDto } from './leads/dto/lead-list-query.dto';
import { StageChangeDto } from './leads/dto/stage-change.dto';
import { UpdateActivityDto } from './leads/dto/update-activity.dto';
import { UpdateColumnsDto } from './leads/dto/update-columns.dto';
import { UpdateLeadDto } from './leads/dto/update-lead.dto';
import { LeadActivityService } from './leads/lead-activity.service';
import { LeadCallLogService } from './leads/lead-call-log.service';
import { LeadColumnsService } from './leads/lead-columns.service';
import { LeadNotesService } from './leads/lead-notes.service';
import { LeadStageService } from './leads/lead-stage.service';
import { CreateDealDto } from './deals/dto/deal.dto';
import { CreateLeadRequirementDto } from './requirements/dto/requirement.dto';

// Every route requires authentication AND Sales CRM workspace access (class
// level), plus the typed action for that operation. Record scope is applied in
// SalesAccessService from the same entitlement snapshot the guard evaluated.
// Static segments (columns, identity-check, bulk) are declared before ":id".
// Follow-up routes (including POST :id/followups) live in FollowupsController.
@ApiTags('Sales CRM — Leads')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/leads')
export class LeadsController {
  constructor(
    private leadsService: LeadsService,
    private stageService: LeadStageService,
    private activityService: LeadActivityService,
    private callLogService: LeadCallLogService,
    private notesService: LeadNotesService,
    private columnsService: LeadColumnsService,
  ) {}

  @Get()
  @RequireSalesCrmAction('leads.view')
  findAll(@Query() query: LeadListQueryDto, @CurrentUser() user: any) {
    return this.leadsService.findAll(query, user);
  }

  // Static route: must stay above ":id". The four Leads-page KPI cards for the same filters and scope as GET /sales-crm/leads.
  @Get('summary')
  @RequireSalesCrmAction('leads.view')
  summary(@Query() query: LeadListQueryDto, @CurrentUser() user: any) {
    return this.leadsService.summary(query, user);
  }

  // Static route: must stay above ":id". Needs leads.view AND the archive-administration action (leads.delete).
  @Get('archived')
  @RequireSalesCrmAction('leads.view', 'leads.delete')
  listArchived(@Query() query: ArchivedLeadsQueryDto, @CurrentUser() user: any) {
    return this.leadsService.listArchived(query, user);
  }

  @Get('columns')
  @RequireSalesCrmAction('leads.view')
  getColumns(@CurrentUser() user: any) {
    return this.columnsService.get(user);
  }

  @Put('columns')
  @RequireSalesCrmAction('leads.view')
  updateColumns(@Body() dto: UpdateColumnsDto, @CurrentUser() user: any) {
    return this.columnsService.update(dto, user);
  }

  @Post('identity-check')
  @RequireSalesCrmAction('leads.create')
  checkIdentity(@Body() dto: CheckLeadIdentityDto, @CurrentUser() user: any) {
    return this.leadsService.checkIdentity(dto, user);
  }

  @Patch('bulk')
  @RequireSalesCrmAction('leads.bulk')
  bulkUpdate(@Body() body: any, @CurrentUser() user: any) {
    return this.leadsService.bulkUpdate(body, user);
  }

  @Get(':id')
  @RequireSalesCrmAction('leads.view')
  findOne(@Param('id') id: string, @CurrentUser() user: any) {
    return this.leadsService.findOne(id, user);
  }

  @Post()
  @RequireSalesCrmAction('leads.create')
  create(@Body() dto: CreateLeadDto, @CurrentUser() user: any, @Headers('x-idempotency-key') idempotencyKey?: string) {
    return this.leadsService.create(dto, user, idempotencyKey);
  }

  @Put(':id')
  @RequireSalesCrmAction('leads.update')
  update(@Param('id') id: string, @Body() dto: UpdateLeadDto, @CurrentUser() user: any) {
    return this.leadsService.update(id, dto, user);
  }

  @Patch(':id')
  @RequireSalesCrmAction('leads.update')
  patch(@Param('id') id: string, @Body() dto: UpdateLeadDto, @CurrentUser() user: any) {
    return this.leadsService.update(id, dto, user);
  }

  @Delete(':id')
  @RequireSalesCrmAction('leads.delete')
  remove(@Param('id') id: string, @CurrentUser() user: any) {
    return this.leadsService.remove(id, user);
  }

  @Post(':id/stage-change')
  @RequireSalesCrmAction('leads.update')
  changeStage(@Param('id') id: string, @Body() dto: StageChangeDto, @CurrentUser() user: any) {
    return this.stageService.changeStage(id, dto, user);
  }

  @Patch(':id/owner')
  @RequireSalesCrmAction('leads.reassign')
  reassignOwner(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.leadsService.reassignOwner(id, body, user);
  }

  @Get(':id/activities')
  @RequireSalesCrmAction('leads.view')
  activities(@Param('id') id: string, @CurrentUser() user: any) {
    return this.activityService.list(id, user);
  }

  @Post(':id/activities')
  addActivity(@Param('id') id: string, @Body() dto: CreateActivityDto, @CurrentUser() user: any) {
    return this.activityService.add(id, dto, user);
  }

  @Post(':id/call-logs')
  @RequireSalesCrmAction('leads.activity.create')
  addCallLog(@Param('id') id: string, @Body() dto: CreateCallLogDto, @CurrentUser() user: any, @Headers('x-idempotency-key') idempotencyKey?: string) {
    return this.callLogService.add(id, dto, user, idempotencyKey);
  }

  @Patch(':id/activities/:activityId')
  @RequireSalesCrmAction('leads.sensitive.edit')
  updateActivity(@Param('id') id: string, @Param('activityId') activityId: string, @Body() dto: UpdateActivityDto, @CurrentUser() user: any) {
    return this.activityService.update(id, activityId, dto, user);
  }

  @Delete(':id/activities/:activityId')
  @RequireSalesCrmAction('leads.sensitive.edit')
  deleteActivity(@Param('id') id: string, @Param('activityId') activityId: string, @CurrentUser() user: any) {
    return this.activityService.remove(id, activityId, user);
  }

  @Post(':id/notes')
  @RequireSalesCrmAction('leads.activity.create')
  addNote(@Param('id') id: string, @Body() dto: CreateNoteDto, @CurrentUser() user: any) {
    return this.notesService.add(id, dto, user);
  }

  @Post(':id/requirements')
  addRequirement(@Param('id') id: string, @Body() dto: CreateLeadRequirementDto, @CurrentUser() user: any) {
    return this.leadsService.addRequirement(id, dto, user);
  }

  @Post(':id/deals')
  @RequireSalesCrmAction('deals.work')
  addDeal(@Param('id') id: string, @Body() dto: CreateDealDto, @CurrentUser() user: any) {
    return this.leadsService.addDeal(id, dto, user);
  }
}
