// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as tickets-page.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));

// Owner, 15 Dec 2026: every number on Tickets, Workday, Productivity and Team
// uses tabular digits. The app font (Hyperlegible Sans) draws a slashed zero in
// its default digits and a plain zero in its tabular ones. The rule lives in the
// work-analytics styles only (work-shell.module.css): the page root carries
// `digits`, which every number inherits; tooltips (drawn outside the root) get
// the same rule while one of these pages is shown.
import fs from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { FixturePage } from '../fixtures';
import type { FixtureKey } from '../fixture-keys';

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});

/** Tabular digits reach an element when the page root above it carries the `digits` class. */
const tabular = (el: Element) => el.closest('[data-wp="root"]')?.classList.contains('digits') === true;

const PAGES: { tab: FixtureKey; hash: string; subLine: RegExp }[] = [
  // Tickets' KPI figures line is in the hover box now (17 Dec), so the people-table total row is used.
  { tab: 'tickets', hash: '#people', subLine: /\d+ of \d+ people/ },
  { tab: 'workday', hash: '#people', subLine: /\d+ of \d+ people/ },
  { tab: 'productivity', hash: '#people', subLine: /comparable days/ },
  { tab: 'team', hash: '', subLine: /expected/ },
];

describe.each(PAGES)('$tab: numbers use tabular digits (plain zero)', ({ tab, hash, subLine }) => {
  it('a KPI sub-line and a table cell carry tabular digits', () => {
    window.history.replaceState(null, '', `/dev/wp-fixture/${tab}${hash}`);
    render(<FixturePage tab={tab} />);
    const sub = screen.getAllByText(subLine)[0];
    expect(tabular(sub)).toBe(true);
    const cell = document.querySelector('[data-wp="root"] td')!;
    expect(cell).not.toBeNull();
    expect(cell.textContent).toMatch(/\S/);
    expect(tabular(cell)).toBe(true);
  });
});

describe('the rule itself', () => {
  it('sets tabular digits on the page root and on tooltips shown over these pages', () => {
    const file = path.join(__dirname, '..', 'work-shell.module.css');
    expect(fs.existsSync(file)).toBe(true);
    const css = fs.readFileSync(file, 'utf8');
    expect(css).toMatch(/\.digits\s*\{[^}]*font-variant-numeric:\s*tabular-nums/);
    expect(css).toMatch(/:has\(\.digits\)[^{]*\[role=['"]tooltip['"]\][^{]*\{[^}]*font-variant-numeric:\s*tabular-nums/);
  });
});
