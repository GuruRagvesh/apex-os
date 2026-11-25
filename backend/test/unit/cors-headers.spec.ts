import { Controller, Get, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Preflight proof for the CORS options in main.ts. The options are read from main.ts itself (the file
 * cannot be imported: it boots the whole app), so the test fails if main.ts and the behaviour drift apart.
 */
const main = readFileSync(join(__dirname, '../../src/main.ts'), 'utf8');
const list = (name: string): string[] => {
  const match = main.match(new RegExp(`${name}:\\s*\\[([^\\]]*)\\]`));
  if (!match) throw new Error(`${name} not found in main.ts`);
  return match[1].split(',').map((item) => item.trim().replace(/^'|'$/g, '')).filter(Boolean);
};
const allowedHeaders = list('allowedHeaders');
const methods = list('methods');

@Controller('ping')
class PingController {
  @Get() ping() { return { ok: true }; }
}

const ORIGIN = 'https://apex-os-frontend-staging.vercel.app';

describe('CORS preflight: allowed request headers', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [PingController] }).compile();
    app = moduleRef.createNestApplication();
    app.enableCors({ origin: [ORIGIN], credentials: true, methods, allowedHeaders });
    await app.init();
  });
  afterAll(async () => { await app.close(); });

  const preflight = (headers: string, origin = ORIGIN) =>
    request(app.getHttpServer()).options('/ping').set('Origin', origin).set('Access-Control-Request-Method', 'POST').set('Access-Control-Request-Headers', headers);
  const allowedOf = (res: request.Response) => String(res.headers['access-control-allow-headers']).toLowerCase().split(',').map((h) => h.trim());

  it('accepts X-Idempotency-Key in any letter case', async () => {
    const res = await preflight('content-type,authorization,x-idempotency-key');
    expect(res.status).toBe(204);
    expect(allowedOf(res)).toContain('x-idempotency-key');
  });

  it('accepts X-View-Scope for scoped dashboard and analytics requests', async () => {
    const res = await preflight('content-type,authorization,x-view-scope');
    expect(res.status).toBe(204);
    expect(allowedOf(res)).toContain('x-view-scope');
  });

  it('still accepts Content-Type and Authorization', async () => {
    expect(allowedOf(await preflight('content-type,authorization'))).toEqual(expect.arrayContaining(['content-type', 'authorization']));
  });

  it('the list is exactly the four approved headers: no wildcard, nothing else was added; methods are unchanged', () => {
    expect(allowedHeaders).toEqual(['Content-Type', 'Authorization', 'X-Idempotency-Key', 'X-View-Scope']);
    expect(allowedHeaders).not.toContain('*');
    expect(methods).toEqual(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
  });

  it('does not echo an arbitrary requested header: the reply is the fixed list', async () => {
    const allowed = allowedOf(await preflight('x-something-else'));
    expect(allowed).not.toContain('x-something-else');
    expect(allowed).not.toContain('*');
  });

  it('the origin stays an exact allowlist: the listed origin is echoed, another gets no allow-origin, never "*"', async () => {
    const ok = await preflight('x-idempotency-key');
    expect(ok.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    expect((await preflight('x-idempotency-key', 'https://evil.example.com')).headers['access-control-allow-origin']).toBeUndefined();
  });

  it('main.ts keeps its origin allowlist and credentials, and no wildcard', () => {
    expect(main).toMatch(/origin: corsOrigins/);
    expect(main).toMatch(/credentials: true/);
    expect(main).not.toMatch(/origin:\s*['"]\*['"]/);
    expect(main).not.toMatch(/allowedHeaders:\s*['"]\*['"]/);
  });
});
