import 'reflect-metadata';
import { CanActivate, ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { SALES_CRM_REQUIREMENTS, SalesCrmAccessGuard } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { CompanyProfileService } from '../../src/modules/business/sales-crm/settings/company-profile.service';
import { CrmConfigurationService } from '../../src/modules/business/sales-crm/settings/crm-configuration.service';
import { SettingsController } from '../../src/modules/business/sales-crm/settings/settings.controller';

class AllowGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest().user = { id: 'u1', role: { name: 'EMPLOYEE' } };
    return true;
  }
}

describe('WP-18 settings API: validation and wiring (the access guard has its own spec)', () => {
  let app: INestApplication;
  const configuration = {
    get: jest.fn(async () => ({ version: 0 })),
    update: jest.fn(async () => ({ version: 1 })),
    versions: jest.fn(async () => ({ items: [], nextCursor: null })),
    version: jest.fn(async () => ({ version: 1 })),
    restore: jest.fn(async () => ({ version: 2 })),
  };
  const companyProfile = {
    get: jest.fn(async () => ({ exists: false })),
    update: jest.fn(async () => ({ exists: true })),
    versions: jest.fn(async () => ({ items: [], nextCursor: null })),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [SettingsController], providers: [{ provide: CrmConfigurationService, useValue: configuration }, { provide: CompanyProfileService, useValue: companyProfile }] })
      .overrideGuard(JwtAuthGuard).useClass(AllowGuard)
      .overrideGuard(SalesCrmAccessGuard).useClass(AllowGuard)
      .compile();
    app = moduleRef.createNestApplication();
    // The same options main.ts uses.
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => jest.clearAllMocks());

  const http = () => request(app.getHttpServer());

  describe('authorization metadata', () => {
    const requirementsOf = (method: keyof SettingsController) => {
      const klass = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, SettingsController) ?? [];
      const handler = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, (SettingsController.prototype as any)[method]) ?? [];
      return [...klass, ...handler];
    };

    it('the class requires Sales CRM workspace access', () => {
      expect(Reflect.getMetadata(SALES_CRM_REQUIREMENTS, SettingsController)).toEqual([{ workspace: true }]);
    });

    it.each([
      ['getConfiguration', 'crm.settings.manage'],
      ['getCompanyProfile', 'crm.settings.manage'],
      ['updateConfiguration', 'crm.settings.manage'],
      ['configurationVersions', 'crm.settings.manage'],
      ['configurationVersion', 'crm.settings.manage'],
      ['restoreConfiguration', 'crm.settings.manage'],
      ['updateCompanyProfile', 'crm.settings.manage'],
      ['companyProfileVersions', 'crm.settings.manage'],
    ])('%s requires %s', (method, action) => {
      const actions = requirementsOf(method as keyof SettingsController).flatMap((r: any) => r.actions ?? []);
      expect(actions).toEqual([action]);
    });

    it('has exactly the eight WP-18 settings routes', () => {
      const methods = Object.getOwnPropertyNames(SettingsController.prototype).filter((name) => name !== 'constructor');
      expect(methods).toHaveLength(8);
    });
  });

  describe('configuration', () => {
    const valid = { expectedVersion: 0, reason: ' Tighten SLA ', config: { sla_follow_up: 12 } };

    it('GET passes through', async () => {
      await http().get('/sales-crm/settings/configuration').expect(200, { version: 0 });
    });

    it('PUT passes a valid body, the trimmed reason and the actor', async () => {
      await http().put('/sales-crm/settings/configuration').send(valid).expect(200);
      expect(configuration.update).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 0, reason: 'Tighten SLA', config: { sla_follow_up: 12 } }), 'u1');
    });

    it('PUT keeps nested config untouched for the per-key validator', async () => {
      const config = { duplicate_rules: [{ id: 'd', collection: 'leads', fields: ['email'], action: 'flag' }], invoice_settings: { prefix: 'A', next_number: 1, tax_rate: 0, currency: 'INR', payment_terms: '' } };
      await http().put('/sales-crm/settings/configuration').send({ ...valid, config }).expect(200);
      expect((configuration.update.mock.calls[0] as any[])[0].config).toEqual(config);
    });

    it('PUT without a reason still reaches the service (which returns SALES_CRM_REASON_REQUIRED)', async () => {
      await http().put('/sales-crm/settings/configuration').send({ expectedVersion: 0, config: { sla_follow_up: 12 } }).expect(200);
      expect(configuration.update).toHaveBeenCalled();
    });

    it.each([
      ['no expectedVersion', { reason: 'Reason', config: {} }],
      ['a negative expectedVersion', { ...valid, expectedVersion: -1 }],
      ['a fractional expectedVersion', { ...valid, expectedVersion: 1.5 }],
      ['a string expectedVersion', { ...valid, expectedVersion: '1' }],
      ['no config', { expectedVersion: 0, reason: 'Reason' }],
      ['a config list', { ...valid, config: [] }],
      ['an over-long reason', { ...valid, reason: 'x'.repeat(501) }],
      ['a multi-line reason', { ...valid, reason: 'line one\nline two' }],
      ['an unknown field', { ...valid, version: 3 }],
    ])('PUT rejects %s with 400', async (_name, body) => {
      await http().put('/sales-crm/settings/configuration').send(body).expect(400);
      expect(configuration.update).not.toHaveBeenCalled();
    });

    it('versions: default limit 20, cursor and limit converted, limit capped at 50', async () => {
      await http().get('/sales-crm/settings/configuration/versions').expect(200);
      expect(configuration.versions).toHaveBeenCalledWith(expect.objectContaining({ limit: 20 }));
      await http().get('/sales-crm/settings/configuration/versions?cursor=7&limit=50').expect(200);
      expect(configuration.versions).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: 7, limit: 50 }));
      for (const query of ['limit=51', 'limit=0', 'cursor=0', 'cursor=abc', 'other=1']) await http().get(`/sales-crm/settings/configuration/versions?${query}`).expect(400);
      expect(configuration.versions).toHaveBeenCalledTimes(2);
    });

    it('one version: the path number is converted and validated', async () => {
      await http().get('/sales-crm/settings/configuration/versions/3').expect(200);
      expect(configuration.version).toHaveBeenCalledWith(3);
      for (const bad of ['0', '-1', 'abc', '1.5', '1000000']) await http().get(`/sales-crm/settings/configuration/versions/${bad}`).expect(400);
      expect(configuration.version).toHaveBeenCalledTimes(1);
    });

    it('restore returns 200 and passes the X-Idempotency-Key header', async () => {
      await http().post('/sales-crm/settings/configuration/versions/2/restore').set('X-Idempotency-Key', 'restore-0001').send({ expectedVersion: 5, reason: 'Back to v2' }).expect(200, { version: 2 });
      expect(configuration.restore).toHaveBeenCalledWith(2, expect.objectContaining({ expectedVersion: 5, reason: 'Back to v2' }), 'u1', 'restore-0001');
      await http().post('/sales-crm/settings/configuration/versions/2/restore').send({ expectedVersion: 5, reason: 'Back' }).expect(200);
      expect(configuration.restore).toHaveBeenLastCalledWith(2, expect.anything(), 'u1', undefined);
    });

    it('restore rejects a malformed idempotency key, a missing expectedVersion and an unknown field', async () => {
      await http().post('/sales-crm/settings/configuration/versions/2/restore').set('X-Idempotency-Key', 'bad key!').send({ expectedVersion: 5, reason: 'Back' }).expect(400);
      await http().post('/sales-crm/settings/configuration/versions/2/restore').send({ reason: 'Back' }).expect(400);
      await http().post('/sales-crm/settings/configuration/versions/2/restore').send({ expectedVersion: 5, reason: 'Back', config: {} }).expect(400);
      expect(configuration.restore).not.toHaveBeenCalled();
    });
  });

  describe('company profile', () => {
    const valid = { expectedUpdatedAt: null, reason: 'Set up', companyName: ' TechnoEdge ', companyAddress: '1 Main Road\nPune', timezone: 'Asia/Kolkata', currency: 'inr', contactDetails: 'hello@technoedge.test' };

    it('GET passes through', async () => {
      await http().get('/sales-crm/settings/company-profile').expect(200, { exists: false });
    });

    it('PUT trims, upper-cases the currency, keeps the address line breaks and accepts expectedUpdatedAt null', async () => {
      await http().put('/sales-crm/settings/company-profile').send(valid).expect(200);
      expect(companyProfile.update).toHaveBeenCalledWith(expect.objectContaining({ expectedUpdatedAt: null, companyName: 'TechnoEdge', currency: 'INR', companyAddress: '1 Main Road\nPune' }), 'u1');
    });

    it('PUT accepts an ISO expectedUpdatedAt', async () => {
      await http().put('/sales-crm/settings/company-profile').send({ ...valid, expectedUpdatedAt: '2026-11-17T08:00:00.000Z' }).expect(200);
    });

    it.each([
      ['no expectedUpdatedAt', { ...valid, expectedUpdatedAt: undefined }],
      ['a non-date expectedUpdatedAt', { ...valid, expectedUpdatedAt: 'yesterday' }],
      ['an empty company name', { ...valid, companyName: '  ' }],
      ['a company name over 250', { ...valid, companyName: 'x'.repeat(251) }],
      ['a multi-line company name', { ...valid, companyName: 'a\nb' }],
      ['an address over 5000', { ...valid, companyAddress: 'x'.repeat(5001) }],
      ['a control character in the address', { ...valid, companyAddress: 'a\u0000b' }],
      ['a time zone with spaces', { ...valid, timezone: 'Asia Kolkata' }],
      ['a four-letter currency', { ...valid, currency: 'RUPE' }],
      ['contact details over 500', { ...valid, contactDetails: 'x'.repeat(501) }],
      ['an unknown field', { ...valid, updatedById: 'someone' }],
    ])('PUT rejects %s with 400', async (_name, body) => {
      await http().put('/sales-crm/settings/company-profile').send(body).expect(400);
      expect(companyProfile.update).not.toHaveBeenCalled();
    });

    it('versions use the same paging query', async () => {
      await http().get('/sales-crm/settings/company-profile/versions?limit=5').expect(200);
      expect(companyProfile.versions).toHaveBeenCalledWith(expect.objectContaining({ limit: 5 }));
      await http().get('/sales-crm/settings/company-profile/versions?limit=60').expect(400);
    });
  });
});
