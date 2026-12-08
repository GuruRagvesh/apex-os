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
    const url = new URL(databaseUrlWithMemoryDefaults(base, 'staging')!);
    expect(url.searchParams.get('connection_limit')).toBe('5');
    expect(url.searchParams.get('statement_cache_size')).toBe('0');
    expect(url.searchParams.get('schema')).toBe('public');
    expect(DATABASE_MEMORY_DEFAULTS).toEqual({ connection_limit: '5', statement_cache_size: '0' });
  });

  it('keeps any value already in the URL, so an operator can override it without a code change', () => {
    const url = new URL(databaseUrlWithMemoryDefaults(`${base}&connection_limit=12&statement_cache_size=100`, 'staging')!);
    expect(url.searchParams.get('connection_limit')).toBe('12');
    expect(url.searchParams.get('statement_cache_size')).toBe('100');
  });

  it('adds only the missing one', () => {
    const url = new URL(databaseUrlWithMemoryDefaults(`${base}&connection_limit=8`, 'staging')!);
    expect(url.searchParams.get('connection_limit')).toBe('8');
    expect(url.searchParams.get('statement_cache_size')).toBe('0');
  });

  it('works with no query string and with the postgres:// scheme', () => {
    const a = new URL(databaseUrlWithMemoryDefaults('postgres://app@db.example.invalid/apex', 'staging')!);
    expect(a.searchParams.get('connection_limit')).toBe('5');
    expect(a.searchParams.get('statement_cache_size')).toBe('0');
  });

  it('keeps the credentials and host exactly as given', () => {
    const out = databaseUrlWithMemoryDefaults('postgresql://app:p%40ss%2Fword@db.example.invalid:6543/apex?sslmode=require', 'staging')!;
    const url = new URL(out);
    expect(url.username).toBe('app');
    expect(url.password).toBe('p%40ss%2Fword');
    expect(url.host).toBe('db.example.invalid:6543');
    expect(url.pathname).toBe('/apex');
    expect(url.searchParams.get('sslmode')).toBe('require');
  });

  it('leaves a missing, empty, unparseable or non-Postgres URL untouched (Prisma reports it as before)', () => {
    expect(databaseUrlWithMemoryDefaults(undefined, 'staging')).toBeUndefined();
    expect(databaseUrlWithMemoryDefaults('', 'staging')).toBe('');
    expect(databaseUrlWithMemoryDefaults('not a url', 'staging')).toBe('not a url');
    expect(databaseUrlWithMemoryDefaults('file:./dev.db', 'staging')).toBe('file:./dev.db');
  });

  it('applies only on staging: production, development, test and an unset APP_ENV get the URL unchanged', () => {
    for (const env of ['production', 'PRODUCTION', 'development', 'test', 'local', '', undefined]) {
      expect(databaseUrlWithMemoryDefaults(base, env)).toBe(base);
    }
    expect(databaseUrlWithMemoryDefaults(base, ' Staging ')).not.toBe(base); // trimmed, any case
  });

  const withEnv = (vars: Record<string, string | undefined>, fn: () => void) => {
    const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
    Object.assign(process.env, vars);
    for (const [k, v] of Object.entries(vars)) if (v === undefined) delete process.env[k];
    try { fn(); } finally {
      for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
  };

  it('PrismaService on staging is created with the adjusted URL', () => {
    withEnv({ DATABASE_URL: base, APP_ENV: 'staging' }, () => {
      const configured = (new PrismaService() as any)._engineConfig?.overrideDatasources?.db?.url;
      expect(new URL(configured).searchParams.get('connection_limit')).toBe('5');
      expect(new URL(configured).searchParams.get('statement_cache_size')).toBe('0');
    });
  });

  it('PrismaService in production is created exactly as before: no datasource override at all', () => {
    withEnv({ DATABASE_URL: base, APP_ENV: 'production' }, () => {
      const service = new PrismaService() as any;
      expect(service._engineConfig?.overrideDatasources).toEqual({});
    });
    withEnv({ DATABASE_URL: base, APP_ENV: undefined }, () => {
      expect((new PrismaService() as any)._engineConfig?.overrideDatasources).toEqual({});
    });
  });
});

describe('Node heap limit in start:prod (run only by the staging service; production starts node dist/main.js)', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf8'));

  it('gives Node a 192 MB heap budget: worst case ~466 MB (heap 192 + young 24 + non-heap ~200 + npm ~50) under 512 MB', () => {
    expect(pkg.scripts['start:prod']).toBe('node --max-old-space-size=192 --max-semi-space-size=8 dist/main.js');
  });
});
