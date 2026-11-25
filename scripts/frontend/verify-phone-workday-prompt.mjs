#!/usr/bin/env node
/**
 * Apex OS — phone workday prompt verifier.
 *
 * WHY THIS EXISTS
 * ---------------
 * On a phone, a full-screen prompt offers the next workday action. It must stay
 * a larger doorway to the ONE workday surface (WorkdayBar), never a second one:
 * a second place that starts or ends a workday is a second place the punch
 * requirement would have to be enforced correctly (see
 * verify-single-workday-surface.mjs). It must also offer only what WorkdayBar
 * offers, stay phone-only, and never stack on another dialog.
 *
 * Node built-ins only. Reads files, touches nothing else.
 * Exit 0 = every rule holds. Exit 1 = anything else.
 */

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILES = {
  prompt: 'frontend/components/workday/PhoneWorkdayPrompt.tsx',
  offer: 'frontend/components/workday/workday-offer.ts',
  request: 'frontend/components/workday/workday-action-request.ts',
  bar: 'frontend/components/workday/WorkdayBar.tsx',
  phone: 'shared/utilities/use-is-phone.ts',
  layout: 'frontend/app/(dashboard)/layout.tsx',
  modal: 'frontend/components/attendance/PunchModal.tsx',
  camera: 'frontend/components/attendance/AttendanceCamera.tsx',
};

const failures = [];
const read = (key) => {
  const p = resolve(REPO_ROOT, FILES[key]);
  if (!existsSync(p)) {
    failures.push(`Missing ${FILES[key]}`);
    return '';
  }
  return readFileSync(p, 'utf8');
};
const stripComments = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, '').replace(/\/\/.*$/gm, '');

const prompt = stripComments(read('prompt'));
const offer = stripComments(read('offer'));
const request = stripComments(read('request'));
const bar = stripComments(read('bar'));
const phone = stripComments(read('phone'));
const layout = stripComments(read('layout'));
const modal = stripComments(read('modal'));
const camera = stripComments(read('camera'));

// ── Rule 1: mounted once, inside the signed-in app only ─────────────────────
const walk = (dir, out = []) => {
  let entries;
  try { entries = readdirSync(dir); } catch { return out; }
  for (const e of entries) {
    if (['node_modules', '.next', 'dist', '.git'].includes(e)) continue;
    const full = join(dir, e);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (e.endsWith('.tsx')) out.push(full);
  }
  return out;
};
const mounts = [];
for (const root of ['frontend', 'platforms', 'apps', 'shared']) {
  for (const f of walk(join(REPO_ROOT, root))) {
    const n = (stripComments(readFileSync(f, 'utf8')).match(/<PhoneWorkdayPrompt[\s/>]/g) ?? []).length;
    if (n) mounts.push({ file: relative(REPO_ROOT, f).replace(/\\/g, '/'), n });
  }
}
const total = mounts.reduce((s, m) => s + m.n, 0);
if (total !== 1 || mounts[0]?.file !== FILES.layout) {
  failures.push(
    `PhoneWorkdayPrompt must be mounted exactly once, in ${FILES.layout} (the signed-in app). Found: ` +
      (mounts.map((m) => `${m.file} x${m.n}`).join(', ') || 'none') + '. It must not appear on the sign-in pages or the phone handoff page.',
  );
}

// ── Rule 2: the prompt never acts on the workday itself ─────────────────────
for (const [pattern, what] of [
  [/workdayApi\.(startWork|endWork|resumeWork|resumeAutoClosedWork|startBreak|endBreak|leaveMeetingV2)\s*\(/, 'a workday mutation'],
  [/<(PunchModal|BreakModal|EndDayModal|AttendanceCamera)\b/, 'a workday modal or the camera'],
  [/submitPunch\s*\(|uploadPunchPhoto\s*\(/, 'a punch call'],
]) {
  if (pattern.test(prompt)) {
    failures.push(`PhoneWorkdayPrompt calls ${what}. It must only call requestWorkdayAction(); WorkdayBar runs the action.`);
  }
}
if (!/requestWorkdayAction\(/.test(prompt)) {
  failures.push('PhoneWorkdayPrompt no longer hands its action to WorkdayBar through requestWorkdayAction().');
}
if (/workdayApi\.|fetch\(|axios/.test(request)) {
  failures.push('workday-action-request.ts calls an API. It is a message box, not an action.');
}

// ── Rule 3: WorkdayBar runs the request with its own handlers ───────────────
if (!/useWorkdayActionRequest\(\)/.test(bar) || !/clearWorkdayActionRequest\(\)/.test(bar)) {
  failures.push('WorkdayBar no longer picks up and clears the phone prompt\'s requests.');
}
for (const call of ['handleStartWork()', 'openEndDay()', 'handleEndBreak()', 'setShowBreakModal(true)']) {
  const at = bar.indexOf('useWorkdayActionRequest()');
  if (at === -1 || !bar.slice(at).includes(call)) {
    failures.push(`WorkdayBar's request handler no longer runs ${call}, the same handler as its own button.`);
  }
}
if (/punchStatusLoading/.test(bar) && !/if \(!actionRequest[^)]*punchStatusLoading/.test(bar)) {
  failures.push('WorkdayBar runs a prompt request before the punch capability is known.');
}

// ── Rule 3b: a request expires after 30 seconds ─────────────────────────────
// WorkdayBar lives only on Home. A request left behind when it never loads
// must not run much later the next time Home opens: Resume Work in particular
// ends a break with no confirmation step.
if (!/WORKDAY_ACTION_REQUEST_TTL_MS\s*=\s*30_?000\b/.test(request)) {
  failures.push('workday-action-request.ts no longer expires requests after 30 seconds (WORKDAY_ACTION_REQUEST_TTL_MS = 30_000).');
}
if (!/requestedAt:\s*Date\.now\(\)/.test(request)) {
  failures.push('requestWorkdayAction() no longer records when the request was made.');
}
if (!/now\s*-\s*request\.requestedAt\s*>\s*WORKDAY_ACTION_REQUEST_TTL_MS/.test(request)) {
  failures.push('isWorkdayActionRequestExpired() no longer compares the request age with the TTL.');
}
{
  const at = bar.indexOf('useWorkdayActionRequest()');
  const handler = at === -1 ? '' : bar.slice(at, bar.indexOf('}, [', at));
  const expiredAt = handler.search(/isWorkdayActionRequestExpired\(pendingRequest\)\)\s*\{\s*clearWorkdayActionRequest\(\);\s*return;/);
  const runAt = handler.indexOf('handleStartWork()');
  if (expiredAt === -1) {
    failures.push('WorkdayBar no longer clears and ignores an expired prompt request.');
  } else if (runAt !== -1 && expiredAt > runAt) {
    failures.push('WorkdayBar checks request expiry only after it may already have run the action.');
  }
  const waitAt = handler.search(/if \(!actionRequest[^)]*punchStatusLoading/);
  if (waitAt !== -1 && expiredAt > waitAt) {
    failures.push('WorkdayBar checks expiry after waiting for the workday to load, so a stale request can linger until Home loads.');
  }
}

// ── Rule 4: one reading of the workday, shared with WorkdayBar ──────────────
if (!/readWorkdayView\(todayData\)/.test(bar)) {
  failures.push('WorkdayBar no longer reads its state through readWorkdayView, so the prompt could offer something the bar does not.');
}
if (!/workdayOffer\(/.test(prompt)) {
  failures.push('PhoneWorkdayPrompt no longer decides what to offer through workdayOffer().');
}
if (!/readWorkdayView\(/.test(offer.slice(offer.indexOf('export function workdayOffer')))) {
  failures.push('workdayOffer() no longer builds on readWorkdayView(), the reading WorkdayBar uses.');
}
// No End Day while on a break: WorkdayBar's ON_BREAK branch does not offer it.
const breakHalf = prompt.slice(prompt.indexOf("'You are on a break'"), prompt.indexOf("'You are on a break'") + 600);
if (/endDay/.test(breakHalf)) {
  failures.push('The on-break prompt offers End Day, which WorkdayBar does not offer on a break.');
}

// ── Rule 5: phones only, by media query ─────────────────────────────────────
if (!/pointer:\s*coarse/.test(phone) || !/max-width/.test(phone)) {
  failures.push('useIsPhone must require both a narrow screen and a coarse (touch) pointer.');
}
if (/userAgent|navigator\.platform|userAgentData/.test(phone + prompt)) {
  failures.push('Phone detection reads the browser name. Use the media query only.');
}
if (!/useIsPhone\(\)/.test(prompt) || !/const open =\s*isPhone\s*&&/.test(prompt)) {
  failures.push('PhoneWorkdayPrompt is not gated on useIsPhone(); desktops would see it.');
}

// ── Rule 6: waits behind other dialogs, and is itself a dialog ──────────────
if (!/\[role="dialog"\]/.test(prompt) || !/aria-modal="true"\]/.test(prompt) || !/MutationObserver/.test(prompt)) {
  failures.push('PhoneWorkdayPrompt no longer waits while another dialog is open.');
}
// The workday modals (PunchModal, BreakModal, EndDayModal) carry no dialog
// role; ModalPortal mounts them as a fixed inset-0 layer under <body>.
if (!/body > div\.fixed\.inset-0/.test(prompt)) {
  failures.push('PhoneWorkdayPrompt no longer waits for portaled workday modals (body > div.fixed.inset-0), so it can open over the punch camera.');
}
// The closed phone navigation drawer keeps role="dialog" (aria-hidden,
// invisible). Counting it held the prompt back forever on every phone.
if (!/aria-hidden="true"/.test(prompt) || !/visibility === 'hidden'/.test(prompt) || !/\.some\(isShowing\)/.test(prompt)) {
  failures.push('PhoneWorkdayPrompt counts hidden dialogs as open (e.g. the closed navigation drawer), so it never appears on a phone.');
}
if (!/role="dialog"/.test(prompt) || !/aria-modal="true"/.test(prompt) || !/aria-labelledby=/.test(prompt)) {
  failures.push('PhoneWorkdayPrompt is not marked up as a labelled modal dialog.');
}
if (!/'Tab'/.test(prompt) || !/returnFocusRef\.current\?\.focus/.test(prompt)) {
  failures.push('PhoneWorkdayPrompt lost its focus trap or does not return focus on close.');
}

// ── Rule 7: once per state per company day, per person ──────────────────────
if (!/seenKey\(user\.id,\s*companyDate,\s*state\)/.test(prompt) || !/localStorage/.test(prompt)) {
  failures.push('The once-per-state-per-day memory is no longer keyed by user, company date and state.');
}

// ── Rule 8: sizing and tokens ───────────────────────────────────────────────
if (!/100dvh/.test(prompt) || !/safe-area-inset-bottom/.test(prompt)) {
  failures.push('The prompt must use the dynamic viewport height and respect the bottom safe area.');
}
// In this project's Tailwind scale text-base is 14px and text-md 15px;
// text-lg (16px) is the smallest allowed here.
if (/\btext-(2xs|xs|sm|base|md|caption)\b|text-\[(1[0-5]|[0-9])px\]/.test(prompt)) {
  failures.push('Text smaller than 16px on the phone prompt (text-base is 14px here; use text-lg or larger).');
}
if (/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(prompt)) {
  failures.push('Hard-coded colour on the phone prompt. Use the theme variables.');
}
if (!/min-h-\[3[4-9]dvh\]|min-h-\[[4-9][0-9]dvh\]/.test(prompt)) {
  failures.push('Each half must be at least a third of the screen tall.');
}

// ── Rule 9: the punch camera is full-screen ─────────────────────────────────
// Updated with the one fixed punch screen: it is now full-screen on EVERY
// device (it used to be phone-only, via fullScreen={isPhone}). The prompt's
// Start Work and End Day land in it, so what this rule protects is unchanged:
// a camera that fills the screen and thumb-sized buttons.
if (!/layout="frame"/.test(modal)) {
  failures.push('PunchModal no longer renders the camera in its full-screen frame layout.');
}
if (!/100dvh/.test(modal)) {
  failures.push('PunchModal is no longer the full height of the screen.');
}
if (!/min-h-\[56px\]/.test(camera)) {
  failures.push('The punch camera buttons are no longer thumb-sized (56px).');
}

if (failures.length > 0) {
  console.error('[workday] Phone workday prompt rule broken:');
  for (const f of failures) console.error(`  ${f}`);
  process.exit(1);
}
console.log('[workday] Phone prompt OK — one mount, phone-only, defers to WorkdayBar and to other dialogs.');
process.exit(0);
