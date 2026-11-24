import { Controller, Post, Get, Patch, Body, UseGuards, NotFoundException } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { LoginDto, RegisterDto } from './dto/login.dto';
import { JwtAuthGuard } from '../../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../../shared/guards/roles.guard';
import { Roles } from '../../../shared/decorators/roles.decorator';
import { CurrentUser } from '../../../shared/decorators/current-user.decorator';
import { ROLES } from '../../../shared/constants/roles';
import { SalesCrmAuthorizationService } from '../../business/sales-crm/access/sales-crm-authorization.service';
import { publicEntitlement } from '../../business/sales-crm/access/sales-crm-entitlement';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private salesCrmAuthorization: SalesCrmAuthorizationService,
  ) {}

  // Production: 5 attempts per 15 min. Development: 100 per minute (supports E2E test suites).
  @Throttle({ default: { limit: process.env.NODE_ENV === 'production' ? 5 : 100, ttl: process.env.NODE_ENV === 'production' ? 900000 : 60000 } })
  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Post('register')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN)
  register(@Body() dto: RegisterDto, @CurrentUser() actor: any) {
    return this.authService.register(dto, actor?.id);
  }

  @Patch('change-password')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  changePassword(
    @CurrentUser() user: any,
    @Body() body: { currentPassword: string; newPassword: string },
  ) {
    return this.authService.changePassword(user.id, body.currentPassword, body.newPassword);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async getProfile(@CurrentUser() user: any) {
    const profile = await this.authService.getProfile(user.id);
    // Safe Sales CRM summary from the central evaluator. The frontend reads
    // this instead of deriving CRM access from role or department itself.
    const entitlement = await this.salesCrmAuthorization.snapshot(user.id);
    // The CRM display name travels with the CRM summary only; the Apex profile (name included) is returned unchanged.
    const salesCrm = { ...publicEntitlement(entitlement), displayName: entitlement.hasWorkspaceAccess ? await this.salesCrmAuthorization.crmDisplayNameOf(user.id) : null };
    return { ...profile, salesCrm };
  }

  @Post('forgot-password')
  async forgotPassword(@Body() body: { email: string }) {
    return this.authService.sendOtp(body.email);
  }

  @Post('reset-password')
  async resetPassword(@Body() body: { email: string; otp: string; newPassword: string }) {
    return this.authService.resetPasswordWithOtp(body.email, body.otp, body.newPassword);
  }
}
