import { Controller, Get } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { SettingsService } from './settings.service';

@Controller('settings')
export class BrandingController {
  constructor(private readonly settings: SettingsService) {}

  /** Public presentation fields only. Private company profile and sender settings stay private. */
  @Get('branding')
  // Frontend server-side requests share an IP across visitors.
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  async getBranding() {
    const { companyName, brandName, logoUrl, exampleEmailDomain, publicContactEmail } =
      await this.settings.get('company');
    return { companyName, brandName, logoUrl, exampleEmailDomain, publicContactEmail };
  }
}
