import { Body, Controller, Get, Header, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { RegisterEditService } from './register-edit.service';

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const clean = (id: string) => (ID.test(id) ? id : '');

/**
 *   GET  /api/hr-analytics/register-edit/:userId?month=yyyy-MM   the person's days and the numbers each is counted in
 *   POST /api/hr-analytics/register-edit/:userId                 { dates, to, in?, out?, reason }
 *   POST /api/hr-analytics/register-edit/:userId/undo            { dates }
 *
 * Seeing: the HR Management Attendance scope. Changing: HR, Admin, Super Admin.
 */
@ApiTags('HR Management')
@Controller('hr-analytics/register-edit')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class RegisterEditController {
  constructor(private readonly edits: RegisterEditService) {}

  @Get(':userId')
  @Header('Cache-Control', 'no-store')
  month(@CurrentUser() user: any, @Param('userId') userId: string, @Query('month') month: string) {
    return this.edits.month(user, clean(userId), month);
  }

  @Post(':userId')
  change(@CurrentUser() user: any, @Param('userId') userId: string, @Body() body: any) {
    return this.edits.change(user, clean(userId), body ?? {});
  }

  @Post(':userId/undo')
  undo(@CurrentUser() user: any, @Param('userId') userId: string, @Body() body: any) {
    return this.edits.undo(user, clean(userId), body ?? {});
  }
}
