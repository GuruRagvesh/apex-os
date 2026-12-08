// Pixel-diff: the owner's HTML design vs the built page's dev-only fixture route,
// at the five widths of the build rules (1680, 1280, 1024, 820, 390).
//
//   node scripts/frontend/pixel-diff.mjs \
//     --design=docs/design/work-productivity/wp-tickets.html \
//     --page=http://localhost:3000/dev/wp-fixture/tickets \
//     [--widths=1680,1280,1024,820,390] [--design-crop-left=240] [--page-crop-left=0] \
//     [--height=5000] [--wait=1500] [--out=<dir>]
//
// For each width it takes a screenshot of both with headless Chrome (device
// scale 1, scrollbars hidden, reduced motion off, the same wait for animations
// to settle), crops the design's stand-in sidebar (--design-crop-left, in CSS
// px) so only the content area is compared, and writes three PNGs per width:
// design, page and diff (changed pixels in red over a faded page). It prints
// the share of changed pixels per width. Nothing is masked: list and explain
// every visible difference in the PR instead.
//
// Exit code 1 when any width is at or over --max (default 2, in percent).
// CHROME_PATH overrides the Chrome binary. Fixture routes need no sign-in.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { PNG } = require('pngjs');

const arg = (name, fallback) => {
  const hit = process.argv.slice(2).find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

const DESIGN = arg('design');
const PAGE = arg('page');
const WIDTHS = arg('widths', '1680,1280,1024,820,390').split(',').map(Number);
const DESIGN_CROP = Number(arg('design-crop-left', '0'));
const PAGE_CROP = Number(arg('page-crop-left', '0'));
const HEIGHT = Number(arg('height', '5000'));
const WAIT = Number(arg('wait', '1500'));
const MAX = Number(arg('max', '2'));
const OUT = arg('out', fs.mkdtempSync(path.join(os.tmpdir(), 'pixel-diff-')));
// A channel difference at or under this (0-255) counts as the same pixel (anti-aliasing).
const TOLERANCE = Number(arg('tolerance', '24'));

const CHROME = process.env.CHROME_PATH
  ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => fs.existsSync(p));

if (!DESIGN || !PAGE) {
  console.error('Usage: --design=<html file or URL> --page=<fixture URL> (see the header of this file).');
  process.exit(2);
}
if (!CHROME) {
  console.error('Chrome not found; set CHROME_PATH.');
  process.exit(2);
}

const toUrl = (target) => (/^https?:|^file:/.test(target) ? target : pathToFileURL(path.resolve(target)).href);

function shoot(url, width, file) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pixel-diff-chrome-'));
  const res = spawnSync(CHROME, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--font-render-hinting=none',
    `--user-data-dir=${profile}`,
    `--window-size=${width},${HEIGHT}`,
    `--virtual-time-budget=${WAIT}`,
    `--screenshot=${file}`,
    url,
  ], { encoding: 'utf8', timeout: 120_000 });
  fs.rmSync(profile, { recursive: true, force: true });
  if (!fs.existsSync(file)) throw new Error(`Chrome made no screenshot for ${url} at ${width}px: ${res.stderr || res.error}`);
  return PNG.sync.read(fs.readFileSync(file));
}

/** Copies the image without its first `left` columns. */
function cropLeft(png, left) {
  if (left <= 0) return png;
  const out = new PNG({ width: png.width - left, height: png.height });
  PNG.bitblt(png, out, left, 0, png.width - left, png.height, 0, 0);
  return out;
}

/** Share of pixels that differ (over the larger of the two images) and the diff image. */
function compare(a, b) {
  const width = Math.max(a.width, b.width);
  const height = Math.max(a.height, b.height);
  const diff = new PNG({ width, height });
  let changed = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const inA = x < a.width && y < a.height;
      const inB = x < b.width && y < b.height;
      const ia = (y * a.width + x) * 4;
      const ib = (y * b.width + x) * 4;
      let same = inA && inB;
      if (same) for (let c = 0; c < 3; c++) if (Math.abs(a.data[ia + c] - b.data[ib + c]) > TOLERANCE) same = false;
      if (same) {
        const g = 255 - (255 - (b.data[ib] + b.data[ib + 1] + b.data[ib + 2]) / 3) * 0.25;
        diff.data[o] = diff.data[o + 1] = diff.data[o + 2] = g;
      } else {
        changed++;
        diff.data[o] = 220; diff.data[o + 1] = 40; diff.data[o + 2] = 40;
      }
      diff.data[o + 3] = 255;
    }
  }
  return { percent: (changed / (width * height)) * 100, diff };
}

fs.mkdirSync(OUT, { recursive: true });
let failed = false;
console.log(`design: ${DESIGN}\npage:   ${PAGE}\nout:    ${OUT}\n`);
console.log('width   changed   files');
for (const width of WIDTHS) {
  const d = cropLeft(shoot(toUrl(DESIGN), width, path.join(OUT, `${width}-design-raw.png`)), DESIGN_CROP);
  const p = cropLeft(shoot(PAGE, width, path.join(OUT, `${width}-page-raw.png`)), PAGE_CROP);
  fs.writeFileSync(path.join(OUT, `${width}-design.png`), PNG.sync.write(d));
  fs.writeFileSync(path.join(OUT, `${width}-page.png`), PNG.sync.write(p));
  const { percent, diff } = compare(d, p);
  fs.writeFileSync(path.join(OUT, `${width}-diff.png`), PNG.sync.write(diff));
  if (percent >= MAX) failed = true;
  console.log(`${String(width).padEnd(7)} ${percent.toFixed(2).padStart(6)} %  ${width}-{design,page,diff}.png`);
}
process.exit(failed ? 1 : 0);
