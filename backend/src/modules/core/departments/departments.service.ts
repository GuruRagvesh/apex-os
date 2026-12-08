import { Injectable, NotFoundException, BadRequestException, ConflictException, ForbiddenException, Optional } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { AccessPolicyService } from '../../../common/services/access-policy.service';
import { EventLoggerService, OperationalAction } from '../../../common/services/event-logger.service';
import { ROLES } from '../../../shared/constants/roles';
import { viewDepartmentOf, viewDepartmentPeopleWhere } from '../../../common/services/view-scope';

/**
 * The only User columns a department response may carry. An `include` of a
 * user relation returns every scalar on the row -- password hash, salary,
 * bank, PAN and Aadhaar included -- so department members and team leads are
 * always read through this select.
 */
const MEMBER_SELECT = {
  id: true,
  name: true,
  email: true,
  avatar: true,
  photoUrl: true,
  isActive: true,
  departmentId: true,
  role: { select: { id: true, name: true, level: true } },
} as const;

const MANAGER_SELECT = {
  id: true,
  name: true,
  email: true,
  avatar: true,
  photoUrl: true,
  isActive: true,
  role: { select: { id: true, name: true } },
};

/**
 * Head rows that stay readable. Legacy heads who are ADMIN or SUPER_ADMIN are
 * still shown as the department head; only a MANAGER may be newly assigned.
 */
const MANAGER_ASSIGNABLE_ROLES = ['MANAGER', 'ADMIN', 'SUPER_ADMIN'];
/** Departments redesign: a department is led by a Manager. Admin (CEO) is outside every department hierarchy. */
const NEW_HEAD_ROLE = 'MANAGER';

export const DEPARTMENT_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

/** The image type read from the file's own bytes; the declared mimetype must agree with it. */
function detectImageType(bytes: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

type DepartmentManagerCard = { id: string; name: string; photoUrl: string | null };

@Injectable()
export class DepartmentsService {
  constructor(
    private prisma: PrismaService,
    private access: AccessPolicyService,
    @Optional() private eventLogger?: EventLoggerService,
  ) {}

  /**
   * The Manager shown on department cards ("Manager: {name}"): the department
   * head when that head has the MANAGER role. A legacy ADMIN/SUPER_ADMIN head
   * stays in `departmentHead` but is not shown as the Manager, because Admin
   * is not part of any department hierarchy.
   */
  private async managersByDepartment(departmentIds: string[]): Promise<Map<string, DepartmentManagerCard>> {
    const result = new Map<string, DepartmentManagerCard>();
    if (departmentIds.length === 0) return result;
    const rows = await this.prisma.managerDeptAccess.findMany({
      where: {
        departmentId: { in: departmentIds },
        manager: { isActive: true, role: { name: NEW_HEAD_ROLE } },
      },
      select: { departmentId: true, manager: { select: { id: true, name: true, photoUrl: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    for (const row of rows ?? []) {
      if (!result.has(row.departmentId) && row.manager) result.set(row.departmentId, row.manager);
    }
    return result;
  }

  // Product rule: a department has exactly one Department Head, sourced from ManagerDeptAccess —
  // not a guess from department membership/role. Schema still allows multiple rows for a department
  // (no DB-level uniqueness change yet), so this defensively picks one deterministic row instead of
  // throwing if legacy/accidental duplicate data exists.
  async selectDepartmentHead(departmentId: string) {
    const rows = await this.prisma.managerDeptAccess.findMany({
      where: {
        departmentId,
        manager: { isActive: true, role: { name: { in: MANAGER_ASSIGNABLE_ROLES } } },
      },
      include: { manager: { select: MANAGER_SELECT } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    if (rows.length === 0) return null;
    return { ...rows[0].manager, accessLevel: rows[0].accessLevel };
  }

  /**
   * Departments the caller may see. An admin with a top-bar department sees
   * only that one (view-scope.ts) unless `includeAll` is asked for: the top-bar
   * switcher itself and edit forms (e.g. moving a person) need every department.
   */
  async findAll(user?: any, includeAll = false) {
    let where: any = {};
    const viewDept = includeAll ? null : viewDepartmentOf(user);
    if (viewDept) {
      where = { id: viewDept };
    } else if (!this.access.isAdmin(user)) {
      const deptIds = await this.access.managedDepartmentIds(user);
      if (deptIds.length === 0) return [];
      where = { id: { in: deptIds } };
    }

    const departments = await this.prisma.department.findMany({
      where,
      include: {
        _count: {
          select: {
            users: { where: { isActive: true } },
            tickets: { where: { status: { notIn: ['PENDING_APPROVAL', 'DONE', 'CLOSED'] } } },
            projects: true,
            managerAccess: { where: { manager: { isActive: true } } },
          },
        },
        users: {
          where: { isActive: true, role: { name: { in: ['MANAGER', 'TEAM_LEAD'] } } },
          select: MEMBER_SELECT,
          orderBy: { role: { level: 'asc' } },
          take: 1,
        },
      },
      orderBy: { name: 'asc' },
    });

    // Active tickets use the same "department's tickets" rule as the Tickets
    // page and Kanban: filed under the department, or assigned to or created
    // by its people. Counting only tickets filed under it disagreed with them.
    const activeTicketCounts = await Promise.all(departments.map((d) => this.prisma.ticket.count({
      where: {
        status: { notIn: ['PENDING_APPROVAL', 'DONE', 'CLOSED'] },
        OR: [
          { departmentId: d.id },
          { assignedTo: viewDepartmentPeopleWhere(d.id) },
          { createdBy: viewDepartmentPeopleWhere(d.id) },
          { assignees: { some: { user: viewDepartmentPeopleWhere(d.id) } } },
        ],
      },
    })));

    // Department cards show active and inactive members and active projects.
    const ids = departments.map((d) => d.id);
    const [inactiveRows, activeProjectRows] = await Promise.all([
      this.prisma.user.groupBy({ by: ['departmentId'], where: { departmentId: { in: ids }, isActive: false }, _count: { _all: true } }),
      this.prisma.project.groupBy({ by: ['departmentId'], where: { departmentId: { in: ids }, status: 'ACTIVE' }, _count: { _all: true } }),
    ]);
    const countOf = (rows: any[], id: string) => rows.find((r) => r.departmentId === id)?._count?._all ?? 0;
    const managers = await this.managersByDepartment(ids);

    // Scalars (name, description, photoUrl, legacy color) come through `...d`.
    return departments.map((d, index) => ({
      ...d,
      manager: managers.get(d.id) ?? null,
      // Compatibility only: the first active MANAGER or TEAM_LEAD member. Use `manager`.
      teamLead: d.users[0] ?? null,
      activeTickets: activeTicketCounts[index],
      activeMembers: d._count.users,
      inactiveMembers: countOf(inactiveRows, d.id),
      activeProjects: countOf(activeProjectRows, d.id),
      managerCount: d._count.managerAccess,
      hasDepartmentHead: d._count.managerAccess > 0,
    }));
  }

  /**
   * Who may read one department's detail (members, open tickets, head):
   * admins and HR company-wide, a manager or team lead for a department they
   * manage. Employees and interns are refused. The UI decides what to show;
   * this is the enforcement.
   */
  private async assertCanViewDepartment(user: any, departmentId: string): Promise<void> {
    if (this.access.isHrOrAdmin(user)) return;
    const roleName = this.access.roleName(user);
    if (roleName === ROLES.MANAGER || roleName === ROLES.TEAM_LEAD) {
      const deptIds = await this.access.managedDepartmentIds(user);
      if (deptIds.includes(departmentId)) return;
    }
    throw new ForbiddenException('You do not have permission to view this department');
  }

  async findOne(id: string, user?: any) {
    const exists = await this.prisma.department.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw new NotFoundException('Department not found');
    await this.assertCanViewDepartment(user, id);

    const dept = await this.prisma.department.findUnique({
      where: { id },
      include: {
        users: {
          where: { isActive: true },
          select: {
            ...MEMBER_SELECT,
            _count: { select: { assignedTickets: true } },
          },
          orderBy: { name: 'asc' },
        },
        tickets: {
          where: { status: { notIn: ['PENDING_APPROVAL', 'DONE', 'CLOSED'] } },
          include: {
            assignedTo: { select: { id: true, name: true, avatar: true } },
            createdBy: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
        _count: {
          select: {
            users: { where: { isActive: true } },
            tickets: { where: { status: { notIn: ['PENDING_APPROVAL', 'DONE', 'CLOSED'] } } },
            projects: true,
          },
        },
      },
    });

    if (!dept) throw new NotFoundException('Department not found');

    const pendingLeave = await this.prisma.leaveRequest.count({
      where: { user: { departmentId: id }, status: 'PENDING' },
    });

    const teamLead =
      dept.users.find((u) => ['MANAGER', 'TEAM_LEAD'].includes((u as any).role?.name)) ?? null;

    const departmentHead = await this.selectDepartmentHead(id);
    const manager: DepartmentManagerCard | null = departmentHead && departmentHead.role?.name === NEW_HEAD_ROLE
      ? { id: departmentHead.id, name: departmentHead.name, photoUrl: departmentHead.photoUrl ?? null }
      : null;

    return {
      ...dept,
      manager,
      teamLead,
      departmentHead,
      // Compatibility shape for existing consumers — at most one entry now that a
      // department head is singular.
      managers: departmentHead ? [departmentHead] : [],
      stats: {
        totalMembers: dept._count.users,
        activeTickets: dept._count.tickets,
        pendingLeave,
        projects: dept._count.projects,
      },
    };
  }

  async getManagers(departmentId: string, user?: any) {
    const dept = await this.prisma.department.findUnique({ where: { id: departmentId }, select: { id: true } });
    if (!dept) throw new NotFoundException('Department not found');
    await this.assertCanViewDepartment(user, departmentId);
    const head = await this.selectDepartmentHead(departmentId);
    return head ? [head] : [];
  }

  async addManager(departmentId: string, userId: string) {
    const dept = await this.prisma.department.findUnique({ where: { id: departmentId }, select: { id: true } });
    if (!dept) throw new NotFoundException('Department not found');

    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: MANAGER_SELECT });
    if (!user) throw new NotFoundException('User not found');
    if (!user.isActive) {
      throw new BadRequestException('Cannot assign an inactive user as a department manager');
    }
    if ((user.role?.name ?? '') !== NEW_HEAD_ROLE) {
      throw new BadRequestException('Only a Manager can lead a department.');
    }

    const existing = await this.prisma.managerDeptAccess.findUnique({
      where: { managerId_departmentId: { managerId: userId, departmentId } },
    });
    if (existing) {
      // Already the department head — no-op, return clean success.
      return { ...user, accessLevel: existing.accessLevel };
    }

    // Department head is singular: assigning a new head replaces any existing one(s),
    // including legacy duplicate rows from before this rule existed.
    const [, created] = await this.prisma.$transaction([
      this.prisma.managerDeptAccess.deleteMany({ where: { departmentId } }),
      this.prisma.managerDeptAccess.create({
        data: { managerId: userId, departmentId, accessLevel: 'FULL' },
      }),
    ]);
    return { ...user, accessLevel: created.accessLevel };
  }

  async removeManager(departmentId: string, userId: string) {
    const existing = await this.prisma.managerDeptAccess.findUnique({
      where: { managerId_departmentId: { managerId: userId, departmentId } },
    });
    if (!existing) {
      throw new NotFoundException('This user is not assigned as a manager of this department');
    }
    await this.prisma.managerDeptAccess.delete({ where: { id: existing.id } });
    return { success: true };
  }

  private cleanName(value: unknown): string {
    const name = typeof value === 'string' ? value.trim() : '';
    if (!name) throw new BadRequestException('Department name is required');
    if (name.length > 100) throw new BadRequestException('Department name must be at most 100 characters');
    return name;
  }

  private cleanDescription(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    if (typeof value !== 'string') throw new BadRequestException('Description must be text');
    const description = value.trim();
    if (description.length > 500) throw new BadRequestException('Description must be at most 500 characters');
    return description || null;
  }

  private async writeDepartment<T>(name: string | undefined, write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error: any) {
      if (error?.code === 'P2002') throw new ConflictException(`A department named "${name}" already exists`);
      if (error?.code === 'P2025') throw new NotFoundException('Department not found');
      throw error;
    }
  }

  /** Colour is optional and no longer shown; the column keeps its default. */
  async create(data: { name: string; description?: string; color?: string }) {
    const name = this.cleanName(data?.name);
    const description = this.cleanDescription(data?.description);
    const color = typeof data?.color === 'string' && data.color.trim() ? data.color.trim() : undefined;
    return this.writeDepartment(name, () => this.prisma.department.create({
      data: { name, description, ...(color ? { color } : {}) },
    }));
  }

  /**
   * Edit department: name and description (photo has its own routes). A
   * legacy `color` is still accepted so older screens keep working. Other
   * fields in the body are ignored.
   */
  async update(id: string, data: { name?: string; description?: string | null; color?: string }) {
    const patch: { name?: string; description?: string | null; color?: string } = {};
    if (data?.name !== undefined) patch.name = this.cleanName(data.name);
    if (data?.description !== undefined) patch.description = this.cleanDescription(data.description);
    if (typeof data?.color === 'string' && data.color.trim()) patch.color = data.color.trim();
    if (Object.keys(patch).length === 0) throw new BadRequestException('Nothing to update');
    return this.writeDepartment(patch.name, () => this.prisma.department.update({ where: { id }, data: patch }));
  }

  /** Department profile photo: JPG, PNG or WebP up to 5 MB, stored as a data URL like a user's photo. */
  async uploadPhoto(id: string, file: Express.Multer.File | undefined, actorId?: string): Promise<{ photoUrl: string }> {
    const dept = await this.prisma.department.findUnique({ where: { id }, select: { id: true } });
    if (!dept) throw new NotFoundException('Department not found');
    if (!file?.buffer?.length) throw new BadRequestException('Choose an image for the department photo');
    if (file.size > DEPARTMENT_PHOTO_MAX_BYTES || file.buffer.length > DEPARTMENT_PHOTO_MAX_BYTES) {
      throw new BadRequestException('Department photo must be at most 5 MB');
    }
    const detected = detectImageType(file.buffer);
    if (!detected || detected !== file.mimetype) {
      throw new BadRequestException('Use a JPG, PNG or WebP image for the department photo');
    }
    const photoUrl = `data:${detected};base64,${file.buffer.toString('base64')}`;
    await this.prisma.department.update({ where: { id }, data: { photoUrl } });
    this.eventLogger?.log({
      actorId: actorId ?? 'system', entityType: 'Department', entityId: id, action: OperationalAction.PHOTO_UPLOADED,
    }).catch(() => {});
    return { photoUrl };
  }

  async removePhoto(id: string, actorId?: string) {
    const dept = await this.prisma.department.findUnique({ where: { id }, select: { id: true } });
    if (!dept) throw new NotFoundException('Department not found');
    await this.prisma.department.update({ where: { id }, data: { photoUrl: null } });
    this.eventLogger?.log({
      actorId: actorId ?? 'system', entityType: 'Department', entityId: id, action: OperationalAction.PHOTO_REMOVED,
    }).catch(() => {});
    return { success: true };
  }

  async remove(id: string) {
    const dept = await this.prisma.department.findUnique({ where: { id }, select: { id: true, name: true } });
    if (!dept) throw new NotFoundException('Department not found');

    // Block on operational/historical data — these must be preserved or reassigned.
    // Teams are checked too (owner, 2 Dec): the database refuses to delete a department that
    // still has teams, which used to surface as a bare "Internal server error". Tickets count
    // every way they name the department, so none silently lose it.
    const [activeUsers, allTickets, projects, teams] = await Promise.all([
      this.prisma.user.count({ where: { departmentId: id, isActive: true } }),
      this.prisma.ticket.count({ where: { OR: [{ departmentId: id }, { requestingDepartmentId: id }, { targetDepartmentId: id }] } }),
      this.prisma.project.count({ where: { departmentId: id } }),
      this.prisma.team.findMany({ where: { departmentId: id }, select: { name: true }, orderBy: { name: 'asc' } }),
    ]);

    if (activeUsers > 0) {
      throw new ConflictException(
        `"${dept.name}" has ${activeUsers} active member${activeUsers > 1 ? 's' : ''}. Reassign them to another department first.`,
      );
    }
    if (allTickets > 0) {
      throw new ConflictException(
        `"${dept.name}" has ${allTickets} ticket${allTickets > 1 ? 's' : ''} (including historical). Archive this department instead of deleting it, or reassign all tickets first.`,
      );
    }
    if (projects > 0) {
      throw new ConflictException(
        `"${dept.name}" has ${projects} linked project${projects > 1 ? 's' : ''}. Reassign them before deleting this department.`,
      );
    }

    if (teams.length > 0) {
      const names = teams.slice(0, 3).map((t) => t.name).join(', ') + (teams.length > 3 ? ` and ${teams.length - 3} more` : '');
      throw new ConflictException(
        `"${dept.name}" still has ${teams.length} team${teams.length > 1 ? 's' : ''} (${names}). Delete ${teams.length > 1 ? 'them' : 'it'} on the department page first.`,
      );
    }

    // ManagerDeptAccess rows are permission links, not operational data.
    // Safe to remove automatically when no users, tickets, projects or teams remain.
    try {
      await this.prisma.$transaction([
        this.prisma.managerDeptAccess.deleteMany({ where: { departmentId: id } }),
        this.prisma.department.delete({ where: { id } }),
      ]);
    } catch (error: any) {
      // Anything else the database still links to this department gets plain words, not a 500.
      if (error?.code === 'P2003') {
        throw new ConflictException(`"${dept.name}" is still linked to other records, so it can't be deleted yet.`);
      }
      if (error?.code === 'P2025') throw new NotFoundException('Department not found');
      throw error;
    }
  }
}
