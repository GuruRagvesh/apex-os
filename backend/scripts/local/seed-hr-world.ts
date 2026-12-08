/**
 * Local-only: a synthetic "HR world" so every HR Management screen (People,
 * Attendance, Assets analytics / register / requests / forms / item story)
 * and My assets has realistic data on a throwaway local database.
 *
 * EVERYTHING HERE IS INVENTED. Names are made-up first name + generic surname
 * ("Emery Test"), every email is @integration.invalid, employee IDs are SYN-nnn,
 * brands, vendors, carriers and phone "numbers" are fictional placeholders.
 *
 * Safety
 *  - Refuses NODE_ENV=production, APP_ENV=production/staging, any DATABASE_URL
 *    whose host is not 127.0.0.1 / localhost / ::1, and any database name that
 *    looks like prod or staging (guards copied from create-dev-admin.ts).
 *  - Refuses unless the database holds ONLY synthetic users (every user is
 *    @integration.invalid or a system account): a seed-only world.
 *  - Dry run by default (prints what it would create). Writes only with --write.
 *  - Password for the login users comes from SEED_PASSWORD (12-128 chars,
 *    never logged, bcryptjs cost 12). Other people get an unknowable password.
 *  - Prints counts only, never personal data.
 *
 * Idempotent: with --write it first TRUNCATEs (CASCADE) every table that
 * references users plus the asset tables, deletes the synthetic users, its
 * departments and its "synthetic-*" policies, then recreates everything.
 * TRUNCATE is used on purpose: decided attendance corrections are audit
 * history that row-level DELETE refuses. Same input + same company day =
 * same data (seeded PRNG, every date relative to the company "today").
 *
 * What it creates
 *  - 6 roles (upsert), 6 departments, 46 people: super admin, admin, 2 HR,
 *    3 managers with teams (reporting lines, hierarchy, manager dept access),
 *    3 team leads with teams, employees, interns, 3 people with no department,
 *    4 leavers (exit completed, last working day set, inactive), 2 serving
 *    notice, 3 joiners scheduled within 30 days. Employment periods for all.
 *  - Login users (one per role): super.admin@, admin@, hr@ (EMPLOYEE + isHR),
 *    manager@, teamlead@, employee@, intern@ — all @integration.invalid.
 *  - Attendance: synthetic attendance / shift / leave / weekly-off / holiday
 *    policies (ACTIVE), one attendance profile per person, official
 *    daily_attendance rows + work_sessions for the last 4 full months and this
 *    month (present, late, half day, absent, leave, weekly off, holiday,
 *    missing punch needing review, a few days with no record), leave requests
 *    (approved / pending / rejected / cancelled) and attendance corrections
 *    (pending / approved and applied / rejected).
 *  - Assets: 9 asset types, 140 assets (owned and rented, rent missing on 2,
 *    cost missing on some, warranties some ending within 30 days, three
 *    entities), open and returned allocations (holders who left, expected
 *    returns due and overdue, two "check with HR"), repairs, rental payments,
 *    mobile subscriptions and recharges, asset requests of every kind at every
 *    stage (with their Help tickets), asset forms in every status with items,
 *    signatures (one saved for hr@) and signed copies, audit events.
 *    File rows (signatures, signed copies) point at two synthetic placeholder
 *    files written to the backend's local private store, so they open locally.
 *  - Feature flags ON: analytics.hrManagement(.people/.attendance/.assets),
 *    selfService.myAssets. assets.ticketHandlers = hr@, assets.issuers = hr@, admin@.
 *
 * Usage (bash, from backend/):
 *   export DATABASE_URL=postgresql://<user>@127.0.0.1:<port>/<local_db>?schema=public
 *   export SEED_PASSWORD="<12+ chars>"
 *   npx ts-node --transpile-only scripts/local/seed-hr-world.ts           # dry run
 *   npx ts-node --transpile-only scripts/local/seed-hr-world.ts --write   # apply
 */
import 'dotenv/config';
import { Prisma, PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { OFFICIAL_HOLIDAYS_2026 } from '../../src/modules/platform/attendance/calendar/official-holidays-2026';

// ── guards ────────────────────────────────────────────────────────────────────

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
if (!['127.0.0.1', 'localhost', '::1'].includes(host)) fail(`database host "${host}" is not loopback.`);
if (/prod|stag/i.test(dbName)) fail(`database name "${dbName}" looks like production or staging.`);

const WRITE = process.argv.includes('--write');
const password = process.env.SEED_PASSWORD || '';
if (password.length < 12 || password.length > 128) fail('SEED_PASSWORD must be set, 12-128 characters.');

// ── deterministic helpers ────────────────────────────────────────────────────

const DOMAIN = '@integration.invalid';
const TZ = 'Asia/Kolkata';
const IST_OFFSET_MIN = 330;

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261208);
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const chance = (p: number) => rnd() < p;
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
let idCounter = 0;
/** cuid-shaped, deterministic ids ("c" + 24 hex). */
const newId = () => `c${createHash('sha1').update(`apex-syn-${++idCounter}`).digest('hex').slice(0, 24)}`;
const hex = (s: string, n: number) => createHash('sha256').update(s).digest('hex').slice(0, n);

const companyToday = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const nowIstMinutes = (() => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  return Number(parts.find((p) => p.type === 'hour')!.value) * 60 + Number(parts.find((p) => p.type === 'minute')!.value);
})();
const TODAY = companyToday;
const addDays = (s: string, n: number) => new Date(Date.parse(`${s}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const addMonthsTo = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
/** A date-only column value (UTC midnight). */
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
/** An instant at a company (IST) wall-clock time; minutes from midnight. */
const istAt = (s: string, minutes: number) => new Date(Date.parse(`${s}T00:00:00Z`) + (minutes - IST_OFFSET_MIN) * 60000);
const hm = (h: number, m = 0) => h * 60 + m;
const dow = (s: string) => new Date(`${s}T00:00:00Z`).getUTCDay();
const maxS = (a: string, b: string) => (a > b ? a : b);
const minS = (a: string, b: string) => (a < b ? a : b);
const isWeeklyOff = (s: string) => {
  const w = dow(s);
  if (w === 0) return true;
  const nth = Math.ceil(Number(s.slice(8, 10)) / 7);
  return w === 6 && (nth === 2 || nth === 4);
};
const YESTERDAY = addDays(TODAY, -1);
const WINDOW_START = `${addMonthsTo(TODAY.slice(0, 7), -4)}-01`;
const HOLIDAYS = new Map(OFFICIAL_HOLIDAYS_2026.filter((h) => h.date >= WINDOW_START && h.date <= addDays(TODAY, 60)).map((h) => [h.date, h.name]));
const isHoliday = (s: string) => HOLIDAYS.has(s) && !isWeeklyOff(s);
const isWorkday = (s: string) => !isWeeklyOff(s) && !isHoliday(s);
/** The next working day on or after s. */
const nextWorkday = (s: string) => {
  let x = s;
  while (!isWorkday(x)) x = addDays(x, 1);
  return x;
};
const fyLabel = (s: string) => {
  const y = Number(s.slice(0, 4));
  const start = Number(s.slice(5, 7)) >= 4 ? y : y - 1;
  return `${start}-${start + 1}`;
};

// ── the people ───────────────────────────────────────────────────────────────

type RoleName = 'SUPER_ADMIN' | 'ADMIN' | 'MANAGER' | 'TEAM_LEAD' | 'EMPLOYEE' | 'INTERN';
type DeptKey = 'ENG' | 'SAL' | 'OPS' | 'HR' | 'FIN' | 'DES';
const DEPARTMENTS: Record<DeptKey, { name: string; description: string }> = {
  ENG: { name: 'Engineering', description: 'Synthetic department for local testing.' },
  SAL: { name: 'Sales', description: 'Synthetic department for local testing.' },
  OPS: { name: 'Operations', description: 'Synthetic department for local testing.' },
  HR: { name: 'Human Resources', description: 'Synthetic department for local testing.' },
  FIN: { name: 'Finance', description: 'Synthetic department for local testing.' },
  DES: { name: 'Design', description: 'Synthetic department for local testing.' },
};
const ROLES: Array<{ name: RoleName; level: number; description: string }> = [
  { name: 'SUPER_ADMIN', level: 0, description: 'Super administrator' },
  { name: 'ADMIN', level: 1, description: 'Administrator' },
  { name: 'MANAGER', level: 2, description: 'Manager' },
  { name: 'TEAM_LEAD', level: 3, description: 'Team Lead' },
  { name: 'EMPLOYEE', level: 4, description: 'Employee' },
  { name: 'INTERN', level: 5, description: 'Intern' },
];

interface PersonDef {
  key: string;
  name: string;
  email?: string;
  role: RoleName;
  dept: DeptKey | null;
  isHR?: boolean;
  designation: string;
  type?: string;
  gender: string | null;
  age: number;
  /** Days ago they joined; negative = joins in the future. */
  joined: number;
  /** Left this many days ago (last working day). */
  left?: number;
  /** Serving notice: last working day this many days ahead. */
  notice?: number;
  manager?: string;
  lead?: string;
}

const PEOPLE: PersonDef[] = [
  // login users, one per role
  { key: 'superadmin', name: 'Sam Example', email: `super.admin${DOMAIN}`, role: 'SUPER_ADMIN', dept: null, designation: 'Director', gender: 'Male', age: 48, joined: 1500 },
  { key: 'admin', name: 'Alex Example', email: `admin${DOMAIN}`, role: 'ADMIN', dept: null, designation: 'Administrator', gender: 'Female', age: 39, joined: 1300, manager: 'superadmin' },
  { key: 'hr', name: 'Harper Sample', email: `hr${DOMAIN}`, role: 'EMPLOYEE', dept: 'HR', isHR: true, designation: 'HR Executive', gender: 'Female', age: 31, joined: 900, manager: 'admin' },
  { key: 'manager', name: 'Morgan Demo', email: `manager${DOMAIN}`, role: 'MANAGER', dept: 'ENG', designation: 'Engineering Manager', gender: 'Male', age: 41, joined: 1200, manager: 'admin' },
  { key: 'teamlead', name: 'Taylor Demo', email: `teamlead${DOMAIN}`, role: 'TEAM_LEAD', dept: 'ENG', designation: 'Team Lead', gender: 'Female', age: 34, joined: 800, manager: 'manager' },
  { key: 'employee', name: 'Emery Test', email: `employee${DOMAIN}`, role: 'EMPLOYEE', dept: 'ENG', designation: 'Software Engineer', gender: 'Male', age: 28, joined: 700, manager: 'manager', lead: 'teamlead' },
  { key: 'intern', name: 'Indra Test', email: `intern${DOMAIN}`, role: 'INTERN', dept: 'ENG', designation: 'Engineering Intern', type: 'Intern', gender: 'Female', age: 21, joined: 75, manager: 'manager', lead: 'teamlead' },
  // Engineering
  { key: 'riya', name: 'Riya Sample', role: 'EMPLOYEE', dept: 'ENG', designation: 'Senior Engineer', gender: 'Female', age: 30, joined: 500, manager: 'manager', lead: 'teamlead' },
  { key: 'kiran', name: 'Kiran Example', role: 'EMPLOYEE', dept: 'ENG', designation: 'Software Engineer', gender: 'Male', age: 27, joined: 420, manager: 'manager', lead: 'teamlead' },
  { key: 'neel', name: 'Neel Mock', role: 'EMPLOYEE', dept: 'ENG', designation: 'QA Engineer', gender: 'Male', age: 26, joined: 300, manager: 'manager' },
  { key: 'kavya', name: 'Kavya Fixture', role: 'EMPLOYEE', dept: 'ENG', designation: 'Software Engineer', gender: 'Female', age: 24, joined: 150, manager: 'manager' },
  { key: 'rohan', name: 'Rohan Stub', role: 'EMPLOYEE', dept: 'ENG', designation: 'DevOps Engineer', gender: 'Male', age: 35, joined: 1000, manager: 'manager' },
  { key: 'zoya', name: 'Zoya Dummy', role: 'EMPLOYEE', dept: 'ENG', designation: 'Software Engineer', gender: 'Female', age: 23, joined: 40, manager: 'manager' },
  { key: 'ishaan', name: 'Ishaan Sample', role: 'INTERN', dept: 'ENG', designation: 'Engineering Intern', type: 'Intern', gender: 'Male', age: 22, joined: 60, manager: 'manager', lead: 'teamlead' },
  { key: 'omar', name: 'Omar Example', role: 'EMPLOYEE', dept: 'ENG', designation: 'Software Engineer', gender: 'Male', age: 29, joined: 900, left: 45, manager: 'manager' },
  { key: 'pooja', name: 'Pooja Mock', role: 'EMPLOYEE', dept: 'ENG', designation: 'Frontend Engineer', gender: 'Female', age: 27, joined: 600, notice: 12, manager: 'manager' },
  // Sales
  { key: 'vikram', name: 'Vikram Sample', role: 'MANAGER', dept: 'SAL', designation: 'Sales Manager', gender: 'Male', age: 43, joined: 1100, manager: 'admin' },
  { key: 'tara', name: 'Tara Example', role: 'TEAM_LEAD', dept: 'SAL', designation: 'Sales Team Lead', gender: 'Female', age: 33, joined: 700, manager: 'vikram' },
  { key: 'arjun', name: 'Arjun Demo', role: 'EMPLOYEE', dept: 'SAL', designation: 'Account Executive', gender: 'Male', age: 29, joined: 400, manager: 'vikram', lead: 'tara' },
  { key: 'meera', name: 'Meera Test', role: 'EMPLOYEE', dept: 'SAL', designation: 'Account Executive', gender: 'Female', age: 26, joined: 350, manager: 'vikram', lead: 'tara' },
  { key: 'nikhil', name: 'Nikhil Fixture', role: 'EMPLOYEE', dept: 'SAL', designation: 'Sales Associate', gender: 'Male', age: 25, joined: 200, manager: 'vikram', lead: 'tara' },
  { key: 'leela', name: 'Leela Stub', role: 'EMPLOYEE', dept: 'SAL', designation: 'Key Account Manager', gender: 'Female', age: 37, joined: 900, manager: 'vikram', lead: 'tara' },
  { key: 'farhan', name: 'Farhan Dummy', role: 'EMPLOYEE', dept: 'SAL', designation: 'Sales Associate', gender: 'Male', age: 24, joined: 120, manager: 'vikram', lead: 'tara' },
  { key: 'fatima', name: 'Fatima Sample', role: 'EMPLOYEE', dept: 'SAL', designation: 'Account Executive', gender: 'Female', age: 30, joined: 500, left: 100, manager: 'vikram' },
  { key: 'kabir', name: 'Kabir Example', role: 'EMPLOYEE', dept: 'SAL', designation: 'Sales Associate', gender: 'Male', age: 26, joined: 300, left: 20, manager: 'vikram' },
  { key: 'sneha', name: 'Sneha Demo', role: 'EMPLOYEE', dept: 'SAL', designation: 'Account Executive', gender: 'Female', age: 28, joined: 450, notice: 25, manager: 'vikram', lead: 'tara' },
  // Operations
  { key: 'aditya', name: 'Aditya Test', role: 'MANAGER', dept: 'OPS', designation: 'Operations Manager', gender: 'Male', age: 45, joined: 1400, manager: 'admin' },
  { key: 'diya', name: 'Diya Mock', role: 'EMPLOYEE', dept: 'OPS', designation: 'Operations Executive', gender: 'Female', age: 29, joined: 600, manager: 'aditya' },
  { key: 'gauri', name: 'Gauri Fixture', role: 'EMPLOYEE', dept: 'OPS', designation: 'Facilities Coordinator', gender: 'Female', age: 32, joined: 450, manager: 'aditya' },
  { key: 'hari', name: 'Hari Stub', role: 'EMPLOYEE', dept: 'OPS', designation: 'Field Executive', gender: 'Male', age: 27, joined: 250, manager: 'aditya' },
  { key: 'jaya', name: 'Jaya Dummy', role: 'EMPLOYEE', dept: 'OPS', designation: 'Operations Executive', gender: 'Female', age: 36, joined: 800, manager: 'aditya' },
  { key: 'lakshmi', name: 'Lakshmi Sample', role: 'EMPLOYEE', dept: 'OPS', designation: 'Field Executive', gender: 'Female', age: 31, joined: 700, left: 130, manager: 'aditya' },
  // HR, Finance, Design
  { key: 'manav', name: 'Manav Example', role: 'EMPLOYEE', dept: 'HR', isHR: true, designation: 'HR Manager', gender: 'Male', age: 38, joined: 500, manager: 'admin' },
  { key: 'nisha', name: 'Nisha Demo', role: 'EMPLOYEE', dept: 'HR', designation: 'HR Associate', gender: 'Female', age: 25, joined: 220, manager: 'admin' },
  { key: 'pranav', name: 'Pranav Test', role: 'EMPLOYEE', dept: 'FIN', designation: 'Finance Lead', gender: 'Male', age: 40, joined: 950, manager: 'admin' },
  { key: 'ritu', name: 'Ritu Mock', role: 'EMPLOYEE', dept: 'FIN', designation: 'Accountant', gender: 'Female', age: 29, joined: 380, manager: 'admin' },
  { key: 'sahil', name: 'Sahil Fixture', role: 'EMPLOYEE', dept: 'FIN', designation: 'Accounts Assistant', type: 'Contract', gender: 'Male', age: 24, joined: 180, manager: 'admin' },
  { key: 'tanvi', name: 'Tanvi Stub', role: 'TEAM_LEAD', dept: 'DES', designation: 'Design Lead', gender: 'Female', age: 33, joined: 650, manager: 'admin' },
  { key: 'uday', name: 'Uday Dummy', role: 'EMPLOYEE', dept: 'DES', designation: 'Product Designer', gender: 'Non-binary', age: 28, joined: 330, lead: 'tanvi' },
  { key: 'varun', name: 'Varun Sample', role: 'EMPLOYEE', dept: 'DES', designation: 'Visual Designer', gender: 'Male', age: 26, joined: 140, lead: 'tanvi' },
  { key: 'yash', name: 'Yash Example', role: 'INTERN', dept: 'DES', designation: 'Design Intern', type: 'Intern', gender: 'Male', age: 21, joined: 50, lead: 'tanvi' },
  // no department
  { key: 'anika', name: 'Anika Demo', role: 'EMPLOYEE', dept: null, designation: 'Executive Assistant', gender: null, age: 30, joined: 260 },
  { key: 'bhavna', name: 'Bhavna Test', role: 'EMPLOYEE', dept: null, designation: 'Office Assistant', type: 'Part-time', gender: 'Female', age: 44, joined: 90 },
  // joiners (start within the next 30 days)
  { key: 'chetan', name: 'Chetan Mock', role: 'EMPLOYEE', dept: 'ENG', designation: 'Software Engineer', gender: 'Male', age: 25, joined: -10, manager: 'manager' },
  { key: 'ela', name: 'Ela Fixture', role: 'EMPLOYEE', dept: 'SAL', designation: 'Account Executive', gender: 'Female', age: 27, joined: -18, manager: 'vikram' },
  { key: 'dhruv', name: 'Dhruv Stub', role: 'EMPLOYEE', dept: 'OPS', designation: 'Operations Executive', gender: 'Male', age: 30, joined: -27, manager: 'aditya' },
];

interface Person extends PersonDef {
  id: string;
  employeeCode: string;
  emailAddr: string;
  login: boolean;
  joining: string;
  lwd: string | null;
  joiner: boolean;
  leaver: boolean;
  serving: boolean;
  deptId: string | null;
  periodId: string;
}

// ── the plan (all in memory first) ───────────────────────────────────────────

const plan: Record<string, any[]> = {};
const add = (table: string, row: any) => {
  (plan[table] ??= []).push(row);
  return row;
};

const deptIds = Object.fromEntries(Object.keys(DEPARTMENTS).map((k) => [k, newId()])) as Record<DeptKey, string>;
for (const [k, v] of Object.entries(DEPARTMENTS)) add('department', { id: deptIds[k as DeptKey], name: v.name, description: v.description });

const people: Person[] = PEOPLE.map((p, i) => {
  const joining = addDays(TODAY, -p.joined);
  const lwd = p.left !== undefined ? addDays(TODAY, -p.left) : p.notice !== undefined ? addDays(TODAY, p.notice) : null;
  return {
    ...p,
    id: newId(),
    employeeCode: `SYN-${String(i + 1).padStart(3, '0')}`,
    emailAddr: p.email ?? `${p.name.toLowerCase().replace(/\s+/g, '.')}${DOMAIN}`,
    login: Boolean(p.email),
    joining,
    lwd,
    joiner: p.joined < 0,
    leaver: p.left !== undefined,
    serving: p.notice !== undefined,
    deptId: p.dept ? deptIds[p.dept] : null,
    periodId: newId(),
  };
});
const P = Object.fromEntries(people.map((p) => [p.key, p])) as Record<string, Person>;
const activeOn = (p: Person, s: string) => !p.joiner && p.joining <= s && (!p.lwd || p.lwd >= s);
const hrUser = P.hr;
const adminUser = P.admin;
const approverOf = (p: Person) => (p.manager ? P[p.manager] : p.lead ? P[p.lead] : P.admin.id === p.id ? P.superadmin : P.admin);

// Lifecycle: periods and exits.
for (const p of people) {
  add('employmentPeriod', {
    id: p.periodId, userId: p.id, startDate: d(p.joining), endDate: p.leaver ? d(p.lwd!) : null,
    startReason: 'NEW_HIRE', endReason: p.leaver ? 'RESIGNATION' : null,
    probationStatus: p.joiner || p.joined < 180 ? 'PROBATION' : 'CONFIRMED',
  });
  if (p.leaver || p.serving) {
    const lwd = p.lwd!;
    const resigned = addDays(lwd, -30);
    add('exitCase', {
      id: newId(), userId: p.id, employmentPeriodId: p.periodId, state: p.leaver ? 'COMPLETED' : 'NOTICE_RUNNING',
      resignedOn: d(resigned), noticeDays: 30, noticeSource: 'POLICY_CONFIRMED', lastWorkingDay: d(lwd),
      separationDueAt: istAt(addDays(lwd, 1), 0), createdById: adminUser.id, submittedById: adminUser.id,
      createdAt: istAt(resigned, hm(11)),
      ...(p.leaver ? { separatedAt: istAt(addDays(lwd, 1), hm(0, 5)), separatedById: adminUser.id } : {}),
    });
  }
}

// Organisation: department memberships, manager access, teams, hierarchy, reporting lines.
for (const p of people) if (p.deptId) add('userDepartmentMembership', { userId: p.id, departmentId: p.deptId, isPrimary: true, designation: p.designation, isDepartmentLead: p.role === 'MANAGER' });
for (const m of [P.manager, P.vikram, P.aditya]) add('managerDeptAccess', { managerId: m.id, departmentId: m.deptId, accessLevel: 'READ' });
const TEAMS = [
  { lead: 'teamlead', name: 'Platform', dept: 'ENG' as DeptKey },
  { lead: 'tara', name: 'Field Sales', dept: 'SAL' as DeptKey },
  { lead: 'tanvi', name: 'Studio', dept: 'DES' as DeptKey },
];
for (const t of TEAMS) {
  const teamId = newId();
  add('team', { id: teamId, name: t.name, departmentId: deptIds[t.dept], teamLeadId: P[t.lead].id, isActive: true });
  for (const m of people.filter((x) => x.lead === t.lead && !x.leaver)) add('teamMember', { teamId, userId: m.id, role: 'MEMBER' });
}
for (const p of people) {
  if (p.manager && !p.leaver) {
    add('hierarchyAssignment', { id: newId(), scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: p.id, assigneeUserId: P[p.manager].id, isPrimary: true, effectiveFrom: istAt(maxS(p.joining, addDays(TODAY, -400)), 0) });
    add('organizationReportingLine', { id: newId(), subjectUserId: p.id, supervisorId: P[p.manager].id, departmentId: p.deptId, scopeKey: 'PRIMARY' });
  }
  if (p.lead && !p.leaver) add('hierarchyAssignment', { id: newId(), scope: 'EMPLOYEE', role: 'TEAM_LEAD', subjectUserId: p.id, assigneeUserId: P[p.lead].id, isPrimary: true, effectiveFrom: istAt(maxS(p.joining, addDays(TODAY, -400)), 0) });
}

// Policies (status ACTIVE so the business calendar resolves them).
const policyFrom = istAt(addDays(WINDOW_START, -400), 0);
const attendancePolicyId = newId();
const shiftRegularId = newId();
const shiftLeadId = newId();
const weeklyOffId = newId();
const calendarId = newId();
const leavePolicyId = newId();
add('attendancePolicy', { id: attendancePolicyId, financialYear: fyLabel(TODAY), name: 'Synthetic Attendance Policy', policyKey: 'synthetic-attendance', version: 1, status: 'ACTIVE', isActive: true, effectiveFrom: policyFrom, approvedById: adminUser.id, approvedAt: policyFrom });
add('shiftPolicy', { id: shiftRegularId, attendancePolicyId, name: 'Synthetic Regular Shift', category: 'REGULAR_EMPLOYEE', startTime: '09:30', endTime: '18:30', graceMinutes: 60, minimumWorkingMinutes: 540, policyKey: 'synthetic-shift-regular', version: 1, status: 'ACTIVE', isActive: true, effectiveFrom: policyFrom });
add('shiftPolicy', { id: shiftLeadId, attendancePolicyId, name: 'Synthetic Team Leader Shift', category: 'TEAM_LEADER', startTime: '09:30', endTime: '18:30', graceMinutes: 60, minimumWorkingMinutes: 540, policyKey: 'synthetic-shift-lead', version: 1, status: 'ACTIVE', isActive: true, effectiveFrom: policyFrom });
add('weeklyOffPolicy', { id: weeklyOffId, name: 'Synthetic Weekly Off', everySunday: true, secondSaturday: true, fourthSaturday: true, isActive: true, effectiveFrom: policyFrom });
add('holidayCalendar', { id: calendarId, financialYear: fyLabel(TODAY), name: 'Synthetic Holiday Calendar', policyKey: 'synthetic-holidays', version: 1, status: 'ACTIVE', isActive: true, effectiveFrom: policyFrom });
const holidayIds = new Map<string, string>();
for (const [date, name] of HOLIDAYS) {
  const id = newId();
  holidayIds.set(date, id);
  add('holiday', { id, calendarId, date: d(date), name, isOptional: false });
}
add('leavePolicy', { id: leavePolicyId, financialYear: fyLabel(TODAY), name: 'Synthetic Leave Policy', policyKey: 'synthetic-leave', version: 1, status: 'ACTIVE', isActive: true, effectiveFrom: policyFrom, totalPaidLeaves: 14, combinedPoolTypes: ['CASUAL', 'SICK'] });

const profileOf = new Map<string, string>();
for (const p of people) {
  const id = newId();
  profileOf.set(p.id, id);
  const category = p.role === 'SUPER_ADMIN' ? 'MANAGEMENT_EXEMPT' : p.role === 'TEAM_LEAD' ? 'TEAM_LEADER' : 'REGULAR_EMPLOYEE';
  add('employeeAttendanceProfile', {
    id, userId: p.id, category, attendanceRequired: category !== 'MANAGEMENT_EXEMPT',
    assignedShiftId: category === 'TEAM_LEADER' ? shiftLeadId : shiftRegularId, assignedLeavePolicyId: leavePolicyId,
    assignedHolidayCalendarId: calendarId, assignedWeeklyOffPolicyId: weeklyOffId,
    reportingManagerId: p.manager ? P[p.manager].id : null, hrReviewerId: hrUser.id,
    effectiveFrom: istAt(p.joining, 0), updatedById: adminUser.id,
  });
}

// ── leave requests ───────────────────────────────────────────────────────────

interface LeaveM { id: string; userId: string; type: string; start: string; end: string; status: string; isHalfDay: boolean; days: string[] }
const leaves: LeaveM[] = [];
const booked = new Map<string, Set<string>>();
/** n working days from start (start itself moved to a working day). */
const workdaysFrom = (start: string, n: number) => {
  const out: string[] = [];
  let x = nextWorkday(start);
  while (out.length < n) {
    if (isWorkday(x)) out.push(x);
    x = addDays(x, 1);
  }
  return out;
};
function addLeave(p: Person, status: 'APPROVED' | 'PENDING' | 'REJECTED' | 'CANCELLED', start: string, len: number, opts: { type?: string; half?: boolean; stage?: string } = {}) {
  const days = workdaysFrom(start, opts.half ? 1 : len);
  const set = booked.get(p.id) ?? new Set<string>();
  if (days.some((x) => set.has(x))) return null;
  if (p.lwd && days[days.length - 1] > p.lwd) return null;
  if (days[0] < p.joining) return null;
  if (status !== 'CANCELLED' && status !== 'REJECTED') days.forEach((x) => set.add(x));
  booked.set(p.id, set);
  const type = opts.type ?? 'ANNUAL';
  const half = Boolean(opts.half);
  const approver = approverOf(p);
  const hrApprover = p.id === hrUser.id ? adminUser : hrUser;
  const first = days[0];
  const last = days[days.length - 1];
  const lead = Math.max(1, Math.min(12, daysBetween(addDays(TODAY, -130), first) - 1));
  const raisedDay = first <= TODAY ? addDays(first, -int(2, Math.min(10, lead + 1))) : addDays(TODAY, -int(0, 4));
  const raised = istAt(minS(raisedDay, TODAY), hm(10, int(0, 59)));
  const decided = new Date(Math.min(raised.getTime() + int(4, 40) * 3600000, Date.now() - 3600000));
  const count = half ? 0.5 : days.length;
  const id = newId();
  const row: any = {
    id, userId: p.id, type, startDate: d(first), endDate: d(last), reason: pick(['Family function', 'Personal work', 'Travel', 'Medical appointment', 'Rest day', 'Festival at home']),
    status, isHalfDay: half, halfDayType: half ? 'FIRST_HALF' : null, halfDaySession: half ? 'FIRST_HALF' : null,
    submissionMode: 'STANDARD', setupStatus: 'RESOLVED', isLateSubmission: false, createdAt: raised, updatedAt: decided > new Date() ? raised : decided,
  };
  if (status === 'APPROVED') {
    Object.assign(row, {
      approvalStage: 'COMPLETE', managerApprovedById: approver.id, managerApprovedAt: decided, hrApprovedById: hrApprover.id, hrApprovedAt: new Date(decided.getTime() + 3600000),
      approvedBy: hrApprover.id, approvedAt: new Date(decided.getTime() + 3600000),
      fundingOutcome: type === 'UNPAID' ? 'UNPAID' : 'PAID', paidDays: type === 'UNPAID' ? 0 : count, unpaidDays: type === 'UNPAID' ? count : 0,
    });
  } else if (status === 'PENDING') {
    const stage = opts.stage ?? (chance(0.5) ? 'MANAGER_REVIEW' : 'HR_REVIEW');
    Object.assign(row, { approvalStage: stage, ...(stage === 'HR_REVIEW' ? { managerApprovedById: approver.id, managerApprovedAt: new Date(raised.getTime() + 3 * 3600000) } : {}) });
  } else if (status === 'REJECTED') {
    Object.assign(row, { approvalStage: 'MANAGER_REVIEW', rejectedBy: approver.id, rejectedAt: decided, rejectionReason: pick(['Team release planned that week', 'Too many people away on these dates', 'Please pick other dates']) });
  } else {
    Object.assign(row, { approvalStage: 'MANAGER_REVIEW' });
  }
  add('leaveRequest', row);
  const m: LeaveM = { id, userId: p.id, type, start: first, end: last, status, isHalfDay: half, days };
  leaves.push(m);
  return m;
}
for (const p of people.filter((x) => !x.joiner)) {
  const from = maxS(WINDOW_START, addDays(p.joining, 7));
  const until = minS(addDays(YESTERDAY, -1), p.lwd ?? YESTERDAY);
  if (from < until) {
    const n = p.key === 'employee' ? 2 : int(1, 3);
    for (let i = 0; i < n; i++) {
      const start = addDays(from, int(0, Math.max(0, daysBetween(from, until))));
      const r = rnd();
      addLeave(p, 'APPROVED', start, int(1, 3), r < 0.1 ? { type: 'UNPAID' } : r < 0.2 ? { half: true } : r < 0.28 ? { type: 'SICK' } : {});
    }
  }
  if (!p.leaver && (chance(0.3) || ['employee', 'intern'].includes(p.key))) {
    addLeave(p, 'PENDING', addDays(TODAY, int(3, 20)), int(1, 2), { stage: p.key === 'employee' ? 'MANAGER_REVIEW' : p.key === 'intern' ? 'HR_REVIEW' : undefined });
  }
  if (chance(0.15) || p.key === 'employee') addLeave(p, 'REJECTED', p.leaver ? addDays(from, 10) : addDays(TODAY, int(-40, 15)), int(1, 2));
  if (chance(0.08)) addLeave(p, 'CANCELLED', addDays(TODAY, int(-30, 10)), 1);
}
// Two pending requests for days already gone (still waiting): the report holds those days.
addLeave(P.nikhil, 'PENDING', addDays(TODAY, -6), 1, { stage: 'MANAGER_REVIEW' });
addLeave(P.gauri, 'PENDING', addDays(TODAY, -4), 1, { stage: 'HR_REVIEW' });

// ── attendance: official days, work sessions, corrections ────────────────────

interface DayM { row: any; session: any | null; userId: string; date: string }
const days: DayM[] = [];
const leaveOn = (userId: string, date: string) => leaves.find((l) => l.userId === userId && l.days.includes(date) && (l.status === 'APPROVED' || l.status === 'PENDING'));
function workRow(p: Person, date: string, status: string, extra: any = {}) {
  return {
    id: newId(), userId: p.id, date: d(date), status, evaluationState: 'CALCULATED', evaluatorVersion: 1, evaluatedAt: istAt(addDays(date, 1), hm(1, 30)),
    employeeProfileId: profileOf.get(p.id), attendancePolicyId, attendancePolicyVersion: 1,
    shiftPolicyId: p.role === 'TEAM_LEAD' ? shiftLeadId : shiftRegularId, shiftPolicyVersion: 1,
    holidayCalendarId: calendarId, weeklyOffPolicyId: weeklyOffId, policyVersion: '1', exceptionFlags: [], workSessionIds: [], ...extra,
  };
}
function session(p: Person, date: string, inMin: number, outMin: number | null, breakMin: number) {
  const start = istAt(date, inMin);
  const end = outMin === null ? null : istAt(date, outMin);
  const total = outMin === null ? 0 : outMin - inMin;
  return {
    id: newId(), userId: p.id, date: d(date), loginAt: new Date(start.getTime() - int(1, 8) * 60000), startWorkAt: start, logoutAt: end,
    status: end ? 'LOGGED_OUT' : 'WORKING', totalLoggedMinutes: total, totalBreakMinutes: end ? breakMin : 0, totalWorkMinutes: end ? total - breakMin : 0,
    autoClosed: false, createdAt: start,
  };
}
const includeToday = nowIstMinutes >= hm(11);
for (const p of people.filter((x) => !x.joiner)) {
  const start = maxS(WINDOW_START, p.joining);
  const end = minS(includeToday ? TODAY : YESTERDAY, p.lwd ?? TODAY);
  for (let date = start; date <= end; date = addDays(date, 1)) {
    if (date === TODAY) {
      if (!isWorkday(date) || leaveOn(p.id, date) || chance(0.2)) continue;
      const inMin = hm(9, int(10, 70));
      const s = session(p, date, inMin, null, 0);
      days.push({ userId: p.id, date, session: s, row: workRow(p, date, inMin > hm(10, 30) ? 'LATE' : 'PRESENT', { punchInAt: s.startWorkAt, calculationReason: 'WORKDAY_IN_PROGRESS', lateMinutes: Math.max(0, inMin - hm(10, 30)), workSessionIds: [s.id] }) });
      continue;
    }
    if (isWeeklyOff(date)) {
      days.push({ userId: p.id, date, session: null, row: workRow(p, date, 'WEEKLY_OFF', { calculationReason: 'WEEKLY_OFF' }) });
      continue;
    }
    if (isHoliday(date)) {
      days.push({ userId: p.id, date, session: null, row: workRow(p, date, 'HOLIDAY', { calculationReason: 'HOLIDAY', holidayId: holidayIds.get(date) }) });
      continue;
    }
    const leave = leaveOn(p.id, date);
    if (leave && leave.status === 'PENDING') continue; // the day waits for the decision: no official result
    if (leave && leave.isHalfDay) {
      const inMin = hm(14, int(0, 25));
      const outMin = hm(18, int(30, 55));
      const s = session(p, date, inMin, outMin, 15);
      days.push({ userId: p.id, date, session: s, row: workRow(p, date, 'HALF_DAY', { calculationReason: 'APPROVED_HALF_DAY_LEAVE', leaveRequestId: leave.id, leaveDeducted: 0.5, punchInAt: s.startWorkAt, punchOutAt: s.logoutAt, workedMinutes: s.totalWorkMinutes, breakMinutes: 15, workSessionIds: [s.id] }) });
      continue;
    }
    if (leave) {
      const unpaid = leave.type === 'UNPAID';
      days.push({ userId: p.id, date, session: null, row: workRow(p, date, unpaid ? 'LWP' : 'LEAVE', { calculationReason: unpaid ? 'APPROVED_UNPAID_LEAVE' : 'APPROVED_PAID_LEAVE', leaveRequestId: leave.id, leaveDeducted: unpaid ? 0 : 1, lwpDeducted: unpaid ? 1 : 0 }) });
      continue;
    }
    const r = rnd();
    if (r < 0.015) continue; // no record at all: an unresolved day
    if (r < 0.04) {
      const inMin = hm(9, int(15, 60));
      const s = { ...session(p, date, inMin, null, 0), status: 'LOGGED_OUT', autoClosed: true, autoClosedAt: istAt(date, hm(23, 59)), closureReason: 'AUTO_CLOSED_END_OF_DAY' };
      days.push({ userId: p.id, date, session: s, row: workRow(p, date, 'MISSING_PUNCH', { evaluationState: 'NEEDS_REVIEW', calculationReason: 'MISSING_PUNCH_OUT', exceptionFlags: ['MISSING_PUNCH_OUT'], punchInAt: s.startWorkAt, workSessionIds: [s.id] }) });
      continue;
    }
    if (r < 0.055) {
      days.push({ userId: p.id, date, session: null, row: workRow(p, date, 'ABSENT', { calculationReason: 'NO_ATTENDANCE_EVIDENCE', exceptionFlags: ['NO_ATTENDANCE_EVIDENCE'] }) });
      continue;
    }
    if (r < 0.075) {
      const inMin = hm(9, int(30, 50));
      const outMin = hm(14, int(0, 20));
      const s = session(p, date, inMin, outMin, 10);
      days.push({ userId: p.id, date, session: s, row: workRow(p, date, 'HALF_DAY', { calculationReason: 'REFINED_HALF_DAY', punchInAt: s.startWorkAt, punchOutAt: s.logoutAt, workedMinutes: s.totalWorkMinutes, breakMinutes: 10, workSessionIds: [s.id] }) });
      continue;
    }
    const late = r > 0.88;
    const inMin = late ? hm(10, int(31, 75)) : hm(9, int(5, 75));
    const outMin = inMin + int(540, 600);
    const brk = int(40, 60);
    const s = session(p, date, inMin, outMin, brk);
    days.push({ userId: p.id, date, session: s, row: workRow(p, date, late ? 'LATE' : 'PRESENT', { calculationReason: late ? 'LATE_ARRIVAL' : 'PRESENT', punchInAt: s.startWorkAt, punchOutAt: s.logoutAt, workedMinutes: s.totalWorkMinutes, breakMinutes: brk, lateMinutes: late ? inMin - hm(10, 30) : 0, workSessionIds: [s.id] }) });
  }
}

// Corrections: pending on missing punches, approved (applied) and rejected ones.
const missingDays = days.filter((x) => x.row.status === 'MISSING_PUNCH');
const lateDays = days.filter((x) => x.row.status === 'LATE' && x.date < TODAY);
const decider = (p: Person) => (p.manager && P[p.manager].id !== p.id ? { u: P[p.manager], role: 'MANAGER', via: 'REPORTING_MANAGER' } : { u: hrUser.id === p.id ? adminUser : hrUser, role: hrUser.id === p.id ? 'ADMIN' : 'HR', via: hrUser.id === p.id ? 'ADMIN' : 'HR' });
const personById = new Map(people.map((p) => [p.id, p]));
function correction(day: DayM, kind: 'PENDING' | 'APPROVED' | 'REJECTED', requestType: 'MISSING_PUNCH' | 'LATE_CORRECTION') {
  const p = personById.get(day.userId)!;
  const raised = istAt(addDays(day.date, 1), hm(10, int(0, 50)));
  const inMin = requestType === 'LATE_CORRECTION' ? hm(9, int(30, 50)) : null;
  const row: any = {
    id: newId(), userId: p.id, date: d(day.date), requestType, policyCorrectionType: requestType === 'LATE_CORRECTION' ? 'LATE_ARRIVAL' : 'MISSING_PUNCH',
    reason: requestType === 'MISSING_PUNCH' ? 'Forgot to punch out at the end of the day.' : 'Was at a client meeting first thing; arrived on time at the site.',
    requestedPunchIn: inMin !== null ? istAt(day.date, inMin) : null,
    requestedPunchOut: requestType === 'MISSING_PUNCH' ? istAt(day.date, hm(18, int(35, 59))) : null,
    originalPunchIn: day.row.punchInAt ?? null, originalPunchOut: day.row.punchOutAt ?? null,
    status: kind === 'PENDING' ? 'PENDING' : kind, entrySource: 'EMPLOYEE_REQUEST', createdAt: raised, updatedAt: raised,
  };
  if (kind !== 'PENDING') {
    const who = decider(p);
    const decidedAt = new Date(raised.getTime() + int(3, 30) * 3600000);
    Object.assign(row, {
      decisionProtocolVersion: 1, decision: kind === 'APPROVED' ? 'APPROVE' : 'REJECT', decidedById: who.u.id, decidedByRole: who.role, decidedVia: who.via, decidedAt,
      decisionReason: kind === 'APPROVED' ? 'Confirmed with the team.' : 'No evidence for the requested time.', applicationStatus: kind === 'APPROVED' ? 'APPLIED' : 'NOT_REQUIRED',
      appliedAt: kind === 'APPROVED' ? decidedAt : null, updatedAt: decidedAt,
      ...(who.role === 'MANAGER' ? { managerApproverId: who.u.id, managerDecisionAt: decidedAt } : { hrApproverId: who.u.id, hrDecisionAt: decidedAt }),
    });
    if (kind === 'APPROVED') {
      // The official day carries the approved values.
      day.row.revision = 1;
      day.row.lastRegularizationId = row.id;
      day.row.evaluationState = 'CALCULATED';
      if (requestType === 'LATE_CORRECTION') {
        day.row.status = 'PRESENT';
        day.row.punchInAt = row.requestedPunchIn;
        day.row.lateMinutes = 0;
        day.row.calculationReason = 'REGULARIZATION_APPLIED';
      } else {
        day.row.status = 'PRESENT';
        day.row.punchOutAt = row.requestedPunchOut;
        day.row.exceptionFlags = [];
        day.row.calculationReason = 'REGULARIZATION_APPLIED';
        day.row.workedMinutes = Math.round((row.requestedPunchOut.getTime() - day.row.punchInAt.getTime()) / 60000) - 45;
        day.row.breakMinutes = 45;
      }
    }
  }
  add('attendanceRegularization', row);
}
const used = new Set<DayM>();
const take = (list: DayM[], who?: string) => {
  const x = list.find((y) => !used.has(y) && (!who || y.userId === who) && y.date < TODAY);
  if (x) used.add(x);
  return x;
};
// employee@ first, so the self-service views show both kinds.
{
  const e = P.employee.id;
  const m = take(missingDays, e) ?? take(missingDays);
  if (m) correction(m, 'PENDING', 'MISSING_PUNCH');
  const l = take(lateDays, e) ?? take(lateDays);
  if (l) correction(l, 'APPROVED', 'LATE_CORRECTION');
}
for (let i = 0; i < 7; i++) { const x = take(missingDays.slice(Math.floor(missingDays.length / 2))); if (x) correction(x, 'PENDING', 'MISSING_PUNCH'); }
for (let i = 0; i < 4; i++) { const x = take(missingDays); if (x) correction(x, 'APPROVED', 'MISSING_PUNCH'); }
for (let i = 0; i < 4; i++) { const x = take(lateDays); if (x) correction(x, 'APPROVED', 'LATE_CORRECTION'); }
for (let i = 0; i < 4; i++) { const x = take(lateDays); if (x) correction(x, 'REJECTED', 'LATE_CORRECTION'); }
for (const x of days) {
  add('dailyAttendance', x.row);
  if (x.session) add('workSession', x.session);
}

// ── assets ───────────────────────────────────────────────────────────────────

interface TypeDef { key: string; name: string; prefix: string; category: string; hasSpecs: boolean; count: number; models: Array<[string, string]>; cost: [number, number] | null; rent: [number, number] | null; rented: number; quota: number }
const TYPES: TypeDef[] = [
  { key: 'Laptop', name: 'Laptop', prefix: 'L', category: 'Computers', hasSpecs: true, count: 40, models: [['Nimbus', 'Nimbus Pro 14'], ['Orbit', 'Orbit Book 15'], ['Vertex', 'Vertex Air 13']], cost: [52000, 98000], rent: [2400, 4200], rented: 15, quota: 29 },
  { key: 'Monitor', name: 'Monitor', prefix: 'MON', category: 'Displays', hasSpecs: false, count: 22, models: [['Lumen', 'Lumen 24 FHD'], ['Lumen', 'Lumen 27 QHD'], ['Kestrel', 'Kestrel View 24']], cost: [8500, 23000], rent: [550, 950], rented: 7, quota: 15 },
  { key: 'Mobile phone', name: 'Mobile phone', prefix: 'PH', category: 'Phones', hasSpecs: false, count: 14, models: [['Pebble', 'Pebble X2'], ['Pebble', 'Pebble X3 Max'], ['Sola', 'Sola 5G']], cost: [14000, 46000], rent: null, rented: 0, quota: 9 },
  { key: 'SIM card', name: 'SIM card', prefix: 'SIM', category: 'Phones', hasSpecs: false, count: 10, models: [['Carrier A', 'Carrier A Postpaid'], ['Carrier B', 'Carrier B Postpaid']], cost: null, rent: null, rented: 0, quota: 8 },
  { key: 'Keyboard', name: 'Keyboard', prefix: 'KB', category: 'Accessories', hasSpecs: false, count: 14, models: [['Kestrel', 'Kestrel K2 Wireless'], ['Orbit', 'Orbit Type Pro']], cost: [800, 3600], rent: null, rented: 0, quota: 10 },
  { key: 'Mouse', name: 'Mouse', prefix: 'MS', category: 'Accessories', hasSpecs: false, count: 14, models: [['Kestrel', 'Kestrel M1'], ['Orbit', 'Orbit Glide']], cost: [400, 1900], rent: null, rented: 0, quota: 10 },
  { key: 'Headset', name: 'Headset', prefix: 'HS', category: 'Accessories', hasSpecs: false, count: 10, models: [['Echo', 'Echo Talk 300'], ['Echo', 'Echo Talk 500 ANC']], cost: [1500, 6200], rent: null, rented: 0, quota: 6 },
  { key: 'Docking station', name: 'Docking station', prefix: 'DK', category: 'Accessories', hasSpecs: false, count: 8, models: [['Vertex', 'Vertex Dock USB-C'], ['Nimbus', 'Nimbus Hub 8-in-1']], cost: [6000, 14500], rent: [450, 700], rented: 2, quota: 4 },
  { key: 'Office chair', name: 'Office chair', prefix: 'CH', category: 'Furniture', hasSpecs: false, count: 8, models: [['Comfort', 'Comfort Mesh Task'], ['Comfort', 'Comfort Ergo Plus']], cost: [7000, 16500], rent: [380, 700], rented: 4, quota: 4 },
];
const typeIds = Object.fromEntries(TYPES.map((t) => [t.key, newId()]));
for (const t of TYPES) add('assetType', { id: typeIds[t.key], name: t.name, codePrefix: t.prefix, category: t.category, hasSpecs: t.hasSpecs, isActive: true });

interface AssetM { [k: string]: any; id: string; type: TypeDef; code: string; acquired: string; status: string; ownership: string; brandModel: string }
const assets: AssetM[] = [];
const ENTITIES = ['Company', 'Company', 'Company', 'VRN', 'Dot & Dash'];
let serial = 0;
for (const t of TYPES) {
  const dates = Array.from({ length: t.count }, () => addDays(TODAY, -int(25, 1450))).sort();
  const rentedIdx = new Set(shuffle([...Array(t.count).keys()]).slice(0, t.rented));
  let noRentLeft = t.key === 'Laptop' || t.key === 'Monitor' ? 1 : 0;
  dates.forEach((acquired, i) => {
    const [brand, model] = pick(t.models);
    const rented = rentedIdx.has(i);
    let rent: number | null = null;
    if (rented && t.rent) {
      if (noRentLeft > 0 && i % 3 === 1) noRentLeft -= 1; // "Rent not recorded"
      else rent = Math.round(int(t.rent[0], t.rent[1]) / 50) * 50;
    }
    const cost = !rented && t.cost && chance(0.86) ? Math.round(int(t.cost[0], t.cost[1]) / 100) * 100 : null;
    const warrantyYears = t.key === 'SIM card' ? 0 : int(1, 3);
    const a: AssetM = {
      id: newId(), type: t, code: `${t.prefix}-${String(i + 1).padStart(2, '0')}`, acquired, status: 'AVAILABLE', ownership: rented ? 'RENTED' : 'OWNED',
      brand, model, brandModel: `${brand} ${model.replace(`${brand} `, '')}`.trim(), serial: `SYN-SN-${String(++serial).padStart(5, '0')}`,
      specs: t.hasSpecs ? { cpu: pick(['8-core 3.2 GHz', '10-core 3.6 GHz', '6-core 2.8 GHz']), ramGb: pick(['8', '16', '32']), storageGb: pick(['256', '512', '1024']) } : null,
      specification: t.hasSpecs ? null : null, vendor: rented ? pick(['Rental Vendor A', 'Rental Vendor B']) : pick(['Retail Vendor C', 'Retail Vendor D', 'Online Store E']),
      cost, rent, rentStartsOn: rented ? acquired : null, rentRenewsOn: null as string | null,
      warrantyEndsOn: !rented && warrantyYears ? addDays(acquired, 365 * warrantyYears) : null,
      condition: daysBetween(acquired, TODAY) < 120 ? 'NEW' : chance(0.8) ? 'GOOD' : 'FAIR', entity: pick(ENTITIES),
      missingSince: null, lastSeenNote: null, retiredAt: null, retiredById: null, retiredReason: null, vendorReturn: null, charger: t.key === 'Laptop',
      notes: null, createdAt: istAt(acquired, hm(11, int(0, 59))), updatedAt: istAt(acquired, hm(11, 30)),
    };
    if (rented) {
      // Yearly renewal: the next anniversary of the rent start.
      let renew = addDays(acquired, 365);
      while (renew <= TODAY) renew = addDays(renew, 365);
      a.rentRenewsOn = renew;
    }
    assets.push(a);
  });
}
// Warranties ending within 30 days on a few owned items.
for (const a of shuffle(assets.filter((x) => x.ownership === 'OWNED' && x.warrantyEndsOn)).slice(0, 5)) a.warrantyEndsOn = addDays(TODAY, int(3, 28));
// Rent renewals due within 30 days on two rented items.
for (const a of assets.filter((x) => x.ownership === 'RENTED').slice(0, 2)) a.rentRenewsOn = addDays(TODAY, int(5, 25));

const ofType = (k: string) => assets.filter((a) => a.type.key === k);
const oldestFree = (k: string, f: (a: AssetM) => boolean = () => true) => ofType(k).find((a) => a.status === 'AVAILABLE' && !a.reserved && f(a))!;

// Left the company (retired): oldest items of their type.
const retire = (k: string, status: string, reason: string, f?: (a: AssetM) => boolean) => {
  const a = oldestFree(k, f);
  const on = addDays(TODAY, -int(15, 200));
  Object.assign(a, { status, retiredAt: istAt(on, hm(16)), retiredById: pick([adminUser.id, hrUser.id]), retiredReason: reason, updatedAt: istAt(on, hm(16)) });
  if (status === 'RETURNED_TO_VENDOR') a.vendorReturn = on;
  a.retiredOn = on;
};
retire('Laptop', 'SCRAPPED', 'Motherboard failed; not worth repairing', (a) => a.ownership === 'OWNED');
retire('Monitor', 'SCRAPPED', 'Cracked panel', (a) => a.ownership === 'OWNED');
retire('Keyboard', 'SCRAPPED', 'Keys worn out');
retire('Headset', 'SCRAPPED', 'Broken headband');
retire('Laptop', 'SOLD', 'Sold to the departing employee', (a) => a.ownership === 'OWNED');
retire('Laptop', 'SOLD', 'Old stock sold in a lot', (a) => a.ownership === 'OWNED');
retire('Mobile phone', 'SOLD', 'Old phone sold');
retire('Mobile phone', 'LOST', 'Lost while travelling; police report filed');
retire('Mouse', 'LOST', 'Not found after the office move');
retire('Laptop', 'RETURNED_TO_VENDOR', 'Rental ended', (a) => a.ownership === 'RENTED');
retire('Monitor', 'RETURNED_TO_VENDOR', 'Rental ended', (a) => a.ownership === 'RENTED');
retire('Office chair', 'RETURNED_TO_VENDOR', 'Rental ended', (a) => a.ownership === 'RENTED');

// In repair: six items.
const repairAssets: AssetM[] = [];
for (const k of ['Laptop', 'Laptop', 'Laptop', 'Monitor', 'Headset', 'Mobile phone']) {
  const a = ofType(k).filter((x) => x.status === 'AVAILABLE').reverse()[int(0, 3)];
  a.status = 'IN_REPAIR';
  a.condition = 'DAMAGED';
  repairAssets.push(a);
}

// Allocations: explicit sets first, then round robin up to each type's quota.
interface AllocM { [k: string]: any; id: string; asset: AssetM; holder: Person; from: string; to: string | null; returned: boolean }
const allocations: AllocM[] = [];
const openOf = (p: Person) => allocations.filter((x) => x.holder.id === p.id && !x.returned);
const openForAsset = (a: AssetM) => allocations.find((x) => x.asset.id === a.id && !x.returned);
function allocate(p: Person, a: AssetM, from?: string, extra: Partial<AllocM> = {}) {
  const earliest = maxS(addDays(a.acquired, int(1, 10)), p.joining);
  const start = from ?? minS(addDays(earliest, int(0, 30)), YESTERDAY);
  const x: AllocM = { id: newId(), asset: a, holder: p, from: start, to: null, returned: false, workflowStatus: 'ACTIVE_ASSIGNMENT', conditionAtIssue: a.condition === 'NEW' ? 'NEW' : 'GOOD', ...extra };
  allocations.push(x);
  a.status = 'ALLOCATED';
  return x;
}
const freeOf = (k: string) => ofType(k).filter((a) => a.status === 'AVAILABLE' && !openForAsset(a));
function give(p: Person, k: string) {
  const a = freeOf(k)[0];
  if (!a) throw new Error(`No free ${k} left for the plan`);
  return allocate(p, a);
}
const EXPLICIT: Record<string, string[]> = {
  superadmin: ['Laptop'], admin: ['Laptop', 'Mobile phone'], hr: ['Laptop', 'Monitor', 'Headset'],
  manager: ['Laptop', 'Monitor', 'Mobile phone', 'SIM card', 'Docking station'], teamlead: ['Laptop', 'Monitor', 'Keyboard', 'Mouse'],
  employee: ['Laptop', 'Monitor', 'Keyboard', 'Headset', 'Mobile phone', 'SIM card'], intern: ['Laptop', 'Mouse'],
  kabir: ['Laptop', 'Mobile phone', 'SIM card'], lakshmi: ['Mobile phone', 'SIM card'], pooja: ['Laptop', 'Monitor'], sneha: ['Laptop', 'Mobile phone'],
  neel: ['Laptop'], rohan: ['Laptop'], riya: ['Laptop'], tara: ['Laptop', 'Monitor'], kiran: ['Laptop', 'Keyboard'], uday: ['Laptop'],
  leela: ['Laptop', 'Monitor'], pranav: ['Laptop'], jaya: ['Laptop', 'Mouse'], meera: ['Laptop'], nikhil: ['Laptop', 'Keyboard'],
  hari: ['Laptop', 'Keyboard', 'Mobile phone'], gauri: ['Laptop'], tanvi: ['Laptop', 'Headset'], ritu: ['Laptop', 'Mouse'], manav: ['Laptop'],
  arjun: ['Mobile phone', 'SIM card'], anika: ['Laptop'],
};
const HOLDERS = ['superadmin', 'admin', 'hr', 'manager', 'teamlead', 'employee', 'intern', 'riya', 'kiran', 'neel', 'kavya', 'rohan', 'zoya', 'ishaan', 'pooja',
  'vikram', 'tara', 'arjun', 'meera', 'nikhil', 'leela', 'farhan', 'sneha', 'aditya', 'diya', 'gauri', 'hari', 'jaya', 'manav', 'nisha', 'pranav', 'ritu',
  'tanvi', 'uday', 'varun', 'anika', 'kabir', 'lakshmi'].map((k) => P[k]);
for (const p of HOLDERS) for (const k of EXPLICIT[p.key] ?? []) give(p, k);
TYPES.forEach((t, ti) => {
  let left = t.quota - allocations.filter((x) => x.asset.type.key === t.key).length;
  let i = ti * 5;
  let idle = 0;
  while (left > 0 && idle < HOLDERS.length) {
    const p = HOLDERS[i % HOLDERS.length];
    i++;
    const has = openOf(p).some((x) => x.asset.type.key === t.key);
    const needsPhone = t.key === 'SIM card' && !openOf(p).some((x) => x.asset.type.key === 'Mobile phone');
    if (has || needsPhone || p.leaver || freeOf(t.key).length === 0) { idle++; continue; }
    give(p, t.key);
    left--;
    idle = 0;
  }
});
// Expected returns: due within 30 days, and overdue.
const firstOpen = (k: string, type?: string): AllocM => {
  const x = openOf(P[k]).find((y) => !type || y.asset.type.key === type);
  if (!x) throw new Error(`${k} holds no ${type ?? 'item'} in the plan`);
  return x;
};
firstOpen('intern', 'Laptop').to = addDays(TODAY, 20);
firstOpen('hari', 'Keyboard').to = addDays(TODAY, 9);
for (const x of openOf(P.pooja)) x.to = P.pooja.lwd;
for (const x of openOf(P.sneha)) x.to = P.sneha.lwd;
for (const x of openOf(P.kabir)) x.to = P.kabir.lwd;
for (const x of openOf(P.lakshmi)) x.to = P.lakshmi.lwd;
firstOpen('jaya', 'Laptop').to = addDays(TODAY, -6);
// Two unclear records HR must confirm.
for (const x of [firstOpen('pranav', 'Laptop'), firstOpen('manav', 'Laptop')]) {
  x.workflowStatus = 'CHECK_WITH_HR';
  x.remarks = 'The register and the handover sheet disagree; confirm with HR.';
}
// Damaged items still in use.
firstOpen('neel', 'Laptop').asset.condition = 'DAMAGED';
firstOpen('uday', 'Laptop').asset.condition = 'DAMAGED';
firstOpen('riya', 'Laptop').asset.condition = 'DAMAGED';

// ── audit trail helpers ──────────────────────────────────────────────────────

const audit = (actor: Person, entityType: string, entityId: string, action: string, at: Date, extra: { before?: any; after?: any; metadata?: any } = {}) =>
  add('assetAuditEvent', { id: newId(), actorId: actor.id, actorName: actor.name, entityType, entityId, action, createdAt: at, ...extra });

// Missing spare items and one found again.
for (const k of ['Mouse', 'Headset']) {
  const a = freeOf(k).reverse()[0];
  const since = addDays(TODAY, -int(10, 40));
  Object.assign(a, { missingSince: since, lastSeenNote: k === 'Mouse' ? 'Meeting room 2, after the quarterly review' : 'Spare cupboard, second floor' });
  audit(hrUser, 'ASSET', a.id, 'MARKED_MISSING', istAt(since, hm(17)), { after: { missingSince: since, lastSeenNote: a.lastSeenNote } });
}
{
  const a = freeOf('Docking station').reverse()[0];
  const since = addDays(TODAY, -70);
  audit(hrUser, 'ASSET', a.id, 'MARKED_MISSING', istAt(since, hm(17)), { after: { missingSince: since, lastSeenNote: 'Not on the desk after the move' } });
  audit(hrUser, 'ASSET', a.id, 'FOUND', istAt(addDays(since, 12), hm(12)), { after: { note: 'Found in the store room' } });
}
const spareDamaged = freeOf('Keyboard')[0];
spareDamaged.condition = 'DAMAGED';

// ── asset requests (with their Help tickets), forms, signatures ──────────────

let ticketNo = 0;
const NO_MANAGER = 'No manager, sent to HR';
const KIND_TYPE: Record<string, string> = { NEW: 'ASSET_REQUEST', RETURN: 'ASSET_RETURN', REPLACE: 'ASSET_REPLACEMENT', TRANSFER: 'GIVE_TO_COLLEAGUE', LOST: 'LOST_OR_STOLEN', REPAIR: 'ASSET_REPAIR' };
const MANAGER_KINDS = ['NEW', 'REPLACE', 'TRANSFER'];
const hours = (base: Date, h: number) => new Date(base.getTime() + h * 3600000);
let formNo = 0;
const ACK: Record<string, (n: string) => string> = {
  ASSIGN: (n) => `I, ${n}, confirm that the details above are correct and that I have received the asset(s) listed. I take responsibility for them, will use them responsibly, and will return them on resignation or termination.`,
  HANDOVER: (n) => `I, ${n}, confirm that the details above are correct and that I have handed over the asset(s) listed to the company.`,
};
// Real placeholder files in the backend's local private store (NODE_ENV=development
// uses it), so signature images and signed copies open locally. Synthetic bytes only:
// a 1x1 transparent PNG and a one-page empty PDF. Written only with --write.
const LOCAL_FILE_DIR = path.resolve(process.env.ATTENDANCE_PHOTO_LOCAL_DIR || path.resolve(process.cwd(), 'private', 'attendance-punch-photos'));
const SIG_FILE = '00000000-0000-4000-8000-00000000a51e.png';
const DOC_FILE = '00000000-0000-4000-8000-00000000d0c5.pdf';
const SIG_KEY = `local-private:${SIG_FILE}:${encodeURIComponent('image/png')}`;
const DOC_KEY = `local-private:${DOC_FILE}:${encodeURIComponent('application/pdf')}`;
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PDF_EMPTY = Buffer.from([
  '%PDF-1.4',
  '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj',
  'trailer<</Root 1 0 R>>',
  '%%EOF',
  '',
].join(String.fromCharCode(10)));
function writePlaceholderFiles() {
  fs.mkdirSync(LOCAL_FILE_DIR, { recursive: true });
  fs.writeFileSync(path.join(LOCAL_FILE_DIR, SIG_FILE), PNG_1X1);
  fs.writeFileSync(path.join(LOCAL_FILE_DIR, DOC_FILE), PDF_EMPTY);
}

interface FormSpec { purpose: 'ASSIGN' | 'HANDOVER'; status: string; recipient: Person; assets: AssetM[]; sentAt: Date; requestId?: string; allocs?: AllocM[] }
function makeForm(f: FormSpec) {
  const id = newId();
  const sentDay = f.sentAt.toISOString().slice(0, 10);
  const code = `AF-${sentDay.replace(/-/g, '')}-${hex(`form-${++formNo}`, 6).toUpperCase()}`;
  const p = f.recipient;
  const open = ['SENT', 'PRINTED', 'SIGNED_COPY_RECEIVED', 'SUBMITTED'].includes(f.status);
  const submittedAt = ['SUBMITTED', 'COMPLETED'].includes(f.status) ? hours(f.sentAt, 30) : null;
  const verifiedAt = f.status === 'COMPLETED' ? hours(f.sentAt, 52) : null;
  const signedAt = f.status === 'SIGNED_COPY_RECEIVED' ? hours(f.sentAt, 26) : submittedAt;
  const row: any = {
    id, formCode: code, purpose: f.purpose, scope: f.assets.length > 1 ? 'MULTIPLE' : 'SINGLE', status: f.status,
    recipientId: p.id, recipientName: p.name, recipientEmployeeCode: p.employeeCode, recipientEmail: p.emailAddr,
    recipientDepartment: p.dept ? DEPARTMENTS[p.dept].name : null, recipientDesignation: p.designation, recipientManager: p.manager ? P[p.manager].name : null,
    sentById: hrUser.id, sentByName: hrUser.name, sentAt: f.sentAt, emailSentAt: f.sentAt, reminderCount: f.status === 'SENT' && daysBetween(sentDay, TODAY) > 3 ? 1 : 0,
    assetRequestId: f.requestId ?? null, createdAt: f.sentAt, updatedAt: verifiedAt ?? submittedAt ?? f.sentAt,
  };
  if (row.reminderCount) row.lastReminderAt = hours(f.sentAt, 72);
  if (submittedAt) Object.assign(row, {
    submittedAt, acknowledgedAt: submittedAt, acknowledgementText: ACK[f.purpose](p.name),
    enteredName: p.name, enteredEmployeeCode: p.employeeCode, enteredDepartment: row.recipientDepartment, enteredDesignation: p.designation, enteredManager: row.recipientManager,
    issuedById: hrUser.id, issuedByName: hrUser.name, issuedDate: d(sentDay), signatureMethod: f.status === 'COMPLETED' ? 'DRAWN' : 'TICK_BOX', signedAt: submittedAt,
  });
  if (f.status === 'SIGNED_COPY_RECEIVED') Object.assign(row, { signatureMethod: 'UPLOADED_COPY', signedAt });
  if (verifiedAt) Object.assign(row, { verifiedById: hrUser.id, verifiedByName: hrUser.name, verifiedAt });
  if (f.status === 'CANCELLED') Object.assign(row, { cancelledById: hrUser.id, cancelledByName: hrUser.name, cancelledAt: hours(f.sentAt, 20), cancelReason: 'Sent to the wrong person; a new form follows.', updatedAt: hours(f.sentAt, 20) });
  add('assetForm', row);
  f.assets.forEach((a, i) => {
    const alloc = f.allocs?.[i] ?? null;
    const item: any = {
      id: newId(), formId: id, assetId: a.id, position: i + 1, active: open, assetTypeName: a.type.name, assetCode: a.code, brandModel: a.brandModel,
      serialNumber: a.serial, ownership: a.ownership, entityName: a.entity, issueDate: d(sentDay), conditionAtIssue: a.condition === 'DAMAGED' ? 'DAMAGED' : 'GOOD',
      chargerIncluded: a.charger, priorAssetStatus: f.purpose === 'ASSIGN' ? 'AVAILABLE' : 'ALLOCATED', allocationId: alloc?.id ?? null, createdAt: f.sentAt,
    };
    if (f.purpose === 'ASSIGN' && f.status === 'SUBMITTED') Object.assign(item, { response: 'RECEIVED', employeeCondition: 'GOOD', outcome: 'PENDING_REVIEW' });
    if (f.purpose === 'ASSIGN' && f.status === 'COMPLETED') Object.assign(item, { response: 'RECEIVED', employeeCondition: 'GOOD', outcome: 'ASSIGNED' });
    if (f.purpose === 'HANDOVER' && f.status === 'SUBMITTED') Object.assign(item, { response: 'HANDED_OVER', employeeCondition: 'GOOD', returnDate: d(submittedAt!.toISOString().slice(0, 10)) });
    if (f.purpose === 'HANDOVER' && f.status === 'COMPLETED') Object.assign(item, { response: 'HANDED_OVER', employeeCondition: a.condition === 'DAMAGED' ? 'DAMAGED' : 'GOOD', verifiedCondition: a.condition === 'DAMAGED' ? 'DAMAGED' : 'GOOD', returnDate: d(submittedAt!.toISOString().slice(0, 10)), outcome: 'RETURNED' });
    if (f.status === 'CANCELLED') item.outcome = 'CANCELLED';
    add('assetFormItem', item);
  });
  audit(hrUser, 'ASSET_FORM', id, 'SENT', f.sentAt, { metadata: { formCode: code, purpose: f.purpose } });
  if (f.status === 'PRINTED') audit(hrUser, 'ASSET_FORM', id, 'PRINTED', hours(f.sentAt, 4));
  if (f.status === 'SIGNED_COPY_RECEIVED') {
    audit(hrUser, 'ASSET_FORM', id, 'SIGNED_COPY_ADDED', signedAt!);
    add('assetFormDocument', { id: newId(), formId: id, uploadedById: hrUser.id, fileName: `signed-${code}.pdf`, mimeType: 'application/pdf', sizeBytes: 182340, sha256: hex(`doc-${code}`, 64), storageKey: DOC_KEY, createdAt: signedAt });
  }
  if (submittedAt) audit(p, 'ASSET_FORM', id, 'SUBMITTED', submittedAt, { metadata: { signatureMethod: row.signatureMethod } });
  if (f.status === 'COMPLETED') {
    audit(hrUser, 'ASSET_FORM', id, 'VERIFIED', verifiedAt!);
    add('assetSignature', { id: newId(), ownerUserId: p.id, kind: 'EMPLOYEE_FORM', formId: id, fileName: 'signature.png', mimeType: 'image/png', sizeBytes: 9214, sha256: hex(`sig-${code}`, 64), storageKey: SIG_KEY, createdAt: submittedAt });
  }
  if (f.status === 'CANCELLED') audit(hrUser, 'ASSET_FORM', id, 'CANCELLED', row.cancelledAt);
  return { id, code, submittedAt, verifiedAt };
}

/** Returns an open allocation (closes it), the asset goes back to stock. */
function closeAlloc(x: AllocM, on: string, condition: string) {
  Object.assign(x, { returned: true, to: on, conditionAtReturn: condition, workflowStatus: 'CLOSED', closedAt: istAt(on, hm(15)), closedById: hrUser.id });
  x.asset.status = 'AVAILABLE';
}

interface ReqSpec { who: string; kind: 'NEW' | 'RETURN' | 'REPLACE' | 'TRANSFER' | 'LOST' | 'REPAIR'; stage: string; age: number; types?: string[]; hold?: string; to?: string; title: string; reason?: string; returnReason?: string }
const REQUESTS: ReqSpec[] = [
  // New asset
  { who: 'employee', kind: 'NEW', stage: 'MGR_WAIT', age: 2, types: ['Docking station'], title: 'Docking station for the second screen' },
  { who: 'riya', kind: 'NEW', stage: 'MGR_WAIT', age: 1, types: ['Monitor'], title: 'Need a second monitor' },
  { who: 'arjun', kind: 'NEW', stage: 'MGR_WAIT', age: 3, types: ['Laptop'], title: 'Laptop for client demos' },
  { who: 'intern', kind: 'NEW', stage: 'HR_WAIT', age: 4, types: ['Headset'], title: 'Headset for calls' },
  { who: 'meera', kind: 'NEW', stage: 'HR_REJECTED', age: 20, types: ['Monitor'], title: 'Monitor for home office' },
  { who: 'kavya', kind: 'NEW', stage: 'MGR_REJECTED', age: 15, types: ['Office chair'], title: 'Ergonomic chair' },
  { who: 'hari', kind: 'NEW', stage: 'FORM_SENT', age: 9, types: ['Monitor'], title: 'Monitor for the dispatch desk' },
  { who: 'gauri', kind: 'NEW', stage: 'FORM_PRINTED', age: 11, types: ['Keyboard'], title: 'Keyboard replacement for the front desk' },
  { who: 'nisha', kind: 'NEW', stage: 'FORM_SIGNED_COPY', age: 12, types: ['Headset'], title: 'Headset for interviews' },
  { who: 'employee', kind: 'NEW', stage: 'FORM_SUBMITTED', age: 14, types: ['Docking station'], title: 'Docking station for the lab bench' },
  { who: 'zoya', kind: 'NEW', stage: 'COMPLETED', age: 35, types: ['Laptop'], title: 'Laptop for onboarding' },
  { who: 'varun', kind: 'NEW', stage: 'READY', age: 8, types: ['Mouse'], title: 'Mouse for design work' },
  { who: 'diya', kind: 'NEW', stage: 'PARTIAL', age: 10, types: ['Monitor', 'Headset'], title: 'Monitor and headset for the ops room' },
  { who: 'farhan', kind: 'NEW', stage: 'CANCELLED', age: 18, types: ['Mobile phone'], title: 'Phone for field visits' },
  // Replacement
  { who: 'neel', kind: 'REPLACE', stage: 'MGR_WAIT', age: 2, hold: 'Laptop', title: 'Laptop battery is swelling', reason: 'Battery swelling, trackpad lifts' },
  { who: 'kiran', kind: 'REPLACE', stage: 'HR_WAIT', age: 5, hold: 'Keyboard', title: 'Keyboard keys stuck', reason: 'Several keys stick' },
  { who: 'uday', kind: 'REPLACE', stage: 'HR_REJECTED', age: 25, hold: 'Laptop', title: 'Laptop is slow', reason: 'Slow when exporting large files' },
  { who: 'rohan', kind: 'REPLACE', stage: 'NEW_ISSUED', age: 16, hold: 'Laptop', title: 'Laptop screen flickers', reason: 'Screen flickers when the lid moves' },
  { who: 'tara', kind: 'REPLACE', stage: 'COMPLETED', age: 40, hold: 'Monitor', title: 'Monitor has dead pixels', reason: 'Line of dead pixels' },
  // Give to a colleague
  { who: 'teamlead', kind: 'TRANSFER', stage: 'MGR_WAIT', age: 1, hold: 'Monitor', to: 'employee', title: 'Give my monitor to Emery' },
  { who: 'leela', kind: 'TRANSFER', stage: 'HR_WAIT', age: 6, hold: 'Monitor', to: 'nikhil', title: 'Monitor to Nikhil' },
  { who: 'anika', kind: 'TRANSFER', stage: 'APPROVED', age: 7, hold: 'Laptop', to: 'bhavna', title: 'Laptop to Bhavna' },
  { who: 'jaya', kind: 'TRANSFER', stage: 'READY', age: 9, hold: 'Mouse', to: 'gauri', title: 'Mouse to Gauri' },
  { who: 'ritu', kind: 'TRANSFER', stage: 'HANDED_OVER', age: 30, hold: 'Mouse', to: 'nisha', title: 'Mouse to Nisha' },
  { who: 'meera', kind: 'TRANSFER', stage: 'MGR_REJECTED', age: 22, hold: 'Laptop', to: 'arjun', title: 'Laptop to Arjun' },
  // Return
  { who: 'pooja', kind: 'RETURN', stage: 'HR_WAIT', age: 3, hold: 'ALL', returnReason: 'LEAVING', title: 'Returning my assets before I leave' },
  { who: 'sneha', kind: 'RETURN', stage: 'RETURN_SENT', age: 8, hold: 'Laptop', returnReason: 'LEAVING', title: 'Return laptop (leaving)' },
  { who: 'kiran', kind: 'RETURN', stage: 'RETURN_SUBMITTED', age: 12, hold: 'Laptop', returnReason: 'NOT_NEEDED', title: 'Return spare laptop' },
  { who: 'manav', kind: 'RETURN', stage: 'RETURN_DONE', age: 45, hold: 'MANAV_MONITOR', returnReason: 'NOT_NEEDED', title: 'Return monitor' },
  { who: 'employee', kind: 'RETURN', stage: 'HR_REJECTED', age: 28, hold: 'Keyboard', returnReason: 'NOT_NEEDED', title: 'Return keyboard' },
  { who: 'nikhil', kind: 'RETURN', stage: 'CANCELLED', age: 19, hold: 'Keyboard', returnReason: 'NOT_NEEDED', title: 'Return keyboard' },
  // Lost or stolen
  { who: 'arjun', kind: 'LOST', stage: 'HR_WAIT', age: 2, hold: 'Mobile phone', title: 'Phone lost on the train' },
  { who: 'employee', kind: 'LOST', stage: 'APPROVED', age: 21, hold: 'Headset', title: 'Headset stolen from my bag' },
  { who: 'hari', kind: 'LOST', stage: 'HR_REJECTED', age: 26, hold: 'Mobile phone', title: 'Phone missing' },
  { who: 'jaya', kind: 'LOST', stage: 'CANCELLED', age: 33, hold: 'Laptop', title: 'Laptop missing (found it)' },
  // Repair or damage
  { who: 'riya', kind: 'REPAIR', stage: 'HR_WAIT', age: 3, hold: 'Laptop', title: 'Laptop hinge cracked', reason: 'Left hinge cracked' },
  { who: 'employee', kind: 'REPAIR', stage: 'APPROVED', age: 60, hold: 'Monitor', title: 'Monitor flickers', reason: 'Flickers after warm-up' },
  { who: 'tanvi', kind: 'REPAIR', stage: 'HR_REJECTED', age: 24, hold: 'Headset', title: 'Headset crackles', reason: 'Crackles on the left side' },
  { who: 'gauri', kind: 'REPAIR', stage: 'CANCELLED', age: 31, hold: 'Laptop', title: 'Laptop charger loose', reason: 'Charger port loose' },
];

// Manav's returned monitor: an allocation that the request closes.
{
  const a = freeOf('Monitor')[0];
  allocate(P.manav, a, addDays(TODAY, -300), { tag: 'MANAV_MONITOR' });
}
const pendingRepairsFromRequests: Array<{ asset: AssetM; reportedOn: string; who: Person }> = [];

for (const s of REQUESTS) {
  const p = P[s.who];
  const createdAt = istAt(addDays(TODAY, -s.age), hm(10, int(0, 59)));
  const ticketId = newId();
  const code = `TKT-${String(++ticketNo).padStart(3, '0')}`;
  const reqId = newId();
  const typeName = (a: AssetM) => a.type.name;
  let held: AllocM[] = [];
  if (s.kind !== 'NEW') {
    if (s.hold === 'ALL') held = openOf(p);
    else if (s.hold === 'MANAV_MONITOR') held = allocations.filter((x) => x.tag === 'MANAV_MONITOR');
    else held = [openOf(p).find((x) => x.asset.type.key === s.hold) ?? openOf(p)[0]];
    if (!held.length || !held[0]) throw new Error(`${s.who} holds nothing for request ${code}`);
  }
  const items: any[] = s.kind === 'NEW'
    ? s.types!.map((t) => ({ assetType: t, quantity: 1, note: null }))
    : held.map((x) => {
      const base = { assetId: x.asset.id, assetCode: x.asset.code, assetType: typeName(x.asset), brandModel: x.asset.brandModel };
      if (s.kind === 'RETURN') return { ...base, condition: x.asset.condition === 'DAMAGED' ? 'DAMAGED' : 'GOOD', note: null };
      if (s.kind === 'REPLACE' || s.kind === 'REPAIR') return { ...base, problem: s.reason ?? 'Not working properly' };
      return base;
    });
  const managerStep = MANAGER_KINDS.includes(s.kind);
  const mgr = managerStep && p.manager ? P[p.manager] : null;
  const r: any = {
    id: reqId, requestCode: code, requestType: KIND_TYPE[s.kind], ticketId, employeeId: p.id, employeeName: p.name, department: p.dept ? DEPARTMENTS[p.dept].name : null,
    branch: 'Main office', managerName: mgr?.name ?? (p.manager ? P[p.manager].name : null), managerId: mgr?.id ?? null, managerRemark: managerStep && !mgr ? NO_MANAGER : null,
    requestedAssetType: s.kind === 'NEW' ? s.types!.join(', ') : null, linkedAssetId: s.kind === 'NEW' ? null : held[0].asset.id,
    reason: s.reason ?? s.title, priority: s.age < 5 ? 'HIGH' : 'MEDIUM', status: 'SUBMITTED', adminOwner: hrUser.name, createdAt, updatedAt: createdAt,
    requiredByDate: s.kind === 'NEW' || s.kind === 'REPLACE' ? (s.age < 6 ? d(addDays(TODAY, int(5, 20))) : null) : null,
    returnReason: s.returnReason ?? null, lastWorkingDay: s.returnReason === 'LEAVING' ? d(p.lwd!) : null,
    transferToUserId: s.to ? P[s.to].id : null,
    lostOn: s.kind === 'LOST' ? d(addDays(TODAY, -s.age - 1)) : null, lostPlace: s.kind === 'LOST' ? pick(['Commuter train', 'Client office lobby', 'Cafe near the office']) : null,
  };
  let ticketStatus = 'OPEN';
  const mgrAt = hours(createdAt, int(2, 20));
  const hrAt = hours(createdAt, 26 + int(0, 10));
  const managerApproves = () => {
    if (!mgr) return;
    Object.assign(r, { managerDecision: 'APPROVED', managerDecidedAt: mgrAt, managerNote: 'Fine by me.' });
    audit(mgr, 'REQUEST', reqId, 'MANAGER_APPROVED', mgrAt, { before: { managerDecision: null, status: 'SUBMITTED' }, after: { managerDecision: 'APPROVED', managerNote: 'Fine by me.' } });
  };
  const hrDecides = (decision: 'ACCEPTED' | 'PARTIAL' | 'REJECTED', note: string | null, given?: boolean[]) => {
    managerApproves();
    Object.assign(r, {
      decision, decisionNote: note, decidedById: hrUser.id, decidedByName: hrUser.name, decidedAt: hrAt, adminRemark: note,
      status: decision === 'ACCEPTED' ? 'ACCEPTED' : decision === 'PARTIAL' ? 'PARTIALLY_ACCEPTED' : 'REJECTED', updatedAt: hrAt,
    });
    items.forEach((it, i) => (it.given = given ? given[i] : decision !== 'REJECTED'));
    ticketStatus = decision === 'REJECTED' ? 'CLOSED' : 'IN_PROGRESS';
  };
  const complete = (at: Date) => { r.status = 'COMPLETED'; r.updatedAt = at; ticketStatus = 'DONE'; };
  const spare = (t: string) => {
    const a = freeOf(t).find((x) => !x.missingSince && x.condition !== 'DAMAGED' && !x.reserved);
    if (!a) throw new Error(`No spare ${t} for ${code}`);
    return a;
  };
  const sentAt = hours(hrAt, 20);

  switch (s.stage) {
    case 'MGR_WAIT':
      if (!mgr) throw new Error(`${s.who} has no manager for ${code}`);
      break;
    case 'MGR_REJECTED':
      Object.assign(r, { managerDecision: 'REJECTED', managerDecidedAt: mgrAt, managerNote: 'Not this quarter, sorry.', status: 'REJECTED', updatedAt: mgrAt });
      audit(mgr!, 'REQUEST', reqId, 'MANAGER_REJECTED', mgrAt, { before: { managerDecision: null, status: 'SUBMITTED' }, after: { managerDecision: 'REJECTED', managerNote: 'Not this quarter, sorry.' } });
      ticketStatus = 'CLOSED';
      break;
    case 'HR_WAIT':
      managerApproves();
      break;
    case 'HR_REJECTED':
      hrDecides('REJECTED', s.kind === 'NEW' ? 'Not in stock: expected next month' : s.kind === 'LOST' ? 'Other: the phone was found at the front desk' : 'Not eligible');
      break;
    case 'PARTIAL':
      hrDecides('PARTIAL', 'Not in stock: headset to follow', [true, false]);
      break;
    case 'CANCELLED': {
      const at = hours(createdAt, int(3, 30));
      Object.assign(r, { cancelledAt: at, cancelledById: p.id, cancelReason: 'Not needed any more', status: 'CANCELLED', updatedAt: at });
      ticketStatus = 'CLOSED';
      break;
    }
    case 'APPROVED':
      hrDecides('ACCEPTED', null);
      if (s.kind === 'LOST') {
        // Approval marks the item missing; the request completes.
        const a = held[0].asset;
        Object.assign(a, { missingSince: addDays(TODAY, -s.age - 1), lastSeenNote: r.lostPlace });
        audit(hrUser, 'ASSET', a.id, 'MARKED_MISSING', hrAt, { after: { missingSince: a.missingSince, lastSeenNote: a.lastSeenNote }, metadata: { requestId: reqId, requestCode: code } });
        complete(hrAt);
      }
      if (s.kind === 'REPAIR') {
        pendingRepairsFromRequests.push({ asset: held[0].asset, reportedOn: addDays(TODAY, -s.age + 2), who: p });
        complete(hrAt);
      }
      break;
    case 'FORM_SENT':
    case 'FORM_PRINTED':
    case 'FORM_SIGNED_COPY':
    case 'FORM_SUBMITTED': {
      hrDecides('ACCEPTED', null);
      const a = spare(s.types![0]);
      a.status = 'RESERVED';
      a.reserved = true;
      const status = { FORM_SENT: 'SENT', FORM_PRINTED: 'PRINTED', FORM_SIGNED_COPY: 'SIGNED_COPY_RECEIVED', FORM_SUBMITTED: 'SUBMITTED' }[s.stage]!;
      makeForm({ purpose: 'ASSIGN', status, recipient: p, assets: [a], sentAt, requestId: reqId });
      r.readyAt = null;
      break;
    }
    case 'READY':
      hrDecides('ACCEPTED', null);
      Object.assign(r, { readyAt: hours(hrAt, 18), readyById: hrUser.id, updatedAt: hours(hrAt, 18) });
      break;
    case 'HANDED_OVER': {
      hrDecides('ACCEPTED', null);
      const readyAt = hours(hrAt, 18);
      const doneAt = hours(hrAt, 44);
      Object.assign(r, { readyAt, readyById: hrUser.id, handedOverAt: doneAt, handedOverById: hrUser.id });
      const old = held[0];
      const on = doneAt.toISOString().slice(0, 10);
      closeAlloc(old, on, 'GOOD');
      allocate(P[s.to!], old.asset, on);
      audit(hrUser, 'ASSET', old.asset.id, 'TRANSFERRED', doneAt, { before: { holder: p.name }, after: { holder: P[s.to!].name }, metadata: { requestId: reqId, requestCode: code } });
      complete(doneAt);
      break;
    }
    case 'COMPLETED': {
      hrDecides('ACCEPTED', null);
      if (s.kind === 'NEW') {
        const a = spare(s.types![0]);
        const form = makeForm({ purpose: 'ASSIGN', status: 'COMPLETED', recipient: p, assets: [a], sentAt, requestId: reqId });
        const alloc = allocate(p, a, form.submittedAt!.toISOString().slice(0, 10));
        add('__link', { formId: form.id, allocId: alloc.id });
        Object.assign(r, { readyAt: hours(hrAt, 6), readyById: hrUser.id, handedOverAt: form.submittedAt, handedOverById: hrUser.id });
        complete(form.verifiedAt!);
      } else {
        // Replacement: new one issued, old one handed back and checked in.
        const fresh = spare(held[0].asset.type.key);
        const issue = makeForm({ purpose: 'ASSIGN', status: 'COMPLETED', recipient: p, assets: [fresh], sentAt, requestId: reqId });
        const alloc = allocate(p, fresh, issue.submittedAt!.toISOString().slice(0, 10));
        add('__link', { formId: issue.id, allocId: alloc.id });
        held[0].asset.condition = 'DAMAGED';
        const back = makeForm({ purpose: 'HANDOVER', status: 'COMPLETED', recipient: p, assets: [held[0].asset], sentAt: hours(sentAt, 2), requestId: reqId, allocs: [held[0]] });
        closeAlloc(held[0], back.submittedAt!.toISOString().slice(0, 10), 'DAMAGED');
        complete(back.verifiedAt!);
      }
      break;
    }
    case 'NEW_ISSUED': {
      hrDecides('ACCEPTED', null);
      const fresh = spare(held[0].asset.type.key);
      const issue = makeForm({ purpose: 'ASSIGN', status: 'COMPLETED', recipient: p, assets: [fresh], sentAt, requestId: reqId });
      const alloc = allocate(p, fresh, issue.submittedAt!.toISOString().slice(0, 10));
      add('__link', { formId: issue.id, allocId: alloc.id });
      held[0].asset.status = 'RETURN_PENDING';
      makeForm({ purpose: 'HANDOVER', status: 'SENT', recipient: p, assets: [held[0].asset], sentAt: hours(issue.verifiedAt!, 2), requestId: reqId, allocs: [held[0]] });
      break;
    }
    case 'RETURN_SENT':
    case 'RETURN_SUBMITTED':
    case 'RETURN_DONE': {
      hrDecides('ACCEPTED', null);
      const status = { RETURN_SENT: 'SENT', RETURN_SUBMITTED: 'SUBMITTED', RETURN_DONE: 'COMPLETED' }[s.stage]!;
      const form = makeForm({ purpose: 'HANDOVER', status, recipient: p, assets: held.map((x) => x.asset), sentAt, requestId: reqId, allocs: held });
      if (status === 'COMPLETED') {
        for (const x of held) closeAlloc(x, form.submittedAt!.toISOString().slice(0, 10), 'GOOD');
        complete(form.verifiedAt!);
      } else {
        for (const x of held) x.asset.status = 'RETURN_PENDING';
      }
      break;
    }
    default:
      throw new Error(`Unknown stage ${s.stage}`);
  }
  r.requestedItems = items;
  add('assetRequest', r);
  add('ticket', {
    id: ticketId, ticketId: code, title: s.title, description: items.map((it) => (s.kind === 'NEW' ? `${it.assetType}` : `${it.assetCode} ${it.assetType}`)).join('; '),
    category: 'HR', type: 'HELP', status: ticketStatus, priority: r.priority, departmentId: p.deptId ?? deptIds.HR, targetDepartmentId: deptIds.HR,
    assignedToId: hrUser.id, createdById: p.id, createdAt, updatedAt: r.updatedAt,
    ...(ticketStatus === 'DONE' ? { resolvedAt: r.updatedAt, actualCompletedAt: r.updatedAt } : {}), ...(ticketStatus === 'CLOSED' ? { closedAt: r.updatedAt } : {}),
  });
  add('ticketAssignee', { ticketId, userId: hrUser.id, assignedAt: createdAt });
}
// A form HR withdrew (not from a ticket).
{
  const a = freeOf('Mouse').find((x) => !x.missingSince)!;
  makeForm({ purpose: 'ASSIGN', status: 'CANCELLED', recipient: P.varun, assets: [a], sentAt: istAt(addDays(TODAY, -27), hm(12)) });
}
// hr@'s own saved signature.
add('assetSignature', { id: newId(), ownerUserId: hrUser.id, kind: 'ADMIN_SAVED', formId: null, fileName: 'signature.png', mimeType: 'image/png', sizeBytes: 8120, sha256: hex('hr-saved-signature', 64), storageKey: SIG_KEY, createdAt: istAt(addDays(TODAY, -90), hm(12)) });
audit(hrUser, 'SIGNATURE', hrUser.id, 'SAVED_SIGNATURE_ADDED', istAt(addDays(TODAY, -90), hm(12)));

// Returned history: previous holders on older assets (leavers included).
const historyPeople = people.filter((p) => !p.joiner);
for (const a of assets) {
  if (daysBetween(a.acquired, TODAY) < 300 || !chance(0.6)) continue;
  const current = allocations.filter((x) => x.asset.id === a.id).map((x) => x.from).sort()[0];
  const end = addDays(current ?? (a.retiredOn ?? addDays(TODAY, -20)), -int(3, 15));
  const start = addDays(a.acquired, int(3, 20));
  if (daysBetween(start, end) < 40) continue;
  const mid = addDays(start, int(20, daysBetween(start, end) - 10));
  const candidates = historyPeople.filter((p) => p.joining <= start && (!p.lwd || p.lwd >= mid));
  if (!candidates.length) continue;
  const holder = chance(0.25) && P.omar.joining <= start && P.omar.lwd! >= mid ? P.omar : chance(0.25) && P.fatima.joining <= start && P.fatima.lwd! >= mid ? P.fatima : pick(candidates);
  const back = minS(mid, holder.lwd ?? mid);
  allocations.push({ id: newId(), asset: a, holder, from: start, to: back, returned: true, workflowStatus: 'CLOSED', conditionAtIssue: 'GOOD', conditionAtReturn: pick(['GOOD', 'GOOD', 'FAIR', 'DAMAGED']), closedAt: istAt(back, hm(15)), closedById: hrUser.id });
}
// Leavers who handed everything back on their last day.
for (const k of ['omar', 'fatima']) {
  const p = P[k];
  const a = freeOf('Laptop').find((x) => !x.missingSince && x.acquired < addDays(p.lwd!, -60));
  if (a) allocations.push({ id: newId(), asset: a, holder: p, from: maxS(addDays(a.acquired, 5), p.joining), to: p.lwd, returned: true, workflowStatus: 'CLOSED', conditionAtIssue: 'GOOD', conditionAtReturn: 'GOOD', closedAt: istAt(p.lwd!, hm(17)), closedById: hrUser.id });
}

// Repairs: open on the in-repair items, completed over the last six months.
const PROBLEMS = [['Battery', 'Battery drains in an hour'], ['Screen', 'Screen flickers'], ['Hinge', 'Hinge loose'], ['Keyboard', 'Keys not responding'], ['Audio', 'No sound on one side'], ['Charging port', 'Does not charge']];
const repairVendor = () => pick(['Repair Shop A', 'Repair Shop B', 'Authorised Service C']);
repairAssets.forEach((a, i) => {
  const reported = addDays(TODAY, -[50, 21, 12, 8, 30, 4][i]);
  const [cat, issue] = pick(PROBLEMS);
  const expected = [addDays(TODAY, -5), addDays(TODAY, 6), addDays(TODAY, 18), null, addDays(TODAY, 25), null][i];
  add('assetRepair', {
    id: newId(), assetId: a.id, brand: a.brandModel, specification: null, issues: issue, problemCategory: cat, reportedDate: d(reported), repairingDate: i === 5 ? null : d(addDays(reported, 2)),
    expectedCompletionDate: expected ? d(expected) : null, estimatedCost: i === 3 ? null : int(8, 90) * 100, status: i === 5 ? 'REPORTED' : 'IN_PROGRESS', repairVendor: repairVendor(),
    responsibility: pick(['COMPANY', 'COMPANY', 'EMPLOYEE']), reportedById: hrUser.id, createdAt: istAt(reported, hm(12)),
  });
});
const repairable = assets.filter((a) => !['SCRAPPED', 'SOLD', 'LOST', 'RETURNED_TO_VENDOR', 'IN_REPAIR'].includes(a.status) && daysBetween(a.acquired, TODAY) > 200);
for (let i = 0; i < 13; i++) {
  const a = repairable[(i * 7) % repairable.length];
  const reported = addDays(TODAY, -int(15, 180));
  const done = addDays(reported, int(3, 14));
  const [cat, issue] = pick(PROBLEMS);
  const cost = i === 4 ? null : int(6, 120) * 100;
  add('assetRepair', {
    id: newId(), assetId: a.id, brand: a.brandModel, issues: issue, problemCategory: cat, reportedDate: d(reported), repairingDate: d(addDays(reported, 1)),
    expectedCompletionDate: d(addDays(reported, 7)), completedDate: d(minS(done, YESTERDAY)), estimatedCost: cost, finalCost: cost, status: 'COMPLETED',
    repairVendor: repairVendor(), outcome: 'REPAIRED', responsibility: 'COMPANY', reportedById: hrUser.id, createdAt: istAt(reported, hm(12)),
  });
}
for (const x of pendingRepairsFromRequests) {
  const done = addDays(x.reportedOn, 9);
  add('assetRepair', {
    id: newId(), assetId: x.asset.id, brand: x.asset.brandModel, issues: 'Flickers after warm-up', problemCategory: 'Screen', reportedDate: d(x.reportedOn), repairingDate: d(addDays(x.reportedOn, 1)),
    expectedCompletionDate: d(addDays(x.reportedOn, 7)), completedDate: d(done), estimatedCost: 2400, finalCost: 2150, status: 'COMPLETED', repairVendor: 'Authorised Service C',
    outcome: 'REPAIRED', responsibility: 'COMPANY', reportedById: x.who.id, createdAt: istAt(x.reportedOn, hm(12)),
  });
}
{
  const a = repairable[3];
  const reported = addDays(TODAY, -40);
  add('assetRepair', { id: newId(), assetId: a.id, brand: a.brandModel, issues: 'Fan noise', problemCategory: 'Other', reportedDate: d(reported), status: 'CANCELLED', estimatedCost: 1500, remarks: 'Turned out to be dust; cleaned in-house.', reportedById: hrUser.id, createdAt: istAt(reported, hm(12)) });
}

// Rental payments: every month of the rent (last 12 months at most), this month unpaid.
const holderOn = (a: AssetM) => openForAsset(a)?.holder ?? null;
for (const a of assets.filter((x) => x.ownership === 'RENTED' && x.rent)) {
  const lastMonth = a.vendorReturn ? a.vendorReturn.slice(0, 7) : TODAY.slice(0, 7);
  let m = maxS(a.rentStartsOn.slice(0, 7), addMonthsTo(TODAY.slice(0, 7), -11));
  for (; m <= lastMonth; m = addMonthsTo(m, 1)) {
    const holder = holderOn(a);
    add('assetRentalPayment', {
      id: newId(), assetId: a.id, periodMonth: d(`${m}-01`), employeeName: holder?.name ?? null, branch: 'Main office', vendorName: a.vendor, specification: null, modelName: a.brandModel,
      monthlyRent: a.rent, approvedBy: hrUser.name, paid: m < TODAY.slice(0, 7), createdAt: istAt(`${m}-05`, hm(12)),
    });
  }
}

// Mobile subscriptions for SIM cards held, with recharges for the last six months.
let phoneNo = 0;
for (const x of allocations.filter((y) => !y.returned && y.asset.type.key === 'SIM card')) {
  const p = x.holder;
  const phone = openOf(p).find((y) => y.asset.type.key === 'Mobile phone')?.asset;
  const amount = pick([299, 399, 499, 599]);
  const subId = newId();
  const due = p.leaver ? addDays(TODAY, -12) : addDays(TODAY, int(-3, 25));
  add('assetMobileSubscription', {
    id: subId, employeeId: p.employeeCode, employeeName: p.name, branch: 'Main office', model: phone?.brandModel ?? null, simProvider: x.asset.brand,
    phoneNumber: `SYN-PHONE-${String(++phoneNo).padStart(4, '0')}`, plan: `Plan ${amount} (synthetic)`, amount, frequency: 'MONTHLY',
    lastRechargeDate: d(addDays(due, -30)), dueDate: d(due), status: p.leaver ? 'INACTIVE' : 'ACTIVE', createdAt: istAt(x.from, hm(12)),
  });
  for (let k = 5; k >= 0; k--) {
    const m = addMonthsTo(TODAY.slice(0, 7), -k);
    if (`${m}-28` < x.from || (k === 0 && p.leaver)) continue;
    add('assetMobileRecharge', { id: newId(), subscriptionId: subId, billingMonth: d(`${m}-01`), rechargeDate: d(`${m}-${String(Math.min(28, Number(due.slice(8, 10)))).padStart(2, '0')}`), dueDate: d(`${m}-28`), plan: `Plan ${amount} (synthetic)`, amount, createdAt: istAt(`${m}-02`, hm(12)) });
  }
}

// Asset audit: created for every item, a few edits, retirements.
for (const a of assets) {
  audit(pick([hrUser, adminUser]), 'ASSET', a.id, 'CREATED', a.createdAt, { after: { assetCode: a.code, status: 'AVAILABLE' } });
  if (a.retiredAt) audit(personById.get(a.retiredById)!, 'ASSET', a.id, 'RETIRED', a.retiredAt, { before: { status: 'AVAILABLE' }, after: { status: a.status, retiredReason: a.retiredReason } });
}
for (const a of shuffle(assets.filter((x) => !x.retiredAt)).slice(0, 12)) {
  const at = istAt(addDays(TODAY, -int(5, 150)), hm(14));
  if (at > a.createdAt) audit(hrUser, 'ASSET', a.id, 'EDITED', at, { before: { notes: null }, after: { notes: 'Sticker replaced' } });
}

// Final asset rows and allocation rows.
for (const a of assets) {
  add('companyAsset', {
    id: a.id, assetCode: a.code, assetTypeId: typeIds[a.type.key], brandModel: a.brandModel, specification: a.specs ? `${a.specs.cpu}, ${a.specs.ramGb} GB RAM, ${a.specs.storageGb} GB` : null,
    modelNumber: null, ownership: a.ownership, vendorName: a.vendor, acquisitionDate: d(a.acquired), vendorReturnDate: a.vendorReturn ? d(a.vendorReturn) : null,
    purchaseCost: a.cost, monthlyRent: a.rent, status: a.status, chargerIncluded: a.charger, notes: a.notes, brand: a.brand, model: a.model, serialNumber: a.serial,
    specs: a.specs ?? Prisma.DbNull, warrantyEndsOn: a.warrantyEndsOn ? d(a.warrantyEndsOn) : null, rentStartsOn: a.rentStartsOn ? d(a.rentStartsOn) : null,
    rentRenewsOn: a.rentRenewsOn ? d(a.rentRenewsOn) : null, condition: a.condition, missingSince: a.missingSince ? d(a.missingSince) : null, lastSeenNote: a.lastSeenNote,
    entityName: a.entity, retiredAt: a.retiredAt, retiredById: a.retiredById, retiredReason: a.retiredReason, createdAt: a.createdAt, updatedAt: a.updatedAt,
  });
}
for (const x of allocations) {
  add('assetAllocation', {
    id: x.id, assetId: x.asset.id, employeeId: x.holder.employeeCode, employeeName: x.holder.name, branch: 'Main office', fromDate: d(x.from), toDate: x.to ? d(x.to) : null,
    returned: x.returned, conditionAtIssue: x.conditionAtIssue ?? 'GOOD', conditionAtReturn: x.conditionAtReturn ?? null, hodManagerName: x.holder.manager ? P[x.holder.manager].name : null,
    workflowStatus: x.workflowStatus, acknowledgedAt: istAt(x.from, hm(16)), remarks: x.remarks ?? null, userId: x.holder.id, createdById: hrUser.id,
    closedById: x.closedById ?? null, closedAt: x.closedAt ?? null, createdAt: istAt(x.from, hm(12)), updatedAt: x.closedAt ?? istAt(x.from, hm(12)),
  });
}
// Form items of completed issuance forms point at the allocation they created.
for (const link of plan.__link ?? []) {
  const item = plan.assetFormItem.find((i: any) => i.formId === link.formId);
  if (item) item.allocationId = link.allocId;
}
delete plan.__link;

// ── users (last, so every lookup above is settled) ───────────────────────────

const loginKeys = people.filter((p) => p.login).map((p) => p.key);

// ── write ────────────────────────────────────────────────────────────────────

const ORDER: Array<[string, string]> = [
  ['department', 'department'], ['user', 'user'], ['employmentPeriod', 'employmentPeriod'], ['exitCase', 'exitCase'],
  ['userDepartmentMembership', 'userDepartmentMembership'], ['managerDeptAccess', 'managerDeptAccess'], ['team', 'team'], ['teamMember', 'teamMember'],
  ['hierarchyAssignment', 'hierarchyAssignment'], ['organizationReportingLine', 'organizationReportingLine'],
  ['attendancePolicy', 'attendancePolicy'], ['shiftPolicy', 'shiftPolicy'], ['weeklyOffPolicy', 'weeklyOffPolicy'], ['holidayCalendar', 'holidayCalendar'], ['holiday', 'holiday'],
  ['leavePolicy', 'leavePolicy'], ['employeeAttendanceProfile', 'employeeAttendanceProfile'], ['leaveRequest', 'leaveRequest'], ['workSession', 'workSession'],
  ['dailyAttendance', 'dailyAttendance'], ['attendanceRegularization', 'attendanceRegularization'],
  ['assetType', 'assetType'], ['companyAsset', 'companyAsset'], ['assetAllocation', 'assetAllocation'], ['assetRepair', 'assetRepair'], ['assetRentalPayment', 'assetRentalPayment'],
  ['assetMobileSubscription', 'assetMobileSubscription'], ['assetMobileRecharge', 'assetMobileRecharge'], ['ticket', 'ticket'], ['ticketAssignee', 'ticketAssignee'],
  ['assetRequest', 'assetRequest'], ['assetForm', 'assetForm'], ['assetFormItem', 'assetFormItem'], ['assetSignature', 'assetSignature'], ['assetFormDocument', 'assetFormDocument'],
  ['assetAuditEvent', 'assetAuditEvent'],
];
const ASSET_TABLES = ['asset_audit_events', 'asset_request_attachments', 'asset_requests', 'asset_form_documents', 'asset_signatures', 'asset_form_items', 'asset_forms',
  'asset_rental_payments', 'asset_repairs', 'asset_allocations', 'asset_mobile_recharges', 'asset_mobile_subscriptions', 'asset_import_batches', 'company_assets', 'asset_types'];
const KEEP_TABLES = new Set(['users', 'roles', 'departments', 'app_settings', '_prisma_migrations']);

async function main() {
  const prisma = new PrismaClient();
  try {
    console.log(`Target: ${host} / ${dbName}   mode: ${WRITE ? 'WRITE' : 'DRY RUN (add --write to apply)'}   company today: ${TODAY}`);
    const foreign = await prisma.user.count({ where: { NOT: [{ email: { endsWith: DOMAIN, mode: 'insensitive' } }], isSystemAccount: false } });
    if (foreign > 0) fail(`the database holds ${foreign} user(s) that are not synthetic (${DOMAIN}); this script only runs on a seed-only local database.`);

    if (!WRITE) {
      printPlan();
      console.log('\nDry run only. Nothing was written.');
      return;
    }
    writePlaceholderFiles();

    // Reset: everything that references users, the asset tables, then the synthetic users, departments and policies.
    const refs = await prisma.$queryRaw<Array<{ t: string }>>`
      SELECT DISTINCT c.conrelid::regclass::text AS t FROM pg_constraint c
       WHERE c.contype = 'f' AND c.confrelid = 'users'::regclass AND c.conrelid <> 'users'::regclass`;
    const tables = [...new Set([...refs.map((r) => r.t.replace(/"/g, '')), ...ASSET_TABLES])].filter((t) => !KEEP_TABLES.has(t));
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t}"`).join(', ')} CASCADE`);
    const removedUsers = await prisma.user.deleteMany({ where: { email: { endsWith: DOMAIN, mode: 'insensitive' } } });
    await prisma.shiftPolicy.deleteMany({ where: { policyKey: { startsWith: 'synthetic-' } } });
    await prisma.attendancePolicy.deleteMany({ where: { policyKey: { startsWith: 'synthetic-' } } });
    await prisma.holidayCalendar.deleteMany({ where: { policyKey: { startsWith: 'synthetic-' } } });
    await prisma.leavePolicy.deleteMany({ where: { policyKey: { startsWith: 'synthetic-' } } });
    await prisma.weeklyOffPolicy.deleteMany({ where: { name: { startsWith: 'Synthetic ' } } });
    await prisma.department.deleteMany({ where: { name: { in: Object.values(DEPARTMENTS).map((x) => x.name) } } });
    console.log(`Reset: truncated ${tables.length} tables, removed ${removedUsers.count} synthetic users.`);

    for (const r of ROLES) await prisma.role.upsert({ where: { name: r.name }, update: {}, create: r });
    const roleIds = Object.fromEntries((await prisma.role.findMany({ where: { name: { in: ROLES.map((r) => r.name) } } })).map((r) => [r.name, r.id]));
    const loginHash = await bcrypt.hash(password, 12);
    const unknownHash = await bcrypt.hash(randomBytes(32).toString('base64url'), 10);
    plan.user = people.map((p) => ({
      id: p.id, email: p.emailAddr, name: p.name, password: p.login ? loginHash : unknownHash, roleId: roleIds[p.role], departmentId: p.deptId,
      isActive: !p.joiner && !p.leaver, isHR: Boolean(p.isHR), mustChangePassword: false, passwordSetupRequired: false, employeeId: p.employeeCode,
      designation: p.designation, employmentType: p.type ?? 'Full-time', workMode: 'Office', joiningDate: d(p.joining), lastWorkingDate: p.lwd ? d(p.lwd) : null,
      gender: p.gender, dateOfBirth: d(`${Number(TODAY.slice(0, 4)) - p.age}-${String(1 + (p.name.length % 12)).padStart(2, '0')}-${String(1 + (p.name.charCodeAt(0) % 27)).padStart(2, '0')}`),
      employmentState: p.joiner ? 'SCHEDULED_TO_JOIN' : p.leaver ? 'DEACTIVATED' : 'ACTIVE', scheduledActivationOn: p.joiner ? d(p.joining) : null,
      accessEndsAt: p.leaver ? istAt(addDays(p.lwd!, 1), 0) : null, sessionsRevokedAt: p.leaver ? istAt(addDays(p.lwd!, 1), 0) : null,
      reportingManager: p.manager ? P[p.manager].employeeCode : null, teamLeadName: p.lead ? P[p.lead].employeeCode : null,
      workLocation: 'Main office', userLocation: 'Main office', shiftTiming: '9:30 AM - 6:30 PM', organizationParticipation: 'WORKFORCE',
      currentStatus: 'OFFLINE', verificationStatus: 'Verified', lastActiveAt: !p.joiner && !p.leaver ? istAt(YESTERDAY, hm(18, 30)) : null,
      createdAt: istAt(p.joiner ? addDays(TODAY, -5) : p.joining, hm(9)),
    }));

    for (const [key, model] of ORDER) {
      const rows = plan[key] ?? [];
      for (let i = 0; i < rows.length; i += 1000) await (prisma as any)[model].createMany({ data: rows.slice(i, i + 1000) });
    }

    // Settings: feature flags (merged), asset ticket handlers and issuers.
    const flags = await prisma.appSetting.findUnique({ where: { key: 'feature_flags' } });
    const stored = flags?.value && typeof flags.value === 'object' && !Array.isArray(flags.value) ? (flags.value as Record<string, unknown>) : {};
    const value = { ...stored, 'analytics.hrManagement': true, 'analytics.hrManagement.people': true, 'analytics.hrManagement.attendance': true, 'analytics.hrManagement.assets': true, 'selfService.myAssets': true };
    await prisma.appSetting.upsert({ where: { key: 'feature_flags' }, update: { value, updatedBy: P.superadmin.id }, create: { key: 'feature_flags', value, updatedBy: P.superadmin.id } });
    await prisma.appSetting.upsert({ where: { key: 'assets.ticketHandlers' }, update: { value: { emails: [hrUser.emailAddr] } }, create: { key: 'assets.ticketHandlers', value: { emails: [hrUser.emailAddr] } } });
    await prisma.appSetting.upsert({ where: { key: 'assets.issuers' }, update: { value: { emails: [hrUser.emailAddr, adminUser.emailAddr] } }, create: { key: 'assets.issuers', value: { emails: [hrUser.emailAddr, adminUser.emailAddr] } } });

    await printCounts(prisma);
    console.log(`\nLogin users (password from SEED_PASSWORD): ${loginKeys.map((k) => P[k].emailAddr).join(', ')}`);
  } finally {
    await prisma.$disconnect();
  }
}

function printPlan() {
  console.log('\nPlanned rows:');
  const rows = Object.entries(plan).map(([k, v]) => [k, v.length] as const);
  rows.push(['user', people.length]);
  for (const [k, n] of rows.sort()) console.log(`  ${k.padEnd(28)} ${String(n).padStart(6)}`);
  const by = (list: any[], f: (x: any) => string) => list.reduce((m: Record<string, number>, x) => ((m[f(x)] = (m[f(x)] ?? 0) + 1), m), {});
  console.log('  asset status   ', JSON.stringify(by(plan.companyAsset, (x) => x.status)));
  console.log('  request status ', JSON.stringify(by(plan.assetRequest, (x) => x.status)));
  console.log('  form status    ', JSON.stringify(by(plan.assetForm, (x) => x.status)));
}

async function printCounts(prisma: PrismaClient) {
  const db = prisma as any;
  console.log('\nRows per table:');
  for (const [key, model] of [['role', 'role'], ...ORDER]) {
    const n = key === 'user' ? await db.user.count({ where: { email: { endsWith: DOMAIN } } }) : await db[model].count();
    console.log(`  ${key.padEnd(28)} ${String(n).padStart(6)}`);
  }
  const group = async (label: string, model: string, field: string | string[]) => {
    const fields = Array.isArray(field) ? field : [field];
    const rows: any[] = await db[model].groupBy({ by: fields, _count: { _all: true }, orderBy: fields.map((f) => ({ [f]: 'asc' })) });
    console.log(`\n${label}:`);
    for (const r of rows) console.log(`  ${fields.map((f) => String(r[f])).join(' / ').padEnd(44)} ${String(r._count._all).padStart(6)}`);
  };
  const byRole: any[] = await prisma.$queryRaw`
    SELECT r.name AS role, u."isActive" AS active, u."isHR" AS hr, count(*)::int AS n FROM users u JOIN roles r ON r.id = u."roleId"
     WHERE u.email ILIKE ${`%${DOMAIN}`} GROUP BY 1, 2, 3 ORDER BY min(r.level), 2 DESC, 3`;
  console.log('\nUsers by role / active / isHR:');
  for (const r of byRole) console.log(`  ${`${r.role} / ${r.active ? 'active' : 'inactive'}${r.hr ? ' / HR' : ''}`.padEnd(44)} ${String(r.n).padStart(6)}`);
  await group('Users by employment state', 'user', 'employmentState');
  await group('Asset status', 'companyAsset', 'status');
  await group('Asset ownership', 'companyAsset', 'ownership');
  await group('Asset condition', 'companyAsset', 'condition');
  await group('Allocations returned / workflow', 'assetAllocation', ['returned', 'workflowStatus']);
  await group('Repairs status', 'assetRepair', 'status');
  await group('Asset requests type / status', 'assetRequest', ['requestType', 'status']);
  await group('Asset forms purpose / status', 'assetForm', ['purpose', 'status']);
  await group('Leave requests status / stage', 'leaveRequest', ['status', 'approvalStage']);
  await group('Daily attendance status / state', 'dailyAttendance', ['status', 'evaluationState']);
  await group('Corrections status', 'attendanceRegularization', 'status');
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
