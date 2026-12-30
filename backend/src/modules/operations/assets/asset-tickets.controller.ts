import { Body, Controller, Delete, Get, Param, Post, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { AssetTicketsService } from './asset-tickets.service';
import { AssetRequestPhotosService } from './asset-request-photos.service';
import { ASSET_PHOTO_MAX_BYTES } from './asset-request-photo-rules';
import { ManagerDecisionDto } from './dto/asset-manager-decision.dto';

/** A Content-Disposition with a safe name: ASCII fallback in quotes, the real name RFC 5987-encoded. */
export function photoDisposition(fileName: string) {
  const ascii = String(fileName ?? '').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_').slice(0, 120) || 'photo';
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(String(fileName ?? 'photo'))}`;
}

/**
 * Asset tickets. Anyone signed in may raise one for themselves and read the asset part
 * of a ticket they can already see; only HR (the asset ticket handlers) and admins decide.
 */
@ApiTags('Asset Tickets')
@ApiBearerAuth()
@Controller('asset-tickets')
@UseGuards(JwtAuthGuard)
export class AssetTicketsController {
  constructor(private readonly assetTickets: AssetTicketsService, private readonly photos: AssetRequestPhotosService) {}

  @Get('options') options(@CurrentUser() user: any) { return this.assetTickets.options(user); }
  /** Give to a colleague: active colleagues to choose from (id, name, department; no emails). */
  @Get('colleagues') colleagues(@CurrentUser() user: any) { return this.assetTickets.colleagues(user); }
  /** The employee who raised it, while HR has not decided (others 403, decided 409). */
  @Post(':id/cancel') cancel(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.assetTickets.cancel(user, id, body); }
  /** The employee who raised it: pick another asset, once, until HR sends the forms. */
  @Post(':id/change-asset') changeAsset(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.assetTickets.changeAsset(user, id, body); }
  /** HR (the same people who decide): Mark ready, then Handed over. */
  @Post(':id/ready') ready(@CurrentUser() user: any, @Param('id') id: string) { return this.assetTickets.ready(user, id); }
  @Post(':id/handed-over') handedOver(@CurrentUser() user: any, @Param('id') id: string) { return this.assetTickets.handedOver(user, id); }
  /** The employee who raised it (office supplies): I have received it, or Not received after HR's Handed over. */
  @Post(':id/not-received') notReceived(@CurrentUser() user: any, @Param('id') id: string) { return this.assetTickets.notReceived(user, id); }
  @Post(':id/collected') collected(@CurrentUser() user: any, @Param('id') id: string) { return this.assetTickets.collected(user, id); }
  @Post() create(@CurrentUser() user: any, @Body() body: any) { return this.assetTickets.create(user, body); }
  @Get('by-ticket/:ticketId') forTicket(@CurrentUser() user: any, @Param('ticketId') ticketId: string) { return this.assetTickets.forTicket(user, ticketId); }
  @Get('by-ticket/:ticketId/history') history(@CurrentUser() user: any, @Param('ticketId') ticketId: string) { return this.assetTickets.history(user, ticketId); }
  /**
   * Manager step (New item, Replacement, Give to a colleague). The service checks the caller is
   * the manager stored on the request (403 otherwise) and that it still waits for them (409).
   */
  @Post(':id/manager-decision') managerDecision(@CurrentUser() user: any, @Param('id') id: string, @Body() body: ManagerDecisionDto) { return this.assetTickets.managerDecision(user, id, body); }
  /** "Waiting for you": requests waiting for my decision as the manager (managerId = me). */
  @Get('manager-pending') managerPending(@CurrentUser() user: any) { return this.assetTickets.managerPending(user); }
  @Post(':id/decide') decide(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.assetTickets.decide(user, id, body); }
  @Get('users/:userId') forUser(@CurrentUser() user: any, @Param('userId') userId: string) { return this.assetTickets.forUser(user, userId); }
  @Get(':id/free-assets') freeAssets(@CurrentUser() user: any, @Param('id') id: string) { return this.assetTickets.freeAssets(user, id); }
  @Post(':id/extra-decision') decideExtra(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.assetTickets.decideExtra(user, id, body); }
  /** HR: ends an approved request that cannot go on, or what is left of it, and releases its unfinished forms. */
  @Post(':id/hr-cancel') hrCancel(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.assetTickets.hrCancel(user, id, body); }
  @Post(':id/close-left') closeLeft(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.assetTickets.closeLeft(user, id, body); }
  /**
   * Photos on the request (images only, 5 MB each, 5 per request). The service checks who:
   * the requester and HR add while open; they and admins list and download; the uploader
   * removes while the request is open. :id is the asset request's id.
   */
  @Post(':id/attachments')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: ASSET_PHOTO_MAX_BYTES, files: 1 } }))
  addPhoto(@CurrentUser() user: any, @Param('id') id: string, @UploadedFile() file: any) { return this.photos.add(user, id, file); }
  /** Office supplies already received: a note on what is damaged, with a photo or without (the requester only). */
  @Post(':id/damage')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: ASSET_PHOTO_MAX_BYTES, files: 1 } }))
  reportDamage(@CurrentUser() user: any, @Param('id') id: string, @UploadedFile() file: any, @Body('note') note: string) { return this.photos.reportDamage(user, id, file, note); }
  @Get(':id/attachments') listPhotos(@CurrentUser() user: any, @Param('id') id: string) { return this.photos.list(user, id); }
  @Get(':id/attachments/:attachmentId')
  async downloadPhoto(@CurrentUser() user: any, @Param('id') id: string, @Param('attachmentId') attachmentId: string, @Res() res: Response) {
    const out = await this.photos.read(user, id, attachmentId);
    res.setHeader('Content-Type', out.mimeType);
    res.setHeader('Content-Disposition', photoDisposition(out.fileName));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(out.content);
  }
  @Delete(':id/attachments/:attachmentId') removePhoto(@CurrentUser() user: any, @Param('id') id: string, @Param('attachmentId') attachmentId: string) { return this.photos.remove(user, id, attachmentId); }
  @Post('from-form/:formId/extra') requestExtra(@CurrentUser() user: any, @Param('formId') formId: string, @Body() body: any) { return this.assetTickets.requestExtra(user, formId, body); }
}
