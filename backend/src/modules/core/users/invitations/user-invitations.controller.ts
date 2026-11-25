import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../../../shared/guards/roles.guard';
import { Roles } from '../../../../shared/decorators/roles.decorator';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { ROLES } from '../../../../shared/constants/roles';
import { UserInvitationsService } from './user-invitations.service';
import { UserOnboardingService } from './user-onboarding.service';

const PROD = process.env.NODE_ENV === 'production';

/**
 * Public endpoints for the person holding a setup link. No session needed;
 * every failure returns the same generic message, and both routes are rate
 * limited so tokens cannot be guessed.
 */
@ApiTags('Auth')
@Controller('auth/invitations')
export class UserInvitationsPublicController {
  constructor(private readonly invitations: UserInvitationsService) {}

  @Throttle({ default: { limit: PROD ? 20 : 200, ttl: PROD ? 900000 : 60000 } })
  @Post('validate')
  @HttpCode(200)
  validate(@Body() body: { token?: string }) {
    return this.invitations.validate(body?.token);
  }

  @Throttle({ default: { limit: PROD ? 10 : 100, ttl: PROD ? 900000 : 60000 } })
  @Post('accept')
  @HttpCode(200)
  accept(@Body() body: { token?: string; password?: string; confirmPassword?: string }) {
    return this.invitations.accept(body?.token, body?.password, body?.confirmPassword);
  }
}

/** Administrator view and controls for a person's setup link. */
@ApiTags('Users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(ROLES.ADMIN, ROLES.SUPER_ADMIN)
@Controller('users/:id/invitation')
export class UserInvitationsAdminController {
  constructor(
    private readonly invitations: UserInvitationsService,
    private readonly onboarding: UserOnboardingService,
  ) {}

  @Get()
  status(@Param('id') id: string) {
    return this.invitations.status(id);
  }

  @Throttle({ default: { limit: PROD ? 5 : 100, ttl: PROD ? 900000 : 60000 } })
  @Post('resend')
  @HttpCode(200)
  resend(@Param('id') id: string, @CurrentUser() actor: any) {
    return this.onboarding.resend(id, actor.id);
  }

  @Post('revoke')
  @HttpCode(200)
  revoke(@Param('id') id: string, @CurrentUser() actor: any) {
    return this.invitations.revoke(id, actor.id, 'REVOKED_BY_ADMIN');
  }
}
