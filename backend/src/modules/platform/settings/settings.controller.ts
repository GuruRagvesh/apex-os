import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../../shared/guards/roles.guard';
import { Roles } from '../../../shared/decorators/roles.decorator';
import { SettingsService } from './settings.service';
import { ROLES } from '../../../shared/constants/roles';
import { EmailService } from '../email/email.service';
import { PolicyCenterService } from './policy-center.service';



@ApiTags('Settings')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('settings')
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly emailService: EmailService,
    private readonly policyCenter: PolicyCenterService,
  ) {}

  /** Employee-safe published policy text and the signed-in user's acknowledgements. */
  @Get('policy-center')
  getPolicyCenter(@Request() req: any) {
    return this.policyCenter.getForUser(req.user.id);
  }

  @Get('policy-center/administration')
  getPolicyAdministration(@Request() req: any) {
    return this.policyCenter.getAdministration(req.user);
  }

  @Post('policy-center/administration/:policyKey/draft')
  savePolicyDraft(@Request() req: any, @Param('policyKey') policyKey: string, @Body() body: any) {
    return this.policyCenter.saveDraft(req.user, policyKey, body);
  }

  @Post('policy-center/administration/:policyKey/publish')
  publishPolicyDraft(@Request() req: any, @Param('policyKey') policyKey: string, @Body() body: any) {
    return this.policyCenter.publishDraft(req.user, policyKey, body);
  }

  @Post('policy-center/administration/:policyKey/archive')
  archiveCompanyPolicy(@Request() req: any, @Param('policyKey') policyKey: string) {
    return this.policyCenter.archiveCompanyPolicy(req.user, policyKey);
  }

  @Delete('policy-center/administration/:policyKey/draft')
  discardCompanyDraft(@Request() req: any, @Param('policyKey') policyKey: string) {
    return this.policyCenter.discardCompanyDraft(req.user, policyKey);
  }

  @Get('policy-center/leave-authority')
  getLeaveAuthorityAdministration(@Request() req: any) {
    return this.policyCenter.getLeaveAuthorityAdministration(req.user);
  }

  @Post('policy-center/leave-authority/:id/draft')
  createLeaveAuthorityDraft(@Request() req: any, @Param('id') id: string, @Body() body: any) {
    return this.policyCenter.createLeaveAuthorityDraft(req.user, id, body);
  }

  @Patch('policy-center/leave-authority/:id/draft')
  updateLeaveAuthorityDraft(@Request() req: any, @Param('id') id: string, @Body() body: any) {
    return this.policyCenter.updateLeaveAuthorityDraft(req.user, id, body);
  }

  @Post('policy-center/leave-authority/:id/approve')
  approveLeaveAuthorityDraft(@Request() req: any, @Param('id') id: string) {
    return this.policyCenter.approveLeaveAuthorityDraft(req.user, id);
  }

  @Post('policy-center/leave-authority/:id/activate')
  activateLeaveAuthorityDraft(@Request() req: any, @Param('id') id: string) {
    return this.policyCenter.activateLeaveAuthorityDraft(req.user, id);
  }

  /** Acknowledgement never activates operational rules or changes company settings. */
  @Post('policy-center/:policyKey/acknowledgements')
  acknowledgePolicy(@Request() req: any, @Body() body: any, @Param('policyKey') policyKey: string) {
    return this.policyCenter.acknowledge(req.user.id, policyKey, body?.version);
  }

  /**
   * Super Admin operational overview. Critical configuration is intentionally
   * read-only here: each policy family needs its own effective-dated workflow.
   */
  @Get('system-overview')
  @UseGuards(RolesGuard)
  @Roles(ROLES.SUPER_ADMIN)
  async getSystemOverview() {
    const [rawAttendance, rawWorkday, serviceLevels, reviewServiceLevels, leave, leaveQuotas, company] = await Promise.all([
      this.settings.get('attendance_v2'),
      this.settings.getWorkdayPolicy(),
      this.settings.getSlaHours(),
      this.settings.getReviewSlaHours(),
      this.settings.getActiveLeavePolicies(),
      this.settings.getLeaveQuotas(),
      this.settings.get('company'),
    ]);
    const attendance = Object.fromEntries([
      'punchEvidenceEnabled', 'leaveAuthorityEnabled', 'leaveApprovalEnabled',
      'regularizationEnabled', 'shadowEnabled', 'automaticEvaluationEnabled', 'officialWriteEnabled',
    ].map((key) => [key, rawAttendance?.[key] === true]));
    const workday = {
      timezone: rawWorkday?.timezone ?? null,
      minimumWorkdayMinutes: rawWorkday?.minimumWorkdayMinutes ?? null,
      employeeTiming: rawWorkday?.employeeTiming ?? null,
      tlTiming: rawWorkday?.tlTiming ?? null,
      managerTiming: rawWorkday?.managerTiming ?? null,
      autoClose: rawWorkday?.autoClose === true,
      autoCloseTime: rawWorkday?.autoCloseTime ?? null,
    };
    return { attendance, workday, serviceLevels, reviewServiceLevels, leave, leaveQuotas, workingDays: company?.workingDays ?? null };
  }

  @Get('company')
  getCompany() {
    return this.settings.getCompanyWithTheme();
  }

  @Patch('company')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN)
  async updateCompany(@Body() body: any, @Request() req: any) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException('Company settings must be an object');
    }
    const { defaultTheme, defaultAccent, ...rest } = body;
    const allowedFields = [
      'companyName', 'logoUrl', 'contactEmail', 'website', 'country', 'timezone',
      'currency', 'registeredOffice', 'headOffice', 'workingDays',
    ];
    if (Object.keys(rest).some((field) => !allowedFields.includes(field))) {
      throw new BadRequestException('Unknown company setting');
    }
    for (const [field, value] of Object.entries(rest)) {
      const limit = ['registeredOffice', 'headOffice'].includes(field) ? 500 : 200;
      if (typeof value !== 'string' || value.length > limit) {
        throw new BadRequestException(`${field} must be text of at most ${limit} characters`);
      }
    }
    const requiredFields = ['companyName', 'logoUrl', 'contactEmail', 'website', 'country', 'timezone', 'currency', 'registeredOffice', 'headOffice'];
    for (const field of requiredFields) {
      if (rest[field] !== undefined && !rest[field].trim()) {
        throw new BadRequestException(`${field} is required`);
      }
    }
    if (rest.contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rest.contactEmail)) {
      throw new BadRequestException('Invalid contact email');
    }
    if (rest.website) {
      try {
        const website = new URL(rest.website);
        if (website.protocol !== 'https:') throw new Error();
      } catch {
        throw new BadRequestException('Website must be a valid HTTPS URL');
      }
    }
    if (rest.logoUrl && !rest.logoUrl.startsWith('/')) {
      try {
        const logoUrl = new URL(rest.logoUrl);
        if (logoUrl.protocol !== 'https:') throw new Error();
      } catch {
        throw new BadRequestException('Logo must use a local path or valid HTTPS URL');
      }
    }
    if (rest.timezone) {
      try { new Intl.DateTimeFormat('en-US', { timeZone: rest.timezone }); }
      catch { throw new BadRequestException('Invalid company timezone'); }
    }
    if (defaultTheme !== undefined || defaultAccent !== undefined) {
      await this.settings.upsertThemeDefaults(defaultTheme, defaultAccent, req.user?.sub);
    }
    // A theme-only save must never replace company information with {}.
    if (Object.keys(rest).length > 0) {
      const current = await this.settings.get('company');
      const normalized = Object.fromEntries(Object.entries(rest).map(([field, value]) => [field, (value as string).trim()]));
      await this.settings.set('company', { ...current, ...normalized }, req.user?.sub);
    }
    return this.settings.getCompanyWithTheme();
  }

  @Get('leave-policy')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN)
  getLeavePolicy() {
    return this.settings.get('leave_policy');
  }

  @Get('leave-policy/versions')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN)
  getLeavePolicyVersions() {
    return this.settings.getActiveLeavePolicies();
  }

  @Patch('leave-policy')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN)
  updateLeavePolicy() {
    throw new BadRequestException('Direct leave-policy updates are disabled until effective dates, impact preview and historical safeguards are available.');
  }

  @Get('sla')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN)
  async getSla() {
    const [executionSla, reviewSla] = await Promise.all([
      this.settings.getSlaHours(),
      this.settings.getReviewSlaHours(),
    ]);
    return { ...executionSla, reviewSla };
  }

  @Patch('sla')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN)
  updateSla() {
    throw new BadRequestException('Direct SLA updates are disabled until effective dates, impact preview and historical safeguards are available.');
  }

  @Get('workday-policy')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN)
  getWorkdayPolicy() {
    return this.settings.getWorkdayPolicy();
  }

  @Patch('workday-policy')
  @UseGuards(RolesGuard)
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN)
  updateWorkdayPolicy() {
    throw new BadRequestException('Direct workday-policy updates are disabled until effective dates, impact preview and historical safeguards are available.');
  }

  @Get('smtp')
  @UseGuards(RolesGuard)
  @Roles(ROLES.SUPER_ADMIN)
  async getSmtp() {
    return { host: '', port: '587', email: '', password: '' };
  }

  @Patch('smtp')
  @UseGuards(RolesGuard)
  @Roles(ROLES.SUPER_ADMIN)
  async updateSmtp() {
    throw new BadRequestException('SMTP configuration is deprecated. Only Resend is supported.');
  }

  @Post('email/test')
  @UseGuards(RolesGuard)
  @Roles(ROLES.SUPER_ADMIN)
  async testEmail(@Body() body: any) {
    return this.emailService.sendTestEmail(body?.to);
  }
}
