import { UsersService } from '../../src/modules/core/users/users.service';

/**
 * Who may state when somebody joined, and when they left.
 *
 * WHY THIS IS ITS OWN SUITE
 *
 * joiningDate and lastWorkingDate stopped being ordinary profile fields the
 * moment Stage 3 was planned. They are about to decide attendance eligibility,
 * leave accrual, financial-year proration, and the suppression of absence
 * before joining and after leaving.
 *
 * An employee who could move their own joining date could grant themselves a
 * year of casual leave accrual. One who could clear their own last working date
 * would keep accruing after leaving. Neither is hypothetical once the evaluator
 * reads these dates.
 *
 * The frontend has withoutAuthorityFields(), and it is NOT what makes this
 * safe: it composes a payload, and a payload is whatever the caller decides to
 * send. These tests exercise the SERVER, against a crafted request that no
 * screen would produce.
 */

const ROLE = (name: string) => ({ name });

/**
 * A Prisma double that records the update it was asked to perform.
 *
 * The assertion that matters is what reached `data` -- not what was returned,
 * and not that no error was thrown. The self branch builds `data` from an
 * allow-list, so an unauthorised field is SILENTLY DROPPED rather than
 * rejected; a test checking only for a thrown error would pass while the field
 * was being written.
 */
function makeService(requester: any, target: any) {
  const updates: any[] = [];
  const prisma: any = {
    user: {
      findUnique: jest.fn(async ({ where }: any) =>
        where.id === requester.id ? requester : target,
      ),
      update: jest.fn(async (args: any) => {
        updates.push(args);
        return { ...target, ...args.data, password: 'x' };
      }),
    },
    operationalEvent: { create: jest.fn(async () => ({})) },
  };
  // prisma, accessPolicy, eventLogger, emailService, backupVaultService
  const service = new UsersService(
    prisma,
    {} as any,
    { log: jest.fn(async () => undefined) } as any,
    {} as any,
    {} as any,
  );
  return { service, prisma, updates };
}

const EMPLOYEE = {
  id: 'emp-1',
  employeeId: 'E001',
  role: ROLE('EMPLOYEE'),
  isHR: false,
  department: null,
};
const HR = { id: 'hr-1', employeeId: 'H001', role: ROLE('TEAM_LEAD'), isHR: true, department: null };
const ADMIN = { id: 'adm-1', employeeId: 'A001', role: ROLE('ADMIN'), isHR: false, department: null };

const CRAFTED = {
  phone: '9999999999',
  joiningDate: '2020-01-01',
  lastWorkingDate: '2030-12-31',
};

// ════════════════════════════════════════════════════════════════════════════
describe('an employee cannot state their own employment facts', () => {
  it('1. A CRAFTED SELF-UPDATE DOES NOT MOVE THE JOINING DATE', async () => {
    // The request no screen would send. The server must not care where it came
    // from.
    const { service, updates } = makeService(EMPLOYEE, EMPLOYEE);
    await service.updateProfile(EMPLOYEE.id, EMPLOYEE.id, { ...CRAFTED });
    expect(updates).toHaveLength(1);
    expect(updates[0].data).not.toHaveProperty('joiningDate');
  });

  it('2. nor the last working date', async () => {
    const { service, updates } = makeService(EMPLOYEE, EMPLOYEE);
    await service.updateProfile(EMPLOYEE.id, EMPLOYEE.id, { ...CRAFTED });
    expect(updates[0].data).not.toHaveProperty('lastWorkingDate');
  });

  it('3. IT IS DROPPED, NOT REJECTED — so the legitimate edit still saves', async () => {
    // The allow-list means an unauthorised field is never copied rather than
    // throwing. Worth pinning: a test asserting only "it throws" would pass
    // against an implementation that wrote the field and threw afterwards.
    const { service, updates } = makeService(EMPLOYEE, EMPLOYEE);
    await expect(
      service.updateProfile(EMPLOYEE.id, EMPLOYEE.id, { ...CRAFTED }),
    ).resolves.toBeDefined();
    expect(updates[0].data.phone).toBe('9999999999');
  });

  it('4. every other employment fact is equally out of reach', async () => {
    const { service, updates } = makeService(EMPLOYEE, EMPLOYEE);
    await service.updateProfile(EMPLOYEE.id, EMPLOYEE.id, {
      designation: 'Chief Executive',
      employmentType: 'Full-time',
      probationPeriod: 'Completed',
      employeeId: 'E999',
      reportingManager: 'nobody',
    });
    for (const field of ['designation', 'employmentType', 'probationPeriod', 'employeeId', 'reportingManager']) {
      expect(updates[0].data).not.toHaveProperty(field);
    }
  });

  it('5. and so is payroll', async () => {
    const { service, updates } = makeService(EMPLOYEE, EMPLOYEE);
    await service.updateProfile(EMPLOYEE.id, EMPLOYEE.id, {
      ctcAnnual: '9900000', basicSalary: '500000', accountNumber: '1234',
    });
    for (const field of ['ctcAnnual', 'basicSalary', 'accountNumber']) {
      expect(updates[0].data).not.toHaveProperty(field);
    }
  });

  it('6. authority never rides in on a profile save', async () => {
    const { service, updates } = makeService(EMPLOYEE, EMPLOYEE);
    await service.updateProfile(EMPLOYEE.id, EMPLOYEE.id, {
      roleId: 'role-admin', isHR: true, isAttendanceDataOperator: true,
      isActive: true, email: 'new@example.com',
    });
    for (const field of ['roleId', 'isHR', 'isAttendanceDataOperator', 'isActive', 'email']) {
      expect(updates[0].data).not.toHaveProperty(field);
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('what an employee MAY change about themselves', () => {
  it('7. the ordinary self-service fields still save', async () => {
    const { service, updates } = makeService(EMPLOYEE, EMPLOYEE);
    await service.updateProfile(EMPLOYEE.id, EMPLOYEE.id, {
      phone: '911', currentAddress: 'Pune', emergencyName: 'Asha',
      bloodGroup: 'O+', gender: 'F',
    });
    expect(updates[0].data).toMatchObject({
      phone: '911', currentAddress: 'Pune', emergencyName: 'Asha',
      bloodGroup: 'O+', gender: 'F',
    });
  });

  it('8. DATE OF BIRTH IS SELF-SERVICE; JOINING DATE IS NOT', async () => {
    // Both are dates on the same screen, and only one of them decides leave
    // entitlement. The distinction is the entire point of this suite.
    const { service, updates } = makeService(EMPLOYEE, EMPLOYEE);
    await service.updateProfile(EMPLOYEE.id, EMPLOYEE.id, {
      dateOfBirth: '1996-04-12', joiningDate: '2020-01-01',
    });
    expect(updates[0].data).toHaveProperty('dateOfBirth');
    expect(updates[0].data).not.toHaveProperty('joiningDate');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('HR and administrators may state employment facts', () => {
  it('9. HR sets a joining date, normalised to midnight UTC', async () => {
    const { service, updates } = makeService(HR, EMPLOYEE);
    await service.updateProfile(HR.id, EMPLOYEE.id, { joiningDate: '2025-06-01' });
    const written = updates[0].data.joiningDate;
    expect(written).toBeInstanceOf(Date);
    expect(written.toISOString()).toBe('2025-06-01T00:00:00.000Z');
  });

  it('10. HR sets a last working date', async () => {
    const { service, updates } = makeService(HR, EMPLOYEE);
    await service.updateProfile(HR.id, EMPLOYEE.id, { lastWorkingDate: '2026-03-31' });
    expect(updates[0].data.lastWorkingDate.toISOString()).toBe('2026-03-31T00:00:00.000Z');
  });

  it('11. an administrator may too', async () => {
    const { service, updates } = makeService(ADMIN, EMPLOYEE);
    await service.updateProfile(ADMIN.id, EMPLOYEE.id, { joiningDate: '2025-06-01' });
    expect(updates[0].data.joiningDate).toBeInstanceOf(Date);
  });

  it('12. MIDNIGHT UTC, WELL CLEAR OF THE BUSINESS-DATE BOUNDARY', async () => {
    // Stored as 00:00Z, which reads 05:30 IST on the same calendar day. An
    // instant later in the UTC day would start reporting the NEXT business
    // date once attendance coverage keys off it.
    const { service, updates } = makeService(HR, EMPLOYEE);
    await service.updateProfile(HR.id, EMPLOYEE.id, { joiningDate: '2026-01-01' });
    const d: Date = updates[0].data.joiningDate;
    expect(d.getUTCHours()).toBe(0);
    expect(d.getUTCMinutes()).toBe(0);
  });

  it('13. a malformed date is refused, never silently stored', async () => {
    const { service } = makeService(HR, EMPLOYEE);
    await expect(
      service.updateProfile(HR.id, EMPLOYEE.id, { joiningDate: 'last Tuesday' }),
    ).rejects.toThrow(/not a valid date/i);
  });

  it('14. HR still cannot grant authority through a profile save', async () => {
    // canEditAll is the widest branch and it is STILL an allow-list without
    // roleId or isHR -- so an HR-authority grant cannot ride in on a form that
    // looks like it is editing a phone number.
    const { service, updates } = makeService(HR, EMPLOYEE);
    await service.updateProfile(HR.id, EMPLOYEE.id, {
      phone: '911', roleId: 'role-admin', isHR: true, isAttendanceDataOperator: true,
    });
    for (const field of ['roleId', 'isHR', 'isAttendanceDataOperator']) {
      expect(updates[0].data).not.toHaveProperty(field);
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('a third party is refused outright', () => {
  it('15. an ordinary employee cannot touch somebody else at all', async () => {
    const other = { ...EMPLOYEE, id: 'emp-2', employeeId: 'E002' };
    const { service, updates } = makeService(EMPLOYEE, other);
    await expect(
      service.updateProfile(EMPLOYEE.id, other.id, { phone: '911' }),
    ).rejects.toThrow(/not authorized/i);
    expect(updates).toHaveLength(0);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the allow-lists themselves', () => {
  const PROFILE_FIELDS = (UsersService as any).PROFILE_FIELDS as readonly string[];

  it('16. employment dates ARE editable by the HR branch', () => {
    expect(PROFILE_FIELDS).toContain('joiningDate');
    expect(PROFILE_FIELDS).toContain('lastWorkingDate');
  });

  it('17. and authority is absent from it entirely', () => {
    for (const field of ['roleId', 'isHR', 'isAttendanceDataOperator', 'isActive', 'email', 'password']) {
      expect(PROFILE_FIELDS).not.toContain(field);
    }
  });
});
