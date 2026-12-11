/**
 * Monthly correction usage shown in the Request a correction pop-up.
 *
 *   U1-U7  GET /attendance/regularization/me/usage returns the SAME count the
 *          submission limit uses: per employee, per corrected-date month,
 *          rejected requests included, punch and status buckets apart.
 */
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TVAService } from '../../src/common/services/tva.service';
import { RegularizationService } from '../../src/modules/platform/attendance/regularization/regularization.service';
import { makeRawSqlDouble } from '../helpers/raw-sql-double';

const tva = () => new TVAService({ get: () => undefined } as unknown as ConfigService);
const PUNCH_TYPES = ['MISSING_PUNCH_IN', 'MISSING_PUNCH_OUT', 'INCORRECT_PUNCH_IN', 'INCORRECT_PUNCH_OUT'] as const;

// In-memory table: count() evaluates the service's own where clause.
const matchesValue = (value: any, cond: any): boolean => {
  if (cond === null) return value === null || value === undefined;
  if (cond instanceof Date) return value instanceof Date && value.getTime() === cond.getTime();
  if (typeof cond === 'object') {
    if ('in' in cond) return cond.in.includes(value);
    if ('notIn' in cond) return !cond.notIn.includes(value);
    if ('gte' in cond || 'lt' in cond) return (!cond.gte || value >= cond.gte) && (!cond.lt || value < cond.lt);
  }
  return value === cond;
};
const matchesWhere = (row: any, where: any): boolean => Object.entries(where).every(([key, cond]: [string, any]) =>
  key === 'OR' ? cond.some((alt: any) => matchesWhere(row, alt)) : matchesValue(row[key], cond));

function rig(rows: any[] = []) {
  const table = rows.map((r) => ({ status: 'PENDING', policyCorrectionType: null, ...r, date: new Date(`${r.date}T00:00:00.000Z`) }));
  const raw = makeRawSqlDouble();
  const prisma: any = {
    $transaction: jest.fn((fn: any) => fn({ ...prisma, ...raw })),
    attendanceRegularization: {
      count: jest.fn(({ where }: any) => Promise.resolve(table.filter((r) => matchesWhere(r, where)).length)),
      findFirst: jest.fn(({ where }: any) => Promise.resolve(table.find((r) => matchesWhere(r, where)) ?? null)),
      create: jest.fn(({ data }: any) => { const row = { id: `reg-${table.length + 1}`, ...data }; table.push(row); return Promise.resolve(row); }),
    },
    dailyAttendance: { findUnique: jest.fn().mockResolvedValue(null) },
  };
  const service = new RegularizationService(
    prisma, tva(), { log: jest.fn().mockResolvedValue(undefined) } as any,
    { resolveApproverChainFor: jest.fn().mockResolvedValue([{ id: 'mgr-1', tier: 'MANAGER' }]), isApproverFor: jest.fn() } as any,
    { isHrOrAdmin: () => false } as any, { get: jest.fn().mockResolvedValue({ regularizationEnabled: true }) } as any,
    { reviseForApprovedCorrection: jest.fn() } as any,
  );
  const submit = (requestType: string, date: string, userId = 'emp-1') =>
    service.create(userId, { businessDate: date, requestType: requestType as any, reason: 'please correct this day' });
  return { service, prisma, table, submit };
}

const aug = (day: number) => `2026-08-${String(day).padStart(2, '0')}`;
const punchRows = (n: number, over: any = {}) => Array.from({ length: n }, (_, i) => ({ userId: 'emp-1', date: aug(i + 1), requestType: 'MISSING_PUNCH', policyCorrectionType: PUNCH_TYPES[i % 4], ...over }));
const statusRows = (n: number, over: any = {}) => Array.from({ length: n }, (_, i) => ({ userId: 'emp-1', date: aug(i + 11), requestType: 'OTHER', policyCorrectionType: 'INCORRECT_ATTENDANCE_STATUS', ...over }));

describe('U monthly correction usage', () => {
  it('U1. returns the month, used counts, and the limits 10 punch and 4 status', async () => {
    const { service } = rig([...punchRows(3), ...statusRows(1)]);
    await expect(service.usageForMonth('emp-1', '2026-08')).resolves.toEqual({
      month: '2026-08',
      punch: { used: 3, limit: 10 },
      status: { used: 1, limit: 4 },
    });
  });

  it('U2. rejected (and approved) requests are counted, exactly as the limit counts them', async () => {
    const { service } = rig([...punchRows(2, { status: 'REJECTED' }), ...statusRows(2, { status: 'APPROVED' })]);
    const usage = await service.usageForMonth('emp-1', '2026-08');
    expect(usage.punch.used).toBe(2);
    expect(usage.status.used).toBe(2);
  });

  it('U3. the usage reads the same where clause the submission check uses', async () => {
    const { service, prisma, submit } = rig(punchRows(4));
    await service.usageForMonth('emp-1', '2026-08');
    const usageWhere = prisma.attendanceRegularization.count.mock.calls[0][0].where;
    prisma.attendanceRegularization.count.mockClear();
    await submit('MISSING_PUNCH_IN', aug(25));
    expect(prisma.attendanceRegularization.count.mock.calls[0][0].where).toEqual(usageWhere);
  });

  it('U4. when usage shows 10 of 10 punch, a punch submission is refused; 4 of 4 status refuses a status one', async () => {
    const { service, submit } = rig([...punchRows(8, { status: 'REJECTED' }), ...punchRows(2).map((r, i) => ({ ...r, date: aug(21 + i) })), ...statusRows(4)]);
    const usage = await service.usageForMonth('emp-1', '2026-08');
    expect(usage.punch).toEqual({ used: 10, limit: 10 });
    expect(usage.status).toEqual({ used: 4, limit: 4 });
    await expect(submit('INCORRECT_PUNCH_OUT', aug(28))).rejects.toThrow('ten missing/incorrect punch');
    await expect(submit('INCORRECT_ATTENDANCE_STATUS', aug(28))).rejects.toThrow('four attendance-status');
  });

  it('U5. after a successful submission the usage goes up by one in that bucket only', async () => {
    const { service, submit } = rig(punchRows(3));
    await submit('INCORRECT_ATTENDANCE_STATUS', aug(25));
    const usage = await service.usageForMonth('emp-1', '2026-08');
    expect(usage.punch.used).toBe(3);
    expect(usage.status.used).toBe(1);
  });

  it('U6. counts only the caller and only corrected dates inside the month', async () => {
    const { service } = rig([
      ...punchRows(5, { userId: 'emp-2' }),
      { userId: 'emp-1', date: '2026-07-31', requestType: 'MISSING_PUNCH', policyCorrectionType: 'MISSING_PUNCH_IN' },
      { userId: 'emp-1', date: '2026-09-01', requestType: 'OTHER', policyCorrectionType: 'INCORRECT_ATTENDANCE_STATUS' },
      { userId: 'emp-1', date: '2026-08-31', requestType: 'LATE_CORRECTION' },
    ]);
    const usage = await service.usageForMonth('emp-1', '2026-08');
    expect(usage.punch.used).toBe(1);
    expect(usage.status.used).toBe(0);
  });

  it('U7. a malformed month is refused; no month means the company\'s current month', async () => {
    const { service } = rig();
    await expect(service.usageForMonth('emp-1', '2026-13')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.usageForMonth('emp-1', 'august')).rejects.toBeInstanceOf(BadRequestException);
    const usage = await service.usageForMonth('emp-1');
    expect(usage.month).toBe(tva().companyToday().slice(0, 7));
  });
});
