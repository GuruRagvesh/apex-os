import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { createTestApp } from '../helpers/app.helper';
import { bearerFor, clearTokenCache } from '../helpers/auth.helper';

describe('To-dos API', () => {
  let app: INestApplication;
  let close: () => Promise<void>;
  beforeAll(async () => { ({ app, close } = await createTestApp()); });
  afterAll(async () => { clearTokenCache(); await close(); });
  const http = () => request(app.getHttpServer());

  it.each([
    ['get', '/api/todos'], ['post', '/api/todos'], ['patch', '/api/todos/any'], ['post', '/api/todos/any/to-ticket'],
  ] as const)('%s %s needs a signed-in user', async (method, url) => {
    await http()[method](url).expect(401);
  });

  it('keeps a to-do from everyone else, an admin included', async () => {
    const [owner, admin] = [await bearerFor(app, 'employee'), await bearerFor(app, 'admin')];
    const { body } = await http().post('/api/todos').set('Authorization', owner).send({ title: '  Call the printer  ' }).expect(201);
    const listed = async (token: string) => (await http().get('/api/todos').set('Authorization', token).expect(200)).body.todos.map((t: any) => t.id);
    expect(await listed(owner)).toContain(body.id);
    expect(await listed(admin)).not.toContain(body.id);
    await http().patch(`/api/todos/${body.id}`).set('Authorization', admin).send({ status: 'DONE' }).expect(404);
    await http().post(`/api/todos/${body.id}/to-ticket`).set('Authorization', admin).expect(404);
    await http().patch(`/api/todos/${body.id}`).set('Authorization', owner).send({ status: 'DONE' }).expect(200);
  });

  it.each([
    [{}], [{ title: '   ' }], [{ title: 'x'.repeat(201) }], [{ title: 'x', important: 'yes' }], [{ title: 'x', dueDate: 'soon' }], [{ title: 'x', notes: 'x'.repeat(2001) }],
  ])('refuses a bad to-do %#', async (body) => {
    await http().post('/api/todos').set('Authorization', await bearerFor(app, 'employee')).send(body).expect(400);
  });

  it('refuses a status it does not know, and an empty title', async () => {
    const token = await bearerFor(app, 'employee');
    await http().patch('/api/todos/any').set('Authorization', token).send({ status: 'LATER' }).expect(400);
    await http().patch('/api/todos/any').set('Authorization', token).send({ title: null }).expect(400);
  });
});
