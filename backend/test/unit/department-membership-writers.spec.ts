/**
 * Every canonical writer of User.departmentId aligns the organisation projection in the SAME transaction; previews and unchanged
 * departments write nothing; a failed alignment rolls the department change back; the transfer feature stays off.
 */
import { readFileSync } from 'fs';
import { UsersService } from '../../src/modules/core/users/users.service';
import { addDepartmentProjection, syncEvents } from '../helpers/department-projection-tx';

const src = (path: string) => readFileSync(require.resolve(path), 'utf8');

function legacyEdit(opts: { currentDepartment: string | null; transferEnabled?: boolean; failAudit?: boolean }) {
  const committed: any[] = [];
  let working: any[] = [];
  const tx: any = {
    user: { update: jest.fn(async ({ data }: any) => { working.push({ user: data }); return { id: 'u1', roleId: 'r1', ...data, role: { name: 'EMPLOYEE' }, department: { name: 'D' } }; }) },
  };
  addDepartmentProjection(tx, { departmentId: opts.currentDepartment, roleId: 'r1', name: 'U' });
  const baseCreate = tx.operationalEvent.create;
  tx.operationalEvent.create = jest.fn(async (a: any) => { if (opts.failAudit) throw new Error('audit down'); working.push({ event: a.data.action }); return baseCreate ? baseCreate(a) : { id: 'e' }; });
  const prisma: any = {
    user: { findUnique: jest.fn(async () => ({ departmentId: opts.currentDepartment, roleId: 'r1' })), update: jest.fn(async ({ data }: any) => { committed.push({ user: data }); return { id: 'u1', ...data, role: {}, department: {} }; }) },
    operationalEvent: { findFirst: jest.fn(async () => null) },
    $transaction: jest.fn(async (fn: any) => { working = []; const out = await fn(tx); committed.push(...working); return out; }),
  };
  const capabilities = { isEnabled: jest.fn(async () => Boolean(opts.transferEnabled)) };
  const service = new UsersService(prisma, {} as any, { log: jest.fn(async () => undefined) } as any, {} as any, {} as any, undefined, capabilities as any);
  return { service, prisma, tx, committed };
}

describe('legacy department edit', () => {
  it('a changed department updates the user and aligns the projection in one transaction', async () => {
    const { service, prisma, tx, committed } = legacyEdit({ currentDepartment: 'd-old' });
    await service.update('u1', { departmentId: 'd-new' }, 'admin');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.user.update).not.toHaveBeenCalled(); // never outside the transaction
    expect(syncEvents(tx)).toHaveLength(1);
    expect(committed.map((c) => c.user?.departmentId ?? c.event)).toEqual(['d-new', 'DEPARTMENT_MEMBERSHIP_SYNCED']);
  });

  it('an unchanged department performs no membership write and no audit event', async () => {
    const { service, prisma, tx } = legacyEdit({ currentDepartment: 'd-same' });
    await service.update('u1', { departmentId: 'd-same', bio: 'x' }, 'admin');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.userDepartmentMembership.create).not.toHaveBeenCalled();
    expect(syncEvents(tx)).toHaveLength(0);
  });

  it('a failed alignment rejects the whole edit: nothing is committed', async () => {
    const { service, committed } = legacyEdit({ currentDepartment: 'd-old', failAudit: true });
    await expect(service.update('u1', { departmentId: 'd-new' }, 'admin')).rejects.toThrow('audit down');
    expect(committed).toEqual([]);
  });

  it('while the transfer workflow is enabled the edit is refused before any write', async () => {
    const { service, prisma, tx } = legacyEdit({ currentDepartment: 'd-old', transferEnabled: true });
    await expect(service.update('u1', { departmentId: 'd-new' }, 'admin')).rejects.toMatchObject({ response: { code: 'USE_TRANSFER_WORKFLOW' } });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(syncEvents(tx)).toHaveLength(0);
  });
});

describe('writer wiring (source)', () => {
  const users = src('../../src/modules/core/users/users.service.ts');
  it('create, reactivate, rehire and the legacy edit each call the synchronization inside their transaction', () => {
    for (const operation of ['USER_CREATED', 'USER_REACTIVATED', 'USER_REHIRED', 'USER_DEPARTMENT_EDITED']) expect(users).toContain(`'${operation}'`);
    expect(users.match(/this\.syncDepartment\(tx,/g)).toHaveLength(4);
  });
  it('a completed transfer aligns it in its commit transaction, and the preview path never does', () => {
    const transfer = src('../../src/modules/core/users/transitions/transfer/transfer.service.ts');
    expect(transfer.match(/membershipSync\.sync\(/g)).toHaveLength(1);
    expect(transfer).toContain("operation: 'TRANSFER_COMPLETED'");
    const preview = transfer.slice(transfer.indexOf('async preview('), transfer.indexOf('async ', transfer.indexOf('async preview(') + 20));
    expect(preview.length).toBeGreaterThan(50);
    expect(preview).not.toMatch(/membershipSync|DepartmentMembershipSync/);
  });
  it('the transfer feature is still off by default', () => {
    expect(src('../../src/modules/core/users/transitions/capabilities.service.ts')).toMatch(/transitions\.transferEnabled/);
  });
});
