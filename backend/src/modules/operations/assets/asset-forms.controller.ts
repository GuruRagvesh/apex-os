import { Body, Controller, Get, Param, Post, Put, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { AssetFormsService } from './asset-forms.service';
import { AssetFormFilesService } from './asset-form-files.service';
import { EMPLOYEE_PHOTO_MAX_BYTES, SIGNATURE_MAX_BYTES, SIGNED_COPY_MAX_BYTES } from './asset-form-file-rules';
import { ListAssetFormsQueryDto } from './dto/asset-form-signature.dto';
import { photoDisposition } from './asset-tickets.controller';

/** Private file bytes: never cached, never sniffed into something else, always a download with a safe name. */
function sendPrivateFile(res: Response, out: { content: Buffer; fileName: string; mimeType: string }) {
  res.setHeader('Content-Type', out.mimeType);
  res.setHeader('Content-Disposition', photoDisposition(out.fileName));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.send(out.content);
}

/**
 * Any signed-in user reaches these routes; the service decides per call:
 * HR, Admin and Super Admin send, list, mark printed, cancel, review and check forms in; the
 * employee a form was sent to fills it in and submits it. (isHR is a flag, not
 * a role, so a @Roles guard cannot express "HR or admin".)
 *
 * Signatures and signed copies (AssetFormFilesService) follow the same rule:
 * the form's employee and HR/admin only, checked from the stored form. There is
 * deliberately no route that deletes a signature or a signed copy (retention:
 * kept as long as the asset record).
 */
@ApiTags('Asset Forms')
@ApiBearerAuth()
@Controller('asset-forms')
@UseGuards(JwtAuthGuard)
export class AssetFormsController {
  constructor(private readonly forms: AssetFormsService, private readonly files: AssetFormFilesService) {}

  // HR / admin: their own saved signature (one live; replacing revokes the old one). Declared before ':id'.
  @Get('signatures/me') mySignature(@CurrentUser() user: any) { return this.files.mySignature(user); }
  @Put('signatures/me')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: SIGNATURE_MAX_BYTES, files: 1 } }))
  saveMySignature(@CurrentUser() user: any, @UploadedFile() file: any) { return this.files.saveMySignature(user, file); }
  @Get('signatures/me/image')
  async mySignatureImage(@CurrentUser() user: any, @Res() res: Response) { return sendPrivateFile(res, await this.files.readMySignature(user)); }

  @Get() list(@CurrentUser() user: any, @Query() query: ListAssetFormsQueryDto) { return this.forms.list(user, query); }
  @Get('mine') mine(@CurrentUser() user: any) { return this.forms.mine(user); }
  @Get('recipients') recipients(@CurrentUser() user: any) { return this.forms.recipients(user); }
  @Get('builder') builder(@CurrentUser() user: any) { return this.forms.builder(user); }
  @Get(':id') detail(@CurrentUser() user: any, @Param('id') id: string) { return this.forms.detail(user, id); }
  @Get(':id/types') types(@CurrentUser() user: any, @Param('id') id: string) { return this.forms.types(user, id); }
  @Get(':id/issuers') issuers(@CurrentUser() user: any, @Param('id') id: string) { return this.forms.issuers(user, id); }
  @Get(':id/next-code') nextCode(@CurrentUser() user: any, @Param('id') id: string, @Query('type') type: string) { return this.forms.nextCode(user, id, type); }
  @Get(':id/assets') assets(@CurrentUser() user: any, @Param('id') id: string, @Query('type') type: string, @Query('q') q?: string) { return this.forms.searchAssets(user, id, type, q); }
  /** One person (recipientId) or several at once (recipientIds: one form each, sharing a batchId). */
  @Post() send(@CurrentUser() user: any, @Body() body: any) { return this.forms.send(user, body); }
  /** Give to a colleague: both forms at once ({ assetRequestId }), or the one still missing. */
  @Post('transfer') sendTransfer(@CurrentUser() user: any, @Body() body: any) { return this.forms.sendTransfer(user, body); }
  /** The employee's camera photo for this form; taking it again replaces it. */
  @Post(':id/photo')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: EMPLOYEE_PHOTO_MAX_BYTES, files: 1 } }))
  addPhoto(@CurrentUser() user: any, @Param('id') id: string, @UploadedFile() file: any) { return this.files.addPhoto(user, id, file); }
  /** `signature`: { method: PHOTO, photoId }, the photo taken on this form. */
  @Post(':id/submit') submit(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.forms.submit(user, id, body); }
  /** Replacement with none spare: the employee keeps every old item on this return form, so nothing is handed over or signed. */
  @Post(':id/keep') keep(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.forms.keepAll(user, id, body); }
  @Post(':id/review') review(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.forms.review(user, id, body); }
  @Post(':id/verify') verify(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.forms.verify(user, id, body); }
  @Post(':id/resend') resend(@CurrentUser() user: any, @Param('id') id: string) { return this.forms.resend(user, id); }
  /** HR printed it for a paper signature: SENT -> PRINTED (HR/admin only, checked in the service). */
  @Post(':id/printed') markPrinted(@CurrentUser() user: any, @Param('id') id: string) { return this.forms.markPrinted(user, id); }
  @Post(':id/cancel') cancel(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.forms.cancel(user, id, body); }

  /** The employee's photo, or older drawn signature, on this form (the form's employee and HR/admin). */
  @Get(':id/signatures/:signatureId/image')
  async signatureImage(@CurrentUser() user: any, @Param('id') id: string, @Param('signatureId') signatureId: string, @Res() res: Response) {
    return sendPrivateFile(res, await this.files.readFormSignature(user, id, signatureId));
  }

  /** Signed copies (PDF or image, 10 MB): the form's employee or HR/admin add, list and download. */
  @Post(':id/documents')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: SIGNED_COPY_MAX_BYTES, files: 1 } }))
  addDocument(@CurrentUser() user: any, @Param('id') id: string, @UploadedFile() file: any) { return this.files.addDocument(user, id, file); }
  @Get(':id/documents') listDocuments(@CurrentUser() user: any, @Param('id') id: string) { return this.files.listDocuments(user, id); }
  @Get(':id/documents/:documentId')
  async downloadDocument(@CurrentUser() user: any, @Param('id') id: string, @Param('documentId') documentId: string, @Res() res: Response) {
    return sendPrivateFile(res, await this.files.readDocument(user, id, documentId));
  }
}
