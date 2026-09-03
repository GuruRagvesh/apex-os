import { ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import { AttendanceSettingsService } from '../../src/modules/platform/attendance/settings/attendance-settings.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';

/**
 * Attendance Settings authority.
 *
 * The screen HR uses to hand out a capability is exactly the screen that must
 * not be able to hand out the authority required to use it. Most of what
 * follows is about that.
 */

const KOMAL = {
  id: 'u-komal',
  role: { name: 'TEAM_LEAD' },
  isHR: false,
  isAttendanceDataOperator: true,
};
const HR = { id: 'u-hr', role: { name: 'MANAGER' }, isHR: true };
const ADMIN = { id: 'u-admin', role: { name: 'ADMIN' } };
const SUPER = { id: 'u-super', role: { name: 'SUPER_ADMIN' } };
const MANAGER = { id: 'u-mgr', role: { name: 'MANAGER' } };
const LEAD = { id: 'u-tl', role: { name: 'TEAM_LEAD' } };
const EMPLOYEE = { id: 'u-emp', role: { name: 'EMPLOYEE' } };
const INTERN = { id: 'u-int', role: { name: 'INTERN' } };

function rig(over: any = {}) {
  const target = {
    id: 'u-target',
    name: 'Target Person',
    email: 'target@example.invalid',
    employeeId: 'TE-500',
    isActive: over.isActive ?? true,
    isAttendanceDataOperator: over.alreadyOperator ?? false,
    isHR: over.targetIsHr ?? false,
    roleId: 'r-employee',
    role: { name: 'EMPLOYEE' },
  };

  const updates: any[] = [];
  const audit: any[] = [];
  let operators: any[] = over.operators ?? [];

  const prisma: any = {
    user: {
      findUnique: jest.fn(async () => (over.missing ? null : { ...target })),
      findMany: jest.fn(async ({ where }: any) => {
        if (where?.isAttendanceDataOperator === true) return operators;
        // The administrators query.
        return over.administrators ?? [];
      }),
      update: jest.fn(async ({ where, data, select }: any) => {
        updates.push({ where, data });
        Object.assign(target, data);
        if (data.isAttendanceDataOperator === true) {
          operators = [...operators, { ...target, role: { name: target.role.name } }];
        } else {
          operators = operators.filter((o) => o.id !== target.id);
        }
        void select;
        // Simulates a future bug in which the write touches more than the one
        // column, so the invariant assertion can be shown to actually fire.
        if (over.corruptUpdate) return { ...target, isHR: true, roleId: 'r-admin' };
        return { ...target };
      }),
    },
  };

  const accessPolicy = new AccessPolicyService(prisma);
  const eventLogger: any = { log: jest.fn(async (e: any) => void audit.push(e)) };
  const service = new AttendanceSettingsService(prisma, accessPolicy, eventLogger);

  return { service, prisma, updates, audit, target, get operators() { return operators; } };
}

// ════════════════════════════════════════════════════════════════════════════
describe('who may open attendance settings', () => {
  it.each([
    ['HR', HR],
    ['an admin', ADMIN],
    ['a super admin', SUPER],
  ])('1. %s may administer', async (_label, actor) => {
    const { service } = rig();
    expect(() => service.assertMayAdminister(actor)).not.toThrow();
  });

  it.each([
    ['an employee', EMPLOYEE],
    ['an intern', INTERN],
    ['a manager', MANAGER],
    ['a team lead', LEAD],
  ])('2. %s may not', async (_label, actor) => {
    const { service } = rig();
    expect(() => service.assertMayAdminister(actor)).toThrow(ForbiddenException);
  });

  it('3. THE DATA OPERATOR FLAG GRANTS NO SETTINGS AUTHORITY', async () => {
    // Komal-shaped: a team lead who is also a data operator. She reaches the
    // importer and stops there. If the operator flag ever appeared in the
    // authority check, an operational capability would silently have become an
    // administrative one.
    const { service } = rig();
    expect(() => service.assertMayAdminister(KOMAL)).toThrow(ForbiddenException);

    await expect(service.listDataOperators(KOMAL)).rejects.toThrow(ForbiddenException);
    await expect(service.addDataOperator(KOMAL, 'u-target')).rejects.toThrow(ForbiddenException);
    await expect(service.removeDataOperator(KOMAL, 'u-target')).rejects.toThrow(ForbiddenException);
    await expect(service.authoritySummary(KOMAL)).rejects.toThrow(ForbiddenException);
  });

  it('4. an operator who is ALSO HR gets in on the HR authority, not the flag', async () => {
    // Proves the previous test is about the flag rather than about that person.
    const { service } = rig();
    expect(() =>
      service.assertMayAdminister({ ...KOMAL, isHR: true }),
    ).not.toThrow();
  });

  it('5. every mutating route is gated, not just the read', async () => {
    const { service, updates } = rig();
    await expect(service.addDataOperator(EMPLOYEE, 'u-target')).rejects.toThrow(ForbiddenException);
    await expect(service.removeDataOperator(EMPLOYEE, 'u-target')).rejects.toThrow(ForbiddenException);
    // Nothing was written on the way to being refused.
    expect(updates).toEqual([]);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('granting the operator capability', () => {
  it('6. changes exactly one column', async () => {
    const { service, updates } = rig();
    await service.addDataOperator(HR, 'u-target');

    expect(updates).toHaveLength(1);
    // THE ASSERTION THAT MATTERS. A settings screen that could write roleId or
    // isHR would be a privilege-escalation path wearing a form.
    expect(Object.keys(updates[0].data)).toEqual(['isAttendanceDataOperator']);
    expect(updates[0].data.isAttendanceDataOperator).toBe(true);
  });

  it('7. cannot touch role, HR status, or anything else', async () => {
    const { service, updates, target } = rig();
    await service.addDataOperator(HR, 'u-target');

    const written = updates[0].data;
    for (const forbidden of ['roleId', 'isHR', 'departmentId', 'password', 'email', 'isActive']) {
      expect(written).not.toHaveProperty(forbidden);
    }
    expect(target.isHR).toBe(false);
    expect(target.roleId).toBe('r-employee');
  });

  it('8. revoking is equally narrow', async () => {
    const { service, updates } = rig({ alreadyOperator: true });
    await service.removeDataOperator(HR, 'u-target');

    expect(Object.keys(updates[0].data)).toEqual(['isAttendanceDataOperator']);
    expect(updates[0].data.isAttendanceDataOperator).toBe(false);
  });

  it('8b. a write that touched role or HR status is refused, loudly', async () => {
    // Defence in depth, and now tested rather than decorative. If a future
    // change ever made this update touch more than the one column, the service
    // refuses instead of quietly granting HR authority from a settings screen.
    const { service } = rig({ corruptUpdate: true });
    await expect(service.addDataOperator(HR, 'u-target')).rejects.toThrow(
      /altered role or HR authority/i,
    );
  });

  it('9. an unknown user is refused rather than silently created', async () => {
    const { service, updates } = rig({ missing: true });
    await expect(service.addDataOperator(HR, 'nobody')).rejects.toThrow(NotFoundException);
    expect(updates).toEqual([]);
  });

  it('10. an inactive account cannot be granted a capability', async () => {
    const { service, updates } = rig({ isActive: false });
    await expect(service.addDataOperator(HR, 'u-target')).rejects.toThrow(BadRequestException);
    expect(updates).toEqual([]);
  });

  it('11. granting twice writes once and says nothing changed', async () => {
    const { service, updates, audit } = rig({ alreadyOperator: true });
    const result = await service.addDataOperator(HR, 'u-target');

    expect(result.changed).toBe(false);
    expect(updates).toEqual([]);
    // No audit entry recording a change that did not happen.
    expect(audit).toEqual([]);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the audit trail', () => {
  it('12. records who, whom, and the before/after', async () => {
    const { service, audit } = rig();
    await service.addDataOperator(HR, 'u-target');

    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actorId: 'u-hr',
      entityType: 'User',
      entityId: 'u-target',
      action: 'ATTENDANCE_DATA_OPERATOR_GRANTED',
      fromState: 'false',
      toState: 'true',
    });
    expect(audit[0].metadata.subject.email).toBe('target@example.invalid');
  });

  it('13. records explicitly that role and HR status did not move', async () => {
    // So an auditor can see the narrowness of the grant from the event alone,
    // without having to go and diff the user row.
    const { service, audit } = rig();
    await service.addDataOperator(HR, 'u-target');

    expect(audit[0].metadata.roleIdUnchanged).toBe(true);
    expect(audit[0].metadata.isHrUnchanged).toBe(true);
  });

  it('14. a revocation is a distinct action, not the same one inverted', async () => {
    const { service, audit } = rig({ alreadyOperator: true });
    await service.removeDataOperator(ADMIN, 'u-target');

    expect(audit[0].action).toBe('ATTENDANCE_DATA_OPERATOR_REVOKED');
    expect(audit[0].actorId).toBe('u-admin');
    expect(audit[0].fromState).toBe('true');
    expect(audit[0].toState).toBe('false');
  });

  it('15. a failed audit write never fails the grant', async () => {
    // The capability change is the operation; the log is a record of it. A
    // logging outage must not become an inability to administer.
    const { service } = rig();
    (service as any).eventLogger.log = jest.fn().mockRejectedValue(new Error('logger down'));
    await expect(service.addDataOperator(HR, 'u-target')).resolves.toMatchObject({ changed: true });
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the authority summary shows authority without conferring it', () => {
  it('16. lists administrators and operators separately', async () => {
    const { service } = rig({
      administrators: [
        { id: 'u-hr', name: 'HR', email: 'hr@x.invalid', isHR: true, role: { name: 'MANAGER' } },
      ],
      operators: [
        { id: 'u-komal', name: 'Komal', email: 'finance@x.invalid', employeeId: 'TE-901',
          isHR: false, role: { name: 'TEAM_LEAD' } },
      ],
    });

    const summary = await service.authoritySummary(HR);
    expect(summary.administrators).toHaveLength(1);
    expect(summary.operators).toHaveLength(1);
    expect(summary.operators[0].isHR).toBe(false);
  });

  it('17. says where HR authority is actually managed', async () => {
    const { service } = rig();
    const summary = await service.authoritySummary(HR);
    expect(summary.note).toMatch(/People \/ Administration/i);
    expect(summary.administrators.every((a: any) => a.grantedHere === false)).toBe(true);
  });

  it('18. the service exposes no way to WRITE isHR or roleId at all', async () => {
    // Structural, not behavioural: there is no code path, so no future caller
    // can find one. Scoped to `data:` blocks -- reading isHR to display who
    // holds authority is the point of this screen; writing it is the thing
    // that must be impossible.
    const source = require('fs').readFileSync(
      require('path').resolve(
        __dirname,
        '../../src/modules/platform/attendance/settings/attendance-settings.service.ts',
      ),
      'utf8',
    );

    // The leading boundary matters: `metadata:` contains `data:`, and matching
    // it would test the audit payload rather than the write.
    const writes = [...source.matchAll(/(?:^|[^a-zA-Z])data:\s*\{([^}]*)\}/gm)].map((m) => m[1]);
    expect(writes.length).toBeGreaterThan(0);
    for (const block of writes) {
      expect(block).not.toContain('isHR');
      expect(block).not.toContain('roleId');
      // Exactly one field may be written from this service, ever.
      const fields = [...block.matchAll(/(\w+)\s*:/g)].map((m) => m[1]);
      expect(fields).toEqual(['isAttendanceDataOperator']);
    }

    // And no spread that could smuggle a caller-supplied field into a write.
    expect(source).not.toContain('...data');
    expect(source).not.toContain('...body');
    expect(source).not.toContain('...input');
  });
});
