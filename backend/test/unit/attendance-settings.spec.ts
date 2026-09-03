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

  prisma.weeklyOffPolicy = {
    findFirst: jest.fn(async () => over.weeklyOff ?? null),
  };

  const accessPolicy = new AccessPolicyService(prisma);
  const eventLogger: any = { log: jest.fn(async (e: any) => void audit.push(e)) };
  const settings: any = {
    get: jest.fn(async (key: string) =>
      key === 'attendance.payrollReportRecipient' ? over.recipients ?? null : over.processing ?? null,
    ),
  };
  const policyVersions: any = {
    resolvePolicyOn: jest.fn(async (kind: string) =>
      kind === 'ATTENDANCE_POLICY' ? over.activePolicy ?? null : over.activeShift ?? null,
    ),
    listVersions: jest.fn(async () => over.versions ?? []),
  };
  const service = new AttendanceSettingsService(
    prisma, accessPolicy, eventLogger, settings, policyVersions,
  );

  return {
    service, prisma, updates, audit, target, settings, policyVersions,
    get operators() { return operators; },
  };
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

// ════════════════════════════════════════════════════════════════════════════
describe('the settings snapshot', () => {
  const ACTIVE_POLICY = {
    id: 'ap-1', name: 'Default Attendance Policy', policyKey: 'ATT', version: 3,
    status: 'ACTIVE', effectiveFrom: new Date('2026-04-01'), effectiveTo: null,
    createdById: 'u-hr', approvedById: 'u-admin', approvedAt: new Date('2026-03-30'),
    minimumWorkingMinutes: 540, permittedBreakMinutes: 60,
    lateExemptionEnabled: true, regularizationEnabled: true, geoFenceEnabled: false,
    faceCaptureRequired: true, locationCaptureRequired: true,
    isActive: true, financialYear: '2026-2027',
    automaticHalfDayEnabled: false, minimumEffectiveWorkMinutes: null,
    afterPunchWindowAction: 'REQUIRE_REVIEW', insufficientHoursAction: 'REQUIRE_REVIEW',
  };

  it('19. is refused to everyone who may not administer', async () => {
    const { service } = rig();
    await expect(service.overview(KOMAL)).rejects.toThrow(ForbiddenException);
    await expect(service.overview(EMPLOYEE)).rejects.toThrow(ForbiddenException);
    await expect(service.overview(LEAD)).rejects.toThrow(ForbiddenException);
  });

  it('20. answers the whole landing page in one read', async () => {
    const { service } = rig({ activePolicy: ACTIVE_POLICY });
    const o = await service.overview(HR);

    // One call, not eight. The frontend should not have to understand the
    // backend module boundaries to render a settings page.
    for (const section of ['policy', 'calendar', 'dataOperators', 'finance',
                           'protectedState', 'invariants', 'capabilities']) {
      expect(o).toHaveProperty(section);
    }
  });

  it('21. CLASSIFIES FIELDS, so a dead column never becomes a control', async () => {
    const { service } = rig({ activePolicy: ACTIVE_POLICY });
    const o = await service.overview(HR);
    const byKey = Object.fromEntries(o.policy.active!.fields.map((f: any) => [f.key, f]));

    // These two are exactly the toggles an HR settings page wants to offer,
    // and nothing in the codebase reads either of them.
    expect(byKey.faceCaptureRequired.class).toBe('NOT_IMPLEMENTED');
    expect(byKey.locationCaptureRequired.class).toBe('NOT_IMPLEMENTED');
    expect(byKey.faceCaptureRequired.note).toMatch(/no reader|no effect/i);

    // While the genuinely load-bearing ones are editable.
    expect(byKey.minimumWorkingMinutes.class).toBe('HR_EDITABLE');
    expect(byKey.permittedBreakMinutes.class).toBe('HR_EDITABLE');

    // And the legacy flag is shown as superseded rather than as a switch.
    expect(byKey.isActive.class).toBe('LEGACY_UNUSED');
  });

  it('22. surfaces a version that will govern LATER, not just today', async () => {
    // A change somebody already approved for next month is the single most
    // important thing this page can tell HR, and showing only the active
    // version would hide it.
    const { service } = rig({
      activePolicy: ACTIVE_POLICY,
      versions: [
        ACTIVE_POLICY,
        { ...ACTIVE_POLICY, id: 'ap-2', version: 4, status: 'APPROVED',
          effectiveFrom: new Date('2099-01-01') },
      ],
    });
    const o = await service.overview(HR);

    expect(o.policy.scheduled).toHaveLength(1);
    expect(o.policy.scheduled[0].version).toBe(4);
    expect(o.policy.scheduled[0].status).toBe('APPROVED');
    // The currently-active one is not mistaken for a scheduled change.
    expect(o.policy.active!.version).toBe(3);
  });

  it('23. reads Finance recipients from the payroll setting, and names the owner of writes', async () => {
    const { service, settings } = rig({
      recipients: { to: 'finance@x.invalid', cc: ['accounts@x.invalid', 'hr@x.invalid'] },
    });
    const o = await service.overview(HR);

    expect(settings.get).toHaveBeenCalledWith('attendance.payrollReportRecipient');
    expect(o.finance.recipients).toEqual({
      to: 'finance@x.invalid',
      cc: ['accounts@x.invalid', 'hr@x.invalid'],
    });
    // No second store: the write path is named, and it is the payroll module.
    expect(o.finance.managedAt).toBe('/attendance/payroll/recipient');
  });

  it('24. tolerates the legacy flat recipient shape', async () => {
    const { service } = rig({ recipients: 'finance@x.invalid' });
    const o = await service.overview(HR);
    expect(o.finance.recipients).toEqual({ to: 'finance@x.invalid', cc: [] });
  });

  it('25. shows the processing flags as state, never as HR toggles', async () => {
    const { service } = rig();
    const o = await service.overview(HR);

    // Defaults are OFF and must stay that way.
    expect(o.protectedState.automaticEvaluationEnabled).toBe(false);
    expect(o.protectedState.shadowEnabled).toBe(false);
    expect(o.protectedState.officialWriteEnabled).toBe(false);
    expect(o.protectedState.note).toMatch(/not editable from this screen/i);
  });

  it('26. states that this screen cannot grant HR authority', async () => {
    const { service } = rig();
    const o = await service.overview(HR);
    expect(o.capabilities.mayGrantHrAuthority).toBe(false);
    expect(o.capabilities.mayEditPolicyInPlace).toBe(false);
  });

  it('27. admits that weekly offs are not yet effective-dated', async () => {
    // Honest rather than tidy: this is a real historical-integrity gap, and the
    // screen says so instead of offering an edit that would rewrite the past.
    const { service } = rig({
      weeklyOff: {
        name: 'Default', everySunday: true, secondSaturday: true, fourthSaturday: true,
        effectiveFrom: new Date('2026-04-01'),
      },
    });
    const o = await service.overview(HR);

    expect(o.calendar.weeklyOff!.versioned).toBe(false);
    expect(o.calendar.weeklyOff!.warning).toMatch(/not yet effective-dated/i);
  });

  it('28. survives a source being unavailable', async () => {
    // A settings page that 500s because one optional read failed is worse than
    // one that renders with a section missing.
    const { service, policyVersions } = rig();
    policyVersions.resolvePolicyOn.mockRejectedValue(new Error('down'));
    policyVersions.listVersions.mockRejectedValue(new Error('down'));

    const o = await service.overview(HR);
    expect(o.policy.active).toBeNull();
    expect(o.policy.history).toEqual([]);
    expect(o.invariants.length).toBeGreaterThan(0);
  });

  it('29. lists the system invariants as facts, not settings', async () => {
    const { service } = rig();
    const o = await service.overview(HR);

    const labels = o.invariants.map((i: any) => i.label.toLowerCase()).join(' | ');
    expect(labels).toMatch(/timestamp/);
    expect(labels).toMatch(/evidence/);
    expect(labels).toMatch(/finance delivery/);
    // Nothing a UI could bind a control to.
    for (const inv of o.invariants) {
      expect(inv).not.toHaveProperty('value');
      expect(inv).not.toHaveProperty('editable');
    }
  });
});
