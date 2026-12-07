import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../../../prisma/prisma.service';
import { VIEW_SCOPE_HEADER, activeViewDepartment, isAdminRole } from '../../../../common/services/view-scope';
import { USER_ROW_WITH_ROLE_AND_DEPARTMENT } from '../../../../common/prisma/user-row-select';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private configService: ConfigService,
    private prisma: PrismaService,
  ) {
    // SECURITY: No fallback default — throws if JWT_SECRET absent.
    // main.ts guards this at startup; the explicit undefined here surfaces
    // any test/import bypass rather than silently accepting unknown tokens.
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('JWT_SECRET'),
      passReqToCallback: true,
    });
  }

  async validate(req: any, payload: { sub: string; email: string; iat?: number }) {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      // Runs on every authenticated request: never the base64 photo or the hash.
      select: USER_ROW_WITH_ROLE_AND_DEPARTMENT,
    });
    if (!user || !user.isActive || (user as any).isSystemAccount) throw new UnauthorizedException();
    // Phase 4: a resigning employee's access ends at the start of the day after
    // their last working day, even if the separation job has not run yet.
    const accessEndsAt = (user as any).accessEndsAt as Date | null;
    if (accessEndsAt && accessEndsAt.getTime() <= Date.now()) throw new UnauthorizedException();
    // Archive, rehire, permanent delete and admin password reset revoke every
    // token issued before them (compared in whole seconds, as iat is).
    const revokedAt = (user as any).sessionsRevokedAt as Date | null;
    if (revokedAt && (typeof payload.iat !== 'number' || payload.iat < Math.floor(revokedAt.getTime() / 1000))) {
      throw new UnauthorizedException();
    }
    // The select already leaves the hash out; dropping it here keeps that true
    // if the select ever changes.
    const { password: _password, ...result } = user as typeof user & { password?: string };
    // Admins only: the default department they narrowed their view to.
    let viewDepartmentId: string | null = null;
    // Company-wide pages (Analytics, Inventory, Payroll) send VIEW_SCOPE_HEADER
    // and are never narrowed.
    const companyWide = String(req?.headers?.[VIEW_SCOPE_HEADER] ?? '').toLowerCase() === 'company';
    if (isAdminRole(user) && !companyWide) {
      const prefs = await this.prisma.appSetting.findUnique({ where: { key: `user-prefs-${user.id}` }, select: { value: true } });
      viewDepartmentId = activeViewDepartment(prefs?.value);
    }
    return { ...result, viewDepartmentId };
  }
}
