import type { INestApplication } from '@nestjs/common';
import * as request from 'supertest';

describe('AI feature registration', () => {
  afterEach(() => jest.restoreAllMocks());

  it.each([undefined, 'false', 'true'])('registers AI only when AI_ENABLED is true (%s)', async (flag) => {
    const env = { ...process.env, AI_ENABLED: flag };
    if (flag === undefined) delete env.AI_ENABLED;
    jest.replaceProperty(process, 'env', env);

    await jest.isolateModulesAsync(async () => {
      const { Test } = await import('@nestjs/testing');
      const { SchedulerRegistry } = await import('@nestjs/schedule');
      const { AppModule } = await import('../../src/app.module');
      const { AiModule } = await import('../../src/modules/ai/ai.module');
      const { PrismaService } = await import('../../src/prisma/prisma.service');
      const { PolicyVersionService } = await import('../../src/modules/platform/attendance/policy/policy-version.service');
      const module = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PrismaService).useValue({})
        .overrideProvider(PolicyVersionService).useValue({ settleScheduledSupersessions: async () => 0 })
        .compile();

      const app: INestApplication = module.createNestApplication({ logger: false });
      try {
        app.setGlobalPrefix('api');
        await app.init();

        const enabled = flag === 'true';
        if (enabled) expect(app.select(AiModule)).toBeDefined();
        else expect(() => app.select(AiModule)).toThrow();

        expect(app.get(SchedulerRegistry).doesExist('cron', 'daily-digest')).toBe(enabled);
        await request(app.getHttpServer()).get('/api/health/features').expect(200, { aiEnabled: enabled });

        // Registered routes still require auth. Unregistered routes answer 404.
        const status = enabled ? 401 : 404;
        for (const route of ['suggest-priority', 'summarize-tickets', 'ticket-suggestions/test', 'trigger-digest']) {
          await request(app.getHttpServer()).post(`/api/ai/${route}`).expect(status);
        }
      } finally {
        await app.close();
      }
    });
  });
});
