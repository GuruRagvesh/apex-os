/**
 * Approving a correction for a day the evaluator cannot make official.
 *
 * A day whose attendance context is BLOCKED (setup incomplete), EXEMPT or
 * NOT_EMPLOYED has no official result: the evaluator returns status null and
 * the ordinary evaluation path writes no daily_attendance row for it. The
 * approval path used to upsert that null-status result anyway (whether or not
 * an older row existed for the day), which Prisma
 * rejects before it reaches the database ("Argument `user` is missing" --
 * Prisma's report of the first input shape it tried), and the reviewer got a
 * 500.
 *
 * The contract proved here: the approval is refused with a 409 that says why,
 * nothing is written, and the request stays open for a decision once the setup
 * is fixed.
 */

import { buildHarness, Harness, seedCompany, Seed, givenAttendance, DATE } from './harness';
import { TVAService } from '../../src/common/services/tva.service';
import { EventLoggerService } from '../../src/common/services/event-logger.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { CorrectionAuthorityService } from '../../src/modules/platform/attendance/regularization/correction-authority.service';
import { CorrectionDecisionService } from '../../src/modules/platform/attendance/regularization/correction-decision.service';

const DAY = new Date(`${DATE}T00:00:00.000Z`);
const ist = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+05:30`);

describe('correction approval on a day with no official result (PostgreSQL)', () => {
  let h: Harness;
  let seed: Seed;
  let decisions: CorrectionDecisionService;

  const settings = { get: async () => ({ correctionDecisionEnabled: false, regularizationEnabled: true }) };

  beforeAll(async () => {
    h = await buildHarness();
    const tva = h.moduleRef.get(TVAService);
    const access = h.moduleRef.get(AccessPolicyService);
    const events = h.moduleRef.get(EventLoggerService);
    const authority = new CorrectionAuthorityService(h.prisma, access);
    const notifications: any = { sendNotification: async () => ({}) };
    decisions = new CorrectionDecisionService(h.prisma, tva, events, settings as any, h.evaluator, authority, notifications);
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(async () => {
    seed = await seedCompany(h.prisma);
    // Employee F loses their attendance profile: the context for every date is
    // BLOCKED (NO_PROFILE_FOR_DATE), so no official row exists or can be made.
    await h.prisma.employeeAttendanceProfile.deleteMany({ where: { userId: seed.employees.F.id } });
  });

  async function missingPunchRequest(userId: string, status = 'PENDING') {
    return h.prisma.attendanceRegularization.create({
      data: {
        userId,
        date: DAY,
        requestType: 'MISSING_PUNCH',
        reason: 'Forgot to punch out after the client call.',
        requestedPunchIn: ist(DATE, '09:30'),
        requestedPunchOut: ist(DATE, '18:45'),
        status,
        hrDecisionAt: status === 'PENDING' ? null : new Date(),
      } as any,
    });
  }

  it('the evaluator says the day is not official and no row exists for it', async () => {
    const result = await h.evaluator.evaluate(seed.employees.F.id, DATE);
    expect(result.official).toBe(false);
    expect(result.status).toBeNull();
    expect(await h.prisma.dailyAttendance.count({ where: { userId: seed.employees.F.id } })).toBe(0);
  });

  it('HR approval through the compatibility decision path is refused with a 409, not a 500', async () => {
    const row = await missingPunchRequest(seed.employees.F.id);

    const attempt = decisions.decideCompatibility('u-hr', row.id, { decision: 'APPROVE', reason: 'Badge log confirms the times.' });

    await expect(attempt).rejects.toMatchObject({
      status: 409,
      response: { code: 'ATTENDANCE_NOT_OFFICIAL', calculationReason: 'CONTEXT_BLOCKED' },
    });

    // Nothing committed: the request is still open and no day was invented.
    const after = await h.prisma.attendanceRegularization.findUnique({ where: { id: row.id } });
    expect(after!.status).toBe('PENDING');
    expect(after!.applicationStatus).toBeNull();
    expect(await h.prisma.dailyAttendance.count({ where: { userId: seed.employees.F.id } })).toBe(0);
  });

  it('a stored row written before the setup broke does not help: still a 409, and the row is untouched', async () => {
    // The shape seen on the local stack: a MISSING_PUNCH row exists, but the
    // employee has no attendance profile, so today's evaluator cannot settle it.
    // Prisma validates the whole upsert input, so this fails like the no-row case.
    const day = await givenAttendance(h.prisma, seed.employees.F.id, DATE, {
      punchOutAt: null,
      status: 'MISSING_PUNCH',
      evaluationState: 'NEEDS_REVIEW',
    });
    const row = await missingPunchRequest(seed.employees.F.id);

    await expect(
      decisions.decideCompatibility('u-hr', row.id, { decision: 'APPROVE', reason: 'Badge log confirms the times.', reviewedFingerprint: day.sourceFingerprint }),
    ).rejects.toMatchObject({ status: 409, response: { code: 'ATTENDANCE_NOT_OFFICIAL', calculationReason: 'CONTEXT_BLOCKED' } });

    const after = await h.prisma.dailyAttendance.findUnique({ where: { id: day.id } });
    expect(after).toMatchObject({ status: 'MISSING_PUNCH', revision: day.revision, lastRegularizationId: null });
    expect((await h.prisma.attendanceRegularization.findUnique({ where: { id: row.id } }))!.status).toBe('PENDING');
  });

  it('the revision chokepoint itself refuses to write a null-status day', async () => {
    const reg = await missingPunchRequest(seed.employees.F.id, 'HR_APPROVED');

    const attempt = h.prisma.$transaction(async (tx) =>
      h.evaluator.reviseForApprovedCorrection(tx as any, seed.employees.F.id, DATE, reg.id),
    );

    await expect(attempt).rejects.toMatchObject({ status: 409, response: { code: 'ATTENDANCE_NOT_OFFICIAL' } });
    expect(await h.prisma.dailyAttendance.count({ where: { userId: seed.employees.F.id } })).toBe(0);
  });
});
