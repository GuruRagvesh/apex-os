import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * The insights module only reads. This test fails if any file in it calls a
 * Prisma write method or runs raw SQL (which could write).
 *
 * One exception, by the owner's decision (23 Nov 2026): the separate
 * InsightsSwitchesModule in `switches/` writes the `insights` setting and its
 * audit entry. It is checked on its own below: only those two writes, no raw
 * SQL, and InsightsModule does not import it.
 */
const ROOT = join(__dirname, '../../src/modules/platform/insights');
const SWITCHES = join(ROOT, 'switches');
const WRITE_CALL = /\.(create|createMany|createManyAndReturn|update|updateMany|upsert|delete|deleteMany)\s*\(/;
const RAW_SQL = /\$(executeRaw|executeRawUnsafe|queryRaw|queryRawUnsafe|transaction)\b/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (path === SWITCHES) return [];
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : [];
  });
}

describe('insights module writes nothing', () => {
  const sources = files(ROOT);

  it('finds the module sources', () => {
    expect(sources.length).toBeGreaterThan(5);
  });

  it.each(files(ROOT).map((p) => [relative(ROOT, p), p]))('%s has no write call and no raw SQL', (_name, path) => {
    const text = readFileSync(path, 'utf8');
    const offending = text
      .split('\n')
      .map((line, i) => ({ line: i + 1, text: line }))
      .filter(({ text: l }) => !/^\s*(\/\/|\*)/.test(l) && (WRITE_CALL.test(l) || RAW_SQL.test(l)));
    expect(offending).toEqual([]);
  });

  it('every controller route is a GET', () => {
    for (const path of sources.filter((p) => p.endsWith('.controller.ts'))) {
      const text = readFileSync(path, 'utf8');
      expect(text).not.toMatch(/@(Post|Put|Patch|Delete|All)\(/);
    }
  });
});

describe('insights switches: the one module that writes', () => {
  const sources = readdirSync(SWITCHES).filter((n) => n.endsWith('.ts')).map((n) => join(SWITCHES, n));
  const code = (path: string) => readFileSync(path, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l));

  it('writes only the setting upsert and the audit entry, inside one transaction, and runs no raw SQL', () => {
    const writes = sources.flatMap((p) => code(p).filter((l) => WRITE_CALL.test(l)).map((l) => l.trim()));
    expect(writes).toEqual(['await tx.appSetting.upsert({', 'await tx.operationalEvent.create({']);
    for (const p of sources) expect(code(p).filter((l) => /\$(executeRaw|executeRawUnsafe|queryRaw|queryRawUnsafe)\b/.test(l))).toEqual([]);
  });

  it('InsightsModule stays read-only: it does not import the switches module', () => {
    expect(readFileSync(join(ROOT, 'insights.module.ts'), 'utf8')).not.toMatch(/switches/i);
  });
});
