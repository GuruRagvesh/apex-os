import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { createTestApp } from '../helpers/app.helper';
import { bearerFor, clearTokenCache } from '../helpers/auth.helper';

describe('My work API', () => {
  let app: INestApplication;
  let close: () => Promise<void>;
  beforeAll(async () => { ({ app, close } = await createTestApp()); });
  afterAll(async () => { clearTokenCache(); await close(); });

  it.each([
    ['get', '/api/my-work'], ['get', '/api/my-work/company-stale'],
    ['patch', '/api/tickets/any/plan-date'], ['post', '/api/tickets/any/drop'],
  ] as const)('%s %s needs a signed-in user', async (method, url) => {
    await request(app.getHttpServer())[method](url).expect(401);
  });

  it('gives an employee their own boxes, and refuses them the company figure', async () => {
    const token = await bearerFor(app, 'employee');
    const mine = await request(app.getHttpServer()).get('/api/my-work').set('Authorization', token).expect(200);
    expect(Object.keys(mine.body.boxes)).toEqual(['DO_NOW', 'PLAN', 'HAND_OVER', 'DROP', 'WAITING']);
    await request(app.getHttpServer()).get('/api/my-work/company-stale').set('Authorization', token).expect(403);
  });

  it('gives an admin the company figure', async () => {
    const token = await bearerFor(app, 'admin');
    const res = await request(app.getHttpServer()).get('/api/my-work/company-stale').set('Authorization', token).expect(200);
    expect(res.body).toMatchObject({ limitDays: 14 });
  });
});
