// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as tickets-page.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));

// Owner, 15 Dec 2026: on Team at 390 px, "Oldest first · read-only" stays on the
// title's line. With tabular digits (#372) the hyphen is a digit wide and the
// row needed 346.4 px of 344; the card's heading gap narrows from 12 px to
// 8 px at phone widths (team.module.css .oneLine). jsdom has no layout, so the
// test checks that the card carries the class and that the rule exists.
import fs from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { FixturePage } from '../fixtures';

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});

it('"Work needing attention" keeps its note on the title line at phone widths', () => {
  window.history.replaceState(null, '', '/dev/wp-fixture/team');
  render(<FixturePage tab="team" />);
  const card = screen.getByText('Oldest first · read-only').closest('section')!;
  expect(card.classList.contains('oneLine')).toBe(true);
  const css = fs.readFileSync(path.join(__dirname, '..', 'team', 'team.module.css'), 'utf8');
  expect(css).toMatch(/@media \(max-width: 480px\)\s*\{[^@]*\.oneLine > div:first-child\s*\{\s*column-gap:\s*8px;/);
});
