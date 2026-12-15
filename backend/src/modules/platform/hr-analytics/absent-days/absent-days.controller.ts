import { Body, Controller, Get, Header, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { AbsentDaysService } from './absent-days.service';

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 *   GET  /api/hr-analytics/absent-days            absent days after the last imported data, and HR's answers
 *   POST /api/hr-analytics/absent-days/decide     HR answers days: LEAVE (paid / unpaid) or ABSENT
 *   POST /api/hr-analytics/absent-days/:id/undo   takes back an ABSENT answer
 *
 * Seeing: anyone with HR Management Attendance (their own scope). Answering:
 * HR, Admin and Super Admin.
 */
@ApiTags('HR Management')
@Controller('hr-analytics/absent-days')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class AbsentDaysController {
  constructor(private readonly days: AbsentDaysService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@CurrentUser() user: any, @Query('search') search?: string, @Query('departmentId') departmentId?: string) {
    return this.days.list(user, { search: typeof search === 'string' ? search.slice(0, 100) : undefined, departmentId: typeof departmentId === 'string' && ID.test(departmentId) ? departmentId : undefined });
  }

  @Post('decide')
  decide(@CurrentUser() user: any, @Body() body: any) {
    return this.days.decide(user, body ?? {});
  }

  @Post(':id/undo')
  undo(@CurrentUser() user: any, @Param('id') id: string) {
    return this.days.undo(user, ID.test(id) ? id : '');
  }
}
