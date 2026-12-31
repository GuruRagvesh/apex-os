import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { createTestApp } from '../helpers/app.helper';
import { PrismaService } from '../../src/prisma/prisma.service';
import { bearerFor, clearTokenCache } from '../helpers/auth.helper';

describe('Client journey API', () => {
  let app: INestApplication;
  let close: () => Promise<void>;
  beforeAll(async () => { ({ app, close } = await createTestApp()); });
  afterAll(async () => { clearTokenCache(); await close(); });
  const get = (url: string, token?: string) => { const r = request(app.getHttpServer()).get(url); return token ? r.set('Authorization', token) : r; };

  it.each(['/api/sales-crm/journey', '/api/sales-crm/journey/lead/any'])('%s needs a signed-in person with Sales CRM access', async (url) => {
    await get(url).expect(401);
    await get(url, await bearerFor(app, 'employee')).expect(403);
  });

  it('gives an admin the board, and refuses filters it does not know', async () => {
    const prisma = app.get(PrismaService);
    const admin = await prisma.user.findFirstOrThrow({ where: { email: 'admin@integration.invalid' } });
    await prisma.salesCrmMember.upsert({ where: { userId: admin.id }, create: { userId: admin.id, state: 'ACTIVE' }, update: { state: 'ACTIVE' } });
    const token = await bearerFor(app, 'admin');
    const res = await get('/api/sales-crm/journey', token).expect(200);
    expect(res.body).toMatchObject({ page: 1, limits: { follow_up: 3, proposal: 7 } });
    await get('/api/sales-crm/journey?stage=NOPE', token).expect(400);
    await get('/api/sales-crm/journey?show=mine', token).expect(400);
    await get('/api/sales-crm/journey/deal/any', token).expect(404);
    await get('/api/sales-crm/journey/lead/unknown', token).expect(404);
  });
});
