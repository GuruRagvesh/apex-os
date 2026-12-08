// Self-tests for docs-only.mjs (node scripts/ci/docs-only.test.mjs).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { needsFullRun } from './docs-only.mjs';

assert.equal(needsFullRun(['docs/hr-management/PLAN.md', 'README.md', 'frontend/AGENTS.md']), false, 'docs and Markdown only');
assert.equal(needsFullRun(['docs/design/x.png']), false, 'anything under docs/');
assert.equal(needsFullRun(['docs/a.md', 'backend/src/main.ts']), true, 'one code file');
assert.equal(needsFullRun(['.github/workflows/ci.yml']), true, 'workflow change');
assert.equal(needsFullRun(['docs/sales-crm-migration/plan.md']), true, 'document read by unit tests');
assert.equal(needsFullRun(['backend/scripts/sales-crm-migration/README.md']), true, 'README read by unit tests');
assert.equal(needsFullRun(['backend/scripts/other/README.md']), false, 'other READMEs are docs');
assert.equal(needsFullRun(['NOTES.MD']), false, 'Markdown extension in capitals');
assert.equal(needsFullRun([]), true, 'no paths: run everything');
assert.equal(needsFullRun(['', '  ']), true, 'blank lines only: run everything');
assert.equal(needsFullRun(Array.from({ length: 3000 }, (_, i) => `docs/${i}.md`)), true, 'at the API cap: run everything');

const script = fileURLToPath(new URL('./docs-only.mjs', import.meta.url));
const run = (input) => execFileSync(process.execPath, [script], { input }).toString();
assert.equal(run('docs/a.md\nREADME.md\n'), 'code=false\n');
assert.equal(run('docs/a.md\nfrontend/app/page.tsx\n'), 'code=true\n');
assert.equal(run(''), 'code=true\n');
console.log('docs-only: all checks passed');
