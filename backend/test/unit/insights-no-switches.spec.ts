import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * The insights switches were removed (owner decision, 24 Nov 2026): the
 * dashboards are always on and access is by role only. This test fails if any
 * switch code comes back in the insights backend, the insights frontend, the
 * sidebar or the settings defaults.
 *
 * Not code, so not checked: existing INSIGHTS_SWITCH_CHANGED audit entries
 * and the stored `insights` settings row stay in the database untouched, and
 * the docs keep the history.
 */
const REPO = join(__dirname, '../../..');
const PLACES = [
  'backend/src/modules/platform/insights',
  'frontend/components/insights',
  'frontend/app/(dashboard)/insights',
];
const SINGLE_FILES = ['frontend/components/layout/sidebar.tsx', 'frontend/components/layout/sidebar-nav.ts', 'backend/src/app.module.ts'];
const SWITCH_CODE = [
  /InsightsSwitches/,
  /insights-switches/,
  /INSIGHTS_SWITCHES_NAV_ITEM/,
  /INSIGHTS_SETTING_KEY/,
  /SWITCH_CHANGED_ACTION/,
  /assertAvailable/,
  /\/insights\/switches/,
  /\/insights\/availability/,
  /useInsightsAvailability/,
  /\bswitches\(\)/,
  /\bNotAvailable\b/,
  /\bProcessingOff\b/,
];

function sources(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sources(path) : /\.(ts|tsx)$/.test(path) ? [path] : [];
  });
}

describe('no insights switch code remains', () => {
  const files = [...PLACES.flatMap((p) => sources(join(REPO, p))), ...SINGLE_FILES.map((f) => join(REPO, f))];

  it('finds the places to check', () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it.each(files.map((p) => [relative(REPO, p), p]))('%s has no switch code', (_name, path) => {
    const code = readFileSync(path, 'utf8')
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));
    const found = SWITCH_CODE.filter((re) => code.some((l) => re.test(l))).map(String);
    expect(found).toEqual([]);
  });

  it('there is no switches folder, page or module', () => {
    expect(existsSync(join(REPO, 'backend/src/modules/platform/insights/switches'))).toBe(false);
    expect(existsSync(join(REPO, 'frontend/components/insights/switches'))).toBe(false);
    expect(existsSync(join(REPO, 'frontend/app/(dashboard)/insights/switches'))).toBe(false);
  });

  it('the settings defaults have no insights switches', () => {
    const settings = readFileSync(join(REPO, 'backend/src/modules/platform/settings/settings.service.ts'), 'utf8');
    expect(settings).not.toMatch(/^\s*insights:\s*\{/m);
  });
});
