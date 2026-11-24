#!/usr/bin/env node
/**
 * Apex OS — attendance camera mirror verifier.
 *
 * WHY THIS EXISTS
 * ---------------
 * People expect a front camera to behave like a mirror, so the live preview
 * and the still shown straight after capture are flipped horizontally. The
 * photo that is uploaded and stored must NOT be flipped: it is attendance
 * evidence, and any text in the frame has to read correctly.
 *
 * Both halves are easy to break silently. Removing the class restores the
 * "wrong" preview; adding a flip to the canvas in the hook would mirror the
 * evidence itself. Neither is caught by typecheck or the build.
 *
 * Node built-ins only. Reads files, touches nothing else.
 * Exit 0 = preview mirrored, capture untouched. Exit 1 = anything else.
 */

import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CAMERA = 'frontend/components/attendance/AttendanceCamera.tsx';
const HOOK = 'frontend/components/attendance/useAttendanceCamera.ts';

const failures = [];
const read = (rel) => {
  const p = resolve(REPO_ROOT, rel);
  if (!existsSync(p)) {
    failures.push(`Missing ${rel}`);
    return '';
  }
  return readFileSync(p, 'utf8');
};
/** Prose describing a rule must never be read as a breach of it. */
const stripComments = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, '').replace(/\/\/.*$/gm, '');

const camera = stripComments(read(CAMERA));
const hook = stripComments(read(HOOK));

// ── Rule 1: one named mirror class, and it really is a horizontal flip ──────
const classMatch = /MIRROR_PREVIEW_CLASS\s*=\s*['"]([^'"]+)['"]/.exec(camera);
if (!classMatch) {
  failures.push(`${CAMERA} no longer defines MIRROR_PREVIEW_CLASS.`);
} else if (classMatch[1].trim() !== '-scale-x-100') {
  failures.push(
    `MIRROR_PREVIEW_CLASS is "${classMatch[1]}", not "-scale-x-100". The preview must be a ` +
      'horizontal flip, nothing else.',
  );
}

// ── Rule 2: the live video and the post-capture still both carry it ────────
/** The opening tag of the first <tag ...> element, up to its closing '>' or '/>'. */
const openingTag = (src, tag) => {
  const at = src.search(new RegExp(`<${tag}\\b`));
  if (at === -1) return null;
  const end = src.indexOf('>', src.indexOf('className', at));
  return src.slice(at, end + 1);
};
for (const [tag, label] of [
  ['video', 'live preview <video>'],
  ['img', 'post-capture still <img>'],
]) {
  const el = openingTag(camera, tag);
  if (!el) {
    failures.push(`${CAMERA} has no ${label}.`);
  } else if (!/MIRROR_PREVIEW_CLASS|-scale-x-100/.test(el)) {
    failures.push(`The ${label} is no longer mirrored. People see a true image and it feels wrong.`);
  }
}

// ── Rule 3: nothing else in the camera is flipped ───────────────────────────
// Buttons, the error message and any overlay text must read normally.
const flips = (camera.match(/MIRROR_PREVIEW_CLASS\}|-scale-x-100|scaleX\(-1\)/g) ?? []).length;
// One definition string plus the two elements.
if (flips > 3) {
  failures.push(
    `${CAMERA} applies the mirror ${flips - 1} times. Only the <video> and the captured <img> may ` +
      'be flipped; text and buttons must not be.',
  );
}

// ── Rule 4: the captured photo is drawn unflipped ───────────────────────────
// The stored image comes from drawImage on a canvas in the hook. Any transform
// there would mirror the evidence itself.
if (!/ctx\.drawImage\(video,\s*0,\s*0,\s*canvas\.width,\s*canvas\.height\)/.test(hook)) {
  failures.push(
    `${HOOK} no longer draws the raw frame with ctx.drawImage(video, 0, 0, canvas.width, canvas.height). ` +
      'Check the capture still produces a true, unmirrored image.',
  );
}
for (const [pattern, what] of [
  [/\.scale\s*\(\s*-1/, 'ctx.scale(-1, …)'],
  [/\.setTransform\s*\(\s*-1/, 'ctx.setTransform(-1, …)'],
  [/\.transform\s*\(\s*-1/, 'ctx.transform(-1, …)'],
  [/scaleX\(-1\)|-scale-x-100/, 'a CSS flip'],
]) {
  if (pattern.test(hook)) {
    failures.push(`${HOOK} applies ${what}. The stored photo is evidence and must stay unmirrored.`);
  }
}

if (failures.length > 0) {
  console.error('[attendance] Camera mirror rule broken:');
  for (const f of failures) console.error(`  ${f}`);
  process.exit(1);
}

console.log('[attendance] Camera mirror OK — preview and still mirrored, stored photo drawn unflipped.');
process.exit(0);
