import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { HomeThemePublicController, SettingsController } from '../../src/modules/platform/settings/settings.controller';
import { SettingsService } from '../../src/modules/platform/settings/settings.service';
import { ROLES_KEY } from '../../src/shared/decorators/roles.decorator';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../src/shared/guards/roles.guard';

describe('Default home theme', () => {
  const prisma = { appSetting: { findUnique: jest.fn(), upsert: jest.fn() } };
  const events = { log: jest.fn() };
  const service = new SettingsService(prisma as any, events as any);

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.appSetting.upsert.mockImplementation(async ({ create }: any) => create);
    events.log.mockResolvedValue(undefined);
  });

  it.each([null, { value: {} }, { value: null }, { value: 'blue' }, { value: { theme: 'red' } }])('reads %j as green', async (row) => {
    prisma.appSetting.findUnique.mockResolvedValue(row);
    await expect(service.getHomeTheme()).resolves.toEqual({ theme: 'green' });
  });

  it('the public read returns the saved theme and nothing else', async () => {
    prisma.appSetting.findUnique.mockResolvedValue({ value: { theme: 'green', note: 'internal' } });
    await expect(new HomeThemePublicController(service).getHomeTheme()).resolves.toEqual({ theme: 'green' });
  });

  it('dark is saved and read back', async () => {
    await expect(service.setHomeTheme('dark', 'admin-1')).resolves.toEqual({ theme: 'dark' });
    prisma.appSetting.findUnique.mockResolvedValue({ value: { theme: 'dark' } });
    await expect(service.getHomeTheme()).resolves.toEqual({ theme: 'dark' });
  });

  it('saves through the event log', async () => {
    await expect(service.setHomeTheme('green', 'admin-1')).resolves.toEqual({ theme: 'green' });
    expect(prisma.appSetting.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { key: 'home_theme_default' }, update: { value: { theme: 'green' }, updatedBy: 'admin-1' },
    }));
    expect(events.log).toHaveBeenCalledWith(expect.objectContaining({ actorId: 'admin-1', entityId: 'home_theme_default' }));
  });

  it.each([undefined, null, '', 'red', 'BLUE', 'DARK', ['blue'], { theme: 'blue' }])('rejects %j', async (theme) => {
    await expect(service.setHomeTheme(theme, 'admin-1')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.appSetting.upsert).not.toHaveBeenCalled();
  });

  it('only SUPER_ADMIN may change it, and reading it needs no session', () => {
    const update = SettingsController.prototype.updateHomeTheme;
    expect(Reflect.getMetadata(ROLES_KEY, update)).toEqual(['SUPER_ADMIN']);
    expect(Reflect.getMetadata(GUARDS_METADATA, update)).toEqual([RolesGuard]);
    expect(Reflect.getMetadata(GUARDS_METADATA, SettingsController)).toEqual([JwtAuthGuard]);
    expect(Reflect.getMetadata(GUARDS_METADATA, HomeThemePublicController)).toBeUndefined();
    expect(Reflect.getMetadata(GUARDS_METADATA, HomeThemePublicController.prototype.getHomeTheme)).toBeUndefined();
  });
});
