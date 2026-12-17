import { Body, Controller, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { AssetsService } from './assets.service';
import { AssetRecordsService } from './asset-records.service';
import { AssetChecksService } from './asset-checks.service';

/**
 * Recording new stock: HR registers assets as they arrive, as well as admins.
 * The rest of Inventory (/assets) stays admin-only. isHR is a flag, not a role,
 * so a @Roles guard cannot express "HR or admin"; the service checks it.
 */
@ApiTags('Asset Management')
@ApiBearerAuth()
@Controller('asset-registry')
@UseGuards(JwtAuthGuard)
export class AssetRegistryController {
  constructor(private readonly assets: AssetsService, private readonly records: AssetRecordsService, private readonly checks: AssetChecksService) {}

  /** The registry (assets and types), as the Inventory → Registry tab shows it. */
  @Get() async registry(@CurrentUser() user: any) {
    const actor = await this.assets.assertCanRegister(user);
    return this.assets.overview('registry', actor);
  }

  /** The "To check" list from imported sheets (HR, admins, super admin). */
  @Get('checks') async checkList(@CurrentUser() user: any) {
    await this.assets.assertCanRegister(user, 'see the To check list');
    return this.checks.list();
  }

  /** Close an item (DONE / NOT_NEEDED) or reopen it (OPEN). */
  @Post('checks/:id/status') async checkStatus(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) {
    const actor = await this.assets.assertCanRegister(user, 'close To check items');
    return this.checks.setStatus(id, body?.status, actor);
  }

  /** The Asset ID the next asset of a type would get (L-58 …). */
  @Get('next-code') async nextCode(@CurrentUser() user: any, @Query('typeId') typeId?: string) {
    await this.assets.assertCanRegister(user);
    return this.assets.nextCode(typeId);
  }

  /** Register an asset; an empty Asset ID gets the next one for its type. */
  @Post() async register(@CurrentUser() user: any, @Body() body: any) {
    const actor = await this.assets.assertCanRegister(user);
    return this.assets.createAsset(actor, body);
  }

  /**
   * Add 1–50 identical items at once, each with its own automatic Asset ID:
   * register's body plus count and an optional serialNumbers list. All or
   * nothing. Same check as register (HR or admin). Returns the ids and codes.
   */
  @Post('bulk') async registerMany(@CurrentUser() user: any, @Body() body: any) {
    const actor = await this.assets.assertCanRegister(user);
    return this.assets.createAssets(actor, body);
  }

  /** Correct an asset's details from its row in the Registry. */
  @Patch(':id') async update(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) {
    const actor = await this.assets.assertCanRegister(user, 'edit assets');
    return this.assets.updateAsset(actor, id, body);
  }

  /** Mark an item missing: { missingSince: yyyy-MM-dd, lastSeenNote? }. Same check as Edit (HR or admins). */
  @Post(':id/missing') async markMissing(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) {
    const actor = await this.assets.assertCanRegister(user, 'mark assets missing');
    return this.assets.markMissing(actor, id, body);
  }

  /** Found again: { note? }. Clears the missing date and last-seen note; the story keeps who, when and the note. */
  @Post(':id/found') async markFound(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) {
    const actor = await this.assets.assertCanRegister(user, 'mark assets found');
    return this.assets.markFound(actor, id, body);
  }

  /** Retire with a reason: { status: SCRAPPED | SOLD | LOST | RETURNED_TO_VENDOR, reason }. 409 while someone holds it. */
  @Post(':id/retire') async retire(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) {
    const actor = await this.assets.assertCanRegister(user, 'retire assets');
    return this.assets.retireAsset(actor, id, body);
  }

  /** Who can be named as "Issued by" on asset forms (and who could be added). HR and admins can see it. */
  @Get('issuers') async issuers(@CurrentUser() user: any) {
    await this.assets.assertCanRegister(user, 'see who issues assets');
    return this.assets.issuerSettings();
  }

  /** Change the issuers. Admins and super admin. */
  @Put('issuers') setIssuers(@CurrentUser() user: any, @Body() body: any) {
    return this.assets.setIssuers(user, body);
  }

  /** Allocations & Returns for HR: the main list, or ?section=allocation-history. */
  @Get('allocations') async allocations(@CurrentUser() user: any, @Query('section') section?: string) {
    const actor = await this.assets.assertCanRegister(user, 'view asset assignments');
    return this.assets.overview(section === 'allocation-history' ? 'allocation-history' : 'allocations', actor);
  }

  /**
   * Requests tab for HR (owner, 2026-11-26): read-only. HR opens the linked ticket to decide;
   * the older Approve / Reject (PATCH /assets/requests/:id) stays admin-only.
   */
  @Get('requests') async requests(@CurrentUser() user: any) {
    const actor = await this.assets.assertCanRegister(user, 'view asset requests');
    return this.assets.overview('requests', actor);
  }

  /** Record what really happened to an asset marked "Check with HR". */
  @Post('allocations/:id/resolve') async resolve(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) {
    const actor = await this.assets.assertCanRegister(user, 'resolve asset records');
    return this.records.resolve(actor, id, body);
  }

  /** Confirm a suggested holder (one click) or set the holder (with a reason) on an open assignment. */
  @Post('allocations/:id/holder') async setHolder(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) {
    const actor = await this.assets.assertCanRegister(user, 'confirm asset holders');
    return this.records.setHolder(actor, id, body);
  }

  /** Correct an assignment's details (dates, conditions, branch, HOD, remarks), with a reason. */
  @Patch('allocations/:id') async edit(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) {
    const actor = await this.assets.assertCanRegister(user, 'edit asset records');
    return this.records.edit(actor, id, body);
  }
}
