/**
 * Leave balances: undoing a balance sheet import, and one person's history.
 * An in-memory table stands in for employee_leave_balances. Synthetic people.
 */
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { LeaveBalancesService } from '../../src/modules/operations/leave/balances/leave-balances.service';

type Row = { id: string; userId: string; financialYear: number; kind: string; days: number; asOfDate: Date | null; source: string; note: string | null; importId: string | null; actorId: string; actorName: string; history: any[]; updatedAt: Date };

function rig(rows: Row[], summary: any = { changed: 2, lines: [] }) {
  const balances = [...rows];
  const batch = { id: 'imp1', summary };
  const table = {
    findMany: jest.fn(({ where }: any) => Promise.resolve(balances.filter((b) => b.importId === where.importId))),
    findUnique: jest.fn(({ where }: any) => Promise.resolve(balances.find((b) => b.userId === where.userId_financialYear.userId && b.financialYear === where.userId_financialYear.financialYear) ?? null)),
    delete: jest.fn(({ where }: any) => { balances.splice(balances.findIndex((b) => b.id === where.id), 1); return Promise.resolve(); }),
    update: jest.fn(({ where, data }: any) => { Object.assign(balances.find((b) => b.id === where.id)!, data); return Promise.resolve(); }),
  };
  const imports = {
    findUnique: jest.fn(() => Promise.resolve(batch)),
    update: jest.fn(({ data }: any) => { batch.summary = data.summary; return Promise.resolve(); }),
  };
  const prisma: any = {
    employeeLeaveBalance: table,
    leaveBalanceImport: imports,
    user: { findMany: jest.fn(() => Promise.resolve([{ id: 'old-admin', name: 'Old Admin' }])) },
    $transaction: (fn: any) => fn(prisma),
  };
  const tva: any = { now: () => new Date('2026-12-09T10:00:00.000Z'), financialYear: () => ({ startYear: 2026 }) };
  const access: any = { isAdmin: (a: any) => a.role === 'ADMIN' || a.role === 'SUPER_ADMIN', isHrOrAdmin: (a: any) => a.isHR || a.role === 'ADMIN' || a.role === 'SUPER_ADMIN' };
  const service = new LeaveBalancesService(prisma, tva, access, {} as any);
  return { service, balances, batch };
}

const ADMIN = { id: 'a1', name: 'Test Admin', role: 'SUPER_ADMIN' };
const HR = { id: 'h1', name: 'Test HR', role: 'EMPLOYEE', isHR: true };
const row = (over: Partial<Row>): Row => ({ id: 'b1', userId: 'u1', financialYear: 2026, kind: 'LEFT_ON_DATE', days: 6.5, asOfDate: new Date('2026-11-30T00:00:00.000Z'), source: 'SHEET', note: 'Sheet import: nov.xlsx', importId: 'imp1', actorId: 'a1', actorName: 'Test Admin', history: [], updatedAt: new Date('2026-12-08T10:30:00.000Z'), ...over });

describe('undo a balance sheet import', () => {
  it('a person with an earlier balance gets it back; a person with none goes back to the leave policy', async () => {
    const earlier = { kind: 'ALLOWED', days: 16, asOfDate: null, source: 'MANUAL', note: 'Carried forward', importId: null, actorId: 'a1', actorName: 'Test Admin', at: '2026-12-01T09:00:00.000Z' };
    const { service, balances, batch } = rig([row({ id: 'b1', userId: 'u1', history: [earlier] }), row({ id: 'b2', userId: 'u2' })]);
    expect(await service.undoImport(ADMIN, 'imp1')).toEqual({ restored: 2, skipped: 0 });
    expect(balances).toHaveLength(1);
    expect(balances[0]).toMatchObject({ userId: 'u1', kind: 'ALLOWED', days: 16, asOfDate: null, source: 'MANUAL', note: 'Carried forward', importId: null, history: [] });
    expect(batch.summary.undone).toMatchObject({ byName: 'Test Admin', restored: 2, skipped: 0 });
  });

  it('a person changed again after the import keeps the later value (counted as kept)', async () => {
    const { service, balances } = rig([row({ id: 'b1', userId: 'u1' }), row({ id: 'b2', userId: 'u2', importId: null, source: 'MANUAL', days: 10 })]);
    expect(await service.undoImport(ADMIN, 'imp1')).toEqual({ restored: 1, skipped: 1 });
    expect(balances).toEqual([expect.objectContaining({ userId: 'u2', days: 10 })]);
  });

  it('cannot be undone twice, and only by an Admin or Super Admin', async () => {
    const { service } = rig([row({})], { changed: 1, undone: { at: 'x' } });
    await expect(service.undoImport(ADMIN, 'imp1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(rig([row({})]).service.undoImport(HR, 'imp1')).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('one person history', () => {
  it('now first, then earlier values newest first, with who changed them', async () => {
    const history = [
      { kind: 'ALLOWED', days: 14, asOfDate: null, source: 'MANUAL', note: 'Start', actorId: 'old-admin', at: '2026-10-01T09:00:00.000Z' },
      { kind: 'ALLOWED', days: 16, asOfDate: null, source: 'MANUAL', note: 'Carried forward', actorId: 'a1', actorName: 'Test Admin', at: '2026-12-01T09:00:00.000Z' },
    ];
    const { service } = rig([row({ history })]);
    const res = await service.personHistory(HR, 'u1', {});
    expect(res.entries.map((e) => [e.now, e.days, e.by])).toEqual([[true, 6.5, 'Test Admin'], [false, 16, 'Test Admin'], [false, 14, 'Old Admin']]);
    expect(res.entries[0].asOfDate).toBe('2026-11-30');
  });

  it('nobody changed: empty (the leave policy)', async () => {
    expect((await rig([]).service.personHistory(HR, 'u9', {})).entries).toEqual([]);
  });
});
