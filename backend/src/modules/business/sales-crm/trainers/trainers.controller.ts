import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RequireSalesCrmAccess, RequireSalesCrmAction } from '../access/sales-crm-access.guard';
import { CreateTrainerDto } from './dto/create-trainer.dto';
import { TrainerListQueryDto } from './dto/trainer-list-query.dto';
import { TrainerOptionsQueryDto } from './dto/trainer-options-query.dto';
import { TrainerRequirementsQueryDto } from './dto/trainer-requirements-query.dto';
import { UpdateTrainerDto } from './dto/update-trainer.dto';
import { TrainersService } from './trainers.service';

// Authentication and Sales CRM workspace access apply to the whole class; each route adds its typed action.
// Reads are company-wide with `trainers.view`; writes need `trainers.manage` and are scoped in the service
// (WP-08 mutation rule). The literal `options` segment is declared before `:id`.
@ApiTags('Sales CRM — Trainers')
@ApiBearerAuth()
@RequireSalesCrmAccess()
@Controller('sales-crm/trainers')
export class TrainersController {
  constructor(private readonly trainers: TrainersService) {}

  @Get()
  @RequireSalesCrmAction('trainers.view')
  list(@Query() query: TrainerListQueryDto, @CurrentUser() user: any) {
    return this.trainers.list(query, user);
  }

  @Get('options')
  @RequireSalesCrmAction('trainers.view')
  options(@Query() query: TrainerOptionsQueryDto) {
    return this.trainers.options(query);
  }

  @Post()
  @RequireSalesCrmAction('trainers.manage')
  create(@Body() dto: CreateTrainerDto, @CurrentUser() user: any) {
    return this.trainers.create(dto, user);
  }

  @Get(':id')
  @RequireSalesCrmAction('trainers.view')
  detail(@Param('id') id: string, @CurrentUser() user: any) {
    return this.trainers.detail(id, user);
  }

  @Patch(':id')
  @RequireSalesCrmAction('trainers.manage')
  update(@Param('id') id: string, @Body() dto: UpdateTrainerDto, @CurrentUser() user: any) {
    return this.trainers.update(id, dto, user);
  }

  @Get(':id/requirements')
  @RequireSalesCrmAction('trainers.view')
  requirements(@Param('id') id: string, @Query() query: TrainerRequirementsQueryDto, @CurrentUser() user: any) {
    return this.trainers.listRequirements(id, query, user);
  }
}
