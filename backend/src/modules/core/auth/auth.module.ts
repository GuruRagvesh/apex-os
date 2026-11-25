import { Module } from '@nestjs/common';
import { JwtModule, JwtSignOptions } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './strategies/jwt.strategy';
import { EmailModule } from '../../platform/email/email.module';
import { UsersModule } from '../users/users.module';
import { SalesCrmAccessModule } from '../../business/sales-crm/access/sales-crm-access.module';

@Module({
  imports: [
    PassportModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      // SECURITY: No fallback default. main.ts exits if JWT_SECRET is absent.
      // Removing the fallback eliminates any bypass path (e.g., test imports
      // that skip main.ts) from silently signing tokens with a known weak key.
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET'),
        signOptions: { expiresIn: (config.get<string>('JWT_EXPIRES_IN') ?? '7d') as JwtSignOptions['expiresIn'] },
      }),
    }),
    EmailModule,
    UsersModule,
    SalesCrmAccessModule,
  ],
  providers: [AuthService, JwtStrategy],
  controllers: [AuthController],
  exports: [AuthService],
})
export class AuthModule {}
