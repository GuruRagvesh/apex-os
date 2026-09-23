import { WorkdayReminderSchedulerService } from '../../src/modules/platform/workday/reminders/workday-reminder-scheduler.service';
import { build, NOW, SESSION, USER, BREAK } from '../helpers/workday-reminder-rig';

/**
 * The reminder service, against a store that refuses what PostgreSQL refuses.
 *
 * Every claim here is about a WHERE clause matching a row somebody else may
 * have already changed. A double that answered `{ count: 1 }` to everything
 * would agree with all of it whether or not the code was written -- so the
 * store in test/helpers actually matches, actually counts, and actually
 * enforces the two partial unique indexes the migration hand-writes.
 */


const auditActions = (logger: any) =>
  logger.log.mock.calls.map((c: any[]) => c[0].action as string);

// ════════════════════════════════════════════════════════════════════════════
describe('scheduling', () => {
  it('1. THE MASTER SWITCH OFF MEANS NO ROW IS EVER WRITTEN', () => {
    // A deploy must not be the thing that starts alarming fifty-six people.
    const { service, store } = build({ settings: { enabled: false } });
    return service
      .scheduleBreakReminder({ userId: USER, workSessionId: SESSION, breakLogId: BREAK, startedAt: NOW })
      .then((r) => {
        expect(r).toBeNull();
        expect(store.rows).toHaveLength(0);
      });
  });

  it('2. a break reminder is due the configured interval after the break began', async () => {
    const { service, store } = build({ settings: { firstReminderAfterMinutes: 20 } });
    await service.scheduleBreakReminder({
      userId: USER, workSessionId: SESSION, breakLogId: BREAK, startedAt: NOW,
    });
    expect(+store.rows[0].dueAt).toBe(+NOW + 20 * 60_000);
    expect(store.rows[0].type).toBe('BREAK_RESUME');
  });

  it('3. the snooze limit is SNAPSHOTTED onto the row at creation', async () => {
    // HR lowering the company maximum mid-break must not change the deal this
    // reminder started with.
    const { service, store } = build({ settings: { maximumSnoozes: 3 } });
    await service.scheduleBreakReminder({
      userId: USER, workSessionId: SESSION, breakLogId: BREAK, startedAt: NOW,
    });
    expect(store.rows[0].maxSnoozes).toBe(3);
  });

  it('4. the sound is resolved once and snapshotted, not read at delivery', async () => {
    const { service, store, settings } = build();
    await service.scheduleBreakReminder({
      userId: USER, workSessionId: SESSION, breakLogId: BREAK, startedAt: NOW,
    });
    expect(settings.resolveSoundFor).toHaveBeenCalledWith(USER);
    expect(store.rows[0].soundKey).toBe('bell');
  });

  it('5. ONE LIFECYCLE PER BREAK: a second attempt is absorbed, not duplicated', async () => {
    // The partial unique index is what actually guarantees this. Two devices
    // racing to start the same break is a race the database settles.
    const { service, store } = build();
    const input = { userId: USER, workSessionId: SESSION, breakLogId: BREAK, startedAt: NOW };
    await service.scheduleBreakReminder(input);
    const second = await service.scheduleBreakReminder(input);
    expect(second).toBeNull();
    expect(store.rows).toHaveLength(1);
  });

  // ── The completion trigger ────────────────────────────────────────────────
  //
  // Fixtures deliberately avoid the approved defaults. The shift starts 09:30
  // and requires 540 minutes in production; these use 10:00 and 400, so a
  // hardcoded 18:30 cannot pass for a policy lookup.
  const SHIFT = { startTime: '10:00', minimumWorkingMinutes: 400 };
  const withAttendance = (punchIso: string | null, over: any = {}) => ({
    profile: { assignedShiftId: 'shift-1' },
    shift: SHIFT,
    attendance: punchIso ? { punchInAt: new Date(punchIso) } : null,
    ...over,
  });

  it('6. ONE COMPLETION REMINDER PER WORKDAY, likewise', async () => {
    const { service, store } = build(withAttendance('2026-09-04T04:00:00.000Z'));
    const input = { userId: USER, workSessionId: SESSION, businessDate: '2026-09-04', now: NOW };
    await service.scheduleWorkdayEndReminder(input);
    const second = await service.scheduleWorkdayEndReminder(input);
    expect(second).toBeNull();
    expect(store.rows.filter((r) => r.type === 'WORKDAY_END')).toHaveLength(1);
  });

  it('7. NO PUNCH IN MEANS NO COMPLETION. Nothing is fabricated.', async () => {
    // At login there is often no punch yet. A completion banner states that
    // somebody finished their day; inventing one from absent attendance data
    // says something the record does not.
    const { service, store } = build(withAttendance(null));
    const r = await service.scheduleWorkdayEndReminder({
      userId: USER, workSessionId: SESSION, businessDate: '2026-09-04', now: NOW,
    });
    expect(r).toBeNull();
    expect(store.rows).toHaveLength(0);
  });

  it('7b. no shift, and no required presence, are equally unresolved', async () => {
    for (const broken of [{ profile: null }, { shift: null }]) {
      const { service, store } = build(withAttendance('2026-09-04T04:00:00.000Z', broken));
      expect(
        await service.scheduleWorkdayEndReminder({
          userId: USER, workSessionId: SESSION, businessDate: '2026-09-04', now: NOW,
        }),
      ).toBeNull();
      expect(store.rows).toHaveLength(0);
    }
  });

  it('8. somebody whose required presence is already behind them is not congratulated', async () => {
    const late = new Date('2026-09-04T15:00:00.000Z'); // 20:30 IST
    const { service, store } = build(withAttendance('2026-09-04T02:00:00.000Z', { now: late }));
    const r = await service.scheduleWorkdayEndReminder({
      userId: USER, workSessionId: SESSION, businessDate: '2026-09-04', now: late,
    });
    expect(r).toBeNull();
    expect(store.rows).toHaveLength(0);
  });

  it('9. AN EARLY ARRIVAL DOES NOT FINISH EARLY', async () => {
    // Punch 08:00 IST, shift starts 10:00. The clock does not start before the
    // company day does, so completion is 10:00 + 400 = 16:40 IST, not 14:40.
    const { service, store } = build(withAttendance('2026-09-04T02:30:00.000Z')); // 08:00 IST
    await service.scheduleWorkdayEndReminder({
      userId: USER, workSessionId: SESSION, businessDate: '2026-09-04', now: NOW,
    });
    // 16:40 IST is 11:10Z.
    expect(store.rows[0].dueAt.toISOString()).toBe('2026-09-04T11:10:00.000Z');
  });

  it('9b. A LATE ARRIVAL MOVES COMPLETION LATER', async () => {
    // Punch 11:00 IST, after the 10:00 start. Completion is 11:00 + 400 =
    // 17:40 IST. The flexi window is genuinely flexible, not a free hour.
    const { service, store } = build(withAttendance('2026-09-04T05:30:00.000Z')); // 11:00 IST
    await service.scheduleWorkdayEndReminder({
      userId: USER, workSessionId: SESSION, businessDate: '2026-09-04', now: NOW,
    });
    // 17:40 IST is 12:10Z.
    expect(store.rows[0].dueAt.toISOString()).toBe('2026-09-04T12:10:00.000Z');
  });

  it('9c. A COMPLETION NEITHER SNOOZES NOR REPEATS, by its own snapshotted limits', async () => {
    const { service, store } = build(withAttendance('2026-09-04T04:00:00.000Z'));
    await service.scheduleWorkdayEndReminder({
      userId: USER, workSessionId: SESSION, businessDate: '2026-09-04', now: NOW,
    });
    const row = store.rows[0];
    expect(row.maxSnoozes).toBe(0);
    expect(row.maxRingAttempts).toBe(1);
  });

  it('10. a malformed shift start schedules nothing rather than a wrong time', async () => {
    const { service, store } = build(
      withAttendance('2026-09-04T04:00:00.000Z', {
        shift: { startTime: 'half six', minimumWorkingMinutes: 400 },
      }),
    );
    expect(
      await service.scheduleWorkdayEndReminder({
        userId: USER, workSessionId: SESSION, businessDate: '2026-09-04', now: NOW,
      }),
    ).toBeNull();
    expect(store.rows).toHaveLength(0);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('cancellation — the world moved on', () => {
  const seeds = [
    { id: 'r1', userId: USER, workSessionId: SESSION, breakLogId: BREAK, type: 'BREAK_RESUME' as const, dueAt: NOW, status: 'SENT' },
    { id: 'r2', userId: USER, workSessionId: SESSION, type: 'WORKDAY_END' as const, dueAt: NOW },
  ];

  it('11. ending the break cancels its reminder', async () => {
    const { service, store } = build({ seeds });
    expect(await service.cancelForBreakEnd(BREAK)).toBe(1);
    expect(store.byId('r1').status).toBe('CANCELLED');
    expect(store.byId('r2').status).toBe('SCHEDULED');
  });

  it('12. closing the workday cancels EVERY reminder for that session', async () => {
    const { service, store } = build({ seeds });
    expect(await service.cancelForWorkdayEnd(SESSION)).toBe(2);
    expect(store.byId('r1').status).toBe('CANCELLED');
    expect(store.byId('r2').status).toBe('CANCELLED');
  });

  it('13. an already-acknowledged reminder is NOT overwritten by a cancel', async () => {
    // What the employee did is the more valuable fact of the two. Cancelling
    // over it would lose the distinction the action enum exists to keep.
    const { service, store } = build({
      seeds: [{ ...seeds[0], status: 'ACKNOWLEDGED', action: 'RESUME_WORK' }],
    });
    expect(await service.cancelForBreakEnd(BREAK)).toBe(0);
    expect(store.byId('r1').status).toBe('ACKNOWLEDGED');
    expect(store.byId('r1').action).toBe('RESUME_WORK');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the claim query', () => {
  it('14. takes rows without waiting on another worker', async () => {
    // SKIP LOCKED is what makes two backend instances safe. Asserted on the
    // statement, because a JS double cannot honestly reproduce engine locking.
    const { service, claimStatements } = build();
    await service.claimDueReminders(NOW);
    const sql = claimStatements.join(' ');
    expect(sql).toMatch(/FOR UPDATE\s+SKIP LOCKED/);
  });

  it('15. claims only what is due, oldest first, in a bounded batch', async () => {
    const { service, claimStatements } = build();
    await service.claimDueReminders(NOW);
    const sql = claimStatements.join(' ').replace(/\s+/g, ' ');
    expect(sql).toMatch(/"status" IN \('SCHEDULED', 'SNOOZED'\)/);
    expect(sql).toMatch(/"dueAt" <= \?/);
    expect(sql).toMatch(/ORDER BY "dueAt" ASC/);
    expect(sql).toMatch(/LIMIT/);
  });

  it('16. writes a claim token and counts the attempt', async () => {
    const { service, claimStatements } = build();
    await service.claimDueReminders(NOW);
    const sql = claimStatements.join(' ').replace(/\s+/g, ' ');
    expect(sql).toMatch(/SET "status" = 'DELIVERING'/);
    expect(sql).toMatch(/"deliveryAttemptCount" = r\."deliveryAttemptCount" \+ 1/);
    expect(sql).toMatch(/RETURNING/);
  });

  it('17. the batch size is bounded whatever it is asked for', async () => {
    const { service, claimStatements, raw } = build();
    await service.claimDueReminders(NOW, 10_000);
    void claimStatements;
    const values = raw.$queryRaw.mock.calls[0].slice(1);
    expect(values).toContain(500);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('claim recovery', () => {
  const stale = (over: any = {}) => ({
    id: 'r1', userId: USER, workSessionId: SESSION, breakLogId: BREAK,
    type: 'BREAK_RESUME' as const, dueAt: NOW, status: 'DELIVERING',
    deliveryClaimId: 'dead-worker', deliveryClaimedAt: new Date(+NOW - 5 * 60_000), ...over,
  });

  it('18. a lapsed claim is handed back so the alarm is retried', async () => {
    const { service, store } = build({ seeds: [stale()] });
    expect(await service.reclaimStaleDeliveries(NOW)).toBe(1);
    expect(store.byId('r1').status).toBe('SCHEDULED');
    expect(store.byId('r1').deliveryClaimId).toBeNull();
  });

  it('19. a LIVE claim is left alone', async () => {
    const { service, store } = build({
      seeds: [stale({ deliveryClaimedAt: new Date(+NOW - 30_000) })],
    });
    expect(await service.reclaimStaleDeliveries(NOW)).toBe(0);
    expect(store.byId('r1').status).toBe('DELIVERING');
  });

  it('20. recovery reverts to SCHEDULED, never to SNOOZED', async () => {
    // SNOOZED records something an EMPLOYEE did. A crashed worker is not that,
    // and writing it would put a fabricated act in the record.
    const { service, store } = build({ seeds: [stale({ snoozeCount: 3 })] });
    await service.reclaimStaleDeliveries(NOW);
    expect(store.byId('r1').status).toBe('SCHEDULED');
    expect(store.byId('r1').snoozeCount).toBe(3);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('completing a delivery', () => {
  const claimed = (over: any = {}) => ({
    id: 'r1', userId: USER, workSessionId: SESSION, breakLogId: BREAK,
    type: 'BREAK_RESUME' as const, dueAt: NOW, status: 'DELIVERING',
    deliveryClaimId: 'mine', deliveryClaimedAt: NOW, ...over,
  });

  it('21. a successful hand-off records SENT and clears the claim', async () => {
    const { service, store } = build({ seeds: [claimed()] });
    expect(
      await service.completeDelivery({
        reminderId: 'r1', claimId: 'mine', handedOff: true, hadFirstSend: false, now: NOW,
      }),
    ).toBe(true);
    const r = store.byId('r1');
    expect(r.status).toBe('SENT');
    expect(+r.firstSentAt).toBe(+NOW);
    expect(r.deliveryClaimId).toBeNull();
  });

  it('22. A ZOMBIE WORKER CANNOT FINISH SOMEBODY ELSE\'S DELIVERY', async () => {
    // The whole point of the claim token. A worker that woke after its lease
    // expired must write nothing -- not SENT, and above all not a cleared claim
    // that is currently live for another worker.
    const { service, store } = build({ seeds: [claimed({ deliveryClaimId: 'someone-else' })] });
    expect(
      await service.completeDelivery({
        reminderId: 'r1', claimId: 'mine', handedOff: true, hadFirstSend: false, now: NOW,
      }),
    ).toBe(false);
    expect(store.byId('r1').status).toBe('DELIVERING');
    expect(store.byId('r1').deliveryClaimId).toBe('someone-else');
  });

  it('23. a reminder the employee resolved mid-flight is not marked SENT', async () => {
    const { service, store } = build({
      seeds: [claimed({ status: 'ACKNOWLEDGED', action: 'RESUME_WORK' })],
    });
    expect(
      await service.completeDelivery({
        reminderId: 'r1', claimId: 'mine', handedOff: true, hadFirstSend: false, now: NOW,
      }),
    ).toBe(false);
    expect(store.byId('r1').status).toBe('ACKNOWLEDGED');
  });

  it('24. firstSentAt is written ONCE; retries only move lastSentAt', async () => {
    // The honest record of when somebody was first nudged, undisturbed by
    // however many times the transport had to try.
    const first = new Date(+NOW - 60_000);
    const { service, store } = build({
      seeds: [claimed({ firstSentAt: first, lastSentAt: first })],
    });
    await service.completeDelivery({
      reminderId: 'r1', claimId: 'mine', handedOff: true, hadFirstSend: true, now: NOW,
    });
    expect(+store.byId('r1').firstSentAt).toBe(+first);
    expect(+store.byId('r1').lastSentAt).toBe(+NOW);
  });

  it('25. a failed hand-off goes back into the queue, not to SENT', async () => {
    const { service, store } = build({ seeds: [claimed()] });
    await service.completeDelivery({
      reminderId: 'r1', claimId: 'mine', handedOff: false, hadFirstSend: false, now: NOW,
    });
    expect(store.byId('r1').status).toBe('SCHEDULED');
    expect(store.byId('r1').firstSentAt).toBeNull();
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('truth at delivery time', () => {
  const reminder: any = {
    id: 'r1', userId: USER, workSessionId: SESSION, breakLogId: BREAK,
    type: 'BREAK_RESUME', dueAt: NOW, status: 'DELIVERING', snoozeCount: 0,
    maxSnoozes: 6, deliveryAttemptCount: 1, soundKey: 'bell', firstSentAt: null,
  };

  it('26. a still-running break is deliverable, with its elapsed time', async () => {
    const { service } = build();
    const truth: any = await service.validateReminderTruth(reminder, NOW);
    expect(truth.ok).toBe(true);
    expect(truth.breakMinutes).toBe(15);
  });

  it('27. A BREAK THAT ENDED IN THE GAP IS NOT DELIVERED', async () => {
    // The gap between claiming and delivering is exactly where somebody resumes
    // work from another tab. Checking at claim time would miss it.
    const { service } = build({ breakLog: { id: BREAK, startAt: NOW, endAt: NOW } });
    const truth: any = await service.validateReminderTruth(reminder, NOW);
    expect(truth.ok).toBe(false);
    expect(truth.failure).toBe('BREAK_ALREADY_ENDED');
  });

  it('28. a closed workday is not delivered into', async () => {
    const { service } = build({ session: { id: SESSION, status: 'LOGGED_OUT', logoutAt: NOW } });
    const truth: any = await service.validateReminderTruth(reminder, NOW);
    expect(truth.failure).toBe('SESSION_CLOSED');
  });

  it('29. an auto-closed workday counts as closed', async () => {
    const { service } = build({ session: { id: SESSION, status: 'AUTO_CLOSED', logoutAt: null } });
    const truth: any = await service.validateReminderTruth(reminder, NOW);
    expect(truth.failure).toBe('SESSION_CLOSED');
  });

  it('30. an open break row on a WORKING session stays quiet', async () => {
    // The two disagree. Waking somebody who is already back at work is the
    // annoyance that gets a feature switched off, so trust the stricter.
    const { service } = build({ session: { id: SESSION, status: 'WORKING', logoutAt: null } });
    const truth: any = await service.validateReminderTruth(reminder, NOW);
    expect(truth.failure).toBe('NO_LONGER_ON_BREAK');
  });

  it('31. a reminder from hours ago is too late to be worth delivering', async () => {
    const { service } = build();
    const truth: any = await service.validateReminderTruth(
      { ...reminder, dueAt: new Date(+NOW - 6 * 60 * 60_000) },
      NOW,
    );
    expect(truth.failure).toBe('TOO_LATE');
  });

  it('32. an end-of-day reminder needs only an open session', async () => {
    const { service } = build({ session: { id: SESSION, status: 'WORKING', logoutAt: null } });
    const truth: any = await service.validateReminderTruth(
      { ...reminder, type: 'WORKDAY_END', breakLogId: null },
      NOW,
    );
    expect(truth.ok).toBe(true);
    expect(truth.scheduledEndLabel).toBe('18:30');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('a scheduler pass', () => {
  const due = (over: any = {}) => ({
    id: 'r1', userId: USER, workSessionId: SESSION, breakLogId: BREAK,
    type: 'BREAK_RESUME' as const, dueAt: new Date(+NOW - 60_000), ...over,
  });

  it('33. the master switch silences reminders that ALREADY EXIST', async () => {
    // Switching it off mid-break must stop that break's alarm. Otherwise the
    // person who switched it off is left believing the control does not work.
    const { service, store, channel } = build({
      seeds: [due()], settings: { enabled: false },
    });
    const result = await service.runDueReminders(NOW);
    expect(result).toEqual({ reclaimed: 0, claimed: 0, delivered: 0, resolved: 0, failed: 0 });
    expect(channel.deliver).not.toHaveBeenCalled();
    expect(store.byId('r1').status).toBe('SCHEDULED');
  });

  it('34. a due reminder is claimed, checked, delivered and recorded', async () => {
    const { service, store, channel } = build({ seeds: [due()] });
    const result = await service.runDueReminders(NOW);
    expect(result.claimed).toBe(1);
    expect(result.delivered).toBe(1);
    expect(channel.deliver).toHaveBeenCalledTimes(1);
    // RE-ARMED, not finished. Ring 1 of 3 was delivered, so the row goes back
    // into the queue for the next automatic repeat; it rests at SENT only once
    // the cycle is spent.
    expect(store.byId('r1').status).toBe('SCHEDULED');
    expect(store.byId('r1').ringAttempt).toBe(1);
  });

  it('35. the payload carries the presentation key and the snapshotted sound', async () => {
    const { service, channel } = build({ seeds: [due({ snoozeCount: 2, soundKey: 'marimba' })] });
    await service.runDueReminders(NOW);
    const sent = channel.deliver.mock.calls[0][0] as any;
    expect(sent.userId).toBe(USER);
    expect(sent.presentation.presentationKey).toBe('r1:2:1');
    expect(sent.presentation.soundKey).toBe('marimba');
  });

  it('36. a reminder the world overtook is CANCELLED, not delivered', async () => {
    const { service, store, channel } = build({
      seeds: [due()], breakLog: { id: BREAK, startAt: NOW, endAt: NOW },
    });
    const result = await service.runDueReminders(NOW);
    expect(result.resolved).toBe(1);
    expect(result.delivered).toBe(0);
    expect(channel.deliver).not.toHaveBeenCalled();
    expect(store.byId('r1').status).toBe('CANCELLED');
  });

  it('37. a reminder nobody could have acted on any more EXPIRES', async () => {
    // A miss, and audited as one. "The break ended first" and "we were four
    // hours late" are different facts, and only the second is worth finding.
    const { service, store, eventLogger } = build({
      seeds: [due({ dueAt: new Date(+NOW - 6 * 60 * 60_000) })],
    });
    await service.runDueReminders(NOW);
    expect(store.byId('r1').status).toBe('EXPIRED');
    expect(auditActions(eventLogger)).toContain('WORKDAY_REMINDER_EXPIRED');
    expect(auditActions(eventLogger)).not.toContain('WORKDAY_REMINDER_CANCELLED');
  });

  it('38. a channel that cannot reach the user is not counted as a delivery', async () => {
    const { service, store, channel } = build({ seeds: [due()], canReach: false });
    const result = await service.runDueReminders(NOW);
    expect(channel.deliver).not.toHaveBeenCalled();
    expect(result.delivered).toBe(0);
    // Back in the queue: the next pass tries again when a tab reopens.
    expect(store.byId('r1').status).toBe('SCHEDULED');
  });

  it('39. a transport that refuses leaves the reminder retryable', async () => {
    const { service, store } = build({ seeds: [due()], handOff: false });
    const result = await service.runDueReminders(NOW);
    expect(result.failed).toBe(1);
    expect(store.byId('r1').status).toBe('SCHEDULED');
  });

  it('40. only the FIRST hand-off is audited, not every retry', async () => {
    // Otherwise the fact worth finding later -- that this employee was nudged
    // at all -- is buried under delivery mechanics.
    const first = build({ seeds: [due()] });
    await first.service.runDueReminders(NOW);
    expect(auditActions(first.eventLogger)).toContain('WORKDAY_REMINDER_DELIVERED');

    const retry = build({ seeds: [due({ firstSentAt: new Date(+NOW - 60_000) })] });
    await retry.service.runDueReminders(NOW);
    expect(auditActions(retry.eventLogger)).not.toContain('WORKDAY_REMINDER_DELIVERED');
  });

  it('41. reclaim runs BEFORE claim, so a recovered row goes out this tick', async () => {
    const { service, store } = build({
      seeds: [due({ status: 'DELIVERING', deliveryClaimId: 'dead', deliveryClaimedAt: new Date(+NOW - 5 * 60_000) })],
    });
    const result = await service.runDueReminders(NOW);
    expect(result.reclaimed).toBe(1);
    expect(result.delivered).toBe(1);
    // RE-ARMED, not finished. Ring 1 of 3 was delivered, so the row goes back
    // into the queue for the next automatic repeat; it rests at SENT only once
    // the cycle is spent.
    expect(store.byId('r1').status).toBe('SCHEDULED');
    expect(store.byId('r1').ringAttempt).toBe(1);
  });

  it('42. one bad row does not stop the batch', async () => {
    const { service, channel, prisma } = build({
      seeds: [due(), due({ id: 'r2', breakLogId: 'brk-2' })],
    });
    channel.deliver.mockImplementationOnce(async () => { throw new Error('socket exploded'); });
    const result = await service.runDueReminders(NOW);
    void prisma;
    expect(result.claimed).toBe(2);
    expect(result.delivered).toBe(1);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('what the employee does about it', () => {
  const sent = (over: any = {}) => ({
    id: 'r1', userId: USER, workSessionId: SESSION, breakLogId: BREAK,
    type: 'BREAK_RESUME' as const, dueAt: NOW, status: 'SENT', ...over,
  });

  it('43. snoozing moves the reminder and counts the snooze', async () => {
    const { service, store } = build({ seeds: [sent()], settings: { allowedSnoozeMinutes: [7] } });
    await service.snooze(USER, 'r1', 7);
    const r = store.byId('r1');
    expect(r.status).toBe('SNOOZED');
    expect(r.snoozeCount).toBe(1);
    expect(+r.dueAt).toBe(+NOW + 7 * 60_000);
  });

  it('44. SNOOZING GRANTS NO BREAK TIME AND TOUCHES NO ATTENDANCE', async () => {
    // The rule the whole subsystem is built around. A reminder is a nudge.
    const { service, prisma } = build({ seeds: [sent()] });
    await service.snooze(USER, 'r1', 5);
    expect(prisma.breakLog.findUnique).not.toHaveBeenCalled();
    expect(prisma.workSession.findUnique).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('45. the limit is refused with a message naming the number', async () => {
    const { service } = build({ seeds: [sent({ snoozeCount: 6, maxSnoozes: 6 })] });
    await expect(service.snooze(USER, 'r1', 5)).rejects.toThrow(/all 6 snoozes/);
  });

  it('46. TWO DEVICES TAPPING SNOOZE AT ONCE ADD ONE SNOOZE, NOT TWO', async () => {
    // The conditional update on snoozeCount. Without it a flaky connection
    // buys ten minutes nobody asked for and burns two of six.
    const { service, store } = build({ seeds: [sent()] });
    const stale = { ...store.byId('r1') };
    await service.snooze(USER, 'r1', 5);
    // The second device is still holding the pre-snooze row it read.
    store.table.findFirst.mockImplementationOnce(async () => stale);
    const second = await service.snooze(USER, 'r1', 5);
    expect(store.byId('r1').snoozeCount).toBe(1);
    expect(second.message).toMatch(/already snoozed/i);
  });

  it('47. stopping the alarm leaves the employee ON BREAK', async () => {
    // A different fact from resuming, and the reason the action enum exists.
    const { service, store } = build({ seeds: [sent()] });
    const result = await service.stopAlarm(USER, 'r1');
    expect(store.byId('r1').status).toBe('ACKNOWLEDGED');
    expect(store.byId('r1').action).toBe('STOP_ALARM');
    expect(result.message).toMatch(/still on break/i);
  });

  it('48. resuming ENDS THE BREAK FIRST, then records the reminder', async () => {
    // Ordering is the point: endBreak is the authoritative act, and it is
    // performed by its real owner before anything here is written.
    //
    // The closure CANCELS, because the real one does: WorkdayService.endBreak
    // fires cancelForBreakEnd in its post-commit hook. An inert closure here
    // passed while the action was silently never recorded -- the double being
    // more agreeable than the thing it stood in for, again.
    const order: string[] = [];
    const { service, store } = build({ seeds: [sent()] });
    await service.resumeFromReminder(USER, 'r1', async () => {
      order.push('endBreak');
      await service.cancelForBreakEnd(BREAK);
    });
    order.push('recorded');
    expect(order).toEqual(['endBreak', 'recorded']);
    expect(store.byId('r1').status).toBe('ACKNOWLEDGED');
    expect(store.byId('r1').action).toBe('RESUME_WORK');
  });

  it('48b. WHAT THE EMPLOYEE DID OUTRANKS "the world moved on"', async () => {
    // CANCELLED says only that something overtook the reminder. RESUME_WORK
    // says a person pressed a button. Leaving the weaker record would lose the
    // one fact this subsystem exists to capture.
    const { service, store, eventLogger } = build({ seeds: [sent()] });
    await service.resumeFromReminder(USER, 'r1', async () => {
      await service.cancelForBreakEnd(BREAK);
      expect(store.byId('r1').status).toBe('CANCELLED');
    });
    expect(store.byId('r1').status).toBe('ACKNOWLEDGED');
    expect(auditActions(eventLogger)).toContain('WORKDAY_REMINDER_ACTIONED');
  });

  it('48d. A DECISION MADE ON ANOTHER DEVICE MID-RESUME SURVIVES', async () => {
    // The concurrent case the isTerminal guard cannot see: the reminder is
    // still live when resumeFromReminder reads it, and becomes ACKNOWLEDGED
    // while endBreak is committing. First decision wins.
    //
    // The break really did end -- that is recorded by the workday's own
    // BREAK_ENDED audit event, which is where it belongs. What this row keeps
    // is which button the employee pressed first, and overwriting it would be
    // the later device inventing a decision nobody made in that order.
    const { service, store } = build({ seeds: [sent()] });
    await service.resumeFromReminder(USER, 'r1', async () => {
      await service.stopAlarm(USER, 'r1');
    });
    expect(store.byId('r1').status).toBe('ACKNOWLEDGED');
    expect(store.byId('r1').action).toBe('STOP_ALARM');
  });

  it('48c. but an EARLIER employee decision is never overwritten', async () => {
    // ACKNOWLEDGED is somebody's decision. Only CANCELLED is upgraded.
    const { service, store } = build({ seeds: [sent({ status: 'SENT' })] });
    await service.stopAlarm(USER, 'r1');
    const result = await service.resumeFromReminder(USER, 'r1', async () => {});
    expect(result.message).toMatch(/already finished with/i);
    expect(store.byId('r1').action).toBe('STOP_ALARM');
  });

  it('49. IF ENDING THE BREAK FAILS, NOTHING IS RECORDED', async () => {
    // Correct, because the employee is in fact still on break. Marking the
    // reminder resolved would silence the alarm for a break still running.
    const { service, store } = build({ seeds: [sent()] });
    await expect(
      service.resumeFromReminder(USER, 'r1', async () => { throw new Error('no active break'); }),
    ).rejects.toThrow('no active break');
    // UNTOUCHED. This row was seeded SENT and no delivery ran, so nothing
    // should have advanced it -- not the status, not the cycle, not the action.
    expect(store.byId('r1').status).toBe('SENT');
    expect(store.byId('r1').ringAttempt).toBe(0);
    expect(store.byId('r1').action).toBeNull();
  });

  it('50. ending the workday from the reminder follows the same order', async () => {
    // Same shape, same trap: finalizeWorkSession cancels every reminder for the
    // session on its way out, so the closure does too.
    const seen: string[] = [];
    const { service, store } = build({
      seeds: [sent({ type: 'WORKDAY_END', breakLogId: null })],
    });
    await service.endWorkdayFromReminder(USER, 'r1', async () => {
      seen.push('endWork');
      await service.cancelForWorkdayEnd(SESSION);
    });
    expect(seen).toEqual(['endWork']);
    expect(store.byId('r1').status).toBe('ACKNOWLEDGED');
    expect(store.byId('r1').action).toBe('END_WORKDAY');
  });

  it('51. actions are refused on the wrong KIND of reminder', async () => {
    const { service } = build({ seeds: [sent()] });
    await expect(service.dismissWorkdayEnd(USER, 'r1')).rejects.toThrow(/cannot be dismissed/i);
    await expect(
      service.endWorkdayFromReminder(USER, 'r1', async () => {}),
    ).rejects.toThrow(/not about ending the workday/i);
  });

  it('52. SOMEBODY ELSE\'S REMINDER IS NOT FOUND, not forbidden', async () => {
    // A 403 would confirm the reminder exists. Ownership is in the WHERE.
    const { service } = build({ seeds: [sent()] });
    await expect(service.snooze('someone-else', 'r1', 5)).rejects.toThrow(/not found/i);
    await expect(service.stopAlarm('someone-else', 'r1')).rejects.toThrow(/not found/i);
  });

  it('53. a second tap does not overwrite what the employee actually did', async () => {
    const { service, store, eventLogger } = build({ seeds: [sent()] });
    await service.stopAlarm(USER, 'r1');
    await service.stopAlarm(USER, 'r1');
    expect(store.byId('r1').action).toBe('STOP_ALARM');
    // Audited ONCE. A retry on a flaky connection is not a second decision.
    expect(
      auditActions(eventLogger).filter((a) => a === 'WORKDAY_REMINDER_ACTIONED'),
    ).toHaveLength(1);
  });

  it('54. resuming twice records RESUME_WORK once and stays idempotent', async () => {
    const { service, store, eventLogger } = build({ seeds: [sent()] });
    await service.resumeFromReminder(USER, 'r1', async () => {});
    const calls = eventLogger.log.mock.calls.length;
    const again = await service.resumeFromReminder(USER, 'r1', async () => {});
    expect(again.message).toMatch(/already finished with/i);
    expect(eventLogger.log.mock.calls.length).toBe(calls);
    expect(store.byId('r1').action).toBe('RESUME_WORK');
  });

  it('55. snoozing a finished reminder is a no-op, not an error', async () => {
    const { service, store } = build({ seeds: [sent({ status: 'CANCELLED' })] });
    const result = await service.snooze(USER, 'r1', 5);
    expect(result.message).toMatch(/already finished with/i);
    expect(store.byId('r1').status).toBe('CANCELLED');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('what I currently owe a response to', () => {
  it('56. returns SENT reminders, so a reconnecting client catches up', async () => {
    // At-least-once over a socket that was disconnected delivered nothing.
    const { service } = build({
      seeds: [{ id: 'r1', userId: USER, workSessionId: SESSION, breakLogId: BREAK, type: 'BREAK_RESUME' as const, dueAt: NOW, status: 'SENT' }],
    });
    const active = await service.activeForUser(USER);
    expect(active).toHaveLength(1);
    expect(active[0].presentationKey).toBe('r1:0:1');
  });

  it('57. does NOT return one that is merely scheduled', async () => {
    // Presenting an alarm before it is due would be the client inventing one.
    const { service } = build({
      seeds: [{ id: 'r1', userId: USER, workSessionId: SESSION, breakLogId: BREAK, type: 'BREAK_RESUME' as const, dueAt: NOW, status: 'SCHEDULED' }],
    });
    expect(await service.activeForUser(USER)).toHaveLength(0);
  });

  it('58. drops one the world has overtaken since it was sent', async () => {
    const { service } = build({
      seeds: [{ id: 'r1', userId: USER, workSessionId: SESSION, breakLogId: BREAK, type: 'BREAK_RESUME' as const, dueAt: NOW, status: 'SENT' }],
      breakLog: { id: BREAK, startAt: NOW, endAt: NOW },
    });
    expect(await service.activeForUser(USER)).toHaveLength(0);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the scheduler class', () => {
  it('59. contains no business logic — it calls one method', async () => {
    const reminders = { runDueReminders: jest.fn(async () => ({ reclaimed: 0, claimed: 0, delivered: 0, resolved: 0, failed: 0 })) };
    const scheduler = new WorkdayReminderSchedulerService(reminders as any);
    await scheduler.tick();
    expect(reminders.runDueReminders).toHaveBeenCalledTimes(1);
  });

  it('60. a slow pass does not stack another on top of it', async () => {
    let release: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const reminders = {
      runDueReminders: jest.fn(async () => {
        await gate;
        return { reclaimed: 0, claimed: 0, delivered: 0, resolved: 0, failed: 0 };
      }),
    };
    const scheduler = new WorkdayReminderSchedulerService(reminders as any);
    const first = scheduler.tick();
    await scheduler.tick();
    expect(reminders.runDueReminders).toHaveBeenCalledTimes(1);
    release!();
    await first;
  });

  it('61. a throwing pass does not kill the cron', async () => {
    const reminders = { runDueReminders: jest.fn(async () => { throw new Error('db down'); }) };
    const scheduler = new WorkdayReminderSchedulerService(reminders as any);
    await expect(scheduler.tick()).resolves.toBeUndefined();
    // And the guard is released, so the next minute still runs.
    await scheduler.tick();
    expect(reminders.runDueReminders).toHaveBeenCalledTimes(2);
  });
});
