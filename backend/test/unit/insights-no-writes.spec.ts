import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * The insights module only reads. This test fails if any file in it calls a
 * Prisma write method or runs raw SQL (which could write).
 * There are no exceptions: the switches module that once wrote the
 * `insights` setting was removed (owner decision, 24 Nov 2026).
 */
const ROOT = join(__dirname, '../../src/modules/platform/insights');
const WRITE_CALL = /\.(create|createMany|createManyAndReturn|update|updateMany|upsert|delete|deleteMany)\s*\(/;
const RAW_SQL = /\$(executeRaw|executeRawUnsafe|queryRaw|queryRawUnsafe|transaction)\b/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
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
