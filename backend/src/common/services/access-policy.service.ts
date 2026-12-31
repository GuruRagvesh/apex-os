import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ROLES } from '../../shared/constants/roles';
import { viewDepartmentOf } from './view-scope';
import { USER_ROW_WITH_ROLE_AND_DEPARTMENT } from '../prisma/user-row-select';

type UserLike = {
  id: string;
  role?: { name?: string; level?: number } | string;
  departmentId?: string | null;
  isHR?: boolean;
};

const SENSITIVE_USER_FIELDS = [
  'password',
  'ctcAnnual',
  'basicSalary',
  'salaryStructure',
  'bankName',
  'accountNumber',
  'ifscCode',
  'accountHolderName',
  'paymentMode',
  'panNumber',
  'aadhaarNumber',
  'uanNumber',
  'pfApplicable',
  'esicApplicable',
  'professionalTax',
  'taxRegime',
  'hrNotes',
  'employeeDocuments',
];

/** The only plain columns directoryUser() returns. */
const DIRECTORY_USER_FIELDS = [
  'id', 'name', 'email', 'employeeId', 'designation', 'avatar', 'photoUrl', 'isActive', 'departmentId', 'currentStatus', 'effectiveAvailabilityStatus',
];

@Injectable()
export class AccessPolicyService {
  constructor(private prisma: PrismaService) {}

  roleName(user?: UserLike | null): string {
    const role = user?.role as any;
    return typeof role === 'string' ? role : role?.name ?? '';
  }

  isAdmin(user?: UserLike | null): boolean {
    return [ROLES.ADMIN, ROLES.SUPER_ADMIN].includes(this.roleName(user) as any);
  }

  isSuperAdmin(user?: UserLike | null): boolean {
    return this.roleName(user) === ROLES.SUPER_ADMIN;
  }

  isHrOrAdmin(user?: UserLike | null): boolean {
    return Boolean(user?.isHR) || this.isAdmin(user);
  }

  /**
   * HR ADMIN: an administrator who also carries HR functional authority.
   *
   * A COMPOSED authority, not a seventh role. The canonical ladder stays at six
   * entries and this is derived from two facts already on the account, so
   * nothing downstream has to learn a new role name:
   *
   *   ADMIN            ordinary administrator
   *   ADMIN + isHR     HR ADMIN -- Admin powers AND the HR set
   *
   * Every other HR check in the codebase is `isHR || isAdmin`, so the union
   * falls out for free; this predicate exists for PRESENTATION and for the few
   * places that need to name the combination, not to grant anything on its own.
   */
  isHrAdmin(user?: UserLike | null): boolean {
    return this.isAdmin(user) && Boolean(user?.isHR);
  }

  async hydrateUser(user: UserLike | string): Promise<any> {
    const id = typeof user === 'string' ? user : user.id;
    return this.prisma.user.findUnique({
      where: { id },
      select: USER_ROW_WITH_ROLE_AND_DEPARTMENT,
    });
  }

  async managedDepartmentIds(user?: UserLike | null): Promise<string[]> {
    if (!user?.id) return [];
    const roleName = this.roleName(user);
    if (this.isAdmin(user)) return [];

    if (roleName === ROLES.MANAGER) {
      const access = await this.prisma.managerDeptAccess.findMany({
        where: { managerId: user.id },
        select: { departmentId: true },
      });
      const ids = access.map((row) => row.departmentId);
      if (user.departmentId) ids.push(user.departmentId);
      return [...new Set(ids)];
    }

    if (roleName === ROLES.TEAM_LEAD && user.departmentId) {
      return [user.departmentId];
    }

    return user.departmentId ? [user.departmentId] : [];
  }

  /**
   * The projects a user may see, as a Prisma where clause. Admins: all.
   * Managers and Team Leads: projects in a department they manage plus any
   * they belong to. Everyone else: only projects they belong to. The Projects
   * screens and the Analytics project filter both use this one rule.
   */
  async projectWhereForUser(user: UserLike): Promise<any> {
    const viewDept = viewDepartmentOf(user);
    if (viewDept) return { OR: [{ members: { some: { userId: user.id } } }, { departmentId: viewDept }] };
    if (this.isAdmin(user)) return {};
    const roleName = this.roleName(user);
    if (roleName === ROLES.MANAGER || roleName === ROLES.TEAM_LEAD) {
      const deptIds = await this.managedDepartmentIds(user);
      const clauses: any[] = [{ members: { some: { userId: user.id } } }];
      if (deptIds.length > 0) clauses.push({ departmentId: { in: deptIds } });
      return { OR: clauses };
    }
    return { members: { some: { userId: user.id } } };
  }

  async canViewUser(requester: UserLike, target: any): Promise<boolean> {
    if (!requester?.id || !target) return false;
    if (this.isHrOrAdmin(requester)) return true;
    if (requester.id === target.id) return true;

    const roleName = this.roleName(requester);
    if ([ROLES.MANAGER, ROLES.TEAM_LEAD].includes(roleName as any)) {
      const deptIds = await this.managedDepartmentIds(requester);
      return Boolean(target.departmentId && deptIds.includes(target.departmentId));
    }

    return false;
  }

  canViewPayroll(requester: UserLike, target: any): boolean {
    if (!requester?.id || !target) return false;
    return this.isHrOrAdmin(requester) || requester.id === target.id;
  }

  canEditPayroll(requester: UserLike): boolean {
    return this.isHrOrAdmin(requester);
  }

  canViewDocuments(requester: UserLike, target: any): boolean {
    if (!requester?.id || !target) return false;
    return this.isHrOrAdmin(requester) || requester.id === target.id;
  }

  canUploadDocuments(requester: UserLike, target: any): boolean {
    if (!requester?.id || !target) return false;
    return this.isHrOrAdmin(requester) || requester.id === target.id;
  }

  canVerifyDocuments(requester: UserLike): boolean {
    return this.isHrOrAdmin(requester);
  }

  assertAllowed(allowed: boolean, message = 'You do not have permission to perform this action'): void {
    if (!allowed) throw new ForbiddenException(message);
  }

  safeUser(user: any): any {
    if (!user) return user;
    const sanitized = { ...user };
    for (const field of SENSITIVE_USER_FIELDS) delete sanitized[field];
    // Directory consumers receive only the effective display state, never the
    // private override or expiry (especially for "Appear offline").
    if ('availabilityStatus' in sanitized) {
      const manual = sanitized.availabilityStatus !== 'AUTO' &&
        (!sanitized.availabilityExpiresAt || new Date(sanitized.availabilityExpiresAt).getTime() > Date.now());
      const automatic = sanitized.currentStatus === 'WORKING' ? 'AVAILABLE'
        : sanitized.currentStatus === 'ON_BREAK' ? 'BE_RIGHT_BACK'
        : sanitized.currentStatus === 'IDLE' ? 'AWAY' : 'OFFLINE';
      const effective = manual ? sanitized.availabilityStatus : automatic;
      sanitized.effectiveAvailabilityStatus = effective === 'APPEAR_OFFLINE' ? 'OFFLINE' : effective;
      delete sanitized.availabilityStatus;
      delete sanitized.availabilityExpiresAt;
    }
    return sanitized;
  }

  /**
   * A colleague in a team or directory list: what those lists show and nothing more. An allow-list,
   * so contact, address, birth and employment details (or a column added later) never reach them.
   */
  directoryUser(user: any): any {
    if (!user) return user;
    const safe = this.safeUser(user);
    const row: Record<string, unknown> = {};
    for (const field of DIRECTORY_USER_FIELDS) if (field in safe) row[field] = safe[field];
    if (safe.role) row.role = { id: safe.role.id, name: safe.role.name };
    if ('department' in safe) row.department = safe.department ? { id: safe.department.id, name: safe.department.name } : null;
    return row;
  }

  maskPayrollForSelf(user: any): any {
    const sanitized = { ...user };
    delete sanitized.password;
    delete sanitized.employeeDocuments;
    if (sanitized.accountNumber) {
      sanitized.accountNumber = '********' + String(sanitized.accountNumber).slice(-4);
    }
    if (sanitized.aadhaarNumber) {
      sanitized.aadhaarNumber = 'XXXX-XXXX-' + String(sanitized.aadhaarNumber).slice(-4);
    }
    if (sanitized.panNumber && String(sanitized.panNumber).length >= 5) {
      const pan = String(sanitized.panNumber);
      sanitized.panNumber = pan.slice(0, 2) + '*****' + pan.slice(-3);
    }
    return sanitized;
  }

  stripPayroll(user: any): any {
    return this.safeUser(user);
  }
}
