/**
 * Phase 0C: invitation-first onboarding. Token security (hash only, single
 * use, expiry, revocation, resend), generic failures, no password in email,
 * Create User + Sales CRM in one step, and the login / reset-code blocks.
 */
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { hashInvitationToken, INVITATION_INVALID, UserInvitationsService } from '../../src/modules/core/users/invitations/user-invitations.service';
import { UserOnboardingService } from '../../src/modules/core/users/invitations/user-onboarding.service';
import { AuthService } from '../../src/modules/core/auth/auth.service';

function harness(userOver: any = {}) {
  const users: Record<string, any> = {
    u1: { id: 'u1', name: 'New <Joiner>', email: 'new@example.test', isActive: true, isSystemAccount: false, employmentState: 'ACTIVE', scheduledActivationOn: null, accessEndsAt: null, passwordSetupRequired: true, password: 'hash', mustChangePassword: false, ...userOver },
  };
  const invitations: Record<string, any> = {};
  let seq = 0;
  const match = (row: any, where: any) => Object.entries(where).every(([k, v]: any) => {
    if (k === 'id' && v?.in) return v.in.includes(row.id);
    if (v && typeof v === 'object' && 'gt' in v) return row[k] > v.gt;
    if (v && typeof v === 'object' && 'lte' in v) return row[k] <= v.lte;
    return row[k] === v;
  });
  const prisma: any = {
    $queryRaw: jest.fn(async () => []),
    user: {
      findUnique: jest.fn(async ({ where }: any) => users[where.id] ?? null),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const row = users[where.id];
        if (!row || !match(row, where)) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      }),
    },
    userInvitation: {
      findMany: jest.fn(async ({ where }: any) => Object.values(invitations).filter((r) => match(r, where)).map((r: any) => ({ id: r.id, userId: r.userId }))),
      findUnique: jest.fn(async ({ where }: any) => Object.values(invitations).find((r: any) => r.tokenHash === where.tokenHash) ?? null),
      findFirst: jest.fn(async () => Object.values(invitations).pop() ?? null),
      create: jest.fn(async ({ data }: any) => { const r = { id: `inv${++seq}`, createdAt: new Date(), ...data }; invitations[r.id] = r; return { id: r.id }; }),
      update: jest.fn(async ({ where, data }: any) => Object.assign(invitations[where.id], data)),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const r of Object.values(invitations)) if (match(r, where)) { Object.assign(r, data); count++; }
        return { count };
      }),
    },
  };
  prisma.$transaction = jest.fn(async (fn: any) => fn(prisma));
  const email: any = { sendWelcomeInvitation: jest.fn(async () => true) };
  const events: any = { log: jest.fn(async () => undefined) };
  const svc = new UserInvitationsService(prisma, email, events);
  const tokenFromEmail = () => {
    const url: string = email.sendWelcomeInvitation.mock.calls.at(-1)[1].buttonUrl;
    return decodeURIComponent(url.split('#token=')[1]);
  };
  return { svc, prisma, email, events, users, invitations, tokenFromEmail };
}

describe('User invitations', () => {
  const OLD_URL = process.env.FRONTEND_URL;
  beforeAll(() => { process.env.FRONTEND_URL = 'https://apex.example.test'; });
  afterAll(() => { process.env.FRONTEND_URL = OLD_URL; });

  it('stores only the SHA-256 hash; the raw token appears only in the email link', async () => {
    const h = harness();
    const out = await h.svc.issue('u1', 'admin');
    const token = h.tokenFromEmail();
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    const row: any = Object.values(h.invitations)[0];
    expect(row.tokenHash).toBe(hashInvitationToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(JSON.stringify(out)).not.toContain(token);
    expect(JSON.stringify(h.events.log.mock.calls)).not.toContain(token);
    expect(row.status).toBe('ACTIVE');
    expect(row.expiresAt.getTime() - Date.now()).toBeGreaterThan(71 * 3600_000);
  });

  it('the link lives in the URL fragment of the configured frontend, and the email is escaped and password-free', async () => {
    const h = harness();
    await h.svc.issue('u1', 'admin', { crm: { functions: 'Sales, Follow-up', startsOn: null } });
    const [to, parts] = h.email.sendWelcomeInvitation.mock.calls[0];
    expect(to).toBe('new@example.test');
    expect(parts.buttonUrl.startsWith('https://apex.example.test/set-password#token=')).toBe(true);
    expect(parts.bodyHtml).toContain('New &lt;Joiner&gt;');
    expect(parts.bodyHtml).toContain('Sales CRM');
    expect(parts.bodyHtml).toContain('Sales, Follow-up');
    expect(parts.bodyHtml.toLowerCase()).not.toMatch(/your password is|temporary password/);
  });

  it('accepting sets the chosen password once; a second use fails with the generic message', async () => {
    const h = harness();
    await h.svc.issue('u1', 'admin');
    const token = h.tokenFromEmail();
    await h.svc.accept(token, 'Str0ng-pass', 'Str0ng-pass');
    expect(h.users.u1.passwordSetupRequired).toBe(false);
    expect(h.users.u1.mustChangePassword).toBe(false);
    expect(await bcrypt.compare('Str0ng-pass', h.users.u1.password)).toBe(true);
    expect((Object.values(h.invitations)[0] as any).status).toBe('ACCEPTED');
    await expect(h.svc.accept(token, 'Another-pass1', 'Another-pass1')).rejects.toThrow(INVITATION_INVALID);
    expect(h.events.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'INVITATION_ACCEPTED' }));
  });

  it('validate does not consume the link', async () => {
    const h = harness();
    await h.svc.issue('u1', 'admin');
    const token = h.tokenFromEmail();
    const v = await h.svc.validate(token);
    expect(v).toMatchObject({ valid: true, email: 'new@example.test' });
    expect((Object.values(h.invitations)[0] as any).status).toBe('ACTIVE');
  });

  it('enforces the password policy and confirmation', async () => {
    const h = harness();
    await h.svc.issue('u1', 'admin');
    const token = h.tokenFromEmail();
    await expect(h.svc.accept(token, 'short', 'short')).rejects.toBeInstanceOf(BadRequestException);
    await expect(h.svc.accept(token, 'Str0ng-pass', 'different-1')).rejects.toThrow('do not match');
    expect((Object.values(h.invitations)[0] as any).status).toBe('ACTIVE');
  });

  it('an expired link fails generically and is recorded as expired', async () => {
    const h = harness();
    await h.svc.issue('u1', 'admin');
    const token = h.tokenFromEmail();
    (Object.values(h.invitations)[0] as any).expiresAt = new Date(Date.now() - 1000);
    await expect(h.svc.validate(token)).rejects.toThrow(INVITATION_INVALID);
    expect((Object.values(h.invitations)[0] as any).status).toBe('EXPIRED');
    expect(h.events.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'INVITATION_EXPIRED' }));
  });

  it('resend revokes every older link', async () => {
    const h = harness();
    await h.svc.issue('u1', 'admin');
    const first = h.tokenFromEmail();
    await h.svc.issue('u1', 'admin', { resend: true });
    const second = h.tokenFromEmail();
    expect(first).not.toBe(second);
    await expect(h.svc.validate(first)).rejects.toThrow(INVITATION_INVALID);
    await expect(h.svc.validate(second)).resolves.toMatchObject({ valid: true });
    expect(h.events.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'INVITATION_RESENT' }));
    expect(h.events.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'INVITATION_REVOKED' }));
  });

  it.each([
    ['deactivated', { isActive: false, employmentState: 'DEACTIVATED' }],
    ['archived', { isActive: false, employmentState: 'ARCHIVED' }],
    ['access ended', { accessEndsAt: new Date(Date.now() - 1000) }],
  ])('a link sent before the account was %s stops working', async (_label, change) => {
    const h = harness();
    await h.svc.issue('u1', 'admin');
    const token = h.tokenFromEmail();
    Object.assign(h.users.u1, change);
    await expect(h.svc.accept(token, 'Str0ng-pass', 'Str0ng-pass')).rejects.toThrow(INVITATION_INVALID);
  });

  it('someone scheduled to join may set a password before their start date', async () => {
    const h = harness({ isActive: false, employmentState: 'SCHEDULED_TO_JOIN', scheduledActivationOn: new Date('2099-01-05T00:00:00Z') });
    await h.svc.issue('u1', 'admin');
    const out = await h.svc.accept(h.tokenFromEmail(), 'Str0ng-pass', 'Str0ng-pass');
    expect(out.startsOn).toBe('2099-01-05');
    expect(h.users.u1.isActive).toBe(false);
  });

  it('malformed and unknown tokens get the same generic message', async () => {
    const h = harness();
    for (const t of [undefined, '', 'short', 'x'.repeat(500), 'has spaces and !!! symbols here', 'A'.repeat(43)]) {
      await expect(h.svc.validate(t)).rejects.toThrow(INVITATION_INVALID);
    }
  });

  it('an email failure keeps the account and the invitation, marked FAILED for resend', async () => {
    const h = harness();
    h.email.sendWelcomeInvitation.mockResolvedValueOnce(false);
    const out = await h.svc.issue('u1', 'admin');
    expect(out.deliveryStatus).toBe('FAILED');
    expect((Object.values(h.invitations)[0] as any).deliveryStatus).toBe('FAILED');
  });

  it('no invitation for someone who already set a password', async () => {
    const h = harness({ passwordSetupRequired: false });
    await expect(h.svc.issue('u1', 'admin')).rejects.toThrow(/already set up/);
  });

  it('the expiry sweep is idempotent', async () => {
    const h = harness();
    await h.svc.issue('u1', 'admin');
    (Object.values(h.invitations)[0] as any).expiresAt = new Date(Date.now() - 1000);
    await h.svc.expireOverdue();
    await h.svc.expireOverdue();
    expect(h.events.log.mock.calls.filter((c: any[]) => c[0].action === 'INVITATION_EXPIRED')).toHaveLength(1);
  });
});

describe('Create User with the Sales CRM section', () => {
  function onboarding() {
    const users: any = { create: jest.fn(async (_data: any, _actor: any, opts: any) => { await opts.inTransaction?.({} as any, { id: 'new' }); return { id: 'new', name: 'N', email: 'n@example.test' }; }) };
    const invitations: any = { issue: jest.fn(async () => ({ invitationId: 'i', expiresAt: new Date(), deliveryStatus: 'SENT' })) };
    const ent = { hasWorkspaceAccess: true, status: 'ACTIVE', accessSource: 'EXPLICIT_GRANT', startsAt: null, expiresAt: null, functions: ['SALES'], actions: [], scope: { level: 'OWN', overridden: false, departmentIds: [], teamIds: [] }, evaluatedAt: '' };
    const salesCrm: any = {
      now: () => new Date(),
      validateForRole: jest.fn(async (_role: string, input: any) => { if (!input.reason) throw new BadRequestException('reason'); return { mode: input.mode, functions: input.functions }; }),
      applyInTx: jest.fn(async () => ({})),
      announceNewUser: jest.fn(async () => ent),
      prospectiveEntitlement: jest.fn(async () => ent),
    };
    return { svc: new UserOnboardingService(users, invitations, salesCrm), users, invitations, salesCrm };
  }
  const base = { name: 'N', email: 'n@example.test', roleId: 'role-emp' };

  it('without a password the account is invitation-first and one welcome invitation is issued', async () => {
    const o = onboarding();
    const out: any = await o.svc.create({ ...base, salesCrm: { mode: 'GRANT', functions: ['SALES'], reason: 'Sales desk' } }, 'admin');
    expect(o.users.create).toHaveBeenCalledWith(expect.objectContaining({ password: null }), 'admin', expect.objectContaining({ inviteFirst: true }));
    expect(o.salesCrm.applyInTx).toHaveBeenCalledWith(expect.anything(), 'admin', 'new', expect.objectContaining({ mode: 'GRANT' }), expect.any(Date), expect.objectContaining({ expectedVersion: null }));
    expect(o.invitations.issue).toHaveBeenCalledTimes(1);
    expect(o.invitations.issue).toHaveBeenCalledWith('new', 'admin', { crm: { functions: 'Sales', startsOn: null } });
    expect(out.passwordSetupRequired).toBe(true);
    expect(JSON.stringify(out)).not.toMatch(/password"\s*:\s*"/);
  });

  it('an invalid CRM section is refused before the account is created', async () => {
    const o = onboarding();
    await expect(o.svc.create({ ...base, salesCrm: { mode: 'GRANT', functions: ['SALES'] } as any }, 'admin')).rejects.toBeInstanceOf(BadRequestException);
    expect(o.users.create).not.toHaveBeenCalled();
    expect(o.invitations.issue).not.toHaveBeenCalled();
  });

  it('the legacy password path sends no invitation', async () => {
    const o = onboarding();
    await o.svc.create({ ...base, password: 'Admin-chosen1' }, 'admin');
    expect(o.users.create).toHaveBeenCalledWith(expect.objectContaining({ password: 'Admin-chosen1' }), 'admin', expect.objectContaining({ inviteFirst: false }));
    expect(o.invitations.issue).not.toHaveBeenCalled();
  });

  it('an invitation failure does not undo the account', async () => {
    const o = onboarding();
    o.invitations.issue.mockRejectedValueOnce(new Error('smtp down'));
    const out: any = await o.svc.create(base, 'admin');
    expect(out.id).toBe('new');
    expect(out.invitation.deliveryStatus).toBe('FAILED');
  });
});

describe('Login and reset codes for accounts awaiting password setup', () => {
  function auth(user: any) {
    const prisma: any = { user: { findFirst: jest.fn(async () => user) } };
    const email: any = { sendOtpEmail: jest.fn(async () => undefined) };
    const svc = new AuthService(prisma, { sign: () => 't' } as any, { get: () => 'secret' } as any, { log: jest.fn(async () => undefined) } as any, email, {} as any);
    return { svc, email };
  }
  it('cannot sign in, even with a matching credential', async () => {
    const password = await bcrypt.hash('whatever-1', 4);
    const { svc } = auth({ id: 'u', email: 'a@example.test', isActive: true, passwordSetupRequired: true, password, role: {}, department: null });
    await expect(svc.login({ email: 'a@example.test', password: 'whatever-1' } as any)).rejects.toBeInstanceOf(UnauthorizedException);
  });
  it('forgot-password returns the generic response without sending a code', async () => {
    const { svc, email } = auth({ id: 'u', email: 'a@example.test', isActive: true, passwordSetupRequired: true });
    const out = await svc.sendOtp('a@example.test');
    expect(out.message).toMatch(/If an account exists/);
    expect(email.sendOtpEmail).not.toHaveBeenCalled();
  });
});
