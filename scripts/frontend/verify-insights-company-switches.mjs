#!/usr/bin/env node
/**
 * Insights dashboard 09 (Company today): "Not switched on yet" verifier.
 *
 * The frontend has no test runner, so, like the other verify-*.mjs scripts,
 * this checks the guarantee without adding one:
 *
 *  1. The shared NotSwitchedOn card body really renders the line
 *     "Not switched on yet" (the component is transpiled with TypeScript and
 *     rendered with react-dom/server; lucide icons are stubbed).
 *  2. Each of the six number tiles takes its value and small line through the
 *     switch-aware helpers for its own source, so a number whose dashboard is
 *     switched off shows the dash and "Not switched on yet".
 *  3. Every card whose source sent nothing goes through the switch-aware
 *     `missing(...)` (or NotSwitchedOn), never straight to the failure text.
 *  4. The department table names the columns whose dashboard is switched off.
 *
 * Exit 0 when all hold, 1 otherwise.
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const insights = join(root, 'frontend', 'components', 'insights');
const frontendRequire = createRequire(join(root, 'frontend', 'package.json'));
const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
};

// 1. Render the shared piece.
const ts = createRequire(join(root, 'package.json'))('typescript');
const notesSource = readFileSync(join(insights, 'insights-notes.tsx'), 'utf8');
let js = ts.transpileModule(notesSource, {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const jsxRuntime = pathToFileURL(frontendRequire.resolve('react/jsx-runtime')).href;
js = js
  .replace(/from ['"]react\/jsx-runtime['"]/g, `from '${jsxRuntime}'`)
  .replace(/import \{([^}]*)\} from ['"]lucide-react['"];?/, (_, names) =>
    names
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean)
      .map((n) => `const ${n} = () => null;`)
      .join('\n'),
  );
const dir = mkdtempSync(join(tmpdir(), 'insights-verify-'));
try {
  const file = join(dir, 'insights-notes.mjs');
  writeFileSync(file, js);
  const notes = await import(pathToFileURL(file).href);
  const React = frontendRequire('react');
  const { renderToStaticMarkup } = frontendRequire('react-dom/server');
  check(notes.NOT_SWITCHED_ON === 'Not switched on yet', 'NOT_SWITCHED_ON must be "Not switched on yet"');
  const html = renderToStaticMarkup(React.createElement(notes.NotSwitchedOn));
  check(html.includes('Not switched on yet'), `NotSwitchedOn must render "Not switched on yet"; rendered: ${html}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// 2-4. The company page uses the switch-aware helpers everywhere.
const screen = readFileSync(join(insights, 'company', 'company-today-screen.tsx'), 'utf8');
const tiles = {
  inToday: 'attendance',
  onLeaveToday: 'leave',
  ticketsOverdue: 'tickets',
  projectsBehind: 'projects',
  joinedLeft: 'people',
  waitingForDecision: 'dataHealth',
};
for (const [word, source] of Object.entries(tiles)) {
  const line = screen.split('\n').find((l) => l.includes('<NumberTile') && l.includes(`{...W.${word}}`));
  check(!!line, `tile ${word} not found`);
  if (!line) continue;
  check(line.includes(`value={value('${source}',`), `tile ${word} must show the dash when "${source}" is switched off`);
  check(line.includes(`sentence={sentence('${source}',`), `tile ${word} must say "Not switched on yet" when "${source}" is switched off`);
}
check(!/<Missing text=\{SOURCE_FAILED\} \/>;/.test(screen.replace(/switchedOff\) \? <NotSwitchedOn \/> : <Missing text=\{SOURCE_FAILED\} \/>/g, '')),
  'a card goes straight to the failure text without checking the switch');
for (const source of ['attendance', 'dataHealth', 'tickets', 'projects']) {
  check(screen.includes(`missing('${source}'`), `cards from "${source}" must use missing('${source}')`);
}
check(screen.includes('<NotSwitchedOn />'), 'the department card must show NotSwitchedOn when all its sources are off');
check(/\{NOT_SWITCHED_ON\}: \{off\.map/.test(screen), 'the department table must name the switched-off columns');

if (failures.length) {
  console.error('verify-insights-company-switches: FAIL');
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('verify-insights-company-switches: PASS');
