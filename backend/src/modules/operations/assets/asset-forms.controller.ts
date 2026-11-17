import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { AssetFormsService } from './asset-forms.service';

/**
 * Any signed-in user reaches these routes; the service decides per call:
 * HR, Admin and Super Admin send, list, cancel, review and check forms in; the
 * employee a form was sent to fills it in and submits it. (isHR is a flag, not
 * a role, so a @Roles guard cannot express "HR or admin".)
 */
@ApiTags('Asset Forms')
@ApiBearerAuth()
@Controller('asset-forms')
@UseGuards(JwtAuthGuard)
export class AssetFormsController {
  constructor(private readonly forms: AssetFormsService) {}

  @Get() list(@CurrentUser() user: any) { return this.forms.list(user); }
  @Get('mine') mine(@CurrentUser() user: any) { return this.forms.mine(user); }
  @Get('recipients') recipients(@CurrentUser() user: any) { return this.forms.recipients(user); }
  @Get(':id') detail(@CurrentUser() user: any, @Param('id') id: string) { return this.forms.detail(user, id); }
  @Get(':id/types') types(@CurrentUser() user: any, @Param('id') id: string) { return this.forms.types(user, id); }
  @Get(':id/issuers') issuers(@CurrentUser() user: any, @Param('id') id: string) { return this.forms.issuers(user, id); }
  @Get(':id/next-code') nextCode(@CurrentUser() user: any, @Param('id') id: string, @Query('type') type: string) { return this.forms.nextCode(user, id, type); }
  @Get(':id/assets') assets(@CurrentUser() user: any, @Param('id') id: string, @Query('type') type: string, @Query('q') q?: string) { return this.forms.searchAssets(user, id, type, q); }
  @Post() send(@CurrentUser() user: any, @Body() body: any) { return this.forms.send(user, body); }
  @Post(':id/submit') submit(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.forms.submit(user, id, body); }
  @Post(':id/review') review(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.forms.review(user, id, body); }
  @Post(':id/verify') verify(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.forms.verify(user, id, body); }
  @Post(':id/resend') resend(@CurrentUser() user: any, @Param('id') id: string) { return this.forms.resend(user, id); }
  @Post(':id/cancel') cancel(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.forms.cancel(user, id, body); }
}
