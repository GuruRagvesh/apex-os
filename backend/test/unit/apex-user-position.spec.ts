/**
 * The canonical Apex position: `User.designation`, resolved and trimmed once on the server and returned by /auth/me (and login) as
 * `position`. It never comes from the Sales CRM membership label, CRM functions or the Apex role name.
 */
import 'reflect-metadata';
import { readFileSync } from 'fs';
import { AuthController } from '../../src/modules/core/auth/auth.controller';
import { AuthService } from '../../src/modules/core/auth/auth.service';
import { resolveApexPosition } from '../../src/modules/core/users/user-position';

describe('resolveApexPosition', () => {
  it('returns the stored designation, trimmed', () => {
    expect(resolveApexPosition({ designation: 'Chief Executive Officer' })).toBe('Chief Executive Officer');
    expect(resolveApexPosition({ designation: '  Sales Executive \n' })).toBe('Sales Executive');
  });

  it('returns null only when Apex has no position: null, undefined, empty or whitespace-only', () => {
    for (const value of [null, undefined, '', '   ', '\n\t ']) expect(resolveApexPosition({ designation: value as any })).toBeNull();
    expect(resolveApexPosition(null)).toBeNull();
    expect(resolveApexPosition(undefined)).toBeNull();
    expect(resolveApexPosition({} as any)).toBeNull();
  });

  it('ignores the CRM membership label, CRM functions, the CRM display name and the Apex role name', () => {
    const user: any = {
      designation: null,
      role: { name: 'SUPER_ADMIN' },
      salesCrmMember: { roleLabel: 'Sales Head', displayName: 'Sudhir Admin', departmentId: 'd1' },
      salesCrmAccessProfile: { functions: [{ function: 'LEADERSHIP' }, { function: 'SALES' }] },
      departmentMemberships: [{ isPrimary: true, designation: null }],
    };
    expect(resolveApexPosition(user)).toBeNull(); // nothing is derived from any of them
    expect(resolveApexPosition({ ...user, designation: 'Chief of Staff' })).toBe('Chief of Staff'); // and none of them overrides the real value
  });

  it('is the only position logic: it reads the designation and nothing else (no role, label or function terms in its code)', () => {
    const source = readFileSync(require.resolve('../../src/modules/core/users/user-position.ts'), 'utf8');
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/roleLabel|\.role\b|accessProfile|salesCrm|ADMIN|MANAGER|membership|displayName/i);
    expect(code).toMatch(/designation/);
  });
});

describe('/auth/me and the login response carry the resolved position', () => {
  const stored = (over: Record<string, any> = {}) => ({ id: 'u1', name: 'Paresh Placeman', email: 'p@x.test', password: 'HASH-NEVER-RETURNED', designation: '  Chief Executive Officer ', role: { id: 'r', name: 'ADMIN', level: 2 }, department: { id: 'd', name: 'Company / Operations', color: '#000' }, ...over });
  const serviceWith = (user: any) => {
    const service: any = Object.create(AuthService.prototype);
    service.prisma = { user: { findUnique: jest.fn(async () => user) } };
    return service as AuthService;
  };

  it('getProfile keeps `designation` as stored, adds the trimmed `position`, and never returns the password', async () => {
    const profile: any = await serviceWith(stored()).getProfile('u1');
    expect(profile.position).toBe('Chief Executive Officer');
    expect(profile.designation).toBe('  Chief Executive Officer '); // raw, preserved for compatibility
    expect(profile).not.toHaveProperty('password');
    expect(profile.role.name).toBe('ADMIN');
  });

  it('a person with no designation gets position null (and the role is not turned into a position)', async () => {
    for (const designation of [null, '', '   ']) {
      const profile: any = await serviceWith(stored({ designation, role: { id: 'r', name: 'SUPER_ADMIN', level: 1 } })).getProfile('u1');
      expect(profile.position).toBeNull();
      expect(JSON.stringify(profile.position)).not.toMatch(/super/i);
    }
  });

  it('a changed designation shows up on the very next /auth/me (nothing is cached)', async () => {
    const user: any = stored({ designation: 'Sales Executive' });
    const service = serviceWith(user);
    expect(((await service.getProfile('u1')) as any).position).toBe('Sales Executive');
    user.designation = 'Senior Sales Executive';
    expect(((await service.getProfile('u1')) as any).position).toBe('Senior Sales Executive');
  });

  it('the controller returns the Apex profile unchanged plus the CRM summary: position is not touched by the CRM side', async () => {
    const authService: any = { getProfile: jest.fn(async () => ({ id: 'u1', name: 'Sudhir SuperAdmin', designation: null, position: null })) };
    const crm: any = {
      snapshot: jest.fn(async () => ({ userId: 'u1', hasWorkspaceAccess: true, status: 'ACTIVE', accessSource: 'ROLE', startsAt: null, expiresAt: null, functions: [], actions: [], scope: { level: 'COMPANY', departmentIds: [], teamIds: [], overridden: false }, evaluatedAt: 'x' })),
      crmDisplayNameOf: jest.fn(async () => 'Sudhir Admin'),
    };
    const result: any = await new AuthController(authService, crm).getProfile({ id: 'u1' });
    expect(result.position).toBeNull();
    expect(result.name).toBe('Sudhir SuperAdmin'); // the Apex name; the CRM display name travels under salesCrm only
    expect(result.salesCrm.displayName).toBe('Sudhir Admin');
    expect(Object.keys(result.salesCrm)).not.toContain('roleLabel');
  });

  it('login and /auth/me return the same canonical position for the same person (padded, blank and missing values included)', async () => {
    const bcrypt = require('bcryptjs');
    const hash = await bcrypt.hash('correct horse battery staple', 4);
    for (const designation of ['  Chief Executive Officer ', 'Sales Executive', '   ', '', null]) {
      const user: any = stored({ designation, password: hash, isActive: true, isSystemAccount: false, passwordSetupRequired: false, accessEndsAt: null });
      const service: any = Object.create(AuthService.prototype);
      service.prisma = { user: { findFirst: jest.fn(async () => user), findUnique: jest.fn(async () => user), update: jest.fn(async () => user) }, attendanceEvent: { create: jest.fn(async () => ({})) } };
      service.eventLogger = { log: jest.fn(async () => undefined) };
      service.generateTokens = jest.fn(async () => ({ accessToken: 'a', refreshToken: 'r' }));
      const loggedIn: any = await service.login({ email: 'p@x.test', password: 'correct horse battery staple' });
      const me: any = await service.getProfile('u1');
      expect(loggedIn.user.position).toBe(me.position);
      expect(loggedIn.user.designation).toBe(me.designation); // both keep the raw stored value
      expect(loggedIn.user).not.toHaveProperty('password');
      expect(me).not.toHaveProperty('password');
    }
  });
});
