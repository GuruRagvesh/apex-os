import { Body, Controller, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { CelebrationsService } from './celebrations.service';
import { SendWishDto } from './send-wish.dto';

@ApiTags('Celebrations')
@Controller('celebrations')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class CelebrationsController {
  constructor(private readonly celebrations: CelebrationsService) {}

  @Get('birthdays/today')
  today(@Request() req: any) {
    return this.celebrations.today(req.user.id ?? req.user.sub);
  }

  @Get('birthdays/month')
  month(@Query('month') month: string) {
    return this.celebrations.month(month);
  }

  @Post('birthdays/acknowledge')
  acknowledge(@Request() req: any, @Body() body: { celebrantIds?: string[] }) {
    return this.celebrations.acknowledge(req.user.id ?? req.user.sub, body?.celebrantIds ?? []);
  }

  @Post('birthdays/:celebrantId/wish')
  sendWish(@Request() req: any, @Param('celebrantId') celebrantId: string, @Body() body: SendWishDto) {
    return this.celebrations.sendWish(req.user.id ?? req.user.sub, celebrantId, 'BIRTHDAY', body ?? {});
  }

  @Get('anniversaries/month')
  anniversaryMonth(@Query('month') month: string) {
    return this.celebrations.anniversaryMonth(month);
  }

  @Post('anniversaries/acknowledge')
  acknowledgeAnniversaries(@Request() req: any, @Body() body: { celebrantIds?: string[] }) {
    return this.celebrations.acknowledge(req.user.id ?? req.user.sub, body?.celebrantIds ?? [], 'WORK_ANNIVERSARY');
  }

  @Post('anniversaries/:celebrantId/wish')
  sendAnniversaryWish(@Request() req: any, @Param('celebrantId') celebrantId: string, @Body() body: SendWishDto) {
    return this.celebrations.sendWish(req.user.id ?? req.user.sub, celebrantId, 'WORK_ANNIVERSARY', body ?? {});
  }

  /** Personal cards colleagues wrote to me today (only I can read them). */
  @Get('cards/mine')
  myCards(@Request() req: any) {
    return this.celebrations.myCards(req.user.id ?? req.user.sub);
  }

  @Post('cards/seen')
  markCardsSeen(@Request() req: any, @Body() body: { cardIds?: string[] }) {
    return this.celebrations.markCardsSeen(req.user.id ?? req.user.sub, body?.cardIds ?? []);
  }
}
