// Local only: start the backend without rebuilding everything (29 Dec 2026).
// `nest start` deletes the last build and compiles all files again; this keeps it and compiles only what changed.
//   node scripts/start-local.cjs --build   build only; safe while the backend is running
//   node scripts/start-local.cjs           build, then run (used by "backend-steady" in .claude/launch.json)
const { spawnSync } = require('node:child_process');
const { existsSync, rmSync } = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
process.chdir(root);
const main = path.join(root, 'dist', 'main.js');
// tsconfig.local.json leaves out test files, so a half-written test never stops the app from starting.
// The compiler skips unchanged files, so a missing build with a leftover record would never be rebuilt.
if (!existsSync(main)) rmSync(path.join(root, 'dist', '.tsbuildinfo-local'), { force: true });

const started = Date.now();
const built = spawnSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', 'tsconfig.local.json'], { stdio: 'inherit' });
if (built.status !== 0) {
  console.error('Build failed, so the backend was not started.');
  process.exit(built.status || 1);
}
console.log(`Build ready in ${Math.round((Date.now() - started) / 1000)}s`);
if (!process.argv.includes('--build')) {
  process.setSourceMapsEnabled(true);
  require(main);
}
