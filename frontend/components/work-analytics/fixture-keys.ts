// The dev-only fixture tabs (plain module: read by the server page and the client fixtures).
export const FIXTURE_KEYS = ['tickets', 'workday', 'productivity', 'team'] as const;
export type FixtureKey = (typeof FIXTURE_KEYS)[number];
