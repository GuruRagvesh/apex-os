/** Day / Night switch (owner, 28 Dec 2026): Home, Tickets, Kanban, Projects, My Attendance, Leave, Request to HR and Calendar pages only, saved for each person, Day leaves the page as it was. */
// Two React copies exist in this repository (root 18, frontend/node_modules 19); see notification-bell.test.tsx.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import React from 'react';
import { readFileSync } from 'fs';
import { join } from 'path';
import { fireEvent, render, screen } from '@testing-library/react';
import { DayNightToggle, NIGHT_SCOPE, hasNightColours } from '../components/layout/day-night-toggle';

const KEY = 'apex-appearance:u1:day-night';
const mode = () => document.documentElement.getAttribute('data-mode');

beforeEach(() => { localStorage.clear(); document.documentElement.removeAttribute('data-mode'); });

it('starts on Day and leaves the page alone', () => {
  render(<DayNightToggle userId="u1" />);
  expect(screen.getByRole('button', { name: 'Day' }).getAttribute('aria-pressed')).toBe('true');
  expect(mode()).toBeNull();
});

it('switches to Night, keeps the choice, and Day puts everything back', () => {
  render(<DayNightToggle userId="u1" />);
  fireEvent.click(screen.getByRole('button', { name: 'Night' }));
  expect(mode()).toBe('night');
  expect(localStorage.getItem(KEY)).toBe('night');
  fireEvent.click(screen.getByRole('button', { name: 'Day' }));
  expect(mode()).toBeNull();
  expect(localStorage.getItem(KEY)).toBe('day');
});

it('keeps one choice per person', () => {
  localStorage.setItem(KEY, 'night');
  const { rerender } = render(<DayNightToggle userId="u1" />);
  expect(mode()).toBe('night');
  rerender(<DayNightToggle userId="u2" />);
  expect(mode()).toBeNull();
});

it('is offered on the Home, Tickets, Kanban, Projects, My Attendance, Leave, Request to HR and Calendar pages only', () => {
  expect(['/dashboard', '/tickets', '/tickets/new', '/tickets/abc', '/kanban', '/projects', '/projects/abc', '/attendance', '/leave', '/my-assets', '/calendar'].every(hasNightColours)).toBe(true);
  expect(['/dashboards', '/kanbans', '/projectsx', '/ticketsx', '/my-assetsx', '/calendars', '/attendance/admin', '/attendance/payroll', '/attendance/reviews', '/attendance/import', ''].some(hasNightColours)).toBe(false);
});

it('never lets a night rule reach Day or another page', () => {
  const css = readFileSync(join(__dirname, '..', 'app', 'night.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...css.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((s) => !s.startsWith('@'));
  const loose = selectors.filter((s) => !s.includes('.apex-day-night') && !(s.includes('[data-mode="night"]') && s.includes(`.${NIGHT_SCOPE}`)));
  expect(loose).toEqual([]);
});
