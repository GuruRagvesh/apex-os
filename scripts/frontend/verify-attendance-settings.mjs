#!/usr/bin/env node
/**
 * Apex OS — Attendance Settings surface verifier.
 *
 * WHY THIS EXISTS
 * ---------------
 * The frontend has no test runner. The treatment logic lives in
 * settings-presentation.ts and is exercised from the backend suite; what cannot
 * be reached that way is the shape of the React shell — and the guarantees this
 * screen rests on are mostly properties of that shell.
 *
 * A settings page for payroll-adjacent configuration is the one screen where a
 * control that looks real but is not, or a control that is real but should not
 * be there, does the most damage. Eight rules:
 *
 *  1. THE CONSOLE STAYS AT TWO TABS. Settings is an action for HR, never a
 *     third everyday tab, and never visible to somebody who cannot use it.
 *
 *  2. NO DISABLED TOGGLES FOR DEAD FIELDS. A greyed-out switch says "you lack
 *     permission for this real setting". For faceCaptureRequired and
 *     locationCaptureRequired that is false: they control nothing at all.
 *
 *  3. NO IMPLEMENTATION FIELD NAMES ON SCREEN. HR reads about photo evidence,
 *     not about a column. A field name invites somebody to believe changing it
 *     would do something.
 *
 *  4. THIS SCREEN CANNOT TOUCH IDENTITY. No isHR, no roleId, anywhere.
 *
 *  5. NO POLICY MUTATION IN THIS SLICE. A control that cannot save is its own
 *     kind of lie, and policy editing has a lifecycle that is not a Save button.
 *
 *  6. FINANCE RECIPIENTS GO TO THE PAYROLL ENDPOINT. One value, one writer.
 *
 *  7. NO SECOND SOURCE OF TRUTH. The screen renders the server's snapshot; it
 *     does not assemble its own view of configuration.
 *
 *  8. NO NOTIFICATION CONTROLS. Deferred until real attendance events exist;
 *     a toggle for an event that never fires is a lie with a checkbox.
 *
 * Node built-ins only. Reads files, touches nothing else.
 * Exit 0 = all eight hold. Exit 1 = anything else.
 */

import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const failures = [];
const checked = [];

const read = (rel) => {
  const path = resolve(root, rel);
  if (!existsSync(path)) {
    failures.push(`MISSING FILE: ${rel}`);
    return '';
  }
  return readFileSync(path, 'utf8');
};

const check = (label, condition, detail) => {
  checked.push(label);
  if (!condition) failures.push(`${label}\n    ${detail}`);
};

const CONSOLE = read('frontend/components/attendance/AttendanceConsole.tsx');
const SETTINGS = read('frontend/components/attendance/AttendanceSettings.tsx');
const PRESENT = read('frontend/components/attendance/settings-presentation.ts');
const API = read('frontend/components/attendance/settings-api.ts');
const PAGE = read('frontend/app/(dashboard)/attendance/settings/page.tsx');

/** Comments legitimately discuss the things the code must not do. */
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const SURFACE = strip([SETTINGS, PRESENT, API, PAGE].join('\n'));

// ── 1. Two tabs, Settings is an HR action ───────────────────────────────────
const tabKeys = CONSOLE.match(/const TAB_LABEL = \{([\s\S]*?)\} as const;/);
check(
  '1a. The console still declares exactly two tabs',
  tabKeys && (tabKeys[1].match(/^\s*\w+:/gm) ?? []).length === 2,
  'Settings must not become a third entry in TAB_LABEL.',
);
check(
  '1b. Settings is a link to its own route',
  /<Link[\s\S]{0,300}\/attendance\/settings/.test(CONSOLE),
  'The console must link to the settings route.',
);
check(
  '1c. Settings is gated to HR in the console',
  /isHrOrAdmin\(user as any\)[\s\S]{0,300}\/attendance\/settings/.test(CONSOLE),
  'Rendering it to everybody would advertise a screen they cannot open.',
);
check(
  '1d. The settings route is a thin adapter',
  PAGE.includes('AttendanceSettings') && PAGE.length < 900,
  'app/(dashboard)/attendance/settings/page.tsx should render the component and nothing else.',
);

// ── 2. No disabled toggles for dead fields ──────────────────────────────────
check(
  '2a. NOT_CONFIGURABLE never renders an input',
  !/NOT_CONFIGURABLE[\s\S]{0,400}<input/.test(SETTINGS),
  'A greyed-out switch claims a permission problem where none exists.',
);
check(
  '2b. There is no disabled form control anywhere on this screen',
  !/<input[^>]*\sdisabled/.test(SETTINGS) && !/<button[^>]*\sdisabled[^>]*>\s*(On|Off)/.test(SETTINGS),
  'Nothing on this screen should look like a control somebody lacks rights to use.',
);
check(
  '2c. The three treatments carry distinct badges',
  /'Not configurable yet'/.test(PRESENT) && /'System protected'/.test(PRESENT) &&
    /EDITABLE: \{ badge: null/.test(PRESENT),
  'A real control, a locked row and an explanation must not look alike.',
);

// ── 3. No implementation field names on screen ──────────────────────────────
for (const debris of ['faceCaptureRequired', 'locationCaptureRequired', 'isAttendanceDataOperator']) {
  check(
    `3. ${debris} never reaches the rendered surface`,
    !strip(SETTINGS).includes(debris),
    'HR reads business concepts; a column name invites a false belief about what changing it does.',
  );
}
check(
  '3d. The capture concepts are described without naming columns',
  !/faceCaptureRequired|locationCaptureRequired/.test(
    PRESENT.slice(PRESENT.indexOf('CAPTURE_CONCEPTS'), PRESENT.indexOf('CAPTURE_EXPLANATION') + 400),
  ),
  'The concepts block must be free of implementation names.',
);

// ── 4. Cannot touch identity ────────────────────────────────────────────────
check(
  '4. No isHR or roleId write anywhere on the settings surface',
  !/isHR\s*[:=]\s*(true|false)/.test(SURFACE) && !/roleId/.test(SURFACE),
  'A settings screen that can grant the authority to use it is an escalation path.',
);

// ── 5. No policy mutation in this slice ─────────────────────────────────────
check(
  '5. Policy changes go through the lifecycle, never a bare save',
  // This rule used to forbid policy mutation outright, because the lifecycle
  // did not exist yet. It does now. The ORIGINAL INTENT survives unchanged: a
  // Save button that writes straight to the active policy would bypass
  // drafting, approval, the effective date and the second pair of eyes.
  !/updatePolicy\(|savePolicy\(|putPolicy\(/.test(SURFACE) &&
    !/api\.(post|patch|put)\(`?\$\{?BASE\}?\/policy'?`?,/.test(API),
  'A policy write must address a draft, an approval or an activation -- never ' +
    'the policy itself.',
);

// ── 6. One writer for Finance recipients ────────────────────────────────────
check(
  '6a. Recipients are written to the payroll endpoint',
  /api\.post\('\/attendance\/payroll\/recipient'/.test(API),
  'The payroll module owns that AppSetting and its validation.',
);
check(
  '6b. No settings-owned recipient write exists',
  !/settings\/[a-z-]*recipient/.test(API),
  'Two writers for one value eventually disagree about what is valid.',
);

// ── 7. The screen renders the server's snapshot ─────────────────────────────
check(
  '7a. The page is driven by the overview read',
  // The client composes `${BASE}/overview`, so the property to check is that
  // the base names the settings module and the overview call exists -- not
  // that a full literal path appears somewhere.
  /const BASE = '\/attendance\/settings'/.test(API) &&
    /api\.get\(`\$\{BASE\}\/overview`\)/.test(API) &&
    SETTINGS.includes('getOverview'),
  'One curated read, not eight domain APIs assembled client-side.',
);
check(
  '7b. Field treatment comes from the server class, not from the component',
  /treatmentFor|renderableFields/.test(SETTINGS) &&
    !/class\s*===\s*'HR_EDITABLE'/.test(SETTINGS),
  'A component deciding editability would drift from the server that classifies it.',
);

// ── 9. Capabilities come from the server, and are cached per viewer ─────────
const POLICY_PRESENTATION = read('frontend/components/attendance/policy-presentation.ts');

check(
  '9a. Every settings cache key carries the viewer',
  // These responses now include `actions` -- what THIS person may do. A shared
  // key would hand one user's capabilities to the next in the same tab.
  /settingsKeys/.test(API) &&
    !/queryKey: \['attendance-settings-overview'\]/.test(SETTINGS),
  'A cache key without the viewer serves one user the capabilities of another.',
);
check(
  '9b. Lifecycle authority is not re-derived in the browser',
  // STRIPPED FIRST. The doc comment in that file quotes the very expression it
  // is warning against, and an unstripped scan flagged the warning as the
  // offence.
  !/createdById\s*!==/.test(strip(POLICY_PRESENTATION)) &&
    !/role\s*===\s*'ADMIN'/.test(strip(POLICY_PRESENTATION)),
  'The server decides who may activate; React only renders the answer.',
);
check(
  '9c. Absent capabilities mean none',
  /NO_ACTIONS/.test(POLICY_PRESENTATION) &&
    /canActivate: false/.test(POLICY_PRESENTATION),
  'A response without actions must not be read as permission.',
);
check(
  '9d. A blocked activation replaces the control rather than disabling it',
  !/disabled[^>]*Activate/i.test(SETTINGS),
  'A greyed-out Activate reads as a permission problem the reader might solve.',
);

// ── 10. The lifecycle console obeys the same rules ──────────────────────────
const LIFECYCLE = read('frontend/components/attendance/PolicyLifecycle.tsx');
const LIFECYCLE_CODE = strip(LIFECYCLE);

check(
  '10a. Lifecycle controls are rendered from server capabilities',
  /actions\.canEdit/.test(LIFECYCLE_CODE) &&
    /controls\.showApprove/.test(LIFECYCLE_CODE) &&
    /controls\.showActivate/.test(LIFECYCLE_CODE),
  'A control must appear only where the server said it may.',
);
check(
  '10b. Authority is NOT re-derived in the lifecycle console',
  !/role\s*===/.test(LIFECYCLE_CODE) &&
    !/isHR/.test(LIFECYCLE_CODE) &&
    !/createdById/.test(LIFECYCLE_CODE),
  'The second copy of an authority rule is the one nobody tests.',
);
check(
  '10c. No disabled Activate for a blocked state',
  // The explanation replaces the button. A greyed-out control reads as a
  // permission problem the reader might solve.
  !/showActivate[\s\S]{0,200}disabled=\{!/.test(LIFECYCLE_CODE),
  'A blocked activation is explained, never disabled.',
);
check(
  '10d. A rejected save never reports success',
  // The API refuses a misspelt field rather than dropping it; the point is
  // lost if the screen then says "Saved".
  /setNotice\(null\)/.test(LIFECYCLE_CODE) && /isStaleError/.test(LIFECYCLE_CODE),
  'A failed mutation must clear any success notice.',
);
check(
  '10e. Capability data waits for the viewer',
  /identityResolved/.test(LIFECYCLE_CODE) &&
    /enabled: identityResolved/.test(LIFECYCLE_CODE),
  'Old capabilities must not render during an account switch.',
);
check(
  '10f. Writes address a draft, never the active policy',
  /updatePolicyDraft\(/.test(LIFECYCLE_CODE) && !/updatePolicy\(/.test(LIFECYCLE_CODE),
  'Editing the active policy in place would bypass drafting and approval.',
);

// ── 8. No notification controls ─────────────────────────────────────────────
check(
  '8. No notification toggles are offered',
  !/notification/i.test(strip(SETTINGS)) && !/NOTIFICATIONS/.test(PRESENT),
  'Deferred until real attendance events exist; a toggle for an event that never fires is a lie with a checkbox.',
);

// ── Report ──────────────────────────────────────────────────────────────────
if (failures.length > 0) {
  console.error('\n[attendance-settings] FAILED\n');
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`  ${failures.length} of ${checked.length} checks failed.\n`);
  process.exit(1);
}
console.log(`[attendance-settings] OK — ${checked.length} checks passed.`);
