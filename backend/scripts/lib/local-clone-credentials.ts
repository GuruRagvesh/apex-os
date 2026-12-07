/**
 * Shared helpers for the Sales CRM LOCAL-CLONE temporary-credential tools. Local clone only; no production path exists here.
 *
 * Nothing in this file prints a password, hash, token or connection string.
 */
import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export const REQUIRED_HOST = '127.0.0.1';
export const REQUIRED_PORT = '5433';
export const REQUIRED_DB = 'apex_os_render_clone_20260928';

export const APPROVED_ACCOUNTS: ReadonlyArray<string> = [
  'guru.thanumoorthy@technoedgels.com', 'pavan.lalwani@technoedgels.com', 'krunal.mehta@technoedgels.com', 'tejas.kadam@technoedgels.com',
  'sumedh.sadaphal@technoedgels.com', 'ajay.singh@technoedgels.com', 'gunjan.ranglani@technoedgels.com', 'harshal.tilekar@technoedgels.com',
  'snehal.p@technoedgels.com', 'sushant.gire@technoedgels.com', 'vaishnavi@technoedgels.com', 'mitali.kamble@technoedgels.com',
];

const ALL = 'All modules';
const MANAGER = 'Dashboard, Leads, Requirements, Clients, Trainers, Deals, Database view, Analytics, Profile, Activity Logs';
const OWN = 'Function-based own-record access; no Deals, Analytics or Settings';
export const EXPECTED: Readonly<Record<string, { scope: string; modules: string }>> = {
  'guru.thanumoorthy@technoedgels.com': { scope: 'Company', modules: ALL },
  'pavan.lalwani@technoedgels.com': { scope: 'Company', modules: ALL },
  'krunal.mehta@technoedgels.com': { scope: 'Corporate Training', modules: MANAGER },
  'tejas.kadam@technoedgels.com': { scope: 'Sales & Delivery CRM only', modules: MANAGER },
  'sumedh.sadaphal@technoedgels.com': { scope: 'Sales & Delivery', modules: MANAGER },
  'ajay.singh@technoedgels.com': { scope: 'Own records', modules: OWN },
  'snehal.p@technoedgels.com': { scope: 'Own records', modules: OWN },
  'vaishnavi@technoedgels.com': { scope: 'Own records', modules: OWN },
  'sushant.gire@technoedgels.com': { scope: 'Own records + Delivery operations', modules: OWN },
  'gunjan.ranglani@technoedgels.com': { scope: 'Own records (Pre-Sales)', modules: 'Pre-Sales own-record access; no Trainers, Deals, Analytics or Settings unless another approved function grants it' },
  'harshal.tilekar@technoedgels.com': { scope: 'Own records (Pre-Sales)', modules: 'Pre-Sales own-record access; no Trainers, Deals, Analytics or Settings unless another approved function grants it' },
  'mitali.kamble@technoedgels.com': { scope: 'Own records (Pre-Sales)', modules: 'Pre-Sales own-record access; no Trainers, Deals, Analytics or Settings unless another approved function grants it' },
};

export const LOCAL_DIR = path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'ApexOS', 'sales-crm-local-test');
export const ROLLBACK_PATH = path.join(LOCAL_DIR, 'auth-rollback-20261124.dpapi');
export const BACKUP_DIR = path.join(LOCAL_DIR, 'backups');
export const CREDENTIALS_PATH = path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'Temp', 'sales-crm-local-test-credentials-20261124.csv');

export interface DbTarget { url: string; host: string; port: string; database: string; user: string; password: string }

/** Reads ONLY backend/.env (never .env.local, which points at a different database) and returns the parsed target. */
export function loadTarget(): DbTarget {
  const envFile = path.join(__dirname, '..', '..', '.env');
  const line = fs.readFileSync(envFile, 'utf8').split(/\r?\n/).find((l) => /^\s*DATABASE_URL\s*=/.test(l));
  if (!line) throw new Error('DATABASE_URL is missing from backend/.env; refusing.');
  const raw = line.split('=').slice(1).join('=').trim().replace(/^['"]|['"]$/g, '');
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error('DATABASE_URL is unreadable; refusing.'); }
  const target: DbTarget = { url: raw, host: u.hostname, port: u.port, database: decodeURIComponent(u.pathname.replace(/^\//, '')), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password) };
  assertExactClone(target);
  return target;
}

export function assertExactClone(t: Pick<DbTarget, 'host' | 'port' | 'database'>): void {
  if (t.host !== REQUIRED_HOST || t.port !== REQUIRED_PORT || t.database !== REQUIRED_DB) {
    throw new Error(`Refusing: the database is not exactly ${REQUIRED_HOST}:${REQUIRED_PORT}/${REQUIRED_DB}.`);
  }
}

/** Live check on the open connection: the server itself must agree with the URL. */
export async function assertLiveIdentity(prisma: { $queryRawUnsafe: (q: string) => Promise<any> }): Promise<void> {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database() AS db, inet_server_port() AS port, host(inet_server_addr()) AS addr');
  const r = rows[0];
  if (r.db !== REQUIRED_DB || String(r.port) !== REQUIRED_PORT || !['127.0.0.1', '::1'].includes(String(r.addr))) {
    throw new Error('Refusing: the live connection does not match the exact loopback clone.');
  }
}

export function applyEnvForClone(t: DbTarget): void {
  process.env.DATABASE_URL = t.url;
  delete process.env.DIRECT_URL;
}

// ── Windows protection (DPAPI, current user) ─────────────────────────────────────────────────────────────────────────

function ps(script: string, stdin?: string): string {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { input: stdin, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error('A Windows protection step failed.');
  return r.stdout;
}

/** Data travels over stdin only, never as an argument. */
export function dpapiProtect(plain: string): string {
  return ps('Add-Type -AssemblyName System.Security; $i=[Console]::In.ReadToEnd(); $b=[Convert]::FromBase64String($i.Trim()); [Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::Protect($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser))', Buffer.from(plain, 'utf8').toString('base64')).trim();
}

export function dpapiUnprotect(cipherB64: string): string {
  const out = ps('Add-Type -AssemblyName System.Security; $i=[Console]::In.ReadToEnd(); $b=[Convert]::FromBase64String($i.Trim()); [Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::Unprotect($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser))', cipherB64).trim();
  return Buffer.from(out, 'base64').toString('utf8');
}

export function currentWindowsUser(): string {
  return `${process.env.USERDOMAIN ?? ''}\\${process.env.USERNAME ?? ''}`;
}

/** Remove inherited permissions and grant the current Windows user alone. Works for files and directories. */
export function lockToCurrentUser(target: string): void {
  const isDir = fs.statSync(target).isDirectory();
  execFileSync('icacls', [target, '/inheritance:r', '/grant:r', `${currentWindowsUser()}:${isDir ? '(OI)(CI)F' : 'F'}`], { stdio: 'ignore' });
}

/** True only when the ACL has no inheritance and the sole principal is the current user. */
export function aclIsPrivate(target: string): { private: boolean; principals: number; inherited: boolean } {
  const out = execFileSync('icacls', [target], { encoding: 'utf8' });
  const entries = out.split(/\r?\n/).map((l) => l.trim()).filter((l) => /:\(/.test(l)).map((l) => l.replace(`${target}`, '').trim());
  const me = currentWindowsUser().toLowerCase();
  const inherited = entries.some((e) => /\(I\)/.test(e));
  const principals = new Set(entries.map((e) => e.split(':(')[0].toLowerCase())).size;
  const onlyMe = entries.every((e) => e.split(':(')[0].toLowerCase() === me);
  return { private: onlyMe && !inherited && entries.length > 0, principals, inherited };
}

export function ensurePrivateDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
  lockToCurrentUser(dir);
}

/** Best-effort secure delete: overwrite with random bytes, flush, then unlink. */
export function secureDelete(file: string): boolean {
  if (!fs.existsSync(file)) return false;
  const size = fs.statSync(file).size;
  const fd = fs.openSync(file, 'r+');
  try { fs.writeSync(fd, require('crypto').randomBytes(Math.max(size, 1))); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.unlinkSync(file);
  return true;
}

// ── Backup ───────────────────────────────────────────────────────────────────────────────────────────────────────────

function pgBin(tool: string): string {
  for (const v of ['18', '17', '16']) {
    const p = `C:\\Program Files\\PostgreSQL\\${v}\\bin\\${tool}.exe`;
    if (fs.existsSync(p)) return p;
  }
  throw new Error(`${tool} was not found.`);
}

export async function takeVerifiedBackup(t: DbTarget, serverMajor: number): Promise<{ file: string; bytes: number; entries: number }> {
  assertExactClone(t);
  ensurePrivateDir(BACKUP_DIR);
  // pg_dump must be at least as new as the server.
  const bin = ['18', '17', '16'].map((v) => ({ v, p: `C:\\Program Files\\PostgreSQL\\${v}\\bin\\pg_dump.exe` })).find((c) => fs.existsSync(c.p) && Number(c.v) >= serverMajor);
  if (!bin) throw new Error('No pg_dump at least as new as the server was found.');
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const file = path.join(BACKUP_DIR, `apex_os_render_clone_20260928-pre-credentials-${stamp}.dump`);
  const env = { ...process.env, PGPASSWORD: t.password };
  execFileSync(bin.p, ['-h', t.host, '-p', t.port, '-U', t.user, '-d', t.database, '-Fc', '-f', file], { env, stdio: 'ignore' });
  const bytes = fs.statSync(file).size;
  const list = execFileSync(path.join(path.dirname(bin.p), 'pg_restore.exe'), ['--list', file], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const entries = list.split(/\r?\n/).filter((l) => l && !l.startsWith(';')).length;
  if (bytes < 1024 || entries < 10) throw new Error('The backup did not verify.');
  return { file, bytes, entries };
}

export { pgBin };
