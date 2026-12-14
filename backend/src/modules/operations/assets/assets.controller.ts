import { ForbiddenException, BadRequestException, Body, Controller, Get, Param, Patch, Post, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { Roles } from '../../../shared/decorators/roles.decorator';
import { ROLES } from '../../../shared/constants/roles';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../../shared/guards/roles.guard';
import { assetExportWorkbook, isExportSection } from './asset-export';
import { AssetFormsService } from './asset-forms.service';
import { AssetWorkbookService } from './asset-workbook.service';
import { AssetsService } from './assets.service';

/** Overview sections an HR-flag user (not an admin) may open: the stock. */
const HR_SECTIONS = new Set(['registry', 'allocations', 'allocation-history', 'repairs', 'requests']);
const isAdminRole = (u: any) => ['ADMIN', 'SUPER_ADMIN'].includes(u?.role?.name ?? '');

@ApiTags('Asset Management')
@ApiBearerAuth()
@Controller('assets')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN)
export class AssetsController {
  constructor(private readonly assets: AssetsService, private readonly workbooks: AssetWorkbookService, private readonly forms: AssetFormsService) {}

  /**
   * Stock overview. Admins: every section. HR-flag users (owner's decision, 5 Dec
   * 2026, proposal question 7): the stock sections only, never rentals, Mobile &
   * SIM or the activity log. Everyone else: 403 from the HR-or-admin check.
   */
  @Get()
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.MANAGER, ROLES.TEAM_LEAD, ROLES.EMPLOYEE, ROLES.INTERN)
  async overview(@CurrentUser() user: any, @Query('section') section?: string) {
    const actor = await this.assets.assertCanRegister(user, 'see the stock');
    if (!isAdminRole(actor) && !HR_SECTIONS.has(section ?? 'registry')) throw new ForbiddenException('Only admins can open this section.');
    return this.assets.overview(section);
  }

  /** Quick actions → Export: the open tab as a formatted Excel file. */
  @Get('export.xlsx')
  async export(@CurrentUser() user: any, @Query('section') section: string, @Res() res: Response) {
    if (!isExportSection(section)) throw new BadRequestException('This tab cannot be exported.');
    let rows: any[];
    if (section === 'forms') rows = await this.forms.list(user);
    else {
      const data = await this.assets.overview(section);
      rows = { registry: data.assets, allocations: data.allocations, 'allocation-history': data.allocations, requests: data.requests, rentals: data.rentals, mobile: data.mobile, repairs: data.repairs }[section] ?? [];
      // The person's company Employee ID (OWN0012), not the internal account id the row stores.
      if (section === 'registry') {
        const codes = await this.assets.employeeCodes(rows.map((asset) => asset.allocations?.[0]?.employeeId));
        rows = rows.map((asset) => ({ ...asset, employeeCode: codes.get(asset.allocations?.[0]?.employeeId) ?? null }));
      } else if (section === 'allocations' || section === 'allocation-history') {
        const codes = await this.assets.employeeCodes(rows.map((row) => row.employeeId));
        rows = rows.map((row) => ({ ...row, employeeCode: codes.get(row.employeeId) ?? null }));
      }
    }
    const { workbook, fileName } = assetExportWorkbook(section, rows);
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(buffer);
  }
  @Get('audit') audit() { return this.assets.listAudit(); }
  @Post('types') createType(@CurrentUser() user: any, @Body() body: any) { return this.assets.createType(user, body); }
  @Post('registry') createAsset(@CurrentUser() user: any, @Body() body: any) { return this.assets.createAsset(user, body); }
  @Patch('registry/:id') updateAsset(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.assets.updateAsset(user, id, body); }
  // Issue, return and repair: HR-flag users as well as admins (question 7). Every action is in the asset audit log.
  @Post('allocations')
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.MANAGER, ROLES.TEAM_LEAD, ROLES.EMPLOYEE, ROLES.INTERN)
  async allocate(@CurrentUser() user: any, @Body() body: any) { return this.assets.createAllocation(await this.assets.assertCanRegister(user, 'issue assets'), body); }
  @Post('allocations/:id/return')
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.MANAGER, ROLES.TEAM_LEAD, ROLES.EMPLOYEE, ROLES.INTERN)
  async returnAsset(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.assets.returnAllocation(await this.assets.assertCanRegister(user, 'record returns'), id, body); }
  @Post('repairs')
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.MANAGER, ROLES.TEAM_LEAD, ROLES.EMPLOYEE, ROLES.INTERN)
  async createRepair(@CurrentUser() user: any, @Body() body: any) { return this.assets.createRepair(await this.assets.assertCanRegister(user, 'record repairs'), body); }
  @Get('requests/mine')
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.MANAGER, ROLES.TEAM_LEAD, ROLES.EMPLOYEE, ROLES.INTERN)
  myRequests(@CurrentUser() user: any) { return this.assets.listMyRequests(user); }
  @Get('users/:userId/allocations')
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.MANAGER, ROLES.TEAM_LEAD, ROLES.EMPLOYEE, ROLES.INTERN)
  userAllocations(@CurrentUser() user: any, @Param('userId') userId: string) { return this.assets.listUserAllocations(user, userId); }
  @Get('users/:userId/asset-history')
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.MANAGER, ROLES.TEAM_LEAD, ROLES.EMPLOYEE, ROLES.INTERN)
  userAssetHistory(@CurrentUser() user: any, @Param('userId') userId: string) { return this.assets.listUserAssetHistory(user, userId); }
  @Post('requests')
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.MANAGER, ROLES.TEAM_LEAD, ROLES.EMPLOYEE, ROLES.INTERN)
  createRequest(@CurrentUser() user: any, @Body() body: any) { return this.assets.createRequest(user, body); }
  @Patch('requests/:id') updateRequest(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.assets.updateRequest(user, id, body); }
  @Patch('rentals/:id') updateRental(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.assets.updateRental(user, id, body); }
  @Patch('repairs/:id')
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.MANAGER, ROLES.TEAM_LEAD, ROLES.EMPLOYEE, ROLES.INTERN)
  async updateRepair(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.assets.updateRepair(await this.assets.assertCanRegister(user, 'record repairs'), id, body); }
  @Patch('mobile/:id') updateMobile(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.assets.updateMobile(user, id, body); }
  @Post('mobile/:id/recharges') createRecharge(@CurrentUser() user: any, @Param('id') id: string, @Body() body: any) { return this.assets.createRecharge(user, id, body); }

  @Get('import/template.xlsx')
  async template(@Res() res: Response) {
    const buffer = Buffer.from(await this.workbooks.template().xlsx.writeBuffer());
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="apex-asset-import-template.xlsx"');
    res.send(buffer);
  }

  @Get('import/template.csv')
  csvTemplate(@Res() res: Response) {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="apex-asset-import-template.csv"');
    res.send(this.workbooks.csvTemplate());
  }

  @Get('import/template.json')
  jsonTemplate(@Res() res: Response) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="apex-asset-import-template.json"');
    res.send(this.workbooks.jsonTemplate());
  }

  /** The three AI prompts (copied in the import pop-up, never shown). No employee data. */
  @Get('import/prompts')
  importPrompts() { return this.workbooks.prompts(); }

  @Post('import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 }, fileFilter: (_req, file, cb) => /\.(xlsx|csv|json)$/i.test(file.originalname) ? cb(null, true) : cb(new BadRequestException('Upload an Excel (.xlsx), CSV (.csv) or JSON (.json) file.'), false) }))
  importWorkbook(@CurrentUser() user: any, @UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('No workbook was uploaded.');
    return this.workbooks.import(file, user);
  }

  @Post('import/analyze')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 }, fileFilter: (_req, file, cb) => /\.(xlsx|csv|json)$/i.test(file.originalname) ? cb(null, true) : cb(new BadRequestException('Upload an Excel (.xlsx), CSV (.csv) or JSON (.json) file.'), false) }))
  analyzeWorkbook(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('No workbook was uploaded.');
    return this.workbooks.analyze(file);
  }
}
