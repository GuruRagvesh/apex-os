import { ConfigService } from '@nestjs/config';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { CompOffService } from '../../src/modules/operations/leave/comp-off.service';
import {
  CompOffClaimError,
  CompOffDecisionError,
  CompOffRequestService,
} from '../../src/modules/operations/leave/comp-off-request.service';

/**
 * The comp off CLAIM workflow.
 *
 * The invariant everything here circles is that entitlement appears exactly
 * once and only because somebody decided it: never on submission, never twice,
 * never without a policy that says how long it lasts, and never at all if the
 * approval and the credit could come apart.
 */

const tvaOf = () => new TVAService({ get: () => undefined } as unknown as ConfigService);

/** Yesterday in company time, so a claim is never for a day that has not happened. */
const YESTERDAY = (() => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
})();

const SUNDAY_FACTS = {
  weeklyOff: { isWeeklyOff: true, reasons: ['SUNDAY'], policyId: 'week-1' },
  holiday: { isHoliday: false, holidayId: null, calendarId: 'cal-1', name: null, optional: false },
};
const WORKING_FACTS = {
  weeklyOff: { isWeeklyOff: false, reasons: [], policyId: 'week-1' },
  holiday: { isHoliday: false, holidayId: null, calendarId: 'cal-1', name: null, optional: false },
};

interface RigOptions {
  /** true/false set the variable; 'unset' leaves it genuinely absent. */
  enabled?: boolean | 'unset';
  facts?: any;
  /**
   * The leave policy row. DELIBERATELY NOT the approved 1-and-2 default, so a
   * hardcoded constant cannot pass for a configuration lookup.
   */
  policy?: any;
  reportingManagerId?: string | null;
  joiningDate?: string | null;
  lastWorkingDate?: string | null;
  request?: any;
  extension?: any;
  existingCredit?: any;
  creditCreateThrows?: any;
  requestUpdateThrows?: any;
  isAdmin?: boolean;
  isHr?: boolean;
}

const POLICY_MONTHS = { compOffExpiryDays: 30, compOffDefaultValidityMonths: 2, compOffMaximumTotalValidityMonths: 5 };
const POLICY_LEGACY = { compOffExpiryDays: 21, compOffDefaultValidityMonths: null, compOffMaximumTotalValidityMonths: null };
const POLICY_HALF = { compOffExpiryDays: 21, compOffDefaultValidityMonths: 1, compOffMaximumTotalValidityMonths: null };

function rig(opts: RigOptions = {}) {
  const created: any[] = [];
  const creditsCreated: any[] = [];
  const requestUpdates: any[] = [];
  const creditUpdates: any[] = [];
  const notifications: any[] = [];
  const audit: any[] = [];

  const txClient: any = {
    compOffCredit: {
      create: jest.fn((args: any) => {
        if (opts.creditCreateThrows) return Promise.reject(opts.creditCreateThrows);
        const row = { id: 'credit-new', ...args.data };
        creditsCreated.push(row);
        return Promise.resolve(row);
      }),
      update: jest.fn((args: any) => {
        creditUpdates.push(args);
        return Promise.resolve({ id: args.where.id, ...args.data });
      }),
    },
    compOffRequest: {
      update: jest.fn((args: any) => {
        if (opts.requestUpdateThrows) return Promise.reject(opts.requestUpdateThrows);
        requestUpdates.push(args);
        return Promise.resolve({ ...(opts.request ?? {}), ...args.data, id: args.where.id });
      }),
    },
    compOffExtensionRequest: {
      update: jest.fn((args: any) => {
        requestUpdates.push(args);
        return Promise.resolve({ ...(opts.extension ?? {}), ...args.data, id: args.where.id });
      }),
    },
  };

  const prisma: any = {
    // The transaction runs its callback against the SAME recording client, so a
    // test can see whether the credit and the status change went together.
    $transaction: jest.fn((fn: any) => fn(txClient)),
    compOffRequest: {
      create: jest.fn((args: any) => {
        const row = { id: 'req-new', status: 'PENDING', ...args.data };
        created.push(row);
        return Promise.resolve(row);
      }),
      findUnique: jest.fn().mockResolvedValue(opts.request ?? null),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn((args: any) => {
        requestUpdates.push(args);
        return Promise.resolve({ ...(opts.request ?? {}), ...args.data, id: args.where.id });
      }),
    },
    compOffExtensionRequest: {
      create: jest.fn((args: any) => {
        const row = { id: 'ext-new', status: 'PENDING', ...args.data };
        created.push(row);
        return Promise.resolve(row);
      }),
      findUnique: jest.fn().mockResolvedValue(opts.extension ?? null),
      update: jest.fn((args: any) => {
        requestUpdates.push(args);
        return Promise.resolve({ ...(opts.extension ?? {}), ...args.data });
      }),
    },
    compOffCredit: {
      findFirst: jest.fn().mockResolvedValue(opts.existingCredit ?? null),
      findUnique: jest.fn().mockResolvedValue(opts.existingCredit ?? null),
    },
    leavePolicy: {
      findUnique: jest.fn().mockResolvedValue(
        opts.policy === undefined ? POLICY_MONTHS : opts.policy,
      ),
    },
    user: {
      findUnique: jest.fn().mockResolvedValue({ name: 'Asha' }),
      findMany: jest.fn().mockResolvedValue([{ id: 'hr-1' }]),
    },
    employeeAttendanceProfile: { findMany: jest.fn().mockResolvedValue([]) },
  };

  const calendar: any = {
    resolveBusinessDay: jest.fn().mockResolvedValue(opts.facts ?? SUNDAY_FACTS),
  };
  const profile = {
    assignedHolidayCalendarId: 'cal-1',
    assignedWeeklyOffPolicyId: 'week-1',
    assignedLeavePolicyId: opts.policy === null ? null : 'lp-1',
    reportingManagerId:
      opts.reportingManagerId === undefined ? 'mgr-1' : opts.reportingManagerId,
  };
  const timeline: any = {
    findProfileOn: jest.fn().mockResolvedValue(profile),
    resolveEmployeeOn: jest.fn().mockResolvedValue({
      employment: {
        joiningDate: opts.joiningDate === undefined ? '2020-01-01' : opts.joiningDate,
        lastWorkingDate: opts.lastWorkingDate ?? null,
      },
      profile,
    }),
  };
  const accessPolicy: any = {
    isHrOrAdmin: () => opts.isHr === true || opts.isAdmin === true,
    isAdmin: () => opts.isAdmin === true,
  };
  const eventLogger: any = {
    log: jest.fn((e: any) => { audit.push(e); return Promise.resolve(undefined); }),
  };
  const notifier: any = {
    sendNotification: jest.fn((userId: string, key: string, payload: any) => {
      notifications.push({ userId, key, ...payload });
      return Promise.resolve({});
    }),
  };
  const config: any = {
    get: (k: string) => {
      if (k !== 'COMP_OFF_REQUESTS_ENABLED') return undefined;
      // 'unset' returns undefined, which is the state a server is actually in
      // before anybody configures anything. A rig that always supplies a value
      // cannot tell a correct default from a wrong one.
      if (opts.enabled === 'unset') return undefined;
      return opts.enabled === false ? 'false' : 'true';
    },
  };

  const compOff = new CompOffService(
    prisma, tvaOf(), calendar, timeline, accessPolicy, eventLogger,
  );
  const service = new CompOffRequestService(
    prisma, tvaOf(), compOff, timeline, accessPolicy, eventLogger, notifier, config,
  );

  return {
    service, prisma, txClient, created, creditsCreated, requestUpdates,
    creditUpdates, notifications, audit,
  };
}

const EMPLOYEE = { id: 'emp-1' };
const MANAGER = { id: 'mgr-1' };
const STRANGER = { id: 'other-1' };
const ADMIN = { id: 'admin-1' };

const claim = { workedDate: YESTERDAY, reason: 'Worked the Sunday release' };
const PENDING_REQUEST = {
  id: 'req-1',
  employeeId: 'emp-1',
  workedDate: new Date(`${YESTERDAY}T00:00:00.000Z`),
  reason: 'Worked the Sunday release',
  status: 'PENDING',
};

// ════════════════════════════════════════════════════════════════════════════
describe('the workflow ships dark', () => {
  it('1. IT IS OFF UNLESS SOMEBODY TURNED IT ON', async () => {
    // Absent configuration is not permission. New behaviour that touches
    // entitlement defaults to refusing, not to running.
    const { service } = rig({ enabled: false });
    expect(service.isEnabled()).toBe(false);
    await expect(service.submit(EMPLOYEE, claim)).rejects.toBeInstanceOf(CompOffClaimError);
  });

  it('2. and nothing is written while it is off', async () => {
    const { service, created } = rig({ enabled: false });
    await service.submit(EMPLOYEE, claim).catch(() => {});
    expect(created).toEqual([]);
  });

  it('2b. UNSET IS OFF. Absent configuration is not permission.', async () => {
    // The state every server is in before anybody configures anything. A test
    // that only ever sets the variable to 'false' proves the string comparison
    // works and says nothing about which way the default falls.
    const { service, created } = rig({ enabled: 'unset' });
    expect(service.isEnabled()).toBe(false);
    await expect(service.submit(EMPLOYEE, claim)).rejects.toMatchObject({
      refusal: 'FEATURE_DISABLED',
    });
    expect(created).toEqual([]);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('claiming a day', () => {
  it('3. a qualifying day worked is claimable', async () => {
    const { service, created } = rig();
    const out = await service.submit(EMPLOYEE, claim);
    expect(out.status).toBe('PENDING');
    expect(created).toHaveLength(1);
  });

  it('4. AN ORDINARY WORKING DAY IS NOT', async () => {
    const { service, created } = rig({ facts: WORKING_FACTS });
    await expect(service.submit(EMPLOYEE, claim)).rejects.toMatchObject({
      refusal: 'NOT_A_QUALIFYING_DAY',
    });
    expect(created).toEqual([]);
  });

  it('5. A DAY THAT HAS NOT HAPPENED CANNOT HAVE BEEN WORKED', async () => {
    const { service } = rig();
    const tomorrow = new Date();
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 2);
    await expect(
      service.submit(EMPLOYEE, { ...claim, workedDate: tomorrow.toISOString().slice(0, 10) }),
    ).rejects.toMatchObject({ refusal: 'FUTURE_DATE' });
  });

  it('6. a day before joining is refused', async () => {
    const { service } = rig({ joiningDate: '2099-01-01' });
    await expect(service.submit(EMPLOYEE, claim)).rejects.toMatchObject({
      refusal: 'BEFORE_JOINING',
    });
  });

  it('7. a missing joining date is a master-data problem, not a licence', async () => {
    // The same rule the attendance evaluator applies: absent employment facts
    // never resolve to "probably fine".
    const { service } = rig({ joiningDate: null });
    await expect(service.submit(EMPLOYEE, claim)).rejects.toMatchObject({
      refusal: 'UNKNOWN_JOINING_DATE',
    });
  });

  it('8. a day already credited cannot be claimed again', async () => {
    const { service } = rig({ existingCredit: { id: 'credit-old' } });
    await expect(service.submit(EMPLOYEE, claim)).rejects.toMatchObject({
      refusal: 'ALREADY_CREDITED',
    });
  });

  it('9. a second open claim loses to the database, not to a read', async () => {
    // The partial unique index owns this. Two claims racing would both read an
    // empty table and both believe they were first.
    const { service, prisma } = rig();
    prisma.compOffRequest.create.mockRejectedValueOnce({ code: 'P2002' });
    await expect(service.submit(EMPLOYEE, claim)).rejects.toMatchObject({
      refusal: 'ALREADY_CLAIMED',
    });
  });

  it('10. a reason is required, and one word is not one', async () => {
    const { service } = rig();
    await expect(service.submit(EMPLOYEE, { ...claim, reason: 'x' })).rejects.toMatchObject({
      refusal: 'REASON_TOO_SHORT',
    });
  });

  it('11. the claim never asks how long anybody worked', async () => {
    // Management named the days that EARN comp off but never the hours. A
    // duration check here would silently become policy.
    const { service, created } = rig();
    await service.submit(EMPLOYEE, claim);
    expect(JSON.stringify(created)).not.toMatch(/minutes|hours|duration/i);
  });

  it('12. the manager is told there is something to decide', async () => {
    const { service, notifications } = rig();
    await service.submit(EMPLOYEE, claim);
    expect(notifications.map((n) => n.userId)).toContain('mgr-1');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('who may decide', () => {
  it('13. the reporting manager may', async () => {
    const { service } = rig({ request: PENDING_REQUEST });
    await expect(service.decide(MANAGER, 'req-1', { decision: 'APPROVE' })).resolves.toBeDefined();
  });

  it('14. SOMEBODY ELSE MAY NOT, however senior', async () => {
    const { service } = rig({ request: PENDING_REQUEST });
    await expect(service.decide(STRANGER, 'req-1', { decision: 'APPROVE' }))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('15. AND NOBODY DECIDES THEIR OWN, INCLUDING AN ADMINISTRATOR', async () => {
    // Owning the request is never authority over it. If the safeguard lapsed
    // for admins it would lapse for exactly the people with the most authority.
    const { service, creditsCreated } = rig({
      request: { ...PENDING_REQUEST, employeeId: 'admin-1' },
      reportingManagerId: 'admin-1',
      isAdmin: true,
    });
    await expect(service.decide(ADMIN, 'req-1', { decision: 'APPROVE' }))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(creditsCreated).toEqual([]);
  });

  it('16. HR is told the outcome, and is not made a second approver', async () => {
    const { service, notifications } = rig({ request: PENDING_REQUEST });
    await service.decide(MANAGER, 'req-1', { decision: 'APPROVE' });
    expect(notifications.map((n) => n.userId)).toContain('hr-1');
  });

  it('17. an employee with no manager on record cannot have a claim decided', async () => {
    const { service } = rig({ request: PENDING_REQUEST, reportingManagerId: null });
    await expect(service.decide(STRANGER, 'req-1', { decision: 'APPROVE' }))
      .rejects.toBeInstanceOf(ForbiddenException);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('approval grants exactly one credit', () => {
  it('18. THE CREDIT AND THE STATUS MOVE IN ONE TRANSACTION', async () => {
    const { service, prisma, creditsCreated, requestUpdates } = rig({ request: PENDING_REQUEST });
    await service.decide(MANAGER, 'req-1', { decision: 'APPROVE' });

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(creditsCreated).toHaveLength(1);
    expect(requestUpdates).toHaveLength(1);
    // Approving in one statement and granting in another leaves a window where
    // the employee has been told yes and holds nothing.
    expect(requestUpdates[0].data.grantedCreditId).toBe('credit-new');
    expect(requestUpdates[0].data.status).toBe('APPROVED');
  });

  it('19. the update is guarded by PENDING, so a racing decision cannot double-grant', async () => {
    const { service, requestUpdates } = rig({ request: PENDING_REQUEST });
    await service.decide(MANAGER, 'req-1', { decision: 'APPROVE' });
    expect(requestUpdates[0].where).toMatchObject({ id: 'req-1', status: 'PENDING' });
  });

  it('20. A LOST RACE IS REPORTED, NOT SWALLOWED', async () => {
    const { service } = rig({
      request: PENDING_REQUEST,
      requestUpdateThrows: { code: 'P2025' },
    });
    await expect(service.decide(MANAGER, 'req-1', { decision: 'APPROVE' }))
      .rejects.toMatchObject({ refusal: 'ALREADY_DECIDED' });
  });

  it('21. a day HR already granted by hand refuses the approval', async () => {
    const { service } = rig({
      request: PENDING_REQUEST,
      creditCreateThrows: { code: 'P2002' },
    });
    await expect(service.decide(MANAGER, 'req-1', { decision: 'APPROVE' }))
      .rejects.toMatchObject({ refusal: 'CREDIT_ALREADY_EXISTS' });
  });

  it('22. an already-decided request is decided once', async () => {
    const { service } = rig({ request: { ...PENDING_REQUEST, status: 'APPROVED' } });
    await expect(service.decide(MANAGER, 'req-1', { decision: 'APPROVE' }))
      .rejects.toMatchObject({ refusal: 'ALREADY_DECIDED' });
  });

  it('23. REJECTION GRANTS NOTHING', async () => {
    const { service, creditsCreated, prisma } = rig({ request: PENDING_REQUEST });
    await service.decide(MANAGER, 'req-1', { decision: 'REJECT', note: 'You were not rostered' });
    expect(creditsCreated).toEqual([]);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('24. an unreadable decision is refused rather than defaulted', async () => {
    const { service } = rig({ request: PENDING_REQUEST });
    await expect(service.decide(MANAGER, 'req-1', { decision: 'MAYBE' } as any))
      .rejects.toBeInstanceOf(BadRequestException);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the credit is dated from the grant', () => {
  it('25. GRANTED ON TODAY, NOT ON THE DAY THAT WAS WORKED', async () => {
    // A claim for a Sunday in August approved in September is valid from
    // September. Dating it from the worked day would silently shorten every
    // credit by however long its approval took.
    const { service, creditsCreated } = rig({ request: PENDING_REQUEST });
    await service.decide(MANAGER, 'req-1', { decision: 'APPROVE' });

    const today = new Date().toISOString().slice(0, 10);
    expect(creditsCreated[0].grantedOn.toISOString().slice(0, 10)).toBe(today);
    expect(creditsCreated[0].earnedFromBusinessDate).toEqual(PENDING_REQUEST.workedDate);
  });

  it('26. the expiry uses the CONFIGURED months, not a constant', async () => {
    // The fixture says 2 months, which is not the approved default of 1: a
    // hardcoded value cannot pass for a configuration lookup.
    const { service, creditsCreated } = rig({ request: PENDING_REQUEST });
    await service.decide(MANAGER, 'req-1', { decision: 'APPROVE' });

    const granted = creditsCreated[0].grantedOn as Date;
    const expected = new Date(Date.UTC(
      granted.getUTCFullYear(), granted.getUTCMonth() + 2, granted.getUTCDate(),
    ));
    expect(creditsCreated[0].expiresAt.toISOString().slice(0, 10))
      .toBe(expected.toISOString().slice(0, 10));
  });

  it('27. a legacy policy still counts DAYS, and its own number of them', async () => {
    const { service, creditsCreated } = rig({ request: PENDING_REQUEST, policy: POLICY_LEGACY });
    await service.decide(MANAGER, 'req-1', { decision: 'APPROVE' });

    const granted = creditsCreated[0].grantedOn as Date;
    const expected = new Date(granted.getTime());
    expected.setUTCDate(expected.getUTCDate() + 21);
    expect(creditsCreated[0].expiresAt.toISOString().slice(0, 10))
      .toBe(expected.toISOString().slice(0, 10));
  });

  it('28. A HALF-CONFIGURED POLICY REFUSES THE APPROVAL, AND GRANTS NOTHING', async () => {
    // The dangerous shape: months for the default, nothing for the maximum, and
    // a days column sitting there ready to answer the missing half.
    const { service, creditsCreated } = rig({ request: PENDING_REQUEST, policy: POLICY_HALF });
    const err = await service
      .decide(MANAGER, 'req-1', { decision: 'APPROVE' })
      .then(() => null, (e) => e);

    expect(err).toMatchObject({ refusal: 'UNRESOLVED_VALIDITY_POLICY' });
    expect(creditsCreated).toEqual([]);

    // WHICH guard refused matters. Two of them can produce this refusal, and a
    // test that only reads the code cannot tell whether the policy was rejected
    // on its own terms or merely failed to produce a date further downstream --
    // so it would not notice the first guard being removed. Only
    // resolveValidityFor names the actual problem.
    expect(err.message).toMatch(/half configured/i);
    expect(err.message).not.toMatch(/does not produce a usable/i);
  });

  it('29. NO LEAVE POLICY MEANS NO CREDIT, not thirty invented days', async () => {
    const { service, creditsCreated } = rig({ request: PENDING_REQUEST, policy: null });
    await expect(service.decide(MANAGER, 'req-1', { decision: 'APPROVE' }))
      .rejects.toMatchObject({ refusal: 'NO_LEAVE_POLICY' });
    expect(creditsCreated).toEqual([]);
  });

  it('30. but a rejection needs no policy at all', async () => {
    // Refusing a claim promises nothing, so it cannot be blocked by a missing
    // rule about how long the promise would have lasted.
    const { service } = rig({ request: PENDING_REQUEST, policy: null });
    await expect(service.decide(MANAGER, 'req-1', { decision: 'REJECT' })).resolves.toBeDefined();
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('extensions', () => {
  const GRANTED_ON = new Date(Date.UTC(2026, 8, 5));
  const CREDIT = {
    id: 'credit-1',
    employeeId: 'emp-1',
    status: 'AVAILABLE',
    grantedOn: GRANTED_ON,
    expiresAt: new Date(Date.UTC(2026, 10, 5)),
    originalExpiresAt: null,
  };
  const PENDING_EXT = {
    id: 'ext-1',
    creditId: 'credit-1',
    status: 'PENDING',
    reason: 'Cannot take it before December',
    requestedExpiry: new Date(Date.UTC(2026, 11, 1)),
    credit: CREDIT,
  };

  it('31. an employee may ask for their own', async () => {
    const { service, created } = rig({ existingCredit: CREDIT });
    await expect(
      service.requestExtension(EMPLOYEE, 'credit-1', {
        requestedExpiry: '2026-12-01', reason: 'Project overran',
      }),
    ).resolves.toBeDefined();
    expect(created).toHaveLength(1);
  });

  it('32. and not somebody else’s', async () => {
    const { service } = rig({ existingCredit: CREDIT });
    await expect(
      service.requestExtension(STRANGER, 'credit-1', {
        requestedExpiry: '2026-12-01', reason: 'Project overran',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('33. AN ASK BEYOND THE CEILING IS REFUSED AT ASK TIME', async () => {
    // Ceiling is grantedOn + 5 months = 5 Feb 2027. Told now, rather than after
    // a manager has spent time on a decision that was never possible.
    const { service, created } = rig({ existingCredit: CREDIT });
    await expect(
      service.requestExtension(EMPLOYEE, 'credit-1', {
        requestedExpiry: '2027-02-06', reason: 'Just a bit more',
      }),
    ).rejects.toMatchObject({ refusal: 'UNRESOLVED_VALIDITY_POLICY' });
    expect(created).toEqual([]);
  });

  it('34. THE CEILING IS MEASURED FROM THE GRANT, NOT THE CURRENT EXPIRY', async () => {
    // 5 Feb 2027 is grantedOn + 5 months. If the ceiling were measured from the
    // current expiry (5 Nov) it would be 5 Apr, and this would be allowed --
    // which is how a credit gets walked forward one extension at a time.
    const { service } = rig({ existingCredit: CREDIT });
    await expect(
      service.requestExtension(EMPLOYEE, 'credit-1', {
        requestedExpiry: '2027-03-01', reason: 'Walking it forward',
      }),
    ).rejects.toMatchObject({ refusal: 'UNRESOLVED_VALIDITY_POLICY' });
  });

  it('35. the ceiling date itself is allowed', async () => {
    const { service } = rig({ existingCredit: CREDIT });
    await expect(
      service.requestExtension(EMPLOYEE, 'credit-1', {
        requestedExpiry: '2027-02-05', reason: 'Right up to the limit',
      }),
    ).resolves.toBeDefined();
  });

  it('36. a legacy policy has no ceiling, so it has no extension', async () => {
    // An absent maximum is an unwritten rule, not permission.
    const { service } = rig({ existingCredit: CREDIT, policy: POLICY_LEGACY });
    await expect(
      service.requestExtension(EMPLOYEE, 'credit-1', {
        requestedExpiry: '2026-12-01', reason: 'Project overran',
      }),
    ).rejects.toMatchObject({ refusal: 'UNRESOLVED_VALIDITY_POLICY' });
  });

  it('37. AN ADMINISTRATOR MAY DECIDE AN EXTENSION, unlike an approval', async () => {
    // Management said so: a credit may need extending long after the manager
    // who approved it has moved on.
    const { service, creditUpdates } = rig({ extension: PENDING_EXT, isAdmin: true });
    await service.decideExtension(ADMIN, 'ext-1', { decision: 'APPROVE' });
    expect(creditUpdates).toHaveLength(1);
    expect(creditUpdates[0].data.expiresAt).toEqual(PENDING_EXT.requestedExpiry);
  });

  it('38. THE FIRST EXPIRY IS PRESERVED, and a second extension does not overwrite it', async () => {
    const already = { ...CREDIT, originalExpiresAt: new Date(Date.UTC(2026, 9, 5)) };
    const { service, creditUpdates } = rig({
      extension: { ...PENDING_EXT, credit: already },
      isAdmin: true,
    });
    await service.decideExtension(ADMIN, 'ext-1', { decision: 'APPROVE' });
    // Overwriting it would lose the record of what was originally agreed.
    expect(creditUpdates[0].data.originalExpiresAt).toEqual(already.originalExpiresAt);
  });

  it('39. a first extension records the expiry it moved from', async () => {
    const { service, creditUpdates } = rig({ extension: PENDING_EXT, isAdmin: true });
    await service.decideExtension(ADMIN, 'ext-1', { decision: 'APPROVE' });
    expect(creditUpdates[0].data.originalExpiresAt).toEqual(CREDIT.expiresAt);
  });

  it('40. A SPENT CREDIT CANNOT BE EXTENDED', async () => {
    const spent = { ...CREDIT, status: 'USED' };
    const { service, creditUpdates } = rig({
      extension: { ...PENDING_EXT, credit: spent },
      isAdmin: true,
    });
    await expect(service.decideExtension(ADMIN, 'ext-1', { decision: 'APPROVE' }))
      .rejects.toBeInstanceOf(CompOffDecisionError);
    expect(creditUpdates).toEqual([]);
  });

  it('41. rejecting an extension leaves the credit exactly as it was', async () => {
    const { service, creditUpdates, requestUpdates } = rig({
      extension: PENDING_EXT, isAdmin: true,
    });
    await service.decideExtension(ADMIN, 'ext-1', { decision: 'REJECT', note: 'No' });
    expect(creditUpdates).toEqual([]);
    // A refused ask still leaves a trace, or nobody knows it was ever made.
    expect(requestUpdates[0].data.status).toBe('REJECTED');
    expect(requestUpdates[0].data.previousExpiry).toEqual(CREDIT.expiresAt);
  });

  it('42. an extension is decided once', async () => {
    const { service } = rig({
      extension: { ...PENDING_EXT, status: 'APPROVED' }, isAdmin: true,
    });
    await expect(service.decideExtension(ADMIN, 'ext-1', { decision: 'APPROVE' }))
      .rejects.toMatchObject({ refusal: 'ALREADY_DECIDED' });
  });

  it('43. NOBODY EXTENDS THEIR OWN, administrator included', async () => {
    const { service, creditUpdates } = rig({
      extension: { ...PENDING_EXT, credit: { ...CREDIT, employeeId: 'admin-1' } },
      isAdmin: true,
    });
    await expect(service.decideExtension(ADMIN, 'ext-1', { decision: 'APPROVE' }))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(creditUpdates).toEqual([]);
  });
});
