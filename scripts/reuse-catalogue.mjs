#!/usr/bin/env node
/**
 * Reusable-parts tracker for docs/reuse/catalogue.json.
 *
 * READ-ONLY on application code. Scans source files, lists exported components,
 * hooks, services and helpers with how many files import each, and compares that
 * list with the catalogue. By default it writes nothing. Two flags write, and only
 * inside docs/reuse/: --write-index (docs/reuse/code-index.json) and --sync-known
 * (the "notYetCatalogued" list inside docs/reuse/catalogue.json).
 *
 *   node scripts/reuse-catalogue.mjs                # summary + diff against the catalogue
 *   node scripts/reuse-catalogue.mjs --check        # exit 1 if anything is NEW, MOVED or REMOVED
 *   node scripts/reuse-catalogue.mjs --list         # print every exported part found in code
 *   node scripts/reuse-catalogue.mjs --json         # machine-readable output on stdout
 *   node scripts/reuse-catalogue.mjs --write-index  # also write docs/reuse/code-index.json
 *   node scripts/reuse-catalogue.mjs --sync-known   # refresh notYetCatalogued in catalogue.json
 *   node scripts/reuse-catalogue.mjs --root <dir>   # scan another checkout (default: repo root)
 *
 * NEW      exported and imported by newThreshold+ files (default 2), but neither a full
 *          catalogue entry nor listed under notYetCatalogued or ignored. Add an entry,
 *          or run --sync-known if the part is deliberately left uncatalogued.
 * MOVED    a catalogued export is now exported from exactly one other file
 * REMOVED  a catalogued export is no longer exported anywhere (or from several files)
 * STALE    an entry's file changed since its lastVerifiedCommit (warning: re-verify it)
 * GONE     a notYetCatalogued part is no longer found (warning: run --sync-known)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(opt('--root') ?? path.join(scriptDir, '..'));
const REUSE_DIR = path.join(ROOT, 'docs', 'reuse');
const CATALOGUE = path.join(REUSE_DIR, 'catalogue.json');

// Areas scanned for reusable parts. Each file belongs to the first matching area.
export const AREAS = [
  ['shared-ui', /^shared\/ui\//],
  ['shared', /^shared\//],
  ['frontend-ui', /^frontend\/components\/ui\//],
  ['frontend-layout', /^frontend\/components\/layout\//],
  ['frontend-components', /^frontend\/components\//],
  ['frontend-hooks', /^frontend\/hooks\//],
  ['frontend-lib', /^frontend\/(lib|store|modules)\//],
  ['frontend-app', /^frontend\/app\//],
  ['platforms', /^platforms\//],
  ['backend-common', /^backend\/src\/(common|shared|prisma)\//],
  ['backend-modules', /^backend\/src\/modules\//],
  ['backend-test', /^backend\/test\/(helpers\/|test-environment-guard|integration-pg\/(harness|db-guard|one-active-index))/],
  ['scripts', /^scripts\//],
];

const SOURCE = /\.(ts|tsx|mjs|js)$/;
const SKIP = /(^|\/)(node_modules|\.next|dist|coverage|migrations)\/|\.d\.ts$|\.(spec|test|int-spec)\.(ts|tsx|js|mjs)$|(^|\/)__tests__\//;

function listFiles() {
  let out;
  try {
    out = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
  } catch {
    out = walk(ROOT).map((f) => path.relative(ROOT, f)).join('\n');
  }
  return out.split('\n').filter(Boolean).map((f) => f.split(path.sep).join('/'));
}
function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git' || e.name === '.next') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc); else acc.push(p);
  }
  return acc;
}

const allFiles = listFiles();
const fileSet = new Set(allFiles);
const sourceFiles = allFiles.filter((f) => SOURCE.test(f) && !/(^|\/)node_modules\//.test(f));
const read = (f) => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { return ''; } };
const areaOf = (f) => (AREAS.find(([, re]) => re.test(f)) ?? [null])[0];

// ---- import resolution (tsconfig paths of frontend/ and backend/, relative imports) ----
function stripJsonc(t) {
  // Remove // and /* */ comments outside strings, then trailing commas.
  let out = '', i = 0, inStr = false;
  while (i < t.length) {
    const c = t[i], n = t[i + 1];
    if (inStr) { out += c; if (c === '\\') { out += n ?? ''; i += 2; continue; } if (c === '"') inStr = false; i++; continue; }
    if (c === '"') { inStr = true; out += c; i++; continue; }
    if (c === '/' && n === '/') { while (i < t.length && t[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') { i += 2; while (i < t.length && !(t[i] === '*' && t[i + 1] === '/')) i++; i += 2; continue; }
    out += c; i++;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}
function readJsonLoose(f) {
  const t = read(f);
  if (!t) return null;
  try { return JSON.parse(stripJsonc(t)); } catch { return null; }
}
const aliasRoots = [];
for (const pkg of ['frontend', 'backend']) {
  const cfg = readJsonLoose(`${pkg}/tsconfig.json`);
  const paths = cfg?.compilerOptions?.paths ?? {};
  const base = path.posix.join(pkg, cfg?.compilerOptions?.baseUrl ?? '.');
  for (const [alias, targets] of Object.entries(paths)) {
    aliasRoots.push({ pkg, alias, target: path.posix.normalize(path.posix.join(base, targets[0])) });
  }
}
aliasRoots.sort((a, b) => b.alias.length - a.alias.length);

const EXT = ['', '.ts', '.tsx', '.js', '.mjs', '/index.ts', '/index.tsx', '/index.js'];
function resolveFile(p) {
  for (const e of EXT) { const c = path.posix.normalize(p + e); if (fileSet.has(c)) return c; }
  return null;
}
function resolveImport(from, spec) {
  if (spec.startsWith('.')) return resolveFile(path.posix.join(path.posix.dirname(from), spec));
  const pkg = from.split('/')[0];
  for (const a of aliasRoots) {
    if (a.pkg !== pkg && !(pkg === 'platforms' || pkg === 'shared')) continue;
    if (a.alias.endsWith('/*')) {
      const pre = a.alias.slice(0, -1);
      if (spec.startsWith(pre)) return resolveFile(a.target.replace(/\*$/, '') + spec.slice(pre.length));
    } else if (spec === a.alias) return resolveFile(a.target);
  }
  if (pkg === 'backend' && spec.startsWith('src/')) return resolveFile('backend/' + spec);
  return null;
}

// ---- export extraction ----
const EXPORT_DECL = /^export\s+(default\s+)?(?:declare\s+)?(?:abstract\s+)?(async\s+)?(function\*?|const|let|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm;
const EXPORT_LIST = /^export\s+(type\s+)?\{([^}]*)\}(\s*from\s*['"]([^'"]+)['"])?/gm;
const EXPORT_STAR = /^export\s+\*\s+(?:as\s+(\w+)\s+)?from\s*['"]([^'"]+)['"]/gm;
const EXPORT_DEFAULT_ID = /^export\s+default\s+([A-Za-z_$][\w$]*)\s*;?\s*$/gm;

const lineAt = (text, idx) => text.slice(0, idx).split('\n').length;

function kindOf(file, name, decl, text) {
  if (decl === 'interface' || decl === 'type') return 'type';
  if (/^use[A-Z]/.test(name)) return 'hook';
  if (decl === 'class') {
    if (/Guard$/.test(name)) return 'guard';
    if (/(Service|Repository|Gateway|Scheduler|Store|Resolver)$/.test(name)) return 'service';
    if (/Controller$/.test(name)) return 'controller';
    if (/Module$/.test(name)) return 'module';
    if (/(Dto|DTO)$/.test(name)) return 'dto';
    if (/(Interceptor|Filter|Pipe)$/.test(name)) return 'pipeline';
    return 'class';
  }
  if (/Provider$/.test(name) && /\.tsx$/.test(file)) return 'provider';
  if (/^[A-Z]/.test(name) && /\.tsx$/.test(file)) return 'component';
  if (/^[A-Z][A-Z0-9_]+$/.test(name)) return 'constant';
  if (/\.module\.css$/.test(file)) return 'css';
  return decl === 'enum' ? 'constant' : 'helper';
}

const exportsByFile = new Map(); // file -> [{name, kind, line}]
const reexports = new Map();     // barrel file -> [{name|*, from}]
for (const f of sourceFiles) {
  if (SKIP.test(f)) continue;
  const text = read(f);
  if (!text.includes('export')) continue;
  const list = [];
  for (const m of text.matchAll(EXPORT_DECL)) {
    list.push({ name: m[4], isDefault: !!m[1], kind: kindOf(f, m[4], m[3], text), line: lineAt(text, m.index) });
  }
  for (const m of text.matchAll(EXPORT_DEFAULT_ID)) {
    const name = m[1];
    if (!list.some((e) => e.name === name)) list.push({ name, isDefault: true, kind: kindOf(f, name, 'const', text), line: lineAt(text, m.index) });
    else list.find((e) => e.name === name).isDefault = true;
  }
  for (const m of text.matchAll(EXPORT_LIST)) {
    const from = m[4];
    for (const raw of m[2].split(',')) {
      const part = raw.trim().replace(/^type\s+/, '');
      if (!part) continue;
      const [orig, alias] = part.split(/\s+as\s+/).map((s) => s.trim());
      const name = alias ?? orig;
      if (from) {
        const target = resolveImport(f, from);
        if (!reexports.has(f)) reexports.set(f, []);
        reexports.get(f).push({ name, orig, from: target });
      } else if (!list.some((e) => e.name === name)) {
        list.push({ name, isDefault: name === 'default', kind: kindOf(f, name, m[1] ? 'type' : 'const', text), line: lineAt(text, m.index) });
      }
    }
  }
  for (const m of text.matchAll(EXPORT_STAR)) {
    const target = resolveImport(f, m[2]);
    if (!reexports.has(f)) reexports.set(f, []);
    reexports.get(f).push({ name: m[1] ?? '*', orig: '*', from: target });
  }
  if (list.length) exportsByFile.set(f, list);
}

// Resolve a (file, symbol) seen by an importer to the file that defines it, following barrels.
function definingFile(file, name, depth = 0) {
  if (!file || depth > 6) return file;
  if ((exportsByFile.get(file) ?? []).some((e) => e.name === name)) return file;
  for (const r of reexports.get(file) ?? []) {
    if (r.name === name && r.orig !== '*') return definingFile(r.from, r.orig, depth + 1);
    if (r.orig === '*' && r.name === '*') {
      const d = definingFile(r.from, name, depth + 1);
      if (d && (exportsByFile.get(d) ?? []).some((e) => e.name === name)) return d;
    }
  }
  return file;
}

// ---- import counting ----
const IMPORT_RE = /import\s+(type\s+)?([\s\S]*?)\s+from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)|jest\.mock\(\s*['"]([^'"]+)['"]/g;
const importers = new Map(); // "file#symbol" -> Set(importer)
const fileImporters = new Map(); // file -> Set(importer)
const add = (map, key, who) => { if (!map.has(key)) map.set(key, new Set()); map.get(key).add(who); };
for (const f of sourceFiles) {
  if (/(^|\/)node_modules\//.test(f)) continue;
  const text = read(f);
  for (const m of text.matchAll(IMPORT_RE)) {
    const spec = m[3] ?? m[4] ?? m[5] ?? m[6];
    const target = resolveImport(f, spec);
    if (!target || target === f) continue;
    add(fileImporters, target, f);
    const clause = m[2];
    if (!clause) continue;
    const names = [];
    const def = clause.match(/^([A-Za-z_$][\w$]*)\s*(,|$)/);
    if (def) names.push(['default', def[1]]);
    const braces = clause.match(/\{([\s\S]*)\}/);
    if (braces) for (const raw of braces[1].split(',')) {
      const p = raw.trim().replace(/^type\s+/, '');
      if (p) names.push([p.split(/\s+as\s+/)[0].trim()]);
    }
    if (/\*\s+as\s+\w+/.test(clause)) names.push(['*']);
    for (const [n] of names) {
      if (n === '*') { add(importers, `${target}#*`, f); continue; }
      let sym = n;
      if (n === 'default') {
        const d = (exportsByFile.get(target) ?? []).find((e) => e.isDefault);
        if (!d) continue;
        sym = d.name;
      }
      add(importers, `${definingFile(target, sym)}#${sym}`, f);
    }
  }
}

// ---- build the code index ----
const parts = [];
for (const [file, list] of exportsByFile) {
  const area = areaOf(file);
  if (!area) continue;
  for (const e of list) {
    if (e.kind === 'type' || e.kind === 'controller' || e.kind === 'module') continue;
    const users = new Set([...(importers.get(`${file}#${e.name}`) ?? []), ...(importers.get(`${file}#*`) ?? [])]);
    const tests = [...users].filter((u) => SKIP.test(u) || /(^|\/)test\//.test(u));
    const prod = [...users].filter((u) => !tests.includes(u));
    parts.push({ area, kind: e.kind, name: e.name, path: file, line: e.line, usedByCount: prod.length, testImporters: tests.length, usedBy: prod.slice(0, 5) });
  }
}
parts.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);

// ---- compare with the catalogue ----
const catalogue = fs.existsSync(CATALOGUE) ? JSON.parse(fs.readFileSync(CATALOGUE, 'utf8')) : null;
const entries = catalogue?.entries ?? [];
const ignored = new Set(catalogue?.ignored ?? []);
const known = new Set(Object.values(catalogue?.notYetCatalogued ?? {}).flat());
const catalogued = new Set();
for (const e of entries) for (const x of e.exports ?? []) catalogued.add(`${e.path}#${x}`);
const byName = new Map();
for (const p of parts) { if (!byName.has(p.name)) byName.set(p.name, []); byName.get(p.name).push(p); }

const NEW = [], MOVED = [], REMOVED = [], STALE = [], GONE = [];
const uncatalogued = new Map(); // area -> ["path#name"] reused but not a full entry
const MIN_USERS = Number(catalogue?.newThreshold ?? 2);
const seen = new Set(parts.map((p) => `${p.path}#${p.name}`));
for (const p of parts) {
  const key = `${p.path}#${p.name}`;
  if (catalogued.has(key) || ignored.has(p.path) || ignored.has(key)) continue;
  if (p.usedByCount < MIN_USERS) continue; // single-use exports are not reusable parts yet
  if (!uncatalogued.has(p.area)) uncatalogued.set(p.area, []);
  uncatalogued.get(p.area).push(key);
  if (!known.has(key)) NEW.push(p);
}
for (const k of known) if (!seen.has(k)) GONE.push(k);
for (const e of entries) {
  for (const x of e.exports ?? []) {
    if ((exportsByFile.get(e.path) ?? []).some((d) => d.name === x) || (reexports.get(e.path) ?? []).some((r) => r.name === x)) continue;
    if (!fileSet.has(e.path) && e.path.endsWith('/')) continue; // folder-level entry
    const elsewhere = (byName.get(x) ?? []).filter((p) => p.path !== e.path);
    if (elsewhere.length === 1) MOVED.push({ id: e.id, name: x, from: e.path, to: elsewhere[0].path });
    else REMOVED.push({ id: e.id, name: x, path: e.path });
  }
  if (e.lastVerifiedCommit && fileSet.has(e.path)) {
    try {
      const changed = execFileSync('git', ['diff', '--name-only', e.lastVerifiedCommit, '--', e.path], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (changed) STALE.push({ id: e.id, path: e.path, since: e.lastVerifiedCommit.slice(0, 9) });
    } catch { STALE.push({ id: e.id, path: e.path, since: `${e.lastVerifiedCommit.slice(0, 9)} (commit not found)` }); }
  }
}

// ---- output ----
let head = 'unknown';
try { head = execFileSync('git', ['rev-parse', '--short=9', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch {}
const summary = {
  head, scannedFiles: exportsByFile.size, exportedParts: parts.length,
  byArea: Object.fromEntries(AREAS.map(([a]) => [a, parts.filter((p) => p.area === a).length])),
  byKind: parts.reduce((m, p) => ((m[p.kind] = (m[p.kind] ?? 0) + 1), m), {}),
  reusedParts: parts.filter((p) => p.usedByCount >= MIN_USERS).length,
  catalogueEntries: entries.length,
  notYetCatalogued: Object.fromEntries([...uncatalogued].map(([a, l]) => [a, l.length])),
  NEW: NEW.length, MOVED: MOVED.length, REMOVED: REMOVED.length, STALE: STALE.length, GONE: GONE.length,
};

// The only writes this script makes, both inside docs/reuse/.
function writeReuseFile(name, data) {
  const target = path.resolve(REUSE_DIR, name);
  if (path.dirname(target) !== path.resolve(REUSE_DIR)) throw new Error(`refusing to write outside docs/reuse: ${target}`);
  fs.mkdirSync(REUSE_DIR, { recursive: true });
  fs.writeFileSync(target, JSON.stringify(data, null, 2) + '\n');
}
if (flag('--write-index')) writeReuseFile('code-index.json', { generatedAt: head, parts });
if (flag('--sync-known')) {
  if (!catalogue) { console.error('No docs/reuse/catalogue.json to update.'); process.exit(2); }
  const next = {};
  for (const [a] of AREAS) if (uncatalogued.has(a)) next[a] = [...uncatalogued.get(a)].sort();
  writeReuseFile('catalogue.json', { ...catalogue, notYetCatalogued: next });
  for (const p of NEW) known.add(`${p.path}#${p.name}`);
  NEW.length = 0; GONE.length = 0; summary.NEW = 0; summary.GONE = 0;
}

if (flag('--json')) {
  process.stdout.write(JSON.stringify({ summary, NEW, MOVED, REMOVED, STALE, GONE, parts: flag('--list') ? parts : undefined }, null, 2) + '\n');
} else {
  const out = [];
  out.push(`reuse-catalogue @ ${head}: ${summary.exportedParts} exported parts in ${summary.scannedFiles} files; ${summary.reusedParts} imported by ${MIN_USERS}+ files; ${entries.length} catalogue entries`);
  out.push('by area: ' + Object.entries(summary.byArea).map(([a, n]) => `${a} ${n}`).join(', '));
  out.push('by kind: ' + Object.entries(summary.byKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', '));
  if (flag('--list')) for (const p of parts) out.push(`  ${p.kind.padEnd(10)} ${String(p.usedByCount).padStart(3)}  ${p.name}  ${p.path}:${p.line}`);
  if (!catalogue) out.push('No docs/reuse/catalogue.json found; nothing to compare.');
  else {
    const top = (arr, fmt, n = 40) => { arr.slice(0, n).forEach((x) => out.push('  ' + fmt(x))); if (arr.length > n) out.push(`  ... and ${arr.length - n} more`); };
    out.push(`NEW ${NEW.length}`); top(NEW, (p) => `${p.name}  ${p.path}:${p.line}  (${p.kind}, used by ${p.usedByCount})`);
    out.push(`MOVED ${MOVED.length}`); top(MOVED, (m) => `${m.id}: ${m.name}  ${m.from} -> ${m.to}`);
    out.push(`REMOVED ${REMOVED.length}`); top(REMOVED, (r) => `${r.id}: ${r.name}  ${r.path}`);
    out.push(`STALE ${STALE.length} (file changed since lastVerifiedCommit; re-verify)`); top(STALE, (s) => `${s.id}: ${s.path} since ${s.since}`);
    out.push(`GONE ${GONE.length} (notYetCatalogued part no longer found; run --sync-known)`); top(GONE, (g) => g);
    out.push('not yet catalogued (reused, no full entry): ' + Object.entries(summary.notYetCatalogued).map(([a, n]) => `${a} ${n}`).join(', '));
  }
  process.stdout.write(out.join('\n') + '\n');
}

if (flag('--check') && (NEW.length || MOVED.length || REMOVED.length)) process.exit(1);
