import { SettingsService } from '../../src/modules/platform/settings/settings.service';
import { BrandingController } from '../../src/modules/platform/settings/branding.controller';
import { EmailService } from '../../src/modules/platform/email/email.service';

describe('company branding defaults', () => {
  it('uses the configured profile and preserves default branding for older rows', async () => {
    const prisma = {
      appSetting: {
        findUnique: jest.fn().mockResolvedValue({ value: { companyName: 'Example Ltd' } }),
        findFirst: jest.fn().mockResolvedValue({ value: { theme: 'technoedge-light' } }),
      },
    };
    const service = new SettingsService(prisma as any, {} as any);

    await expect(service.getCompanyWithTheme()).resolves.toMatchObject({
      companyName: 'Example Ltd',
      brandName: 'TechnoEdge',
      logoUrl: '/brand/technoedge-logo.png',
      exampleEmailDomain: 'technoedge.com',
      defaultTheme: 'light',
    });
  });

  it('only exposes public fields and normalizes an existing protocol-relative logo', async () => {
    const prisma = {
      appSetting: {
        findUnique: jest.fn().mockResolvedValue({
          value: {
            brandName: 'Example',
            logoUrl: '//example.com/logo.png',
            emailSenderName: 'Private Sender',
            contactEmail: 'private@example.com',
          },
        }),
      },
    };
    const service = new SettingsService(prisma as any, {} as any);
    const controller = new BrandingController(service);

    await expect(controller.getBranding()).resolves.toEqual({
      companyName: 'TechnoEdge Learning Services',
      brandName: 'Example',
      logoUrl: 'https://example.com/logo.png',
      exampleEmailDomain: 'technoedge.com',
      publicContactEmail: 'admin@technoedgels.com',
    });
  });

  it('uses configured email branding without changing the verified sender address', async () => {
    const prisma = {
      appSetting: {
        findUnique: jest.fn().mockResolvedValue({
          value: { brandName: 'Example <West>', companyName: 'Example & Co', emailSenderName: 'Example Mail' },
        }),
      },
    };
    const service = new EmailService(prisma as any);
    const send = jest.fn().mockResolvedValue({ error: null });
    Object.assign(service, {
      resendClient: { emails: { send } },
      resendFrom: 'Existing Sender <approved@example.com>',
    });

    await service.sendTestEmail('person@example.com');
    const payload = send.mock.calls[0][0];
    expect(payload.from).toBe('"Example Mail" <approved@example.com>');
    expect(payload.html).toContain('Example &lt;West&gt;');
    expect(payload.html).toContain('Example &amp; Co');
  });
});
