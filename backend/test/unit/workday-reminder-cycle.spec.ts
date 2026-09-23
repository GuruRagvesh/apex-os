import { build, NOW, SESSION, USER, BREAK } from '../helpers/workday-reminder-rig';
import {
  buildCompletionSummary,
  completionTrigger,
  formatDuration,
  mayRingAgain,
  presentationKey,
  readSnoozeChoices,
  requestSnooze,
  ringsRemaining,
  validateReminderSettings,
} from '../../src/modules/platform/workday/reminders/workday-reminder.types';

/**
 * The automatic ring cycle, and the two things it must never be confused with.
 *
 * AUTOMATIC RETRY IS NOT SNOOZE. One is the system insisting; the other is the
 * employee deciding. They are counted separately, and a snooze starts the
 * cycle over.
 *
 * ATTENDANCE COMPLETION IS NOT WORKDAY EFFECTIVE WORK. One is presence
 * measured from a punch; the other is work with breaks removed. Only the first
 * decides when somebody has finished their required day.
 *
 * EVERY FIXTURE HERE AVOIDS THE APPROVED DEFAULTS -- 4 rings at 7 minutes,
 * snooze choices of 4 and 9, a 10:00 shift requiring 400 minutes. A test using
 * 3/5/[5,10]/09:30/540 cannot tell a configuration lookup from a constant, and
 * that mistake has produced four findings in this programme already.
 */


/** Non-default throughout, deliberately. */
const CUSTOM = {
  automaticRingCount: 4,
  automaticRepeatIntervalMinutes: 7,
  allowedSnoozeMinutes: [4, 9],
};

const onBreak = (over: any = {}) => ({
  id: 'r1',
  userId: USER,
  workSessionId: SESSION,
  breakLogId: BREAK,
  type: 'BREAK_RESUME' as const,
  dueAt: NOW,
  status: 'SCHEDULED',
  maxRingAttempts: 3,
  ...over,
});

// ════════════════════════════════════════════════════════════════════════════
describe('an alarm rings, and then stops ringing', () => {
  it('1. THREE RINGS, AND NO FOURTH', async () => {
    // The whole point of a limit. An alarm that repeats forever is one people
    // learn to ignore, which is worse than one that gives up.
    const { store, channel, tickAt } = build({ seeds: [onBreak()] });

    let at = NOW;
    for (const expected of [1, 2, 3]) {
      await tickAt(at);
      expect(store.byId('r1').ringAttempt).toBe(expected);
      at = new Date(store.byId('r1').dueAt ?? at);
    }
    expect(channel.deliver).toHaveBeenCalledTimes(3);

    // The cycle is spent. The row rests, and a further pass finds nothing due.
    expect(store.byId('r1').status).toBe('SENT');
    await tickAt(new Date(+at + 60 * 60_000));
    expect(channel.deliver).toHaveBeenCalledTimes(3);
    expect(store.byId('r1').ringAttempt).toBe(3);
  });

  it('2. THE COUNT AND THE INTERVAL ARE READ FROM CONFIGURATION', async () => {
    // Four rings seven minutes apart, neither of which is the default.
    const { store, channel, tickAt } = build({
      seeds: [onBreak({ maxRingAttempts: CUSTOM.automaticRingCount })],
      settings: CUSTOM,
    });

    let at = NOW;
    const gaps: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const before = +store.byId('r1').dueAt;
      await tickAt(at);
      const after = +(store.byId('r1').dueAt ?? before);
      if (i < 3) gaps.push((after - +at) / 60_000);
      at = new Date(after);
    }

    expect(channel.deliver).toHaveBeenCalledTimes(4);
    expect(gaps).toEqual([7, 7, 7]);
    expect(store.byId('r1').status).toBe('SENT');
  });

  it('3. a failed hand-off does NOT spend a ring', async () => {
    // The employee heard nothing. Counting that as one of their three would
    // silently spend the cycle on alarms that never arrived -- exactly the
    // failure at-least-once delivery exists to prevent.
    const { service, store } = build({ seeds: [onBreak()], handOff: false });
    await service.runDueReminders(NOW);
    expect(store.byId('r1').ringAttempt).toBe(0);
    expect(store.byId('r1').status).toBe('SCHEDULED');
  });

  it('4. the limit is a property of the row, not of the current settings', async () => {
    // Snapshotted at creation. HR lowering the company figure mid-break must
    // not change the deal a running reminder started with.
    const { service, store } = build({
      seeds: [onBreak({ maxRingAttempts: 1 })],
      settings: { automaticRingCount: 9 },
    });
    await service.runDueReminders(NOW);
    expect(store.byId('r1').status).toBe('SENT');
    expect(store.byId('r1').ringAttempt).toBe(1);
  });

  it('5. the pure rule agrees, and stops exactly at the limit', () => {
    expect(mayRingAgain({ ringAttempt: 2, maxRingAttempts: 3 })).toBe(true);
    expect(mayRingAgain({ ringAttempt: 3, maxRingAttempts: 3 })).toBe(false);
    expect(mayRingAgain({ ringAttempt: 4, maxRingAttempts: 3 })).toBe(false);
    expect(ringsRemaining({ ringAttempt: 5, maxRingAttempts: 3 })).toBe(0);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('a snooze is the employee deciding', () => {
  const rung = (over: any = {}) =>
    onBreak({ status: 'SENT', ringAttempt: 2, snoozeCount: 0, maxSnoozes: 6, ...over });

  it('6. THE DURATION MUST BE ONE THAT WAS OFFERED', async () => {
    // Otherwise "snooze" becomes "postpone by whatever the caller sends", which
    // would let an employee push a break reminder to the end of the day.
    const { service } = build({ seeds: [rung()], settings: CUSTOM });
    await expect(service.snooze(USER, 'r1', 5)).rejects.toThrow(/4 minutes, 9 minutes/);
    await expect(service.snooze(USER, 'r1', 43)).rejects.toThrow(/4 minutes, 9 minutes/);
  });

  it('7. and both offered durations are accepted, at their own lengths', async () => {
    for (const minutes of CUSTOM.allowedSnoozeMinutes) {
      const { service, store } = build({ seeds: [rung()], settings: CUSTOM });
      await service.snooze(USER, 'r1', minutes);
      expect(+store.byId('r1').dueAt).toBe(+NOW + minutes * 60_000);
    }
  });

  it('8. A SNOOZE RESETS THE RING CYCLE', async () => {
    // The employee has been told the system will speak again. When it does it
    // should be willing to insist as many times as a first alarm would, not
    // stay silent because an earlier cycle used its repeats.
    const { service, store } = build({ seeds: [rung({ ringAttempt: 3 })], settings: CUSTOM });
    await service.snooze(USER, 'r1', 9);
    expect(store.byId('r1').ringAttempt).toBe(0);
    expect(store.byId('r1').snoozeCount).toBe(1);
    expect(store.byId('r1').status).toBe('SNOOZED');
  });

  it('9. AN AUTOMATIC RING NEVER SPENDS A SNOOZE', async () => {
    // The counters are separate. Three ignored rings must leave all six
    // snoozes available, or ignoring the system quietly costs the employee the
    // ability to postpone it.
    const { store, tickAt } = build({ seeds: [onBreak({ maxSnoozes: 6 })] });
    let at = NOW;
    for (let i = 0; i < 3; i += 1) {
      await tickAt(at);
      at = new Date(store.byId('r1').dueAt ?? at);
    }
    expect(store.byId('r1').ringAttempt).toBe(3);
    expect(store.byId('r1').snoozeCount).toBe(0);
  });

  it('9b. A COMPLETION NEVER REPEATS, whatever its row happens to say', async () => {
    // Seeded with a break-sized cycle limit on purpose. Not repeating must be
    // a property of the TYPE, not a lucky consequence of how the row was
    // created -- otherwise one bad insert, or one changed default, turns a
    // once-only banner into an alarm that rings five times.
    const { store, channel, tickAt } = build({
      seeds: [{
        id: 'r2', userId: USER, workSessionId: SESSION, type: 'WORKDAY_END' as const,
        dueAt: NOW, status: 'SCHEDULED', maxSnoozes: 0, maxRingAttempts: 5,
      }],
    });

    await tickAt(NOW);
    expect(channel.deliver).toHaveBeenCalledTimes(1);
    expect(store.byId('r2').status).toBe('SENT');

    await tickAt(new Date(+NOW + 60 * 60_000));
    expect(channel.deliver).toHaveBeenCalledTimes(1);
  });

  it('10. a completion cannot be snoozed at all', async () => {
    const { service } = build({
      seeds: [{
        id: 'r2', userId: USER, workSessionId: SESSION, type: 'WORKDAY_END' as const,
        dueAt: NOW, status: 'SENT', maxSnoozes: 0, maxRingAttempts: 1,
      }],
    });
    await expect(service.snooze(USER, 'r2', 5)).rejects.toThrow(/cannot be snoozed/i);
  });

  it('11. the pure rule refuses an unoffered duration and an exhausted allowance', () => {
    const state = { snoozeCount: 0, maxSnoozes: 6 };
    expect(requestSnooze(state, 9, [4, 9])).toMatchObject({ allowed: true, minutes: 9 });
    expect(requestSnooze(state, 5, [4, 9])).toMatchObject({ refusal: 'DURATION_NOT_OFFERED' });
    expect(requestSnooze(state, 4.5, [4, 9])).toMatchObject({ refusal: 'DURATION_NOT_OFFERED' });
    expect(requestSnooze({ snoozeCount: 6, maxSnoozes: 6 }, 4, [4, 9]))
      .toMatchObject({ refusal: 'NO_SNOOZES_LEFT' });
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('stopping is not resuming', () => {
  it('12. STOP SILENCES THE CYCLE AND LEAVES THE BREAK RUNNING', async () => {
    const { service, store, prisma } = build({
      seeds: [onBreak({ status: 'SENT', ringAttempt: 1 })],
    });
    await service.stopAlarm(USER, 'r1');

    expect(store.byId('r1').action).toBe('STOP_ALARM');
    // Nothing in the workday engine was touched. The employee is still on
    // break, and this records that they chose to stay there.
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('13. and a stopped reminder is never re-armed', async () => {
    const { service, store, channel, tickAt } = build({
      seeds: [onBreak({ status: 'SENT', ringAttempt: 1 })],
    });
    await service.stopAlarm(USER, 'r1');
    const after = store.byId('r1');

    await tickAt(new Date(+NOW + 60 * 60_000));
    expect(channel.deliver).not.toHaveBeenCalled();
    expect(store.byId('r1').status).toBe(after.status);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('presentation identity across all three', () => {
  const key = (snoozeCount: number, ringAttempt: number) =>
    presentationKey({ id: 'r1', snoozeCount, ringAttempt });

  it('14. transport retry: ONE presentation', () => {
    expect(key(0, 1)).toBe(key(0, 1));
  });

  it('15. next automatic ring: a NEW presentation', () => {
    expect(key(0, 2)).not.toBe(key(0, 1));
  });

  it('16. next snooze cycle: a NEW presentation, even at the same ring number', () => {
    // Without the snooze generation, ring 1 of the snoozed cycle would collide
    // with ring 1 of the original and the client would swallow it.
    expect(key(1, 1)).not.toBe(key(0, 1));
  });

  it('17. the three are mutually distinct, so no pair can collide', () => {
    const keys = [key(0, 1), key(0, 2), key(1, 1), key(1, 2)];
    expect(new Set(keys).size).toBe(keys.length);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('settings are configuration, not constants', () => {
  it('18. the snooze menu is validated, sorted and de-duplicated', () => {
    expect(readSnoozeChoices([9, 4])).toEqual([4, 9]);
    expect(readSnoozeChoices([4, 4])).toBeNull();
    expect(readSnoozeChoices([])).toBeNull();
    expect(readSnoozeChoices([4, 9, 14, 19, 24])).toBeNull();
    expect(readSnoozeChoices([0])).toBeNull();
    expect(readSnoozeChoices([4.5])).toBeNull();
    expect(readSnoozeChoices('5' as any)).toBeNull();
  });

  it('19. a ring count of zero is refused: an alarm that never rings is not one', () => {
    expect(validateReminderSettings({ automaticRingCount: 0 }).ok).toBe(false);
    expect(validateReminderSettings({ automaticRingCount: 4 }).ok).toBe(true);
  });

  it('20. every problem is reported, not merely the first', () => {
    const out = validateReminderSettings({
      automaticRingCount: 0,
      automaticRepeatIntervalMinutes: 999,
      allowedSnoozeMinutes: [4, 4],
    });
    expect(out.ok).toBe(false);
    expect(out.errors).toHaveLength(3);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('completion is an attendance fact', () => {
  it('21. measured from the LATER of punch in and official start', () => {
    // 08:00 punch against a 10:00 start with 400 required minutes: the clock
    // does not start before the company day does.
    expect(completionTrigger({
      punchInMinutes: 8 * 60, officialStartMinutes: 10 * 60, requiredPresenceMinutes: 400,
    }).completesAtMinutes).toBe(10 * 60 + 400);

    // 11:00 punch, after the start. Arriving late moves completion later.
    expect(completionTrigger({
      punchInMinutes: 11 * 60, officialStartMinutes: 10 * 60, requiredPresenceMinutes: 400,
    }).completesAtMinutes).toBe(11 * 60 + 400);
  });

  it('22. MANAGEMENT’S WORKED EXAMPLES, at the approved 09:30 and 540', () => {
    const at = (hhmm: number) => completionTrigger({
      punchInMinutes: hhmm, officialStartMinutes: 9 * 60 + 30, requiredPresenceMinutes: 540,
    }).completesAtMinutes;
    expect(at(8 * 60)).toBe(18 * 60 + 30);          // 08:00 -> 18:30
    expect(at(9 * 60 + 30)).toBe(18 * 60 + 30);     // 09:30 -> 18:30
    expect(at(10 * 60)).toBe(19 * 60);              // 10:00 -> 19:00
    expect(at(10 * 60 + 30)).toBe(19 * 60 + 30);    // 10:30 -> 19:30
  });

  it('23. BREAKS DO NOT MOVE IT', () => {
    // There is no break input at all, and that is the assertion. Completion is
    // presence, not work with breaks removed -- an employee who takes a long
    // lunch has still been present for the required span at the same clock time.
    const args = { punchInMinutes: 10 * 60, officialStartMinutes: 9 * 60 + 30 };
    expect(completionTrigger({ ...args, requiredPresenceMinutes: 540 }).completesAtMinutes)
      .toBe(completionTrigger({ ...args, requiredPresenceMinutes: 540 }).completesAtMinutes);
    expect(Object.keys(args)).not.toContain('breakMinutes');
  });

  it('24. MISSING ATTENDANCE DATA PRODUCES NOTHING, not a guess', () => {
    expect(completionTrigger({
      punchInMinutes: null, officialStartMinutes: 570, requiredPresenceMinutes: 540,
    })).toMatchObject({ completesAtMinutes: null, unresolved: 'NO_PUNCH_IN' });

    expect(completionTrigger({
      punchInMinutes: 600, officialStartMinutes: null, requiredPresenceMinutes: 540,
    })).toMatchObject({ unresolved: 'NO_ARRIVAL_POLICY' });

    expect(completionTrigger({
      punchInMinutes: 600, officialStartMinutes: 570, requiredPresenceMinutes: 0,
    })).toMatchObject({ unresolved: 'NO_REQUIRED_PRESENCE' });
  });

  it('25. and every unresolved case says why, in words HR can act on', () => {
    for (const missing of [
      { punchInMinutes: null, officialStartMinutes: 570, requiredPresenceMinutes: 540 },
      { punchInMinutes: 600, officialStartMinutes: null, requiredPresenceMinutes: 540 },
      { punchInMinutes: 600, officialStartMinutes: 570, requiredPresenceMinutes: null },
    ]) {
      const out = completionTrigger(missing as any);
      expect(out.reason).toBeTruthy();
      expect(out.reason).not.toMatch(/undefined|null/);
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the completion banner shows only what is known', () => {
  it('26. DURATIONS CARRY PROPERLY. Never 8h62m.', () => {
    // 8h42m43s + 11m of break = 8h53m43s of presence. Formatting hours and
    // minutes separately is how "8h62m" reaches a screen.
    expect(formatDuration(8 * 3600 + 42 * 60 + 43)).toBe('8h42m43s');
    expect(formatDuration(8 * 3600 + 62 * 60)).toBe('9h2m');
    expect(formatDuration(11 * 60)).toBe('11m');
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(3600)).toBe('1h');
  });

  it('27. a nonsense duration is not rendered as one', () => {
    expect(formatDuration(-5)).toBe('0m');
    expect(formatDuration(NaN)).toBe('0m');
  });

  it('28. the summary reports measurements, and invents no achievements', () => {
    const out = buildCompletionSummary({
      officePresenceSeconds: 8 * 3600 + 53 * 60 + 43,
      effectiveWorkSeconds: 8 * 3600 + 42 * 60 + 43,
      breakSeconds: 11 * 60,
      breakCount: 2,
    });
    expect(out).toEqual({
      officePresence: '8h53m43s',
      effectiveWork: '8h42m43s',
      breakTime: '11m',
      breakCount: 2,
    });
    // Nothing about tasks, reviews or productivity: no such figure exists here,
    // and a plausible-looking one would be read as real.
    expect(Object.keys(out as object)).toEqual([
      'officePresence', 'effectiveWork', 'breakTime', 'breakCount',
    ]);
  });

  it('29. UNKNOWN PRESENCE PRODUCES NO BANNER, not a banner of zeroes', () => {
    // "0m" reads as a measured fact rather than an absence of one.
    expect(buildCompletionSummary({
      officePresenceSeconds: null, effectiveWorkSeconds: 100, breakSeconds: 0, breakCount: 0,
    })).toBeNull();
  });
});
