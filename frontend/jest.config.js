// Component-test runner for the frontend (D10-1).
//
// next/jest supplies the SWC transform and the CSS-module and image stubs. The
// transform rewrites the tsconfig `paths` aliases (@apex/*, @/*) inside imports,
// but not the strings given to jest.mock(), so the same aliases are also
// registered as moduleNameMapper entries (built from tsconfig.json, so the two
// can never drift). No ts-jest. Tests live next to the code in __tests__
// folders, under frontend/ and under the platforms/ packages the app imports.
const path = require('path');
const ts = require('typescript');
const nextJest = require('next/jest');

const createJestConfig = nextJest({ dir: './' });

function aliasMapper() {
  const { config } = ts.readConfigFile(path.join(__dirname, 'tsconfig.json'), ts.sys.readFile);
  const mapper = {};
  for (const [alias, targets] of Object.entries(config?.compilerOptions?.paths ?? {})) {
    const escaped = alias.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    const key = `^${escaped.replace('*', '(.*)')}$`;
    // Keep the separator before the star: on Windows "\*" must become "\$1", not "$1".
    mapper[key] = path.resolve(__dirname, targets[0]).replace(/\*/g, '$1');
  }
  return mapper;
}

module.exports = createJestConfig({
  testEnvironment: 'jest-environment-jsdom',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  roots: ['<rootDir>', '<rootDir>/../platforms'],
  testMatch: ['**/__tests__/**/*.test.{ts,tsx}'],
  testPathIgnorePatterns: ['/node_modules/', '/.next/'],
  moduleNameMapper: aliasMapper(),
  // A local run with no limit starts a worker per CPU thread (~400 MB each), which froze
  // a 16 GB laptop. Cap local runs at 2; CI keeps the default. --maxWorkers overrides.
  ...(process.env.CI ? {} : { maxWorkers: 2 }),
});
