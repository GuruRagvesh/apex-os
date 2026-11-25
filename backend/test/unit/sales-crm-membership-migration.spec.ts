/**
 * Sales CRM membership: the corrective migration (20261121180000) and the readiness script, run against a REAL database.
 *
 * The static tests always run. The database tests are opt-in: the caller states the local database explicitly (this suite, like every
 * suite here, never reads backend/.env on its own):
 *
 *   SALES_CRM_MIGRATION_TEST_DATABASE_URL=postgresql://...@127.0.0.1:5433/<local db> npx jest test/unit/sales-crm-membership-migration
 *
 * They are loopback-only and work in one throwaway schema (mig_test_*) that is created and dropped here: the application's
 * `public` schema and its `_prisma_migrations` table are never touched. The real migration files 160000 and 170000 create the
 * membership table; the real 180000 file is the one under test. Passwords in the seeded rows are placeholders, not credentials.
 */
import { spawnSync } from 'child_process';
import { readFileSync, existsSync } from 'fs';
import { join, resolve } from 'path';
import { PrismaClient } from '@prisma/client';
import { readiness, safeReason } from '../../scripts/sales-crm-membership-readiness';

const BACKEND = resolve(__dirname, '../..');
const MIGRATIONS = join(BACKEND, 'prisma', 'migrations');
const FILE_160000 = join(MIGRATIONS, '20261121160000_sales_crm_membership', 'migration.sql');
const FILE_170000 = join(MIGRATIONS, '20261121170000_sales_crm_membership_operational_fields', 'migration.sql');
const FILE_180000 = join(MIGRATIONS, '20261121180000_sales_crm_membership_approved_only', 'migration.sql');
const SQL_180000 = readFileSync(FILE_180000, 'utf8');

describe('180000 — static guarantees', () => {
  it('the empty-database skip counts NON-SYSTEM users only, in both the skip and the final assertion', () => {
    expect(SQL_180000).toMatch(/IF NOT EXISTS \(SELECT 1 FROM "users" WHERE "isSystemAccount" = false\) THEN\s+RETURN;/);
    expect(SQL_180000).toMatch(/IF EXISTS \(SELECT 1 FROM "users" WHERE "isSystemAccount" = false\) AND NOT EXISTS \(/);
    expect(SQL_180000).not.toMatch(/SELECT 1 FROM "users"\)/); // never "any user at all"
  });

  it('every Subrat validation is mandatory once any non-system user exists', () => {
    for (const message of [
      'Expected exactly one account for subrat@technoedgels.com',
      'The approved administrator account is not active',
      'The approved administrator account is a system account',
      'The approved administrator account is not SUPER_ADMIN',
      'The approved administrator does not have an ACTIVE membership',
    ]) expect(SQL_180000).toContain(message);
  });

  it('removal transitions to REMOVED and never deletes a membership row', () => {
    expect(SQL_180000).not.toMatch(/DELETE\s+FROM\s+"sales_crm_members"/i);
    expect(SQL_180000).toMatch(/SET "state" = 'REMOVED'/);
  });

  it('160000 (already applied on the local clone) is the file Prisma recorded: it must not have been edited', () => {
    expect(existsSync(FILE_160000)).toBe(true);
    expect(readFileSync(FILE_160000, 'utf8')).toContain("'Bootstrap: existing active SUPER_ADMIN'");
  });
});

describe('readiness script — static guarantees', () => {
  const source = readFileSync(join(BACKEND, 'scripts', 'sales-crm-membership-readiness.ts'), 'utf8');
  it('is read only and never references a display label as a qualification', () => {
    expect(source).toContain('SET TRANSACTION READ ONLY');
    expect(source).not.toMatch(/\b(INSERT|UPDATE|DELETE|ALTER|DROP|TRUNCATE)\b/);
    expect(source).not.toMatch(/roleLabel/);
  });
  it('requires an active, non-system ADMIN or SUPER_ADMIN with an ACTIVE membership', () => {
    expect(source).toMatch(/m\.state = 'ACTIVE'/);
    expect(source).toMatch(/u\."isActive" AND NOT u\."isSystemAccount" AND r\.name IN \('ADMIN','SUPER_ADMIN'\)/);
  });
  it('failure output never carries a URL, host or credentials', () => {
    const text = safeReason(new Error('connect failed for postgresql://someuser:s3cret@db.example.com:5432/app\nmore detail'));
    expect(text).not.toMatch(/someuser|s3cret|db\.example\.com|postgresql:/);
    expect(text).toContain('[url]');
  });
});

// ── database-backed scenarios ────────────────────────────────────────────────

const ENABLED = Boolean(process.env.SALES_CRM_MIGRATION_TEST_DATABASE_URL);
const database = ENABLED ? describe : describe.skip;

function baseUrl(): URL {
  const url = new URL(process.env.SALES_CRM_MIGRATION_TEST_DATABASE_URL ?? '');
  if (!['127.0.0.1', 'localhost', '::1'].includes(url.hostname)) throw new Error('refusing: the migration tests are loopback-only');
  return url;
}

database('180000 and readiness against a real database (throwaway schema)', () => {
  jest.setTimeout(180_000);
  const schema = `mig_test_${process.pid}_${Date.now()}`;
  let url: URL;
  let prisma: PrismaClient;

  const withSchema = () => { const u = new URL(url.toString()); u.searchParams.set('schema', schema); return u.toString(); };
  const sh = (command: string) => (process.platform === 'win32' ? `${command}.cmd` : command);
  const execFile = (file: string) => {
    const result = spawnSync(sh('npx'), ['prisma', 'db', 'execute', '--file', file, '--schema', 'prisma/schema.prisma'], {
      cwd: BACKEND, env: { ...process.env, DATABASE_URL: withSchema() }, encoding: 'utf8', shell: process.platform === 'win32',
    });
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    return { ok: result.status === 0, output };
  };
  const q = async <T = any>(sql: string): Promise<T[]> => (await prisma.$queryRawUnsafe(sql)) as T[];
  const x = (sql: string) => prisma.$executeRawUnsafe(sql);

  beforeAll(async () => {
    url = baseUrl();
    const admin = new PrismaClient({ datasources: { db: { url: url.toString() } } });
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await admin.$disconnect();
    prisma = new PrismaClient({ datasources: { db: { url: withSchema() } } });
    await x(`CREATE TABLE roles (id text PRIMARY KEY, name text NOT NULL)`);
    await x(`CREATE TABLE departments (id text PRIMARY KEY, name text)`);
    await x(`CREATE TABLE users (id text PRIMARY KEY, email text NOT NULL, "isActive" boolean NOT NULL DEFAULT true, "isSystemAccount" boolean NOT NULL DEFAULT false, "roleId" text REFERENCES roles(id))`);
    await x(`CREATE TABLE sales_crm_access_audits (id text PRIMARY KEY, "userId" text NOT NULL, "actorId" text, action text NOT NULL, "before" jsonb, "after" jsonb, reason text, "requestId" text, "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
    expect(execFile(FILE_160000).ok).toBe(true); // the real files create the membership table
    expect(execFile(FILE_170000).ok).toBe(true);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    const admin = new PrismaClient({ datasources: { db: { url: url.toString() } } });
    await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.$disconnect();
  });

  beforeEach(async () => {
    await x(`TRUNCATE sales_crm_members, sales_crm_access_audits, users, roles CASCADE`);
    await x(`INSERT INTO roles (id, name) VALUES ('r_sa','SUPER_ADMIN'),('r_ad','ADMIN'),('r_em','EMPLOYEE')`);
  });

  const user = (id: string, email: string, role = 'r_em', over: { active?: boolean; system?: boolean } = {}) =>
    x(`INSERT INTO users (id, email, "isActive", "isSystemAccount", "roleId") VALUES ('${id}','${email}',${over.active ?? true},${over.system ?? false},'${role}')`);
  const member = (userId: string, reason: string, state = 'ACTIVE') =>
    x(`INSERT INTO sales_crm_members (id, "userId", state, reason, "updatedAt") VALUES ('crmm_${userId}','${userId}','${state}','${reason}', now())`);
  const BOOTSTRAP = 'Bootstrap: existing active SUPER_ADMIN';
  const members = () => q<{ userId: string; state: string; reason: string }>(`SELECT "userId", state::text AS state, reason FROM sales_crm_members ORDER BY "userId"`);
  const audits = () => q<{ userId: string; action: string }>(`SELECT "userId", action FROM sales_crm_access_audits ORDER BY "userId", action`);

  describe('empty-database behaviour', () => {
    it('a database with no users at all passes and creates nothing', async () => {
      const result = execFile(FILE_180000);
      expect(result.ok).toBe(true);
      expect(await members()).toEqual([]);
    });

    it('a database with ONLY system accounts is treated as empty: it passes, and a system member is moved to REMOVED', async () => {
      await user('sys', 'deleted-account@technoedgels.com', 'r_em', { system: true });
      await member('sys', 'Added by hand');
      expect(execFile(FILE_180000).ok).toBe(true);
      expect(await members()).toEqual([{ userId: 'sys', state: 'REMOVED', reason: 'Added by hand' }]);
    });

    it('a populated database WITHOUT Subrat fails, and changes nothing', async () => {
      await user('u1', 'someone@technoedgels.com');
      await member('u1', 'Added by hand');
      const result = execFile(FILE_180000);
      expect(result.ok).toBe(false);
      expect(result.output).toMatch(/Expected exactly one account for subrat@technoedgels\.com .* found 0/);
      expect(await members()).toEqual([{ userId: 'u1', state: 'ACTIVE', reason: 'Added by hand' }]); // atomic
      expect(await audits()).toEqual([]);
    });

    it('a system account plus one real user, still without Subrat, is NOT empty and fails', async () => {
      await user('sys', 'deleted-account@technoedgels.com', 'r_em', { system: true });
      await user('u1', 'someone@technoedgels.com');
      const result = execFile(FILE_180000);
      expect(result.ok).toBe(false);
      expect(result.output).toMatch(/found 0/);
    });
  });

  describe('populated database with the approved administrator', () => {
    const seed = async () => {
      await user('subrat', 'Subrat@TechnoEdgeLS.com', 'r_sa');
      await user('owner2', 'owner2@technoedgels.com', 'r_sa');
      await user('pavan', 'pavan.lalwani@technoedgels.com', 'r_ad');
      await user('emp', 'emp@technoedgels.com');
      await user('sys', 'deleted-account@technoedgels.com', 'r_em', { system: true });
      await member('subrat', BOOTSTRAP);
      await member('owner2', BOOTSTRAP);
      await member('pavan', 'Approved CRM roster');
      await member('emp', 'Added by hand');
      await member('sys', 'Added by hand');
    };

    it('moves every non-approved ACTIVE member to REMOVED whatever the reason, keeps history, and keeps the approved ones', async () => {
      await seed();
      expect(execFile(FILE_180000).ok).toBe(true);
      expect(await members()).toEqual([
        { userId: 'emp', state: 'REMOVED', reason: 'Added by hand' },
        { userId: 'owner2', state: 'REMOVED', reason: BOOTSTRAP },
        { userId: 'pavan', state: 'ACTIVE', reason: 'Approved CRM roster' },
        { userId: 'subrat', state: 'ACTIVE', reason: BOOTSTRAP },
        { userId: 'sys', state: 'REMOVED', reason: 'Added by hand' },
      ]);
      expect(await audits()).toEqual([
        { userId: 'emp', action: 'MEMBER_REMOVED' }, { userId: 'owner2', action: 'MEMBER_REMOVED' }, { userId: 'sys', action: 'MEMBER_REMOVED' },
      ]);
      const removed = await q(`SELECT "removedAt" IS NOT NULL AS stamped, "removalReason" AS why FROM sales_crm_members WHERE "userId" = 'emp'`);
      expect(removed[0]).toMatchObject({ stamped: true, why: expect.stringContaining('not on the approved') });
    });

    it('is idempotent: a second run changes nothing and writes no audit rows', async () => {
      await seed();
      expect(execFile(FILE_180000).ok).toBe(true);
      const before = { members: await members(), audits: (await audits()).length };
      expect(execFile(FILE_180000).ok).toBe(true);
      expect(await members()).toEqual(before.members);
      expect((await audits()).length).toBe(before.audits);
    });

    it('adds Subrat as ACTIVE when he has no membership row, and reactivates him when REMOVED', async () => {
      await user('subrat', 'subrat@technoedgels.com', 'r_sa');
      await user('u1', 'someone@technoedgels.com');
      expect(execFile(FILE_180000).ok).toBe(true);
      expect((await q(`SELECT state::text AS s, "displayName" AS d FROM sales_crm_members WHERE "userId" = 'subrat'`))[0]).toEqual({ s: 'ACTIVE', d: 'Subrat Admin' });
      await x(`UPDATE sales_crm_members SET state = 'REMOVED', "removedAt" = now(), "removalReason" = 'x' WHERE "userId" = 'subrat'`);
      expect(execFile(FILE_180000).ok).toBe(true);
      expect((await q(`SELECT state::text AS s, "removedAt" IS NULL AS clear FROM sales_crm_members WHERE "userId" = 'subrat'`))[0]).toEqual({ s: 'ACTIVE', clear: true });
      expect((await audits()).map((a) => a.action)).toEqual(['MEMBER_ADDED', 'MEMBER_REACTIVATED'].sort());
    });

    it.each([
      ['a duplicate account differing only by email case', async () => { await user('subrat2', 'SUBRAT@technoedgels.com', 'r_sa'); }, /found 2/],
      ['an inactive Subrat', async () => { await x(`UPDATE users SET "isActive" = false WHERE id = 'subrat'`); }, /not active/],
      ['a Subrat who is not SUPER_ADMIN', async () => { await x(`UPDATE users SET "roleId" = 'r_ad' WHERE id = 'subrat'`); }, /not SUPER_ADMIN/],
      ['a Subrat who is a system account', async () => { await x(`UPDATE users SET "isSystemAccount" = true WHERE id = 'subrat'`); }, /system account/],
    ])('%s fails the migration and changes nothing', async (_name, mutate, message) => {
      await seed();
      await mutate();
      const before = await members();
      const result = execFile(FILE_180000);
      expect(result.ok).toBe(false);
      expect(result.output).toMatch(message);
      expect(await members()).toEqual(before);
      expect(await audits()).toEqual([]);
    });
  });

  describe('readiness (the real script SQL)', () => {
    const ready = async () => (await readiness(prisma as any)).ready;
    const status = async () => readiness(prisma as any);

    it('a globally active SUPER_ADMIN with an ACTIVE membership is ready', async () => {
      await user('a', 'a@technoedgels.com', 'r_sa');
      await member('a', 'ok');
      expect(await status()).toEqual({ membershipTable: true, activeMembers: 1, activeAdministrators: 1, ready: true });
    });

    it('a globally active ADMIN with an ACTIVE membership is ready', async () => {
      await user('a', 'a@technoedgels.com', 'r_ad');
      await member('a', 'ok');
      expect(await ready()).toBe(true);
    });

    it('an inactive administrator, even with an ACTIVE membership, is not ready', async () => {
      await user('a', 'a@technoedgels.com', 'r_sa', { active: false });
      await member('a', 'ok');
      expect(await status()).toMatchObject({ activeMembers: 1, activeAdministrators: 0, ready: false });
    });

    it('a REMOVED administrator member is not ready', async () => {
      await user('a', 'a@technoedgels.com', 'r_sa');
      await member('a', 'gone', 'REMOVED');
      expect(await status()).toMatchObject({ activeMembers: 0, activeAdministrators: 0, ready: false });
    });

    it('a non-administrator member is not ready, and a display roleLabel cannot make it ready', async () => {
      await user('a', 'a@technoedgels.com', 'r_em');
      await member('a', 'ok');
      await x(`UPDATE sales_crm_members SET "roleLabel" = 'SUPER ADMIN' WHERE "userId" = 'a'`);
      expect(await status()).toMatchObject({ activeMembers: 1, activeAdministrators: 0, ready: false });
    });

    it('a system-account administrator is not ready', async () => {
      await user('a', 'a@technoedgels.com', 'r_sa', { system: true });
      await member('a', 'ok');
      expect(await ready()).toBe(false);
    });

    it('zero members is not ready', async () => {
      await user('a', 'a@technoedgels.com', 'r_sa');
      expect(await status()).toEqual({ membershipTable: true, activeMembers: 0, activeAdministrators: 0, ready: false });
    });

    it('is read only: running it changes no row and no audit', async () => {
      await user('a', 'a@technoedgels.com', 'r_sa');
      await member('a', 'ok');
      const before = JSON.stringify(await members());
      await status();
      expect(JSON.stringify(await members())).toBe(before);
      expect(await audits()).toEqual([]);
    });

    it('the script exits non-zero with no valid administrator, exits zero with one, and prints no credentials or connection details', () => {
      const run = () => spawnSync(sh('npx'), ['ts-node', '--transpile-only', 'scripts/sales-crm-membership-readiness.ts'], {
        cwd: BACKEND, env: { ...process.env, DATABASE_URL: withSchema() }, encoding: 'utf8', shell: process.platform === 'win32',
      });
      const bad = run();
      expect(bad.status).toBe(1);
      expect(`${bad.stdout}${bad.stderr}`).toMatch(/NOT READY/);
      const secret = decodeURIComponent(url.password);
      const out = `${bad.stdout}${bad.stderr}`;
      if (secret) expect(out).not.toContain(secret);
      expect(out).not.toContain(url.hostname === 'localhost' ? 'postgresql://' : `${url.hostname}:${url.port}`);
      expect(out).not.toMatch(/postgres(ql)?:\/\//);
    });

    it('the script exits zero when a valid administrator member exists', async () => {
      await user('a', 'a@technoedgels.com', 'r_sa');
      await member('a', 'ok');
      const good = spawnSync(sh('npx'), ['ts-node', '--transpile-only', 'scripts/sales-crm-membership-readiness.ts'], {
        cwd: BACKEND, env: { ...process.env, DATABASE_URL: withSchema() }, encoding: 'utf8', shell: process.platform === 'win32',
      });
      expect(good.status).toBe(0);
      expect(good.stdout).toMatch(/"ready": true/);
    });
  });
});
