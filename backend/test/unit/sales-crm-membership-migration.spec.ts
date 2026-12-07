/**
 * Sales CRM membership: the corrective migration (20261121180000), the administrator transfer (20261125120000) and the readiness
 * script, run against a REAL database.
 *
 * The static tests always run. The database tests are opt-in: the caller states the local database explicitly (this suite, like every
 * suite here, never reads backend/.env on its own):
 *
 *   SALES_CRM_MIGRATION_TEST_DATABASE_URL=postgresql://...@127.0.0.1:5433/<local db> npx jest test/unit/sales-crm-membership-migration
 *
 * They are loopback-only and work in one throwaway schema (mig_test_*) that is created and dropped here: the application's
 * `public` schema and its `_prisma_migrations` table are never touched. The real migration files 160000 and 170000 create the
 * membership table; the real 180000 and 20261125120000 files are the ones under test. The PREVIOUS (Subrat) version of 180000 is
 * reconstructed from git history only to prove the forward path for a database where it had already succeeded. Passwords in the
 * seeded rows are placeholders, not credentials.
 *
 * 2026-11-25: guru.thanumoorthy@technoedgels.com replaced subrat@technoedgels.com as the approved administrator.
 */
import { spawnSync } from 'child_process';
import { readFileSync, existsSync, writeFileSync, mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { PrismaClient } from '@prisma/client';
import { readiness, safeReason } from '../../scripts/sales-crm-membership-readiness';
import { APPROVED_CRM_ADMINISTRATOR_EMAIL, TARGETS } from '../../scripts/sales-crm-membership-dry-run';

const BACKEND = resolve(__dirname, '../..');
const MIGRATIONS = join(BACKEND, 'prisma', 'migrations');
const FILE_160000 = join(MIGRATIONS, '20261121160000_sales_crm_membership', 'migration.sql');
const FILE_170000 = join(MIGRATIONS, '20261121170000_sales_crm_membership_operational_fields', 'migration.sql');
const FILE_180000 = join(MIGRATIONS, '20261121180000_sales_crm_membership_approved_only', 'migration.sql');
const FILE_TRANSFER = join(MIGRATIONS, '20261125120000_sales_crm_admin_transfer_to_guru', 'migration.sql');
const SQL_180000 = readFileSync(FILE_180000, 'utf8');
const SQL_TRANSFER = readFileSync(FILE_TRANSFER, 'utf8');
const GURU = 'guru.thanumoorthy@technoedgels.com';
const APPROVED_12 = [
  'gunjan.ranglani@technoedgels.com', 'harshal.tilekar@technoedgels.com', 'mitali.kamble@technoedgels.com',
  'sumedh.sadaphal@technoedgels.com', 'sushant.gire@technoedgels.com', 'tejas.kadam@technoedgels.com',
  'ajay.singh@technoedgels.com', 'krunal.mehta@technoedgels.com', 'snehal.p@technoedgels.com',
  'vaishnavi@technoedgels.com', 'pavan.lalwani@technoedgels.com', GURU,
];
const listedEmails = (sql: string) => [...new Set([...sql.matchAll(/'([a-z0-9.]+@technoedgels\.com)'/g)].map((m) => m[1]))];

describe('approved administrator policy (2026-11-25) — static guarantees', () => {
  it('the shared policy constant is Guru, lower-cased, and the approved list is still exactly 12 people without Subrat', () => {
    expect(APPROVED_CRM_ADMINISTRATOR_EMAIL).toBe(GURU);
    const emails = TARGETS.map((t) => t.email.toLowerCase());
    expect(emails).toHaveLength(12);
    expect(new Set(emails)).toEqual(new Set(APPROVED_12));
    expect(emails).not.toContain('subrat@technoedgels.com');
    expect(TARGETS.find((t) => t.email === GURU)).toMatchObject({ expectedRole: 'SUPER_ADMIN', crmDepartment: null, useApexName: true });
  });

  it('no current CRM tool defaults to Subrat as its audit actor', () => {
    for (const script of ['sales-crm-membership-reconcile.ts', 'sales-crm-access-profile-reconcile.ts', 'sales-crm-mitali-onboarding.ts', 'sales-crm-reactivate-runner.ts']) {
      const source = readFileSync(join(BACKEND, 'scripts', script), 'utf8');
      expect(source).toContain('const DEFAULT_ACTOR_EMAIL = APPROVED_CRM_ADMINISTRATOR_EMAIL;');
      expect(source).not.toMatch(/subrat@technoedgels\.com/i);
    }
  });

  it('the membership and access-profile reconciliations run only against loopback or the explicitly approved non-production host', () => {
    for (const script of ['sales-crm-membership-reconcile.ts', 'sales-crm-access-profile-reconcile.ts']) {
      const main = readFileSync(join(BACKEND, 'scripts', script), 'utf8').split('async function main()')[1] ?? '';
      expect(main).toContain("assertReconcileTarget(process.env.DATABASE_URL ?? '')");
    }
  });
});

describe('180000 and 20261125120000 — static guarantees', () => {
  it.each([['180000', SQL_180000], ['20261125120000', SQL_TRANSFER]])('%s lists exactly the 12 approved emails (Guru, not Subrat) in both the removal and the final assertion', (_n, sql) => {
    expect(new Set(listedEmails(sql.replace(/^--.*$/gm, '')))).toEqual(new Set(APPROVED_12));
    expect(sql.replace(/^--.*$/gm, '')).not.toMatch(/subrat/i);
    expect(sql.split(`'${GURU}'`).length - 1).toBeGreaterThanOrEqual(5); // list, final list, count, lookup, final admin check
  });

  it.each([['180000', SQL_180000], ['20261125120000', SQL_TRANSFER]])('%s: the empty-database skip counts NON-SYSTEM users only, in both the skip and the final assertion', (_n, sql) => {
    expect(sql).toMatch(/IF NOT EXISTS \(SELECT 1 FROM "users" WHERE "isSystemAccount" = false\) THEN\s+RETURN;/);
    expect(sql).toMatch(/IF EXISTS \(SELECT 1 FROM "users" WHERE "isSystemAccount" = false\) AND NOT EXISTS \(/);
    expect(sql).not.toMatch(/SELECT 1 FROM "users"\)/); // never "any user at all"
  });

  it.each([['180000', SQL_180000], ['20261125120000', SQL_TRANSFER]])('%s: every administrator validation is mandatory once any non-system user exists', (_n, sql) => {
    for (const message of [
      `Expected exactly one account for ${GURU} (case-insensitive)`,
      'The approved administrator account is not active',
      'The approved administrator account is a system account',
      'The approved administrator account is not SUPER_ADMIN',
      'The approved administrator does not have an ACTIVE membership',
    ]) expect(sql).toContain(message);
  });

  it.each([['180000', SQL_180000], ['20261125120000', SQL_TRANSFER]])('%s: removal transitions to REMOVED, never deletes, and never hardcodes a display name', (_n, sql) => {
    expect(sql).not.toMatch(/DELETE\s+FROM\s+"sales_crm_members"/i);
    expect(sql).not.toMatch(/TRUNCATE|DROP\s+TABLE|UPDATE\s+"users"|INSERT\s+INTO\s+"users"/i);
    expect(sql).toMatch(/SET "state" = 'REMOVED'/);
    expect(sql).not.toContain('Subrat Admin');
    expect(sql).toMatch(/'ACTIVE', NULL, 'Approved administrator/);
  });

  it('160000 (already applied on the local clone and on staging) is the file Prisma recorded: it must not have been edited', () => {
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
  it('requires an active, non-system ADMIN or SUPER_ADMIN with an ACTIVE membership, and the approved administrator', () => {
    expect(source).toMatch(/m\.state = 'ACTIVE'/);
    expect(source).toMatch(/u\."isActive" AND NOT u\."isSystemAccount" AND r\.name IN \('ADMIN','SUPER_ADMIN'\)/);
    expect(source).toMatch(/WHERE lower\(u\.email\) = \$1`, APPROVED_CRM_ADMINISTRATOR_EMAIL/);
    expect(source).toContain('approved people have no ACTIVE Sales CRM membership');
  });
  it('failure output never carries a URL, host or credentials', () => {
    const text = safeReason(new Error('connect failed for postgresql://someuser:s3cret@db.example.com:5432/app\nmore detail'));
    expect(text).not.toMatch(/someuser|s3cret|db\.example\.com|postgresql:/);
    expect(text).toContain('[url]');
  });
});

// ── database-backed scenarios ──────────────────────────────────────────────

const ENABLED = Boolean(process.env.SALES_CRM_MIGRATION_TEST_DATABASE_URL);
const database = ENABLED ? describe : describe.skip;

function baseUrl(): URL {
  const url = new URL(process.env.SALES_CRM_MIGRATION_TEST_DATABASE_URL ?? '');
  if (!['127.0.0.1', 'localhost', '::1'].includes(url.hostname)) throw new Error('refusing: the migration tests are loopback-only');
  return url;
}

/** The previous (Subrat) 180000, exactly as it was committed before 2026-11-25, rebuilt from git for the case-B forward path. */
function previousSubratVersionOf180000(dir: string): string {
  const shown = spawnSync('git', ['show', 'ff7756431deed3210e24e97f7367a836dcead651:backend/prisma/migrations/20261121180000_sales_crm_membership_approved_only/migration.sql'], { cwd: BACKEND, encoding: 'utf8' });
  if (shown.status !== 0 || !shown.stdout.includes("'subrat@technoedgels.com'")) throw new Error('could not read the previous 180000 from git history');
  const file = join(dir, 'previous-180000.sql');
  writeFileSync(file, shown.stdout);
  return file;
}

database('180000, 20261125120000 and readiness against a real database (throwaway schema)', () => {
  jest.setTimeout(240_000);
  const schema = `mig_test_${process.pid}_${Date.now()}`;
  let url: URL;
  let prisma: PrismaClient;
  let scratch: string;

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
    scratch = mkdtempSync(join(tmpdir(), 'crm-mig-'));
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
    if (scratch) rmSync(scratch, { recursive: true, force: true });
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
    it.each([['180000', FILE_180000], ['20261125120000', FILE_TRANSFER]])('%s: a database with no users at all passes and creates nothing', async (_n, file) => {
      expect(execFile(file).ok).toBe(true);
      expect(await members()).toEqual([]);
      expect(await audits()).toEqual([]);
    });

    it('a database with ONLY system accounts is treated as empty: it passes, and a system member is moved to REMOVED', async () => {
      await user('sys', 'deleted-account@technoedgels.com', 'r_em', { system: true });
      await member('sys', 'Added by hand');
      expect(execFile(FILE_180000).ok).toBe(true);
      expect(await members()).toEqual([{ userId: 'sys', state: 'REMOVED', reason: 'Added by hand' }]);
    });

    it.each([['180000', FILE_180000], ['20261125120000', FILE_TRANSFER]])('%s: a populated database WITHOUT Guru fails, and changes nothing', async (_n, file) => {
      await user('u1', 'someone@technoedgels.com');
      await member('u1', 'Added by hand');
      const result = execFile(file);
      expect(result.ok).toBe(false);
      expect(result.output).toMatch(/Expected exactly one account for guru\.thanumoorthy@technoedgels\.com .* found 0/);
      expect(await members()).toEqual([{ userId: 'u1', state: 'ACTIVE', reason: 'Added by hand' }]); // atomic
      expect(await audits()).toEqual([]);
    });

    it('a system account plus one real user, still without Guru, is NOT empty and fails', async () => {
      await user('sys', 'deleted-account@technoedgels.com', 'r_em', { system: true });
      await user('u1', 'someone@technoedgels.com');
      const result = execFile(FILE_180000);
      expect(result.ok).toBe(false);
      expect(result.output).toMatch(/found 0/);
    });

    it('Subrat is no longer required: a populated database with a valid Guru and no Subrat account passes', async () => {
      await user('guru', GURU, 'r_sa');
      await user('u1', 'someone@technoedgels.com');
      expect(execFile(FILE_180000).ok).toBe(true);
      expect(execFile(FILE_TRANSFER).ok).toBe(true);
    });
  });

  describe('populated database with the approved administrator', () => {
    const seed = async () => {
      await user('guru', 'Guru.Thanumoorthy@TechnoEdgeLS.com', 'r_sa'); // stored spelling differs: matched case-insensitively
      await user('owner2', 'owner2@technoedgels.com', 'r_sa');
      await user('pavan', 'pavan.lalwani@technoedgels.com', 'r_ad');
      await user('emp', 'emp@technoedgels.com');
      await user('sys', 'deleted-account@technoedgels.com', 'r_em', { system: true });
      await member('guru', BOOTSTRAP);
      await member('owner2', BOOTSTRAP);
      await member('pavan', 'Approved CRM roster');
      await member('emp', 'Added by hand');
      await member('sys', 'Added by hand');
    };

    it('moves every non-approved ACTIVE member to REMOVED whatever the reason, keeps history, and keeps the approved ones unchanged', async () => {
      await seed();
      expect(execFile(FILE_180000).ok).toBe(true);
      expect(await members()).toEqual([
        { userId: 'emp', state: 'REMOVED', reason: 'Added by hand' },
        { userId: 'guru', state: 'ACTIVE', reason: BOOTSTRAP },
        { userId: 'owner2', state: 'REMOVED', reason: BOOTSTRAP },
        { userId: 'pavan', state: 'ACTIVE', reason: 'Approved CRM roster' },
        { userId: 'sys', state: 'REMOVED', reason: 'Added by hand' },
      ]);
      expect(await audits()).toEqual([
        { userId: 'emp', action: 'MEMBER_REMOVED' }, { userId: 'owner2', action: 'MEMBER_REMOVED' }, { userId: 'sys', action: 'MEMBER_REMOVED' },
      ]);
      const removed = await q(`SELECT "removedAt" IS NOT NULL AS stamped, "removalReason" AS why FROM sales_crm_members WHERE "userId" = 'emp'`);
      expect(removed[0]).toMatchObject({ stamped: true, why: expect.stringContaining('not on the approved') });
    });

    it('is idempotent: a second run of 180000, then 20261125120000, changes nothing and writes no audit rows', async () => {
      await seed();
      expect(execFile(FILE_180000).ok).toBe(true);
      const before = { members: await members(), audits: (await audits()).length };
      expect(execFile(FILE_180000).ok).toBe(true);
      expect(execFile(FILE_TRANSFER).ok).toBe(true);
      expect(await members()).toEqual(before.members);
      expect((await audits()).length).toBe(before.audits);
    });

    it('adds Guru as ACTIVE (with no display-name override) when there is no membership row, and reactivates a REMOVED one with an audit row', async () => {
      await user('guru', GURU, 'r_sa');
      await user('u1', 'someone@technoedgels.com');
      expect(execFile(FILE_180000).ok).toBe(true);
      expect((await q(`SELECT state::text AS s, "displayName" AS d FROM sales_crm_members WHERE "userId" = 'guru'`))[0]).toEqual({ s: 'ACTIVE', d: null });
      await x(`UPDATE sales_crm_members SET state = 'REMOVED', "removedAt" = now(), "removalReason" = 'x' WHERE "userId" = 'guru'`);
      expect(execFile(FILE_180000).ok).toBe(true);
      expect((await q(`SELECT state::text AS s, "removedAt" IS NULL AS clear FROM sales_crm_members WHERE "userId" = 'guru'`))[0]).toEqual({ s: 'ACTIVE', clear: true });
      expect((await audits()).map((a) => a.action)).toEqual(['MEMBER_ADDED', 'MEMBER_REACTIVATED'].sort());
      expect((await q(`SELECT count(*)::int AS n FROM sales_crm_members WHERE "userId" = 'guru'`))[0]).toEqual({ n: 1 }); // one row only
    });

    it.each([
      ['a duplicate account differing only by email case', async () => { await user('guru2', 'GURU.THANUMOORTHY@technoedgels.com', 'r_sa'); }, /found 2/],
      ['an inactive Guru', async () => { await x(`UPDATE users SET "isActive" = false WHERE id = 'guru'`); }, /not active/],
      ['a Guru who is not SUPER_ADMIN', async () => { await x(`UPDATE users SET "roleId" = 'r_ad' WHERE id = 'guru'`); }, /not SUPER_ADMIN/],
      ['a Guru who is a system account', async () => { await x(`UPDATE users SET "isSystemAccount" = true WHERE id = 'guru'`); }, /system account/],
    ])('%s fails both migrations and changes nothing', async (_name, mutate, message) => {
      await seed();
      await mutate();
      const before = await members();
      for (const file of [FILE_180000, FILE_TRANSFER]) {
        const result = execFile(file);
        expect(result.ok).toBe(false);
        expect(result.output).toMatch(message);
        expect(await members()).toEqual(before);
        expect(await audits()).toEqual([]);
      }
      expect((await q(`SELECT r.name FROM users u JOIN roles r ON r.id = u."roleId" WHERE u.id = 'guru'`))[0]).toBeDefined(); // no role was granted
    });
  });

  describe('case C: the staging failure of 2026-11-25 is recoverable', () => {
    it('the failed state (160000/170000 applied, old 180000 failed and rolled back) is completed by the corrected 180000', async () => {
      // As audited on staging: Guru (valid) and a test SUPER_ADMIN were bootstrapped by 160000; no Subrat account; no audit rows.
      await user('guru', GURU, 'r_sa');
      await user('test_sa', 'test.super-admin@apex-staging.example.com', 'r_sa');
      await user('guru_old', 'guru.thanumoorthy.old@technoedgels.com', 'r_em', { active: false });
      await user('harshal', 'harshal.tilekar@technoedgels.com');
      await member('guru', BOOTSTRAP);
      await member('test_sa', BOOTSTRAP);
      const old = previousSubratVersionOf180000(scratch);
      const failed = execFile(old);
      expect(failed.ok).toBe(false);
      expect(failed.output).toMatch(/Expected exactly one account for subrat@technoedgels\.com .* found 0/);
      expect(await members()).toEqual([{ userId: 'guru', state: 'ACTIVE', reason: BOOTSTRAP }, { userId: 'test_sa', state: 'ACTIVE', reason: BOOTSTRAP }]); // nothing persisted
      expect(await audits()).toEqual([]);

      expect(execFile(FILE_180000).ok).toBe(true); // what 'migrate resolve --rolled-back' + 'migrate deploy' runs
      expect(execFile(FILE_TRANSFER).ok).toBe(true);
      expect(await members()).toEqual([{ userId: 'guru', state: 'ACTIVE', reason: BOOTSTRAP }, { userId: 'test_sa', state: 'REMOVED', reason: BOOTSTRAP }]);
      expect(await audits()).toEqual([{ userId: 'test_sa', action: 'MEMBER_REMOVED' }]);
      expect((await readiness(prisma as any))).toMatchObject({ ready: true, approvedAdministrator: { email: GURU, accounts: 1, activeMember: true } });
    });
  });

  describe('case B: a database where the previous Subrat version of 180000 already succeeded', () => {
    it('20261125120000 reactivates Guru, removes Subrat with history and audit, leaves other approved members unchanged, and is idempotent', async () => {
      await user('subrat', 'subrat@technoedgels.com', 'r_sa');
      await user('guru', GURU, 'r_sa');
      await user('pavan', 'pavan.lalwani@technoedgels.com', 'r_ad');
      await user('emp', 'emp@technoedgels.com');
      await member('subrat', BOOTSTRAP);
      await member('guru', BOOTSTRAP);
      await member('pavan', 'Approved CRM roster');
      await member('emp', 'Added by hand');
      expect(execFile(previousSubratVersionOf180000(scratch)).ok).toBe(true); // the old migration succeeds here: Guru is REMOVED
      expect(await members()).toEqual([
        { userId: 'emp', state: 'REMOVED', reason: 'Added by hand' },
        { userId: 'guru', state: 'REMOVED', reason: BOOTSTRAP },
        { userId: 'pavan', state: 'ACTIVE', reason: 'Approved CRM roster' },
        { userId: 'subrat', state: 'ACTIVE', reason: BOOTSTRAP },
      ]);
      const auditsBefore = (await audits()).length;

      expect(execFile(FILE_TRANSFER).ok).toBe(true);
      const after = await q<{ userId: string; state: string; removalReason: string | null; displayName: string | null }>(`SELECT "userId", state::text AS state, "removalReason", "displayName" FROM sales_crm_members ORDER BY "userId"`);
      expect(after.find((m) => m.userId === 'guru')).toMatchObject({ state: 'ACTIVE', removalReason: null, displayName: null });
      expect(after.find((m) => m.userId === 'subrat')).toMatchObject({ state: 'REMOVED', removalReason: expect.stringContaining('transferred to Guru') });
      expect(after.find((m) => m.userId === 'pavan')).toMatchObject({ state: 'ACTIVE' });
      expect(after.find((m) => m.userId === 'emp')).toMatchObject({ state: 'REMOVED' });
      const newAudits = await q<{ userId: string; action: string; before: any }>(`SELECT "userId", action, "before" FROM sales_crm_access_audits WHERE id LIKE 'crmaud_xfer_%' ORDER BY "userId"`);
      expect(newAudits.map((a) => [a.userId, a.action])).toEqual([['guru', 'MEMBER_REACTIVATED'], ['subrat', 'MEMBER_REMOVED']]);
      expect(newAudits.find((a) => a.userId === 'subrat')!.before).toMatchObject({ state: 'ACTIVE', reason: BOOTSTRAP });
      expect((await audits()).length).toBe(auditsBefore + 2); // older audit rows kept

      const snapshot = { members: await members(), audits: (await audits()).length };
      expect(execFile(FILE_TRANSFER).ok).toBe(true);
      expect(await members()).toEqual(snapshot.members);
      expect((await audits()).length).toBe(snapshot.audits);
    });

    it('20261125120000 leaves an already-correct Guru membership exactly as it is', async () => {
      await user('guru', GURU, 'r_sa');
      await member('guru', 'Approved administrator (corrective migration)');
      const before = await q(`SELECT * FROM sales_crm_members`);
      expect(execFile(FILE_TRANSFER).ok).toBe(true);
      expect(await q(`SELECT * FROM sales_crm_members`)).toEqual(before);
      expect(await audits()).toEqual([]);
    });
  });

  describe('readiness (the real script SQL)', () => {
    const ready = async () => (await readiness(prisma as any)).ready;
    const status = async () => readiness(prisma as any);
    const notGuru = { email: GURU, accounts: 0, activeMember: false };

    it('Guru as an active SUPER_ADMIN with an ACTIVE membership is ready and is reported as the approved administrator', async () => {
      await user('g', 'Guru.Thanumoorthy@technoedgels.com', 'r_sa');
      await member('g', 'ok');
      expect(await status()).toEqual({ membershipTable: true, activeMembers: 1, activeAdministrators: 1, approvedAdministrator: { email: GURU, accounts: 1, activeMember: true }, approvedWithoutActiveMembership: APPROVED_12.filter((e) => e !== GURU).sort(), ready: true });
    });

    it('a different active administrator member without Guru is NOT ready (fail closed on the approved administrator)', async () => {
      await user('a', 'a@technoedgels.com', 'r_ad');
      await member('a', 'ok');
      expect(await status()).toEqual({ membershipTable: true, activeMembers: 1, activeAdministrators: 1, approvedAdministrator: notGuru, approvedWithoutActiveMembership: [...APPROVED_12].sort(), ready: false });
    });

    it.each([
      ['inactive', { active: false }, 'r_sa'],
      ['a system account', { system: true }, 'r_sa'],
      ['not SUPER_ADMIN', {}, 'r_ad'],
    ])('a Guru who is %s is not ready', async (_n, over, role) => {
      await user('g', GURU, role, over);
      await member('g', 'ok');
      await user('p', 'pavan.lalwani@technoedgels.com', 'r_ad');
      await member('p', 'ok');
      expect(await status()).toMatchObject({ approvedAdministrator: { accounts: 1, activeMember: false }, ready: false });
    });

    it('duplicate case-insensitive Guru accounts are not ready', async () => {
      await user('g', GURU, 'r_sa');
      await user('g2', 'GURU.THANUMOORTHY@technoedgels.com', 'r_sa');
      await member('g', 'ok');
      expect(await status()).toMatchObject({ approvedAdministrator: { accounts: 2, activeMember: false }, ready: false });
    });

    it('reports every approved person without an ACTIVE membership (the 2026-11-25 staging gap), and an all-covered list as empty', async () => {
      await user('g', GURU, 'r_sa');
      await member('g', 'ok');
      await user('h', 'Harshal.Tilekar@technoedgels.com');
      expect((await status()).approvedWithoutActiveMembership).toContain('harshal.tilekar@technoedgels.com');
      await member('h', 'ok');
      expect((await status()).approvedWithoutActiveMembership).not.toContain('harshal.tilekar@technoedgels.com');
      let n = 0;
      for (const email of APPROVED_12.filter((e) => e !== GURU && e !== 'harshal.tilekar@technoedgels.com')) { n += 1; await user(`p${n}`, email); await member(`p${n}`, 'ok'); }
      expect(await status()).toMatchObject({ approvedWithoutActiveMembership: [], ready: true });
    });

    it('a REMOVED Guru member is not ready', async () => {
      await user('g', GURU, 'r_sa');
      await member('g', 'gone', 'REMOVED');
      expect(await status()).toMatchObject({ activeMembers: 0, activeAdministrators: 0, ready: false });
    });

    it('a non-administrator member is not ready, and a display roleLabel cannot make it ready', async () => {
      await user('a', 'a@technoedgels.com', 'r_em');
      await member('a', 'ok');
      await x(`UPDATE sales_crm_members SET "roleLabel" = 'SUPER ADMIN' WHERE "userId" = 'a'`);
      expect(await status()).toMatchObject({ activeMembers: 1, activeAdministrators: 0, ready: false });
    });

    it('zero members is not ready', async () => {
      await user('g', GURU, 'r_sa');
      expect(await status()).toEqual({ membershipTable: true, activeMembers: 0, activeAdministrators: 0, approvedAdministrator: { email: GURU, accounts: 1, activeMember: false }, approvedWithoutActiveMembership: [...APPROVED_12].sort(), ready: false });
    });

    it('is read only: running it changes no row and no audit', async () => {
      await user('g', GURU, 'r_sa');
      await member('g', 'ok');
      const before = JSON.stringify(await members());
      await status();
      expect(JSON.stringify(await members())).toBe(before);
      expect(await audits()).toEqual([]);
      expect(await ready()).toBe(true);
    });

    it('the script exits non-zero with no valid administrator and prints no credentials or connection details', () => {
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

    it('the script exits zero when Guru is a valid administrator member', async () => {
      await user('g', GURU, 'r_sa');
      await member('g', 'ok');
      const good = spawnSync(sh('npx'), ['ts-node', '--transpile-only', 'scripts/sales-crm-membership-readiness.ts'], {
        cwd: BACKEND, env: { ...process.env, DATABASE_URL: withSchema() }, encoding: 'utf8', shell: process.platform === 'win32',
      });
      expect(good.status).toBe(0);
      expect(good.stdout).toMatch(/"ready": true/);
      expect(good.stdout).toContain(GURU);
    });
  });
});
