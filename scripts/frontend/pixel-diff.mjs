// Pixel-diff: the owner's HTML design vs the built page's dev-only fixture route,
// at the five widths of the build rules (1680, 1280, 1024, 820, 390).
//
//   node scripts/frontend/pixel-diff.mjs \
//     --design=docs/design/work-productivity/wp-tickets.html \
//     --page=http://localhost:3000/dev/wp-fixture/tickets \
//     [--widths=1680,1280,1024,820,390] [--design-crop-left=240] [--page-crop-left=0] [--design-crop-top=0] \
//     [--height=5000] [--wait=1500] [--out=<dir>] [--frame-dir=frontend/public]
//
// For each width it takes a screenshot of both with headless Chrome (device
// scale 1, scrollbars hidden, the same wait for animations to settle;
// prefers-reduced-motion follows the OS setting, so a page must stop its
// animations under it as the design does, or its text antialiasing differs),
// crops the design's stand-in sidebar (--design-crop-left, in CSS px) so
// only the content area is compared, and writes three PNGs per width:
// design, page and diff (changed pixels in red over a faded page). It prints
// the share of changed pixels per width. Nothing is masked: list and explain
// every visible difference in the PR instead.
//
// --design-hide hides elements of a local design file (display:none) before the
// shot, e.g. its stand-in top bar at 390 (`.sb`). Use it instead of
// --design-crop-top when that bar is not a whole number of px tall (the
// Tickets bar is 132.2 px): a whole-px crop leaves everything below it 0.2 px
// off and edges then round to different rows. The hidden copy is written next
// to the design (so relative links still work) and removed afterwards.
//
// --page-hide hides elements of the page the same way, for a design fixture
// route that reads ?hide= (app/dev/wp-fixture): use it only for an approved
// difference that changes the page's height (Team's search row), and run the
// check without it too. The selector goes into the address, before the #view.
//
// --app-font loads the app font (Hyperlegible Sans, from frontend/app/globals.css
// and frontend/public/fonts) into a copy of the design and sets every element to
// it, so a design drawn in another font compares with the page's own font. The
// design file itself is not changed.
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
const PAGE_HIDE = arg('page-hide');
const PAGE = ((p) => {
  if (!p || !PAGE_HIDE) return p;
  const [base, hash] = p.split('#');
  return `${base}${base.includes('?') ? '&' : '?'}hide=${encodeURIComponent(PAGE_HIDE)}${hash ? `#${hash}` : ''}`;
})(arg('page'));
const WIDTHS = arg('widths', '1680,1280,1024,820,390').split(',').map(Number);
const DESIGN_CROP = Number(arg('design-crop-left', '0'));
const PAGE_CROP = Number(arg('page-crop-left', '0'));
// At 720px and below the design shows its sidebar as a bar across the top; this drops it.
const DESIGN_CROP_TOP = Number(arg('design-crop-top', '0'));
const DESIGN_HIDE = arg('design-hide');
const HEIGHT = Number(arg('height', '5000'));
const WAIT = Number(arg('wait', '1500'));
const MAX = Number(arg('max', '2'));
const OUT = arg('out', fs.mkdtempSync(path.join(os.tmpdir(), 'pixel-diff-')));
// A channel difference at or under this (0-255) counts as the same pixel (anti-aliasing).
const TOLERANCE = Number(arg('tolerance', '24'));
// Below 500px only: a folder the page's own server serves at its root (e.g. frontend/public).
const FRAME_DIR = arg('frame-dir');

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

/** Headless Chrome will not make a window narrower than this; it lays the page out wider and crops. */
const MIN_WINDOW = 500;

/**
 * Below MIN_WINDOW the page is loaded in an iframe of exactly `width` CSS px
 * inside a wider window, and the shot is cropped back to `width`, so the page
 * really lays out at that width (media queries included).
 */
function shoot(url, width, file) {
  if (width >= MIN_WINDOW) return shootWindow(url, width, file);
  const name = `pixel-diff-frame-${width}-${path.basename(file, '.png')}.html`;
  const html = `<!doctype html><html><body style="margin:0;background:#fff"><iframe src="${url}" scrolling="no" style="border:0;display:block;width:${width}px;height:${HEIGHT}px"></iframe></body></html>`;
  // A dev server refuses its dev assets to other origins, so an http page is
  // framed from a wrapper that the same server serves (--frame-dir = its public/ folder).
  let wrapperUrl;
  if (/^https?:/.test(url)) {
    if (!FRAME_DIR) throw new Error(`--frame-dir is needed below ${MIN_WINDOW}px for ${url}`);
    fs.writeFileSync(path.join(FRAME_DIR, name), html);
    wrapperUrl = `${new URL(url).origin}/${name}`;
  } else {
    fs.writeFileSync(path.join(OUT, name), html);
    wrapperUrl = pathToFileURL(path.join(OUT, name)).href;
  }
  const wide = shootWindow(wrapperUrl, MIN_WINDOW, file);
  if (/^https?:/.test(url)) fs.rmSync(path.join(FRAME_DIR, name), { force: true });
  const out = new PNG({ width, height: wide.height });
  PNG.bitblt(wide, out, 0, 0, width, wide.height, 0, 0);
  fs.writeFileSync(file, PNG.sync.write(out));
  return out;
}

function shootWindow(url, width, file) {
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

/** Copies the image without its first `top` rows. */
function cropTop(png, top) {
  if (top <= 0) return png;
  const out = new PNG({ width: png.width, height: png.height - top });
  PNG.bitblt(png, out, 0, top, png.width, png.height - top, 0, 0);
  return out;
}

/**
 * Copies the image without its last `rows` rows. Used on the page shot when the
 * design's top is cropped: both shots are --height tall, so after the crop the
 * design is `rows` shorter and the page's last rows would have nothing to be
 * compared with (they would all count as changed).
 */
function cropBottom(png, rows) {
  if (rows <= 0) return png;
  const out = new PNG({ width: png.width, height: png.height - rows });
  PNG.bitblt(png, out, 0, 0, png.width, png.height - rows, 0, 0);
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

/**
 * The app font, for --app-font: the Hyperlegible Sans @font-face rules of
 * frontend/app/globals.css, with their /fonts/... URLs pointed at the files in
 * frontend/public, then every element of the design set to it. The app sets every
 * element to var(--font-sans) the same way (owner, 15 Dec 2026: one font
 * everywhere; the design files are not edited, the font is swapped at compare time).
 */
function appFontStyle() {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', 'frontend');
  const css = fs.readFileSync(path.join(root, 'app', 'globals.css'), 'utf8');
  const faces = (css.match(/@font-face\s*\{[^}]*\}/g) ?? []).filter((r) => /Hyperlegible Sans/.test(r));
  if (!faces.length) throw new Error('No Hyperlegible Sans @font-face in frontend/app/globals.css');
  const local = faces.map((r) => r.replace(/url\('(\/fonts\/[^']+)'\)/g, (_, p) => `url('${pathToFileURL(path.join(root, 'public', p)).href}')`));
  return `${local.join('')}*{font-family:'Hyperlegible Sans',Arial,sans-serif!important}`;
}

fs.mkdirSync(OUT, { recursive: true });
const APP_FONT = process.argv.includes('--app-font');
let designTarget = DESIGN;
let designHash = '';
let hiddenCopy;
if (DESIGN_HIDE || APP_FONT) {
  if (/^https?:|^file:/.test(DESIGN)) {
    console.error('--design-hide and --app-font need the design as a local file path.');
    process.exit(2);
  }
  // A fragment (e.g. docs/x.html#gaps) is kept: the copy is opened with the same hash.
  const [file, hash] = DESIGN.split('#');
  designHash = hash ? `#${hash}` : '';
  hiddenCopy = path.join(path.dirname(path.resolve(file)), `.pixel-diff-${process.pid}.html`);
  const style = `<style>${DESIGN_HIDE ? `${DESIGN_HIDE}{display:none!important}` : ''}${APP_FONT ? appFontStyle() : ''}</style>`;
  const html = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(hiddenCopy, html.includes('</head>') ? html.replace('</head>', `${style}</head>`) : style + html);
  designTarget = hiddenCopy;
  process.on('exit', () => fs.rmSync(hiddenCopy, { force: true }));
}
let failed = false;
console.log(`design: ${DESIGN}${DESIGN_HIDE ? ` (hidden: ${DESIGN_HIDE})` : ''}${PAGE_HIDE ? ` (page hidden: ${PAGE_HIDE})` : ''}${APP_FONT ? ' (app font)' : ''}\npage:   ${PAGE}\nout:    ${OUT}\n`);
console.log('width   changed   files');
for (const width of WIDTHS) {
  const d = cropTop(cropLeft(shoot(toUrl(designTarget) + designHash, width, path.join(OUT, `${width}-design-raw.png`)), DESIGN_CROP), DESIGN_CROP_TOP);
  const p = cropBottom(cropLeft(shoot(PAGE, width, path.join(OUT, `${width}-page-raw.png`)), PAGE_CROP), DESIGN_CROP_TOP);
  fs.writeFileSync(path.join(OUT, `${width}-design.png`), PNG.sync.write(d));
  fs.writeFileSync(path.join(OUT, `${width}-page.png`), PNG.sync.write(p));
  const { percent, diff } = compare(d, p);
  fs.writeFileSync(path.join(OUT, `${width}-diff.png`), PNG.sync.write(diff));
  if (percent >= MAX) failed = true;
  console.log(`${String(width).padEnd(7)} ${percent.toFixed(2).padStart(6)} %  ${width}-{design,page,diff}.png`);
}
process.exit(failed ? 1 : 0);
