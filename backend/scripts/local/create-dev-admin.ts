/**
 * Local-only: create ONE isolated development administrator.
 *
 * - Refuses NODE_ENV/APP_ENV=production and any DATABASE_URL whose host is not
 *   127.0.0.1 / localhost / ::1.
 * - Password comes from DEV_ADMIN_PASSWORD (never hardcoded, never logged).
 * - Upserts the six RBAC roles (same names/levels as prisma/seed-test-users.ts)
 *   and creates or updates a single user. Touches no other table.
 *
 * Usage (PowerShell):
 *   $env:DEV_ADMIN_EMAIL="you@apex.local"; $env:DEV_ADMIN_PASSWORD="<16+ chars>"
 *   npx ts-node --transpile-only scripts/local/create-dev-admin.ts
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

function fail(msg: string): never {
  console.error(`BLOCKED: ${msg}`);
  process.exit(1);
}

const env = (process.env.NODE_ENV || '').toLowerCase();
const appEnv = (process.env.APP_ENV || '').toLowerCase();
if (env === 'production' || appEnv === 'production' || appEnv === 'staging') {
  fail(`NODE_ENV=${env || '-'} APP_ENV=${appEnv || '-'}; this script is local-development only.`);
}

const url = process.env.DATABASE_URL || fail('DATABASE_URL is not set.');
let host: string;
let dbName: string;
try {
  const u = new URL(url);
  host = u.hostname.replace(/^\[|\]$/g, '');
  dbName = u.pathname.replace(/^\//, '');
} catch {
  fail('DATABASE_URL is not a valid URL.');
}
if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
  fail(`database host "${host}" is not loopback.`);
}

const email = (process.env.DEV_ADMIN_EMAIL || '').trim().toLowerCase();
const name = process.env.DEV_ADMIN_NAME || 'Local Dev Admin';
const password = process.env.DEV_ADMIN_PASSWORD || '';
if (!/^[^@\s]+@apex\.local$/.test(email)) fail('DEV_ADMIN_EMAIL must be an @apex.local address.');
if (password.length < 16 || password.length > 128) fail('DEV_ADMIN_PASSWORD must be 16-128 characters.');

const ROLES = [
  { name: 'SUPER_ADMIN', level: 0, description: 'Super administrator' },
  { name: 'ADMIN', level: 1, description: 'Administrator' },
  { name: 'MANAGER', level: 2, description: 'Manager' },
  { name: 'TEAM_LEAD', level: 3, description: 'Team Lead' },
  { name: 'EMPLOYEE', level: 4, description: 'Employee' },
  { name: 'INTERN', level: 5, description: 'Intern' },
];

async function main() {
  const prisma = new PrismaClient();
  try {
    console.log(`Target: ${host} / ${dbName}`);
    for (const r of ROLES) {
      await prisma.role.upsert({ where: { name: r.name }, update: {}, create: r });
    }
    const role = await prisma.role.findUniqueOrThrow({ where: { name: 'SUPER_ADMIN' } });
    const hashed = await bcrypt.hash(password, 12);
    const user = await prisma.user.upsert({
      where: { email },
      update: { password: hashed, isActive: true, roleId: role.id, mustChangePassword: false, sessionsRevokedAt: new Date() },
      create: { email, name, password: hashed, roleId: role.id, isActive: true, mustChangePassword: false, organizationParticipation: 'ACCESS_ONLY' },
    });
    console.log(`OK: roles ensured (${ROLES.length}); admin ${user.email} ready (role SUPER_ADMIN).`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
