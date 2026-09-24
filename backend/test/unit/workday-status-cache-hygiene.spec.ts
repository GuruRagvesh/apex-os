import { readFileSync, readdirSync, statSync } from 'fs';
import { join, resolve, sep } from 'path';

/**
 * The reminder hygiene closeout: one completion authority, and no personal
 * workday/attendance/punch query left unscoped by viewer.
 *
 * DISCOVERED, not named. The Comp Off closeout found the same bug class
 * spread across three screens under three different spellings; this one was
 * worse -- ten call sites across four directories, several of them
 * deliberately SHARING one React Query cache entry rather than each fetching
 * their own. A guard that named "the three files the user mentioned" would
 * have covered exactly the ones already known about and missed the rest, the
 * same mistake a first pass at this bug already made once. So every file
 * under the roots below is scanned, and the assertions are about what the
 * PERSONAL query keys look like wherever they appear, not about a fixed list
 * of files.
 */

const ROOTS = [
  resolve(__dirname, '../../../frontend/components/workday'),
  resolve(__dirname, '../../../frontend/components/attendance'),
  resolve(__dirname, '../../../frontend/components/layout'),
  resolve(__dirname, '../../../frontend/lib'),
  resolve(__dirname, '../../../frontend/hooks'),
];

// Matches BOTH styles a file can reference these keys in: the raw literal
// (a leak, almost anywhere outside workday-status-keys.ts itself) and
// workdayStatusKeys.xxx(...) (the correct, centralized form every fixed
// consumer now uses). A regex that only looked for the literal stopped seeing
// the very files this closeout fixed, because they no longer contain it.
const PERSONAL_ENDPOINT =
  /my-attendance-today|workday-today|my-punch-evidence|workday-reminders-today|workdayStatusKeys/;

const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

function walk(dir: string, out: { path: string; code: string }[]) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
      continue;
    }
    if (!/\.tsx?$/.test(entry.name)) continue;
    const raw = readFileSync(full, 'utf8');
    if (!PERSONAL_ENDPOINT.test(raw)) continue;
    out.push({ path: full, code: stripComments(raw) });
  }
}

function sources(): { path: string; code: string }[] {
  const out: { path: string; code: string }[] = [];
  for (const root of ROOTS) {
    try {
      if (statSync(root).isDirectory()) walk(root, out);
    } catch {
      // A root that does not exist contributes nothing -- not a test failure,
      // since the fixed set of roots is meant to be generous, not exact.
    }
  }
  return out;
}

/** Every useQuery({...}) block in a file, as raw text. */
function queryBlocks(code: string): string[] {
  const blocks: string[] = [];
  const marker = 'useQuery({';
  let at = code.indexOf(marker);
  while (at !== -1) {
    const end = code.indexOf('});', at);
    blocks.push(code.slice(at, end === -1 ? undefined : end));
    at = code.indexOf(marker, at + marker.length);
  }
  return blocks;
}

/** The `enabled: ...` expression of a block, or null if there is none. */
function gateOf(block: string): string | null {
  const m = block.match(/enabled:\s*([^,\n]+)/);
  return m ? m[1].trim() : null;
}

/** True only if the gate expression actually depends on who is looking. */
function dependsOnViewer(expr: string | null): boolean {
  return Boolean(expr) && /\b(user|viewerId|userId)\b/i.test(expr as string);
}

// ════════════════════════════════════════════════════════════════════════════
describe('one completion authority: no legacy hardcoded end-of-day timer', () => {
  const HOOK = resolve(__dirname, '../../../frontend/hooks/useWorkdayReminders.ts');
  const code = stripComments(readFileSync(HOOK, 'utf8'));

  it('1. DEFAULT_END_MINUTES does not exist, in any spelling', () => {
    // 18 * 60 + 30 is 1110. Checked as a literal AND as the arithmetic, so a
    // rewrite that inlined the number rather than naming it is still caught.
    expect(code).not.toMatch(/DEFAULT_END_MINUTES/);
    expect(code).not.toMatch(/18\s*\*\s*60\s*\+\s*30/);
    expect(code).not.toMatch(/\b1110\b/);
  });

  it('2. no "end your workday" or "logout reminder" text remains', () => {
    expect(code).not.toMatch(/end your workday/i);
    expect(code).not.toMatch(/logout.?reminder/i);
    expect(code).not.toMatch(/hasEnded/);
  });

  it('3. the START reminder survives untouched', () => {
    // The retirement removed the competing completion nudge specifically. It
    // must not have taken the unrelated, non-overlapping start-of-day nudge
    // down with it.
    expect(code).toContain('Start your workday');
    expect(code).toContain('DEFAULT_START_MINUTES');
  });

  it('4. its own query is viewer-scoped', () => {
    const blocks = queryBlocks(code);
    const own = blocks.find((b) => b.includes('workday-reminders-today'));
    expect(own).toBeDefined();
    expect(own).toMatch(/user\?\.id\s*\?\?\s*'anonymous'/);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('no bare personal workday/attendance/punch query key survives anywhere', () => {
  it('5. the scan actually finds files across every directory it claims to', () => {
    const found = sources();
    const dirs = new Set(found.map((f) => f.path.split(sep).slice(-2, -1)[0]));
    expect(found.length).toBeGreaterThanOrEqual(8);
    expect(dirs.size).toBeGreaterThanOrEqual(3);
  });

  it('6. EVERY LITERAL PERSONAL KEY CARRIES A VIEWER, in every file', () => {
    // A key of ['workday-today'] alone is only ever legitimate as an
    // invalidateQueries PREFIX -- see rule 7. As a literal array anywhere else
    // (a useQuery call, most of all) it is the exact leak this closeout exists
    // to remove.
    let literalsChecked = 0;
    for (const { path, code } of sources()) {
      const literals = code.match(/\[\s*'(my-attendance-today|workday-today|my-punch-evidence)'[^\]]*\]/g) ?? [];
      for (const literal of literals) {
        literalsChecked += 1;
        const isPrefixOnly = /^\[\s*'(my-attendance-today|workday-today)'\s*\]$/.test(literal);
        const carriesViewer = /viewerId|user\?\.id|userId/.test(literal);
        expect({ path, literal, ok: isPrefixOnly || carriesViewer })
          .toEqual({ path, literal, ok: true });
      }
    }
    // workday-status-keys.ts's own two PREFIX constants are exactly two such
    // literals; anything beyond that is this test doing its job.
    expect(literalsChecked).toBeGreaterThanOrEqual(2);
  });

  it('7. a bare PREFIX is used only for invalidateQueries, never for a read', () => {
    for (const { path, code } of sources()) {
      const rests = code.split("queryKey: ['workday-today']").slice(1)
        .concat(code.split("queryKey: ['my-attendance-today']").slice(1));
      for (const rest of rests) {
        // The 40 characters before this occurrence must say invalidateQueries,
        // not useQuery -- a prefix handed to useQuery would create a THIRD,
        // unscoped cache entry alongside the real per-viewer ones.
        const before = code.slice(0, code.length - rest.length - "queryKey: ['workday-today']".length);
        const context = before.slice(-60);
        expect({ path, context, isInvalidation: /invalidateQueries/.test(context) })
          .toEqual({ path, context, isInvalidation: true });
      }
    }
  });

  it('8. EVERY PERSONAL READ WAITS FOR ITS VIEWER TO RESOLVE', () => {
    // Each useQuery block examined on its own, exactly the technique the
    // Comp Off and Reminder V2 closeouts used -- matching queryKey: across a
    // whole file counts invalidateQueries calls as reads and reports a leak
    // that is not there.
    let readsChecked = 0;
    for (const { path, code } of sources()) {
      for (const block of queryBlocks(code)) {
        if (!PERSONAL_ENDPOINT.test(block)) continue;
        if (block.includes('attendance-v2-punch-status')) continue; // see below
        readsChecked += 1;
        const gate = gateOf(block);
        expect({ path, block, gated: dependsOnViewer(gate) })
          .toEqual({ path, block, gated: true });
      }
    }
    expect(readsChecked).toBeGreaterThanOrEqual(9);
  });

  it('9. workdayStatusKeys is the only place these three keys are spelled', () => {
    const factory = readFileSync(
      resolve(__dirname, '../../../frontend/lib/workday-status-keys.ts'), 'utf8',
    );
    for (const base of ['workday-today', 'my-attendance-today', 'my-punch-evidence']) {
      const at = factory.indexOf(`'${base}'`);
      expect(at).toBeGreaterThan(-1);
    }
    // And every consumer reaches those keys through the factory, not its own
    // parallel copy of the same three strings.
    for (const { path, code } of sources()) {
      if (path.endsWith(`${sep}workday-status-keys.ts`)) continue;
      if (!PERSONAL_ENDPOINT.test(code)) continue;
      if (!code.includes('my-attendance-today') && !code.includes('workday-today') && !code.includes('my-punch-evidence')) {
        continue;
      }
      expect({ path, importsFactory: code.includes('workdayStatusKeys') })
        .toEqual({ path, importsFactory: true });
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the factory itself actually appends the viewer', () => {
  const factory = readFileSync(
    resolve(__dirname, '../../../frontend/lib/workday-status-keys.ts'), 'utf8',
  );

  it('11. every scoped key function names its own parameter in its own return', () => {
    // Every consumer test above proves the CALL SITES pass a viewer in. None
    // of them can see whether the factory function actually DOES anything
    // with it -- a regression here (the parameter accepted and silently
    // dropped from the returned array) would pass every one of those tests
    // while restoring the exact leak this file exists to prevent.
    for (const name of ['today', 'attendanceToday', 'punchEvidence']) {
      const at = factory.indexOf(`${name}: (`);
      expect(at).toBeGreaterThan(-1);
      const body = factory.slice(at, factory.indexOf('as const', at));
      expect(body).toContain("viewerId ?? 'anonymous'");
    }
  });
});

describe('a genuinely non-personal query is correctly left alone', () => {
  it('10. attendance-v2-punch-status stays a bare, unscoped, company-wide flag', () => {
    // NOT a bug. featureStatus() on the server takes no user argument at all
    // -- it reads one AppSetting row, the same answer for every employee. This
    // proves the hygiene pass did not blindly scope a key just because it
    // shares a component with personal ones; it left the one thing here that
    // genuinely has no viewer to carry.
    const code = readFileSync(
      resolve(__dirname, '../../../frontend/components/attendance/useAttendanceV2.ts'), 'utf8',
    );
    expect(code).toContain("queryKey: ['attendance-v2-punch-status']");
    expect(code).not.toMatch(/viewerId|user\?\.id/);
  });
});
