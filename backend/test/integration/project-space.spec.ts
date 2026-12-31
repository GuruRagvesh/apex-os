import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { createTestApp } from '../helpers/app.helper';
import { bearerFor, clearTokenCache } from '../helpers/auth.helper';

describe('Project space API', () => {
  let app: INestApplication;
  let close: () => Promise<void>;
  beforeAll(async () => { ({ app, close } = await createTestApp()); });
  afterAll(async () => { clearTokenCache(); await close(); });
  const http = () => request(app.getHttpServer());

  it.each([
    ['get', 'space'], ['get', 'link-options'], ['put', 'links'], ['get', 'timeline'],
    ['get', 'notes'], ['post', 'notes'], ['patch', 'notes/any'], ['delete', 'notes/any'],
    ['get', 'files'], ['post', 'files'], ['get', 'files/any/download'], ['delete', 'files/any'], ['patch', 'tickets/any/stage'],
  ] as const)('%s %s needs a signed-in user', async (method, path) => {
    await http()[method](`/api/projects/any/${path}`).expect(401);
  });

  it('an admin adds a note and a file; an employee outside the project is refused; a wrong file type is refused', async () => {
    const admin = await bearerFor(app, 'admin');
    const employee = await bearerFor(app, 'employee');
    const made = await http().post('/api/projects').set('Authorization', admin).send({ name: 'Example API project' }).expect(201);
    const base = `/api/projects/${made.body.id}`;
    try {
      await http().post(`${base}/notes`).set('Authorization', admin).send({ body: 'Kick-off', kind: 'DECISION' }).expect(201);
      for (const path of ['space', 'timeline', 'notes', 'files', 'link-options']) await http().get(`${base}/${path}`).set('Authorization', employee).expect(403);

      const file = await http().post(`${base}/files`).set('Authorization', admin).attach('file', Buffer.from('hello'), { filename: 'plan ä.txt', contentType: 'text/plain' }).expect(201);
      const download = await http().get(`${base}/files/${file.body.id}/download`).set('Authorization', admin).expect(200);
      expect(download.headers['content-disposition']).toMatch(/^attachment;/);
      expect(download.text).toBe('hello');
      await http().post(`${base}/files`).set('Authorization', admin).attach('file', Buffer.from('x'), { filename: 'x.html', contentType: 'text/html' }).expect(400);

      const space = await http().get(`${base}/space`).set('Authorization', admin).expect(200);
      expect(space.body).toMatchObject({ client: null, deal: null, canEdit: true });
    } finally {
      await http().delete(base).set('Authorization', admin).expect(200);
    }
  });
});
