import * as fs from 'fs';
import * as path from 'path';
import { DATABASE_MEMORY_DEFAULTS, databaseUrlWithMemoryDefaults, PrismaService } from '../../src/prisma/prisma.service';

// Staging (512 MB) ran out of memory three times on 25 Nov 2026 after #231.
// Measured locally under the same mixed load (docs/analytics-audit/07-memory.md):
// five database connections with the per-connection statement cache off, plus
// a Node heap limit, brought peak memory from 371-414 MB down to 294-311 MB.

describe('database URL memory defaults', () => {
  const base = 'postgresql://app@db.example.invalid:5432/apex?schema=public';

  it('adds a 5-connection pool and turns the statement cache off when neither is set', () => {
    const url = new URL(databaseUrlWithMemoryDefaults(base)!);
    expect(url.searchParams.get('connection_limit')).toBe('5');
    expect(url.searchParams.get('statement_cache_size')).toBe('0');
    expect(url.searchParams.get('schema')).toBe('public');
    expect(DATABASE_MEMORY_DEFAULTS).toEqual({ connection_limit: '5', statement_cache_size: '0' });
  });

  it('keeps any value already in the URL, so an operator can override it without a code change', () => {
    const url = new URL(databaseUrlWithMemoryDefaults(`${base}&connection_limit=12&statement_cache_size=100`)!);
    expect(url.searchParams.get('connection_limit')).toBe('12');
    expect(url.searchParams.get('statement_cache_size')).toBe('100');
  });

  it('adds only the missing one', () => {
    const url = new URL(databaseUrlWithMemoryDefaults(`${base}&connection_limit=8`)!);
    expect(url.searchParams.get('connection_limit')).toBe('8');
    expect(url.searchParams.get('statement_cache_size')).toBe('0');
  });

  it('works with no query string and with the postgres:// scheme', () => {
    const a = new URL(databaseUrlWithMemoryDefaults('postgres://app@db.example.invalid/apex')!);
    expect(a.searchParams.get('connection_limit')).toBe('5');
    expect(a.searchParams.get('statement_cache_size')).toBe('0');
  });

  it('keeps the credentials and host exactly as given', () => {
    const out = databaseUrlWithMemoryDefaults('postgresql://app:p%40ss%2Fword@db.example.invalid:6543/apex?sslmode=require')!;
    const url = new URL(out);
    expect(url.username).toBe('app');
    expect(url.password).toBe('p%40ss%2Fword');
    expect(url.host).toBe('db.example.invalid:6543');
    expect(url.pathname).toBe('/apex');
    expect(url.searchParams.get('sslmode')).toBe('require');
  });

  it('leaves a missing, empty, unparseable or non-Postgres URL untouched (Prisma reports it as before)', () => {
    expect(databaseUrlWithMemoryDefaults(undefined)).toBeUndefined();
    expect(databaseUrlWithMemoryDefaults('')).toBe('');
    expect(databaseUrlWithMemoryDefaults('not a url')).toBe('not a url');
    expect(databaseUrlWithMemoryDefaults('file:./dev.db')).toBe('file:./dev.db');
  });

  it('PrismaService is created with the adjusted URL from DATABASE_URL', () => {
    const before = process.env.DATABASE_URL;
    process.env.DATABASE_URL = base;
    try {
      const service = new PrismaService() as any;
      const configured = service._engineConfig?.overrideDatasources?.db?.url;
      expect(new URL(configured).searchParams.get('connection_limit')).toBe('5');
      expect(new URL(configured).searchParams.get('statement_cache_size')).toBe('0');
    } finally {
      process.env.DATABASE_URL = before;
    }
  });
});

describe('Node heap limit for the production start script', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf8'));

  it('start:prod (used by the staging service) gives Node a heap budget that fits a 512 MB server', () => {
    expect(pkg.scripts['start:prod']).toBe('node --max-old-space-size=256 --max-semi-space-size=8 dist/main.js');
  });
});
