import { readFileSync, readdirSync } from 'fs';
import { join, resolve, sep } from 'path';
import {
  actionsOf,
  dedupeMapKey,
  describeReminderError,
  groupReminders,
  hasAction,
  isStaleReminderError,
  shouldPresent,
  type ReminderPresentation,
} from '../../../frontend/components/workday/reminder-presentation';
import {
  REMINDER_SOUNDS,
  SYSTEM_DEFAULT_SOUND,
} from '../../src/modules/platform/workday/reminders/workday-reminder.types';

/**
 * How the break alarm and completion banner present what the server said.
 *
 * The rule under test throughout: the screen renders a decision, it never
 * remakes one. Fixtures use non-default snooze menus and ring counts
 * throughout -- [4, 9] and ring 3 of 5, never [5, 10] or ring 1 of 3 -- so a
 * hardcoded fixture cannot pass for a value actually read off the server's
 * payload.
 */

const presentation = (over: Partial<ReminderPresentation> = {}): ReminderPresentation => ({
  presentationKey: 'r1:0:1',
  reminderId: 'r1',
  type: 'BREAK_RESUME',
  title: 'Still on break',
  body: 'You have been on break for 20 minutes.',
  soundKey: 'bell',
  snoozeCount: 0,
  snoozesRemaining: 3,
  snoozeChoices: [4, 9],
  ringAttempt: 3,
  ringsRemaining: 2,
  dueAt: '2026-09-04T09:00:00.000Z',
  deliveryAttempt: 1,
  actions: [
    { action: 'RESUME_WORK', label: 'Resume work', primary: true },
    { action: 'SNOOZE', label: 'Remind me in 4 min', primary: false, snoozeMinutes: 4 },
    { action: 'SNOOZE', label: 'Remind me in 9 min', primary: false, snoozeMinutes: 9 },
    { action: 'STOP_ALARM', label: 'Stop alarm', primary: false },
  ],
  completion: null,
  ...over,
});

const completion = (over: Partial<ReminderPresentation> = {}): ReminderPresentation =>
  presentation({
    reminderId: 'r2',
    presentationKey: 'r2:0:1',
    type: 'WORKDAY_END',
    title: 'Your workday is complete',
    body: 'You completed your required office presence at 18:30.',
    snoozeChoices: [],
    snoozesRemaining: 0,
    ringsRemaining: 0,
    actions: [
      { action: 'END_WORKDAY', label: 'End workday', primary: true },
      { action: 'DISMISS', label: 'Dismiss', primary: false },
    ],
    completion: {
      officePresence: '8h53m43s',
      effectiveWork: '8h42m43s',
      breakTime: '11m',
      breakCount: 2,
    },
    ...over,
  });

// ════════════════════════════════════════════════════════════════════════════
describe('dedupe: transport retry, automatic repeat, and a new snooze cycle', () => {
  it('1. no prior presentation: always presents', () => {
    expect(shouldPresent(null, presentation())).toBe(true);
  });

  it('2. TRANSPORT RETRY — the same key again: does not re-present', () => {
    const p = presentation({ presentationKey: 'r1:0:3' });
    expect(shouldPresent('r1:0:3', p)).toBe(false);
  });

  it('3. AN AUTOMATIC REPEAT — ringAttempt advanced: presents again', () => {
    // Same reminder, same snooze generation, one ring later. Deduping this
    // would silence two of every three rings in a cycle, and nobody would
    // notice because the first one still worked.
    const after = presentation({ presentationKey: 'r1:0:2' });
    expect(shouldPresent('r1:0:1', after)).toBe(true);
  });

  it('4. A NEW SNOOZE CYCLE — snoozeCount advanced: presents again', () => {
    expect(shouldPresent('r1:2:3', presentation({ presentationKey: 'r1:3:1' }))).toBe(true);
  });

  it('5. dedupeMapKey is the reminder id, not the full key', () => {
    expect(dedupeMapKey(presentation({ reminderId: 'r9', presentationKey: 'r9:4:2' }))).toBe('r9');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('sorting into the two surfaces', () => {
  it('6. a break and a completion can both be active at once', () => {
    const { breaks, completions } = groupReminders([presentation(), completion()]);
    expect(breaks).toHaveLength(1);
    expect(completions).toHaveLength(1);
    expect(breaks[0].type).toBe('BREAK_RESUME');
    expect(completions[0].type).toBe('WORKDAY_END');
  });

  it('7. an empty list produces two empty lists, not undefined', () => {
    expect(groupReminders([])).toEqual({ breaks: [], completions: [] });
  });

  it('8. actionsOf returns every offer of that action, in server order', () => {
    const offers = actionsOf(presentation(), 'SNOOZE');
    expect(offers.map((o) => o.snoozeMinutes)).toEqual([4, 9]);
  });

  it('9. hasAction is false for an action the server did not offer', () => {
    expect(hasAction(completion(), 'SNOOZE')).toBe(false);
    expect(hasAction(completion(), 'STOP_ALARM')).toBe(false);
    expect(hasAction(completion(), 'RESUME_WORK')).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('refusals a person can act on', () => {
  it('10. the server’s own message wins', () => {
    const err = { response: { data: { message: 'You have used all 6 snoozes for this reminder.' } } };
    expect(describeReminderError(err)).toMatch(/6 snoozes/);
  });

  it('11. framework noise falls back to something meaningful', () => {
    const out = describeReminderError({ message: 'Request failed with status code 400' });
    expect(out).not.toMatch(/Request failed/);
    expect(out.length).toBeGreaterThan(10);
  });

  it('12. 404 and 409 are stale-world failures; other statuses are not', () => {
    expect(isStaleReminderError({ response: { status: 404 } })).toBe(true);
    expect(isStaleReminderError({ response: { status: 409 } })).toBe(true);
    expect(isStaleReminderError({ response: { status: 400 } })).toBe(false);
    expect(isStaleReminderError({ response: { status: 500 } })).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the shell decides nothing for itself', () => {
  const ROOT = resolve(__dirname, '../../../frontend/components/workday');
  const read = (name: string) => readFileSync(join(ROOT, name), 'utf8');

  const stripComments = (src: string) =>
    src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

  it('13. EVERY onSnooze(...) CALL ARGUES FROM offer.snoozeMinutes, and only that', () => {
    // Not a search for the string 'offer.snoozeMinutes' somewhere in the file
    // -- that passed even with a hardcoded `onSnooze(5)` button sitting right
    // beside the real one, because the real one was still there too. Every
    // CALL SITE is extracted and its own argument checked, so an extra button
    // with a bare number cannot hide next to a correct one.
    const code = stripComments(read('ReminderAlarm.tsx'));
    const calls = [...code.matchAll(/onSnooze\(([^)]*)\)/g)].map((m) => m[1].trim());
    expect(calls.length).toBeGreaterThan(0);
    for (const arg of calls) {
      expect(arg).toContain('offer.snoozeMinutes');
      expect(arg).not.toMatch(/\b5\b/);
      expect(arg).not.toMatch(/\b10\b/);
    }
  });

  it('14. NO ROLE COMPARISON, and no re-derived eligibility', () => {
    const code = stripComments(read('ReminderAlarm.tsx'));
    expect(code).not.toMatch(/isHR|isAdmin|role\s*===|SUPER_ADMIN/);
    // Eligibility comes from the server's actions array, not a local rule.
    expect(code).toContain('hasAction(');
    expect(code).toContain('actionsOf(');
  });

  it('15. EVERY PERSONAL QUERY IS VIEWER-SCOPED AND IDENTITY-GATED', () => {
    const api = stripComments(read('reminder-api.ts'));
    const at = api.indexOf('active: (');
    expect(at).toBeGreaterThan(-1);
    expect(api.slice(at, api.indexOf('as const', at))).toContain("userId ?? 'anonymous'");

    // Scoped to the ACTUAL useQuery({...}) block, not the whole file. The
    // scoped key is called again elsewhere (refresh, dismissLocally, the
    // socket handlers) for entirely legitimate reasons, so a whole-file
    // toContain check passes even when the query's OWN key was swapped for a
    // bare literal right beside those other calls.
    const shell = stripComments(read('ReminderAlarm.tsx'));
    const qStart = shell.indexOf('const active = useQuery({');
    expect(qStart).toBeGreaterThan(-1);
    const qBlock = shell.slice(qStart, shell.indexOf('});', qStart));
    expect(qBlock).toContain('reminderKeys.active(viewerId)');
    expect(qBlock).toContain('enabled: identityResolved');
    expect(shell).toMatch(/if\s*\(!identityResolved\)\s*return null/);
  });

  it('16. NO RAW TECHNICAL FIELD IS SHOWN TO THE EMPLOYEE', () => {
    // ringAttempt, snoozeCount and deliveryAttempt are bookkeeping. They may
    // appear in comments, prop plumbing and dedupe logic, but never as visible
    // text -- "ring 2 of 3" is not something an employee needs to read.
    const code = read('ReminderAlarm.tsx'); // comments included on purpose here:
    // even a JSX-adjacent {presentation.ringAttempt} would be caught whether or
    // not it sits beside a comment.
    expect(code).not.toMatch(/\{presentation\.ringAttempt\}/);
    expect(code).not.toMatch(/\{presentation\.snoozeCount\}/);
    expect(code).not.toMatch(/\{presentation\.deliveryAttempt\}/);
  });

  it('17. THE COMPLETION BANNER OFFERS NO ALARM ACTIONS, in its own source', () => {
    // Scoped to the CompletionBanner function body specifically -- not the
    // whole file, which legitimately mentions SNOOZE elsewhere for the break
    // dialog. A completion is not an alarm: no snooze, no stop, no resume.
    const code = stripComments(read('ReminderAlarm.tsx'));
    const start = code.indexOf('function CompletionBanner');
    expect(start).toBeGreaterThan(-1);
    const end = code.indexOf('\nfunction Metric', start);
    const body = code.slice(start, end > -1 ? end : undefined);
    expect(body).not.toMatch(/'SNOOZE'|'STOP_ALARM'|'RESUME_WORK'/);
  });

  it('18. a failed Resume never dismisses the alarm locally', () => {
    // The one action where "dismiss on error" would be a lie: the employee is
    // still on break for real. Checked by shape -- the resume mutation's
    // onError must not call dismissLocally, unlike every other action's.
    const code = stripComments(read('ReminderAlarm.tsx'));
    const start = code.indexOf('const resume = useMutation');
    const end = code.indexOf('const endWorkday = useMutation', start);
    expect(start).toBeGreaterThan(-1);
    const resumeBlock = code.slice(start, end);
    const errorHandler = resumeBlock.slice(resumeBlock.indexOf('onError'));
    expect(errorHandler).not.toMatch(/dismissLocally/);
  });

  it('19. every sound key the shell can synthesize matches the server’s registry', () => {
    // The server's REMINDER_SOUNDS is the closed, authoritative list; the
    // client's synthesized patterns are kept identical to it by hand -- this
    // is the guard that notices when they drift.
    const code = stripComments(read('reminder-sound.ts'));
    const serverKeys = REMINDER_SOUNDS.map((s) => s.key).sort();

    for (const key of serverKeys) {
      expect(code).toMatch(new RegExp(`['"]${key}['"]`));
    }
    // And the default the server falls back to is a key the client actually
    // knows how to play (or deliberately not play, for 'silent').
    expect(serverKeys).toContain(SYSTEM_DEFAULT_SOUND);
  });

  it('20. SILENT RETURNS BEFORE ANYTHING ELSE RUNS, structurally', () => {
    // Not runtime-testable -- AudioContext does not exist under Jest, and a
    // mocked one would prove nothing about whether a browser makes sound. What
    // IS checkable is source order: the silent guard clause has to appear
    // before playReminderSound does anything else, so 'silent' can never reach
    // the code that would touch AudioContext.
    const code = stripComments(read('reminder-sound.ts'));
    const fnStart = code.indexOf('export function playReminderSound');
    expect(fnStart).toBeGreaterThan(-1);
    const guardAt = code.indexOf("if (key === 'silent') return;", fnStart);
    const contextAt = code.indexOf('getContext()', fnStart);
    expect(guardAt).toBeGreaterThan(-1);
    expect(contextAt).toBeGreaterThan(-1);
    expect(guardAt).toBeLessThan(contextAt);
  });

  it('21. an unrecognised sound key never throws', () => {
    const code = stripComments(read('reminder-sound.ts'));
    const fnStart = code.indexOf('export function playReminderSound');
    const fnEnd = code.indexOf('\n}', fnStart);
    const body = code.slice(fnStart, fnEnd);
    expect(body).not.toMatch(/throw/);
  });

  it('20. the scan actually reads the files it claims to check', () => {
    const found = readdirSync(ROOT).filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'));
    const names = found.map((f) => f.split(sep).join('/'));
    expect(names).toEqual(
      expect.arrayContaining([
        'ReminderAlarm.tsx', 'reminder-api.ts', 'reminder-presentation.ts', 'reminder-sound.ts',
      ]),
    );
  });
});
