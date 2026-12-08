import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { AssetTicketsService } from './asset-tickets.service';

/**
 * Asset tickets. Anyone signed in may raise one for themselves and read the asset part
 * of a ticket they can already see; only HR (the asset ticket handlers) and admins decide.
 */
@ApiTags('Asset Tickets')
@ApiBearerAuth()
@Controller('asset-tickets')
@UseGuards(JwtAuthGuard)
export class AssetTicketsController {
  constructor(private readonly assetTickets: AssetTicketsService) {}

  @Get('options') options(@CurrentUser() user: any) { return this.assetTickets.options(user); }
  /** Give to a colleague: active colleagues to choose from (id, name, department; no emails). */
  @Get('colleagues') colleagues(@CurrentUser() user: any) { return this.assetTickets.colleagues(user); }
  /** The employee who raised it, while HR has not decided (others 403, decided 409). */
  @Post(':id/cancel') cancel(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.assetTickets.cancel(user, id, body); }
  /** HR (the same people who decide): Mark ready, then Handed over. */
  @Post(':id/ready') ready(@CurrentUser() user: any, @Param('id') id: string) { return this.assetTickets.ready(user, id); }
  @Post(':id/handed-over') handedOver(@CurrentUser() user: any, @Param('id') id: string) { return this.assetTickets.handedOver(user, id); }
  @Post() create(@CurrentUser() user: any, @Body() body: any) { return this.assetTickets.create(user, body); }
  @Get('by-ticket/:ticketId') forTicket(@CurrentUser() user: any, @Param('ticketId') ticketId: string) { return this.assetTickets.forTicket(user, ticketId); }
  @Post(':id/decide') decide(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.assetTickets.decide(user, id, body); }
  @Get('users/:userId') forUser(@CurrentUser() user: any, @Param('userId') userId: string) { return this.assetTickets.forUser(user, userId); }
  @Get(':id/free-assets') freeAssets(@CurrentUser() user: any, @Param('id') id: string) { return this.assetTickets.freeAssets(user, id); }
  @Post(':id/extra-decision') decideExtra(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.assetTickets.decideExtra(user, id, body); }
  @Post('from-form/:formId/extra') requestExtra(@CurrentUser() user: any, @Param('formId') formId: string, @Body() body: any) { return this.assetTickets.requestExtra(user, formId, body); }
}
