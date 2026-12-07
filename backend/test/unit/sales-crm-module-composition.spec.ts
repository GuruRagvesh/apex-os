import 'reflect-metadata';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { CommonModule } from '../../src/common/common.module';
import { SalesAccessService } from '../../src/common/services/sales-access.service';
import { PrismaModule } from '../../src/prisma/prisma.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { DashboardSectionsController } from '../../src/modules/business/sales-crm/dashboard/dashboard-sections.controller';
import { AnalyticsService } from '../../src/modules/business/sales-crm/analytics/analytics.service';
import { LeadOwnerEligibilityService } from '../../src/modules/business/sales-crm/leads/lead-owner-eligibility.service';
import { LeadOwnersController } from '../../src/modules/business/sales-crm/leads/lead-owners.controller';
import { DatabaseLinkedDataController } from '../../src/modules/business/sales-crm/master-data/database-linked-data.controller';
import { DatabaseLinkedDataService } from '../../src/modules/business/sales-crm/master-data/database-linked-data.service';
import { RequirementAccessPolicy } from '../../src/modules/business/sales-crm/requirements/requirement-access.policy';
import { SalesCrmModule } from '../../src/modules/business/sales-crm/sales-crm.module';

/**
 * The REAL Sales CRM module is composed by Nest's dependency injection; only the database client is replaced (no connection is
 * opened, nothing is queried). There is no auto-mocking, so a provider that cannot be resolved makes compilation fail: the
 * owner selectors have no silent fallback, and a wiring error must stop startup instead of changing what the lists mean.
 */
describe('Sales CRM module composition (real providers, no database)', () => {
  let moduleRef: TestingModule;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), PrismaModule, CommonModule, SalesCrmModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();
  }, 60_000);

  afterAll(async () => { await moduleRef?.close(); });

  const sales = () => moduleRef.select(SalesCrmModule);

  it('resolves LeadOwnerEligibilityService with the real SalesAccessService', () => {
    const eligibility = sales().get(LeadOwnerEligibilityService, { strict: false }) as any;
    expect(eligibility).toBeInstanceOf(LeadOwnerEligibilityService);
    expect(eligibility.access).toBeInstanceOf(SalesAccessService);
    expect(eligibility.access).toBe(moduleRef.get(SalesAccessService, { strict: false }));
  });

  it('resolves AnalyticsService with the same LeadOwnerEligibilityService instance', () => {
    const analytics = sales().get(AnalyticsService, { strict: false }) as any;
    expect(analytics).toBeInstanceOf(AnalyticsService);
    expect(analytics.leadOwners).toBeInstanceOf(LeadOwnerEligibilityService);
    expect(analytics.leadOwners).toBe(sales().get(LeadOwnerEligibilityService, { strict: false }));
  });

  it('resolves both controllers on top of those services', () => {
    const owners = sales().get(LeadOwnersController, { strict: false }) as any;
    expect(owners).toBeInstanceOf(LeadOwnersController);
    expect(owners.eligibility).toBe(sales().get(LeadOwnerEligibilityService, { strict: false }));
    const sections = sales().get(DashboardSectionsController, { strict: false }) as any;
    expect(sections).toBeInstanceOf(DashboardSectionsController);
  });

  it('resolves the Database linked-data service with the real scope services, and its controller', () => {
    const service = sales().get(DatabaseLinkedDataService, { strict: false }) as any;
    expect(service).toBeInstanceOf(DatabaseLinkedDataService);
    expect(service.access).toBe(moduleRef.get(SalesAccessService, { strict: false }));
    expect(service.requirements).toBeInstanceOf(RequirementAccessPolicy);
    const controller = sales().get(DatabaseLinkedDataController, { strict: false }) as any;
    expect(controller.linked).toBe(service);
  });

  it('production code has no optional dependency on either service', () => {
    for (const target of [LeadOwnerEligibilityService, AnalyticsService]) {
      expect(Reflect.getMetadata('optional:paramtypes', target) ?? []).toEqual([]);
    }
    const eligibilityTypes = Reflect.getMetadata('design:paramtypes', LeadOwnerEligibilityService) as unknown[];
    expect(eligibilityTypes).toContain(SalesAccessService);
    expect(Reflect.getMetadata('design:paramtypes', AnalyticsService)).toContain(LeadOwnerEligibilityService);
  });
});

describe('a missing provider fails composition instead of degrading', () => {
  it('compiling AnalyticsService without LeadOwnerEligibilityService throws', async () => {
    await expect(Test.createTestingModule({ providers: [AnalyticsService, { provide: PrismaService, useValue: {} }, { provide: SalesAccessService, useValue: {} }] }).compile()).rejects.toThrow(/LeadOwnerEligibilityService/);
  });
  it('compiling LeadOwnerEligibilityService without SalesAccessService throws', async () => {
    await expect(Test.createTestingModule({ providers: [LeadOwnerEligibilityService, { provide: PrismaService, useValue: {} }] }).compile()).rejects.toThrow();
  });
});
