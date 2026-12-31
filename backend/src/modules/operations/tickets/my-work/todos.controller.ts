import { Body, Controller, Get, Header, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { CreateTodoDto, UpdateTodoDto } from './todos.dto';
import { TodosService } from './todos.service';

/** Personal to-dos: every signed-in person, their own only. The service checks the owner. */
@ApiTags('My work')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('todos')
export class TodosController {
  constructor(private readonly todos: TodosService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  mine(@CurrentUser() user: any) { return this.todos.mine(user); }

  @Post()
  create(@Body() body: CreateTodoDto, @CurrentUser() user: any) { return this.todos.create(body, user); }

  @Patch(':id')
  update(@Param('id') id: string, @Body() body: UpdateTodoDto, @CurrentUser() user: any) { return this.todos.update(id, body, user); }

  @Post(':id/to-ticket')
  toTicket(@Param('id') id: string, @CurrentUser() user: any) { return this.todos.toTicket(id, user); }
}
