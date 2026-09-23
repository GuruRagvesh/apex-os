import {
  DEFAULT_REMINDER_SETTINGS,
  DELIVERY_CLAIM_LEASE_MS,
  REMINDER_SOUNDS,
  REMINDER_STALE_AFTER_MS,
  SYSTEM_DEFAULT_SOUND,
  buildPresentation,
  humaniseMinutes,
  isStale,
  isTerminal,
  maySnooze,
  nextDueAt,
  outcomeFor,
  presentationKey,
  readReminderSettings,
  resolveSoundKey,
  snoozesRemaining,
  validateReminderSettings,
} from '../../src/modules/platform/workday/reminders/workday-reminder.types';

/**
 * The reminder rules that can be decided without a database.
 *
 * Kept separate from the service suite on purpose: these are the statements the
 * whole subsystem rests on, and they should be provable by calling a function
 * with arguments, not by standing up a module.
 */

const base = {
  id: 'rem-1',
  type: 'BREAK_RESUME' as const,
  snoozeCount: 0,
  maxSnoozes: 6,
  soundKey: 'chime',
  dueAt: new Date('2026-09-04T09:00:00.000Z'),
  deliveryAttemptCount: 1,
  breakMinutes: 15,
  ringAttempt: 1,
  maxRingAttempts: 3,
  snoozeChoices: [5, 10],
};

// ════════════════════════════════════════════════════════════════════════════
describe('presentation identity', () => {
  const key = (over: Partial<{ id: string; snoozeCount: number; ringAttempt: number }> = {}) =>
    presentationKey({ id: 'r1', snoozeCount: 0, ringAttempt: 1, ...over });

  it('1. carries BOTH the snooze generation and the ring attempt', () => {
    expect(key()).toBe('r1:0:1');
    expect(key({ snoozeCount: 1 })).toBe('r1:1:1');
    expect(key({ ringAttempt: 2 })).toBe('r1:0:2');
  });

  it('2. a re-delivery of the SAME attempt keeps one identity', () => {
    // At-least-once transport: the client must recognise this and refresh the
    // banner rather than sound a second alarm for one obligation.
    expect(key({ snoozeCount: 2, ringAttempt: 2 })).toBe(key({ snoozeCount: 2, ringAttempt: 2 }));
  });

  it('2b. AN AUTOMATIC REPEAT IS A NEW IDENTITY, or two of three alarms vanish', () => {
    // The bug a key of id:snoozeCount would ship with. All three rings in a
    // cycle would share one key, the client would dedupe the second and third,
    // and nobody would notice -- because the first ring still worked.
    expect(key({ ringAttempt: 2 })).not.toBe(key({ ringAttempt: 1 }));
    expect(key({ ringAttempt: 3 })).not.toBe(key({ ringAttempt: 2 }));
  });

  it('3. a snooze produces a NEW identity, so the alarm is allowed to sound', () => {
    // THE BUG THIS PREVENTS. Deduping on reminder.id alone would swallow the
    // exact alarm the employee asked for when they pressed snooze.
    const before = key({ snoozeCount: 2, ringAttempt: 3 });
    const after = key({ snoozeCount: 3, ringAttempt: 1 });
    expect(after).not.toBe(before);
  });

  it('4. two different reminders never collide', () => {
    expect(key({ id: 'r1', snoozeCount: 1 })).not.toBe(key({ id: 'r2', snoozeCount: 1 }));
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('sounds', () => {
  it('5. an employee override wins over the company default', () => {
    expect(resolveSoundKey('bell', 'marimba')).toBe('bell');
  });

  it('6. the company default answers when the employee has no preference', () => {
    expect(resolveSoundKey(undefined, 'marimba')).toBe('marimba');
    expect(resolveSoundKey(null, 'marimba')).toBe('marimba');
  });

  it('7. the system default answers when neither is set', () => {
    expect(resolveSoundKey(undefined, undefined)).toBe(SYSTEM_DEFAULT_SOUND);
  });

  it('8. an UNKNOWN key is skipped, never passed through', () => {
    // A client asked to play a tone it does not have plays nothing, and an
    // employee who hears nothing is the failure this feature exists to prevent.
    expect(resolveSoundKey('airhorn', 'marimba')).toBe('marimba');
    expect(resolveSoundKey('airhorn', 'also-not-real')).toBe(SYSTEM_DEFAULT_SOUND);
  });

  it('9. but SILENT is honoured, because somebody chose it', () => {
    // The distinction that matters: silent is a registered choice; an unknown
    // key is a mistake. Treating them alike would either ignore a preference or
    // silently mute somebody who never asked for it.
    expect(REMINDER_SOUNDS.some((s) => s.key === 'silent')).toBe(true);
    expect(resolveSoundKey('silent', 'bell')).toBe('silent');
  });

  it('10. the system default is itself a registered sound', () => {
    expect(REMINDER_SOUNDS.map((s) => s.key)).toContain(SYSTEM_DEFAULT_SOUND);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('settings', () => {
  it('11. the master switch ships OFF', () => {
    // A deploy must never be the thing that starts alarming fifty-six people.
    expect(DEFAULT_REMINDER_SETTINGS.enabled).toBe(false);
  });

  it('12. an untouched store reads as the defaults, not as empty', () => {
    expect(readReminderSettings(undefined)).toEqual(DEFAULT_REMINDER_SETTINGS);
    expect(readReminderSettings({})).toEqual(DEFAULT_REMINDER_SETTINGS);
    expect(readReminderSettings(null)).toEqual(DEFAULT_REMINDER_SETTINGS);
  });

  it('13. the documented bounds are enforced on both edges', () => {
    expect(validateReminderSettings({ firstReminderAfterMinutes: 1 }).ok).toBe(true);
    expect(validateReminderSettings({ firstReminderAfterMinutes: 120 }).ok).toBe(true);
    expect(validateReminderSettings({ firstReminderAfterMinutes: 0 }).ok).toBe(false);
    expect(validateReminderSettings({ firstReminderAfterMinutes: 121 }).ok).toBe(false);

    expect(validateReminderSettings({ maximumSnoozes: 0 }).ok).toBe(true);
    expect(validateReminderSettings({ maximumSnoozes: 12 }).ok).toBe(true);
    expect(validateReminderSettings({ maximumSnoozes: -1 }).ok).toBe(false);
    expect(validateReminderSettings({ maximumSnoozes: 13 }).ok).toBe(false);
  });

  it('14. a fractional interval is refused, not rounded', () => {
    // Rounding would accept "every 2.5 minutes" and then behave as 2 or 3
    // without telling anybody which.
    expect(validateReminderSettings({ automaticRepeatIntervalMinutes: 2.5 }).ok).toBe(false);
    expect(validateReminderSettings({ automaticRepeatIntervalMinutes: '5' as any }).ok).toBe(false);
  });

  it('15. an unregistered sound cannot be made the company default', () => {
    expect(validateReminderSettings({ defaultSoundKey: 'airhorn' }).ok).toBe(false);
    expect(validateReminderSettings({ defaultSoundKey: 'bell' }).ok).toBe(true);
  });

  it('16. EVERY problem is reported, not just the first', () => {
    const result = validateReminderSettings({
      firstReminderAfterMinutes: 0,
      maximumSnoozes: 99,
      defaultSoundKey: 'airhorn',
    });
    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(3);
  });

  it('17. reading is forgiving where writing is strict', () => {
    // A person typing a bad number is told. The scheduler reading one bad row
    // keeps going on defaults -- every alarm in the company stopping over a
    // single JSON field would be far worse than one setting reverting.
    const corrupt = {
      enabled: true,
      firstReminderAfterMinutes: 9999,
      automaticRepeatIntervalMinutes: 7,
    };
    expect(validateReminderSettings(corrupt).ok).toBe(false);

    const read = readReminderSettings(corrupt);
    expect(read.enabled).toBe(true);
    expect(read.automaticRepeatIntervalMinutes).toBe(7);
    expect(read.firstReminderAfterMinutes).toBe(
      DEFAULT_REMINDER_SETTINGS.firstReminderAfterMinutes,
    );
  });

  it('18. a boolean typed as a string is refused', () => {
    expect(validateReminderSettings({ enabled: 'true' as any }).ok).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('snoozing', () => {
  it('19. remaining counts down against the SNAPSHOTTED limit', () => {
    // Not against the current company setting: HR lowering the limit mid-break
    // must not change the deal a running reminder started with.
    expect(snoozesRemaining({ snoozeCount: 0, maxSnoozes: 6 })).toBe(6);
    expect(snoozesRemaining({ snoozeCount: 6, maxSnoozes: 6 })).toBe(0);
  });

  it('20. remaining never goes negative', () => {
    expect(snoozesRemaining({ snoozeCount: 9, maxSnoozes: 6 })).toBe(0);
    expect(maySnooze({ snoozeCount: 9, maxSnoozes: 6 })).toBe(false);
  });

  it('21. a company that disallows snoozing allows none at all', () => {
    expect(maySnooze({ snoozeCount: 0, maxSnoozes: 0 })).toBe(false);
  });

  it('22. a snooze always moves a reminder FORWARD', () => {
    const now = new Date('2026-09-04T10:00:00.000Z');
    expect(nextDueAt(now, 5).getTime()).toBe(now.getTime() + 5 * 60_000);
    expect(nextDueAt(now, 5).getTime()).toBeGreaterThan(now.getTime());
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('what the client is told to show', () => {
  it('23. a break reminder offers resume, ONE SNOOZE PER OFFERED DURATION, and stop', () => {
    const p = buildPresentation(base);
    expect(p.actions.map((a) => a.action))
      .toEqual(['RESUME_WORK', 'SNOOZE', 'SNOOZE', 'STOP_ALARM']);
    expect(p.actions.find((a) => a.primary)!.action).toBe('RESUME_WORK');

    // Each button names the duration it asks for. A single "Snooze" that
    // silently picked the first choice would make the ten-minute option
    // unreachable from the alarm itself, which is where it is needed.
    const snoozes = p.actions.filter((a) => a.action === 'SNOOZE');
    expect(snoozes.map((a) => a.snoozeMinutes)).toEqual([5, 10]);
    expect(snoozes.map((a) => a.label)).toEqual([
      'Remind me in 5 min', 'Remind me in 10 min',
    ]);
  });

  it('24. SNOOZE IS NOT OFFERED once it would be refused', () => {
    // Same principle as the settings screen: never render a control the server
    // will then reject. It reads as the system being broken.
    const p = buildPresentation({ ...base, snoozeCount: 6, maxSnoozes: 6 });
    expect(p.actions.map((a) => a.action)).toEqual(['RESUME_WORK', 'STOP_ALARM']);
    expect(p.snoozesRemaining).toBe(0);
  });

  it('25. A COMPLETION IS NOT AN ALARM: no snooze, no repeat, no remaining rings', () => {
    // It reports something that has already happened. Snoozing "your day is
    // complete" asks the system to tell you later that something was true
    // earlier, which is not a request anybody means to make.
    const p = buildPresentation({
      ...base,
      type: 'WORKDAY_END',
      breakMinutes: undefined,
      completedAtLabel: '18:30',
      snoozeCount: 0,
      maxSnoozes: 6, // offered in general, and still not offered here
    });
    expect(p.actions.map((a) => a.action)).toEqual(['END_WORKDAY', 'DISMISS']);
    expect(p.snoozesRemaining).toBe(0);
    expect(p.snoozeChoices).toEqual([]);
    expect(p.ringsRemaining).toBe(0);
    expect(p.body).toContain('18:30');
    expect(p.body).toMatch(/required office presence/i);
  });

  it('26. a completion with no known time still reads as a sentence', () => {
    const p = buildPresentation({ ...base, type: 'WORKDAY_END', completedAtLabel: undefined });
    expect(p.body).toBe('You have completed your required office presence.');
    expect(p.body).not.toContain('undefined');
  });

  it('26b. the completion title says COMPLETE, not "over"', () => {
    // "Your workday is over" is the shift ending. This banner is about having
    // been present for the required time, which is a different claim and the
    // only one the attendance record supports.
    const p = buildPresentation({ ...base, type: 'WORKDAY_END' });
    expect(p.title).toBe('Your workday is complete');
  });

  it('27. the break body states elapsed time and NOTHING about attendance', () => {
    // A reminder is not an attendance input. Copy that hinted at deductions or
    // allowance would be inventing a consequence this subsystem has no part in.
    const p = buildPresentation({ ...base, breakMinutes: 95 });
    expect(p.body).toBe('You have been on break for 1 hour 35 minutes.');
    expect(p.body).not.toMatch(/deduct|allowance|exceed|penal|unpaid|salary/i);
  });

  it('28. the snooze label says how long, in the configured interval', () => {
    const p = buildPresentation({ ...base, snoozeChoices: [10] });
    expect(p.actions.find((a) => a.action === 'SNOOZE')!.label).toContain('10');
  });

  it('29. the payload carries the presentation key, not just the id', () => {
    const p = buildPresentation({ ...base, snoozeCount: 3 });
    expect(p.presentationKey).toBe('rem-1:3:1');
    expect(p.reminderId).toBe('rem-1');
  });

  it('30. minutes are rendered for a person', () => {
    expect(humaniseMinutes(1)).toBe('1 minute');
    expect(humaniseMinutes(45)).toBe('45 minutes');
    expect(humaniseMinutes(60)).toBe('1 hour');
    expect(humaniseMinutes(125)).toBe('2 hours 5 minutes');
    expect(humaniseMinutes(0)).toBe('0 minutes');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('lifecycle constants', () => {
  it('31. the claim lease is two minutes and is not a setting', () => {
    expect(DELIVERY_CLAIM_LEASE_MS).toBe(2 * 60 * 1000);
    expect(Object.keys(DEFAULT_REMINDER_SETTINGS)).not.toContain('claimLeaseMs');
  });

  it('32. a reminder much later than its due time is too late to bother anybody', () => {
    const due = new Date('2026-09-04T09:00:00.000Z');
    const soon = new Date(due.getTime() + REMINDER_STALE_AFTER_MS - 1000);
    const tomorrow = new Date(due.getTime() + REMINDER_STALE_AFTER_MS + 1000);
    expect(isStale(due, soon)).toBe(false);
    expect(isStale(due, tomorrow)).toBe(true);
  });

  it('33. terminal statuses are the three nothing further happens to', () => {
    for (const s of ['ACKNOWLEDGED', 'CANCELLED', 'EXPIRED'] as const) {
      expect(isTerminal(s)).toBe(true);
    }
    for (const s of ['SCHEDULED', 'SNOOZED', 'DELIVERING', 'SENT'] as const) {
      expect(isTerminal(s)).toBe(false);
    }
  });

  it('34. a missed reminder EXPIRES; an overtaken one is CANCELLED', () => {
    // Two different facts. "We were too late" is a failure worth finding in the
    // log later; "the break ended first" is the system working.
    expect(outcomeFor('TOO_LATE')).toBe('EXPIRED');
    expect(outcomeFor('BREAK_ALREADY_ENDED')).toBe('CANCELLED');
    expect(outcomeFor('SESSION_CLOSED')).toBe('CANCELLED');
    expect(outcomeFor('NO_LONGER_ON_BREAK')).toBe('CANCELLED');
  });
});
