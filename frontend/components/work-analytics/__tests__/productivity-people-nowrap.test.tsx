// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as tickets-page.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));

// Finish run C: the design keeps every cell of "Productivity by person" on one
// line (#pTab td{white-space:nowrap}) and lets the table scroll sideways. The
// build let names, departments and the coverage cell wrap. jsdom has no layout,
// so the test checks that the table carries the class and that the rule exists.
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

it('Productivity by person keeps each cell on one line, as the design', () => {
  window.history.replaceState(null, '', '/dev/wp-fixture/productivity#people');
  render(<FixturePage tab="productivity" />);
  const table = screen.getByRole('columnheader', { name: 'Comparable days' }).closest('table')!;
  expect(table.classList.contains('pt')).toBe(true);
  const css = fs.readFileSync(path.join(__dirname, '..', 'productivity', 'productivity.module.css'), 'utf8');
  expect(css).toMatch(/\.pt td\s*\{\s*white-space:\s*nowrap;/);
});
