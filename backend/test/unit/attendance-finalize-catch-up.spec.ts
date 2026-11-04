import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import {
  AttendanceProcessingService,
  FINALIZE_CATCH_UP_DAYS,
} from '../../src/modules/platform/attendance/processing/attendance-processing.service';
import { AttendanceSchedulerService } from '../../src/modules/platform/attendance/processing/attendance-scheduler.service';
import { TVAService } from '../../src/common/services/tva.service';

// P0-3. The nightly finalize used to cover only yesterday, so a missed night
// left its days CALCULATED for ever. It now also finalizes days inside a short
// window, through the same finalizeEligible / finalize() rules.

type Row = { userId: string; date: string; evaluationState: string; locked: boolean };
const dayOf = (d: Date) => d.toISOString().slice(0, 10);

function rig(rows: Row[], flags = { automatic: true, shadow: false, official: true }) {
  const tva = new TVAService({ get: () => undefined } as unknown as ConfigService);
  const prisma: any = {
    dailyAttendance: {
      // A small in-memory stand-in honouring the filters the service sends.
      findMany: jest.fn(async ({ where }: any) => {
        const match = rows.filter((r) => {
          const d = new Date(`${r.date}T00:00:00.000Z`);
          if (where.date instanceof Date && dayOf(where.date) !== r.date) return false;
          if (where.date?.gte && d < where.date.gte) return false;
          if (where.date?.lt && d >= where.date.lt) return false;
          return r.evaluationState === where.evaluationState && r.locked === where.locked;
        });
        return match.map((r) => ({ userId: r.userId, date: new Date(`${r.date}T00:00:00.000Z`) }));
      }),
    },
  };
  const evaluator: any = {
    finalize: jest.fn(async (userId: string, businessDate: string) => {
      const row = rows.find((r) => r.userId === userId && r.date === businessDate)!;
      if (row.evaluationState === 'NEEDS_REVIEW') return { finalized: false, reason: 'NEEDS_REVIEW' };
      row.evaluationState = 'FINALIZED';
      row.locked = true;
      return { finalized: true, reason: 'FINALIZED' };
    }),
  };
  const settings: any = {
    get: jest.fn().mockResolvedValue({
      automaticEvaluationEnabled: flags.automatic,
      shadowEnabled: flags.shadow,
      officialWriteEnabled: flags.official,
    }),
  };
  const audit: any[] = [];
  const processing = new AttendanceProcessingService(
    prisma, tva, settings, { log: jest.fn(async (e: any) => { audit.push(e); }) } as any, evaluator,
  );
  const scheduler = new AttendanceSchedulerService(processing, tva, { remindForDate: jest.fn() } as any);
  return { processing, scheduler, evaluator, audit, rows };
}

describe('nightly finalize catch-up', () => {
  const YESTERDAY = '2026-11-03';

  it('finalizes a CALCULATED day missed 5 days ago, plus yesterday', async () => {
    const { processing, rows } = rig([
      { userId: 'e1', date: '2026-10-29', evaluationState: 'CALCULATED', locked: false },
      { userId: 'e1', date: YESTERDAY, evaluationState: 'CALCULATED', locked: false },
    ]);
    const out = await processing.finalizeWithCatchUp(YESTERDAY);
    expect(out.map((o) => [o.businessDate, o.finalized])).toEqual([['2026-10-29', 1], [YESTERDAY, 1]]);
    expect(rows.every((r) => r.evaluationState === 'FINALIZED' && r.locked)).toBe(true);
  });

  it(`leaves days older than the ${FINALIZE_CATCH_UP_DAYS}-day window for HR`, async () => {
    const { processing, evaluator } = rig([
      { userId: 'e1', date: '2026-10-27', evaluationState: 'CALCULATED', locked: false }, // 8th day back
      { userId: 'e1', date: '2026-10-28', evaluationState: 'CALCULATED', locked: false }, // 7th day back
    ]);
    const out = await processing.finalizeWithCatchUp(YESTERDAY);
    expect(out.map((o) => o.businessDate)).toEqual(['2026-10-28', YESTERDAY]);
    expect(evaluator.finalize).not.toHaveBeenCalledWith('e1', '2026-10-27');
  });

  it('never finalizes a NEEDS_REVIEW or locked day', async () => {
    const { processing, evaluator, rows } = rig([
      { userId: 'e1', date: '2026-10-30', evaluationState: 'NEEDS_REVIEW', locked: false },
      { userId: 'e2', date: '2026-10-30', evaluationState: 'CALCULATED', locked: true },
    ]);
    await processing.finalizeWithCatchUp(YESTERDAY);
    expect(evaluator.finalize).not.toHaveBeenCalled();
    expect(rows.map((r) => r.evaluationState)).toEqual(['NEEDS_REVIEW', 'CALCULATED']);
  });

  it('still runs yesterday every night, so each night leaves its audit row', async () => {
    const { processing, audit } = rig([]);
    const out = await processing.finalizeWithCatchUp(YESTERDAY);
    expect(out).toEqual([{ businessDate: YESTERDAY, finalized: 0, skipped: 0, failed: 0 }]);
    expect(audit.map((e) => e.entityId)).toEqual([`finalize:${YESTERDAY}`]);
  });

  it('a second run finds nothing left to finalize', async () => {
    const { processing, evaluator } = rig([
      { userId: 'e1', date: '2026-10-31', evaluationState: 'CALCULATED', locked: false },
    ]);
    await processing.finalizeWithCatchUp(YESTERDAY);
    evaluator.finalize.mockClear();
    await processing.finalizeWithCatchUp(YESTERDAY);
    expect(evaluator.finalize).not.toHaveBeenCalled();
  });

  it.each([
    ['DISABLED', { automatic: false, shadow: false, official: true }],
    ['SHADOW', { automatic: true, shadow: true, official: false }],
    ['CONFIGURATION_ERROR', { automatic: true, shadow: true, official: true }],
  ])('the 02:00 cron finalizes nothing in %s mode', async (_mode, flags) => {
    const { scheduler, evaluator } = rig(
      [{ userId: 'e1', date: '2026-10-30', evaluationState: 'CALCULATED', locked: false }],
      flags,
    );
    await scheduler.finalizePreviousDay();
    expect(evaluator.finalize).not.toHaveBeenCalled();
  });

  it('the 02:00 cron uses the catch-up in OFFICIAL mode', async () => {
    const { scheduler, processing } = rig([]);
    const spy = jest.spyOn(processing, 'finalizeWithCatchUp');
    await scheduler.finalizePreviousDay();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
