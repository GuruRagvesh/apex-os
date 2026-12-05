/**
 * Login and /auth/me send only the fields the browser needs. Pay, bank,
 * government ID, personal and internal lifecycle columns never leave the
 * server through them (they used to: the whole user row minus the password).
 */
import 'reflect-metadata';
import { AuthService } from '../../src/modules/core/auth/auth.service';
import { AUTH_USER_FIELDS, toAuthUser } from '../../src/modules/core/auth/auth-user';

const SENSITIVE = [
  'password', 'ctcAnnual', 'basicSalary', 'salaryStructure', 'paymentMode', 'taxRegime', 'pfApplicable', 'esicApplicable', 'professionalTax',
  'bankName', 'accountNumber', 'ifscCode', 'accountHolderName', 'panNumber', 'aadhaarNumber', 'uanNumber',
  'dateOfBirth', 'bloodGroup', 'currentAddress', 'permanentAddress', 'phone', 'personalEmail', 'legalName', 'gender',
  'emergencyName', 'emergencyPhone', 'emergencyRelation', 'hrNotes', 'verificationStatus', 'verifiedBy',
  'sessionsRevokedAt', 'accessEndsAt', 'passwordSetupRequired', 'isSystemAccount', 'employmentState', 'scheduledActivationOn',
];

const row = (over: Record<string, unknown> = {}) => {
  const r: Record<string, unknown> = {
    id: 'u1', email: 'person@integration.invalid', name: 'Test Person', avatar: null, photoUrl: null, bio: null,
    designation: ' Analyst ', mustChangePassword: false, isActive: true, roleId: 'r1', departmentId: 'd1',
    employeeId: 'EMP-001', reportingManager: 'Another Person', currentStatus: 'OFFLINE',
    role: { id: 'r1', name: 'EMPLOYEE', level: 5, description: 'internal note', createdAt: new Date() },
    department: { id: 'd1', name: 'Operations', color: '#10b981', description: 'internal note', createdAt: new Date() },
    isSystemAccount: false, passwordSetupRequired: false, accessEndsAt: null, employmentState: 'ACTIVE', scheduledActivationOn: null,
    ...over,
  };
  for (const k of SENSITIVE) if (!(k in r)) r[k] = `secret-${k}`;
  return r;
};

describe('toAuthUser', () => {
  it('keeps only the safe list, with role and department trimmed to what the UI reads', () => {
    const out: any = toAuthUser(row() as any);
    expect(Object.keys(out).sort()).toEqual([...AUTH_USER_FIELDS, 'role', 'department', 'position'].sort());
    expect(out.role).toEqual({ id: 'r1', name: 'EMPLOYEE', level: 5 });
    expect(out.department).toEqual({ id: 'd1', name: 'Operations', color: '#10b981' });
    expect(out.position).toBe('Analyst');
    for (const k of SENSITIVE) expect(out).not.toHaveProperty(k);
  });

  it('keeps a missing department as null', () => {
    expect((toAuthUser(row({ department: null, departmentId: null }) as any) as any).department).toBeNull();
  });
});

describe('login and /auth/me responses', () => {
  const service = (user: any) => {
    const s: any = Object.create(AuthService.prototype);
    s.prisma = { user: { findFirst: jest.fn(async () => user), findUnique: jest.fn(async () => user), update: jest.fn(async () => user) }, attendanceEvent: { create: jest.fn(async () => ({})) } };
    s.jwtService = { sign: () => 'token', signAsync: async () => 'token' };
    s.eventLogger = { log: async () => undefined };
    s.generateTokens = async () => ({ accessToken: 'token' });
    return s as AuthService;
  };

  it('/auth/me carries no pay, bank, ID, personal or lifecycle field', async () => {
    const me: any = await service(row()).getProfile('u1');
    for (const k of SENSITIVE) expect(me).not.toHaveProperty(k);
    expect(me.role.name).toBe('EMPLOYEE');
  });

  it('login carries no pay, bank, ID, personal or lifecycle field', async () => {
    const bcrypt = require('bcryptjs');
    const res: any = await service(row({ password: await bcrypt.hash('a-test-only-value', 4) })).login({ email: 'person@integration.invalid', password: 'a-test-only-value' } as any);
    for (const k of SENSITIVE) expect(res.user).not.toHaveProperty(k);
    expect(res.user.id).toBe('u1');
    expect(res.accessToken).toBe('token');
  });
});
