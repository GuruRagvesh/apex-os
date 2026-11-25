/**
 * Sales CRM LOCAL-CLONE temporary test credentials for the 12 approved accounts.
 *
 *   npx ts-node --transpile-only scripts/sales-crm-local-test-credentials.ts            # password-free dry run (default)
 *   npx ts-node --transpile-only scripts/sales-crm-local-test-credentials.ts --apply    # backup, snapshot, reset, verify
 *
 * Safety:
 * - Runs only against exactly 127.0.0.1:5433/apex_os_render_clone_20260928, checked from backend/.env AND on the live connection.
 * - Prints no password, hash, token or connection detail. Passwords are generated in memory and written once to a private CSV.
 * - Writes through the canonical UsersService.resetPassword (bcrypt cost 10, revokes sessions, completes password setup). It never
 *   sends email: EmailService is replaced by a stub that throws if anything tries to use it.
 * - Never changes a role, department, designation, membership, access policy, active state or business record.
 */
import { randomBytes, randomInt } from 'crypto';
import * as fs from 'fs';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  APPROVED_ACCOUNTS, BACKUP_DIR, CREDENTIALS_PATH, EXPECTED, LOCAL_DIR, ROLLBACK_PATH, aclIsPrivate, applyEnvForClone, assertLiveIdentity, dpapiProtect,
  ensurePrivateDir, loadTarget, lockToCurrentUser, takeVerifiedBackup,
} from './lib/local-clone-credentials';

const ALPHA_U = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const ALPHA_L = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SPECIAL = '!@#$%*?-_=+';
const LENGTH = 20;

function generatePassword(): string {
  const all = ALPHA_U + ALPHA_L + DIGITS + SPECIAL;
  const pick = (s: string) => s[randomInt(s.length)];
  const chars = [pick(ALPHA_U), pick(ALPHA_L), pick(DIGITS), pick(SPECIAL)];
  while (chars.length < LENGTH) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) { const j = randomInt(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
}

const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;
const stripVolatile = (u: any) => { const { password, sessionsRevokedAt, updatedAt, lastActiveAt, mustChangePassword, passwordSetupRequired, ...rest } = u; return rest; };

async function tableCounts(prisma: any): Promise<Record<string, number>> {
  const tables: Array<{ tablename: string }> = await prisma.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname='public'`);
  const out: Record<string, number> = {};
  for (const { tablename } of tables) {
    if (!/^[a-zA-Z0-9_]+$/.test(tablename)) continue;
    const r = await prisma.$queryRawUnsafe(`SELECT count(*)::int AS c FROM "${tablename}"`);
    out[tablename] = r[0].c;
  }
  return out;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const unknown = process.argv.slice(2).filter((a) => a !== '--apply' && a !== '--dry-run');
  if (unknown.length) throw new Error('Unknown option refused.');

  const target = loadTarget();
  applyEnvForClone(target);
  process.env.JWT_SECRET = randomBytes(32).toString('hex'); // throwaway: tokens made during verification are meaningless elsewhere
  process.env.NODE_ENV = 'development';

  const { PrismaService } = await import('../src/prisma/prisma.service');
  const { UsersService } = await import('../src/modules/core/users/users.service');
  const { AuthService } = await import('../src/modules/core/auth/auth.service');
  const { EventLoggerService } = await import('../src/common/services/event-logger.service');
  const { SalesCrmAuthorizationService } = await import('../src/modules/business/sales-crm/access/sales-crm-authorization.service');
  const { publicEntitlement } = await import('../src/modules/business/sales-crm/access/sales-crm-entitlement');
  const { TVAService } = await import('../src/common/services/tva.service');

  const prisma = new PrismaService();
  await prisma.$connect();
  try {
    await assertLiveIdentity(prisma as any);
    console.log(`Database identity confirmed: ${target.host}:${target.port}/${target.database}`);

    // ── Match and gate ────────────────────────────────────────────────────────────────────────────────────────────────
    const users = await prisma.user.findMany({
      where: { email: { in: [...APPROVED_ACCOUNTS], mode: 'insensitive' } },
      include: { role: true, salesCrmMember: true, invitations: { where: { status: 'ACTIVE' }, select: { id: true } } },
    });
    const blockers: string[] = [];
    const byEmail = new Map<string, any[]>();
    for (const u of users) byEmail.set(u.email.toLowerCase(), [...(byEmail.get(u.email.toLowerCase()) ?? []), u]);
    if (users.length !== 12) blockers.push(`matched ${users.length} accounts, expected 12`);
    for (const [e, list] of byEmail) if (list.length > 1) blockers.push(`duplicate email ${e}`);
    for (const e of APPROVED_ACCOUNTS) if (!byEmail.has(e)) blockers.push(`missing ${e}`);
    for (const u of users) {
      if (!APPROVED_ACCOUNTS.includes(u.email.toLowerCase())) blockers.push(`unapproved target ${u.email}`);
      if (!u.isActive) blockers.push(`inactive: ${u.email}`);
      if ((u as any).isSystemAccount) blockers.push(`system account: ${u.email}`);
      if (!u.salesCrmMember || u.salesCrmMember.state !== 'ACTIVE') blockers.push(`not an ACTIVE CRM member: ${u.email}`);
    }
    console.log('\nDRY RUN (password-free):');
    console.log('email | role | active | CRM membership | credentials will be reset | setupRequired | mustChange');
    for (const e of APPROVED_ACCOUNTS) {
      const u = byEmail.get(e)?.[0];
      if (!u) { console.log(`${e} | - | - | - | NO`); continue; }
      console.log(`${u.email} | ${u.role.name} | ${u.isActive ? 'active' : 'INACTIVE'} | ${u.salesCrmMember?.state ?? 'NONE'} | ${apply ? 'YES' : 'yes (on --apply)'} | ${u.passwordSetupRequired} | ${u.mustChangePassword}`);
    }
    console.log(`matched=${users.length} blockers=${blockers.length}`);
    if (blockers.length) { blockers.forEach((b) => console.log(`BLOCKER: ${b}`)); throw new Error('Blockers present; nothing was written.'); }
    if (!apply) { console.log('\nDry run only. Re-run with --apply to proceed.'); return; }

    // ── Backup (before any write) ─────────────────────────────────────────────────────────────────────────────────────
    const ver: any[] = await prisma.$queryRawUnsafe(`SELECT current_setting('server_version_num')::int / 10000 AS major`);
    const backup = await takeVerifiedBackup(target, Number(ver[0].major));
    console.log(`Backup verified: ${backup.file} (${backup.bytes} bytes, ${backup.entries} catalogue entries)`);

    // ── Before snapshots ──────────────────────────────────────────────────────────────────────────────────────────────
    const beforeCounts = await tableCounts(prisma);
    const beforeProfile = new Map(users.map((u) => [u.id, JSON.stringify(stripVolatile((({ role, salesCrmMember, invitations, ...r }) => r)(u as any)))]));
    const beforeMembers = JSON.stringify(await prisma.salesCrmMember.findMany({ orderBy: { id: 'asc' } }));
    const beforeProfiles = JSON.stringify(await prisma.salesCrmAccessProfile.findMany({ orderBy: { id: 'asc' } }));

    ensurePrivateDir(LOCAL_DIR);
    const rollback = {
      version: 1, takenAt: new Date().toISOString(), database: target.database,
      users: users.map((u) => ({
        id: u.id, email: u.email, password: u.password, passwordSetupRequired: u.passwordSetupRequired, mustChangePassword: u.mustChangePassword,
        sessionsRevokedAt: u.sessionsRevokedAt ? u.sessionsRevokedAt.toISOString() : null, isActive: u.isActive,
        activeInvitationIds: u.invitations.map((i: any) => i.id),
      })),
    };
    fs.writeFileSync(ROLLBACK_PATH, dpapiProtect(JSON.stringify(rollback)), { mode: 0o600 });
    lockToCurrentUser(ROLLBACK_PATH);
    if (!aclIsPrivate(ROLLBACK_PATH).private) throw new Error('Rollback artifact ACL is not private; stopping before any credential change.');
    console.log(`Rollback artifact written (DPAPI, current user only): ${ROLLBACK_PATH}`);

    // ── Credential file (created and locked BEFORE passwords are written into it) ─────────────────────────────────────
    const passwords = new Map<string, string>();
    for (const u of users) passwords.set(u.id, generatePassword());
    if (new Set(passwords.values()).size !== 12) throw new Error('Password collision; aborting.');
    fs.writeFileSync(CREDENTIALS_PATH, '', { mode: 0o600 });
    lockToCurrentUser(CREDENTIALS_PATH);
    const rows = ['# LOCAL CLONE ONLY — DELETE AFTER MANUAL TESTING', ['Name', 'Email', 'Temporary Password', 'Apex Role', 'CRM Scope', 'Expected CRM Modules'].map(csvCell).join(',')];
    for (const e of APPROVED_ACCOUNTS) {
      const u = byEmail.get(e)![0];
      rows.push([u.name, u.email, passwords.get(u.id)!, u.role.name, EXPECTED[e].scope, EXPECTED[e].modules].map(csvCell).join(','));
    }
    fs.writeFileSync(CREDENTIALS_PATH, '﻿' + rows.join('\r\n') + '\r\n');
    const credAcl = aclIsPrivate(CREDENTIALS_PATH);
    if (!credAcl.private) throw new Error('Credential file ACL is not private; stopping before any credential change.');

    // ── Reset through the canonical service. EmailService throws if touched, so no message can leave. ─────────────────
    const forbidden = (name: string) => new Proxy({}, { get: (_t, p) => { throw new Error(`${name}.${String(p)} must not be used by this tool.`); } });
    const eventLogger = new EventLoggerService(prisma as any);
    const usersService = new (UsersService as any)(prisma, forbidden('AccessPolicyService'), eventLogger, forbidden('EmailService'), forbidden('BackupVaultService'));
    let reset = 0;
    for (const u of users) {
      await usersService.resetPassword(u.id, passwords.get(u.id)!);
      reset++;
    }
    console.log(`Passwords reset through UsersService.resetPassword: ${reset}`);

    // ── Verify: real login + /auth/me logic, tokens discarded immediately ─────────────────────────────────────────────
    const config = new ConfigService();
    const authService = new (AuthService as any)(prisma, new JwtService({}), config, eventLogger, forbidden('EmailService'), usersService);
    const authz = new (SalesCrmAuthorizationService as any)(prisma, new TVAService(config), forbidden('NotificationsService'), forbidden('EmailService'));
    let loginOk = 0; let meOk = 0;
    for (const u of users) {
      let token: string | undefined;
      try {
        const res = await authService.login({ email: u.email, password: passwords.get(u.id)! });
        token = res.accessToken; loginOk++;
        const me = await authService.getProfile(u.id);
        const ent = publicEntitlement(await authz.snapshot(u.id));
        const good = me.id === u.id && me.email === u.email && me.role?.name === u.role.name && (!u.designation?.trim() || me.position === u.designation.trim()) && ent.hasWorkspaceAccess === true;
        if (good) meOk++; else console.log(`ME MISMATCH: ${u.email}`);
        console.log(`  ${u.email}: login PASS | /auth/me ${good ? 'PASS' : 'FAIL'} | role=${me.role?.name} | position=${me.position ?? 'none'} | crm=${ent.status}/${ent.scope.level}`);
      } catch { console.log(`  ${u.email}: login FAIL`); }
      finally { token = undefined; }
    }
    console.log(`Login verification: ${loginOk}/12 passed; /auth/me: ${meOk}/12 passed. Tokens discarded.`);

    // ── Change report ─────────────────────────────────────────────────────────────────────────────────────────────────
    const after = await prisma.user.findMany({ where: { id: { in: users.map((u) => u.id) } }, include: { role: true } });
    let credChanged = 0; let profileChanged = 0;
    for (const a of after) {
      const b = users.find((u) => u.id === a.id)!;
      if (a.password !== b.password) credChanged++;
      if (JSON.stringify(stripVolatile((({ role, ...r }) => r)(a as any))) !== beforeProfile.get(a.id)) profileChanged++;
    }
    const afterMembers = JSON.stringify(await prisma.salesCrmMember.findMany({ orderBy: { id: 'asc' } }));
    const afterProfiles = JSON.stringify(await prisma.salesCrmAccessProfile.findMany({ orderBy: { id: 'asc' } }));
    const afterCounts = await tableCounts(prisma);
    const diffs = Object.keys(afterCounts).filter((t) => afterCounts[t] !== beforeCounts[t]).map((t) => `${t}: ${beforeCounts[t]} -> ${afterCounts[t]}`);
    console.log(`\nCredential records changed: ${credChanged} (expected 12)`);
    console.log(`Accounts with a non-authentication profile change: ${profileChanged} (expected 0)`);
    console.log(`CRM membership rows unchanged: ${beforeMembers === afterMembers}; CRM access profiles unchanged: ${beforeProfiles === afterProfiles}`);
    console.log(`Row-count differences (expected authentication/audit writes only): ${diffs.length ? diffs.join('; ') : 'none'}`);
    console.log(`Credential file: ${CREDENTIALS_PATH} (${fs.statSync(CREDENTIALS_PATH).size} bytes) ACL private=${credAcl.private}`);
    console.log(`Backup dir: ${BACKUP_DIR}`);
    if (credChanged !== 12 || profileChanged !== 0 || loginOk !== 12 || meOk !== 12) { process.exitCode = 2; console.log('RESULT: ATTENTION NEEDED'); } else console.log('RESULT: OK');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => { console.error(`ERROR: ${e?.message ?? 'failed'}`); process.exit(1); });
