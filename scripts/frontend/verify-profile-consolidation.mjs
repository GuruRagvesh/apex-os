#!/usr/bin/env node
/**
 * Apex OS — employee profile surface verifier.
 *
 * WHY THIS EXISTS
 *
 * The frontend has no test runner. The decidable logic lives in
 * platforms/core/users/profiles/shared/profile-fields.ts and is exercised from
 * the backend suite; what cannot be reached that way is the shape of the React
 * shells — and the whole complaint here was about shape, not logic.
 *
 * Management reported "the pencil does not work". It worked perfectly. It
 * opened a dialog that writes role, department and HR authority, under a label
 * that said "Edit user" — so somebody clicked it to fix a joining date and
 * found nothing they were looking for. The second surface, the real profile,
 * rendered that joining date blank because it fed an ISO instant to an
 * <input type="date">.
 *
 * Seven rules:
 *
 *  1. ONE AUTHORITATIVE PROFILE. /users/[id]/profile. Edit is the same screen
 *     with ?edit=1, not a second profile.
 *
 *  2. THE AUTHORITY DIALOG IS NOT CALLED EDIT. It changes what somebody may
 *     do; it must say so.
 *
 *  3. THE EDIT FORM IS SEEDED THROUGH THE NORMALISER. A raw { ...profile } is
 *     the blank-date bug.
 *
 *  4. A PROFILE SAVE CANNOT CARRY AUTHORITY. Stripped at the boundary, not
 *     left to the server's allow-list.
 *
 *  5. LAST WORKING DATE IS VISIBLE, and blank reads as employed.
 *
 *  6. NO DEAD FORM STATE. A field carried but never rendered or sent is how a
 *     dialog comes to look like it does more than it does.
 *
 *  7. ROUTES STAY THIN. The screens live in the slice, not in app/.
 *
 * Node built-ins only. Reads files, touches nothing else.
 * Exit 0 = all seven hold. Exit 1 = anything else.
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

const LIST = read('platforms/core/users/administration/frontend/screens/UsersScreen.tsx');
const PROFILE = read('platforms/core/users/profiles/frontend/screens/UserProfileScreen.tsx');
const SHARED = read('platforms/core/users/profiles/shared/profile-fields.ts');
const ROUTE_LIST = read('frontend/app/(dashboard)/(platform)/users/page.tsx');
const ROUTE_PROFILE = read('frontend/app/(dashboard)/(platform)/users/[id]/profile/page.tsx');

/** Comments legitimately discuss the things the code must not do. */
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const LIST_CODE = strip(LIST);
const PROFILE_CODE = strip(PROFILE);

// ── 1. One authoritative profile ────────────────────────────────────────────
check(
  '1a. The list links View Profile to the profile route',
  // The plain profile push, i.e. the one WITHOUT the edit intent. Matching a
  // closing quote here would have depended on the literal being a string
  // rather than a template, which is not the property that matters.
  /\/users\/\$\{u\.id\}\/profile`/.test(LIST_CODE),
  'View Profile must open /users/[id]/profile.',
);
check(
  '1b. Edit opens THAT SAME screen with the edit intent',
  /\/users\/\$\{u\.id\}\/profile\?edit=1/.test(LIST_CODE),
  'Edit must be the same profile screen, not a second one.',
);
check(
  '1c. The profile screen honours the edit intent',
  /wantsEditMode\(/.test(PROFILE_CODE) && /searchParams\.get\('edit'\)/.test(PROFILE_CODE),
  'Arriving with ?edit=1 must open edit mode.',
);
check(
  '1d. ...but only for somebody who may actually edit',
  /wantsEditMode[\s\S]{0,400}canEditAll \|\| isOwnProfile/.test(PROFILE_CODE),
  'A URL must not grant editing to a viewer who lacks it.',
);

// ── 2. The authority dialog is not called Edit ──────────────────────────────
check(
  '2a. No control in the list is labelled "Edit user"',
  !/title="Edit user"/.test(LIST_CODE) && !/>Edit User</.test(LIST_CODE),
  'That label on an authority dialog is the original complaint.',
);
check(
  '2b. The authority dialog names what it changes',
  /Role &amp; access|Role & access/.test(LIST) &&
    /role, department or HR authority/i.test(LIST),
  'It writes role, department and HR authority and must say so.',
);
check(
  '2c. The two actions carry different icons',
  /ShieldCheck size=/.test(LIST_CODE) && /SquarePen size=/.test(LIST_CODE),
  'Identical icons for authority and profile editing invite the same mistake.',
);

// ── 3. The edit form is seeded through the normaliser ───────────────────────
check(
  '3a. seedEditForm is used, and a raw profile spread is not',
  /setFormData\(seedEditForm\(profile\)\)/.test(PROFILE_CODE) &&
    !/setFormData\(\{ \.\.\.profile \}\)/.test(PROFILE_CODE),
  'A raw { ...profile } feeds an ISO instant to <input type="date">, which renders blank.',
);
check(
  '3b. Date fields are displayed through the formatter',
  /formatProfileDate\(/.test(PROFILE_CODE),
  'A raw ISO instant must never reach the screen.',
);

// ── 4. A profile save cannot carry authority ────────────────────────────────
check(
  '4a. The save strips authority at the boundary',
  /withoutAuthorityFields\(formData\)/.test(PROFILE_CODE),
  'The form seeds from the whole profile, so roleId and isHR are in formData.',
);
check(
  '4b. The profile screen never posts an authority field directly',
  !/updateMutation\.mutate\(\{[\s\S]{0,200}(roleId|isHR|isAttendanceDataOperator)/.test(PROFILE_CODE),
  'Authority changes belong to the separately authorised dialog.',
);

// ── 5. Last working date ────────────────────────────────────────────────────
check(
  '5a. The profile shows a last working date in BOTH modes',
  // Counting occurrences, not just presence. A single check passed while the
  // read-mode label had been renamed away, because the edit-mode <Field> still
  // carried one -- so the value was invisible to everybody not editing, which
  // is almost everybody.
  /lastWorkingDate/.test(PROFILE_CODE) &&
    (PROFILE.match(/Last Working Date/g) ?? []).length >= 2,
  'The field must be labelled in the read view and the edit view; it exists on ' +
    'the server and was never exposed at all.',
);
check(
  '5b. Blank reads as employed, not as missing data',
  /describeLastWorkingDate\(/.test(PROFILE_CODE) &&
    /Currently employed/.test(SHARED),
  '"Not set" beside a leaving date reads as data somebody forgot to fill in.',
);

// ── 5c. Employment dates are HR's statement, not self-service ───────────────
check(
  '5c. Employment dates are gated on canEditAll, never on owning the profile',
  /readOnly=\{!mayEditEmploymentFacts\(canEditAll\)\}/.test(PROFILE_CODE) &&
    /editMode && mayEditEmploymentFacts\(canEditAll\)/.test(PROFILE_CODE),
  'Owning a profile lets somebody fix their phone number; it must not let them ' +
    'decide when they joined the company. From Stage 3 these dates drive ' +
    'attendance eligibility and leave accrual.',
);
check(
  '5d. Employment dates are never gated on isOwnProfile',
  !/(joiningDate|lastWorkingDate)[\s\S]{0,200}isOwnProfile/.test(PROFILE_CODE),
  'isOwnProfile must play no part in whether an employment date is editable.',
);
check(
  '5e. An edit deep-link lands a self-editor where they can actually edit',
  /setActiveTab\(editLandingTab\(canEditAll\)\)/.test(PROFILE_CODE),
  'Sending an employee to a wholly read-only tab in "edit mode" reads as broken.',
);
check(
  '5f. The read-only employment section explains itself',
  // Checks the JSX USAGE, not the identifier. Testing for the name anywhere in
  // the file was satisfied by the import line alone -- a mutation that emptied
  // the rendered note survived, leaving employees a read-only section with no
  // explanation of why.
  /\{EMPLOYMENT_READ_ONLY_NOTE\}/.test(PROFILE_CODE) &&
    /maintained by HR/.test(SHARED),
  'An explanation, not a row of disabled inputs claiming a permission problem.',
);

// ── 6. No dead form state ───────────────────────────────────────────────────
const editFormDecl = LIST_CODE.match(/const \[editForm, setEditForm\] = useState\(\{([^}]*)\}\)/);
const editFormKeys = editFormDecl
  ? [...editFormDecl[1].matchAll(/(\w+)\s*:/g)].map((m) => m[1])
  : [];
const submitPayload = LIST_CODE.match(/editMutation\.mutate\(\{[\s\S]*?\}\)/)?.[0] ?? '';
for (const key of editFormKeys) {
  check(
    `6. Authority form field "${key}" is actually submitted`,
    submitPayload.includes(key),
    'A field carried but never sent makes the dialog look like it does more than it does.',
  );
}
check(
  '6b. The authority form carries no field it cannot write',
  editFormKeys.length > 0 && !editFormKeys.includes('isActive'),
  'isActive was dead here; activation has its own backup-first flow.',
);

// ── 7. Routes stay thin ─────────────────────────────────────────────────────
check(
  '7a. The users route is a thin adapter',
  ROUTE_LIST.includes('UsersScreen') && ROUTE_LIST.length < 900,
  'Screens belong in the slice, not in app/.',
);
check(
  '7b. The profile route is a thin adapter',
  ROUTE_PROFILE.includes('UserProfileScreen') && ROUTE_PROFILE.length < 900,
  'Screens belong in the slice, not in app/.',
);

// ── Report ──────────────────────────────────────────────────────────────────
if (failures.length === 0) {
  console.log(`Employee profile surface: ${checked.length} checks passed.`);
  process.exit(0);
}
console.error(`Employee profile surface: ${failures.length} of ${checked.length} checks FAILED.\n`);
for (const f of failures) console.error(`  ✗ ${f}\n`);
process.exit(1);
