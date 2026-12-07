#!/usr/bin/env node
/**
 * Apex OS — punch capture paths verifier (PE-5).
 *
 * WHY THIS EXISTS
 * ---------------
 * Production acceptance broke the QR fallback in two ways, and NOTHING in this
 * repo caught either. Both were invisible to typecheck, to the production
 * build, and to every existing guard:
 *
 *   1. The phone page read `params` with React's `use()`. @types/react 18.3.x
 *      DECLARES `use`, so tsc was happy — but the installed React 18.3.1 does
 *      not EXPORT it, so the page threw `use is not a function` on its first
 *      render and shipped as "Application error: a client-side exception".
 *      Types and runtime disagreed, and the types won the argument.
 *
 *   2. The QR was written out twice, in two separate `phase === ...` branches,
 *      so changing phase unmounted one and mounted the other — cancelling the
 *      live handoff and creating a replacement. With an unmemoised
 *      `onCompleted` in the effect's dependencies, every parent re-render did
 *      the same thing.
 *
 * Eight rules. Node built-ins only; reads files, touches nothing else.
 * Exit 0 = all eight hold. Exit 1 = anything else.
 */

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const FILES = {
  modal: 'frontend/components/attendance/PunchModal.tsx',
  qr: 'frontend/components/attendance/PunchHandoffQr.tsx',
  mobile: 'frontend/app/attendance/mobile-punch/[handoffId]/page.tsx',
  api: 'frontend/components/attendance/handoff-api.ts',
  token: 'frontend/components/attendance/handoff-token.ts',
  failure: 'frontend/components/attendance/handoff-failure.ts',
  handoffSvc: 'backend/src/modules/platform/attendance/punch/punch-handoff.service.ts',
  handoffCtl: 'backend/src/modules/platform/attendance/punch/punch-handoff.controller.ts',
  evidenceCtl: 'backend/src/modules/platform/attendance/punch/punch-evidence.controller.ts',
  photoCtl: 'backend/src/modules/platform/attendance/punch/punch-photo.controller.ts',
};

const failures = [];

function read(key) {
  const path = resolve(REPO_ROOT, FILES[key]);
  if (!existsSync(path)) {
    failures.push(`Missing ${FILES[key]}`);
    return '';
  }
  return readFileSync(path, 'utf8');
}

/** Prose describing a rule must never be read as a breach of it. */
const stripComments = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, '').replace(/\/\/.*$/gm, '');

const modal = read('modal');
const qr = read('qr');
const mobile = read('mobile');
const api = read('api');
const token = read('token');
const failure = read('failure');

const modalCode = stripComments(modal);
const qrCode = stripComments(qr);
const mobileCode = stripComments(mobile);

// ── Rule 1: React's use() is not available in this runtime ──────────────────
// The single highest-value rule here. React 18.3.1 does not export `use`, but
// the installed types declare it, so this compiles and then crashes.
// Read the React the FRONTEND resolves: frontend/node_modules first, the
// workspace root only as a fallback. The root can hold an older hoisted copy
// for another workspace (it held 18.3.1 while the frontend ran 19.x), and
// reading that one made this guard forbid the correct Next 16 code. Failing
// to find React is a FAILURE rather than a silent skip -- this rule going
// quiet is indistinguishable from it passing.
const installedVersion = (pkg) => {
  for (const p of [`frontend/node_modules/${pkg}/package.json`, `node_modules/${pkg}/package.json`]) {
    try {
      return JSON.parse(readFileSync(resolve(REPO_ROOT, p), 'utf8')).version;
    } catch {
      /* try the next location */
    }
  }
  return null;
};
const reactVersion = installedVersion('react');
const nextVersion = installedVersion('next');
const major = (v) => (v ? Number(String(v).split('.')[0]) : NaN);

if (!reactVersion) {
  failures.push(
    'Could not locate the installed react package, so the use() rule could not run. Install ' +
      'dependencies before trusting this guard.',
  );
}

if (reactVersion && reactVersion.startsWith('18.')) {
  const appDirs = ['frontend/app', 'frontend/components', 'platforms'];
  const offenders = [];

  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry === 'node_modules' || entry === '.next') continue;
      const full = join(dir, entry);
      let st;
      try {
        st = statSync(full);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.(tsx|ts)$/.test(entry)) continue;

      const src = readFileSync(full, 'utf8');
      // `use` imported from react, in any of the shapes an import can take.
      const importsUse =
        /import\s*\{[^}]*\buse\b[^}]*\}\s*from\s*['"]react['"]/.test(src) ||
        /\bReact\.use\s*\(/.test(src);
      if (importsUse) offenders.push(full.replace(REPO_ROOT, '').replace(/\\/g, '/'));
    }
  };

  for (const d of appDirs) walk(resolve(REPO_ROOT, d));

  for (const f of offenders) {
    failures.push(
      `${f} imports React's use(). React ${reactVersion} does not export it — @types/react ` +
        'declares it, so this typechecks and then throws at runtime.',
    );
  }
}

// ── Rule 2: the phone page reads params the way the installed Next requires ─
// Next 15+ passes `params` as a promise. Reading `params.handoffId` directly
// then yields undefined: every link called /punch-handoff/undefined/view and
// showed "This punch link is not valid". Next 14 passed a plain object.
if (!nextVersion) {
  failures.push('Could not locate the installed next package, so the params rule could not run.');
} else if (major(nextVersion) >= 15) {
  if (!/params\s*:\s*Promise\s*</.test(mobileCode)) {
    failures.push(
      `The mobile punch page does not type params as a Promise. On Next ${nextVersion} it is one.`,
    );
  }
  if (!/\buse\(\s*params\s*\)/.test(mobileCode)) {
    failures.push(
      `The mobile punch page does not unwrap params with use(params). On Next ${nextVersion} ` +
        'reading it directly gives undefined, and every handoff link is refused as invalid.',
    );
  }
  if (/\bparams\.handoffId\b|\{\s*handoffId\s*\}\s*=\s*params\b/.test(mobileCode)) {
    failures.push(
      `The mobile punch page reads params.handoffId directly. On Next ${nextVersion} params is a ` +
        'promise, so this is undefined.',
    );
  }
} else if (/params\s*:\s*Promise\s*</.test(mobileCode)) {
  failures.push(
    'The mobile punch page types params as a Promise. On Next 14 it is a plain object, and ' +
      'awaiting it needs a React that provides use().',
  );
}

// ── Rule 2b: the phone page's clock is not rendered on the server ──────────
// The page is server-rendered in UTC and hydrated on a phone in local time. A
// clock created during render (useState(() => new Date()) or new Date() in the
// initial state) produces different text on each side, and React logs
// hydration error #418 on every open. Start empty, fill in after mount.
if (/useState\s*(<[^>]*>)?\s*\(\s*(\(\)\s*=>\s*)?new Date\(\)/.test(mobileCode)) {
  failures.push(
    'The mobile punch page creates its clock in the initial state. The server (UTC) and the ' +
      'phone (local time) then render different text and React reports hydration error #418. ' +
      'Start it as null and set it in an effect after mount.',
  );
}

// ── Rule 3: exactly one QR in the modal ─────────────────────────────────────
const qrMounts = (modalCode.match(/<PunchHandoffQr\b/g) ?? []).length;
if (qrMounts === 0) {
  failures.push('PunchModal does not offer the phone route at all.');
} else if (qrMounts > 1) {
  failures.push(
    `PunchModal mounts <PunchHandoffQr> ${qrMounts} times. Two mounts in two phase branches means ` +
      'React unmounts one and mounts the other on every phase change, cancelling the live handoff ' +
      'and creating a replacement. Mount it once, outside the phase conditionals.',
  );
}

// ── Rule 4: the handoff effect does not depend on a callback prop ───────────
// `onCompleted` is passed as an inline arrow from WorkdayBar, so its identity
// changes on every parent render. In a dependency array that is a create/cancel
// storm.
// Only the effect that CREATES the handoff matters. A one-line ref-sync effect
// depending on the callback is the correct pattern and must not be flagged.
const createAt = qrCode.indexOf('createHandoff(');
if (createAt === -1) {
  failures.push('PunchHandoffQr no longer creates a handoff.');
} else {
  const afterCreate = qrCode.slice(createAt);
  const depsMatch = /\}\s*,\s*\[([^\]]*)\]\s*\)/.exec(afterCreate);
  const deps = depsMatch ? depsMatch[1] : null;

  if (deps === null) {
    failures.push('Could not read the dependency array of the handoff-creating effect.');
  } else if (/\bonCompleted\b/.test(deps)) {
    failures.push(
      'The effect that creates the handoff depends on onCompleted. The parent passes an inline ' +
        'arrow, so every re-render tears the handoff down and creates another. Keep it in a ref.',
    );
  }
}

// ── Rule 5: a completed handoff is not cancelled on the way out ─────────────
// Checking that `completedRef` merely APPEARS is not enough — it is also set
// on success, so the rule would pass while the cleanup cancelled regardless.
// The cancel inside the cleanup must itself be guarded.
{
  const cleanupAt = qrCode.indexOf('return () => {');
  if (cleanupAt === -1) {
    failures.push('PunchHandoffQr has no effect cleanup; the handoff would be left live.');
  } else {
    const cleanup = qrCode.slice(cleanupAt, qrCode.indexOf('};', cleanupAt) + 2);
    if (!/cancelHandoff/.test(cleanup)) {
      failures.push('PunchHandoffQr no longer cancels its handoff when the dialog closes.');
    } else if (!/completedRef\.current/.test(cleanup)) {
      failures.push(
        'The effect cleanup cancels the handoff unconditionally. Unmount follows success ' +
          'immediately, so this races — and can cancel — the punch that just landed.',
      );
    }
  }
}

// ── Rule 6: the phone path does not depend on this device's location ────────
// The whole point of the either/or model: choosing the phone must never wait
// for, or be gated by, laptop geolocation or camera state.
const qrBlock = modalCode.slice(modalCode.indexOf('<PunchHandoffQr'));
const qrLine = qrBlock.slice(0, qrBlock.indexOf('/>') + 2);
for (const forbidden of ['geo.', 'geoBlocked', 'cam.', 'phase ===']) {
  if (qrLine.includes(forbidden)) {
    failures.push(
      `The <PunchHandoffQr> mount references ${forbidden}. The phone path must be usable ` +
        'immediately, whatever this device’s location or camera is doing.',
    );
  }
}
// It must not be rendered only when geolocation has already failed.
if (/geoBlocked\s*&&[\s\S]{0,400}<PunchHandoffQr/.test(modalCode)) {
  failures.push(
    'The phone route is rendered only once geolocation has failed. It is a first-class capture ' +
      'path, not an error fallback.',
  );
}

// ── Rule 7: failures are distinguishable ────────────────────────────────────
if (!/classifyHandoffFailure|describeHandoffFailure/.test(qrCode)) {
  failures.push(
    'PunchHandoffQr no longer classifies its failure. A 404, a 429 and a 500 rendering the same ' +
      'sentence is what hid the deployment mismatch during acceptance.',
  );
}
if (/'The phone link could not be created\.'/.test(qrCode)) {
  failures.push('The generic "phone link could not be created" fallback is back in the component.');
}
for (const code of ['ROUTE_MISSING', 'THROTTLED', 'SESSION_EXPIRED', 'SERVER_ERROR', 'NETWORK']) {
  if (!failure.includes(code)) failures.push(`handoff-failure.ts no longer classifies ${code}.`);
}

// ── Rule 8: evidence stays on one device ────────────────────────────────────
// A punch must never mix this device's location with the phone's photo, or the
// reverse: HR would hold one punch whose evidence came from two devices.
if (/geo\.sample/.test(mobileCode)) {
  failures.push('The mobile punch page reads a desktop location sample. Evidence must not mix.');
}
if (!/loc\.sample\.latitude/.test(mobileCode)) {
  failures.push('The mobile punch page does not submit the phone’s own coordinates.');
}
// Scoped to the SUBMIT CALL. `handoffToken` also appears in the camera's
// upload credential, so a bare file-wide search passes even when the punch
// itself stops sending it.
{
  const at = mobileCode.indexOf('submitPunch({');
  if (at === -1) {
    failures.push('The mobile punch page no longer submits a punch.');
  } else {
    const call = mobileCode.slice(at, mobileCode.indexOf('});', at) + 3);
    for (const field of ['handoffId', 'handoffToken']) {
      if (!call.includes(field)) {
        failures.push(
          `The mobile punch submit no longer sends ${field}. Without it the server cannot claim ` +
            'the handoff, so replay protection never runs and the desktop never completes.',
        );
      }
    }
  }
}
// The token module must stay importable by the backend test suite.
if (/^import\s/m.test(token)) {
  failures.push('handoff-token.ts imports something; it must stay dependency-free to be testable.');
}
if (/^import\s/m.test(failure)) {
  failures.push('handoff-failure.ts imports something; it must stay dependency-free.');
}
// The secret still belongs in the fragment only.
if (!/#token=/.test(api)) {
  failures.push('The QR URL no longer puts the token in the fragment.');
}
if (/mobile-punch\/\$\{[^}]*\}\/\$\{/.test(api) || /[?&]token=\$\{/.test(api)) {
  failures.push('The handoff token appears in a URL path or query string; it belongs in the fragment.');
}

// ── Rule 9: the no-login phone path is token-secured, not unsecured ────────
// V1 decision: the phone completes the punch on the handoff token alone. That
// only holds while every one of these is true.
{
  const svc = stripComments(read('handoffSvc'));
  const handoffCtl = stripComments(read('handoffCtl'));
  const evidenceCtl = stripComments(read('evidenceCtl'));
  const photoCtl = stripComments(read('photoCtl'));

  // A session belonging to somebody else is still refused.
  if (!/sessionUserId\s*&&\s*row\.userId\s*!==\s*sessionUserId/.test(svc)) {
    failures.push(
      'The handoff no longer refuses a session belonging to a different employee. That is the ' +
        'one check standing between a photographed QR and a colleague punching with it.',
    );
  }

  // Identity always comes from the row.
  if (!/userId:\s*row\.userId/.test(svc)) {
    failures.push('claim() no longer returns the employee from the handoff row.');
  }

  // Staging a photo must not consume the single use.
  const owner = svc.slice(svc.indexOf('async resolveOwner'));
  if (!owner) {
    failures.push('resolveOwner() is gone; the phone cannot stage a photo without consuming the handoff.');
  } else if (/updateMany|\.update\(/.test(owner.slice(0, owner.indexOf('async claim')))) {
    failures.push('resolveOwner() mutates the handoff. Staging a photo would burn its single use.');
  }

  // The relaxed guard is confined to the three routes that carry their own
  // credential. Anywhere else it is a hole.
  const ALLOWED_OPTIONAL = ['handoffCtl', 'evidenceCtl', 'photoCtl'];
  for (const [key, path] of Object.entries(FILES)) {
    if (!path.startsWith('backend/')) continue;
    if (ALLOWED_OPTIONAL.includes(key)) continue;
    if (/OptionalJwtAuthGuard/.test(read(key))) {
      failures.push(`${path} uses OptionalJwtAuthGuard. It is only for routes authorised by a handoff token.`);
    }
  }

  // Each relaxed route must still refuse when there is no other credential.
  // Match the THROW, not the import -- the import survives the exact mutation
  // this rule exists to catch. And require the condition to actually consult
  // the session, so a throw that can never fire does not count either.
  for (const [label, src, hint] of [
    ['punch submit route', evidenceCtl, '!viaHandoff'],
    ['photo upload', photoCtl, '!sessionUserId'],
  ]) {
    if (!/throw new UnauthorizedException/.test(src)) {
      failures.push(
        `The ${label} no longer refuses a caller with neither a session nor a handoff. ` +
          'OptionalJwtAuthGuard means this refusal is the only thing closing that path.',
      );
      continue;
    }
    const at = src.indexOf('throw new UnauthorizedException');
    const preceding = src.slice(Math.max(0, at - 220), at);
    if (!preceding.includes(hint) || !preceding.includes('sessionUserId')) {
      failures.push(
        `The ${label} refusal no longer depends on the session being absent, so it either never ` +
          'fires or fires for the wrong caller.',
      );
    }
  }
  // Desktop-only routes keep the hard guard.
  for (const route of ['@Post()', "@Get(':handoffId/status')", "@Delete(':handoffId')"]) {
    const at = handoffCtl.indexOf(route);
    if (at === -1) {
      failures.push(`The handoff controller no longer exposes ${route}.`);
      continue;
    }
    const after = handoffCtl.slice(at, at + 200);
    if (!/@UseGuards\(JwtAuthGuard\)/.test(after)) {
      failures.push(`${route} on the handoff controller lost its JwtAuthGuard; only the phone route may relax it.`);
    }
  }
}

// ── Rule 10: the phone page shows no login and no app shell ────────────────
if (/useAuthStore|router\.replace\(`\/login|'\/login/.test(mobileCode)) {
  failures.push(
    'The phone punch page routes through login again. The token authorises it; a login screen ' +
      'is friction with nothing to show for it.',
  );
}
if (!/handoff=\{/.test(mobileCode)) {
  failures.push(
    'The phone page does not pass its handoff to the camera, so the photo upload has no ' +
      'credential and will be refused.',
  );
}

// ── Rule 11: one fixed punch screen that never scrolls ──────────────────────
// The punch screen covers the viewport and nothing in it scrolls: a scrolling
// page moved the camera while people took the photo. Any overflow scrolling
// inside PunchModal brings that back.
{
  if (!/fixed inset-0/.test(modalCode) || !/100dvh/.test(modalCode)) {
    failures.push('The punch screen no longer covers the whole viewport (fixed, inset 0, 100dvh).');
  }
  if (!/overflow-hidden/.test(modalCode) || !/overscroll-none/.test(modalCode)) {
    failures.push('The punch screen no longer blocks scrolling and overscroll (overflow-hidden, overscroll-none).');
  }
  if (/overflow-(y-|x-)?(auto|scroll)\b/.test(modalCode)) {
    failures.push('Something inside the punch screen scrolls (overflow auto/scroll). The camera must not move.');
  }
  if (!/layout="frame"/.test(modalCode)) {
    failures.push('The punch screen no longer renders the camera in the frame layout.');
  }
}

// ── Rule 12: on a phone the QR is created on request and then kept ─────────
// The phone shows no QR until asked. Once asked for, the handoff stays
// mounted until the screen closes, so going back to the camera and forth
// again never cancels and replaces it (the same failure Rule 3 guards).
{
  const at = modalCode.indexOf('<PunchHandoffQr');
  const before = at === -1 ? '' : modalCode.slice(Math.max(0, at - 900), at);
  if (!/\(!isPhone \|\| qrRequested\)/.test(before)) {
    failures.push('On a phone the QR handoff is no longer gated on a request (!isPhone || qrRequested).');
  }
  if (/setQrRequested\(\s*false\s*\)/.test(modalCode)) {
    failures.push('The phone QR request is reset, which unmounts the QR and cancels its handoff.');
  }
}

if (failures.length > 0) {
  console.error('[attendance] Punch capture paths are not intact:');
  for (const f of failures) console.error(`  ${f}`);
  process.exit(1);
}

console.log(
  `[attendance] Capture paths OK — one QR mount, phone path independent of this device, ` +
    `failures distinguishable, evidence unmixed (react ${reactVersion ?? 'unknown'}, next ${nextVersion ?? 'unknown'}).`,
);
process.exit(0);
