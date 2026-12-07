import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { ClientChildrenService } from './client-children.service';
import { ClientsService } from './clients.service';
import { CompleteClientFollowupDto } from './dto/complete-client-followup.dto';
import { CreateClientActivityDto } from './dto/create-client-activity.dto';
import { CreateClientFollowupDto } from './dto/create-client-followup.dto';
import { CreateClientNoteDto } from './dto/create-client-note.dto';
import { ClientListQueryDto } from './dto/client-list-query.dto';
import { ClientOptionsQueryDto } from './dto/client-options-query.dto';
import { ClientRequirementsQueryDto } from './dto/client-requirements-query.dto';
import { CreateClientDto } from './dto/create-client.dto';
import { UpdateClientDto } from './dto/update-client.dto';

// Authentication and Sales CRM workspace access apply to the whole class; each route adds its typed action.
// Reads are company-wide with `clients.view`; writes need `clients.manage` and are scoped in the service
// (WP-08 mutation rule). The literal `options` segment is declared before `:id`.
@ApiTags('Sales CRM — Clients')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/clients')
export class ClientsController {
  constructor(private readonly clients: ClientsService, private readonly children: ClientChildrenService) {}

  @Get()
  @RequireSalesCrmAction('clients.view')
  list(@Query() query: ClientListQueryDto, @CurrentUser() user: any) {
    return this.clients.list(query, user);
  }

  @Get('options')
  @RequireSalesCrmAction('clients.view')
  options(@Query() query: ClientOptionsQueryDto) {
    return this.clients.options(query);
  }

  @Post()
  @RequireSalesCrmAction('clients.manage')
  create(@Body() dto: CreateClientDto, @CurrentUser() user: any) {
    return this.clients.create(dto, user);
  }

  @Get(':id')
  @RequireSalesCrmAction('clients.view')
  detail(@Param('id') id: string, @CurrentUser() user: any) {
    return this.clients.detail(id, user);
  }

  @Patch(':id')
  @RequireSalesCrmAction('clients.manage')
  update(@Param('id') id: string, @Body() dto: UpdateClientDto, @CurrentUser() user: any) {
    return this.clients.update(id, dto, user);
  }

  @Get(':id/contacts')
  @RequireSalesCrmAction('clients.view')
  contacts(@Param('id') id: string) {
    return this.clients.contacts(id);
  }

  @Get(':id/requirements')
  @RequireSalesCrmAction('clients.view')
  requirements(@Param('id') id: string, @Query() query: ClientRequirementsQueryDto, @CurrentUser() user: any) {
    return this.clients.listRequirements(id, query, user);
  }

  // Children: the child action plus `clients.view`; any client viewer holding it may add (source behaviour).
  // Activities and follow-ups accept an optional X-Idempotency-Key so a retried request is one record.
  @Post(':id/activities')
  @RequireSalesCrmAction('leads.activity.create', 'clients.view')
  addActivity(@Param('id') id: string, @Body() dto: CreateClientActivityDto, @CurrentUser() user: any, @Headers('x-idempotency-key') idempotencyKey?: string) {
    return this.children.addActivity(id, dto, user, idempotencyKey);
  }

  @Post(':id/notes')
  @RequireSalesCrmAction('leads.activity.create', 'clients.view')
  addNote(@Param('id') id: string, @Body() dto: CreateClientNoteDto, @CurrentUser() user: any) {
    return this.children.addNote(id, dto, user);
  }

  @Post(':id/followups')
  @RequireSalesCrmAction('followups.manage', 'clients.view')
  addFollowup(@Param('id') id: string, @Body() dto: CreateClientFollowupDto, @CurrentUser() user: any, @Headers('x-idempotency-key') idempotencyKey?: string) {
    return this.children.addFollowup(id, dto, user, idempotencyKey);
  }

  @Post(':id/followups/:followupId/complete')
  @RequireSalesCrmAction('followups.manage', 'clients.view')
  completeFollowup(@Param('id') id: string, @Param('followupId') followupId: string, @Body() dto: CompleteClientFollowupDto, @CurrentUser() user: any) {
    return this.children.completeFollowup(id, followupId, dto, user);
  }
}
